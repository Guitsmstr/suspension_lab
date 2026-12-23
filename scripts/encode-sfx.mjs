#!/usr/bin/env node
// Deterministic SFX encoder for Suspension Lab.
//
// Encodes every `public/sfx/*.wav` master into an Opus-primary +
// MP3-fallback pair (`X.opus`, `X.mp3`) with fixed bitrates and stripped
// metadata, so repeated runs produce byte-identical output:
//
//   loops (gapless-critical): libopus ~64 kbps
//   one-shots:                libopus ~48 kbps
//   fallback (every layer):   libmp3lame ~128 kbps
//
// Basenames are derived from the `*.wav` files on disk at runtime — the
// source of truth is `src/audio/gameAudio.ts` (`ALL_LOOPS` +
// `ALL_ONESHOTS`, 22 layers) and `src/audio/water.ts` (`WATER_LAYERS`, 7). Loop vs one-shot is decided by the `_loop`
// infix, which holds for every name in those lists. No basename is
// hardcoded here.
//
// Behavior:
//   - skips outputs newer than their `.wav` input (a second run is a no-op)
//   - fails loudly when ffmpeg is missing or an input is unreadable
//   - never leaves empty/partial output: encodes to a temp file, checks
//     its size, then renames atomically
//
// ffmpeg is a dev-machine prerequisite only (CI/Vercel never encode —
// the compressed files are checked-in static inputs).
//
// Usage:
//   pnpm sfx:encode                          # encode everything missing/stale
//   node scripts/encode-sfx.mjs --force      # re-encode everything
//   node scripts/encode-sfx.mjs --only engine --force
import { execFileSync } from 'node:child_process';
import { readdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SFX_DIR = join(ROOT, 'public', 'sfx');

const LOOP_OPUS_BITRATE = '64k';
const ONESHOT_OPUS_BITRATE = '48k';
const MP3_BITRATE = '128k';

const argv = process.argv.slice(2);
const FORCE = argv.includes('--force');
const onlyFlag = argv.indexOf('--only');
const ONLY = onlyFlag >= 0 ? (argv[onlyFlag + 1] ?? '') : '';

function fail(message) {
  console.error(`encode-sfx: error: ${message}`);
  process.exit(1);
}

let masters;
try {
  masters = readdirSync(SFX_DIR).filter((f) => f.endsWith('.wav')).sort();
} catch {
  fail(`cannot read sfx dir ${SFX_DIR}`);
}
if (ONLY !== '') masters = masters.filter((f) => f.includes(ONLY));
if (masters.length === 0) fail('no .wav masters found — nothing to encode');

// Fixed rate/format + stripped metadata + bitexact container/codec flags
// so the same input always yields the same bytes.
const DETERMINISTIC = ['-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact'];

function opusArgs(bitrate) {
  return [
    ...DETERMINISTIC,
    '-ar', '48000', '-ac', '2',
    '-c:a', 'libopus', '-b:a', bitrate, '-vbr', 'off', '-application', 'audio',
    '-f', 'opus',
  ];
}

function mp3Args() {
  return [...DETERMINISTIC, '-ar', '48000', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', MP3_BITRATE, '-f', 'mp3'];
}

function upToDate(input, outputs) {
  if (FORCE) return false;
  let inputMtime;
  try {
    inputMtime = statSync(input).mtimeMs;
  } catch {
    fail(`unreadable input ${input}`);
  }
  return outputs.every((output) => {
    try {
      const st = statSync(output);
      return st.size > 0 && st.mtimeMs >= inputMtime;
    } catch {
      return false;
    }
  });
}

function encode(input, output, codecArgs) {
  const tmp = `${output}.tmp-${process.pid}`;
  try {
    unlinkSync(tmp);
  } catch {
    // Fresh temp path — nothing to clean.
  }
  try {
    execFileSync('ffmpeg', ['-v', 'error', '-i', input, ...codecArgs, tmp], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    fail(`ffmpeg failed for ${input}: ${detail}`);
  }
  let size = 0;
  try {
    size = statSync(tmp).size;
  } catch {
    fail(`ffmpeg produced no output for ${input}`);
  }
  if (size === 0) {
    try {
      unlinkSync(tmp);
    } catch {
      // Already gone — the failure below is what matters.
    }
    fail(`ffmpeg produced empty output for ${input}`);
  }
  renameSync(tmp, output);
}

let encoded = 0;
let skipped = 0;
for (const wav of masters) {
  const base = wav.slice(0, -'.wav'.length);
  const input = join(SFX_DIR, wav);
  const opus = join(SFX_DIR, `${base}.opus`);
  const mp3 = join(SFX_DIR, `${base}.mp3`);
  if (upToDate(input, [opus, mp3])) {
    console.log(`skip ${base} (up to date)`);
    skipped += 1;
    continue;
  }
  const opusBitrate = base.includes('_loop') ? LOOP_OPUS_BITRATE : ONESHOT_OPUS_BITRATE;
  encode(input, opus, opusArgs(opusBitrate));
  encode(input, mp3, mp3Args());
  console.log(`encoded ${base} (.opus ${opusBitrate}, .mp3 ${MP3_BITRATE})`);
  encoded += 1;
}
console.log(`encode-sfx: done — ${encoded} encoded, ${skipped} up to date`);
