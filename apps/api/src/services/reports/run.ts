import type { JobContext } from '../../queue/handlers';

/** Report generation (implemented in step 6). */
export async function runReportJob(_ctx: JobContext): Promise<unknown> {
  throw new Error('report generation not implemented yet');
}

export async function failReport(_ctx: JobContext, _message: string): Promise<void> {}
