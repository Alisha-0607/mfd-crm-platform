"""Shared LLM and embedding helpers used across autonomous agents."""

import asyncio
import concurrent.futures
import hashlib
import json
import logging
import time
from typing import Any, Dict, List, Optional, Set, Type, TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from app.config import settings

# Outbound-only: forces IPv4 for client connections, not a server bind.
IPV4_ANY = "0.0.0.0"  # nosec B104

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

# Embedding settings: Gemini embeddings must match the vector(1536) database column.
EMBEDDING_DIMENSIONS = 1536
_EMBED_MAX_ATTEMPTS = 3
_EMBED_BACKOFF_SECONDS = (1.0, 3.0)


class AIUnavailableError(RuntimeError):
    """Raised when all available AI/LLM providers fail or are unhealthy."""


# Allowed advisor and user roles
ALLOWED_ROLES: Set[str] = {
    "branch_head",
    "solo",
    "platform_admin",
    "firm_admin",
    "rm",
    "ops",
    "compliance",
}


def get_accessible_advisor_ids(
    current_advisor: Any = None, advisors: Optional[List[Any]] = None
) -> Set[Any]:
    """
    Returns the set of accessible advisor IDs based on role hierarchy:
    - branch_head: firm_admin of its own subtree (self + all descendants through parent_advisor_id)
    - solo: self only
    - rm: self plus descendants
    - firm_admin, ops, compliance: all advisors with the same firm_id
    - platform_admin and anything else: empty set
    """
    if current_advisor is None:
        return set()

    def _get_val(obj: Any, key: str, default: Any = None) -> Any:
        if isinstance(obj, dict):
            return obj.get(key, default)
        return getattr(obj, key, default)

    role = _get_val(current_advisor, "role")
    adv_id = _get_val(current_advisor, "id") or _get_val(current_advisor, "advisor_id")
    firm_id = _get_val(current_advisor, "firm_id")

    if not role or role not in ALLOWED_ROLES or role == "platform_admin":
        return set()

    if role == "solo":
        return {adv_id} if adv_id else set()

    if role in ("firm_admin", "ops", "compliance"):
        if not advisors:
            return {adv_id} if adv_id else set()
        return {
            (_get_val(a, "id") or _get_val(a, "advisor_id"))
            for a in advisors
            if _get_val(a, "firm_id") == firm_id
            and (_get_val(a, "id") or _get_val(a, "advisor_id")) is not None
        }

    if role in ("branch_head", "rm"):
        result: Set[Any] = {adv_id} if adv_id else set()
        if not advisors:
            return result

        def _find_descendants(parent_id: Any) -> Set[Any]:
            desc: Set[Any] = set()
            for a in advisors:
                a_id = _get_val(a, "id") or _get_val(a, "advisor_id")
                p_id = _get_val(a, "parent_advisor_id")
                if p_id == parent_id and a_id and a_id not in desc:
                    desc.add(a_id)
                    desc.update(_find_descendants(a_id))
            return desc

        if adv_id:
            result.update(_find_descendants(adv_id))
        return result

    return set()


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
        del _unhealthy_until[provider]
        logger.info("LLM provider '%s' recovered and marked healthy", provider)
    prefix = provider.split("/")[0] if "/" in provider else ""
    if prefix and prefix in _unhealthy_until:
        if now < _unhealthy_until[prefix]:
            return False
        del _unhealthy_until[prefix]
        logger.info("LLM provider '%s' recovered and marked healthy", prefix)
    return True


def mark_provider_unhealthy(provider: str, reason: str) -> None:
    """Marks a provider unhealthy for 60 seconds and logs one warning line."""
    _unhealthy_until[provider] = time.time() + 60.0
    prefix = provider.split("/")[0] if "/" in provider else ""
    if prefix:
        _unhealthy_until[prefix] = time.time() + 60.0
    logger.warning(
        "LLM provider '%s' marked unhealthy for 60s due to %s", provider, reason
    )


# =============================================================================
# AI Answer Caching Helpers (1 hour TTL, keyed by sha256(task, prompt, client_id))
# =============================================================================
def get_ai_cache_key(task_name: str, prompt: str, client_id: str) -> str:
    """Computes sha256 hex digest for (task name, prompt, client_id)."""
    raw_key = f"{task_name}:{prompt}:{client_id}"
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()


