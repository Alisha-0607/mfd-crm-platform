"""Shared LLM and embedding helpers used across autonomous agents."""

import json
import logging
import time
from typing import Any, Dict, List, Optional, Type, TypeVar
from pydantic import BaseModel, ValidationError

from app.config import settings

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)


class AIUnavailableError(RuntimeError):
    """Raised when all available AI/LLM providers fail or are unhealthy."""
    pass


# Circuit breaker in-memory state: provider -> timestamp until which it is unhealthy
_unhealthy_until: Dict[str, float] = {}
_ai_calls_total: int = 0


def get_ai_calls_count() -> int:
    """Returns the total number of LLM calls attempted/completed."""
    return _ai_calls_total


def reset_ai_calls_count() -> None:
    """Resets the total LLM call counter."""
    global _ai_calls_total
    _ai_calls_total = 0


def reset_provider_health() -> None:
    """Resets circuit breaker health tracking for all providers."""
    global _unhealthy_until
    _unhealthy_until.clear()


def is_provider_healthy(provider: str) -> bool:
    """
    Checks if a provider is currently healthy.
    If the 60-second unhealthy window has elapsed, marks it recovered and logs.
    """
    now = time.time()
    if provider in _unhealthy_until:
        if now < _unhealthy_until[provider]:
            return False
        # Window expired -> provider has recovered
        del _unhealthy_until[provider]
        logger.info("LLM provider '%s' recovered and marked healthy", provider)
    return True


def mark_provider_unhealthy(provider: str, reason: str) -> None:
    """Marks a provider unhealthy for 60 seconds and logs one warning line."""
    _unhealthy_until[provider] = time.time() + 60.0
    logger.warning("LLM provider '%s' marked unhealthy for 60s due to %s", provider, reason)


def _is_transient_error(exc: Exception) -> bool:
    """Determines whether an exception is a 503, 429, or timeout error."""
    msg = str(exc).lower()
    transient_indicators = ("503", "429", "unavailable", "resource_exhausted", "rate limit", "timed out", "timeout")
    if any(ind in msg for ind in transient_indicators):
        return True
    if isinstance(exc, (TimeoutError,)):
        return True
    return False


def _call_gemini(prompt: str, schema: Type[T]) -> tuple[str, Optional[int], Optional[int]]:
    """Calls Gemini with the given prompt, schema, and 20s timeout."""
    if not settings.GEMINI_API_KEY:
        raise ValueError("GEMINI_API_KEY is not set")
    if not settings.GEMINI_MODEL:
        raise ValueError("GEMINI_MODEL is not configured in settings")

    from google import genai
    from google.genai import types

    client = genai.Client(
        api_key=settings.GEMINI_API_KEY,
        http_options=types.HttpOptions(timeout=20.0),
    )
    response = client.models.generate_content(
        model=settings.GEMINI_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=schema,
        ),
    )
    prompt_tokens = getattr(getattr(response, "usage_metadata", None), "prompt_token_count", None)
    completion_tokens = getattr(getattr(response, "usage_metadata", None), "candidates_token_count", None)
    return response.text, prompt_tokens, completion_tokens


def _call_groq(prompt: str, schema: Type[T]) -> tuple[str, Optional[int], Optional[int]]:
    """Calls Groq with the given prompt, schema instructions, 20s timeout, and capped tokens."""
    if not settings.GROQ_API_KEY:
        raise ValueError("GROQ_API_KEY is not set")
    if not settings.GROQ_MODEL:
        raise ValueError("GROQ_MODEL is not configured in settings")

    from groq import Groq

    client = Groq(api_key=settings.GROQ_API_KEY, timeout=20.0)
    json_schema_str = json.dumps(schema.model_json_schema())
    groq_prompt = (
        f"{prompt}\n\nRespond with strict JSON adhering to the following JSON schema:\n{json_schema_str}"
    )

    groq_kwargs: Dict[str, Any] = {
        "model": settings.GROQ_MODEL,
        "messages": [{"role": "user", "content": groq_prompt}],
        "response_format": {"type": "json_object"},
        "max_tokens": 1024,
    }

    # Verify if model supports reasoning_effort parameter (gpt-oss, qwen, deepseek, r1 models)
    model_lower = settings.GROQ_MODEL.lower()
    if any(r in model_lower for r in ("gpt-oss", "qwen", "r1", "reasoning", "deepseek")):
        groq_kwargs["reasoning_effort"] = "low"

    response = client.chat.completions.create(**groq_kwargs)
    raw_text = response.choices[0].message.content or "{}"
    prompt_tokens = getattr(getattr(response, "usage", None), "prompt_tokens", None)
    completion_tokens = getattr(getattr(response, "usage", None), "completion_tokens", None)
    return raw_text, prompt_tokens, completion_tokens


