"""
Carbonseed demo seed.

Creates (or updates) the demo industries, logins and stack nodes and fills them with
realistic synthetic data so every screen has history to show:

  * raw 5-minute stack readings for the last RAW_DAYS days (exactly what ESP32 nodes send)
  * hourly CO2 roll-ups from the start of the financial year (1 April) to now
  * monthly electricity entries (Scope 2) from April up to last month
  * alert history (day / week / month comparisons, emission spikes, annual-limit projection)

Safe to re-run: it never deletes users or non-demo data. Industries that already have
emission data are skipped unless --reset is given (which clears only the demo
industries' emission data and regenerates it).

    python seed.py                 # seed / top up
    python seed.py --reset         # regenerate demo emission data
    python seed.py --no-sim        # leave the live simulation switched off
"""
from __future__ import annotations

import argparse
import math
import random
import sys
import time
from datetime import date, timedelta

from app import models
from app.auth import get_password_hash
from app.database import SessionLocal, engine
from app.schema_sync import sync_schema
from app.services import emissions
from app.services.synthetic import FLUE_TEMP_BY_FUEL, SyntheticGenerator
from app.services.timeutil import (
    IST, UTC, add_months, fy_start, hour_floor, ist_midnight, ist_today, now_utc, to_ist,
)

RAW_DAYS = 28

USERS = [
    # email, password, name, role, factory key  (demo logins kept exactly as before)
    ("admin@carbonseed.io", "admin123", "Admin User", models.UserRole.ADMIN, None),
    ("owner@steelforge.in", "password123", "Rajesh Kumar", models.UserRole.FACTORY_OWNER, "steel"),
    ("operator@steelforge.in", "password123", "Suresh Sharma", models.UserRole.OPERATOR, "steel"),
    ("owner@chemprocessing.in", "password123", "Amit Patel", models.UserRole.FACTORY_OWNER, "chem"),
    ("owner@aravaliclinker.in", "password123", "Kavita Rathore", models.UserRole.FACTORY_OWNER, "cement"),
    ("owner@noyyaltextiles.in", "password123", "Senthil Murugan", models.UserRole.FACTORY_OWNER, "textile"),
]

FACTORIES = {
    "steel": dict(name="Steel Forge Industries", location="Chakan MIDC, Pune, Maharashtra", industry="steel",
                  contact_email="contact@steelforge.in", contact_phone="+91-9876543210",
                  cto_number="MPCB/CTO/RED/2024/01187", pcb_category="red",
                  daily_threshold_pct=15, weekly_threshold_pct=10, monthly_threshold_pct=10),
    "chem": dict(name="Chemical Processing Ltd", location="Nandesari GIDC, Vadodara, Gujarat", industry="chemicals",
                 contact_email="info@chemprocessing.in", contact_phone="+91-9876543211",
                 cto_number="GPCB/CCA/VAD/2023/4412", pcb_category="red",
                 daily_threshold_pct=15, weekly_threshold_pct=10, monthly_threshold_pct=10),
    "cement": dict(name="Aravali Clinker Works", location="Nimbahera, Chittorgarh, Rajasthan", industry="cement",
                   contact_email="plant@aravaliclinker.in", contact_phone="+91-9876543212",
                   cto_number="RSPCB/CTO/CHT/2025/0931", pcb_category="red",
                   daily_threshold_pct=15, weekly_threshold_pct=10, monthly_threshold_pct=8),
    "textile": dict(name="Noyyal Textile Processors", location="SIPCOT Perundurai, Tiruppur, Tamil Nadu",
                    industry="textiles", contact_email="ehs@noyyaltextiles.in", contact_phone="+91-9876543213",
                    cto_number="TNPCB/CTO/TPR/2024/2270", pcb_category="red",
                    daily_threshold_pct=20, weekly_threshold_pct=10, monthly_threshold_pct=10),
}