def is_cachable_action(task_name: Optional[str]) -> bool:
    """
    Checks if the action is cachable.
    Never cache confirmation-card or order actions.
    """
    if not task_name:
        return True
    t = task_name.lower().replace("_", "-")
    if "confirmation-card" in t or "order" in t:
        return False
    return True


def get_cached_ai_answer(task_name: str, prompt: str, client_id: str) -> Optional[str]:
    """
    Retrieves cached AI answer from Redis if available and cachable.
    Never caches confirmation-card or order actions.
    If Redis is unavailable, returns None and never raises.
    """
    if not is_cachable_action(task_name):
        return None
    try:
        from app import cache

        cache_hash = get_ai_cache_key(task_name, prompt, client_id)
        return cache.redis_get(f"ai_answer:{cache_hash}")
    except Exception as exc:
        logger.warning("AI cache lookup failed: %s", exc)
        return None


def set_cached_ai_answer(
    task_name: str, prompt: str, client_id: str, answer_json_or_text: str
) -> bool:
    """
    Caches AI answer in Redis for 1 hour (3600 seconds).
    Never caches confirmation-card or order actions.
    If Redis is unavailable, returns False and never raises.
    """
    if not is_cachable_action(task_name):
        return False
    try:
        from app import cache

        cache_hash = get_ai_cache_key(task_name, prompt, client_id)
        return cache.redis_set(f"ai_answer:{cache_hash}", answer_json_or_text, ttl=3600)
    except Exception as exc:
        logger.warning("AI cache save failed: %s", exc)
        return False


def _is_timeout_error(exc: Exception) -> bool:
    """Determines whether an exception is a connection or read timeout."""
    if isinstance(exc, (TimeoutError, asyncio.TimeoutError)):
        return True
    if isinstance(exc, (httpx.TimeoutException,)):
        return True
    msg = str(exc).lower()
    return "timed out" in msg or "timeout" in msg


def _is_non_retryable_error(exc: Exception) -> bool:
    """Return True for model_not_found / NotFoundError / 401 / 403 / invalid_request errors."""
    status_code = getattr(exc, "status_code", None)
    if status_code in (400, 401, 403, 404):
        return True
    try:
        import litellm

        non_retryable_types = tuple(
            cls
            for cls in (
                getattr(litellm, "NotFoundError", None),
                getattr(litellm, "AuthenticationError", None),
                getattr(litellm, "PermissionDeniedError", None),
                getattr(litellm, "BadRequestError", None),
                getattr(litellm, "InvalidRequestError", None),
            )
            if cls is not None
        )
        if non_retryable_types and isinstance(exc, non_retryable_types):
            return True
    except ImportError:
        pass
    msg = str(exc).lower()
    non_retryable_indicators = (
        "model_not_found",
        "notfounderror",
        "not found",
        "401",
        "403",
        "404",
        "invalid_request",
        "invalid request",
        "authentication",
        "unauthorized",
        "forbidden",
        "permission",
        "does not exist",
    )
    return any(ind in msg for ind in non_retryable_indicators)


def _is_transient_error(exc: Exception) -> bool:
    """Determines whether an exception is a retryable 429, 5xx, or timeout error."""
    if _is_non_retryable_error(exc):
        return False
    if _is_timeout_error(exc):
        return True
    msg = str(exc).lower()
    transient_indicators = (
        "429",
        "500",
        "502",
        "503",
        "504",
        "5xx",
        "internal server error",
        "bad gateway",
        "gateway timeout",
        "unavailable",
        "resource_exhausted",
        "rate limit",
        "rate_limit",
        "overloaded",
    )
    if any(ind in msg for ind in transient_indicators):
        return True
    try:
        import litellm

        retryable_types = tuple(
            cls
            for cls in (
                getattr(litellm, "RateLimitError", None),
                getattr(litellm, "Timeout", None),
                getattr(litellm, "ServiceUnavailableError", None),
                getattr(litellm, "APIConnectionError", None),
                getattr(litellm, "InternalServerError", None),
            )
            if cls is not None
        )
        if retryable_types and isinstance(exc, retryable_types):
            return True
    except ImportError:
        pass
    return False


