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


# Device (CO2 node) Schemas
class DeviceCreate(BaseModel):
    """What the industry enters to add a node."""
    device_name: str = Field(..., min_length=1, max_length=255)
    ip_address: str = Field(..., min_length=3, max_length=64)
    stack_diameter_m: float = Field(..., gt=0, le=20, description="Chimney diameter (m)")
    factory_id: Optional[int] = None  # super admin only; industry users always add to their own factory


class DeviceUpdate(BaseModel):
    device_name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    ip_address: Optional[str] = Field(default=None, min_length=3, max_length=64)
    stack_diameter_m: Optional[float] = Field(default=None, gt=0, le=20)


class Device(BaseModel):
    id: int
    device_id: str
    device_name: str
    factory_id: int
    ip_address: Optional[str] = None
    stack_diameter_m: Optional[float] = None
    is_active: bool
    last_seen: Optional[datetime] = None
    created_at: datetime
    status: Optional[str] = None  # online | offline | off

    class Config:
        from_attributes = True


# Reading sent by a CO2 node to POST /ingest
class SensorReadingCreate(BaseModel):
    ip_address: Optional[str] = None  # the node's IP as entered in the panel
    device_id: Optional[str] = None   # alternative: the node code assigned by the platform
    timestamp: Optional[datetime] = None
    co2_pct: Optional[float] = Field(default=None, ge=0, le=100)
    flue_temp_c: Optional[float] = None
    velocity_ms: Optional[float] = Field(default=None, ge=0)
    pressure: Optional[float] = Field(default=None, gt=0, description="Ambient pressure, hPa")
    flow_nm3h: Optional[float] = Field(default=None, ge=0)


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
