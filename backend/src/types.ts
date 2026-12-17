export interface Env {
  DATABASE_URL: string;
  SECRET_KEY: string;
  FRONTEND_URL?: string;
  ACCESS_TOKEN_EXPIRE_MINUTES?: string;
}

export type Role = 'admin' | 'factory_owner' | 'operator' | 'viewer';

export interface UserRow {
  id: number;
  email: string;
  full_name: string;
  role: Role;
  factory_id: number | null;
  is_active: boolean;
  created_at: Date | null;
  hashed_password?: string;
}

export interface FactoryRow {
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
  simulation_enabled: boolean | null;
  created_at: Date | null;
}

export interface DeviceRow {
  id: number;
  device_id: string;
  device_name: string;
  factory_id: number;
  ip_address: string | null;
  stack_diameter_m: number | null;
  is_active: boolean | null;
  archived: boolean | null;
  last_seen: Date | null;
  sampling_interval_sec: number | null;
  fuel_type: string | null;
  design_flow_nm3h: number | null;
  design_co2_pct: number | null;
  created_at: Date | null;
}

export interface PlatformConfig {
  grid_emission_factor: number;
  emission_factor_source: string | null;
  simulation_enabled: boolean;
  simulation_interval_sec: number;
}

export type Vars = { user: UserRow };
export type AppEnv = { Bindings: Env; Variables: Vars };
