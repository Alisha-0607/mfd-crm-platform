"""Main FastAPI application gateway for MFD & Wealth CRM."""

import asyncio
from contextlib import asynccontextmanager
import importlib
import logging
import time
from pathlib import Path
from fastapi import APIRouter, FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.middleware.gzip import GZipMiddleware
from app.config import settings
from app.db import reset_query_count, get_query_count
from app.routers import (
    agents,
    api_keys,
    auth,
    chat,
    clients,
    commissions,
    dashboard,
    developer,
    firm,
    holdings,
    interactions,
    jobs,
    opportunities,
    platform,
    portal,
    review_queue,
    search,
)

logger = logging.getLogger(__name__)


class TimingMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        reset_query_count()
        start = time.monotonic()
        response = await call_next(request)
        duration_ms = (time.monotonic() - start) * 1000
        q_count = get_query_count()
        response.headers["Server-Timing"] = (
            f'total;dur={duration_ms:.1f}, db;desc="queries";cnt={q_count}'
        )
        response.headers["X-Process-Time"] = f"{duration_ms:.3f}ms"
        if duration_ms > 500:
            logger.warning(
                "SLOW REQUEST route=%s duration_ms=%.1f db_requests=%d",
                request.url.path,
                duration_ms,
                q_count,
            )
        return response


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Run startup diagnostics without blocking event loop."""
    try:
        from app.llm import check_configured_models_on_startup

        await asyncio.to_thread(check_configured_models_on_startup)
    except Exception as exc:
        logger.warning("Startup LLM model check error: %s", type(exc).__name__)
    yield


app = FastAPI(
    title="MFD & Wealth CRM API Gateway",
    description="AI-Native CRM and Public REST API for Mutual Fund Distributors",
    version="0.1.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

# Enable Cross-Origin Resource Sharing (CORS)
# Filter wildcard origins when allow_credentials is True
cors_origins = [
    o.strip() for o in settings.CORS_ORIGINS if o.strip() and o.strip() != "*"
]
if not cors_origins:
    cors_origins = ["http://localhost:3000"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(TimingMiddleware)
app.add_middleware(GZipMiddleware, minimum_size=1024)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    """Return Pydantic validation errors as a plain string message without echoing sensitive inputs."""
    messages = []
    for err in exc.errors():
        loc = [
            str(part)
            for part in err.get("loc", [])
            if part not in ("body", "query", "path")
        ]
        field = ".".join(loc)
        msg = err.get("msg", "Invalid value")
        if msg.startswith("Value error, "):
            msg = msg[len("Value error, ") :]
        messages.append(f"{field}: {msg}" if field else msg)
    detail = "; ".join(messages) if messages else "Validation error"
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={"detail": detail},
    )


# Core health check endpoint
@app.get("/health", tags=["Health"])
async def health():
    """Health check endpoint to verify gateway availability."""
    return {"status": "ok"}


def load_extensions(app_router: APIRouter) -> None:
    """
    Dynamically loads extension routers found under backend/app/extensions/*/.
    Only loads code that exists in the repository after human merge.
    Each import is wrapped in try/except with a log line so broken extensions never crash the app.
    """
    extensions_dir = Path(__file__).resolve().parent / "extensions"
    if not extensions_dir.exists() or not extensions_dir.is_dir():
        return

    for ext_path in extensions_dir.iterdir():
        if ext_path.is_dir() and not ext_path.name.startswith((".", "_")):
            ext_name = ext_path.name
            try:
                # Import extension module (e.g. app.extensions.<ext_name>)
                mod = importlib.import_module(f"app.extensions.{ext_name}")
                ext_router = getattr(mod, "router", None)
                if not ext_router:
                    try:
                        submod = importlib.import_module(
                            f"app.extensions.{ext_name}.router"
                        )
                        ext_router = getattr(submod, "router", None)
                    except ModuleNotFoundError:
                        pass

                if ext_router and isinstance(ext_router, APIRouter):
                    app_router.include_router(
                        ext_router, prefix=f"/extensions/{ext_name}"
                    )
                    logger.info("Successfully loaded extension router: %s", ext_name)
                else:
                    logger.info("No APIRouter found in extension: %s", ext_name)
            except Exception as exc:
                logger.warning("Failed to load extension '%s': %s", ext_name, exc)


# Group all v1 endpoints under /v1
v1_router = APIRouter(prefix="/v1")
v1_router.include_router(auth.router)
v1_router.include_router(api_keys.router)
v1_router.include_router(clients.router)
v1_router.include_router(commissions.router)
v1_router.include_router(dashboard.router)
v1_router.include_router(firm.router)
v1_router.include_router(holdings.router)
v1_router.include_router(interactions.router)
v1_router.include_router(search.router)
v1_router.include_router(opportunities.router)
v1_router.include_router(agents.router)
v1_router.include_router(chat.router)
v1_router.include_router(developer.router)
v1_router.include_router(review_queue.router)
v1_router.include_router(jobs.router)
v1_router.include_router(platform.router)
v1_router.include_router(portal.router)

# Dynamically load merged extensions
load_extensions(v1_router)

app.include_router(v1_router)
