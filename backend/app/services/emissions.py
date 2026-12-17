"""
CO2 emission engine.

* Scope 1 (direct)   : stack measurements from ESP32 nodes ->
                       kg CO2/h = CO2% / 100 x Q(Nm3/h) x 1.977 kg/Nm3
* Scope 2 (indirect) : monthly electricity (kWh) x grid emission factor (kg CO2/kWh)
* Total              : Scope 1 + Scope 2

Raw readings land in `sensor_readings`; every reading is also folded into the
`emission_hourly` roll-up which all analytics, comparisons, alerts and reports
read from (cheap queries even for a whole financial year).
"""
from __future__ import annotations

import math
import time
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from sqlalchemy import func
from sqlalchemy.orm import Session

from app import models
from app.services.timeutil import (
    UTC, IST, add_months, as_utc, fy_label, fy_start, hour_floor, ist_midnight, ist_today,
    now_utc, period_bounds, period_label, previous_period_start, to_ist,
)

CO2_DENSITY_KG_NM3 = 1.977      # CO2 density at 0 degC, 101.325 kPa
STD_PRESSURE_KPA = 101.325
DEFAULT_SAMPLING_SEC = 300
SPIKE_FACTOR = 1.30              # instantaneous rate > 130 % of the 7-day typical rate
HOUR = timedelta(hours=1)


# --------------------------------------------------------------------------- #
# Physics
# --------------------------------------------------------------------------- #
def normalised_flow_nm3h(velocity_ms: float, diameter_m: float, flue_temp_c: float | None,
                         pressure_kpa: float | None) -> float:
    """Actual stack flow (velocity x area) normalised to 0 degC / 101.325 kPa."""
    area = math.pi * diameter_m ** 2 / 4
    actual_m3h = velocity_ms * area * 3600
    t = flue_temp_c if flue_temp_c is not None else 25.0
    p = pressure_kpa if pressure_kpa else STD_PRESSURE_KPA
    return actual_m3h * (273.15 / (273.15 + t)) * (p / STD_PRESSURE_KPA)


def co2_rate_kg_h(co2_pct: float, flow_nm3h: float) -> float:
    return max(co2_pct, 0) / 100.0 * max(flow_nm3h, 0) * CO2_DENSITY_KG_NM3


def grid_factor(db: Session) -> float:
    cfg = get_platform_config(db)
    return cfg.grid_emission_factor or 0.727


def get_platform_config(db: Session) -> models.PlatformConfig:
    cfg = db.get(models.PlatformConfig, 1)
    if cfg is None:
        cfg = models.PlatformConfig(id=1)
        db.add(cfg)
        db.commit()
        db.refresh(cfg)
    return cfg


# --------------------------------------------------------------------------- #
# Hourly roll-up
# --------------------------------------------------------------------------- #
@dataclass
class _Bucket:
    co2_kg: float = 0.0
    samples: int = 0
    sum_co2_pct: float = 0.0
    sum_flow: float = 0.0
    sum_temp: float = 0.0
    max_rate: float = 0.0


