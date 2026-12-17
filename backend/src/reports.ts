/**
 * Report generation: daily, weekly, monthly and annual (financial-year) compliance reports.
 * Built from the hourly roll-up (Scope 1) and the monthly electricity entries (Scope 2).
 * Output formats: JSON (API), CSV (spreadsheet) and a print-ready HTML document (-> PDF).
 */
import type { Sql } from './db';
import { annualFor, fmtC, periodSums, rnd, round, scope2Entries, factorySum } from './emissions';
import type { FactoryRow } from './types';
import {
  CDate, HOUR_MS, Kind, addDays, addMonths, dstr, fmtADM, fmtIstDateTime, fmtMonY, hourFloor, istMidnight, nowUtc,
  periodBounds, periodLabel, previousPeriodStart, toDate,
} from './time';

export const KIND_TO_PERIOD: Record<string, Kind> = { daily: 'day', weekly: 'week', monthly: 'month', annual: 'year' };
const TITLES: Record<string, string> = {
  daily: 'Daily CO2 Emission Report', weekly: 'Weekly CO2 Emission Report',
  monthly: 'Monthly CO2 Emission Report', annual: 'Annual CO2 Compliance Report',
};
const IST = `'Asia/Kolkata'`;

export async function buildReport(sql: Sql, f: FactoryRow, kind: string, anchor: CDate) {
  const pk = KIND_TO_PERIOD[kind];
  const [s, e] = periodBounds(pk, anchor);
  const start = istMidnight(s), end = istMidnight(e);
  const now = nowUtc();
  const effEnd = new Date(Math.min(end.getTime(), now.getTime()));
  const inProgress = end > now;
  const prevS = previousPeriodStart(pk, s);
  const prevStart = istMidnight(prevS);
  const prevEnd = inProgress ? new Date(Math.min(prevStart.getTime() + (effEnd.getTime() - start.getTime()), start.getTime())) : start;
  const lo = hourFloor(start).toISOString(), hi = effEnd.toISOString();

  const bucketExpr = pk === 'day'
    ? `EXTRACT(HOUR FROM hour_start AT TIME ZONE ${IST})::int::text`
    : pk === 'year'
      ? `(date_trunc('month', hour_start AT TIME ZONE ${IST}))::date::text`
      : `(hour_start AT TIME ZONE ${IST})::date::text`;
  const needScope2 = pk === 'month' || pk === 'year';

  const [devices, sums, perDev, breakdownRows, s2, alerts, annual] = await Promise.all([
    sql.q<{ id: number; device_name: string; is_active: boolean }>(
      `SELECT id, device_name, is_active FROM devices WHERE factory_id = $1 ORDER BY id`, [f.id]),
    periodSums(sql, [f.id], [[start, effEnd], [prevStart, prevEnd]], now),
    sql.q<{ device_id: number; kg: number; mx: number; hours: number }>(
      `SELECT device_id, SUM(COALESCE(co2_kg, 0)) AS kg, MAX(COALESCE(max_co2_kg_h, 0)) AS mx, COUNT(*)::int AS hours
       FROM emission_hourly WHERE factory_id = $1 AND hour_start >= $2 AND hour_start < $3 GROUP BY device_id`, [f.id, lo, hi]),
    sql.q<{ b: string; kg: number }>(
      `SELECT ${bucketExpr} AS b, SUM(COALESCE(co2_kg, 0)) AS kg FROM emission_hourly
       WHERE factory_id = $1 AND hour_start >= $2 AND hour_start < $3 GROUP BY 1`, [f.id, lo, hi]),
    needScope2 ? scope2Entries(sql, [f.id], s, pk === 'month' ? addMonths(s, 1) : e) : Promise.resolve(null),
    sql.q<{ triggered_at: Date; severity: string; title: string; status: string }>(
      `SELECT triggered_at, lower(severity::text) AS severity, title, lower(status::text) AS status FROM alerts
       WHERE factory_id = $1 AND triggered_at >= $2 AND triggered_at < $3 ORDER BY triggered_at`, [f.id, start.toISOString(), hi]),
    pk === 'year' && f.annual_co2_limit_t ? annualFor(sql, f, inProgress ? effEnd : new Date(end.getTime() - 1000)) : Promise.resolve(null),
  ]);

  const scope1 = factorySum(sums, f.id, 0);
  const prevScope1 = factorySum(sums, f.id, 1);
  const change = prevScope1 ? ((scope1 - prevScope1) / prevScope1) * 100 : null;
  const threshold = pk === 'day' ? f.daily_threshold_pct : pk === 'week' ? f.weekly_threshold_pct : pk === 'month' ? f.monthly_threshold_pct : null;

  // ---- per device --------------------------------------------------------
  const hoursInPeriod = Math.max((effEnd.getTime() - start.getTime()) / HOUR_MS, 1e-6);
  const byDev = new Map(perDev.map((r) => [r.device_id, r]));
  const nodes = devices.filter((d) => byDev.has(d.id) || d.is_active).map((d) => {
    const r = byDev.get(d.id);
    const kg = Number(r?.kg || 0);
    return {
      name: d.device_name,
      co2_t: round(kg / 1000, 3),
      share_pct: scope1 ? round((kg / scope1) * 100, 1) : 0,
      peak_rate_kg_h: round(Number(r?.mx || 0), 1),
      data_availability_pct: round(Math.min(100, ((r?.hours || 0) / hoursInPeriod) * 100), 1),
    };
  });

  // ---- breakdown -----------------------------------------------------------
  const bmap = new Map(breakdownRows.map((r) => [r.b, Number(r.kg)]));
  const entries = s2 ? s2.get(f.id)! : new Map();
  const breakdown: Record<string, any>[] = [];
  if (pk === 'day') {
    for (let h = 0; h < 24; h++) {
      const v = bmap.get(String(h));
      if (start.getTime() + h * HOUR_MS >= effEnd.getTime() && !v) continue;
      breakdown.push({ label: `${String(h).padStart(2, '0')}:00`, scope1_t: round((v || 0) / 1000, 3) });
    }
  } else if (pk === 'week' || pk === 'month') {
    for (let d = s; d < e && istMidnight(d) < effEnd; d = addDays(d, 1)) {
      breakdown.push({ label: fmtADM(d), scope1_t: round((bmap.get(dstr(d)) || 0) / 1000, 3) });
    }
  } else {
    for (let m = s; m < e && istMidnight(m) < effEnd; m = addMonths(m, 1)) {
      const ent = entries.get(dstr(m));
      const s1 = (bmap.get(dstr(m)) || 0) / 1000;
      const s2v = ent ? ent.co2_kg / 1000 : null;
      breakdown.push({
        label: fmtMonY(m), scope1_t: round(s1, 2), kwh: ent ? ent.kwh : null,
        scope2_t: s2v !== null ? round(s2v, 2) : null, total_t: round(s1 + (s2v || 0), 2),
      });
    }
  }

  // ---- scope 2 -------------------------------------------------------------
  let scope2Kg: number | null = null, kwh: number | null = null, factor: number | null = null, scope2Note: string | null = null;
  if (pk === 'month') {
    const ent = entries.get(dstr(s));
    if (ent) { scope2Kg = ent.co2_kg; kwh = ent.kwh; factor = ent.emission_factor; }
    else scope2Note = 'Electricity consumption for this month has not been entered yet.';
  } else if (pk === 'year') {
    const vals = [...entries.values()];
    if (vals.length) {
      scope2Kg = vals.reduce((a, x) => a + x.co2_kg, 0);
      kwh = vals.reduce((a, x) => a + x.kwh, 0);
      factor = kwh ? round(scope2Kg! / kwh, 4) : null;
    }
    scope2Note = `${vals.length} of 12 months of electricity data entered.`;
  } else {
    scope2Note = 'Scope 2 (electricity) is accounted monthly; see the monthly / annual report.';
  }
  const totalKg = scope1 + (scope2Kg || 0);

  // ---- compliance ------------------------------------------------------------
  let compliance: Record<string, any> | null = null;
  const limit = f.annual_co2_limit_t;
  if (limit) {
    const periodDays = (e.getTime() - s.getTime()) / 86400_000;
    const prorated = pk !== 'year' ? (limit * periodDays) / 365 : limit;
    compliance = { annual_limit_t: limit, period_allowance_t: round(prorated, 1) };
    if (pk === 'year') {
      compliance.projected_total_t = inProgress && annual ? annual.projected_total_t : round(totalKg / 1000, 1);
      compliance.utilisation_pct = round((totalKg / 1000 / limit) * 100, 1);
      compliance.projected_utilisation_pct = inProgress && annual ? annual.projected_utilisation_pct : round((totalKg / 1000 / limit) * 100, 1);
      const basis = compliance.projected_total_t;
      compliance.status = basis <= limit ? 'WITHIN LIMIT' : !inProgress ? 'LIMIT EXCEEDED' : 'AT RISK – PROJECTED TO EXCEED';
    } else {
      const elapsedAllowance = (prorated * (effEnd.getTime() - start.getTime())) / Math.max(end.getTime() - start.getTime(), 1);
      compliance.status = totalKg / 1000 <= elapsedAllowance ? 'WITHIN ALLOWANCE' : 'ABOVE PRO-RATA ALLOWANCE';
      compliance.utilisation_pct = elapsedAllowance ? round((totalKg / 1000 / elapsedAllowance) * 100, 1) : null;
    }
  }

  return {
    report_type: kind,
    title: TITLES[kind],
    period: { label: periodLabel(pk, s), start: dstr(s), end: dstr(addDays(e, -1)), in_progress: inProgress, data_until: effEnd.toISOString() },
    factory: {
      id: f.id, name: f.name, industry: f.industry, location: f.location, cto_number: f.cto_number,
      pcb_category: f.pcb_category, contact_email: f.contact_email,
    },
    summary: {
      scope1_t: round(scope1 / 1000, 3),
      scope2_t: scope2Kg !== null ? round(scope2Kg / 1000, 3) : null,
      total_t: round(totalKg / 1000, 3),
      electricity_kwh: kwh, grid_emission_factor: factor, scope2_note: scope2Note,
      previous_period_label: periodLabel(pk, prevS),
      previous_scope1_t: round(prevScope1 / 1000, 3),
      change_pct: rnd(change, 2),
      threshold_pct: threshold,
      threshold_breached: !!(change !== null && threshold !== null && change > threshold),
      comparison_basis: inProgress ? 'same elapsed span' : 'full period',
    },
    nodes,
    breakdown,
    compliance,
    alerts: alerts.map((a) => ({ time: fmtIstDateTime(toDate(a.triggered_at)!), severity: a.severity, title: a.title, status: a.status })),
    methodology: [
      'Scope 1: CO2 (kg/h) = CO2 % v/v / 100 × flue-gas flow (Nm³/h) × 1.977 kg/Nm³, measured per chimney device '
        + 'and integrated over each sampling interval.',
      'Flue-gas flow is derived from stack velocity × cross-section, normalised to 0 °C and 101.325 kPa.',
      'Scope 2: monthly grid electricity (kWh) × grid emission factor (kg CO2/kWh, CEA CO2 Baseline Database).',
      'Periods follow Indian Standard Time; the financial year runs 1 April – 31 March.',
    ],
    generated_at: `${fmtIstDateTime(now)} IST`,
  };
}

