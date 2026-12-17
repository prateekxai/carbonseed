"""
Report generation: daily, weekly, monthly and annual (financial-year) compliance reports.

Every report is built from the hourly roll-up (Scope 1) and the monthly electricity
entries (Scope 2). Output formats: JSON (API), CSV (spreadsheet) and a self-contained,
print-ready HTML document (the dashboard prints it to PDF).
"""
from __future__ import annotations

import csv
import html
import io
from collections import defaultdict
from datetime import date, datetime, timedelta

from sqlalchemy.orm import Session

from app import models
from app.services import emissions
from app.services.timeutil import (
    add_months, as_utc, fy_label, ist_midnight, now_utc, period_bounds, period_label,
    previous_period_start, to_ist,
)

KIND_TO_PERIOD = {"daily": "day", "weekly": "week", "monthly": "month", "annual": "year"}
TITLES = {"daily": "Daily CO2 Emission Report", "weekly": "Weekly CO2 Emission Report",
          "monthly": "Monthly CO2 Emission Report", "annual": "Annual CO2 Compliance Report"}


def build_report(db: Session, factory: models.Factory, kind: str, anchor: date) -> dict:
    pk = KIND_TO_PERIOD[kind]
    s, e = period_bounds(pk, anchor)
    start, end = ist_midnight(s), ist_midnight(e)
    now = now_utc()
    eff_end = min(end, now)
    in_progress = end > now
    prev_s = previous_period_start(pk, s)
    prev_start = ist_midnight(prev_s)
    prev_end = min(prev_start + (eff_end - start), start) if in_progress else start

    devices = db.query(models.Device).filter(models.Device.factory_id == factory.id).order_by(models.Device.id).all()
    rows = emissions._hour_rows(db, factory.id, start, eff_end)

    scope1 = emissions.scope1_kg(db, factory.id, start, eff_end, now=now)
    prev_scope1 = emissions.scope1_kg(db, factory.id, prev_start, prev_end, now=now)
    change = emissions._pct(scope1, prev_scope1)
    threshold = {"day": factory.daily_threshold_pct, "week": factory.weekly_threshold_pct,
                 "month": factory.monthly_threshold_pct}.get(pk)

    # ---- per node --------------------------------------------------------
    hours_in_period = max((eff_end - start).total_seconds() / 3600, 1e-6)
    per_dev = defaultdict(lambda: {"kg": 0.0, "samples": 0, "co2": 0.0, "flow": 0.0, "temp": 0.0, "max": 0.0, "hours": 0})
    for r in rows:
        d = per_dev[r.device_id]
        d["kg"] += r.co2_kg or 0
        d["samples"] += r.samples or 0
        d["co2"] += r.sum_co2_pct or 0
        d["flow"] += r.sum_flow_nm3h or 0
        d["temp"] += r.sum_flue_temp_c or 0
        d["max"] = max(d["max"], r.max_co2_kg_h or 0)
        d["hours"] += 1
    nodes = []
    for dev in devices:
        d = per_dev.get(dev.id)
        if not d and not dev.is_active:
            continue
        d = d or {"kg": 0.0, "samples": 0, "co2": 0.0, "flow": 0.0, "temp": 0.0, "max": 0.0, "hours": 0}
        n = d["samples"] or 1
        nodes.append({
            "device_id": dev.device_id, "name": dev.device_name, "stack": dev.stack_name, "fuel": dev.fuel_type,
            "co2_t": round(d["kg"] / 1000, 3),
            "share_pct": round(d["kg"] / scope1 * 100, 1) if scope1 else 0.0,
            "avg_co2_pct": round(d["co2"] / n, 2) if d["samples"] else None,
            "avg_flow_nm3h": round(d["flow"] / n, 0) if d["samples"] else None,
            "avg_flue_temp_c": round(d["temp"] / n, 1) if d["samples"] else None,
            "peak_rate_kg_h": round(d["max"], 1),
            "data_availability_pct": round(min(100.0, d["hours"] / hours_in_period * 100), 1),
        })

    # ---- breakdown -------------------------------------------------------
    breakdown = []
    if pk == "day":
        by_hour = defaultdict(float)
        for r in rows:
            by_hour[to_ist(r.hour_start).hour] += r.co2_kg or 0
        for h in range(24):
            if ist_midnight(s) + timedelta(hours=h) >= eff_end and not by_hour.get(h):
                continue
            breakdown.append({"label": f"{h:02d}:00", "scope1_t": round(by_hour.get(h, 0) / 1000, 3)})
    elif pk in ("week", "month"):
        by_day = defaultdict(float)
        for r in rows:
            by_day[to_ist(r.hour_start).date()] += r.co2_kg or 0
        d = s
        while d < e and ist_midnight(d) < eff_end:
            breakdown.append({"label": d.strftime("%a %d %b"), "scope1_t": round(by_day.get(d, 0) / 1000, 3)})
            d += timedelta(days=1)
    else:
        by_month = defaultdict(float)
        for r in rows:
            by_month[to_ist(r.hour_start).date().replace(day=1)] += r.co2_kg or 0
        entries = emissions.scope2_by_month(db, factory.id, s, e)
        m = s
        while m < e and ist_midnight(m) < eff_end:
            ent = entries.get(m)
            s1 = by_month.get(m, 0) / 1000
            s2 = ent.co2_kg / 1000 if ent else None
            breakdown.append({"label": m.strftime("%b %Y"), "scope1_t": round(s1, 2),
                              "kwh": ent.kwh if ent else None,
                              "scope2_t": round(s2, 2) if s2 is not None else None,
                              "total_t": round(s1 + (s2 or 0), 2)})
            m = add_months(m, 1)

    # ---- scope 2 ---------------------------------------------------------
    scope2_kg, kwh, factor, scope2_note = None, None, None, None
    if pk == "month":
        ent = emissions.scope2_by_month(db, factory.id, s, add_months(s, 1)).get(s)
        if ent:
            scope2_kg, kwh, factor = ent.co2_kg, ent.kwh, ent.emission_factor
        else:
            scope2_note = "Electricity consumption for this month has not been entered yet."
    elif pk == "year":
        entries = emissions.scope2_by_month(db, factory.id, s, e)
        if entries:
            scope2_kg = sum(x.co2_kg for x in entries.values())
            kwh = sum(x.kwh for x in entries.values())
            factor = round(scope2_kg / kwh, 4) if kwh else None
        scope2_note = f"{len(entries)} of 12 months of electricity data entered."
    else:
        scope2_note = "Scope 2 (electricity) is accounted monthly; see the monthly / annual report."

    total_kg = scope1 + (scope2_kg or 0)

    # ---- compliance ------------------------------------------------------
    compliance = None
    limit = factory.annual_co2_limit_t
    if limit:
        period_days = (e - s).days
        prorated = limit * period_days / 365.0 if pk != "year" else limit
        compliance = {"annual_limit_t": limit, "period_allowance_t": round(prorated, 1)}
        if pk == "year":
            proj = emissions.annual_projection(db, factory, eff_end if in_progress else end - timedelta(seconds=1))
            compliance.update(
                projected_total_t=proj["projected_total_t"] if in_progress else round(total_kg / 1000, 1),
                utilisation_pct=round(total_kg / 1000 / limit * 100, 1),
                projected_utilisation_pct=proj["projected_utilisation_pct"] if in_progress else round(total_kg / 1000 / limit * 100, 1),
            )
            basis = compliance["projected_total_t"]
            compliance["status"] = "WITHIN LIMIT" if basis <= limit else "LIMIT EXCEEDED" if not in_progress else "AT RISK – PROJECTED TO EXCEED"
        else:
            elapsed_allowance = prorated * (eff_end - start).total_seconds() / max((end - start).total_seconds(), 1)
            compliance["status"] = "WITHIN ALLOWANCE" if total_kg / 1000 <= elapsed_allowance else "ABOVE PRO-RATA ALLOWANCE"
            compliance["utilisation_pct"] = round(total_kg / 1000 / elapsed_allowance * 100, 1) if elapsed_allowance else None

    alerts = db.query(models.Alert).filter(
        models.Alert.factory_id == factory.id, models.Alert.triggered_at >= start, models.Alert.triggered_at < eff_end,
    ).order_by(models.Alert.triggered_at).all()

    return {
        "report_type": kind,
        "title": TITLES[kind],
        "period": {"label": period_label(pk, s), "start": s.isoformat(), "end": (e - timedelta(days=1)).isoformat(),
                   "in_progress": in_progress, "data_until": as_utc(eff_end).isoformat()},
        "factory": {"id": factory.id, "name": factory.name, "industry": factory.industry,
                    "location": factory.location, "cto_number": factory.cto_number,
                    "pcb_category": factory.pcb_category, "contact_email": factory.contact_email},
        "summary": {
            "scope1_t": round(scope1 / 1000, 3),
            "scope2_t": round(scope2_kg / 1000, 3) if scope2_kg is not None else None,
            "total_t": round(total_kg / 1000, 3),
            "electricity_kwh": kwh, "grid_emission_factor": factor, "scope2_note": scope2_note,
            "previous_period_label": period_label(pk, prev_s),
            "previous_scope1_t": round(prev_scope1 / 1000, 3),
            "change_pct": round(change, 2) if change is not None else None,
            "threshold_pct": threshold,
            "threshold_breached": bool(change is not None and threshold is not None and change > threshold),
            "comparison_basis": "same elapsed span" if in_progress else "full period",
        },
        "nodes": nodes,
        "breakdown": breakdown,
        "compliance": compliance,
        "alerts": [{"time": to_ist(a.triggered_at).strftime("%d %b %Y %H:%M"), "severity": a.severity.value,
                    "title": a.title, "status": a.status.value} for a in alerts],
        "methodology": [
            "Scope 1: CO2 (kg/h) = CO2 % v/v / 100 × flue-gas flow (Nm³/h) × 1.977 kg/Nm³, measured per stack node "
            "and integrated over each sampling interval.",
            "Flue-gas flow is derived from stack velocity × cross-section, normalised to 0 °C and 101.325 kPa.",
            "Scope 2: monthly grid electricity (kWh) × grid emission factor (kg CO2/kWh, CEA CO2 Baseline Database).",
            "Periods follow Indian Standard Time; the financial year runs 1 April – 31 March.",
        ],
        "generated_at": to_ist(now).strftime("%d %b %Y %H:%M IST"),
    }