@dataclass
class HourlyAccumulator:
    """Collects readings in memory and upserts them into emission_hourly in one go."""
    buckets: dict = field(default_factory=lambda: defaultdict(_Bucket))

    def add(self, device: models.Device, ts: datetime, co2_kg: float, co2_pct: float | None,
            flow: float | None, temp: float | None, rate: float | None):
        b = self.buckets[(device.id, device.factory_id, hour_floor(ts))]
        b.co2_kg += co2_kg or 0.0
        b.samples += 1
        b.sum_co2_pct += co2_pct or 0.0
        b.sum_flow += flow or 0.0
        b.sum_temp += temp or 0.0
        b.max_rate = max(b.max_rate, rate or 0.0)

    def flush(self, db: Session):
        if not self.buckets:
            return
        table = models.EmissionHourly.__table__
        if db.bind.dialect.name == "postgresql":
            from sqlalchemy.dialects.postgresql import insert
            greatest = func.greatest
        else:
            from sqlalchemy.dialects.sqlite import insert
            greatest = func.max
        rows = [
            dict(device_id=d, factory_id=f, hour_start=h, co2_kg=b.co2_kg, samples=b.samples,
                 sum_co2_pct=b.sum_co2_pct, sum_flow_nm3h=b.sum_flow, sum_flue_temp_c=b.sum_temp,
                 max_co2_kg_h=b.max_rate)
            for (d, f, h), b in self.buckets.items()
        ]
        stmt = insert(table)
        ex = stmt.excluded
        stmt = stmt.on_conflict_do_update(
            index_elements=["device_id", "hour_start"],
            set_={
                "co2_kg": table.c.co2_kg + ex.co2_kg,
                "samples": table.c.samples + ex.samples,
                "sum_co2_pct": table.c.sum_co2_pct + ex.sum_co2_pct,
                "sum_flow_nm3h": table.c.sum_flow_nm3h + ex.sum_flow_nm3h,
                "sum_flue_temp_c": table.c.sum_flue_temp_c + ex.sum_flue_temp_c,
                "max_co2_kg_h": greatest(table.c.max_co2_kg_h, ex.max_co2_kg_h),
            },
        )
        for i in range(0, len(rows), 1000):
            db.execute(stmt, rows[i:i + 1000])
        self.buckets.clear()


# --------------------------------------------------------------------------- #
# Ingestion pipeline (shared by /ingest, the simulator and batch uploads)
# --------------------------------------------------------------------------- #
def ingest_reading(db: Session, device: models.Device, data: dict, source: str = "device",
                   acc: HourlyAccumulator | None = None, check_spike: bool = True) -> models.SensorReading:
    """Validate + enrich one device payload, store it and fold it into the roll-up.

    The caller commits. If `acc` is given the roll-up is flushed by the caller.
    """
    raw_ts = data.get("timestamp")
    if isinstance(raw_ts, str):
        raw_ts = datetime.fromisoformat(raw_ts.replace("Z", "+00:00"))
    ts = as_utc(raw_ts) or now_utc()
    co2_pct = data.get("co2_pct")
    flue_temp = data.get("flue_temp_c")
    velocity = data.get("velocity_ms")
    flow = data.get("flow_nm3h")
    pressure_hpa = data.get("pressure")

    if flow is None and velocity is not None and device.stack_diameter_m:
        flow = normalised_flow_nm3h(velocity, device.stack_diameter_m, flue_temp,
                                    pressure_hpa / 10 if pressure_hpa else None)

    rate = co2_rate_kg_h(co2_pct, flow) if co2_pct is not None and flow is not None else None

    interval = device.sampling_interval_sec or DEFAULT_SAMPLING_SEC
    prev = as_utc(device.last_seen)
    if prev is None or ts < prev:
        elapsed = interval
    else:
        elapsed = min((ts - prev).total_seconds(), 2 * interval)
    co2_kg = rate * elapsed / 3600 if rate is not None else None

    reading = models.SensorReading(
        device_id=device.id, timestamp=ts,
        temperature=data.get("temperature"), humidity=data.get("humidity"), pressure=pressure_hpa,
        gas_index=data.get("gas_index"), vibration_x=data.get("vibration_x"),
        vibration_y=data.get("vibration_y"), vibration_z=data.get("vibration_z"),
        power_consumption=data.get("power_consumption"),
        co2_pct=co2_pct, flue_temp_c=flue_temp, velocity_ms=velocity,
        flow_nm3h=round(flow, 2) if flow is not None else None,
        co2_kg_h=round(rate, 3) if rate is not None else None,
        co2_kg=co2_kg, source=source,
    )
    db.add(reading)

    if prev is None or ts > prev:
        device.last_seen = ts
    if data.get("firmware_version"):
        device.firmware_version = data["firmware_version"]

    if co2_kg is not None:
        own_acc = acc is None
        acc = acc or HourlyAccumulator()
        acc.add(device, ts, co2_kg, co2_pct, flow, flue_temp, rate)
        if own_acc:
            acc.flush(db)
        if check_spike:
            _check_spike(db, device, ts, rate)
    return reading


_typical_cache: dict[int, tuple[float, float]] = {}