export type Report = Awaited<ReturnType<typeof buildReport>>;

// --------------------------------------------------------------------------- //
const cell = (v: unknown) => {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'boolean' ? (v ? 'True' : 'False') : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const cap = (k: string) => {
  const s = k.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
};

export function toCsv(rep: Report): string {
  const out: unknown[][] = [];
  const w = (...r: unknown[]) => out.push(r);
  const { factory: f, period: p, summary: s } = rep;
  w(rep.title);
  w('Factory', f.name); w('Location', f.location);
  w('Period', p.label, p.start, p.end, p.in_progress ? 'in progress' : 'complete');
  w('Generated', rep.generated_at);
  w();
  w('Summary');
  w('Scope 1 (t CO2)', s.scope1_t);
  w('Scope 2 (t CO2)', s.scope2_t !== null ? s.scope2_t : 'n/a');
  w('Total (t CO2)', s.total_t);
  w('Electricity (kWh)', s.electricity_kwh || '');
  w(`Previous period (${s.previous_period_label}) Scope 1 (t)`, s.previous_scope1_t);
  w('Change vs previous (%)', s.change_pct !== null ? s.change_pct : '');
  w('Alert threshold (%)', s.threshold_pct || '');
  if (rep.compliance) for (const [k, v] of Object.entries(rep.compliance)) w(cap(k), v);
  w();
  w('Devices');
  w('Device', 'CO2 (t)', 'Share (%)', 'Peak rate (kg/h)', 'Data availability (%)');
  for (const n of rep.nodes) w(n.name, n.co2_t, n.share_pct, n.peak_rate_kg_h, n.data_availability_pct);
  w();
  w('Breakdown');
  if (rep.breakdown.length) {
    const keys = Object.keys(rep.breakdown[0]);
    w(...keys);
    for (const b of rep.breakdown) w(...keys.map((k) => b[k]));
  }
  w();
  w('Alerts');
  w('Time (IST)', 'Severity', 'Title', 'Status');
  for (const a of rep.alerts) w(a.time, a.severity, a.title, a.status);
  return out.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
const fmt = (v: unknown, d = 2) => (v === null || v === undefined ? '—' : typeof v === 'number' ? fmtC(v, d) : esc(v));
const title = (s: string) => s.replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());

function barChart(rows: Record<string, any>[], key: string): string {
  const vals = rows.map((r) => r[key] || 0);
  if (!vals.length || Math.max(...vals) <= 0) return '';
  const w = 680, h = 170, pad = 24;
  const bw = (w - pad) / vals.length;
  const mx = Math.max(...vals);
  const bars: string[] = [];
  vals.forEach((v, i) => {
    const bh = ((h - 40) * v) / mx;
    const x = pad + i * bw;
    bars.push(`<rect x="${(x + bw * 0.15).toFixed(1)}" y="${(h - 20 - bh).toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="#059669"/>`);
    if (vals.length <= 31 && (vals.length <= 12 || i % 2 === 0)) {
      const raw: string = rows[i].label;
      const parts = raw.split(' ');
      const label = esc(vals.length > 12 && raw.includes(' ') ? parts[parts.length - 2] : raw);
      bars.push(`<text x="${(x + bw / 2).toFixed(1)}" y="${h - 6}" font-size="8" text-anchor="middle" fill="#737373">${label}</text>`);
    }
  });
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}">${bars.join('')}</svg>`;
}

