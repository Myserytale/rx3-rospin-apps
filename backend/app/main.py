"""Bicaz Lifeline risk-map API."""

from datetime import datetime, timezone

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .models import Health
from .risk_map import load_risk_map

settings = get_settings()

app = FastAPI(
    title="Bicaz Lifeline Risk Map API",
    version=settings.app_version,
    description="Precomputed landslide-hazard and lifeline-risk data for the DN15 corridor.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["GET"],
    allow_headers=["*"],
)


@app.get("/", include_in_schema=False)
def root() -> dict[str, str]:
    return {"service": settings.app_name, "docs": "/docs", "risk_map": "/api/risk-map"}


@app.get("/health", response_model=Health, tags=["health"])
def health() -> Health:
    return Health(
        status="ok",
        service=settings.app_name,
        version=settings.app_version,
        timestamp=datetime.now(timezone.utc),
    )


@app.get("/api/risk-map", tags=["data"])
def risk_map() -> dict[str, object]:
    return load_risk_map()
