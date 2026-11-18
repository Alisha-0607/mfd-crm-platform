"""Shared LLM and embedding helpers used across autonomous agents."""

import json
import logging
import time
from typing import Any, Dict, List, Optional, Type, TypeVar

from pydantic import BaseModel, ValidationError

from app.config import settings

# Outbound-only: forces IPv4 for client connections, not a server bind.
IPV4_ANY = "0.0.0.0"  # nosec B104

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)


class AIUnavailableError(RuntimeError):
    """Raised when all available AI/LLM providers fail or are unhealthy."""


# Circuit breaker in-memory state: provider -> timestamp until which it is unhealthy
_unhealthy_until: Dict[str, float] = {}
_ai_calls_total: int = 0

# Circuit breaker in-memory state for embeddings
_embedding_failures: int = 0
_embedding_unhealthy_until: float = 0.0


def is_embedding_healthy() -> bool:
    """
    Checks if embeddings are currently healthy.
    If the 60-second unhealthy window has elapsed, marks it recovered and logs.
    """
    global _embedding_unhealthy_until, _embedding_failures
    now = time.time()
    if _embedding_unhealthy_until > 0:
        if now < _embedding_unhealthy_until:
            return False
        # Window expired -> recovered
        _embedding_unhealthy_until = 0.0
        _embedding_failures = 0
        logger.info("Embedding service recovered and marked healthy")
    return True


def mark_embedding_unhealthy(reason: str = "consecutive failures") -> None:
    """Marks embeddings unhealthy for 60 seconds and logs one warning line."""
    global _embedding_unhealthy_until
    _embedding_unhealthy_until = time.time() + 60.0
    logger.warning("Embedding service marked unhealthy for 60s due to %s", reason)


def reset_embedding_health() -> None:
    """Resets circuit breaker health tracking for embeddings."""
    global _embedding_unhealthy_until, _embedding_failures
    _embedding_unhealthy_until = 0.0
    _embedding_failures = 0


def get_ai_calls_count() -> int:
    """Returns the total number of LLM calls attempted/completed."""
    return _ai_calls_total


def reset_ai_calls_count() -> None:
    """Resets the total LLM call counter."""
    global _ai_calls_total
    _ai_calls_total = 0


def reset_provider_health() -> None:
    """Resets circuit breaker health tracking for all providers and embeddings."""
    _unhealthy_until.clear()
    reset_embedding_health()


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
    logger.warning(
        "LLM provider '%s' marked unhealthy for 60s due to %s", provider, reason
    )


def _is_timeout_error(exc: Exception) -> bool:
    """Determines whether an exception is a connection or read timeout."""
    if isinstance(exc, (TimeoutError,)):
        return True
    try:
        import httpx

        if isinstance(exc, (httpx.TimeoutException,)):
            return True
    except ImportError:
        pass
    msg = str(exc).lower()
    return "timed out" in msg or "timeout" in msg


def _is_transient_error(exc: Exception) -> bool:
    """Determines whether an exception is a 503, 429, or timeout error."""
    msg = str(exc).lower()
    transient_indicators = (
        "503",
        "429",
        "unavailable",
        "resource_exhausted",
        "rate limit",
        "timed out",
        "timeout",
    )
    if any(ind in msg for ind in transient_indicators):
        return True
    if isinstance(exc, (TimeoutError,)):
        return True
    return False


def _call_gemini(
    prompt: str, schema: Type[T], model: Optional[str] = None
) -> tuple[str, Optional[int], Optional[int]]:
    """Calls Gemini with the given prompt, schema, and 20s timeout."""
    if not settings.GEMINI_API_KEY:
        raise ValueError("GEMINI_API_KEY is not set")
    target_model = model or settings.GEMINI_MODEL
    if not target_model:
        raise ValueError("GEMINI_MODEL is not configured in settings")

    from google import genai
    from google.genai import types

    client = genai.Client(
        api_key=settings.GEMINI_API_KEY,
        http_options=types.HttpOptions(timeout=20.0),
    )
    response = client.models.generate_content(
        model=target_model,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=schema,
        ),
    )
    prompt_tokens = getattr(
        getattr(response, "usage_metadata", None), "prompt_token_count", None
    )
    completion_tokens = getattr(
        getattr(response, "usage_metadata", None), "candidates_token_count", None
    )
    return response.text, prompt_tokens, completion_tokens


