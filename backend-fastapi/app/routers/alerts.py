"""Alerts raised by the CO2 engine (period increases, annual limit, emission spikes)."""
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app import auth, models, schemas
from app.database import get_db
from app.services.timeutil import now_utc

router = APIRouter(tags=["Alerts"])

_STATUS = {
    "active": models.AlertStatus.ACTIVE,
    "acknowledged": models.AlertStatus.ACKNOWLEDGED,
    "resolved": models.AlertStatus.RESOLVED,
}


def _get_alert(db: Session, alert_id: int, user: models.User) -> models.Alert:
    alert = db.get(models.Alert, alert_id)
    if not alert:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Alert not found")
    if user.role != models.UserRole.ADMIN and alert.factory_id != user.factory_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not authorized")
    return alert


@router.get("/alerts", response_model=List[schemas.Alert])
def get_alerts(
    factory_id: Optional[int] = None,
    status: Optional[str] = None,  # active | acknowledged | resolved
    limit: int = 100,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Alerts of the user's industry (super admin: any industry via factory_id), newest first."""
    query = db.query(models.Alert)
    if current_user.role != models.UserRole.ADMIN:
        query = query.filter(models.Alert.factory_id == current_user.factory_id)
    elif factory_id:
        query = query.filter(models.Alert.factory_id == factory_id)
    if status in _STATUS:
        query = query.filter(models.Alert.status == _STATUS[status])
    return query.order_by(models.Alert.triggered_at.desc()).limit(min(limit, 500)).all()


@router.post("/alerts/{alert_id}/acknowledge", response_model=schemas.Alert)
def acknowledge_alert(
    alert_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    alert = _get_alert(db, alert_id, current_user)
    alert.status = models.AlertStatus.ACKNOWLEDGED
    alert.acknowledged_at = now_utc()
    alert.acknowledged_by = current_user.id
    db.commit()
    db.refresh(alert)
    return alert


@router.post("/alerts/{alert_id}/resolve", response_model=schemas.Alert)
def resolve_alert(
    alert_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    alert = _get_alert(db, alert_id, current_user)
    now = now_utc()
    alert.status = models.AlertStatus.RESOLVED
    alert.resolved_at = now
    if not alert.acknowledged_at:
        alert.acknowledged_at = now
        alert.acknowledged_by = current_user.id
    db.commit()
    db.refresh(alert)
    return alert