def typical_rate_kg_h(db: Session, device: models.Device) -> float | None:
    """Average CO2 rate over the last 7 days (cached for 10 min)."""
    hit = _typical_cache.get(device.id)
    if hit and time.monotonic() - hit[0] < 600:
        return hit[1]
    since = now_utc() - timedelta(days=7)
    total, hours = db.query(func.sum(models.EmissionHourly.co2_kg), func.count(models.EmissionHourly.id)).filter(
        models.EmissionHourly.device_id == device.id, models.EmissionHourly.hour_start >= since).one()
    value = (total / hours) if hours and hours >= 24 and total else None
    if value is None and device.design_flow_nm3h and device.design_co2_pct:
        value = co2_rate_kg_h(device.design_co2_pct, device.design_flow_nm3h)
    _typical_cache[device.id] = (time.monotonic(), value)
    return value


def _check_spike(db: Session, device: models.Device, ts: datetime, rate: float | None):
    if not rate:
        return
    typical = typical_rate_kg_h(db, device)
    if not typical or rate <= typical * SPIKE_FACTOR:
        return
    local = to_ist(ts)
    raise_alert(
        db, factory_id=device.factory_id, device_id=device.id,
        dedupe_key=f"spike:{device.id}:{local.date()}:{local.hour // 6}",
        alert_type="emission_spike", severity=models.AlertSeverity.WARNING,
        title=f"Emission spike on {device.device_name}",
        message=(f"Instantaneous CO2 rate {rate:,.0f} kg/h is {rate / typical * 100 - 100:.0f}% above the "
                 f"7-day typical {typical:,.0f} kg/h at {device.stack_name or device.device_name}. "
                 f"Check combustion / fuel feed."),
        metric_value=round(rate, 1), threshold_value=round(typical * SPIKE_FACTOR, 1), triggered_at=ts,
    )


# --------------------------------------------------------------------------- #
# Alerts
# --------------------------------------------------------------------------- #
def raise_alert(db: Session, *, factory_id: int, dedupe_key: str, alert_type: str,
                severity: models.AlertSeverity, title: str, message: str, triggered_at: datetime,
                device_id: int | None = None, metric_value: float | None = None,
                threshold_value: float | None = None) -> models.Alert | None:
    exists = db.query(models.Alert.id).filter(
        models.Alert.factory_id == factory_id, models.Alert.dedupe_key == dedupe_key).first()
    if exists:
        return None
    alert = models.Alert(
        factory_id=factory_id, device_id=device_id, dedupe_key=dedupe_key, alert_type=alert_type,
        severity=severity, status=models.AlertStatus.ACTIVE, title=title, message=message,
        metric_value=metric_value, threshold_value=threshold_value, triggered_at=triggered_at,
    )
    db.add(alert)
    db.flush()
    return alert


