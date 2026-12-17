"""Reading ingestion from CO2 nodes."""
import ipaddress

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app import models, schemas
from app.database import get_db
from app.services import emissions

router = APIRouter(tags=["Data Ingestion"])


def find_node(db: Session, ip_address: str | None, device_id: str | None) -> models.Device | None:
    q = db.query(models.Device).filter(models.Device.archived.isnot(True))
    if device_id:
        return q.filter(models.Device.device_id == device_id.strip().upper()).first()
    if ip_address:
        ip = ip_address.strip()
        try:
            ip = str(ipaddress.ip_address(ip))  # same normalisation as when the node was added
        except ValueError:
            pass
        return q.filter(models.Device.ip_address == ip).first()
    return None


@router.post("/ingest", status_code=status.HTTP_201_CREATED)
def ingest_sensor_data(data: schemas.SensorReadingCreate, db: Session = Depends(get_db)):
    """
    Ingest one reading from a CO2 node.

    The node identifies itself by `ip_address` (as entered in the panel) or by its
    node code `device_id`. `co2_pct` + `flue_temp_c` + `velocity_ms` (+ `pressure`)
    are converted to a CO2 mass rate with the chimney diameter and folded into the
    hourly roll-up. Readings from a node that is switched OFF are rejected with 409.
    """
    if not data.ip_address and not data.device_id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Send ip_address (or device_id)")
    device = find_node(db, data.ip_address, data.device_id)
    if not device:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"No device registered for {data.ip_address or data.device_id}")
    if not device.is_active:
        raise HTTPException(status.HTTP_409_CONFLICT, "Device is switched off")

    reading = emissions.ingest_reading(db, device, data.model_dump(), source="device")
    db.commit()
    return {
        "status": "success",
        "node": device.device_name,
        "co2_kg_h": reading.co2_kg_h,
        "flow_nm3h": reading.flow_nm3h,
        "sampling_interval_sec": device.sampling_interval_sec or emissions.DEFAULT_SAMPLING_SEC,
    }