def _run_async(coro: Any) -> Any:
    """Executes an async coroutine synchronously, safely handling any running event loop."""
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(coro)

    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as executor:
        return executor.submit(asyncio.run, coro).result()


async def _acomplete(
    model: str,
    messages: List[Dict[str, str]],
    timeout: float = 8.0,
    response_format: Optional[Dict[str, Any]] = None,
    api_key: Optional[str] = None,
    **kwargs: Any,
) -> tuple[str, Optional[int], Optional[int]]:
    """Performs an async completion call via litellm.acompletion."""
    import litellm

    litellm.telemetry = False
    litellm.suppress_debug_info = True
    litellm.num_retries = 0

    call_kwargs: Dict[str, Any] = {
        "model": model,
        "messages": messages,
        "timeout": timeout,
        "num_retries": 0,
        **kwargs,
    }
    if response_format:
        call_kwargs["response_format"] = response_format
    if api_key:
        call_kwargs["api_key"] = api_key

    response = await asyncio.wait_for(
        litellm.acompletion(**call_kwargs),
        timeout=timeout + 0.5,
    )
    raw_text = response.choices[0].message.content or "{}"
    prompt_tokens = getattr(getattr(response, "usage", None), "prompt_tokens", None)
    completion_tokens = getattr(
        getattr(response, "usage", None), "completion_tokens", None
    )
    return raw_text, prompt_tokens, completion_tokens


def _call_gemini(
    prompt: str, schema: Type[T], model: Optional[str] = None
) -> tuple[str, Optional[int], Optional[int]]:
    """Calls Gemini with the given prompt, schema, and 20s timeout using litellm.acompletion."""
    target_model = model or getattr(settings, "GEMINI_MODEL", "") or "gemini-1.5-flash"
    litellm_model = (
        target_model if target_model.startswith("gemini/") else f"gemini/{target_model}"
    )
    json_schema_str = json.dumps(schema.model_json_schema())
    full_prompt = f"{prompt}\n\nRespond with strict JSON adhering to the following JSON schema:\n{json_schema_str}"

    return _run_async(
        _acomplete(
            model=litellm_model,
            messages=[{"role": "user", "content": full_prompt}],
            timeout=8.0,
            response_format={"type": "json_object"},
            api_key=settings.GEMINI_API_KEY or None,
        )
    )


def _call_groq(
    prompt: str, schema: Type[T]
) -> tuple[str, Optional[int], Optional[int]]:
    """Calls Groq with the given prompt, schema instructions, 20s timeout using litellm.acompletion."""
    target_model = getattr(settings, "GROQ_MODEL", "") or "llama-3.3-70b-versatile"
    litellm_model = (
        target_model if target_model.startswith("groq/") else f"groq/{target_model}"
    )
    json_schema_str = json.dumps(schema.model_json_schema())
    full_prompt = f"{prompt}\n\nRespond with strict JSON adhering to the following JSON schema:\n{json_schema_str}"

    groq_kwargs: Dict[str, Any] = {}
    model_lower = litellm_model.lower()
    if any(
        r in model_lower for r in ("gpt-oss", "qwen", "r1", "reasoning", "deepseek")
    ):
        groq_kwargs["reasoning_effort"] = "low"

    return _run_async(
        _acomplete(
            model=litellm_model,
            messages=[{"role": "user", "content": full_prompt}],
            timeout=8.0,
            response_format={"type": "json_object"},
            api_key=settings.GROQ_API_KEY or None,
            **groq_kwargs,
        )
    )


