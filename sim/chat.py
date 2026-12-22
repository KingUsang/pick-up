"""Talk to a character in the terminal, no phone needed.

    python -m sim.chat            # Tony
    python -m sim.chat tony
"""

import asyncio
import sys

import anthropic

from app.characters import CHARACTERS, TONY
from app.config import settings
from app.llm import ClaudeLLM
from app.session import CallSession


async def main() -> None:
    character = CHARACTERS.get(sys.argv[1] if len(sys.argv) > 1 else "tony", TONY)
    session = CallSession(character, ClaudeLLM(settings.character_model, settings.character_effort))
    print(f"[{settings.character_model}] Calling {character.name}... (Ctrl+C to hang up)\n")
    print(f"{character.name}: {character.greeting}")

    async def show(chunk: str) -> None:
        print(chunk, end="", flush=True)

    while True:
        caller = (await asyncio.to_thread(input, "You: ")).strip()
        if not caller:
            continue
        print(f"{character.name}: ", end="", flush=True)
        try:
            await session.respond(caller, show)
        except anthropic.APIError as e:
            print(f"\n[Claude API error: {e}]")
            continue
        timing = f"{session.first_token_ms[-1]} ms to first word" if session.first_token_ms else "no reply"
        print(f"   ({timing})")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except (KeyboardInterrupt, EOFError):
        print("\n[call ended]")