def generate_json(prompt: str, schema: Type[T]) -> T:
    """
    Generates structured JSON adhering to the provided Pydantic schema.
    Uses circuit breaker, 20s timeouts, primary provider configuration,
    at most 1 retry per provider with 1s backoff, and raises AIUnavailableError if all fail.
    """
    global _ai_calls_total

    primary = (settings.LLM_PRIMARY_PROVIDER or "gemini").strip().lower()
    secondary = "groq" if primary == "gemini" else "gemini"

    # Determine order based on circuit breaker status
    providers_to_try: List[str] = []
    if is_provider_healthy(primary):
        providers_to_try.append(primary)
        if is_provider_healthy(secondary):
            providers_to_try.append(secondary)
    else:
        # Primary is unhealthy -> send call straight to secondary
        if is_provider_healthy(secondary):
            providers_to_try.append(secondary)
        else:
            # Both unhealthy in memory -> attempt primary as last resort
            providers_to_try.extend([primary, secondary])

    errors: List[str] = []

    for provider in providers_to_try:
        fallback_flag = (provider != primary)
        retries = 0

        # At most ONE retry (total up to 2 attempts per provider)
        for attempt in range(2):
            _ai_calls_total += 1
            start_time = time.perf_counter()
            raw_text = ""
            prompt_tokens = None
            completion_tokens = None

            try:
                if provider == "gemini":
                    raw_text, prompt_tokens, completion_tokens = _call_gemini(prompt, schema)
                else:
                    raw_text, prompt_tokens, completion_tokens = _call_groq(prompt, schema)

                validated = schema.model_validate_json(raw_text)
                duration_ms = (time.perf_counter() - start_time) * 1000.0
                logger.info(
                    "LLM call completed: provider=%s, duration_ms=%.2f, retries=%d, fallback=%s",
                    provider,
                    duration_ms,
                    retries,
                    fallback_flag,
                )
                return validated

            except (ValidationError, json.JSONDecodeError, ValueError) as val_err:
                errors.append(f"{provider} validation error: {val_err}")
                if attempt == 0:
                    retries += 1
                    time.sleep(1.0)
                    continue
                break

            except Exception as err:
                errors.append(f"{provider} error: {err}")
                is_transient = _is_transient_error(err)

                if is_transient:
                    if attempt == 0:
                        retries += 1
                        time.sleep(1.0)
                        continue
                    else:
                        # Failed after retry with 503/429/timeout -> mark unhealthy for 60s
                        mark_provider_unhealthy(provider, str(err))
                        break
                else:
                    # Non-transient error -> do not retry, move to next provider
                    break

    raise AIUnavailableError(f"All LLM providers failed: {'; '.join(errors)}")


def embed_text(text: str) -> List[float]:
    """
    Generates text embedding of exactly 1536 dimensions using Gemini embedding model.
    Uses output_dimensionality parameter.
    If the model cannot output 1536, raises ValueError.
    """
    if not settings.GEMINI_API_KEY:
        raise ValueError("GEMINI_API_KEY is not set")
    if not settings.GEMINI_EMBEDDING_MODEL:
        raise ValueError("GEMINI_EMBEDDING_MODEL is not configured in settings")

    from google import genai
    from google.genai import types

    client = genai.Client(
        api_key=settings.GEMINI_API_KEY,
        http_options=types.HttpOptions(timeout=20.0),
    )
    response = client.models.embed_content(
        model=settings.GEMINI_EMBEDDING_MODEL,
        contents=text,
        config=types.EmbedContentConfig(output_dimensionality=1536),
    )

    vector: Optional[List[float]] = None
    if hasattr(response, "embeddings") and response.embeddings:
        vector = response.embeddings[0].values
    elif hasattr(response, "embedding") and response.embedding:
        vector = response.embedding.values

    if not vector or len(vector) != 1536:
        raise ValueError(
            f"Embedding model returned dimension {len(vector) if vector else 0}, expected 1536"
        )

    return vector
