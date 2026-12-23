import { JOBS, JobRunner, type Job, type JobKind } from './jobs';

export interface JobOwner {
  /** Takes in the finished work; the buffers go back to the pool afterwards. */
  finish(job: Readonly<Job>): void;
}

/** Jobs that wait at each worker, so it never runs dry between two frames. */
const QUEUE = 2;

/**
 * Hands jobs to a few workers and collects what they return. Buffers are
 * lent out and come back, so a long drive does not fill the heap. Without
 * workers (tests, or a browser that refuses them) the same code runs here.
 */
export class JobPool {
  private readonly workers: Worker[] = [];
  private readonly load: number[] = [];
  private readonly spare = new Map<JobKind, ArrayBuffer[][]>();
  private readonly owners = new Map<JobKind, JobOwner>();
  private readonly done: Job[] = [];
  private runner?: JobRunner;
  /** Jobs handed out and not yet taken in. */
  pending = 0;
  private wake: (() => void) | null = null;

  constructor(workers: number) {
    for (let i = 0; i < workers; i++) {
      const worker = new Worker(new URL('./jobWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<Job>) => {
        this.load[i]--;
        this.arrive(data);
      };
      worker.onerror = (event) => console.error('Drive worker failed:', event.message);
      this.workers.push(worker);
      this.load.push(0);
    }
  }

  own(kind: JobKind, owner: JobOwner): void {
    this.owners.set(kind, owner);
  }

  /** Whether another job can be handed out now. */
  get room(): boolean {
    return this.workers.length ? this.load.some((n) => n < QUEUE) : this.done.length === 0;
  }

  request(kind: JobKind, a: number, b = 0, c = 0): void {
    const buffers = this.spare.get(kind)?.pop() ?? JOBS[kind].map((size) => new ArrayBuffer(size));
    const job: Job = { kind, a, b, c, buffers };
    this.pending++;
    if (this.workers.length) {
      let least = 0;
      for (let i = 1; i < this.load.length; i++) if (this.load[i] < this.load[least]) least = i;
      this.load[least]++;
      this.workers[least].postMessage(job, buffers);
    } else {
      (this.runner ??= new JobRunner()).run(job);
      this.arrive(job);
    }
  }

  private arrive(job: Job): void {
    this.done.push(job);
    this.wake?.();
  }

  /** Gives one finished job to its owner; returns whether there was one. */
  collect(): boolean {
    const job = this.done.shift();
    if (!job) return false;
    this.pending--;
    this.owners.get(job.kind)!.finish(job);
    const spare = this.spare.get(job.kind);
    if (spare) spare.push(job.buffers);
    else this.spare.set(job.kind, [job.buffers]);
    return true;
  }

  /** Resolves when something has arrived. */
  arrival(): Promise<void> {
    if (this.done.length) return Promise.resolve();
    return new Promise((resolve) => {
      this.wake = () => { this.wake = null; resolve(); };
    });
  }

  dispose(): void {
    for (const worker of this.workers) worker.terminate();
    this.wake?.();
  }
}
