"""
Synthetic stack-emission generator.

Produces exactly the payload a CO2 node sends to POST /ingest
(node IP, CO2 % v/v, flue temperature, flue velocity, ambient pressure),
so the rest of the pipeline cannot tell simulated data from real data.

Model per reading:
    load      = shift pattern (continuous / two-shift) x weekday factor
    trend     = week-level scenario multiplier (gives week-over-week movement)
    upset     = occasional 10-25 min process upset (+35..60 % CO2 mass rate)
    flow      = design_flow x load x trend x sqrt(upset) x AR(1) noise
    co2 %     = design_co2 x (0.9 + 0.1 load) x sqrt(upset) x noise
    velocity  = actual flow (at flue temp / pressure) / stack area
"""
from __future__ import annotations

import math
import random
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from app import models
from app.services.emissions import CO2_DENSITY_KG_NM3, STD_PRESSURE_KPA
from app.services.timeutil import as_utc, to_ist, ist_today

FLUE_TEMP_BY_FUEL = {
    "coal": 165.0, "pet coke": 185.0, "petcoke": 185.0, "natural gas": 140.0, "png": 140.0,
    "furnace oil": 210.0, "lshs": 205.0, "biomass": 150.0, "diesel": 230.0,
}
PATTERN_BY_INDUSTRY = {
    "cement": "continuous", "steel": "continuous", "chemicals": "continuous", "power": "continuous",
    "paper": "continuous", "glass": "continuous", "textiles": "two_shift", "food": "two_shift",
}
# Week-level multipliers for the most recent weeks: index 0 = the current week (days 0-6 ago).
# Chosen so the demo shows a mix of increases, decreases and threshold breaches.
WEEK_SCENARIO = {
    "steel": [1.13, 1.00, 0.98, 1.02],
    "chemicals": [0.93, 1.00, 1.03, 0.99],
    "cement": [1.04, 1.01, 0.97, 1.00],
    "textiles": [1.06, 0.99, 1.02, 0.97],
}
# Single-day excursions: {industry: {days_ago: multiplier}}
DAY_SCENARIO = {"cement": {1: 1.20}}
UPSET_PER_DAY = 0.15  # probability of a process upset per node per day
# Typical stack CO2 % for nodes added from the panel (no simulator profile of their own)
DESIGN_CO2_BY_INDUSTRY = {
    "cement": 22.0, "steel": 16.0, "chemicals": 11.0, "power": 13.0, "textiles": 12.0,
    "paper": 12.0, "glass": 10.0, "food": 9.0,
}
DESIGN_VELOCITY_MS = 12.0  # typical flue-gas velocity at design load


def default_design_flow(device: models.Device) -> float:
    """Nominal Nm3/h for a node from its chimney diameter at a typical 12 m/s and ~170 degC."""
    d = device.stack_diameter_m or 1.0
    return DESIGN_VELOCITY_MS * math.pi * d ** 2 / 4 * 3600 * 273.15 / (273.15 + 170.0)


@dataclass
class _NodeState:
    ar: float = 0.0
    upset_until: datetime | None = None
    upset_mult: float = 1.0


