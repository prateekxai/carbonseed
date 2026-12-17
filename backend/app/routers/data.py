from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy.orm import Session
from sqlalchemy import func, desc
from typing import List, Optional
from datetime import datetime, timedelta
from pydantic import BaseModel
from app import models, schemas, auth
from app.database import get_db
from app.services import emissions

router = APIRouter(tags=["Data Ingestion"])


class BulkReadingItem(BaseModel):
    device_id: int
    temperature: Optional[float] = None
    gas_index: Optional[float] = None
    vibration_x: Optional[float] = None
    vibration_y: Optional[float] = None
    vibration_z: Optional[float] = None
    humidity: Optional[float] = None
    pressure: Optional[float] = None
    power_consumption: Optional[float] = None
    co2_pct: Optional[float] = None
    flue_temp_c: Optional[float] = None
    velocity_ms: Optional[float] = None
    flow_nm3h: Optional[float] = None
    timestamp: Optional[datetime] = None


class BulkReadingsUpload(BaseModel):
    readings: List[BulkReadingItem]


@router.post("/ingest", status_code=status.HTTP_201_CREATED)
def ingest_sensor_data(
    data: schemas.SensorReadingCreate,
    db: Session = Depends(get_db)
):
    """
    Ingest one reading from an ESP32 stack node.

    Stack fields (`co2_pct`, `flue_temp_c`, `velocity_ms` or `flow_nm3h`) are converted
    to a CO2 mass rate (kg/h) and integrated into the hourly roll-up. Legacy fields
    (temperature, humidity, gas_index, vibration_*) are still accepted and stored.
    Readings from a node that is switched OFF are rejected with 409.
    """
    device = db.query(models.Device).filter(
        models.Device.device_id == data.device_id
    ).first()

    if not device:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Device {data.device_id} not registered"
        )
    if not device.is_active:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Node is switched off")

    reading = emissions.ingest_reading(db, device, data.model_dump(), source="device")
    db.commit()

    return {
        "status": "success",
        "message": "Data ingested successfully",
        "co2_kg_h": reading.co2_kg_h,
        "flow_nm3h": reading.flow_nm3h,
        "sampling_interval_sec": device.sampling_interval_sec or 300,
    }


@router.post("/data/bulk", status_code=status.HTTP_201_CREATED)
def bulk_upload_readings(
    data: BulkReadingsUpload,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user)
):
    """
    Bulk upload sensor readings (Admin only).
    Accepts an array of readings with device_id references.
    """
    if current_user.role != models.UserRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only admins can bulk upload data"
        )
    
    created_count = 0
    errors = []
    
    for idx, reading in enumerate(data.readings):
        # Verify device exists
        device = db.query(models.Device).filter(models.Device.id == reading.device_id).first()
        if not device:
            errors.append(f"Reading {idx}: Device {reading.device_id} not found")
            continue
        
        emissions.ingest_reading(db, device, reading.model_dump(), source="upload", check_spike=False)
        created_count += 1
    
    db.commit()
    
    return {
        "status": "success",
        "created": created_count,
        "errors": errors if errors else None
    }


@router.get("/data/latest", response_model=schemas.LatestData)
def get_latest_data(
    factory_id: Optional[int] = None,
    device_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user)
):
    """
    Get latest sensor readings aggregated across devices.
    Used for dashboard overview.
    """
    # Build query based on permissions
    query = db.query(models.SensorReading).join(models.Device)
    
    if current_user.role != models.UserRole.ADMIN:
        query = query.filter(models.Device.factory_id == current_user.factory_id)
    elif factory_id:
        query = query.filter(models.Device.factory_id == factory_id)
    
    if device_id:
        query = query.filter(models.Device.id == device_id)
    
    # Get most recent reading
    latest_reading = query.order_by(desc(models.SensorReading.timestamp)).first()
    
    if not latest_reading:
        return schemas.LatestData(
            temperature=None,
            gas_index=None,
            vibration_health="unknown",
            device_uptime=None,
            last_update=None
        )
    
    # Calculate vibration health
    vibration_health = "good"
    if latest_reading.vibration_x or latest_reading.vibration_y or latest_reading.vibration_z:
        # Simple threshold-based health check
        max_vibration = max(
            latest_reading.vibration_x or 0,
            latest_reading.vibration_y or 0,
            latest_reading.vibration_z or 0
        )
        if max_vibration > 10:
            vibration_health = "critical"
        elif max_vibration > 5:
            vibration_health = "moderate"
    
    # Calculate uptime
    now = datetime.utcnow()
    last_24h = now - timedelta(hours=24)
    
    # Count devices that have sent data in last 5 minutes
    active_devices = db.query(func.count(func.distinct(models.Device.id))).filter(
        models.Device.last_seen >= now - timedelta(minutes=5)
    )
    
    if current_user.role != models.UserRole.ADMIN:
        active_devices = active_devices.filter(models.Device.factory_id == current_user.factory_id)
    elif factory_id:
        active_devices = active_devices.filter(models.Device.factory_id == factory_id)
    
    active_count = active_devices.scalar()
    
    # Total devices
    total_devices = db.query(func.count(models.Device.id))
    if current_user.role != models.UserRole.ADMIN:
        total_devices = total_devices.filter(models.Device.factory_id == current_user.factory_id)
    elif factory_id:
        total_devices = total_devices.filter(models.Device.factory_id == factory_id)
    
    total_count = total_devices.scalar()
    
    device_uptime = (active_count / total_count * 100) if total_count > 0 else 0
    
    return schemas.LatestData(
        temperature=latest_reading.temperature,
        gas_index=latest_reading.gas_index,
        vibration_health=vibration_health,
        device_uptime=device_uptime,
        last_update=latest_reading.timestamp
    )


@router.get("/data/timeseries", response_model=List[schemas.SensorReading])
def get_timeseries_data(
    device_id: int,
    start_time: Optional[datetime] = None,
    end_time: Optional[datetime] = None,
    limit: int = Query(default=1000, le=10000),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_active_user)
):
    """
    Get time series sensor data for charting.
    Returns data points for a specific device within a time range.
    """
    # Verify device access
    device = db.query(models.Device).filter(models.Device.id == device_id).first()
    
    if not device:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Device not found"
        )
    
    if current_user.role != models.UserRole.ADMIN:
        if device.factory_id != current_user.factory_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Not authorized to view this device's data"
            )
    
    # Default to last 24 hours if no time range specified
    if not end_time:
        end_time = datetime.utcnow()
    if not start_time:
        start_time = end_time - timedelta(hours=24)
    
    # Query sensor readings
    readings = db.query(models.SensorReading).filter(
        models.SensorReading.device_id == device_id,
        models.SensorReading.timestamp >= start_time,
        models.SensorReading.timestamp <= end_time
    ).order_by(models.SensorReading.timestamp).limit(limit).all()
    
    return readings
