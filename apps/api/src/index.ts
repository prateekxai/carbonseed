import { app } from './app';
import type { Env } from './env';
import { handleQueue } from './queue/consumer';
import type { JobMessage } from './queue/messages';
import { registerJobHandlers } from './queue/register';
import { handleScheduled } from './queue/scheduled';

registerJobHandlers();

export default {
  fetch: app.fetch,
  queue: (batch: MessageBatch<JobMessage>, env: Env, ctx: ExecutionContext) => handleQueue(batch, env, ctx),
  scheduled: (controller: ScheduledController, env: Env, ctx: ExecutionContext) => handleScheduled(controller, env, ctx),
} satisfies ExportedHandler<Env, JobMessage>;

export type { AppType } from './app';
