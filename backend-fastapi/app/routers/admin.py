"""Super admin console: all industries at a glance, onboarding, platform settings."""
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app import auth, models, schemas
from app.database import get_db
from app.deps import require_admin
from app.services import emissions, simulation
from app.services.timeutil import fy_label, fy_start, ist_today, now_utc

router = APIRouter(prefix="/admin", tags=["Super Admin"])


@router.get("/overview")
def platform_overview(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Every industry with its emissions, comparisons, limit utilisation and node health."""
    require_admin(current_user)
    now = now_utc()
    cfg = emissions.get_platform_config(db)
    industries, totals = [], {"today_t": 0.0, "mtd_t": 0.0, "fytd_scope1_t": 0.0, "fytd_scope2_t": 0.0,
                        "nodes": 0, "nodes_online": 0, "active_alerts": 0}
    factories = db.query(models.Factory).order_by(models.Factory.id).all()
    ids = [f.id for f in factories]
    # a handful of batched queries for all industries (remote DB round trips are expensive)
    windows = emissions.load_window(db, ids, emissions.window_start(now), now)
    fy_agg = emissions.fy_aggregates(db, ids, now)
    fy_s2 = emissions.fy_scope2_entries(db, ids, now)
    all_devices = db.query(models.Device).filter(
        models.Device.factory_id.in_(ids), models.Device.archived.isnot(True)).all() if ids else []
    alert_counts = dict(db.query(models.Alert.factory_id, func.count(models.Alert.id)).filter(
        models.Alert.status == models.AlertStatus.ACTIVE).group_by(models.Alert.factory_id).all())
    owners = {}
    for u in db.query(models.User).filter(models.User.role == models.UserRole.FACTORY_OWNER).order_by(models.User.id):
        owners.setdefault(u.factory_id, u.email)
    for f in factories:
        devices = [d for d in all_devices if d.factory_id == f.id]
        rows = windows[f.id]
        online = sum(1 for d in devices if emissions.node_status(d, now) == "online")
        today = emissions.like_for_like(db, f, "day", now, rows=rows)
        week = emissions.like_for_like(db, f, "week", now, rows=rows)
        month = emissions.like_for_like(db, f, "month", now, rows=rows)
        annual = emissions.annual_projection(db, f, now, agg=fy_agg[f.id], entries=fy_s2[f.id])
        alerts = alert_counts.get(f.id, 0)
        last_seen = max((d.last_seen for d in devices if d.last_seen), default=None)
        rows_out = {
            "id": f.id, "name": f.name, "industry": f.industry, "location": f.location,
            "owner": owners.get(f.id),
            "nodes_total": len(devices), "nodes_online": online,
            "nodes_on": sum(1 for d in devices if d.is_active),
            "today_kg": today["current_kg"], "today_change_pct": today["change_pct"],
            "week_kg": week["current_kg"], "week_change_pct": week["change_pct"], "week_status": week["status"],
            "month_kg": month["current_kg"], "month_change_pct": month["change_pct"],
            "fytd_scope1_t": annual["ytd_scope1_t"], "fytd_scope2_t": annual["ytd_scope2_t"],
            "fytd_total_t": annual["ytd_total_t"], "annual_limit_t": f.annual_co2_limit_t,
            "projected_total_t": annual["projected_total_t"],
            "projected_utilisation_pct": annual["projected_utilisation_pct"],
            "active_alerts": alerts, "simulation_enabled": bool(f.simulation_enabled), "last_data": last_seen,
        }
        industries.append(rows_out)
        totals["today_t"] += today["current_kg"] / 1000
        totals["mtd_t"] += month["current_kg"] / 1000
        totals["fytd_scope1_t"] += annual["ytd_scope1_t"]
        totals["fytd_scope2_t"] += annual["ytd_scope2_t"]
        totals["nodes"] += len(devices)
        totals["nodes_online"] += online
        totals["active_alerts"] += alerts
    totals = {k: round(v, 2) if isinstance(v, float) else v for k, v in totals.items()}
    totals["fytd_total_t"] = round(totals["fytd_scope1_t"] + totals["fytd_scope2_t"], 2)
    totals["industries"] = len(industries)
    return {"generated_at": now, "fy_label": fy_label(fy_start(ist_today(now))),
            "totals": totals, "industries": industries,
            "config": schemas.PlatformConfig.model_validate(cfg), "simulation": simulation.stats()}


@router.get("/config", response_model=schemas.PlatformConfig)
def get_config(db: Session = Depends(get_db),
                     current_user: models.User = Depends(auth.get_current_active_user)):
    require_admin(current_user)
    return emissions.get_platform_config(db)


@router.put("/config", response_model=schemas.PlatformConfig)
def update_config(update: schemas.PlatformConfigUpdate, db: Session = Depends(get_db),
                        current_user: models.User = Depends(auth.get_current_active_user)):
    """Grid emission factor (applies to new Scope 2 entries) and the global simulation switch."""
    require_admin(current_user)
    cfg = emissions.get_platform_config(db)
    for k, v in update.model_dump(exclude_unset=True).items():
        setattr(cfg, k, v)
    db.commit()
    db.refresh(cfg)
    return cfg


@router.post("/industries", response_model=schemas.Factory, status_code=status.HTTP_201_CREATED)
def create_industry(data: schemas.IndustryCreate, db: Session = Depends(get_db),
                          current_user: models.User = Depends(auth.get_current_active_user)):
    """Onboard an industry together with its owner login."""
    require_admin(current_user)
    if db.query(models.User).filter(models.User.email == data.owner_email).first():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "A user with this email already exists")
    fields = data.model_dump(exclude={"owner_name", "owner_email", "owner_password"})
    factory = models.Factory(**{k: v for k, v in fields.items() if v is not None})
    db.add(factory)
    db.flush()
    db.add(models.User(email=data.owner_email, full_name=data.owner_name, role=models.UserRole.FACTORY_OWNER,
                       hashed_password=auth.get_password_hash(data.owner_password), factory_id=factory.id,
                       is_active=True))
    db.commit()
    db.refresh(factory)
    return factory


@router.post("/industries/{factory_id}/simulation", response_model=schemas.Factory)
def toggle_industry_simulation(factory_id: int, enabled: bool, db: Session = Depends(get_db),
                                     current_user: models.User = Depends(auth.get_current_active_user)):
    """Switch the synthetic data stream ON/OFF for one industry."""
    require_admin(current_user)
    factory = db.get(models.Factory, factory_id)
    if not factory:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Factory not found")
    factory.simulation_enabled = enabled
    db.commit()
    db.refresh(factory)
    return factory
