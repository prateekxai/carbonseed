// Thin API client shared by the industry dashboard and the super-admin console.

export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('token');
}

export function logout() {
  localStorage.removeItem('token');
  window.location.href = '/login';
}

export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (init.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API_URL}${path}`, { ...init, headers });
  if (res.status === 401) {
    logout();
    throw new ApiError(401, 'Session expired');
  }
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (typeof body.detail === 'string') msg = body.detail;
      else if (Array.isArray(body.detail)) msg = body.detail.map((d: any) => d.msg).join(', ');
    } catch {}
    throw new ApiError(res.status, msg);
  }
  const ct = res.headers.get('content-type') || '';
  return (ct.includes('application/json') ? res.json() : res.text()) as Promise<T>;
}

/** Append factory_id for super-admin drill-down calls. */
export function withFactory(path: string, factoryId?: number | null) {
  if (!factoryId) return path;
  return `${path}${path.includes('?') ? '&' : '?'}factory_id=${factoryId}`;
}

/** Download a report as CSV file. */
export async function downloadCsv(path: string, filename: string) {
  const text = await api<string>(path);
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Open the print-ready HTML report in a new tab and trigger the browser's Save-as-PDF. */
export async function openPrintable(path: string) {
  const win = window.open('', '_blank');
  const html = await api<string>(path);
  if (!win) {
    const blob = new Blob([html], { type: 'text/html' });
    window.open(URL.createObjectURL(blob), '_blank');
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  setTimeout(() => {
    win.focus();
    win.print();
  }, 400);
}

// ---------------------------------------------------------------------------
// Types (mirror the FastAPI responses)
// ---------------------------------------------------------------------------
export interface User {
  id: number;
  email: string;
  full_name: string;
  role: 'admin' | 'factory_owner' | 'operator' | 'viewer';
  factory_id: number | null;
  is_active: boolean;
  created_at: string;
}

export interface Comparison {
  kind: 'day' | 'week' | 'month';
  mode: 'to_date' | 'complete';
  current_start: string;
  current_label: string;
  previous_start: string;
  previous_label: string;
  current_kg: number;
  previous_kg: number;
  change_pct: number | null;
  threshold_pct: number;
  status: 'above_threshold' | 'increase' | 'decrease' | 'no_baseline';
  elapsed_hours?: number;
}

export interface Annual {
  fy_label: string;
  fy_start: string;
  fy_end: string;
  ytd_scope1_t: number;
  ytd_scope2_t: number;
  ytd_total_t: number;
  projected_scope1_t: number;
  projected_scope2_t: number;
  projected_total_t: number;
  annual_limit_t: number | null;
  ytd_utilisation_pct: number | null;
  projected_utilisation_pct: number | null;
  scope2_months_entered: number;
  fy_elapsed_pct: number;
}

export interface NodeSummary {
  id: number;
  device_id: string;
  device_name: string;
  stack_name: string | null;
  status: 'online' | 'offline' | 'off';
  is_active: boolean;
  last_seen: string | null;
  current_rate_kg_h: number | null;
  today_kg: number;
}

export interface Overview {
  factory: { id: number; name: string; industry: string; location: string; annual_co2_limit_t: number | null; simulation_enabled: boolean };
  generated_at: string;
  live_rate_kg_h: number;
  today: Comparison;
  week: Comparison;
  month: Comparison;
  yesterday: Comparison;
  last_week: Comparison;
  last_month: Comparison;
  annual: Annual;
  nodes: NodeSummary[];
  nodes_online: number;
  nodes_total: number;
  active_alerts: number;
  scope2_pending_month: string | null;
  grid_emission_factor: number;
}

export interface SeriesItem {
  start: string;
  label: string;
  short_label: string;
  scope1_kg: number;
  scope2_kg: number | null;
  total_kg: number;
  change_pct: number | null;
  is_current: boolean;
  nodes: Record<string, number>;
}

export interface Device {
  id: number;
  device_id: string;
  device_name: string;
  device_type: string | null;
  factory_id: number;
  machine_name: string | null;
  location: string | null;
  ip_address: string | null;
  mac_address: string | null;
  stack_name: string | null;
  fuel_type: string | null;
  stack_height_m: number | null;
  stack_diameter_m: number | null;
  sampling_interval_sec: number | null;
  design_flow_nm3h: number | null;
  design_co2_pct: number | null;
  is_active: boolean;
  last_seen: string | null;
  firmware_version: string | null;
  created_at: string;
  status: 'online' | 'offline' | 'off' | null;
}

export interface Alert {
  id: number;
  device_id: number | null;
  factory_id: number;
  alert_type: string;
  severity: 'info' | 'warning' | 'critical';
  status: 'active' | 'acknowledged' | 'resolved';
  title: string;
  message: string;
  metric_value: number | null;
  threshold_value: number | null;
  triggered_at: string;
  acknowledged_at: string | null;
  resolved_at: string | null;
}

export interface ElectricityEntry {
  id: number;
  factory_id: number;
  period_month: string;
  kwh: number;
  emission_factor: number;
  co2_kg: number;
  bill_reference: string | null;
  notes: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface Factory {
  id: number;
  name: string;
  location: string | null;
  industry: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  cto_number: string | null;
  pcb_category: string | null;
  annual_co2_limit_t: number | null;
  daily_threshold_pct: number | null;
  weekly_threshold_pct: number | null;
  monthly_threshold_pct: number | null;
  simulation_enabled?: boolean;
  created_at: string;
  device_count?: number;
  user_count?: number;
  active_alerts?: number;
}
