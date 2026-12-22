"""Model streaming, kept behind one small method so tests can use a fake.

Works with any OpenAI-compatible API. Example settings are in .env.example.
"""

from collections.abc import Awaitable, Callable
from typing import Any, Protocol

import openai

from .config import settings

OnText = Callable[[str], Awaitable[None]]


class LLM(Protocol):
    async def stream(self, system: str, messages: list[dict], on_text: OnText) -> str:
        """Stream a reply, calling on_text per chunk. Returns the whole reply."""


class ChatLLM:
    def __init__(self, base_url: str, api_key: str, models: list[str]):
        self.client = openai.AsyncOpenAI(
            base_url=base_url, api_key=api_key or "missing-key", timeout=20.0, max_retries=1
        )
        self.models = models
        self.extra: dict[str, Any] = {}
        if "openrouter.ai" in base_url:
            # Try the next model when a free one is busy, and skip hidden reasoning:
            # on a phone call, thinking time is silence.
            self.extra = {"models": models, "reasoning": {"enabled": False}}

    async def stream(self, system: str, messages: list[dict], on_text: OnText) -> str:
        reply = ""
        chunks = await self.client.chat.completions.create(
            model=self.models[0],
            max_tokens=1024,
            messages=[{"role": "system", "content": system}, *messages],
            stream=True,
            extra_body=self.extra,
        )
        async with chunks:
            async for chunk in chunks:
                text = chunk.choices[0].delta.content if chunk.choices else None
                if text:
                    reply += text
                    await on_text(text)
        return reply


def make_llm() -> ChatLLM:
    return ChatLLM(settings.llm_base_url, settings.llm_api_key, settings.llm_models)