def evaluate_factory_alerts(db: Session, factory: models.Factory, as_of: datetime | None = None) -> int:
    """Run the comparison rules for one factory at `as_of` (default now). Returns alerts raised."""
    as_of = as_utc(as_of) or now_utc()
    raised = 0
    rows = load_window(db, [factory.id], window_start(as_of), as_of).get(factory.id, [])

    # 1. Day over day (last complete day vs the day before)
    day = complete_comparison(db, factory, "day", as_of, rows=rows)
    thr = factory.daily_threshold_pct or 15.0
    if day["change_pct"] is not None and day["change_pct"] > thr:
        raised += bool(raise_alert(
            db, factory_id=factory.id, dedupe_key=f"daily:{day['current_label']}",
            alert_type="daily_increase", severity=models.AlertSeverity.WARNING,
            title=f"Daily CO2 up {day['change_pct']:.1f}%",
            message=(f"Scope 1 emissions on {day['current_label']} were {day['current_kg'] / 1000:,.2f} t vs "
                     f"{day['previous_kg'] / 1000:,.2f} t on {day['previous_label']} "
                     f"(+{day['change_pct']:.1f}%, threshold {thr:.0f}%)."),
            metric_value=round(day["change_pct"], 2), threshold_value=thr, triggered_at=as_of))

    # 2. Week to date vs same span last week (after at least one full day)
    wk = like_for_like(db, factory, "week", as_of, rows=rows)
    thr = factory.weekly_threshold_pct or 10.0
    if wk["elapsed_hours"] >= 24 and wk["change_pct"] is not None and wk["change_pct"] > thr:
        raised += bool(raise_alert(
            db, factory_id=factory.id, dedupe_key=f"weekly:{wk['current_start']}",
            alert_type="weekly_increase", severity=models.AlertSeverity.WARNING,
            title=f"Weekly CO2 up {wk['change_pct']:.1f}% vs last week",
            message=(f"{wk['current_label']}: {wk['current_kg'] / 1000:,.1f} t so far vs "
                     f"{wk['previous_kg'] / 1000:,.1f} t in the same span of {wk['previous_label']} "
                     f"(+{wk['change_pct']:.1f}%, threshold {thr:.0f}%)."),
            metric_value=round(wk["change_pct"], 2), threshold_value=thr, triggered_at=as_of))

    # 3. Month to date vs same span last month (after 3 days)
    mo = like_for_like(db, factory, "month", as_of, rows=rows)
    thr = factory.monthly_threshold_pct or 10.0
    if mo["elapsed_hours"] >= 72 and mo["change_pct"] is not None and mo["change_pct"] > thr:
        raised += bool(raise_alert(
            db, factory_id=factory.id, dedupe_key=f"monthly:{mo['current_start']}",
            alert_type="monthly_increase", severity=models.AlertSeverity.WARNING,
            title=f"Monthly CO2 up {mo['change_pct']:.1f}%",
            message=(f"{mo['current_label']} to date: {mo['current_kg'] / 1000:,.1f} t vs "
                     f"{mo['previous_kg'] / 1000:,.1f} t in the same days of {mo['previous_label']} "
                     f"(+{mo['change_pct']:.1f}%, threshold {thr:.0f}%)."),
            metric_value=round(mo["change_pct"], 2), threshold_value=thr, triggered_at=as_of))

    # 4. Annual permitted limit projection
    if factory.annual_co2_limit_t:
        proj = annual_projection(db, factory, as_of)
        util = proj["projected_utilisation_pct"]
        if util is not None and util >= 90:
            level = "critical" if util > 100 else "warning"
            month_key = to_ist(as_of).strftime("%Y-%m")
            raised += bool(raise_alert(
                db, factory_id=factory.id, dedupe_key=f"cap:{proj['fy_label']}:{level}:{month_key}",
                alert_type="annual_limit", severity=(models.AlertSeverity.CRITICAL if level == "critical"
                                                     else models.AlertSeverity.WARNING),
                title=("Projected to exceed annual CO2 limit" if level == "critical"
                       else "Approaching annual CO2 limit"),
                message=(f"{proj['fy_label']} projection is {proj['projected_total_t']:,.0f} t against a permitted "
                         f"{factory.annual_co2_limit_t:,.0f} t ({util:.1f}%). Year to date: "
                         f"{proj['ytd_total_t']:,.0f} t."),
                metric_value=round(util, 2), threshold_value=100.0 if level == "critical" else 90.0,
                triggered_at=as_of))
    return raised


# --------------------------------------------------------------------------- #
# Aggregation
# --------------------------------------------------------------------------- #
_H = models.EmissionHourly
_HOUR_COLS = (_H.device_id, _H.factory_id, _H.hour_start, _H.co2_kg, _H.samples, _H.sum_co2_pct,
              _H.sum_flow_nm3h, _H.sum_flue_temp_c, _H.max_co2_kg_h)


def _hour_rows(db: Session, factory_id: int, start: datetime, end: datetime, device_id: int | None = None):
    """Light-weight column rows (no ORM objects) of one factory's roll-up."""
    q = db.query(*_HOUR_COLS).filter(
        models.EmissionHourly.factory_id == factory_id,
        models.EmissionHourly.hour_start >= hour_floor(start),
        models.EmissionHourly.hour_start < end,
    )
    if device_id:
        q = q.filter(models.EmissionHourly.device_id == device_id)
    return q.all()


def window_start(as_of: datetime) -> datetime:
    """Earliest instant any day / week / month comparison at `as_of` needs (two months back)."""
    return ist_midnight(add_months(ist_today(as_of).replace(day=1), -2))


