"""Settings, read once from the environment (and .env in development)."""

import os
from dataclasses import dataclass

from dotenv import load_dotenv

load_dotenv()


@dataclass(frozen=True)
class Settings:
    public_host: str = os.getenv("PUBLIC_HOST", "")
    twilio_auth_token: str = os.getenv("TWILIO_AUTH_TOKEN", "")
    character_model: str = os.getenv("CHARACTER_MODEL", "claude-opus-5-6")
    character_effort: str = os.getenv("CHARACTER_EFFORT", "low")


settings = Settings()