# --------------------------------------------------------------------------- #
def to_csv(rep: dict) -> str:
    buf = io.StringIO()
    w = csv.writer(buf)
    f, p, s = rep["factory"], rep["period"], rep["summary"]
    w.writerow([rep["title"]])
    w.writerow(["Factory", f["name"]]); w.writerow(["Location", f["location"]])
    w.writerow(["Period", p["label"], p["start"], p["end"], "in progress" if p["in_progress"] else "complete"])
    w.writerow(["Generated", rep["generated_at"]])
    w.writerow([])
    w.writerow(["Summary"])
    w.writerow(["Scope 1 (t CO2)", s["scope1_t"]])
    w.writerow(["Scope 2 (t CO2)", s["scope2_t"] if s["scope2_t"] is not None else "n/a"])
    w.writerow(["Total (t CO2)", s["total_t"]])
    w.writerow(["Electricity (kWh)", s["electricity_kwh"] or ""])
    w.writerow([f"Previous period ({s['previous_period_label']}) Scope 1 (t)", s["previous_scope1_t"]])
    w.writerow(["Change vs previous (%)", s["change_pct"] if s["change_pct"] is not None else ""])
    w.writerow(["Alert threshold (%)", s["threshold_pct"] or ""])
    if rep["compliance"]:
        for k, v in rep["compliance"].items():
            w.writerow([k.replace("_", " ").capitalize(), v])
    w.writerow([])
    w.writerow(["Nodes"])
    w.writerow(["Device ID", "Name", "Stack", "Fuel", "CO2 (t)", "Share (%)", "Avg CO2 (%)", "Avg flow (Nm3/h)",
                "Avg flue temp (C)", "Peak rate (kg/h)", "Data availability (%)"])
    for n in rep["nodes"]:
        w.writerow([n["device_id"], n["name"], n["stack"], n["fuel"], n["co2_t"], n["share_pct"], n["avg_co2_pct"],
                    n["avg_flow_nm3h"], n["avg_flue_temp_c"], n["peak_rate_kg_h"], n["data_availability_pct"]])
    w.writerow([])
    w.writerow(["Breakdown"])
    if rep["breakdown"]:
        keys = list(rep["breakdown"][0].keys())
        w.writerow(keys)
        for b in rep["breakdown"]:
            w.writerow([b.get(k) for k in keys])
    w.writerow([])
    w.writerow(["Alerts"])
    w.writerow(["Time (IST)", "Severity", "Title", "Status"])
    for a in rep["alerts"]:
        w.writerow([a["time"], a["severity"], a["title"], a["status"]])
    return buf.getvalue()


