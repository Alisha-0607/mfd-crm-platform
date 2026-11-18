"""Audio transcription module for AgentCRM using Groq Whisper with dev-only local fallback."""

import io
import logging
from pathlib import Path
from typing import Optional

from app.config import settings

logger = logging.getLogger(__name__)

# Permitted audio extensions and maximum file size (20 MB)
ALLOWED_AUDIO_EXTENSIONS = {".mp3", ".wav", ".m4a", ".ogg"}
MAX_AUDIO_BYTES = 20 * 1024 * 1024  # 20 MB


class AudioValidationError(ValueError):
    """Raised when uploaded audio file exceeds size limits or has an invalid extension."""

    pass


def validate_audio_file(filename: str, file_bytes: bytes) -> None:
    """
    Validates audio file format and size.
    Allowed formats: mp3, wav, m4a, ogg.
    Maximum size: 20 MB.
    """
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_AUDIO_EXTENSIONS:
        raise AudioValidationError(
            f"Unsupported audio format '{ext}'. Allowed extensions are: {', '.join(sorted(ALLOWED_AUDIO_EXTENSIONS))}"
        )

    if len(file_bytes) > MAX_AUDIO_BYTES:
        size_mb = len(file_bytes) / (1024 * 1024)
        raise AudioValidationError(
            f"Audio file size ({size_mb:.2f} MB) exceeds maximum permissible limit of 20 MB"
        )


def transcribe_audio_groq(file_bytes: bytes, filename: str) -> str:
    """
    Transcribes audio using Groq's hosted Whisper model.
    Model name is resolved from GROQ_WHISPER_MODEL configuration.
    """
    if not settings.GROQ_API_KEY:
        raise ValueError("GROQ_API_KEY is not configured in settings")

    from groq import Groq

    model_name = settings.GROQ_WHISPER_MODEL or "whisper-large-v3-turbo"
    logger.info(
        "Transcribing audio (%d bytes) with Groq model '%s'",
        len(file_bytes),
        model_name,
    )

    client = Groq(api_key=settings.GROQ_API_KEY, timeout=60.0)

    # Groq client accepts a tuple of (filename, bytes)
    response = client.audio.transcriptions.create(
        file=(filename, file_bytes),
        model=model_name,
        response_format="text",
    )

    if hasattr(response, "text"):
        return response.text.strip()
    return str(response).strip()


# =============================================================================
# DEV-ONLY FALLBACK: Local faster-whisper
# Imported lazily so the application and production server start smoothly
# without requiring heavy CTranslate2, CUDA, or local whisper dependencies.
# =============================================================================
def transcribe_with_local_whisper(
    file_bytes: bytes,
    model_size: str = "base",
    device: str = "cpu",
    compute_type: str = "int8",
) -> str:
    """
    [DEV-ONLY FALLBACK]
    Transcribes audio locally using faster-whisper.
    This function is strictly for local offline development/debugging.
    Do NOT use in production.
    """
    logger.warning("[DEV-ONLY] Using local faster-whisper fallback for transcription")
    try:
        from faster_whisper import WhisperModel
    except ImportError as exc:
        raise RuntimeError(
            "[DEV-ONLY] 'faster-whisper' package is not installed. "
            "To use local whisper fallback during development, install it via: "
            "pip install faster-whisper"
        ) from exc

    audio_stream = io.BytesIO(file_bytes)
    model = WhisperModel(model_size, device=device, compute_type=compute_type)
    segments, info = model.transcribe(audio_stream, beam_size=5)
    transcribed_text = " ".join([seg.text.strip() for seg in segments if seg.text])
    return transcribed_text.strip()


def transcribe_audio(
    file_bytes: bytes,
    filename: str,
    use_local_dev_fallback: bool = False,
) -> str:
    """
    Main transcription entrypoint:
    Validates audio file and delegates to Groq's hosted Whisper model.
    Falls back to dev-only faster-whisper if explicitly requested.
    """
    validate_audio_file(filename, file_bytes)

    if use_local_dev_fallback:
        return transcribe_with_local_whisper(file_bytes)

    try:
        return transcribe_audio_groq(file_bytes, filename)
    except Exception as exc:
        logger.error("Groq hosted Whisper transcription failed: %s", exc)
        raise
