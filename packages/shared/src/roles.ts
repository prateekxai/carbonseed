// Role model (spec §7).
// Platform: super_admin, staff. Company: owner, compliance_officer, operator, viewer.
// Read-only guests: verifier, energy_auditor (time-limited, scoped to one site and period).

export const PLATFORM_ROLES = ['super_admin', 'staff'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export const COMPANY_ROLES = ['owner', 'compliance_officer', 'operator', 'viewer', 'verifier', 'energy_auditor'] as const;
export type CompanyRole = (typeof COMPANY_ROLES)[number];

export const MEMBER_ROLES = ['owner', 'compliance_officer', 'operator', 'viewer'] as const satisfies readonly CompanyRole[];
export const GUEST_ROLES = ['verifier', 'energy_auditor'] as const satisfies readonly CompanyRole[];
export type GuestRole = (typeof GUEST_ROLES)[number];

export function isGuestRole(role: CompanyRole): role is GuestRole {
  return (GUEST_ROLES as readonly string[]).includes(role);
}

export const COMPANY_ACTIONS = [
  'company.read',
  'company.settings.write',
  'team.manage',
  'invite.guest',
  'document.upload',
  'document.read',
  'manual.create',
  'review.decide',
  'activity.read',
  'activity.correct',
  'calc.run',
  'calc.review',
  'calc.lock',
  'report.generate',
  'report.read',
  'compliance.write',
  'compliance.read',
  'audit.read',
] as const;
export type CompanyAction = (typeof COMPANY_ACTIONS)[number];

const READ_ONLY: CompanyAction[] = [
  'company.read',
  'document.read',
  'activity.read',
  'report.read',
  'compliance.read',
  'audit.read',
];

export const PERMISSIONS: Record<CompanyRole, readonly CompanyAction[]> = {
  owner: COMPANY_ACTIONS,
  compliance_officer: [
    ...READ_ONLY,
    'document.upload',
    'manual.create',
    'review.decide',
    'activity.correct',
    'calc.run',
    'calc.review',
    'report.generate',
    'compliance.write',
  ],
  operator: [...READ_ONLY, 'document.upload', 'manual.create', 'compliance.write'],
  viewer: READ_ONLY,
  verifier: READ_ONLY,
  energy_auditor: READ_ONLY,
};

export function can(role: CompanyRole, action: CompanyAction): boolean {
  return PERMISSIONS[role].includes(action);
}

/** Platform staff act on companies in read-only "view as" mode, except review decisions (done-for-you service). */
export const PLATFORM_COMPANY_ACTIONS: Record<PlatformRole, readonly CompanyAction[]> = {
  super_admin: [...READ_ONLY, 'review.decide'],
  staff: [...READ_ONLY, 'review.decide'],
};

export function platformCan(role: PlatformRole, action: CompanyAction): boolean {
  return PLATFORM_COMPANY_ACTIONS[role].includes(action);
}

/** Platform-only admin actions. */
export const ADMIN_ACTIONS = [
  'admin.read',
  'lead.manage',
  'company.manage',
  'company.approve',
  'factor.manage',
  'template.manage',
  'job.retry',
  'user.reset_password',
  'staff.manage',
] as const;
export type AdminAction = (typeof ADMIN_ACTIONS)[number];

export function adminCan(role: PlatformRole, action: AdminAction): boolean {
  if (role === 'super_admin') return true;
  return action !== 'staff.manage';
}

/** Which company roles each role may invite. */
export function invitableRoles(role: CompanyRole): CompanyRole[] {
  if (role === 'owner') return ['compliance_officer', 'operator', 'viewer', 'verifier', 'energy_auditor'];
  return [];
}
