"""Main FastAPI application gateway for MFD & Wealth CRM."""

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.config import settings
from app.routers import agents, clients, holdings, interactions, search, webhooks

app = FastAPI(
    title="MFD & Wealth CRM API Gateway",
    description="AI-Native CRM and Public REST API for Mutual Fund Distributors",
    version="0.1.0",
    docs_url="/docs",
    redoc_url="/redoc",
)

# Enable Cross-Origin Resource Sharing (CORS)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Core health check endpoint
@app.get("/health", tags=["Health"])
async def health():
    """Health check endpoint to verify gateway availability."""
    return {"status": "ok"}


# Group all v1 endpoints under /v1
v1_router = APIRouter(prefix="/v1")
v1_router.include_router(clients.router)
v1_router.include_router(holdings.router)
v1_router.include_router(interactions.router)
v1_router.include_router(search.router)
v1_router.include_router(agents.router)
v1_router.include_router(webhooks.router)

app.include_router(v1_router)



# Group all v1 endpoints under /v1
v1_router = APIRouter(prefix="/v1")
v1_router.include_router(clients.router)
v1_router.include_router(holdings.router)
v1_router.include_router(interactions.router)
v1_router.include_router(search.router)
v1_router.include_router(agents.router)
v1_router.include_router(webhooks.router)

app.include_router(v1_router)