def _fmt(v, digits=2):
    if v is None:
        return "—"
    if isinstance(v, (int, float)):
        return f"{v:,.{digits}f}"
    return html.escape(str(v))


def _bar_chart(rows: list[dict], key: str) -> str:
    vals = [r.get(key) or 0 for r in rows]
    if not vals or max(vals) <= 0:
        return ""
    w, h, pad = 680, 170, 24
    bw = (w - pad) / len(vals)
    mx = max(vals)
    bars = []
    for i, (r, v) in enumerate(zip(rows, vals)):
        bh = (h - 40) * v / mx
        x = pad + i * bw
        bars.append(f'<rect x="{x + bw * 0.15:.1f}" y="{h - 20 - bh:.1f}" width="{bw * 0.7:.1f}" height="{bh:.1f}" rx="2" fill="#059669"/>')
        if len(vals) <= 31 and (len(vals) <= 12 or i % 2 == 0):
            label = html.escape(r["label"].split(" ")[-2] if len(vals) > 12 and " " in r["label"] else r["label"])
            bars.append(f'<text x="{x + bw / 2:.1f}" y="{h - 6}" font-size="8" text-anchor="middle" fill="#737373">{label}</text>')
    return f'<svg viewBox="0 0 {w} {h}" width="100%" height="{h}">{"".join(bars)}</svg>'