export function toHtml(rep: Report): string {
  const { factory: f, period: p, summary: s, compliance: c } = rep;
  const st = String(c?.status || '');
  const statusColor = c && (st.includes('EXCEED') || st.includes('ABOVE') || st.includes('RISK')) ? '#dc2626' : '#059669';
  const change = s.change_pct;
  const changeTxt = change === null ? '—' : `${change >= 0 ? '+' : ''}${change.toFixed(1)}%`;
  const changeColor = s.threshold_breached ? '#dc2626' : change && change > 0 ? '#d97706' : '#059669';

  const nodeRows = rep.nodes.map((n) =>
    `<tr><td>${esc(n.name)}</td><td class='num'>${fmt(n.co2_t, 2)}</td><td class='num'>${fmt(n.share_pct, 1)}%</td>`
    + `<td class='num'>${fmt(n.peak_rate_kg_h, 0)}</td><td class='num'>${fmt(n.data_availability_pct, 1)}%</td></tr>`).join('')
    || "<tr><td colspan='5' class='muted'>No devices</td></tr>";

  const bkeys = rep.breakdown.length ? Object.keys(rep.breakdown[0]) : [];
  const headers: Record<string, string> = { label: 'Period', scope1_t: 'Scope 1 (t)', kwh: 'Electricity (kWh)', scope2_t: 'Scope 2 (t)', total_t: 'Total (t)' };
  const brows = rep.breakdown.map((b) => '<tr>' + bkeys.map((k) =>
    `<td class='${k !== 'label' ? 'num' : ''}'>${k !== 'label' ? fmt(b[k], k === 'kwh' ? 0 : 2) : esc(b[k])}</td>`).join('') + '</tr>').join('');
  const alerts = rep.alerts.map((a) =>
    `<tr><td>${a.time}</td><td><span class='sev ${a.severity}'>${a.severity}</span></td><td>${esc(a.title)}</td><td>${a.status}</td></tr>`).join('')
    || "<tr><td colspan='4' class='muted'>No alerts raised in this period.</td></tr>";

  let complianceHtml = '';
  if (c) {
    const items = Object.entries(c).filter(([k]) => k !== 'status').map(([k, v]) =>
      `<div><span>${esc(cap(k))}</span><b>${typeof v === 'string' ? esc(v) : fmt(v, 1)}</b></div>`).join('');
    complianceHtml = `<h2>Compliance</h2>
        <div class="status" style="border-color:${statusColor};color:${statusColor}">${esc(st)}</div>
        <div class="kv">${items}</div>`;
  }
  let declaration = '';
  if (rep.report_type === 'annual') {
    declaration = `<h2>Declaration</h2>
        <p>I hereby certify that the emissions reported above for <b>${esc(f.name)}</b> for ${esc(p.label)}
        are based on continuous chimney measurements from the installed Carbonseed devices and on electricity consumption
        as per utility bills, and are true to the best of my knowledge.</p>
        <div class="sign"><div>Authorised signatory</div><div>Date &amp; seal</div></div>`;
  }

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(rep.title)} – ${esc(f.name)} – ${esc(p.label)}</title>
<style>
*{box-sizing:border-box} body{font-family:Inter,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f0f0f;margin:0;padding:32px;background:#fff;font-size:12px}
.page{max-width:800px;margin:0 auto} h1{font-size:22px;margin:0} h2{font-size:13px;text-transform:uppercase;letter-spacing:.08em;color:#525252;margin:28px 0 10px;border-bottom:1px solid #e5e5e5;padding-bottom:6px}
.head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f0f0f;padding-bottom:14px}
.brand{font-weight:600;font-size:14px} .muted{color:#737373;font-size:10px}
.cards{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:16px} .card{border:1px solid #e5e5e5;border-radius:8px;padding:10px}
.card span{display:block;color:#737373;font-size:10px;text-transform:uppercase;letter-spacing:.06em} .card b{font-size:18px}
table{width:100%;border-collapse:collapse} th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #f0f0f0;vertical-align:top} th{font-size:10px;color:#737373;text-transform:uppercase;letter-spacing:.05em}
.num{text-align:right;font-variant-numeric:tabular-nums} .kv{display:grid;grid-template-columns:1fr 1fr;gap:6px 24px} .kv div{display:flex;justify-content:space-between;border-bottom:1px dashed #e5e5e5;padding:4px 0}
.status{display:inline-block;border:2px solid;border-radius:6px;padding:6px 12px;font-weight:700;margin-bottom:12px}
.sev{padding:1px 6px;border-radius:4px;font-size:10px} .sev.critical{background:#fee2e2;color:#b91c1c} .sev.warning{background:#fef3c7;color:#b45309} .sev.info{background:#e0f2fe;color:#0369a1}
.sign{display:flex;justify-content:space-between;margin-top:48px} .sign div{border-top:1px solid #0f0f0f;width:220px;padding-top:6px;color:#525252}
ul{padding-left:18px;color:#525252} @media print{body{padding:0} .noprint{display:none}}
</style></head><body><div class="page">
<div class="head"><div><div class="brand">carbonseed</div><h1>${esc(rep.title)}</h1>
<div class="muted">${esc(p.label)} · ${p.start} to ${p.end}${p.in_progress ? ' · in progress (data until now)' : ''}</div></div>
<div style="text-align:right"><b>${esc(f.name)}</b><div class="muted">${esc(f.location || '')}</div>
<div class="muted">Industry: ${esc(title(f.industry || ''))}${f.pcb_category ? ' · CPCB category: ' + esc(title(f.pcb_category)) : ''}</div>
<div class="muted">${f.cto_number ? 'CTO No.: ' + esc(f.cto_number) : ''}</div></div></div>

<div class="cards">
<div class="card"><span>Scope 1 · direct</span><b>${fmt(s.scope1_t, 2)}</b> t</div>
<div class="card"><span>Scope 2 · electricity</span><b>${fmt(s.scope2_t, 2)}</b> ${s.scope2_t !== null ? 't' : ''}</div>
<div class="card"><span>Total CO2</span><b>${fmt(s.total_t, 2)}</b> t</div>
<div class="card"><span>vs ${esc(s.previous_period_label)}</span><b style="color:${changeColor}">${changeTxt}</b><div class="muted">Scope 1 · threshold ${s.threshold_pct ? fmt(s.threshold_pct, 0) : '—'}%</div></div>
</div>
${s.scope2_note ? `<p class='muted'>${esc(s.scope2_note)}</p>` : ''}
${s.electricity_kwh ? `<p class='muted'>Electricity: ${fmt(s.electricity_kwh, 0)} kWh × ${fmt(s.grid_emission_factor, 3)} kg CO2/kWh</p>` : ''}

${complianceHtml}

<h2>Emissions by device</h2>
<table><tr><th>Device</th><th class="num">CO2 (t)</th><th class="num">Share</th><th class="num">Peak kg/h</th><th class="num">Data avail.</th></tr>${nodeRows}</table>

<h2>Breakdown</h2>
${barChart(rep.breakdown, rep.report_type === 'annual' ? 'total_t' : 'scope1_t')}
<table><tr>${bkeys.map((k) => `<th class='${k !== 'label' ? 'num' : ''}'>${headers[k] || k}</th>`).join('')}</tr>${brows}</table>

<h2>Alerts in period</h2>
<table><tr><th>Time (IST)</th><th>Severity</th><th>Alert</th><th>Status</th></tr>${alerts}</table>

<h2>Methodology</h2><ul>${rep.methodology.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>
${declaration}
<p class="muted" style="margin-top:28px">Generated by Carbonseed on ${rep.generated_at}.</p>
</div></body></html>`;
}
