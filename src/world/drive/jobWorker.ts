import { JobRunner, type Job } from './jobs';

const runner = new JobRunner();
self.onmessage = ({ data }: MessageEvent<Job>): void => {
  runner.run(data);
  (self as unknown as { postMessage(message: Job, transfer: ArrayBuffer[]): void }).postMessage(data, data.buffers);
};
