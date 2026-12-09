/**
 * Ajuste mínimo para el typecheck sin @types/node: el harness headless solo
 * necesita `readFileSync` (el bundle SSR deja `node:fs` como externo y node
 * lo resuelve en tiempo de ejecución).
 */
declare module 'node:fs' {
  export function readFileSync(path: string, encoding: string): string;
  export function writeFileSync(path: string, data: string): void;
}