@dataclass
class SyntheticGenerator:
    anchor: date = field(default_factory=ist_today)  # "today" for the week scenario
    rng: random.Random = field(default_factory=random.Random)
    state: dict = field(default_factory=dict)
    upsets: list = field(default_factory=list)  # (device_id, start, multiplier) for seeded alert history

    # ------------------------------------------------------------------ #
    def trend(self, factory: models.Factory, day: date) -> float:
        industry = (factory.industry or "").lower()
        days_ago = (self.anchor - day).days
        mult = 1.0
        if days_ago < 0:
            days_ago = 0
        weeks = WEEK_SCENARIO.get(industry)
        if weeks and days_ago // 7 < len(weeks):
            mult = weeks[days_ago // 7]
        else:
            iso = day.isocalendar()
            r = random.Random(f"{factory.id}-{iso[0]}-{iso[1]}")
            mult = 1 + 0.05 * math.sin(2 * math.pi * day.month / 12 + factory.id) + r.uniform(-0.04, 0.04)
        return mult * DAY_SCENARIO.get(industry, {}).get(days_ago, 1.0)

    @staticmethod
    def load(factory: models.Factory, local: datetime) -> float:
        pattern = PATTERN_BY_INDUSTRY.get((factory.industry or "").lower(), "continuous")
        h = local.hour + local.minute / 60
        sunday = local.weekday() == 6
        if pattern == "two_shift":
            if 6 <= h < 22:
                base = 0.95 + 0.03 * math.sin(2 * math.pi * (h - 9) / 16)
            elif 5 <= h < 6:
                base = 0.30 + 0.65 * (h - 5)
            elif 22 <= h < 23:
                base = 0.95 - 0.65 * (h - 22)
            else:
                base = 0.30
            return base * (0.45 if sunday else 1.0)
        base = 0.93 + 0.04 * math.sin(2 * math.pi * (h - 15) / 24)
        return base * (0.97 if sunday else 1.0)

    # ------------------------------------------------------------------ #
    def _targets(self, device: models.Device, factory: models.Factory, ts: datetime, interval_s: float,
                 allow_upsets: bool = True):
        local = to_ist(ts)
        st = self.state.setdefault(device.id, _NodeState())
        # AR(1) noise: slow wandering around the set point (~2 % sd)
        phi = math.exp(-interval_s / 1800)
        st.ar = phi * st.ar + math.sqrt(1 - phi ** 2) * self.rng.gauss(0, 0.02)

        upset = 1.0
        if allow_upsets:
            if st.upset_until and ts < st.upset_until:
                upset = st.upset_mult
            elif self.rng.random() < UPSET_PER_DAY * interval_s / 86400:
                st.upset_mult = self.rng.uniform(1.35, 1.6)
                st.upset_until = ts + timedelta(minutes=self.rng.uniform(10, 25))
                upset = st.upset_mult
                self.upsets.append((device.id, ts, st.upset_mult))

        load = self.load(factory, local)
        trend = self.trend(factory, local.date())
        design_flow = device.design_flow_nm3h or default_design_flow(device)
        design_co2 = device.design_co2_pct or DESIGN_CO2_BY_INDUSTRY.get((factory.industry or "").lower(), 10.0)
        flow = design_flow * load * trend * math.sqrt(upset) * (1 + st.ar) * (1 + self.rng.gauss(0, 0.008))
        co2 = design_co2 * (0.9 + 0.1 * min(load, 1.0)) * math.sqrt(upset) * (1 + self.rng.gauss(0, 0.012))
        base_temp = FLUE_TEMP_BY_FUEL.get((device.fuel_type or "").lower(), 170.0)
        flue_temp = base_temp * (0.85 + 0.15 * min(load, 1.0)) + self.rng.gauss(0, 2.0)
        return local, max(flow, 0.0), min(max(co2, 0.2), 40.0), flue_temp

    def payload(self, device: models.Device, factory: models.Factory, ts: datetime,
                interval_s: float | None = None) -> dict:
        """One ESP32-format payload for `device` at `ts`."""
        ts = as_utc(ts)
        interval_s = interval_s or device.sampling_interval_sec or 300
        local, flow, co2, flue_temp = self._targets(device, factory, ts, interval_s)
        pressure_hpa = 1006 + 3 * math.sin(2 * math.pi * (local.hour - 10) / 12) + self.rng.gauss(0, 0.6)
        diameter = device.stack_diameter_m or 1.0
        actual_m3h = flow * (273.15 + flue_temp) / 273.15 * (STD_PRESSURE_KPA / (pressure_hpa / 10))
        velocity = actual_m3h / 3600 / (math.pi * diameter ** 2 / 4)
        return {
            "ip_address": device.ip_address,
            "timestamp": ts.isoformat(),
            "co2_pct": round(co2, 3),
            "flue_temp_c": round(flue_temp, 1),
            "velocity_ms": round(velocity, 3),
            "pressure": round(pressure_hpa, 1),
        }

    def hourly_kg(self, device: models.Device, factory: models.Factory, hour_start: datetime) -> dict:
        """Direct hourly roll-up value (used to back-fill long history cheaply)."""
        mid = as_utc(hour_start) + timedelta(minutes=30)
        _, flow, co2, flue_temp = self._targets(device, factory, mid, 3600, allow_upsets=False)
        rate = co2 / 100 * flow * CO2_DENSITY_KG_NM3
        n = max(int(3600 / (device.sampling_interval_sec or 300)), 1)
        return {"co2_kg": rate, "samples": n, "sum_co2_pct": co2 * n, "sum_flow_nm3h": flow * n,
                "sum_flue_temp_c": flue_temp * n, "max_co2_kg_h": rate * 1.03}
