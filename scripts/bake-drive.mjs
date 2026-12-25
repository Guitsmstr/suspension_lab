/**
 * Bakes the land and the trail of the Paseo del Cocora.
 *
 *   node scripts/bake-drive.mjs          land, then route
 *   node scripts/bake-drive.mjs route    route alone, over the land as it is
 *
 * Inputs are authored: `scripts/drive/skeleton.ts` (valleys and crests),
 * `rivers.ts`, `cover.ts` and `waypoints.ts`. Outputs are checked in:
 * `src/world/drive/landData.ts` and `routeData.ts`.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const stages = process.argv[2] === 'route' ? ['route'] : ['land', 'route'];
for (const stage of stages) {
  execFileSync('pnpm', ['exec', 'vite', 'build', '--ssr', `scripts/drive/bake-${stage}.ts`, '--outDir', '.bake', '--logLevel', 'error'], { cwd, stdio: 'inherit' });
  execFileSync('node', [`.bake/bake-${stage}.js`], { cwd, stdio: 'inherit' });
}