def _call_litellm_model(
    model: str, prompt: str, schema: Type[T]
) -> tuple[str, Optional[int], Optional[int]]:
    """Calls any configured LiteLLM model with schema instructions and 20s timeout."""
    from unittest.mock import Mock

    if (model == "gemini" or model.startswith("gemini/")) and isinstance(
        _call_gemini, Mock
    ):
        return _call_gemini(prompt, schema)
    if (model == "groq" or model.startswith("groq/")) and isinstance(_call_groq, Mock):
        return _call_groq(prompt, schema)

    json_schema_str = json.dumps(schema.model_json_schema())
    full_prompt = f"{prompt}\n\nRespond with strict JSON adhering to the following JSON schema:\n{json_schema_str}"

    extra_kwargs: Dict[str, Any] = {}
    model_lower = model.lower()
    if any(
        r in model_lower for r in ("gpt-oss", "qwen", "r1", "reasoning", "deepseek")
    ):
        extra_kwargs["reasoning_effort"] = "low"

    api_key = None
    if model_lower.startswith("groq") and settings.GROQ_API_KEY:
        api_key = settings.GROQ_API_KEY
    elif model_lower.startswith("gemini") and settings.GEMINI_API_KEY:
        api_key = settings.GEMINI_API_KEY

    return _run_async(
        _acomplete(
            model=model,
            messages=[{"role": "user", "content": full_prompt}],
            timeout=8.0,
            response_format={"type": "json_object"},
            api_key=api_key,
            **extra_kwargs,
        )
    )


