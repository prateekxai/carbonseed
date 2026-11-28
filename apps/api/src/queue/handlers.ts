import type { Env } from '../env';
import type { Db } from '../lib/db';
import { generateReminders } from '../services/reminders';

export interface JobRow {
  id: string;
  companyId: string | null;
  type: 'extraction' | 'tally_import' | 'meter_import' | 'report' | 'reminder';
  payload: unknown;
  attempts: number;
  createdById: string | null;
}

export interface JobContext {
  db: Db;
  env: Env;
  job: JobRow;
}

export type JobHandler = (ctx: JobContext) => Promise<unknown>;

const notYet: JobHandler = async ({ job }) => {
  throw new Error(`No handler registered for job type ${job.type}`);
};

export const JOB_HANDLERS: Record<JobRow['type'], JobHandler> = {
  extraction: notYet,
  tally_import: notYet,
  meter_import: notYet,
  report: notYet,
  reminder: async ({ db }) => generateReminders(db),
};

/** Called once when a job has exhausted its retries. */
export const handlerFailureHooks: Partial<Record<JobRow['type'], (ctx: JobContext, message: string) => Promise<void>>> = {};

export function registerHandler(type: JobRow['type'], handler: JobHandler, onFail?: (ctx: JobContext, message: string) => Promise<void>) {
  JOB_HANDLERS[type] = handler;
  if (onFail) handlerFailureHooks[type] = onFail;
}
