import { createDb, type Db } from '../lib/db';
import type { Env } from '../env';
import { JOB_HANDLERS, handlerFailureHooks } from './handlers';
import type { JobMessage } from './messages';

export const MAX_ATTEMPTS = 3;

/** Run one job by id. Marks it running/succeeded/failed; rethrows so the queue can retry. */
export async function runJob(db: Db, env: Env, jobId: string): Promise<void> {
  const job = await db.job.findUnique({ where: { id: jobId } });
  if (!job) return; // deleted or never committed — nothing to do
  if (job.status === 'succeeded') return; // idempotent on redelivery
  await db.job.update({ where: { id: jobId }, data: { status: 'running', startedAt: new Date(), attempts: { increment: 1 } } });
  const handler = JOB_HANDLERS[job.type];
  try {
    const result = await handler({ db, env, job });
    await db.job.update({
      where: { id: jobId },
      data: { status: 'succeeded', finishedAt: new Date(), result: (result ?? {}) as object, lastError: null },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const attempts = job.attempts + 1;
    await db.job.update({
      where: { id: jobId },
      data: { status: attempts >= MAX_ATTEMPTS ? 'failed' : 'queued', lastError: message.slice(0, 2000), finishedAt: new Date() },
    });
    if (attempts >= MAX_ATTEMPTS) {
      const onFail = handlerFailureHooks[job.type];
      if (onFail) await onFail({ db, env, job }, message).catch(() => undefined);
    }
    throw err;
  }
}


export async function handleQueue(batch: MessageBatch<JobMessage>, env: Env, ctx: ExecutionContext): Promise<void> {
  const db = await createDb(env);
  if (!db) {
    // No database configured: nothing can be processed. Retry later rather than dropping work.
    batch.retryAll({ delaySeconds: 300 });
    return;
  }
  try {
    for (const msg of batch.messages) {
      try {
        await runJob(db, env, msg.body.jobId);
        msg.ack();
      } catch (err) {
        console.error(JSON.stringify({ level: 'error', job: msg.body.jobId, attempt: msg.attempts, message: String(err) }));
        if (msg.attempts >= MAX_ATTEMPTS) msg.ack();
        else msg.retry({ delaySeconds: 5 * msg.attempts });
      }
    }
  } finally {
    ctx.waitUntil(db.$disconnect().catch(() => undefined));
  }
}
