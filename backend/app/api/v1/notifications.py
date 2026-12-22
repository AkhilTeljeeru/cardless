"""Real-time notification WebSocket endpoint and connection manager."""

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Dict, List, Optional
from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

router = APIRouter(tags=["notifications"])


@dataclass
class ConnectedClient:
    websocket: WebSocket
    uid: str
    role: str
    branch_id: str


class NotificationConnectionManager:
    """Tracks active WebSocket clients scoped by uid, role, and branch_id."""

    def __init__(self) -> None:
        self._clients: List[ConnectedClient] = []

    async def connect(self, websocket: WebSocket, uid: str, role: str, branch_id: str) -> ConnectedClient:
        await websocket.accept()
        client = ConnectedClient(websocket=websocket, uid=uid, role=role, branch_id=branch_id)
        self._clients.append(client)
        await websocket.send_json(
            {
                "type": "connection:ack",
                "uid": uid,
                "role": role,
                "branchId": branch_id,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
        )
        return client

    def disconnect(self, client: ConnectedClient) -> None:
        if client in self._clients:
            self._clients.remove(client)

    async def broadcast_event(self, event: Dict[str, object]) -> int:
        delivered = 0
        stale: List[ConnectedClient] = []
        recipient_uid = str(event.get("recipientUid") or "")
        target_branch = str(event.get("targetBranchId") or "")
        target_role = str(event.get("targetRole") or "")

        for client in self._clients:
            is_super = client.role in {"platform_admin", "super_admin"}
            is_recipient = bool(recipient_uid and client.uid == recipient_uid)
            is_authorized_home_branch = (
                target_role == "home_branch"
                and client.role in {"home_branch", "home_branch_officer"}
                and bool(target_branch and client.branch_id == target_branch)
            )
            is_authorized_non_home = (
                target_role == "non_home_branch"
                and is_recipient
            )
            matches = is_super or is_authorized_home_branch or is_authorized_non_home or (not target_role and is_recipient)
            if not matches:
                continue
            try:
                await client.websocket.send_json({"type": "notification:new", "data": event})
                delivered += 1
            except Exception:
                stale.append(client)

        for dead in stale:
            self.disconnect(dead)
        return delivered


manager = NotificationConnectionManager()


class DispatchNotificationRequest(BaseModel):
    notificationId: Optional[str] = None
    recipientUid: Optional[str] = None
    targetBranchId: Optional[str] = None
    targetRole: str = "home_branch"
    applicationId: Optional[str] = None
    title: str
    message: str
    severity: str = "info"


@router.websocket("/ws/notifications")
async def notifications_ws(
    websocket: WebSocket,
    uid: str = Query(default=""),
    role: str = Query(default="non_home_branch"),
    branchId: str = Query(default="unassigned"),
) -> None:
    """Persistent WebSocket stream for Home Branch and Non-Home Branch notifications."""
    client = await manager.connect(websocket, uid=uid, role=role, branch_id=branchId)
    try:
        while True:
            payload = await websocket.receive_json()
            if payload.get("type") == "ping":
                await websocket.send_json({"type": "pong", "ts": datetime.now(timezone.utc).isoformat()})
    except WebSocketDisconnect:
        manager.disconnect(client)
    except Exception:
        manager.disconnect(client)


@router.post("/api/v1/notifications/dispatch")
async def dispatch_notification(body: DispatchNotificationRequest) -> Dict[str, object]:
    event = {
        "notificationId": body.notificationId or f"notif-{int(datetime.now(timezone.utc).timestamp() * 1000)}",
        "recipientUid": body.recipientUid,
        "targetBranchId": body.targetBranchId,
        "targetRole": body.targetRole,
        "applicationId": body.applicationId,
        "title": body.title[:160],
        "message": body.message[:500],
        "severity": body.severity if body.severity in {"info", "success", "warning", "error"} else "info",
        "createdAt": datetime.now(timezone.utc).isoformat(),
    }
    delivered = await manager.broadcast_event(event)
    return {"dispatched": True, "delivered": delivered, "event": event}