def load_window(db: Session, factory_ids: list[int], start: datetime, end: datetime) -> dict[int, list]:
    """Hourly rows of several factories in ONE query (keeps remote-DB round trips low)."""
    out: dict[int, list] = {fid: [] for fid in factory_ids}
    if not factory_ids:
        return out
    q = db.query(models.EmissionHourly.factory_id, models.EmissionHourly.device_id,
                 models.EmissionHourly.hour_start, models.EmissionHourly.co2_kg).filter(
        models.EmissionHourly.factory_id.in_(factory_ids),
        models.EmissionHourly.hour_start >= hour_floor(start),
        models.EmissionHourly.hour_start < as_utc(end) + HOUR,
    )
    for r in q.all():
        out[r.factory_id].append(r)
    return out


def scope1_kg(db: Session, factory_id: int, start: datetime, end: datetime,
              device_id: int | None = None, now: datetime | None = None, rows: list | None = None) -> float:
    """Scope 1 kg in [start, end). Boundary hours are pro-rated; the running hour counts as is.

    Pass `rows` (from load_window) to answer from memory instead of querying.
    """
    start, end = as_utc(start), as_utc(end)
    now = as_utc(now) or now_utc()
    total = 0.0
    if rows is None:
        rows = _hour_rows(db, factory_id, start, end, device_id)
    else:
        lo = hour_floor(start)
        rows = [r for r in rows if lo <= as_utc(r.hour_start) < end and (device_id is None or r.device_id == device_id)]
    for r in rows:
        hs = as_utc(r.hour_start)
        he = min(hs + HOUR, max(now, hs + timedelta(seconds=1)))
        if hs >= start and hs + HOUR <= end:
            total += r.co2_kg or 0
            continue
        overlap = (min(he, end) - max(hs, start)).total_seconds()
        span = (he - hs).total_seconds()
        if overlap > 0 and span > 0:
            total += (r.co2_kg or 0) * min(1.0, overlap / span)
    return total


def scope2_by_month(db: Session, factory_id: int, start_month: date, end_month: date) -> dict[date, models.ElectricityEntry]:
    rows = db.query(models.ElectricityEntry).filter(
        models.ElectricityEntry.factory_id == factory_id,
        models.ElectricityEntry.period_month >= start_month,
        models.ElectricityEntry.period_month < end_month,
    ).all()
    return {r.period_month: r for r in rows}


def _pct(cur: float, prev: float) -> float | None:
    if not prev:
        return None
    return (cur - prev) / prev * 100.0


def _status(change: float | None, threshold: float) -> str:
    if change is None:
        return "no_baseline"
    if change > threshold:
        return "above_threshold"
    return "increase" if change > 0 else "decrease"


def _threshold(factory: models.Factory, kind: str) -> float:
    return {"day": factory.daily_threshold_pct or 15.0, "week": factory.weekly_threshold_pct or 10.0,
            "month": factory.monthly_threshold_pct or 10.0}.get(kind, 10.0)


def like_for_like(db: Session, factory: models.Factory, kind: str, as_of: datetime | None = None,
                  rows: list | None = None) -> dict:
    """Period-to-date vs the same elapsed span of the previous period (e.g. Mon-Wed vs last Mon-Wed)."""
    as_of = as_utc(as_of) or now_utc()
    today = ist_today(as_of)
    s, e = period_bounds(kind, today)
    ps = previous_period_start(kind, s)
    cur_start, prev_start = ist_midnight(s), ist_midnight(ps)
    elapsed = as_of - cur_start
    prev_end = min(prev_start + elapsed, cur_start)
    cur = scope1_kg(db, factory.id, cur_start, as_of, now=as_of, rows=rows)
    prev = scope1_kg(db, factory.id, prev_start, prev_end, now=as_of, rows=rows)
    change = _pct(cur, prev)
    thr = _threshold(factory, kind)
    return {
        "kind": kind, "mode": "to_date",
        "current_start": s.isoformat(), "current_label": period_label(kind, s),
        "previous_start": ps.isoformat(), "previous_label": period_label(kind, ps),
        "current_kg": round(cur, 1), "previous_kg": round(prev, 1),
        "change_pct": round(change, 2) if change is not None else None,
        "threshold_pct": thr, "status": _status(change, thr),
        "elapsed_hours": round(elapsed.total_seconds() / 3600, 2),
    }