# target projected utilisation of the annual limit -> limit is calibrated from the generated data
TARGET_UTILISATION = {"steel": 0.94, "chem": 0.78, "cement": 1.04, "textile": 0.71}
MONTHLY_KWH = {"steel": 2_400_000, "chem": 950_000, "cement": 7_200_000, "textile": 550_000}

DEVICES = [
    # key, device_id, name, stack, fuel, flow Nm3/h, CO2 %, height m, ip, off_days_ago
    ("steel", "ESP32-SF-001", "Node 1 · Reheating Furnace", "Reheating furnace stack", "furnace oil", 18000, 8.5, 32, "192.168.10.21", None),
    ("steel", "ESP32-SF-002", "Node 2 · Process Boiler", "Boiler stack (6 TPH)", "coal", 6500, 11.5, 30, "192.168.10.22", None),
    ("chem", "ESP32-CP-001", "Node 1 · Thermic Fluid Heater", "TFH stack", "coal", 9000, 12.0, 30, "10.0.4.31", None),
    ("chem", "ESP32-CP-002", "Node 2 · Process Boiler", "Gas-fired boiler stack", "natural gas", 7000, 8.0, 30, "10.0.4.32", 4),
    ("cement", "ESP32-AC-001", "Node 1 · Kiln Main Stack", "Kiln / raw mill main stack", "pet coke", 60000, 22.0, 85, "172.16.1.11", None),
    ("cement", "ESP32-AC-002", "Node 2 · Captive Power Plant", "CPP boiler stack (15 MW)", "coal", 28000, 13.0, 70, "172.16.1.12", None),
    ("textile", "ESP32-NT-001", "Node 1 · Coal Boiler", "Boiler stack (8 TPH)", "coal", 9000, 12.0, 30, "192.168.1.51", None),
    ("textile", "ESP32-NT-002", "Node 2 · Thermic Fluid Heater", "TFH stack", "biomass", 4000, 10.0, 30, "192.168.1.52", None),
]


def stack_diameter(flow_nm3h: float, fuel: str, velocity: float = 14.0) -> float:
    temp = FLUE_TEMP_BY_FUEL.get(fuel, 170.0)
    actual_m3s = flow_nm3h * (273.15 + temp) / 273.15 / 3600
    return round(math.sqrt(4 * actual_m3s / (math.pi * velocity)), 2)


def upsert_entities(db):
    factories = {}
    for key, data in FACTORIES.items():
        f = db.query(models.Factory).filter(models.Factory.name == data["name"]).first()
        if not f:
            f = models.Factory(name=data["name"])
            db.add(f)
        for k, v in data.items():
            if getattr(f, k, None) in (None, "") or k in ("industry", "location"):
                setattr(f, k, v)
        if f.simulation_enabled is None:
            f.simulation_enabled = False
        factories[key] = f
    db.commit()

    for email, pwd, name, role, fkey in USERS:
        u = db.query(models.User).filter(models.User.email == email).first()
        if not u:
            db.add(models.User(email=email, hashed_password=get_password_hash(pwd), full_name=name, role=role,
                               factory_id=factories[fkey].id if fkey else None, is_active=True))
        elif fkey and not u.factory_id:
            u.factory_id = factories[fkey].id
    db.commit()

    devices = {}
    for key, dev_id, name, stack, fuel, flow, co2, height, ip, off in DEVICES:
        d = db.query(models.Device).filter(models.Device.device_id == dev_id).first()
        if not d:
            d = models.Device(device_id=dev_id, factory_id=factories[key].id)
            db.add(d)
        d.factory_id = factories[key].id
        d.device_name, d.stack_name, d.fuel_type = name, stack, fuel
        d.device_type, d.machine_name, d.location = "ESP32", stack, stack
        d.design_flow_nm3h, d.design_co2_pct, d.stack_height_m = flow, co2, height
        d.stack_diameter_m = stack_diameter(flow, fuel)
        d.sampling_interval_sec = 300
        d.ip_address = d.ip_address or ip
        d.mac_address = d.mac_address or "24:6F:28:%02X:%02X:%02X" % tuple(random.Random(dev_id).randrange(256) for _ in range(3))
        d.firmware_version = "v2.0.0"
        devices[dev_id] = (d, key, off)
    db.commit()
    return factories, devices


