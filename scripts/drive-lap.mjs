/**
 * Drives the whole Paseo del Cocora headless, chapter by chapter in parallel,
 * and stops the car all over every obstacle to see that it gets out.
 *
 *   node scripts/drive-lap.mjs [car] [cruise]  the Jimny by default, with pedals or in cruise mode; about half a minute on ten cores
 *
 * Everything solid beside the trail is in place. Fails when a chapter needs a
 * reset or backing up, strikes a solid, differs on a second run, or when any
 * place traps the car. The column `2H` is mode 0 of the transfer case: the
 * Prado's 4H with the centre differential open.
 */
import { execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const car = process.argv[2] ?? 'jimny', pedals = process.argv[3] === 'cruise' ? ['cruise'] : [];
const cwd = fileURLToPath(new URL('..', import.meta.url)), run = promisify(execFile), SHARES = 8;
execFileSync('pnpm', ['exec', 'vite', 'build', '--ssr', 'scripts/drive-lap.ts', '--outDir', '.bake', '--logLevel', 'error'], { cwd, stdio: 'inherit' });
const share = async (...args) => JSON.parse((await run('node', ['.bake/drive-lap.js', car, ...args.map(String)], { cwd, maxBuffer: 1 << 26 })).stdout);
const all = (job, ...rest) => Promise.all(Array.from({ length: SHARES }, (_, i) => share(job, i, ...rest)));

const chapters = await all('lap', ...pedals), rests = await share('rest'), obstacles = (await all('audit', SHARES)).flat().sort((a, b) => a.start - b.start);
let failed = 0;
for (const c of chapters) {
  const good = c.s >= c.length && c.resets === 0 && c.backed === 0 && c.out < 0 && c.same && c.knocks.length === 0;
  if (!good) failed++;
  console.log(`\n${good ? 'ok' : 'FAIL'} ${c.name}: ${c.s.toFixed(0)} of ${c.length} m in ${c.time.toFixed(0)} s, ${(c.mean * 3.6).toFixed(1)} km/h, ${c.resets} resets, backed up ${c.backed}, struck ${c.knocks.length} solids, second run ${c.same ? 'equal' : 'DIFFERS'}`);
  for (const x of c.crossings) {
    const audit = obstacles.find((o) => o.start === x.obstacle.start);
    console.log(`  ${(x.obstacle.start / 1000).toFixed(2).padStart(5)} km ${x.obstacle.kind.padEnd(9)} ×${x.obstacle.size.toFixed(2)} ${x.time.toFixed(1).padStart(5)} s, slowest ${x.slowest.toFixed(2)} m/s, ${x.hanging} wheels up (${x.aloft.toFixed(1)} s), pitch ${x.pitch.toFixed(0)}°, roll ${x.roll.toFixed(0)}°, scrapes ${x.scrape.toFixed(1)} s${audit.stuck.length > 0 ? `; stuck in ${audit.stuck.join(', ')}` : ''}${audit.trapped.length > 0 ? `; TRAPS at ${audit.trapped.join(' ')}` : ''}`);
  }
}
console.log('\nRest stretches at touring speed:');
for (const r of rests) console.log(`  ${(r.start / 1000).toFixed(2).padStart(5)} to ${(r.end / 1000).toFixed(2)} km: ${(r.mean * 3.6).toFixed(0)} km/h, vertical ${r.shake.toFixed(2)} m/s² rms, peak ${r.jolt.toFixed(1)}`);
const time = chapters.reduce((t, c) => t + c.time, 0), traps = obstacles.filter((o) => o.trapped.length > 0).length, knocks = obstacles.reduce((n, o) => n + o.knocks, 0), must = obstacles.filter((o) => o.stuck.some((m) => m !== '2H' && m !== 'hard')).length;
console.log(`\nLap ${Math.floor(time / 60)} min ${Math.round(time % 60)} s. ${obstacles.length} obstacles, ${obstacles.reduce((n, o) => n + o.spots, 0)} stops tried, ${traps} obstacles trap the car, ${knocks} solids struck, ${must} stop 4H or 4L, ${obstacles.filter((o) => o.stuck.includes('2H')).length} stop 2H.`);
process.exit(failed + traps + must + knocks > 0 ? 1 : 0);
