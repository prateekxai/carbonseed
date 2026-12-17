"""
Live data simulation controlled by the super admin.

While the global switch AND a factory's switch are ON, every `simulation_interval_sec`
each switched-ON node of that factory gets one synthetic ESP32 payload pushed through
the normal ingestion pipeline (`emissions.ingest_reading`).

If a node has been silent longer than two sampling intervals (server slept, simulation
was off) the gap is first back-filled at the node's sampling interval, the same way a
real ESP32 replays its offline buffer after reconnecting. Back-fill is capped at 3 days.
"""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from app import models
from app.database import SessionLocal
from app.services import emissions
from app.services.synthetic import SyntheticGenerator
from app.services.timeutil import as_utc, now_utc

log = logging.getLogger("carbonseed.simulation")

MAX_BACKFILL = timedelta(days=3)
RAW_RETENTION_DAYS = 45
ALERT_EVAL_EVERY_SEC = 60

_generator = SyntheticGenerator()
_stats = {"running": False, "last_tick": None, "ticks": 0, "readings": 0, "backfilled": 0, "last_error": None}
_last_alert_eval: dict[int, datetime] = {}
_last_cleanup: datetime | None = None
_rr = 0  # round-robin pointer for alert evaluation


def stats() -> dict:
    return dict(_stats)


def simulate_tick(db: Session, force: bool = False) -> dict:
    """Generate one round of readings for every simulated factory. Returns counts.

    Written for a remote database: one devices query, one roll-up upsert and one commit per
    tick; comparison/annual alert rules run for one industry per tick (round-robin), so each
    industry is re-evaluated about every `len(industries) x interval` seconds.
    """
    global _rr
    cfg = emissions.get_platform_config(db)
    if not cfg.simulation_enabled and not force:
        return {"readings": 0, "backfilled": 0}
    now = now_utc()
    _generator.anchor = now.astimezone(emissions.IST).date()
    factories = db.query(models.Factory).filter(models.Factory.simulation_enabled.is_(True)).order_by(models.Factory.id).all()
    by_id = {f.id: f for f in factories}
    devices = db.query(models.Device).filter(
        models.Device.factory_id.in_(list(by_id) or [-1]), models.Device.is_active.is_(True),
        models.Device.archived.isnot(True)).all()
    readings = backfilled = 0
    acc = emissions.HourlyAccumulator()
    for device in devices:
        factory = by_id[device.factory_id]
        interval = device.sampling_interval_sec or emissions.DEFAULT_SAMPLING_SEC
        last = as_utc(device.last_seen)
        if last and (now - last).total_seconds() > 2 * interval:
            t = max(last, now - MAX_BACKFILL) + timedelta(seconds=interval)
            while t < now - timedelta(seconds=interval / 2):
                payload = _generator.payload(device, factory, t, interval)
                emissions.ingest_reading(db, device, payload, source="simulator", acc=acc, check_spike=False)
                backfilled += 1
                t += timedelta(seconds=interval)
        payload = _generator.payload(device, factory, now, cfg.simulation_interval_sec)
        emissions.ingest_reading(db, device, payload, source="simulator", acc=acc)
        readings += 1
    acc.flush(db)
    db.commit()

    if factories:
        targets = factories if force else [factories[_rr % len(factories)]]
        _rr += 1
        for factory in targets:
            last_eval = _last_alert_eval.get(factory.id)
            if force or not last_eval or (now - last_eval).total_seconds() >= ALERT_EVAL_EVERY_SEC:
                emissions.evaluate_factory_alerts(db, factory, now)
                db.commit()
                _last_alert_eval[factory.id] = now

    _cleanup_raw(db, now)
    _stats.update(last_tick=now, ticks=_stats["ticks"] + 1, readings=_stats["readings"] + readings,
                  backfilled=_stats["backfilled"] + backfilled)
    return {"readings": readings, "backfilled": backfilled, "factories": len(factories)}


def _cleanup_raw(db: Session, now: datetime):
    """Raw readings are kept RAW_RETENTION_DAYS; hourly roll-ups are kept forever."""
    global _last_cleanup
    if _last_cleanup and (now - _last_cleanup).total_seconds() < 6 * 3600:
        return
    cutoff = now - timedelta(days=RAW_RETENTION_DAYS)
    db.query(models.SensorReading).filter(models.SensorReading.timestamp < cutoff).delete(synchronize_session=False)
    db.commit()
    _last_cleanup = now


def _run_once() -> int:
    """One loop iteration, entirely in a worker thread (no blocking DB I/O on the event loop)."""
    db = SessionLocal()
    try:
        interval = emissions.get_platform_config(db).simulation_interval_sec or 15
        simulate_tick(db)
        _stats["last_error"] = None
        return interval
    finally:
        db.close()


async def simulation_loop():
    """Background task started with the API process."""
    _stats["running"] = True
    log.info("simulation loop started")
    while True:
        interval = 15
        try:
            interval = await asyncio.to_thread(_run_once)
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # keep the loop alive
            log.exception("simulation tick failed")
            _stats["last_error"] = str(exc)
        await asyncio.sleep(max(5, min(interval, 300)))
