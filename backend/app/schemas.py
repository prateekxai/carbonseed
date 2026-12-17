from pydantic import BaseModel, EmailStr, Field
from typing import Optional, List, Any, Dict
from datetime import datetime, date
from enum import Enum


# Enums
class UserRole(str, Enum):
    ADMIN = "admin"
    FACTORY_OWNER = "factory_owner"
    OPERATOR = "operator"
    VIEWER = "viewer"


class AlertSeverity(str, Enum):
    INFO = "info"
    WARNING = "warning"
    CRITICAL = "critical"


class AlertStatus(str, Enum):
    ACTIVE = "active"
    ACKNOWLEDGED = "acknowledged"
    RESOLVED = "resolved"


class SignalType(str, Enum):
    ANOMALY = "anomaly"
    THRESHOLD_BREACH = "threshold_breach"
    PREDICTIVE = "predictive"
    MAINTENANCE = "maintenance"
    EFFICIENCY = "efficiency"


class SignalStatus(str, Enum):
    NEW = "new"
    PROCESSING = "processing"
    COMPLETED = "completed"
    FAILED = "failed"


# User Schemas
class UserBase(BaseModel):
    email: EmailStr
    full_name: str
    role: UserRole = UserRole.VIEWER
    factory_id: Optional[int] = None


class UserCreate(UserBase):
    password: str


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class User(UserBase):
    id: int
    is_active: bool
    created_at: datetime
    
    class Config:
        from_attributes = True


class UserWithFactory(User):
    """User with factory details for login response"""
    factory: Optional["Factory"] = None
    
    class Config:
        from_attributes = True


# Token Schemas
class Token(BaseModel):
    access_token: str
    token_type: str


class TokenData(BaseModel):
    email: Optional[str] = None


class LoginResponse(BaseModel):
    """Enhanced login response with user details and redirect info"""
    access_token: str
    token_type: str
    user: User
    redirect_url: str  # Where to redirect based on role
    
    class Config:
        from_attributes = True


# Factory Schemas
class FactoryBase(BaseModel):
    name: str
    location: Optional[str] = None
    industry: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    cto_number: Optional[str] = None
    pcb_category: Optional[str] = None
    annual_co2_limit_t: Optional[float] = None
    daily_threshold_pct: Optional[float] = None
    weekly_threshold_pct: Optional[float] = None
    monthly_threshold_pct: Optional[float] = None


class FactoryCreate(FactoryBase):
    pass


class FactoryUpdate(BaseModel):
    name: Optional[str] = None
    location: Optional[str] = None
    industry: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    cto_number: Optional[str] = None
    pcb_category: Optional[str] = None
    annual_co2_limit_t: Optional[float] = None
    daily_threshold_pct: Optional[float] = None
    weekly_threshold_pct: Optional[float] = None
    monthly_threshold_pct: Optional[float] = None


class Factory(FactoryBase):
    id: int
    simulation_enabled: Optional[bool] = False
    created_at: datetime
    
    class Config:
        from_attributes = True


class FactoryWithStats(Factory):
    """Factory with aggregated statistics"""
    device_count: int = 0
    user_count: int = 0
    active_alerts: int = 0
    
    class Config:
        from_attributes = True


# Device Schemas
class DeviceBase(BaseModel):
    device_id: str
    device_name: str
    device_type: Optional[str] = "ESP32"
    factory_id: int
    machine_name: Optional[str] = None
    location: Optional[str] = None
    ip_address: Optional[str] = None
    mac_address: Optional[str] = None
    stack_name: Optional[str] = None
    fuel_type: Optional[str] = None
    stack_height_m: Optional[float] = None
    stack_diameter_m: Optional[float] = None
    sampling_interval_sec: Optional[int] = 300
    design_flow_nm3h: Optional[float] = None
    design_co2_pct: Optional[float] = None


class DeviceRegister(DeviceBase):
    factory_id: Optional[int] = None  # factory owners always register into their own factory
    is_active: Optional[bool] = True


class DeviceUpdate(BaseModel):
    device_name: Optional[str] = None
    machine_name: Optional[str] = None
    location: Optional[str] = None
    firmware_version: Optional[str] = None
    ip_address: Optional[str] = None
    mac_address: Optional[str] = None
    stack_name: Optional[str] = None
    fuel_type: Optional[str] = None
    stack_height_m: Optional[float] = None
    stack_diameter_m: Optional[float] = None
    sampling_interval_sec: Optional[int] = None
    design_flow_nm3h: Optional[float] = None
    design_co2_pct: Optional[float] = None


class DeviceStatus(BaseModel):
    id: int
    device_id: str
    device_name: str
    is_active: bool
    last_seen: Optional[datetime]
    uptime_percentage: Optional[float] = None
    
    class Config:
        from_attributes = True


class Device(DeviceBase):
    id: int
    is_active: bool
    last_seen: Optional[datetime]
    firmware_version: Optional[str]
    created_at: datetime
    status: Optional[str] = None  # online | offline | off
    
    class Config:
        from_attributes = True


# Sensor Reading Schemas
class SensorReadingCreate(BaseModel):
    device_id: str  # External device_id from ESP32
    timestamp: Optional[datetime] = None
    temperature: Optional[float] = None
    gas_index: Optional[float] = None
    vibration_x: Optional[float] = None
    vibration_y: Optional[float] = None
    vibration_z: Optional[float] = None
    humidity: Optional[float] = None
    pressure: Optional[float] = None  # ambient, hPa
    power_consumption: Optional[float] = None
    # Stack CO2 measurement
    co2_pct: Optional[float] = Field(default=None, ge=0, le=100)
    flue_temp_c: Optional[float] = None
    velocity_ms: Optional[float] = Field(default=None, ge=0)
    flow_nm3h: Optional[float] = Field(default=None, ge=0)
    firmware_version: Optional[str] = None


