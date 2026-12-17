"""
Scope 2 – electricity.

At month end the industry enters the kWh from its electricity bill. CO2 is computed as
kWh x grid emission factor (platform setting, CEA baseline). The factor used is frozen
on the entry so later factor changes do not silently rewrite past months.
"""
from datetime import date
from typing import List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app import auth, models, schemas
from app.database import SessionLocal, get_db
from app.deps import require_manager, resolve_factory
from app.services import emissions
from app.services.timeutil import ist_today

router = APIRouter(prefix="/electricity", tags=["Electricity (Scope 2)"])


def _parse_month(value: str) -> date:
    try:
        y, m = value[:7].split("-")
        return date(int(y), int(m), 1)
    except Exception:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "period_month must be YYYY-MM")


@router.get("", response_model=List[schemas.ElectricityEntry])
def list_entries(
    factory_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    factory = resolve_factory(db, current_user, factory_id)
    return db.query(models.ElectricityEntry).filter(models.ElectricityEntry.factory_id == factory.id).order_by(
        models.ElectricityEntry.period_month.desc()).all()


@router.post("", response_model=schemas.ElectricityEntry)
def upsert_entry(
    entry: schemas.ElectricityEntryIn,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Create or update the electricity consumption of one month."""
    require_manager(current_user)
    factory = resolve_factory(db, current_user, entry.factory_id)
    month = _parse_month(entry.period_month)
    if month > ist_today().replace(day=1):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Cannot enter consumption for a future month")
    factor = emissions.grid_factor(db)
    row = db.query(models.ElectricityEntry).filter(
        models.ElectricityEntry.factory_id == factory.id, models.ElectricityEntry.period_month == month).first()
    if not row:
        row = models.ElectricityEntry(factory_id=factory.id, period_month=month)
        db.add(row)
    row.kwh = entry.kwh
    row.emission_factor = factor
    row.co2_kg = entry.kwh * factor
    row.bill_reference = entry.bill_reference
    row.notes = entry.notes
    row.entered_by = current_user.id
    db.commit()
    db.refresh(row)
    background.add_task(_evaluate_alerts, factory.id)  # annual projection changed; don't block the response
    return row


def _evaluate_alerts(factory_id: int):
    db = SessionLocal()
    try:
        factory = db.get(models.Factory, factory_id)
        if factory:
            emissions.evaluate_factory_alerts(db, factory)
            db.commit()
    finally:
        db.close()


@router.delete("/{entry_id}")
def delete_entry(
    entry_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    require_manager(current_user)
    row = db.get(models.ElectricityEntry, entry_id)
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Entry not found")
    resolve_factory(db, current_user, row.factory_id)  # access check
    if current_user.role != models.UserRole.ADMIN and row.factory_id != current_user.factory_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not authorized")
    db.delete(row)
    db.commit()
    return {"status": "deleted"}
