"""Reference identity verification router for OpenCV, InsightFace/ArcFace, and liveness adapters.

Honest evaluation: real face matching and anti-spoofing models are not bundled in this prototype.
"""

import os
from typing import Dict, Optional
from fastapi import APIRouter
from pydantic import BaseModel

router = APIRouter(prefix="/api/v1/verification", tags=["verification"])


class FaceFrameSubmission(BaseModel):
    ownerUid: str
    frameBase64: Optional[str] = None
    simulateScenario: str = "MODELS_NOT_CONFIGURED"


@router.get("/capabilities")
async def verification_capabilities() -> Dict[str, object]:
    return {
        "opencvInstalled": False,
        "faceMatchingConfigured": os.getenv("FACE_MATCHING_MODEL_CONFIGURED", "false").lower() == "true",
        "livenessConfigured": os.getenv("LIVENESS_MODEL_CONFIGURED", "false").lower() == "true",
        "additionalBiometricConfigured": False,
    }


@router.post("/sessions/{session_id}/face")
async def evaluate_face_frame(session_id: str, body: FaceFrameSubmission) -> Dict[str, object]:
    face_ready = os.getenv("FACE_MATCHING_MODEL_CONFIGURED", "false").lower() == "true"
    liveness_ready = os.getenv("LIVENESS_MODEL_CONFIGURED", "false").lower() == "true"
    if not (face_ready and liveness_ready) and body.simulateScenario == "MODELS_NOT_CONFIGURED":
        return {
            "sessionId": session_id,
            "verified": False,
            "verificationMode": "MODEL_REQUIRED",
            "faceMatchingResult": "NOT_CONFIGURED",
            "livenessResult": "NOT_CONFIGURED",
            "additionalBiometricResult": "NOT_CONFIGURED",
            "message": "Real face matching (InsightFace/ArcFace) and liveness models are not configured.",
        }
    return {
        "sessionId": session_id,
        "verified": body.simulateScenario == "SIMULATED_PASS",
        "verificationMode": "SIMULATED_MOCK",
        "disclaimer": "Simulated development adapter output only — not real biometric verification.",
    }