class SensorReading(BaseModel):
    id: int
    device_id: int
    timestamp: datetime
    temperature: Optional[float]
    gas_index: Optional[float]
    vibration_x: Optional[float]
    vibration_y: Optional[float]
    vibration_z: Optional[float]
    humidity: Optional[float]
    pressure: Optional[float]
    power_consumption: Optional[float]
    co2_pct: Optional[float] = None
    flue_temp_c: Optional[float] = None
    velocity_ms: Optional[float] = None
    flow_nm3h: Optional[float] = None
    co2_kg_h: Optional[float] = None
    co2_kg: Optional[float] = None
    source: Optional[str] = None
    created_at: datetime
    
    class Config:
        from_attributes = True


class LatestData(BaseModel):
    temperature: Optional[float]
    gas_index: Optional[float]
    vibration_health: Optional[str]  # "good", "moderate", "critical"
    device_uptime: Optional[float]  # percentage
    last_update: Optional[datetime]


# Alert Schemas
class AlertBase(BaseModel):
    alert_type: str
    severity: AlertSeverity
    title: str
    message: str
    metric_value: Optional[float] = None
    threshold_value: Optional[float] = None


class AlertCreate(AlertBase):
    device_id: int
    factory_id: int
    triggered_at: datetime


class Alert(AlertBase):
    id: int
    device_id: Optional[int] = None
    factory_id: int
    status: AlertStatus
    triggered_at: datetime
    acknowledged_at: Optional[datetime]
    resolved_at: Optional[datetime]
    created_at: datetime
    
    class Config:
        from_attributes = True


# Signal Schemas
class SignalBase(BaseModel):
    signal_type: SignalType
    title: str
    description: Optional[str] = None
    severity: AlertSeverity = AlertSeverity.INFO
    recommendation: Optional[str] = None


class SignalCreate(SignalBase):
    device_id: int
    factory_id: int
    input_data: Optional[Dict[str, Any]] = None
    detected_at: datetime


class Signal(SignalBase):
    id: int
    device_id: int
    factory_id: int
    status: SignalStatus
    input_data: Optional[Dict[str, Any]]
    analysis_result: Optional[Dict[str, Any]]
    confidence_score: Optional[float]
    detected_at: datetime
    processed_at: Optional[datetime]
    created_at: datetime
    
    class Config:
        from_attributes = True


class SignalWithDevice(Signal):
    """Signal with device info for listing"""
    device: Optional[Device] = None
    
    class Config:
        from_attributes = True


# Insights Schema
class InsightMetrics(BaseModel):
    avg_temperature: Optional[float]
    max_temperature: Optional[float]
    avg_gas_index: Optional[float]
    vibration_health_score: Optional[float]
    device_uptime_percentage: Optional[float]
    anomalies_detected: int
    energy_consumption: Optional[float]


class Insight(BaseModel):
    period: str  # "24h", "7d", "30d"
    factory_id: int
    metrics: InsightMetrics
    generated_at: datetime


# Report Schemas
class ReportBase(BaseModel):
    report_type: str  # weekly, monthly, compliance
    report_period_start: datetime
    report_period_end: datetime


class ReportCreate(ReportBase):
    factory_id: int
    summary: Optional[str]


class Report(ReportBase):
    id: int
    factory_id: int
    summary: Optional[str]
    file_path: Optional[str]
    generated_at: datetime
    
    class Config:
        from_attributes = True


# Dashboard Stats Schema
class DashboardStats(BaseModel):
    total_devices: int
    active_devices: int
    total_alerts: int
    active_alerts: int
    total_signals: int
    new_signals: int
    avg_temperature: Optional[float]
    avg_gas_index: Optional[float]
    vibration_health_score: Optional[float]
    energy_consumption_24h: Optional[float]


# Electricity (Scope 2)
class ElectricityEntryIn(BaseModel):
    period_month: str = Field(..., description="YYYY-MM")
    kwh: float = Field(..., gt=0)
    bill_reference: Optional[str] = None
    notes: Optional[str] = None
    factory_id: Optional[int] = None  # admin only


class ElectricityEntry(BaseModel):
    id: int
    factory_id: int
    period_month: date
    kwh: float
    emission_factor: float
    co2_kg: float
    bill_reference: Optional[str] = None
    notes: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True


# Platform / simulation
class PlatformConfig(BaseModel):
    grid_emission_factor: float
    emission_factor_source: Optional[str] = None
    simulation_enabled: bool
    simulation_interval_sec: int

    class Config:
        from_attributes = True


class PlatformConfigUpdate(BaseModel):
    grid_emission_factor: Optional[float] = Field(default=None, gt=0, lt=5)
    emission_factor_source: Optional[str] = None
    simulation_enabled: Optional[bool] = None
    simulation_interval_sec: Optional[int] = Field(default=None, ge=5, le=300)


class IndustryCreate(FactoryBase):
    owner_name: str
    owner_email: EmailStr
    owner_password: str = Field(..., min_length=6)
    simulation_enabled: bool = False


# Update forward references
UserWithFactory.model_rebuild()
