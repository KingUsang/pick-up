"""One phone call: the transcript, and turning what the caller said into a reply.

The message history is append-only. Editing or trimming earlier turns would invalidate the
model's thinking blocks, so an interruption is recorded as a note on the next user turn, or as
a new text-only assistant turn, never by rewriting what is already there.
"""

import time

from .characters import Character
from .llm import LLM, OnText

FALLBACK_LINE = "Uh, sorry, one sec, the line's being weird. Say that again?"


class CallSession:
    def __init__(self, character: Character, llm: LLM):
        self.character = character
        self.llm = llm
        self.messages: list[dict] = [
            {"role": "user", "content": "(The phone rings. You just answered with your greeting.)"},
            {"role": "assistant", "content": character.greeting},
        ]
        self.first_token_ms: list[int] = []
        self._pending_note: str | None = None

    async def respond(self, caller_text: str, send: OnText) -> None:
        """Generate the character's reply to one caller turn, streaming each chunk to `send`."""
        content = caller_text
        if self._pending_note:
            content = f"({self._pending_note})\n{caller_text}"
            self._pending_note = None
        self.messages.append({"role": "user", "content": content})

        start = time.perf_counter()
        said_anything = False

        async def on_text(chunk: str) -> None:
            nonlocal said_anything
            if not said_anything:
                said_anything = True
                self.first_token_ms.append(int((time.perf_counter() - start) * 1000))
            await send(chunk)

        try:
            reply = await self.llm.stream(self.character.system_prompt, self.messages, on_text)
        except Exception:
            # Network or API trouble: the character covers for it instead of going silent.
            if not said_anything:
                await send(FALLBACK_LINE)
            self.messages.append({"role": "assistant", "content": FALLBACK_LINE})
            raise
        if not said_anything:  # declined or empty reply: never leave dead air
            await send(FALLBACK_LINE)
        self.messages.append({"role": "assistant", "content": reply or FALLBACK_LINE})

    def interrupted(self, spoken_so_far: str) -> None:
        """The caller talked over the character. Call after any running reply is cancelled."""
        if self.messages[-1]["role"] == "user":
            # Reply was cut off mid-generation: keep only what was heard.
            if spoken_so_far:
                self.messages.append({"role": "assistant", "content": spoken_so_far})
        elif spoken_so_far:
            # Reply had finished generating but was still being spoken.
            self._pending_note = f'You were cut off after saying: "{spoken_so_far}"'
