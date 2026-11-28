import type { Env } from '../env';
import type { Db } from '../lib/db';

export type JobType = 'extraction' | 'tally_import' | 'meter_import' | 'report' | 'reminder';

/** Create a Job row and put a pointer to it on the carbonseed-jobs queue. */
export async function enqueueJob(
  env: Env,
  db: Db,
  input: { type: JobType; companyId: string | null; payload: Record<string, unknown>; createdById: string | null },
): Promise<string> {
  const job = await db.job.create({
    data: { type: input.type, companyId: input.companyId, payload: input.payload as object, createdById: input.createdById, status: 'queued' },
  });
  await env.JOBS.send({ jobId: job.id });
  return job.id;
}

/** Re-queue a failed job (admin "retry"). */
export async function retryJob(env: Env, db: Db, jobId: string): Promise<void> {
  await db.job.update({ where: { id: jobId }, data: { status: 'queued', lastError: null, attempts: 0, finishedAt: null } });
  await env.JOBS.send({ jobId });
}
