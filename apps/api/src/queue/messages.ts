/** Messages on the carbonseed-jobs queue. The Job row holds the payload; the message only points at it. */
export interface JobMessage {
  jobId: string;
}