def to_html(rep: dict) -> str:
    f, p, s, c = rep["factory"], rep["period"], rep["summary"], rep["compliance"]
    status_color = "#059669"
    if c and ("EXCEED" in c.get("status", "") or "ABOVE" in c.get("status", "") or "RISK" in c.get("status", "")):
        status_color = "#dc2626"
    change = s["change_pct"]
    change_txt = "—" if change is None else f"{change:+.1f}%"
    change_color = "#dc2626" if s["threshold_breached"] else ("#d97706" if change and change > 0 else "#059669")

    node_rows = "".join(
        f"<tr><td>{html.escape(n['name'])}<div class='muted'>{html.escape(n['device_id'])} · {html.escape(n['stack'] or '')}</div></td>"
        f"<td>{html.escape(n['fuel'] or '—')}</td><td class='num'>{_fmt(n['co2_t'], 2)}</td><td class='num'>{_fmt(n['share_pct'], 1)}%</td>"
        f"<td class='num'>{_fmt(n['avg_co2_pct'])}</td><td class='num'>{_fmt(n['avg_flow_nm3h'], 0)}</td>"
        f"<td class='num'>{_fmt(n['avg_flue_temp_c'], 1)}</td><td class='num'>{_fmt(n['data_availability_pct'], 1)}%</td></tr>"
        for n in rep["nodes"]) or "<tr><td colspan='8' class='muted'>No nodes</td></tr>"

    bkeys = list(rep["breakdown"][0].keys()) if rep["breakdown"] else []
    headers = {"label": "Period", "scope1_t": "Scope 1 (t)", "kwh": "Electricity (kWh)", "scope2_t": "Scope 2 (t)", "total_t": "Total (t)"}
    brows = "".join(
        "<tr>" + "".join(f"<td class='{'num' if k != 'label' else ''}'>{_fmt(b.get(k), 0 if k == 'kwh' else 2) if k != 'label' else html.escape(b[k])}</td>" for k in bkeys) + "</tr>"
        for b in rep["breakdown"])
    alerts = "".join(
        f"<tr><td>{a['time']}</td><td><span class='sev {a['severity']}'>{a['severity']}</span></td><td>{html.escape(a['title'])}</td><td>{a['status']}</td></tr>"
        for a in rep["alerts"]) or "<tr><td colspan='4' class='muted'>No alerts raised in this period.</td></tr>"

    compliance_html = ""
    if c:
        items = "".join(f"<div><span>{html.escape(k.replace('_', ' ').capitalize())}</span><b>{_fmt(v, 1) if not isinstance(v, str) else html.escape(v)}</b></div>"
                        for k, v in c.items() if k != "status")
        compliance_html = f"""<h2>Compliance</h2>
        <div class="status" style="border-color:{status_color};color:{status_color}">{html.escape(c.get('status', ''))}</div>
        <div class="kv">{items}</div>"""

    declaration = ""
    if rep["report_type"] == "annual":
        declaration = f"""<h2>Declaration</h2>
        <p>I hereby certify that the emissions reported above for <b>{html.escape(f['name'])}</b> for {html.escape(p['label'])}
        are based on continuous stack measurements from the installed Carbonseed nodes and on electricity consumption
        as per utility bills, and are true to the best of my knowledge.</p>
        <div class="sign"><div>Authorised signatory</div><div>Date &amp; seal</div></div>"""

    return f"""<!DOCTYPE html><html><head><meta charset="utf-8"><title>{html.escape(rep['title'])} – {html.escape(f['name'])} – {html.escape(p['label'])}</title>
<style>
*{{box-sizing:border-box}} body{{font-family:Inter,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f0f0f;margin:0;padding:32px;background:#fff;font-size:12px}}
.page{{max-width:800px;margin:0 auto}} h1{{font-size:22px;margin:0}} h2{{font-size:13px;text-transform:uppercase;letter-spacing:.08em;color:#525252;margin:28px 0 10px;border-bottom:1px solid #e5e5e5;padding-bottom:6px}}
.head{{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f0f0f;padding-bottom:14px}}
.brand{{font-weight:600;font-size:14px}} .muted{{color:#737373;font-size:10px}}
.cards{{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:16px}} .card{{border:1px solid #e5e5e5;border-radius:8px;padding:10px}}
.card span{{display:block;color:#737373;font-size:10px;text-transform:uppercase;letter-spacing:.06em}} .card b{{font-size:18px}}
table{{width:100%;border-collapse:collapse}} th,td{{text-align:left;padding:6px 8px;border-bottom:1px solid #f0f0f0;vertical-align:top}} th{{font-size:10px;color:#737373;text-transform:uppercase;letter-spacing:.05em}}
.num{{text-align:right;font-variant-numeric:tabular-nums}} .kv{{display:grid;grid-template-columns:1fr 1fr;gap:6px 24px}} .kv div{{display:flex;justify-content:space-between;border-bottom:1px dashed #e5e5e5;padding:4px 0}}
.status{{display:inline-block;border:2px solid;border-radius:6px;padding:6px 12px;font-weight:700;margin-bottom:12px}}
.sev{{padding:1px 6px;border-radius:4px;font-size:10px}} .sev.critical{{background:#fee2e2;color:#b91c1c}} .sev.warning{{background:#fef3c7;color:#b45309}} .sev.info{{background:#e0f2fe;color:#0369a1}}
.sign{{display:flex;justify-content:space-between;margin-top:48px}} .sign div{{border-top:1px solid #0f0f0f;width:220px;padding-top:6px;color:#525252}}
ul{{padding-left:18px;color:#525252}} @media print{{body{{padding:0}} .noprint{{display:none}}}}
</style></head><body><div class="page">
<div class="head"><div><div class="brand">carbonseed</div><h1>{html.escape(rep['title'])}</h1>
<div class="muted">{html.escape(p['label'])} · {p['start']} to {p['end']}{' · in progress (data until now)' if p['in_progress'] else ''}</div></div>
<div style="text-align:right"><b>{html.escape(f['name'])}</b><div class="muted">{html.escape(f['location'] or '')}</div>
<div class="muted">Industry: {html.escape((f['industry'] or '').title())}{' · CPCB category: ' + html.escape(f['pcb_category'].title()) if f['pcb_category'] else ''}</div>
<div class="muted">{('CTO No.: ' + html.escape(f['cto_number'])) if f['cto_number'] else ''}</div></div></div>

<div class="cards">
<div class="card"><span>Scope 1 · direct</span><b>{_fmt(s['scope1_t'], 2)}</b> t</div>
<div class="card"><span>Scope 2 · electricity</span><b>{_fmt(s['scope2_t'], 2)}</b> {'t' if s['scope2_t'] is not None else ''}</div>
<div class="card"><span>Total CO2</span><b>{_fmt(s['total_t'], 2)}</b> t</div>
<div class="card"><span>vs {html.escape(s['previous_period_label'])}</span><b style="color:{change_color}">{change_txt}</b><div class="muted">Scope 1 · threshold {_fmt(s['threshold_pct'], 0) if s['threshold_pct'] else '—'}%</div></div>
</div>
{f"<p class='muted'>{html.escape(s['scope2_note'])}</p>" if s['scope2_note'] else ''}
{f"<p class='muted'>Electricity: {_fmt(s['electricity_kwh'], 0)} kWh × {_fmt(s['grid_emission_factor'], 3)} kg CO2/kWh</p>" if s['electricity_kwh'] else ''}

{compliance_html}

<h2>Emissions by stack node</h2>
<table><tr><th>Node</th><th>Fuel</th><th class="num">CO2 (t)</th><th class="num">Share</th><th class="num">Avg CO2 %</th><th class="num">Avg flow Nm³/h</th><th class="num">Flue °C</th><th class="num">Data avail.</th></tr>{node_rows}</table>

<h2>Breakdown</h2>
{_bar_chart(rep['breakdown'], 'total_t' if rep['report_type'] == 'annual' else 'scope1_t')}
<table><tr>{''.join(f"<th class='{'num' if k != 'label' else ''}'>{headers.get(k, k)}</th>" for k in bkeys)}</tr>{brows}</table>

<h2>Alerts in period</h2>
<table><tr><th>Time (IST)</th><th>Severity</th><th>Alert</th><th>Status</th></tr>{alerts}</table>

<h2>Methodology</h2><ul>{''.join(f'<li>{html.escape(m)}</li>' for m in rep['methodology'])}</ul>
{declaration}
<p class="muted" style="margin-top:28px">Generated by Carbonseed on {rep['generated_at']}.</p>
</div></body></html>"""