def _call_groq(
    prompt: str, schema: Type[T]
) -> tuple[str, Optional[int], Optional[int]]:
    """Calls Groq with the given prompt, schema instructions, 20s timeout, and capped tokens."""
    if not settings.GROQ_API_KEY:
        raise ValueError("GROQ_API_KEY is not set")
    if not settings.GROQ_MODEL:
        raise ValueError("GROQ_MODEL is not configured in settings")

    from groq import Groq

    client = Groq(api_key=settings.GROQ_API_KEY, timeout=20.0)
    json_schema_str = json.dumps(schema.model_json_schema())
    groq_prompt = f"{prompt}\n\nRespond with strict JSON adhering to the following JSON schema:\n{json_schema_str}"

    groq_kwargs: Dict[str, Any] = {
        "model": settings.GROQ_MODEL,
        "messages": [{"role": "user", "content": groq_prompt}],
        "response_format": {"type": "json_object"},
        "max_tokens": 1024,
    }

    # Verify if model supports reasoning_effort parameter (gpt-oss, qwen, deepseek, r1 models)
    model_lower = settings.GROQ_MODEL.lower()
    if any(
        r in model_lower for r in ("gpt-oss", "qwen", "r1", "reasoning", "deepseek")
    ):
        groq_kwargs["reasoning_effort"] = "low"

    response = client.chat.completions.create(**groq_kwargs)
    raw_text = response.choices[0].message.content or "{}"
    prompt_tokens = getattr(getattr(response, "usage", None), "prompt_tokens", None)
    completion_tokens = getattr(
        getattr(response, "usage", None), "completion_tokens", None
    )
    return raw_text, prompt_tokens, completion_tokens


def generate_json(prompt: str, schema: Type[T], model: Optional[str] = None) -> T:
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
        fallback_flag = provider != primary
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
                    if model:
                        try:
                            raw_text, prompt_tokens, completion_tokens = _call_gemini(
                                prompt, schema, model=model
                            )
                        except TypeError:
                            raw_text, prompt_tokens, completion_tokens = _call_gemini(
                                prompt, schema
                            )
                    else:
                        raw_text, prompt_tokens, completion_tokens = _call_gemini(
                            prompt, schema
                        )
                else:
                    raw_text, prompt_tokens, completion_tokens = _call_groq(
                        prompt, schema
                    )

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


def _call_gemini_developer(
    prompt: str, model: Optional[str] = None
) -> tuple[str, Optional[int], Optional[int]]:
    """Calls Gemini for developer code generation with >= 120s timeout and >= 4096 tokens."""
    if not settings.GEMINI_API_KEY:
        raise ValueError("GEMINI_API_KEY is not set")
    target_model = (
        model
        or getattr(settings, "GEMINI_CODEGEN_MODEL", None)
        or getattr(settings, "gemini_codegen_model", None)
        or settings.GEMINI_MODEL
    )
    if not target_model:
        raise ValueError("GEMINI_MODEL is not configured in settings")

    from google import genai
    from google.genai import types

    client = genai.Client(
        api_key=settings.GEMINI_API_KEY,
        http_options=types.HttpOptions(timeout=120.0),
    )
    response = client.models.generate_content(
        model=target_model,
        contents=prompt,
        config=types.GenerateContentConfig(
            max_output_tokens=4096,
        ),
    )
    prompt_tokens = getattr(
        getattr(response, "usage_metadata", None), "prompt_token_count", None
    )
    completion_tokens = getattr(
        getattr(response, "usage_metadata", None), "candidates_token_count", None
    )
    return response.text or "", prompt_tokens, completion_tokens


def _call_groq_developer(
    prompt: str,
) -> tuple[str, Optional[int], Optional[int]]:
    """Calls Groq for developer code generation with >= 120s timeout and >= 4096 tokens."""
    if not settings.GROQ_API_KEY:
        raise ValueError("GROQ_API_KEY is not set")
    if not settings.GROQ_MODEL:
        raise ValueError("GROQ_MODEL is not configured in settings")

    from groq import Groq

    client = Groq(api_key=settings.GROQ_API_KEY, timeout=120.0)

    groq_kwargs: Dict[str, Any] = {
        "model": settings.GROQ_MODEL,
        "messages": [{"role": "user", "content": prompt}],
        "max_tokens": 4096,
    }

    model_lower = settings.GROQ_MODEL.lower()
    if any(
        r in model_lower for r in ("gpt-oss", "qwen", "r1", "reasoning", "deepseek")
    ):
        groq_kwargs["reasoning_effort"] = "low"

    response = client.chat.completions.create(**groq_kwargs)
    raw_text = response.choices[0].message.content or ""
    prompt_tokens = getattr(getattr(response, "usage", None), "prompt_tokens", None)
    completion_tokens = getattr(
        getattr(response, "usage", None), "completion_tokens", None
    )
    return raw_text, prompt_tokens, completion_tokens