def complete_comparison(db: Session, factory: models.Factory, kind: str, as_of: datetime | None = None,
                        rows: list | None = None) -> dict:
    """Last complete period vs the one before it (e.g. yesterday vs day before)."""
    as_of = as_utc(as_of) or now_utc()
    s, _ = period_bounds(kind, ist_today(as_of))
    last_s = previous_period_start(kind, s)
    prev_s = previous_period_start(kind, last_s)
    cur = scope1_kg(db, factory.id, ist_midnight(last_s), ist_midnight(s), now=as_of, rows=rows)
    prev = scope1_kg(db, factory.id, ist_midnight(prev_s), ist_midnight(last_s), now=as_of, rows=rows)
    change = _pct(cur, prev)
    thr = _threshold(factory, kind)
    return {
        "kind": kind, "mode": "complete",
        "current_start": last_s.isoformat(), "current_label": period_label(kind, last_s),
        "previous_start": prev_s.isoformat(), "previous_label": period_label(kind, prev_s),
        "current_kg": round(cur, 1), "previous_kg": round(prev, 1),
        "change_pct": round(change, 2) if change is not None else None,
        "threshold_pct": thr, "status": _status(change, thr),
    }


def series(db: Session, factory_id: int, kind: str, count: int, as_of: datetime | None = None,
           include_current: bool = True) -> list[dict]:
    """Per-period Scope 1 totals (and Scope 2 for months / years) with per-node split."""
    as_of = as_utc(as_of) or now_utc()
    s, _ = period_bounds(kind, ist_today(as_of))
    starts = [s]
    for _ in range(count - 1):
        starts.append(previous_period_start(kind, starts[-1]))
    starts.reverse()
    if not include_current:
        starts = [previous_period_start(kind, starts[0])] + starts[:-1]

    first = ist_midnight(starts[0])
    last_end = ist_midnight(period_bounds(kind, starts[-1])[1])
    rows = _hour_rows(db, factory_id, first, min(last_end, as_of + HOUR))
    devices = {d.id: d for d in db.query(models.Device).filter(models.Device.factory_id == factory_id)}
    factory = db.get(models.Factory, factory_id)

    buckets: dict[date, dict] = {st: {"kg": 0.0, "nodes": defaultdict(float), "samples": 0} for st in starts}
    for r in rows:
        d = to_ist(r.hour_start).date()
        st = period_bounds(kind, d)[0]
        if st in buckets:
            buckets[st]["kg"] += r.co2_kg or 0
            buckets[st]["nodes"][r.device_id] += r.co2_kg or 0
            buckets[st]["samples"] += r.samples or 0

    scope2 = {}
    if kind in ("month", "year"):
        m0 = starts[0] if kind == "month" else starts[0]
        m1 = add_months(starts[-1], 1) if kind == "month" else date(starts[-1].year + 1, 4, 1)
        scope2 = scope2_by_month(db, factory_id, m0, m1)

    out, prev_kg = [], None
    for st in starts:
        b = buckets[st]
        s2 = None
        if kind == "month":
            e = scope2.get(st)
            s2 = e.co2_kg if e else None
        elif kind == "year":
            vals = [e.co2_kg for m, e in scope2.items() if fy_start(m) == st]
            s2 = sum(vals) if vals else None
        is_current = period_bounds(kind, st)[0] <= ist_today(as_of) < period_bounds(kind, st)[1]
        change = _pct(b["kg"], prev_kg) if prev_kg is not None else None
        if is_current and kind != "year" and factory is not None:
            # compare the same elapsed span (rows cover the previous bucket when count >= 2)
            change = like_for_like(db, factory, kind, as_of, rows=rows if len(starts) >= 2 else None)["change_pct"]
        out.append({
            "start": st.isoformat(),
            "label": period_label(kind, st),
            "short_label": _short_label(kind, st),
            "scope1_kg": round(b["kg"], 1),
            "scope2_kg": round(s2, 1) if s2 is not None else None,
            "total_kg": round(b["kg"] + (s2 or 0), 1),
            "change_pct": round(change, 2) if change is not None else None,
            "is_current": is_current,
            "nodes": {devices[k].device_name if k in devices else str(k): round(v, 1)
                      for k, v in b["nodes"].items()},
        })
        prev_kg = b["kg"]
    return out


