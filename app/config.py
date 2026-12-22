"""Settings, read once from the environment (and .env in development)."""

import os
from dataclasses import dataclass, field

from dotenv import load_dotenv

load_dotenv()


@dataclass(frozen=True)
class Settings:
    public_host: str = os.getenv("PUBLIC_HOST", "")
    twilio_auth_token: str = os.getenv("TWILIO_AUTH_TOKEN", "")
    llm_base_url: str = os.getenv("LLM_BASE_URL", "https://openrouter.ai/api/v1")
    llm_api_key: str = os.getenv("LLM_API_KEY", "")
    # Comma-separated. The first is used; on OpenRouter the rest are backups.
    llm_models: list[str] = field(
        default_factory=lambda: os.getenv(
            "LLM_MODELS", "google/gemma-4-31b-it:free,google/gemma-4-26b-a4b-it:free"
        ).split(",")
    )


settings = Settings()
