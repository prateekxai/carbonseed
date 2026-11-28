import { hashPassword } from '@carbonseed/shared';
import type { PrismaClient } from '../generated/node/client';
import { seedAudit } from './audit';
import { FACTOR_PLACEHOLDERS, PLACEHOLDER_VALID_FROM, PLACEHOLDER_VERSION, TEMPLATE_SEEDS } from './base-data';
import { runDemoSeed } from './demo';

export interface SeedOptions {
  prisma: PrismaClient;
  adminEmail?: string;
  adminPassword?: string;
  /** If set, seeded passwords are peppered exactly like the Worker; otherwise they are upgraded on first login. */
  pepper?: string;
  demo: boolean;
  demoPassword?: string;
  log?: (msg: string) => void;
}

export async function runSeed(opts: SeedOptions): Promise<void> {
  const log = opts.log ?? console.log;
  const { prisma } = opts;

  // 1. super_admin
  const adminEmail = opts.adminEmail?.trim().toLowerCase();
  if (adminEmail && opts.adminPassword) {
    const existing = await prisma.user.findUnique({ where: { email: adminEmail } });
    if (existing) {
      if (existing.platformRole !== 'super_admin') {
        await prisma.user.update({ where: { id: existing.id }, data: { platformRole: 'super_admin', isActive: true } });
        log(`  ✓ super_admin role granted to existing user ${adminEmail} (password unchanged)`);
      } else {
        log(`  • super_admin ${adminEmail} already exists (password unchanged)`);
      }
    } else {
      const pw = await hashPassword(opts.adminPassword, opts.pepper);
      const user = await prisma.user.create({
        data: {
          email: adminEmail,
          name: 'Carbonseed Admin',
          passwordHash: pw.hash,
          passwordSalt: pw.salt,
          passwordAlgo: pw.algo,
          passwordIterations: pw.iterations,
          platformRole: 'super_admin',
        },
      });
      await seedAudit(prisma, {
        companyId: null,
        actorUserId: null,
        actorRole: 'system',
        action: 'seed.super_admin_created',
        entityType: 'user',
        entityId: user.id,
        data: { email: adminEmail },
      });
      log(`  ✓ super_admin created: ${adminEmail}`);
    }
  } else {
    log('  ! SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set — skipping super_admin creation');
  }

  // 2. emission factor placeholders (never overwrite admin edits)
  for (const f of FACTOR_PLACEHOLDERS) {
    await prisma.emissionFactor.upsert({
      where: { key_version: { key: f.key, version: PLACEHOLDER_VERSION } },
      update: {},
      create: {
        key: f.key,
        name: f.name,
        category: f.category,
        scope: f.scope,
        value: null,
        unit: f.unit,
        activityUnit: f.activityUnit,
        sourceName: f.sourceName,
        sourceUrl: f.sourceUrl,
        version: PLACEHOLDER_VERSION,
        validFrom: PLACEHOLDER_VALID_FROM,
        validTo: null,
        isPlaceholder: true,
        isDemo: false,
        notes: f.notes,
      },
    });
  }
  log(`  ✓ emission factor placeholders: ${FACTOR_PLACEHOLDERS.length} present (no numeric values seeded)`);

  // 3. templates: CBAM column mapping, Tally ledger presets, HSN-to-CN overrides, report templates
  for (const t of TEMPLATE_SEEDS) {
    await prisma.template.upsert({
      where: { kind_key_version: { kind: t.kind, key: t.key, version: 1 } },
      update: {},
      create: { kind: t.kind, key: t.key, name: t.name, version: 1, data: t.data as object, isActive: true },
    });
  }
  log(`  ✓ templates: ${TEMPLATE_SEEDS.map((t) => t.kind).join(', ')}`);

  // 4. demo companies
  if (opts.demo) {
    await runDemoSeed(prisma, { pepper: opts.pepper, demoPassword: opts.demoPassword, log });
  } else {
    log('  • DEMO_MODE is not true — demo companies skipped');
  }
}