def _short_label(kind: str, st: date) -> str:
    if kind == "day":
        return st.strftime("%d %b")
    if kind == "week":
        return f"W{st.isocalendar()[1]:02d}"
    if kind == "month":
        return st.strftime("%b %y")
    return fy_label(st)


def fy_aggregates(db: Session, factory_ids: list[int], as_of: datetime) -> dict[int, tuple[float, datetime | None]]:
    """(Scope 1 kg FY-to-date, first data hour) per factory, in one grouped query.

    FY start is bucket-aligned and the running hour counts as measured, so a plain SUM is exact.
    """
    start = ist_midnight(fy_start(ist_today(as_of)))
    q = db.query(models.EmissionHourly.factory_id, func.sum(models.EmissionHourly.co2_kg),
                 func.min(models.EmissionHourly.hour_start)).filter(
        models.EmissionHourly.factory_id.in_(factory_ids),
        models.EmissionHourly.hour_start >= start, models.EmissionHourly.hour_start < as_of,
    ).group_by(models.EmissionHourly.factory_id)
    out = {fid: (0.0, None) for fid in factory_ids}
    for fid, total, first in q.all():
        out[fid] = (float(total or 0.0), first)
    return out


def fy_scope2_entries(db: Session, factory_ids: list[int], as_of: datetime) -> dict[int, dict]:
    fys = fy_start(ist_today(as_of))
    out: dict[int, dict] = {fid: {} for fid in factory_ids}
    for e in db.query(models.ElectricityEntry).filter(
            models.ElectricityEntry.factory_id.in_(factory_ids),
            models.ElectricityEntry.period_month >= fys,
            models.ElectricityEntry.period_month < date(fys.year + 1, 4, 1)).all():
        out[e.factory_id][e.period_month] = e
    return out


def annual_projection(db: Session, factory: models.Factory, as_of: datetime | None = None,
                      agg: tuple | None = None, entries: dict | None = None) -> dict:
    as_of = as_utc(as_of) or now_utc()
    fys = fy_start(ist_today(as_of))
    fye = date(fys.year + 1, 4, 1)
    start, end = ist_midnight(fys), ist_midnight(fye)
    s1, first = agg if agg is not None else fy_aggregates(db, [factory.id], as_of)[factory.id]

    data_start = max(as_utc(first), start) if first else start
    covered_days = max((as_of - data_start).total_seconds() / 86400, 1e-6)
    remaining_days = max((end - as_of).total_seconds() / 86400, 0)
    s1_proj = s1 + (s1 / covered_days) * remaining_days if first else 0.0

    if entries is None:
        entries = scope2_by_month(db, factory.id, fys, fye)
    s2 = sum(e.co2_kg for e in entries.values())
    months_left = 12 - len(entries)
    s2_proj = s2 + (s2 / len(entries)) * months_left if entries else 0.0

    total_proj_t = (s1_proj + s2_proj) / 1000
    limit = factory.annual_co2_limit_t
    return {
        "fy_label": fy_label(fys), "fy_start": fys.isoformat(), "fy_end": fye.isoformat(),
        "ytd_scope1_t": round(s1 / 1000, 2), "ytd_scope2_t": round(s2 / 1000, 2),
        "ytd_total_t": round((s1 + s2) / 1000, 2),
        "projected_scope1_t": round(s1_proj / 1000, 1), "projected_scope2_t": round(s2_proj / 1000, 1),
        "projected_total_t": round(total_proj_t, 1),
        "annual_limit_t": limit,
        "ytd_utilisation_pct": round((s1 + s2) / 1000 / limit * 100, 2) if limit else None,
        "projected_utilisation_pct": round(total_proj_t / limit * 100, 2) if limit else None,
        "scope2_months_entered": len(entries),
        "fy_elapsed_pct": round((as_of - start).total_seconds() / (end - start).total_seconds() * 100, 1),
    }


