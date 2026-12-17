from sqlalchemy import Column, Integer, String, Float, DateTime, Date, ForeignKey, Boolean, Text, Enum as SQLEnum, JSON, UniqueConstraint
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.database import Base
import enum


class UserRole(enum.Enum):
    ADMIN = "admin"
    FACTORY_OWNER = "factory_owner"
    OPERATOR = "operator"
    VIEWER = "viewer"


class AlertSeverity(enum.Enum):
    INFO = "info"
    WARNING = "warning"
    CRITICAL = "critical"


class AlertStatus(enum.Enum):
    ACTIVE = "active"
    ACKNOWLEDGED = "acknowledged"
    RESOLVED = "resolved"


class SignalType(enum.Enum):
    ANOMALY = "anomaly"
    THRESHOLD_BREACH = "threshold_breach"
    PREDICTIVE = "predictive"
    MAINTENANCE = "maintenance"
    EFFICIENCY = "efficiency"


class SignalStatus(enum.Enum):
    NEW = "new"
    PROCESSING = "processing"
    COMPLETED = "completed"
    FAILED = "failed"


class User(Base):
    __tablename__ = "users"
    
    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=False)
    full_name = Column(String(255), nullable=False)
    role = Column(SQLEnum(UserRole), default=UserRole.VIEWER)
    is_active = Column(Boolean, default=True)
    factory_id = Column(Integer, ForeignKey("factories.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())
    
    factory = relationship("Factory", back_populates="users")


class Factory(Base):
    __tablename__ = "factories"
    
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False)
    location = Column(String(255))
    industry = Column(String(100))  # steel, foundry, chemicals, etc.
    contact_email = Column(String(255))
    contact_phone = Column(String(50))

    # --- CO2 compliance configuration ---
    cto_number = Column(String(100))              # SPCB Consent-to-Operate number
    pcb_category = Column(String(20))             # CPCB category: red / orange / green
    annual_co2_limit_t = Column(Float)            # permitted CO2 for the financial year (tonnes)
    daily_threshold_pct = Column(Float, default=15.0)    # alert if day-over-day increase exceeds this
    weekly_threshold_pct = Column(Float, default=10.0)   # alert if week-over-week increase exceeds this
    monthly_threshold_pct = Column(Float, default=10.0)  # alert if month-over-month increase exceeds this
    simulation_enabled = Column(Boolean, default=False)  # super-admin controlled synthetic data stream

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())
    
    users = relationship("User", back_populates="factory")
    devices = relationship("Device", back_populates="factory")
    alerts = relationship("Alert", back_populates="factory")
    reports = relationship("Report", back_populates="factory")
    signals = relationship("Signal", back_populates="factory")


class Device(Base):
    """
    A CO2 node (ESP32) on an emission stack.

    The industry adds a node with just a name, its IP address and the chimney
    diameter, and can rename it, switch it ON/OFF or delete it.
    """
    __tablename__ = "devices"

    id = Column(Integer, primary_key=True, index=True)
    device_id = Column(String(100), unique=True, index=True, nullable=False)  # auto-assigned node code
    device_name = Column(String(255), nullable=False)
    factory_id = Column(Integer, ForeignKey("factories.id"), nullable=False)
    ip_address = Column(String(64), index=True)   # how a node identifies itself on POST /ingest
    stack_diameter_m = Column(Float)              # chimney diameter: velocity -> volumetric flow
    is_active = Column(Boolean, default=True)     # switched ON/OFF by the industry
    archived = Column(Boolean, default=False)     # deleted by the industry but kept for past reports
    last_seen = Column(DateTime(timezone=True))

    # Internal (not shown in the panels)
    sampling_interval_sec = Column(Integer, default=300)  # expected reporting interval, for integration
    fuel_type = Column(String(100))               # simulator profile only
    design_flow_nm3h = Column(Float)              # simulator profile only (nominal flue-gas flow)
    design_co2_pct = Column(Float)                # simulator profile only (nominal CO2 %)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    factory = relationship("Factory", back_populates="devices")
    sensor_readings = relationship("SensorReading", back_populates="device")
    alerts = relationship("Alert", back_populates="device")
    signals = relationship("Signal", back_populates="device")


class SensorReading(Base):
    """One raw stack reading from a CO2 node (kept ~45 days; analytics read emission_hourly)."""
    __tablename__ = "sensor_readings"

    id = Column(Integer, primary_key=True, index=True)
    device_id = Column(Integer, ForeignKey("devices.id"), nullable=False, index=True)
    timestamp = Column(DateTime(timezone=True), nullable=False, index=True)

    co2_pct = Column(Float)        # CO2 concentration, % v/v
    flue_temp_c = Column(Float)    # flue gas temperature
    velocity_ms = Column(Float)    # flue gas velocity
    pressure = Column(Float)       # ambient pressure, hPa
    flow_nm3h = Column(Float)      # normalised flue gas flow (computed)
    co2_kg_h = Column(Float)       # CO2 mass rate (computed)
    co2_kg = Column(Float)         # CO2 mass attributed to this reading's interval (computed)
    source = Column(String(20), default="device")  # device | simulator | seed

    created_at = Column(DateTime(timezone=True), server_default=func.now())

    device = relationship("Device", back_populates="sensor_readings")


