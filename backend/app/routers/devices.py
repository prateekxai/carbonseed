"""
Stack nodes (ESP32 devices).

Industry owners add / configure / switch ON-OFF / remove the nodes installed on
their emission stacks. A node that is OFF is ignored by the simulator and its
data is rejected by /ingest.
"""
from datetime import timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from app import auth, models, schemas
from app.database import get_db
from app.deps import check_device_access, require_admin, require_manager, resolve_factory
from app.services import emissions
from app.services.timeutil import as_utc, now_utc

router = APIRouter(prefix="/devices", tags=["Nodes / Devices"])


class BulkDeviceItem(BaseModel):
    device_id: str
    device_name: str
    factory_id: int
    device_type: Optional[str] = "ESP32"
    machine_name: Optional[str] = None
    location: Optional[str] = None
    stack_name: Optional[str] = None
    ip_address: Optional[str] = None


class BulkDevicesUpload(BaseModel):
    devices: List[BulkDeviceItem]


def _out(device: models.Device) -> schemas.Device:
    d = schemas.Device.model_validate(device)
    d.status = emissions.node_status(device)
    return d


@router.post("/register", response_model=schemas.Device)
def register_device(
    device: schemas.DeviceRegister,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Add a new stack node. Factory owners always add into their own factory."""
    require_manager(current_user)
    factory = resolve_factory(db, current_user, device.factory_id)
    device_id = device.device_id.strip().upper()
    if db.query(models.Device).filter(models.Device.device_id == device_id).first():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "A node with this hardware ID already exists")

    data = device.model_dump(exclude={"factory_id", "device_id", "is_active"})
    db_device = models.Device(**data, device_id=device_id, factory_id=factory.id,
                              is_active=device.is_active if device.is_active is not None else True)
    db.add(db_device)
    db.commit()
    db.refresh(db_device)
    return _out(db_device)


@router.post("/bulk", status_code=status.HTTP_201_CREATED)
def bulk_upload_devices(
    data: BulkDevicesUpload,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Bulk upload nodes (super admin only)."""
    require_admin(current_user)
    created, errors = 0, []
    for idx, item in enumerate(data.devices):
        if db.query(models.Device).filter(models.Device.device_id == item.device_id).first():
            errors.append(f"Device {idx}: {item.device_id} already exists")
            continue
        if not db.get(models.Factory, item.factory_id):
            errors.append(f"Device {idx}: Factory {item.factory_id} not found")
            continue
        db.add(models.Device(**item.model_dump(), is_active=True))
        created += 1
    db.commit()
    return {"status": "success", "created": created, "errors": errors or None}


@router.get("", response_model=List[schemas.Device])
def get_devices(
    factory_id: int = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """List nodes. Industry users see only their own factory."""
    query = db.query(models.Device)
    if current_user.role != models.UserRole.ADMIN:
        query = query.filter(models.Device.factory_id == (current_user.factory_id or -1))
    elif factory_id:
        query = query.filter(models.Device.factory_id == factory_id)
    return [_out(d) for d in query.order_by(models.Device.factory_id, models.Device.id).all()]


@router.put("/{device_pk}", response_model=schemas.Device)
def update_device(
    device_pk: int,
    update: schemas.DeviceUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Configure a node (name, stack, IP, sampling interval, stack geometry ...)."""
    require_manager(current_user)
    device = db.get(models.Device, device_pk)
    if not device:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Node not found")
    check_device_access(current_user, device)
    for k, v in update.model_dump(exclude_unset=True).items():
        setattr(device, k, v)
    db.commit()
    db.refresh(device)
    emissions._typical_cache.pop(device.id, None)
    return _out(device)


@router.post("/{device_pk}/toggle", response_model=schemas.Device)
def toggle_device(
    device_pk: int,
    enabled: Optional[bool] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Switch a node ON or OFF (omit `enabled` to flip)."""
    require_manager(current_user)
    device = db.get(models.Device, device_pk)
    if not device:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Node not found")
    check_device_access(current_user, device)
    device.is_active = (not device.is_active) if enabled is None else enabled
    if device.is_active:
        # Treat the switch-on moment as the start of a fresh measurement window, so the
        # simulator does not back-fill the time the node was deliberately switched off.
        device.last_seen = now_utc()
    db.commit()
    db.refresh(device)
    return _out(device)


@router.delete("/{device_pk}")
def delete_device(
    device_pk: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Remove a node. Its history is deleted too unless it has data (then it is only switched off)."""
    require_manager(current_user)
    device = db.get(models.Device, device_pk)
    if not device:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Node not found")
    check_device_access(current_user, device)
    has_data = db.query(models.EmissionHourly.id).filter(models.EmissionHourly.device_id == device.id).first()
    if has_data:
        device.is_active = False
        db.commit()
        return {"status": "archived", "detail": "Node has emission history; it was switched off and kept for reporting."}
    db.query(models.SensorReading).filter(models.SensorReading.device_id == device.id).delete(synchronize_session=False)
    db.query(models.Alert).filter(models.Alert.device_id == device.id).delete(synchronize_session=False)
    db.query(models.Signal).filter(models.Signal.device_id == device.id).delete(synchronize_session=False)
    db.delete(device)
    db.commit()
    return {"status": "deleted"}


@router.get("/{device_id}/status", response_model=schemas.DeviceStatus)
def get_device_status(
    device_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Node status with 24 h data availability (share of hours that received data)."""
    device = db.get(models.Device, device_id)
    if not device:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Device not found")
    check_device_access(current_user, device)
    since = now_utc() - timedelta(hours=24)
    hours = db.query(func.count(models.EmissionHourly.id)).filter(
        models.EmissionHourly.device_id == device.id, models.EmissionHourly.hour_start >= since).scalar() or 0
    return schemas.DeviceStatus(
        id=device.id, device_id=device.device_id, device_name=device.device_name,
        is_active=device.is_active, last_seen=as_utc(device.last_seen),
        uptime_percentage=min(100.0, hours / 24 * 100),
    )
