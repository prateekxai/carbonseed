"""Industries (factories)."""
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app import auth, models, schemas
from app.database import get_db
from app.deps import require_admin

router = APIRouter(prefix="/factories", tags=["Factories"])


def _with_stats(db: Session, factories: List[models.Factory]) -> List[schemas.FactoryWithStats]:
    ids = [f.id for f in factories] or [-1]
    nodes = dict(db.query(models.Device.factory_id, func.count(models.Device.id)).filter(
        models.Device.factory_id.in_(ids), models.Device.archived.isnot(True)).group_by(models.Device.factory_id).all())
    users = dict(db.query(models.User.factory_id, func.count(models.User.id)).filter(
        models.User.factory_id.in_(ids)).group_by(models.User.factory_id).all())
    alerts = dict(db.query(models.Alert.factory_id, func.count(models.Alert.id)).filter(
        models.Alert.factory_id.in_(ids), models.Alert.status == models.AlertStatus.ACTIVE
    ).group_by(models.Alert.factory_id).all())
    return [
        schemas.FactoryWithStats(
            **schemas.Factory.model_validate(f).model_dump(),
            device_count=nodes.get(f.id, 0), user_count=users.get(f.id, 0), active_alerts=alerts.get(f.id, 0),
        )
        for f in factories
    ]


@router.post("", response_model=schemas.Factory)
def create_factory(
    factory: schemas.FactoryCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Create an industry without an owner login (super admin). Prefer POST /admin/industries."""
    require_admin(current_user)
    db_factory = models.Factory(**factory.model_dump(exclude_none=True))
    db.add(db_factory)
    db.commit()
    db.refresh(db_factory)
    return db_factory


@router.get("", response_model=List[schemas.FactoryWithStats])
def list_factories(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Super admin: all industries. Industry users: only their own."""
    query = db.query(models.Factory)
    if current_user.role != models.UserRole.ADMIN:
        if not current_user.factory_id:
            return []
        query = query.filter(models.Factory.id == current_user.factory_id)
    return _with_stats(db, query.order_by(models.Factory.id).all())


@router.get("/{factory_id}", response_model=schemas.FactoryWithStats)
def get_factory(
    factory_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    if current_user.role != models.UserRole.ADMIN and current_user.factory_id != factory_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not authorized to view this industry")
    factory = db.get(models.Factory, factory_id)
    if not factory:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Industry not found")
    return _with_stats(db, [factory])[0]


@router.put("/{factory_id}", response_model=schemas.Factory)
def update_factory(
    factory_id: int,
    factory_update: schemas.FactoryUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Update an industry (super admin, or the industry's own owner)."""
    if current_user.role != models.UserRole.ADMIN and not (
        current_user.role == models.UserRole.FACTORY_OWNER and current_user.factory_id == factory_id
    ):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not authorized to update this industry")
    factory = db.get(models.Factory, factory_id)
    if not factory:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Industry not found")

    # The permitted annual limit is set by the regulator / super admin only
    update_data = factory_update.model_dump(exclude_unset=True)
    if current_user.role != models.UserRole.ADMIN:
        update_data.pop("annual_co2_limit_t", None)
    for field, value in update_data.items():
        setattr(factory, field, value)
    db.commit()
    db.refresh(factory)
    return factory


@router.delete("/{factory_id}")
def delete_factory(
    factory_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Delete an industry with all its nodes and data (super admin). Its users are unlinked, not deleted."""
    require_admin(current_user)
    factory = db.get(models.Factory, factory_id)
    if not factory:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Industry not found")

    device_ids = [d.id for d in db.query(models.Device.id).filter(models.Device.factory_id == factory_id)]
    db.query(models.EmissionHourly).filter(models.EmissionHourly.factory_id == factory_id).delete(synchronize_session=False)
    db.query(models.ElectricityEntry).filter(models.ElectricityEntry.factory_id == factory_id).delete(synchronize_session=False)
    db.query(models.Alert).filter(models.Alert.factory_id == factory_id).delete(synchronize_session=False)
    db.query(models.Signal).filter(models.Signal.factory_id == factory_id).delete(synchronize_session=False)
    if device_ids:
        db.query(models.SensorReading).filter(models.SensorReading.device_id.in_(device_ids)).delete(synchronize_session=False)
    db.query(models.Device).filter(models.Device.factory_id == factory_id).delete(synchronize_session=False)
    db.query(models.Report).filter(models.Report.factory_id == factory_id).delete(synchronize_session=False)
    db.query(models.User).filter(models.User.factory_id == factory_id).update({"factory_id": None}, synchronize_session=False)
    db.delete(factory)
    db.commit()
    return {"status": "deleted", "factory_id": factory_id}
