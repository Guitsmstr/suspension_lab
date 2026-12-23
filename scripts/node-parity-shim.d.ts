// Minimal Node types for the SSR-only retained-world parity harness.
declare module 'node:crypto' {
  interface Hash {
    update(data: string | Uint8Array): this;
    digest(encoding: 'hex'): string;
  }
  export function createHash(algorithm: 'sha256'): Hash;
}

declare module 'node:fs/promises' {
  export function readFile(path: string): Promise<Uint8Array>;
}
