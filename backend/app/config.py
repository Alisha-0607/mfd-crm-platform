"""Application configuration loaded from environment variables using pydantic-settings."""

from pathlib import Path
from typing import List, Union
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Determine repository root directory (two levels up from backend/app)
ROOT_DIR = Path(__file__).resolve().parent.parent.parent
ROOT_ENV = ROOT_DIR / ".env"


class Settings(BaseSettings):
    """Core application settings."""

    # Supabase credentials
    SUPABASE_URL: str = ""
    SUPABASE_SECRET_KEY: str = ""

    # Redis configuration
    REDIS_URL: str = ""

    # Embedding Model (Sentence Transformers)
    EMBEDDING_MODEL: str = "intfloat/multilingual-e5-small"

    # LLM API keys & Provider
    LLM_PRIMARY_PROVIDER: str = "gemini"
    GEMINI_API_KEY: str = ""
    GROQ_API_KEY: str = ""

    # LiteLLM Fallback Models
    LLM_MODEL_PRIMARY: str = ""
    LLM_MODEL_FALLBACK_1: str = ""
    LLM_MODEL_FALLBACK_2: str = ""

    # LLM & Audio Models
    GEMINI_MODEL: str = ""
    GROQ_MODEL: str = ""
    GEMINI_EMBEDDING_MODEL: str = ""
    GROQ_WHISPER_MODEL: str = ""
    EMBED_FORCE_IPV4: bool = False

    # Code generation and GitHub configuration
    GEMINI_CODEGEN_MODEL: str = ""
    GITHUB_TOKEN: str = ""
    GITHUB_REPO: str = ""

    @property
    def gemini_codegen_model(self) -> str:
        """Returns GEMINI_CODEGEN_MODEL if set, falling back to GEMINI_MODEL."""
        return self.GEMINI_CODEGEN_MODEL or self.GEMINI_MODEL

    # WhatsApp Cloud API credentials
    WHATSAPP_VERIFY_TOKEN: str = ""
    WHATSAPP_APP_SECRET: str = ""
    WHATSAPP_CLOUD_API_TOKEN: str = ""
    WHATSAPP_PHONE_NUMBER_ID: str = ""
    WHATSAPP_GRAPH_VERSION: str = ""
    WHATSAPP_HIGH_VALUE_THRESHOLD: float = 50000.0

    # Allowed CORS origins
    CORS_ORIGINS: Union[List[str], str] = ["http://localhost:3000"]

    @field_validator("CORS_ORIGINS", mode="after")
    @classmethod
    def assemble_cors_origins(cls, v: Union[List[str], str]) -> List[str]:
        if isinstance(v, str):
            return [origin.strip() for origin in v.split(",") if origin.strip()]
        return v

    model_config = SettingsConfigDict(
        env_file=(str(ROOT_ENV), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()