class EmissionHourly(Base):
    """Hourly roll-up of Scope 1 CO2 per node. All analytics/reports read from here."""
    __tablename__ = "emission_hourly"
    __table_args__ = (UniqueConstraint("device_id", "hour_start", name="uq_emission_hourly_device_hour"),)

    id = Column(Integer, primary_key=True, index=True)
    device_id = Column(Integer, ForeignKey("devices.id"), nullable=False, index=True)
    factory_id = Column(Integer, ForeignKey("factories.id"), nullable=False, index=True)
    hour_start = Column(DateTime(timezone=True), nullable=False, index=True)  # UTC, truncated to hour
    co2_kg = Column(Float, default=0.0)
    samples = Column(Integer, default=0)
    sum_co2_pct = Column(Float, default=0.0)
    sum_flow_nm3h = Column(Float, default=0.0)
    sum_flue_temp_c = Column(Float, default=0.0)
    max_co2_kg_h = Column(Float, default=0.0)


class ElectricityEntry(Base):
    """Monthly electricity consumption entered by the industry (Scope 2)."""
    __tablename__ = "electricity_entries"
    __table_args__ = (UniqueConstraint("factory_id", "period_month", name="uq_electricity_factory_month"),)

    id = Column(Integer, primary_key=True, index=True)
    factory_id = Column(Integer, ForeignKey("factories.id"), nullable=False, index=True)
    period_month = Column(Date, nullable=False)       # first day of the month
    kwh = Column(Float, nullable=False)
    emission_factor = Column(Float, nullable=False)   # kg CO2 / kWh applied
    co2_kg = Column(Float, nullable=False)
    bill_reference = Column(String(100))
    notes = Column(Text)
    entered_by = Column(Integer, ForeignKey("users.id"))
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())


class PlatformConfig(Base):
    """Singleton (id=1) platform settings controlled by the super admin."""
    __tablename__ = "platform_config"

    id = Column(Integer, primary_key=True)
    grid_emission_factor = Column(Float, default=0.727)  # kg CO2 / kWh
    emission_factor_source = Column(String(255), default="CEA CO2 Baseline Database v20.0 (FY 2023-24 weighted average)")
    simulation_enabled = Column(Boolean, default=False)  # global master switch
    simulation_interval_sec = Column(Integer, default=15)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class Alert(Base):
    __tablename__ = "alerts"
    
    id = Column(Integer, primary_key=True, index=True)
    device_id = Column(Integer, ForeignKey("devices.id"), nullable=True)  # null = factory-level alert
    factory_id = Column(Integer, ForeignKey("factories.id"), nullable=False)
    dedupe_key = Column(String(200), index=True)  # prevents raising the same alert twice for a period
    
    alert_type = Column(String(100))  # daily_increase, weekly_increase, monthly_increase, annual_limit, emission_spike
    severity = Column(SQLEnum(AlertSeverity), default=AlertSeverity.INFO)
    status = Column(SQLEnum(AlertStatus), default=AlertStatus.ACTIVE)
    
    title = Column(String(255), nullable=False)
    message = Column(Text, nullable=False)
    
    # Metrics at time of alert
    metric_value = Column(Float)
    threshold_value = Column(Float)
    
    triggered_at = Column(DateTime(timezone=True), nullable=False)
    acknowledged_at = Column(DateTime(timezone=True))
    resolved_at = Column(DateTime(timezone=True))
    acknowledged_by = Column(Integer, ForeignKey("users.id"))
    
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    
    device = relationship("Device", back_populates="alerts")
    factory = relationship("Factory", back_populates="alerts")


class Signal(Base):
    """Legacy table from the pre-CO2 version. Not used any more; kept only so old rows
    are cleaned up when a node or industry is deleted."""
    __tablename__ = "signals"
    
    id = Column(Integer, primary_key=True, index=True)
    device_id = Column(Integer, ForeignKey("devices.id"), nullable=False, index=True)
    factory_id = Column(Integer, ForeignKey("factories.id"), nullable=False, index=True)
    
    signal_type = Column(SQLEnum(SignalType), default=SignalType.ANOMALY)
    status = Column(SQLEnum(SignalStatus), default=SignalStatus.NEW)
    
    # Signal details
    title = Column(String(255), nullable=False)
    description = Column(Text)
    severity = Column(SQLEnum(AlertSeverity), default=AlertSeverity.INFO)
    
    # Analysis data
    input_data = Column(JSON)  # Sensor data that triggered the signal
    analysis_result = Column(JSON)  # AI analysis result
    recommendation = Column(Text)  # Recommended action
    
    # Confidence score (0-100)
    confidence_score = Column(Float)
    
    # Timestamps
    detected_at = Column(DateTime(timezone=True), nullable=False)
    processed_at = Column(DateTime(timezone=True))
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    
    device = relationship("Device", back_populates="signals")
    factory = relationship("Factory", back_populates="signals")


class Report(Base):
    __tablename__ = "reports"
    
    id = Column(Integer, primary_key=True, index=True)
    factory_id = Column(Integer, ForeignKey("factories.id"), nullable=False)
    
    report_type = Column(String(100))  # weekly, monthly, compliance
    report_period_start = Column(DateTime(timezone=True), nullable=False)
    report_period_end = Column(DateTime(timezone=True), nullable=False)
    
    # Report content (JSON-serializable data)
    summary = Column(Text)  # JSON string with summary metrics
    
    # File path if PDF/Excel generated
    file_path = Column(String(500))
    
    generated_by = Column(Integer, ForeignKey("users.id"))
    generated_at = Column(DateTime(timezone=True), server_default=func.now())
    
    factory = relationship("Factory", back_populates="reports")
