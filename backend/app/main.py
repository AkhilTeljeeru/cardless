"""SecureCross FastAPI reference application entry point (V2.8)."""

import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.app.api.v1 import applications, auth, banks, notifications, verification

app = FastAPI(
    title="SecureCross V2.8 API",
    version="2.8.0",
    description="Cross-branch cardless withdrawal authorization prototype with backend authentication, Home Branch approvals, and WebSocket notifications.",
)

origins = [o.strip() for o in os.getenv("CORS_ALLOWED_ORIGINS", "http://localhost:3000").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(banks.router)
app.include_router(applications.router)
app.include_router(verification.router)
app.include_router(notifications.router)


@app.get("/api/v1/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "SecureCross FastAPI V2.8", "liveBankingIntegrations": "DISABLED"}
