import asyncio
import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.database import engine
from app.routers import (auth, devices, data, insights, reports, simulator, signals, factories,
                         emissions, electricity, admin)
from app.config import settings
from app.schema_sync import sync_schema
from app.services.simulation import simulation_loop

logging.basicConfig(level=logging.INFO)

# Create missing tables and add any new columns to existing ones (additive only)
sync_schema(engine)


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = None
    # Set DISABLE_SIMULATION_LOOP=1 when running several API workers (only one should simulate)
    if os.getenv("DISABLE_SIMULATION_LOOP") != "1":
        task = asyncio.create_task(simulation_loop())
    yield
    if task:
        task.cancel()


app = FastAPI(
    title="Carbonseed API",
    description="Automated CO2 monitoring, reporting and compliance for Indian industry "
                "(Scope 1 stack sensing + Scope 2 electricity)",
    version="2.0.0",
    lifespan=lifespan,
)

# CORS middleware for Cloudflare Pages and local development
allowed_origins = [
    "http://localhost:3000",
    "http://localhost:3001",
    settings.FRONTEND_URL,
]

# Add wildcard for Cloudflare Pages preview deployments
if "pages.dev" in settings.FRONTEND_URL:
    allowed_origins.append("https://*.pages.dev")

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=r"https://.*\.pages\.dev",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include routers
app.include_router(auth.router)
app.include_router(factories.router)
app.include_router(devices.router)
app.include_router(data.router)
app.include_router(insights.router)
app.include_router(signals.router)
app.include_router(reports.router)
app.include_router(simulator.router)
app.include_router(emissions.router)
app.include_router(electricity.router)
app.include_router(admin.router)


@app.get("/")
async def root():
    return {
        "message": "Carbonseed API",
        "version": "2.0.0",
        "status": "operational"
    }


@app.get("/health")
async def health_check():
    return {"status": "healthy"}
