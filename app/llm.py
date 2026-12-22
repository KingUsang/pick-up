"""Claude streaming, kept behind one small method so tests can use a fake."""

from collections.abc import Awaitable, Callable
from typing import Any, Protocol

import anthropic

OnText = Callable[[str], Awaitable[None]]


class LLM(Protocol):
    async def stream(self, system: str, messages: list[dict], on_text: OnText) -> Any:
        """Stream a reply, calling on_text per chunk. Returns the assistant content to store."""


class ClaudeLLM:
    def __init__(self, model: str, effort: str = "low"):
        self.client = anthropic.AsyncAnthropic(timeout=20.0, max_retries=1)
        self.model = model
        self.effort = effort

    async def stream(self, system: str, messages: list[dict], on_text: OnText) -> Any:
        params: dict[str, Any] = dict(
            model=self.model,
            max_tokens=2048,
            system=system,
            messages=messages,
            output_config={"effort": self.effort},
            cache_control={"type": "ephemeral"},
        )
        # Server-side fallback: if a safety check declines a reply, another model answers
        # instead of dead air. Not available on Haiku.
        if "haiku" not in self.model:
            params.update(betas=["server-side-fallback-2026-07-01"], fallbacks="default")

        async with self.client.beta.messages.stream(**params) as stream:
            async for text in stream.text_stream:
                await on_text(text)
            message = await stream.get_final_message()

        if message.stop_reason == "refusal":
            return None
        return message.content