def clear_emission_data(db, factory_ids):
    dev_ids = [d.id for d in db.query(models.Device).filter(models.Device.factory_id.in_(factory_ids))]
    db.query(models.SensorReading).filter(models.SensorReading.device_id.in_(dev_ids)).delete(synchronize_session=False)
    for m in (models.EmissionHourly, models.Alert, models.ElectricityEntry, models.Report):
        db.query(m).filter(m.factory_id.in_(factory_ids)).delete(synchronize_session=False)
    db.query(models.Device).filter(models.Device.id.in_(dev_ids)).update({"last_seen": None}, synchronize_session=False)
    db.commit()


def seed_factory(db, key, factory, devs, now):
    t0 = time.time()
    today = ist_today(now)
    gen = SyntheticGenerator(anchor=today, rng=random.Random(f"seed-{key}"))
    raw_start = hour_floor(now - timedelta(days=RAW_DAYS))
    history_start = ist_midnight(fy_start(today))

    # 1. Long hourly history (financial year start -> raw window)
    rows, h = [], history_start
    while h < raw_start:
        for d, _, _ in devs:
            rows.append(dict(device_id=d.id, factory_id=factory.id, hour_start=h, **gen.hourly_kg(d, factory, h)))
        h += timedelta(hours=1)
    for i in range(0, len(rows), 2000):
        db.bulk_insert_mappings(models.EmissionHourly, rows[i:i + 2000])
    db.commit()

    # 2. Raw 5-minute readings through the real ingestion pipeline
    raw_count = 0
    for d, _, off_days in devs:
        acc = emissions.HourlyAccumulator()
        end = now - timedelta(days=off_days) if off_days else now
        interval = d.sampling_interval_sec or 300
        t = raw_start
        while t <= end:
            payload = gen.payload(d, factory, t, interval)
            emissions.ingest_reading(db, d, payload, source="seed", acc=acc, check_spike=False)
            raw_count += 1
            t += timedelta(seconds=interval)
        acc.flush(db)
        if off_days:
            d.is_active = False
        db.commit()

    # 3. Electricity (Scope 2): April .. last month
    factor = emissions.grid_factor(db)
    rng = random.Random(f"kwh-{key}")
    m = fy_start(today)
    while m < today.replace(day=1):
        if not db.query(models.ElectricityEntry).filter_by(factory_id=factory.id, period_month=m).first():
            days = (add_months(m, 1) - m).days
            kwh = round(MONTHLY_KWH[key] * days / 30 * (1 + 0.05 * math.sin(m.month) + rng.uniform(-0.04, 0.04)), -2)
            db.add(models.ElectricityEntry(factory_id=factory.id, period_month=m, kwh=kwh, emission_factor=factor,
                                           co2_kg=kwh * factor, bill_reference=f"BILL-{m.strftime('%Y%m')}-{factory.id:03d}"))
        m = add_months(m, 1)
    db.commit()

    # 4. Annual permitted limit calibrated so the demo shows a spread of compliance states
    factory.annual_co2_limit_t = None
    proj = emissions.annual_projection(db, factory, now)
    factory.annual_co2_limit_t = float(round(proj["projected_total_t"] / TARGET_UTILISATION[key], -2))
    db.commit()

    # 5. Alert history: replay the comparison rules once per day (09:00 IST) over the raw window
    day = to_ist(raw_start).date() + timedelta(days=8)
    while day <= today:
        as_of = ist_midnight(day) + timedelta(hours=9)
        if as_of < now:
            emissions.evaluate_factory_alerts(db, factory, as_of)
        day += timedelta(days=1)
    emissions.evaluate_factory_alerts(db, factory, now)

    for dev_pk, ts, mult in gen.upsets:
        d = next(x for x, _, _ in devs if x.id == dev_pk)
        typical = emissions.co2_rate_kg_h(d.design_co2_pct, d.design_flow_nm3h) * 0.93
        rate = typical * mult
        local = to_ist(ts)
        emissions.raise_alert(
            db, factory_id=factory.id, device_id=d.id,
            dedupe_key=f"spike:{d.id}:{local.date()}:{local.hour // 6}",
            alert_type="emission_spike", severity=models.AlertSeverity.WARNING,
            title=f"Emission spike on {d.device_name}",
            message=(f"Instantaneous CO2 rate {rate:,.0f} kg/h is {mult * 100 - 100:.0f}% above the 7-day typical "
                     f"{typical:,.0f} kg/h at {d.stack_name}. Check combustion / fuel feed."),
            metric_value=round(rate, 1), threshold_value=round(typical * emissions.SPIKE_FACTOR, 1), triggered_at=ts)

    # older alerts have been handled by the plant team
    life = random.Random(f"alerts-{key}")
    for a in db.query(models.Alert).filter(models.Alert.factory_id == factory.id).all():
        age = now - a.triggered_at.replace(tzinfo=a.triggered_at.tzinfo or UTC)
        if age > timedelta(days=2):
            r = life.random()
            if r < 0.7:
                a.status = models.AlertStatus.RESOLVED
                a.acknowledged_at = a.triggered_at + timedelta(hours=life.uniform(0.5, 6))
                a.resolved_at = a.acknowledged_at + timedelta(hours=life.uniform(2, 30))
            elif r < 0.9:
                a.status = models.AlertStatus.ACKNOWLEDGED
                a.acknowledged_at = a.triggered_at + timedelta(hours=life.uniform(0.5, 6))
    db.commit()
    n_alerts = db.query(models.Alert).filter(models.Alert.factory_id == factory.id).count()
    print(f"  {factory.name:<28} hourly={len(rows):>6}  raw={raw_count:>6}  alerts={n_alerts:>3}  "
          f"limit={factory.annual_co2_limit_t:,.0f} t  ({time.time() - t0:.1f}s)")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--reset", action="store_true", help="regenerate emission data of the demo industries")
    ap.add_argument("--no-sim", action="store_true", help="do not switch the live simulation on")
    args = ap.parse_args()

    print("Syncing schema ...")
    for stmt in sync_schema(engine):
        print("  +", stmt)
    db = SessionLocal()
    try:
        cfg = emissions.get_platform_config(db)
        sim_was_on = bool(cfg.simulation_enabled)
        cfg.simulation_enabled = False  # pause a running API's simulation loop while seeding
        db.commit()
        factories, devices = upsert_entities(db)
        if args.reset:
            print("Clearing demo emission data ...")
            clear_emission_data(db, [f.id for f in factories.values()])

        now = now_utc()
        print(f"Generating data (raw {RAW_DAYS} days @ 5 min, hourly since 1 April) ...")
        for key, factory in factories.items():
            has_data = db.query(models.EmissionHourly.id).filter(models.EmissionHourly.factory_id == factory.id).first()
            if has_data and not args.reset:
                print(f"  {factory.name:<28} already has data – skipped (use --reset to regenerate)")
                continue
            devs = [v for v in devices.values() if v[1] == key]
            for d, _, _ in devs:
                d.is_active = True
                d.last_seen = None
            db.commit()
            seed_factory(db, key, factory, devs, now)

        if not args.no_sim:
            cfg.simulation_enabled = True
            for f in factories.values():
                f.simulation_enabled = True
        else:
            cfg.simulation_enabled = sim_was_on
        db.commit()
        print("\nLive simulation:", "ON (all demo industries)" if not args.no_sim else ("ON" if sim_was_on else "OFF"))
        print("\nDemo logins")
        for email, pwd, _, role, _ in USERS:
            print(f"  {role.value:<14} {email:<28} {pwd}")
    finally:
        db.close()


if __name__ == "__main__":
    sys.exit(main())
