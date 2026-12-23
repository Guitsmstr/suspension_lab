/**
 * Photographs the near plants of the drive for their far cards.
 *   node scripts/drive-cards.mjs <src>      writes <src>/bake/cards_{colour,relief}.bin
 *   python3 scripts/drive_flora.py <src> public/assets/drive      composes cards_c and cards_n from them
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { GL_ARGS } from './check-gl.mjs';

const root = fileURLToPath(new URL('..', import.meta.url)), out = `${process.argv[2]}/bake`;
const server = await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } });
await server.listen();
const browser = await chromium.launch({ args: GL_ARGS });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error(e.message));
  await page.route('**/cards.html', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto(`${server.resolvedUrls.local[0]}cards.html`);
  const shots = await page.evaluate(async () => {
    const { takeCards } = await import('/scripts/drive-cards.ts');
    const text = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };
    const { colour, relief } = await takeCards();
    return { colour: text(colour), relief: text(relief) };
  });
  for (const [name, bytes] of Object.entries(shots)) writeFileSync(`${out}/cards_${name}.bin`, Buffer.from(bytes, 'base64'));
} finally {
  await browser.close();
  await server.close();
}
