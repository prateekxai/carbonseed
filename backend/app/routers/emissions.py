"""Emission analytics for the industry dashboard (also used by the super admin drill-down)."""
from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app import auth, models
from app.database import get_db
from app.deps import resolve_factory
from app.services import emissions
from app.services.timeutil import as_utc, now_utc, to_ist

router = APIRouter(prefix="/emissions", tags=["Emissions"])

PERIOD_KINDS = {"daily": "day", "weekly": "week", "monthly": "month", "yearly": "year"}


@router.get("/overview")
def overview(
    factory_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """KPIs: today / week / month to date with like-for-like comparisons, last complete
    periods, annual limit projection, live CO2 rate and node status."""
    factory = resolve_factory(db, current_user, factory_id)
    return emissions.factory_overview(db, factory)


@router.get("/series")
def series(
    period: str = Query("daily", pattern="^(daily|weekly|monthly|yearly)$"),
    count: int = Query(30, ge=1, le=120),
    factory_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Scope 1 per day / week / month (+ Scope 2 for months and years), with per-node split
    and the change vs the previous bucket."""
    factory = resolve_factory(db, current_user, factory_id)
    data = emissions.series(db, factory.id, PERIOD_KINDS[period], count)
    return {"period": period, "factory_id": factory.id, "items": data}


@router.get("/comparisons")
def comparisons(
    factory_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Day / week / month comparisons, both 'to date' (like-for-like) and 'complete periods'."""
    factory = resolve_factory(db, current_user, factory_id)
    now = now_utc()
    rows = emissions.load_window(db, [factory.id], emissions.window_start(now), now)[factory.id]
    return {
        kind: {
            "to_date": emissions.like_for_like(db, factory, kind, now, rows=rows),
            "complete": emissions.complete_comparison(db, factory, kind, now, rows=rows),
        }
        for kind in ("day", "week", "month")
    }


@router.get("/live")
def live(
    minutes: int = Query(60, ge=5, le=1440),
    factory_id: Optional[int] = None,
    device_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """CO2 rate (kg/h) of the last N minutes per node (for the live chart)."""
    factory = resolve_factory(db, current_user, factory_id)
    since = now_utc() - timedelta(minutes=minutes)
    devices = db.query(models.Device).filter(
        models.Device.factory_id == factory.id, models.Device.archived.isnot(True)).order_by(models.Device.id).all()
    if device_id:
        devices = [d for d in devices if d.id == device_id]
    out = []
    for d in devices:
        rows = db.query(models.SensorReading).filter(
            models.SensorReading.device_id == d.id, models.SensorReading.timestamp >= since,
            models.SensorReading.co2_kg_h.isnot(None),
        ).order_by(models.SensorReading.timestamp.desc()).limit(600).all()
        rows.reverse()
        out.append({
            "id": d.id, "device_id": d.device_id, "device_name": d.device_name,
            "status": emissions.node_status(d),
            "points": [{
                "t": as_utc(r.timestamp).isoformat(), "time": to_ist(r.timestamp).strftime("%H:%M:%S"),
                "co2_kg_h": r.co2_kg_h,
            } for r in rows],
        })
    return {"minutes": minutes, "nodes": out}