def node_status(device: models.Device, now: datetime | None = None) -> str:
    if not device.is_active:
        return "off"
    now = as_utc(now) or now_utc()
    last = as_utc(device.last_seen)
    window = max(3 * (device.sampling_interval_sec or DEFAULT_SAMPLING_SEC), 900)
    if last and (now - last).total_seconds() <= window:
        return "online"
    return "offline"


def latest_rates(db: Session, device_ids: list[int], as_of: datetime) -> dict[int, float]:
    """Latest CO2 rate per node from the last 30 minutes, in one query."""
    if not device_ids:
        return {}
    out: dict[int, tuple] = {}
    for dev, ts, rate in db.query(models.SensorReading.device_id, models.SensorReading.timestamp,
                                  models.SensorReading.co2_kg_h).filter(
            models.SensorReading.device_id.in_(device_ids), models.SensorReading.co2_kg_h.isnot(None),
            models.SensorReading.timestamp >= as_of - timedelta(minutes=30)).all():
        if dev not in out or as_utc(ts) > out[dev][0]:
            out[dev] = (as_utc(ts), rate)
    return {k: v[1] for k, v in out.items()}


def current_rate_kg_h(db: Session, device: models.Device) -> float | None:
    r = db.query(models.SensorReading.co2_kg_h).filter(
        models.SensorReading.device_id == device.id, models.SensorReading.co2_kg_h.isnot(None)
    ).order_by(models.SensorReading.timestamp.desc()).first()
    return r[0] if r else None


def factory_overview(db: Session, factory: models.Factory, as_of: datetime | None = None) -> dict:
    as_of = as_utc(as_of) or now_utc()
    devices = db.query(models.Device).filter(models.Device.factory_id == factory.id).order_by(models.Device.id).all()
    today = ist_today(as_of)
    rows = load_window(db, [factory.id], window_start(as_of), as_of)[factory.id]
    rates = latest_rates(db, [d.id for d in devices], as_of)
    nodes, live_rate = [], 0.0
    for d in devices:
        status = node_status(d, as_of)
        rate = rates.get(d.id)
        if status == "online" and rate:
            live_rate += rate
        nodes.append({
            "id": d.id, "device_id": d.device_id, "device_name": d.device_name, "stack_name": d.stack_name,
            "status": status, "is_active": d.is_active, "last_seen": as_utc(d.last_seen),
            "current_rate_kg_h": round(rate, 1) if rate is not None else None,
            "today_kg": round(scope1_kg(db, factory.id, ist_midnight(today), as_of, device_id=d.id, now=as_of, rows=rows), 1),
        })
    active_alerts = db.query(func.count(models.Alert.id)).filter(
        models.Alert.factory_id == factory.id, models.Alert.status == models.AlertStatus.ACTIVE).scalar() or 0
    last_month = add_months(today.replace(day=1), -1)
    elec = db.query(models.ElectricityEntry).filter(
        models.ElectricityEntry.factory_id == factory.id, models.ElectricityEntry.period_month == last_month).first()
    return {
        "factory": {"id": factory.id, "name": factory.name, "industry": factory.industry,
                    "location": factory.location, "annual_co2_limit_t": factory.annual_co2_limit_t,
                    "simulation_enabled": bool(factory.simulation_enabled)},
        "generated_at": as_of,
        "live_rate_kg_h": round(live_rate, 1),
        "today": like_for_like(db, factory, "day", as_of, rows=rows),
        "week": like_for_like(db, factory, "week", as_of, rows=rows),
        "month": like_for_like(db, factory, "month", as_of, rows=rows),
        "yesterday": complete_comparison(db, factory, "day", as_of, rows=rows),
        "last_week": complete_comparison(db, factory, "week", as_of, rows=rows),
        "last_month": complete_comparison(db, factory, "month", as_of, rows=rows),
        "annual": annual_projection(db, factory, as_of),
        "nodes": nodes,
        "nodes_online": sum(1 for n in nodes if n["status"] == "online"),
        "nodes_total": len(nodes),
        "active_alerts": active_alerts,
        "scope2_pending_month": None if elec else last_month.isoformat(),
        "grid_emission_factor": grid_factor(db),
    }