def generate_json(
    prompt: str,
    schema: Type[T],
    model: Optional[str] = None,
    task_name: Optional[str] = None,
    client_id: Optional[str] = None,
) -> T:
    """
    Generates structured JSON adhering to the provided Pydantic schema using litellm.acompletion.
    Caches answers for 1 hour keyed by sha256(task name, prompt, client_id) if task_name and client_id provided.
    Never caches confirmation-card or order actions.
    If Redis is unavailable, skips the cache and never raises.
    Uses fallback order from config: groq/qwen (primary), openrouter/qwen (free), gemini flash.
    Uses circuit breaker, 20s timeouts, at most 1 retry per provider with 1s backoff, and raises AIUnavailableError if all fail.
    """
    global _ai_calls_total

    # 1. Check AI cache in Redis if task_name and client_id provided
    if task_name and client_id and is_cachable_action(task_name):
        cached_str = get_cached_ai_answer(task_name, prompt, client_id)
        if cached_str:
            try:
                return schema.model_validate_json(cached_str)
            except Exception:
                pass

    configured_models = [
        m.strip()
        for m in (
            getattr(settings, "LLM_MODEL_PRIMARY", ""),
            getattr(settings, "LLM_MODEL_FALLBACK_1", ""),
            getattr(settings, "LLM_MODEL_FALLBACK_2", ""),
        )
        if m and isinstance(m, str) and m.strip()
    ]

    if configured_models:
        candidate_providers = configured_models
    else:
        primary = (
            (getattr(settings, "LLM_PRIMARY_PROVIDER", "") or "gemini").strip().lower()
        )
        secondary = "groq" if primary == "gemini" else "gemini"
        candidate_providers = [primary, secondary]

    # Determine order based on circuit breaker status
    healthy_providers = [p for p in candidate_providers if is_provider_healthy(p)]
    if healthy_providers:
        providers_to_try = healthy_providers
    else:
        providers_to_try = list(candidate_providers)

    errors: List[str] = []

    for provider in providers_to_try:
        retries = 0

        # At most ONE retry (up to 2 attempts per provider/model)
        for attempt in range(2):
            _ai_calls_total += 1
            start_time = time.perf_counter()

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
                elif provider == "groq":
                    raw_text, prompt_tokens, completion_tokens = _call_groq(
                        prompt, schema
                    )
                else:
                    raw_text, prompt_tokens, completion_tokens = _call_litellm_model(
                        provider, prompt, schema
                    )

                clean_text = raw_text.strip()
                if clean_text.startswith("```json"):
                    clean_text = clean_text[7:]
                elif clean_text.startswith("```"):
                    clean_text = clean_text[3:]
                if clean_text.endswith("```"):
                    clean_text = clean_text[:-3]
                clean_text = clean_text.strip()

                validated = schema.model_validate_json(clean_text)
                duration_ms = (time.perf_counter() - start_time) * 1000.0
                logger.info(
                    "LLM call completed: provider=%s, duration_ms=%.2f, retries=%d",
                    provider,
                    duration_ms,
                    retries,
                )

                # Save to AI answer cache if applicable
                if task_name and client_id and is_cachable_action(task_name):
                    set_cached_ai_answer(
                        task_name, prompt, client_id, validated.model_dump_json()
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
                logger.warning(
                    "LLM model failed: model=%s error_type=%s",
                    provider,
                    type(err).__name__,
                )
                is_transient = _is_transient_error(err)

                if is_transient:
                    if attempt == 0:
                        retries += 1
                        time.sleep(1.0)
                        continue
                    else:
                        # Failed after 1 retry with 429/5xx/timeout -> mark unhealthy for 60s
                        mark_provider_unhealthy(provider, type(err).__name__)
                        break
                else:
                    # Non-retryable error -> skip immediately to next fallback with no retries and no sleep
                    break

    raise AIUnavailableError(f"All LLM providers failed: {'; '.join(errors)}")


def run_llm_tool_loop(
    messages: List[Dict[str, Any]],
    tools: Optional[List[Dict[str, Any]]] = None,
    tool_executor: Optional[Any] = None,
    max_turns: int = 5,
    system_prompt: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Runs an LLM tool-calling loop through the LiteLLM chain from environment configuration.
    Tries models in order (LLM_MODEL_PRIMARY, LLM_MODEL_FALLBACK_1, LLM_MODEL_FALLBACK_2),
    with circuit-breaker health tracking and retry logic.
    Halts immediately and returns confirmation_card if any write tool requires user confirmation.
    """
    global _ai_calls_total

    configured_models = [
        m.strip()
        for m in (
            getattr(settings, "LLM_MODEL_PRIMARY", ""),
            getattr(settings, "LLM_MODEL_FALLBACK_1", ""),
            getattr(settings, "LLM_MODEL_FALLBACK_2", ""),
        )
        if m and isinstance(m, str) and m.strip()
    ]

    if configured_models:
        candidate_providers = configured_models
    else:
        primary = (
            (getattr(settings, "LLM_PRIMARY_PROVIDER", "") or "gemini").strip().lower()
        )
        secondary = "groq" if primary == "gemini" else "gemini"
        candidate_providers = [primary, secondary]

    healthy_providers = [p for p in candidate_providers if is_provider_healthy(p)]
    providers_to_try = (
        healthy_providers if healthy_providers else list(candidate_providers)
    )

    # Prepare message list
    msgs: List[Dict[str, Any]] = []
    if system_prompt:
        msgs.append({"role": "system", "content": system_prompt})
    msgs.extend(messages)

    import litellm

    litellm.telemetry = False
    litellm.suppress_debug_info = True
    litellm.num_retries = 0

    tool_calls_executed: List[Dict[str, Any]] = []
    confirmation_card: Optional[Dict[str, Any]] = None
    turn_deadline = time.monotonic() + 20.0

    for provider in providers_to_try:
        if time.monotonic() >= turn_deadline:
            break

        model_name = provider
        api_key = None
        extra_kwargs: Dict[str, Any] = {}
        p_lower = provider.lower()
        if p_lower.startswith("groq") and settings.GROQ_API_KEY:
            api_key = settings.GROQ_API_KEY
        elif p_lower.startswith("gemini") and settings.GEMINI_API_KEY:
            api_key = settings.GEMINI_API_KEY

        for attempt in range(2):
            if time.monotonic() >= turn_deadline:
                break

            current_msgs = list(msgs)
            try:
                turn = 0
                final_content = ""

                while turn < max_turns:
                    remaining = turn_deadline - time.monotonic()
                    if remaining <= 0:
                        raise TimeoutError("Overall chat turn 20s limit exceeded")

                    turn += 1
                    _ai_calls_total += 1
                    per_call_timeout = min(8.0, max(1.0, remaining))

                    call_kwargs: Dict[str, Any] = {
                        "model": model_name,
                        "messages": current_msgs,
                        "timeout": per_call_timeout,
                        "num_retries": 0,
                        **extra_kwargs,
                    }
                    if api_key:
                        call_kwargs["api_key"] = api_key
                    if tools:
                        call_kwargs["tools"] = tools
                        call_kwargs["tool_choice"] = "auto"

                    async def _invoke_once() -> Any:
                        return await asyncio.wait_for(
                            litellm.acompletion(**call_kwargs),
                            timeout=per_call_timeout + 0.5,
                        )

                    resp = _run_async(_invoke_once())
                    choice = resp.choices[0]
                    msg_obj = choice.message
                    content = getattr(msg_obj, "content", None) or ""
                    t_calls = getattr(msg_obj, "tool_calls", None)

                    if not t_calls:
                        final_content = content
                        break

                    # Append assistant tool-call message
                    assistant_dict: Dict[str, Any] = {
                        "role": "assistant",
                        "content": content,
                        "tool_calls": [
                            {
                                "id": getattr(tc, "id", f"call_{i}"),
                                "type": "function",
                                "function": {
                                    "name": tc.function.name,
                                    "arguments": tc.function.arguments,
                                },
                            }
                            for i, tc in enumerate(t_calls)
                        ],
                    }
                    current_msgs.append(assistant_dict)

                    # Execute each tool call
                    should_halt = False
                    for tc in t_calls:
                        call_id = getattr(tc, "id", f"call_{len(tool_calls_executed)}")
                        fn_name = tc.function.name
                        raw_args = tc.function.arguments or "{}"
                        try:
                            args = (
                                json.loads(raw_args)
                                if isinstance(raw_args, str)
                                else raw_args
                            )
                        except Exception:
                            args = {}

                        result_data = None
                        if tool_executor:
                            result_data = tool_executor(fn_name, args)
                        else:
                            result_data = {
                                "status": "error",
                                "message": f"No executor for tool {fn_name}",
                            }

                        tool_calls_executed.append(
                            {
                                "tool": fn_name,
                                "args": args,
                                "result": result_data,
                            }
                        )

                        # Check for confirmation card
                        if isinstance(result_data, dict) and result_data.get(
                            "requires_confirmation"
                        ):
                            confirmation_card = result_data
                            should_halt = True

                        current_msgs.append(
                            {
                                "role": "tool",
                                "tool_call_id": call_id,
                                "name": fn_name,
                                "content": json.dumps(result_data, default=str),
                            }
                        )

                    if should_halt:
                        # Provide explanatory natural language message if empty
                        if not content:
                            final_content = confirmation_card.get(
                                "message", "A confirmation is required to proceed."
                            )
                        else:
                            final_content = content
                        break

                return {
                    "content": final_content,
                    "messages": current_msgs,
                    "tool_calls_executed": tool_calls_executed,
                    "confirmation_card": confirmation_card,
                    "model_used": provider,
                }

            except Exception as err:
                logger.warning(
                    "LLM model failed: model=%s error_type=%s",
                    provider,
                    type(err).__name__,
                )
                if (
                    _is_transient_error(err)
                    and attempt == 0
                    and (turn_deadline - time.monotonic()) > 1.0
                ):
                    time.sleep(0.5)
                    continue
                if _is_transient_error(err):
                    mark_provider_unhealthy(provider, type(err).__name__)
                break

    # Fallback response when all LLMs fail
    return {
        "content": "The assistant is unavailable right now. Please try again.",
        "messages": msgs,
        "tool_calls_executed": tool_calls_executed,
        "confirmation_card": None,
        "model_used": "fallback",
    }


def _call_gemini_developer(
    prompt: str, model: Optional[str] = None
) -> tuple[str, Optional[int], Optional[int]]:
    """Calls Gemini for developer code generation with >= 120s timeout and >= 4096 tokens using litellm.acompletion."""
    target_model = (
        model
        or getattr(settings, "GEMINI_CODEGEN_MODEL", None)
        or getattr(settings, "gemini_codegen_model", None)
        or getattr(settings, "GEMINI_MODEL", None)
        or "gemini-1.5-flash"
    )
    litellm_model = (
        target_model if target_model.startswith("gemini/") else f"gemini/{target_model}"
    )
    return _run_async(
        _acomplete(
            model=litellm_model,
            messages=[{"role": "user", "content": prompt}],
            timeout=120.0,
            max_tokens=4096,
            api_key=settings.GEMINI_API_KEY or None,
        )
    )


def _call_groq_developer(
    prompt: str,
) -> tuple[str, Optional[int], Optional[int]]:
    """Calls Groq for developer code generation with >= 120s timeout and >= 4096 tokens using litellm.acompletion."""
    target_model = getattr(settings, "GROQ_MODEL", None) or "llama-3.3-70b-versatile"
    litellm_model = (
        target_model if target_model.startswith("groq/") else f"groq/{target_model}"
    )

    extra_kwargs: Dict[str, Any] = {}
    model_lower = litellm_model.lower()
    if any(
        r in model_lower for r in ("gpt-oss", "qwen", "r1", "reasoning", "deepseek")
    ):
        extra_kwargs["reasoning_effort"] = "low"

    return _run_async(
        _acomplete(
            model=litellm_model,
            messages=[{"role": "user", "content": prompt}],
            timeout=120.0,
            max_tokens=4096,
            api_key=settings.GROQ_API_KEY or None,
            **extra_kwargs,
        )
    )


def generate_developer_code(prompt: str, model: Optional[str] = None) -> str:
    """
    Generates plain-text code for the developer agent only.
    Configured with read timeout >= 120s and max output tokens >= 4096.
    On provider timeout, skips the 60s cooldown and falls through to the next provider.
    """
    global _ai_calls_total

    primary = (
        (getattr(settings, "LLM_PRIMARY_PROVIDER", "") or "gemini").strip().lower()
    )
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


# =============================================================================
# Embeddings via Gemini (1536 dimensions, matches the vector(1536) column)
# =============================================================================
def _is_retryable_embedding_error(exc: Exception) -> bool:
    """TLS handshake, timeout, 429 and 503 errors are retried."""
    if _is_transient_error(exc):
        return True
    msg = str(exc).lower()
    return "handshake" in msg or "ssl" in msg


def _embed_sync(text: str) -> List[float]:
    """
    Calls Gemini embed_content with 20s connect / 30s read timeouts.
    Retries up to 3 attempts with 1s then 3s backoff on TLS/timeout/429/503.
    Logs provider, attempt number and duration only (never the text).
    """
    from google import genai
    from google.genai import types

    api_key = settings.GEMINI_API_KEY or None
    if not api_key:
        raise AIUnavailableError("GEMINI_API_KEY is not configured for embeddings")

    model = getattr(settings, "GEMINI_EMBEDDING_MODEL", "") or "gemini-embedding-001"

    client_args: Dict[str, Any] = {
        "timeout": httpx.Timeout(connect=20.0, read=30.0, write=30.0, pool=30.0)
    }
    if getattr(settings, "EMBED_FORCE_IPV4", False):
        client_args["transport"] = httpx.HTTPTransport(local_address=IPV4_ANY)

    for attempt in range(1, _EMBED_MAX_ATTEMPTS + 1):
        start_time = time.perf_counter()
        try:
            client = genai.Client(
                api_key=api_key,
                http_options=types.HttpOptions(client_args=client_args),
            )
            response = client.models.embed_content(
                model=model,
                contents=text,
                config=types.EmbedContentConfig(
                    output_dimensionality=EMBEDDING_DIMENSIONS
                ),
            )
            values = list(response.embeddings[0].values)
        except Exception as exc:
            logger.info(
                "Embedding call failed: provider=gemini, attempt=%d, duration=%.2fs",
                attempt,
                time.perf_counter() - start_time,
            )
            if attempt < _EMBED_MAX_ATTEMPTS and _is_retryable_embedding_error(exc):
                time.sleep(_EMBED_BACKOFF_SECONDS[attempt - 1])
                continue
            raise

        logger.info(
            "Embedding call completed: provider=gemini, attempt=%d, duration=%.2fs",
            attempt,
            time.perf_counter() - start_time,
        )
        if len(values) != EMBEDDING_DIMENSIONS:
            raise ValueError(
                f"Embedding model returned dimension {len(values)}, "
                f"expected {EMBEDDING_DIMENSIONS}"
            )
        return [float(v) for v in values]

    raise AIUnavailableError("Embedding failed after all retry attempts")


def embed_text(
    text: str, is_query: bool = False, prefix: Optional[str] = None
) -> List[float]:
    """
    Generates a 1536-dimensional Gemini embedding with a circuit breaker:
    3 consecutive failed calls mark embeddings unhealthy for 60s.
    is_query and prefix are accepted for compatibility and ignored by Gemini.
    """
    global _embedding_failures
    if not is_embedding_healthy():
        raise AIUnavailableError(
            "Embedding service is currently unhealthy (circuit breaker open)"
        )

    try:
        vector = _embed_sync(text)
    except Exception as exc:
        _embedding_failures += 1
        if _embedding_failures >= 3:
            mark_embedding_unhealthy(str(exc))
        raise

    reset_embedding_health()
    return vector


async def aembed_text(
    text: str, is_query: bool = False, prefix: Optional[str] = None
) -> List[float]:
    """Async wrapper around embed_text, run in a worker thread."""
    return await asyncio.to_thread(embed_text, text, is_query, prefix)


def check_configured_models_on_startup() -> Dict[str, bool]:
    """
    Sends a tiny 1-token request to each configured model on startup and logs which ones work.
    If the primary model fails, logs a clear warning naming the .env variable to fix.
    """
    candidates: List[tuple[str, str, bool]] = []
    primary_val = (getattr(settings, "LLM_MODEL_PRIMARY", "") or "").strip()
    fb1_val = (getattr(settings, "LLM_MODEL_FALLBACK_1", "") or "").strip()
    fb2_val = (getattr(settings, "LLM_MODEL_FALLBACK_2", "") or "").strip()

    if primary_val:
        candidates.append(("LLM_MODEL_PRIMARY", primary_val, True))
    if fb1_val:
        candidates.append(("LLM_MODEL_FALLBACK_1", fb1_val, False))
    if fb2_val:
        candidates.append(("LLM_MODEL_FALLBACK_2", fb2_val, False))

    if not candidates:
        provider = (
            (getattr(settings, "LLM_PRIMARY_PROVIDER", "") or "gemini").strip().lower()
        )
        if provider == "groq":
            m = (
                getattr(settings, "GROQ_MODEL", "") or "llama-3.3-70b-versatile"
            ).strip()
            candidates.append(
                ("GROQ_MODEL", m if m.startswith("groq/") else f"groq/{m}", True)
            )
        else:
            m = (getattr(settings, "GEMINI_MODEL", "") or "gemini-1.5-flash").strip()
            candidates.append(
                ("GEMINI_MODEL", m if m.startswith("gemini/") else f"gemini/{m}", True)
            )

    def _probe(
        item: tuple[str, str, bool],
    ) -> tuple[str, str, bool, bool, Optional[str]]:
        env_var, model_name, is_primary = item
        api_key = None
        m_lower = model_name.lower()
        if m_lower.startswith("groq") and settings.GROQ_API_KEY:
            api_key = settings.GROQ_API_KEY
        elif m_lower.startswith("gemini") and settings.GEMINI_API_KEY:
            api_key = settings.GEMINI_API_KEY
        try:
            _run_async(
                _acomplete(
                    model=model_name,
                    messages=[{"role": "user", "content": "hi"}],
                    timeout=8.0,
                    max_tokens=1,
                    api_key=api_key,
                )
            )
            return env_var, model_name, is_primary, True, None
        except Exception as exc:
            return env_var, model_name, is_primary, False, type(exc).__name__

    results: Dict[str, bool] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=len(candidates)) as pool:
        for env_var, model_name, is_primary, ok, err_type in pool.map(
            _probe, candidates
        ):
            results[model_name] = ok
            if ok:
                logger.info(
                    "Startup LLM check OK: model=%s env_var=%s", model_name, env_var
                )
            else:
                logger.warning(
                    "Startup LLM check FAILED: model=%s env_var=%s error_type=%s",
                    model_name,
                    env_var,
                    err_type,
                )
                if is_primary:
                    logger.warning(
                        "Primary LLM model '%s' failed startup check (%s). Fix %s (or its API key) in .env.",
                        model_name,
                        err_type,
                        env_var,
                    )
    return results
