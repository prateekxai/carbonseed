"""
CO2 nodes (ESP32 on an emission stack).

The industry adds a node with a name, its IP address and the chimney diameter,
and can rename it, switch it ON/OFF or delete it. A node that is OFF is skipped
by the simulator and its readings are rejected by /ingest.
"""
import ipaddress
import secrets
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app import auth, models, schemas
from app.database import get_db
from app.deps import check_device_access, require_manager, resolve_factory
from app.services import emissions
from app.services.timeutil import now_utc

router = APIRouter(prefix="/devices", tags=["Devices"])


def _out(device: models.Device) -> schemas.Device:
    d = schemas.Device.model_validate(device)
    d.status = emissions.node_status(device)
    return d


def _clean_ip(value: str) -> str:
    try:
        return str(ipaddress.ip_address(value.strip()))
    except ValueError:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Enter a valid IP address, e.g. 192.168.1.50")


def _check_ip_free(db: Session, ip: str, exclude_pk: Optional[int] = None):
    q = db.query(models.Device.id).filter(models.Device.ip_address == ip, models.Device.archived.isnot(True))
    if exclude_pk:
        q = q.filter(models.Device.id != exclude_pk)
    if q.first():
        raise HTTPException(status.HTTP_409_CONFLICT, "Another device already uses this IP address")


def _new_code(db: Session) -> str:
    while True:
        code = f"NODE-{secrets.token_hex(3).upper()}"
        if not db.query(models.Device.id).filter(models.Device.device_id == code).first():
            return code


def _get(db: Session, pk: int, user: models.User) -> models.Device:
    device = db.get(models.Device, pk)
    if not device or device.archived:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Device not found")
    check_device_access(user, device)
    return device


@router.get("", response_model=List[schemas.Device])
def list_devices(
    factory_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Nodes of the user's industry (super admin: pass factory_id)."""
    query = db.query(models.Device).filter(models.Device.archived.isnot(True))
    if current_user.role != models.UserRole.ADMIN:
        query = query.filter(models.Device.factory_id == (current_user.factory_id or -1))
    elif factory_id:
        query = query.filter(models.Device.factory_id == factory_id)
    return [_out(d) for d in query.order_by(models.Device.factory_id, models.Device.id).all()]


@router.post("", response_model=schemas.Device, status_code=status.HTTP_201_CREATED)
def add_device(
    body: schemas.DeviceCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Add a node: name + IP address + chimney diameter. It is switched ON straight away."""
    require_manager(current_user)
    factory = resolve_factory(db, current_user, body.factory_id)
    ip = _clean_ip(body.ip_address)
    _check_ip_free(db, ip)
    device = models.Device(
        device_id=_new_code(db), device_name=body.device_name.strip(), factory_id=factory.id,
        ip_address=ip, stack_diameter_m=body.stack_diameter_m, is_active=True, archived=False,
        last_seen=now_utc(),  # start of its measurement window (no back-fill before it existed)
    )
    db.add(device)
    db.commit()
    db.refresh(device)
    return _out(device)


@router.put("/{device_pk}", response_model=schemas.Device)
def update_device(
    device_pk: int,
    body: schemas.DeviceUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user),
):
    """Edit a node's name, IP address or chimney diameter."""
    require_manager(current_user)
    device = _get(db, device_pk, current_user)
    data = body.model_dump(exclude_unset=True)
    if data.get("ip_address"):
        data["ip_address"] = _clean_ip(data["ip_address"])
        _check_ip_free(db, data["ip_address"], exclude_pk=device.id)
    if "device_name" in data and data["device_name"]:
        data["device_name"] = data["device_name"].strip()
    for k, v in data.items():
        if v is not None:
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
    device = _get(db, device_pk, current_user)
    device.is_active = (not device.is_active) if enabled is None else enabled
    if device.is_active:
        # The switch-on moment starts a fresh measurement window, so the simulator does
        # not back-fill the time the node was deliberately switched off.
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
    """Delete a node. If it already measured emissions, those stay in past reports."""
    require_manager(current_user)
    device = _get(db, device_pk, current_user)
    has_history = db.query(models.EmissionHourly.id).filter(models.EmissionHourly.device_id == device.id).first()
    if has_history:
        device.archived = True
        device.is_active = False
        db.commit()
        return {"status": "deleted"}
    db.query(models.SensorReading).filter(models.SensorReading.device_id == device.id).delete(synchronize_session=False)
    db.query(models.Alert).filter(models.Alert.device_id == device.id).delete(synchronize_session=False)
    db.query(models.Signal).filter(models.Signal.device_id == device.id).delete(synchronize_session=False)
    db.delete(device)
    db.commit()
    return {"status": "deleted"}
