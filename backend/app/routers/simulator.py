"""
Synthetic data API (used while ESP32 hardware is not installed).

GET  /simulator/synthetic   -> ESP32-format time series payloads (nothing is stored)
POST /simulator/tick        -> push one round of live readings for simulated industries now
GET  /simulator/status      -> loop status + counters
POST /simulator/ingest-batch-> manually push a batch of payloads through the real pipeline
"""
from datetime import datetime, timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app import auth, models
from app.database import get_db
from app.deps import check_device_access, require_admin, require_manager
from app.services import emissions, simulation
from app.services.synthetic import SyntheticGenerator
from app.services.timeutil import as_utc, now_utc

router = APIRouter(prefix="/simulator", tags=["Data Simulator"])


class SimulatorReading(BaseModel):
    device_id: str
    timestamp: Optional[datetime] = None
    co2_pct: Optional[float] = None
    flue_temp_c: Optional[float] = None
    velocity_ms: Optional[float] = None
    flow_nm3h: Optional[float] = None
    temperature: Optional[float] = None
    humidity: Optional[float] = None
    pressure: Optional[float] = None
    gas_index: Optional[float] = None
    vibration_x: Optional[float] = None
    vibration_y: Optional[float] = None
    vibration_z: Optional[float] = None
    power_consumption: Optional[float] = None


class SimulatorBatch(BaseModel):
    readings: List[SimulatorReading]


@router.get("/synthetic")
def synthetic_series(
    device_id: str,
    minutes: int = Query(60, ge=1, le=7 * 24 * 60),
    interval_sec: Optional[int] = Query(None, ge=5, le=3600),
    end: Optional[datetime] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Generate (without storing) the time series a node would send over the last N minutes."""
    device = db.query(models.Device).filter(models.Device.device_id == device_id).first()
    if not device:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Device not found")
    check_device_access(current_user, device)
    factory = db.get(models.Factory, device.factory_id)
    interval = interval_sec or device.sampling_interval_sec or 300
    end_ts = as_utc(end) or now_utc()
    n = min(int(minutes * 60 / interval) + 1, 5000)
    gen = SyntheticGenerator()
    start = end_ts - timedelta(seconds=interval * (n - 1))
    payloads = [gen.payload(device, factory, start + timedelta(seconds=interval * i), interval) for i in range(n)]
    for p in payloads:  # what the backend would derive from each payload
        flow = emissions.normalised_flow_nm3h(p["velocity_ms"], device.stack_diameter_m or 1.0,
                                              p["flue_temp_c"], p["pressure"] / 10)
        p["_derived"] = {"flow_nm3h": round(flow, 1),
                         "co2_kg_h": round(emissions.co2_rate_kg_h(p["co2_pct"], flow), 2)}
    return {"device_id": device.device_id, "interval_sec": interval, "count": len(payloads), "payloads": payloads}


@router.post("/tick")
def tick(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Run one simulation round immediately (super admin)."""
    require_admin(current_user)
    return simulation.simulate_tick(db, force=True)


@router.get("/status")
def sim_status(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    require_admin(current_user)
    cfg = emissions.get_platform_config(db)
    factories = db.query(models.Factory).order_by(models.Factory.id).all()
    return {
        "enabled": cfg.simulation_enabled, "interval_sec": cfg.simulation_interval_sec,
        "loop": simulation.stats(),
        "industries": [{"id": f.id, "name": f.name, "simulation_enabled": bool(f.simulation_enabled),
                        "nodes_on": sum(1 for d in f.devices if d.is_active)} for f in factories],
    }


@router.post("/ingest-batch", status_code=status.HTTP_201_CREATED)
def simulate_batch_data(
    batch: SimulatorBatch,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Push a batch of hand-written payloads through the real ingestion pipeline."""
    require_manager(current_user)
    ingested, errors = 0, []
    acc = emissions.HourlyAccumulator()
    for reading in sorted(batch.readings, key=lambda r: r.timestamp or now_utc()):
        device = db.query(models.Device).filter(models.Device.device_id == reading.device_id).first()
        if not device:
            errors.append({"device_id": reading.device_id, "error": "Device not found"})
            continue
        if current_user.role != models.UserRole.ADMIN and device.factory_id != current_user.factory_id:
            errors.append({"device_id": reading.device_id, "error": "Not authorized for this device"})
            continue
        emissions.ingest_reading(db, device, reading.model_dump(), source="simulator", acc=acc)
        ingested += 1
    acc.flush(db)
    db.commit()
    return {"status": "success", "ingested_count": ingested, "total_readings": len(batch.readings),
            "errors": errors or None}