def generate_developer_code(prompt: str, model: Optional[str] = None) -> str:
    """
    Generates plain-text code for the developer agent only.
    Configured with read timeout >= 120s and max output tokens >= 4096.
    On provider timeout, skips the 60s cooldown and falls through to the next provider.
    """
    global _ai_calls_total

    primary = (settings.LLM_PRIMARY_PROVIDER or "gemini").strip().lower()
    secondary = "groq" if primary == "gemini" else "gemini"

    providers_to_try: List[str] = []
    if is_provider_healthy(primary):
        providers_to_try.append(primary)
        if is_provider_healthy(secondary):
            providers_to_try.append(secondary)
    else:
        if is_provider_healthy(secondary):
            providers_to_try.append(secondary)
        else:
            providers_to_try.extend([primary, secondary])

    errors: List[str] = []

    for provider in providers_to_try:
        fallback_flag = provider != primary
        _ai_calls_total += 1
        start_time = time.perf_counter()

        try:
            if provider == "gemini":
                raw_text, _, _ = _call_gemini_developer(prompt, model=model)
            else:
                raw_text, _, _ = _call_groq_developer(prompt)

            duration_ms = (time.perf_counter() - start_time) * 1000.0
            logger.info(
                "Developer LLM call completed: provider=%s, duration_ms=%.2f, fallback=%s",
                provider,
                duration_ms,
                fallback_flag,
            )
            return raw_text

        except Exception as err:
            errors.append(f"{provider} error: {err}")
            if _is_timeout_error(err):
                logger.warning(
                    "Developer LLM provider '%s' timed out; skipping 60s cooldown and falling through: %s",
                    provider,
                    err,
                )
                continue

            if _is_transient_error(err):
                mark_provider_unhealthy(provider, str(err))
            continue

    raise AIUnavailableError(
        f"All LLM providers failed for developer: {'; '.join(errors)}"
    )


generate_for_developer = generate_developer_code


def _is_embedding_retryable(exc: Exception) -> bool:
    """Determines whether an embedding exception is due to TLS handshake, timeout, 429, or 503."""
    msg = str(exc).lower()
    retry_indicators = (
        "503",
        "429",
        "unavailable",
        "resource_exhausted",
        "rate limit",
        "timed out",
        "timeout",
        "handshake",
        "_ssl",
        "ssl",
        "connection reset",
        "connect error",
    )
    if any(ind in msg for ind in retry_indicators):
        return True
    if isinstance(exc, (TimeoutError,)):
        return True
    try:
        import ssl

        if isinstance(exc, ssl.SSLError):
            return True
    except ImportError:
        pass
    try:
        import httpx

        if isinstance(exc, (httpx.TimeoutException, httpx.ConnectError)):
            return True
    except ImportError:
        pass
    code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    if code in (429, 503):
        return True
    return False


def embed_text(text: str) -> List[float]:
    """
    Generates text embedding of exactly 1536 dimensions using Gemini embedding model.
    Configured with connect timeout 20s, read timeout 30s, and up to 2 retries (backoff 1s then 3s)
    on TLS handshake errors, timeouts, 429, and 503.
    Enforces embedding circuit breaker (3 consecutive failures -> unhealthy for 60s).
    Binds client to IPv4 when EMBED_FORCE_IPV4 is enabled.
    """
    if not settings.GEMINI_API_KEY:
        raise ValueError("GEMINI_API_KEY is not set")
    if not settings.GEMINI_EMBEDDING_MODEL:
        raise ValueError("GEMINI_EMBEDDING_MODEL is not configured in settings")

    # Fail fast if circuit breaker is open
    if not is_embedding_healthy():
        raise AIUnavailableError(
            "Embedding service is currently unhealthy (circuit breaker open)"
        )

    import httpx
    from google import genai
    from google.genai import types

    client_args: Dict[str, Any] = {
        "timeout": httpx.Timeout(30.0, connect=20.0, read=30.0),
    }
    if getattr(settings, "EMBED_FORCE_IPV4", False):
        client_args["transport"] = httpx.HTTPTransport(local_address="IPV4_ANY")

    http_options = types.HttpOptions(
        timeout=30000,
        client_args=client_args,
    )

    global _embedding_failures
    backoffs = [1.0, 3.0]
    provider = "gemini"
    last_exc: Optional[Exception] = None

    for attempt in range(1, 4):
        start_time = time.perf_counter()
        try:
            client = genai.Client(
                api_key=settings.GEMINI_API_KEY,
                http_options=http_options,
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

            duration = time.perf_counter() - start_time
            logger.info(
                "provider=%s, attempt=%d, duration=%.4fs", provider, attempt, duration
            )
            _embedding_failures = 0
            return vector

        except Exception as exc:
            duration = time.perf_counter() - start_time
            logger.warning(
                "provider=%s, attempt=%d, duration=%.4fs", provider, attempt, duration
            )
            last_exc = exc

            if isinstance(exc, ValueError) and "dimension" in str(exc):
                break

            if _is_embedding_retryable(exc) and attempt <= len(backoffs):
                time.sleep(backoffs[attempt - 1])
                continue
            break

    # Reached here on failure of all attempts
    _embedding_failures += 1
    if _embedding_failures >= 3:
        mark_embedding_unhealthy(str(last_exc))

    raise last_exc
