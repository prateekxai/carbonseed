"""
Lightweight, additive schema sync.

`Base.metadata.create_all` only creates *missing tables*; it never alters tables
that already exist. Databases created before the CO2 pivot therefore lack the new
columns on `factories`, `devices`, `sensor_readings` and `alerts`.

This module adds any missing nullable column (never drops or rewrites data) and
relaxes `alerts.device_id` to NULLABLE (factory-level alerts have no device).
It is idempotent and safe to run on every startup.
"""
import logging
from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine
from app.database import Base

log = logging.getLogger(__name__)


def sync_schema(engine: Engine) -> list[str]:
    Base.metadata.create_all(bind=engine)

    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())
    applied: list[str] = []

    with engine.begin() as conn:
        for table in Base.metadata.sorted_tables:
            if table.name not in existing_tables:
                continue
            present = {c["name"] for c in inspector.get_columns(table.name)}
            for column in table.columns:
                if column.name in present:
                    continue
                col_type = column.type.compile(dialect=engine.dialect)
                stmt = f'ALTER TABLE {table.name} ADD COLUMN {column.name} {col_type}'
                conn.execute(text(stmt))
                applied.append(stmt)

        if engine.dialect.name == "postgresql" and "alerts" in existing_tables:
            cols = {c["name"]: c for c in inspector.get_columns("alerts")}
            if cols.get("device_id", {}).get("nullable") is False:
                conn.execute(text("ALTER TABLE alerts ALTER COLUMN device_id DROP NOT NULL"))
                applied.append("ALTER TABLE alerts ALTER COLUMN device_id DROP NOT NULL")

    for stmt in applied:
        log.info("schema_sync: %s", stmt)
    return applied
