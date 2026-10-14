/**
 * E3-S1 · Layer A — static hot-path allocation scan (authoritative).
 *
 * Runs headless inside `scripts/physics-smoke.ts` (via `pnpm test`, node, no
 * browser). It reads the production sources as TEXT and fails on allocation
 * syntax inside the exact per-substep / per-frame method bodies from design
 * §4 (R1–R11 sites P1–P4, C1–C7):
 *
 *   Drivetrain.updateInto / splitAxleTorqueInto, Vehicle.step,
 *   CameraRig.apply, CarMesh.update / updateArm, GroundTiles.update,
 *   Minimap.update, RaceDirector.update + paint (+ fmtTime call position).
 *
 * Failing patterns: `new`, array/object literals, spread, destructuring of
 * the removed tuple APIs, `.sort(` / inline comparators, per-frame arrow
 * closures, `Map`-iterator `for...of`, nested `function`, and growing array
 * mutators (`push`/`shift`/`splice`/`unshift`, the R10/R8 growth shape).
 *
 * Scoping IS the allowlist: only the hot method bodies are scanned, so
 * module-scope / constructor / field-initializer scratch (Vector3 temps,
 * Int32Array candidate buffers, Float64Array history ring, the pre-bound
 * `releaseTile` callback) and the explicitly non-hot wrappers
 * (`Drivetrain.update`, `splitAxleTorque`, `Minimap.setTrack`,
 * `GroundTiles.buildTile/placeTile/ensureAround/refreshAll`, geometry
 * construction excluded by R8) never trip the scan.
 *
 * Why static is authoritative: array/object literals bypass constructor
 * patching (`Array`/`Object` globals are not consulted for literals), so
 * runtime constructor spies CANNOT catch P2/P3-class regressions (fresh
 * tuples / arrays per substep that are read and dropped). Only source-level
 * enforcement is airtight; the Layer B heap tripwire (T10) stays as a
 * growth backstop, not the gate.
 *
 * Known limitation: comment/string masking is lexical (no full TS parse);
 * exotic cases (regex literals containing `//`, `//` inside template
 * `${}`) could mask code. None occur in the scanned regions; any masking
 * mistake fails LOUD (unbalanced braces / missing region) rather than
 * passing silent.
 */

import { readFileSync } from 'node:fs';

export interface ScanReport {
  region: string;
  ok: boolean;
  detail: string;
}

interface Region {
  file: string;
  method: string;
  /** Multiline regex matching the method DEFINITION line start exactly once. */
  pattern: RegExp;
}

/** Coverage-target list (design §4 / R13): every hot-path region in scope. */
const REGIONS: Region[] = [
  { file: 'src/vehicle/drivetrain.ts', method: 'Drivetrain.updateInto', pattern: /^  updateInto\(/m },
  { file: 'src/vehicle/drivetrain.ts', method: 'splitAxleTorqueInto', pattern: /^export function splitAxleTorqueInto\(/m },
  { file: 'src/vehicle/vehicle.ts', method: 'Vehicle.step', pattern: /^  step\(/m },
  { file: 'src/render/cameraRig.ts', method: 'CameraRig.apply', pattern: /^  apply\(/m },
  { file: 'src/render/carMesh.ts', method: 'CarMesh.update', pattern: /^  update\(/m },
  { file: 'src/render/carMesh.ts', method: 'CarMesh.updateArm', pattern: /^  private updateArm\(/m },
  { file: 'src/world/ring/groundTiles.ts', method: 'GroundTiles.update', pattern: /^  update\(/m },
  { file: 'src/render/minimap.ts', method: 'Minimap.update', pattern: /^  update\(/m },
  { file: 'src/world/race.ts', method: 'RaceDirector.update', pattern: /^  update\(/m },
  { file: 'src/world/race.ts', method: 'RaceDirector.paint', pattern: /^  private paint\(/m },
];

/** Block comments, line comments and string literals → spaces (newlines kept). */
function maskCode(src: string): string {
  return src.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g,
    (m) => m.replace(/[^\n]/g, ' '),
  );
}

function lineOf(src: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) if (src.charCodeAt(i) === 10) line++;
  return line;
}

/**
 * Extracts the body (between the outer braces) of the method whose
 * definition line matches `pattern`. The scan starts after the signature so
 * parameter object types (`input: {...}`), `ArrayLike` intersections and
 * default values never enter the scanned body.
 */
function extractBody(masked: string, pattern: RegExp, label: string): { body: string; startLine: number } {
  const matches = masked.match(new RegExp(pattern.source, pattern.flags + 'g'));
  if (!matches || matches.length !== 1) {
    throw new Error(`${label}: definition found ${matches ? matches.length : 0}× (want exactly 1×)`);
  }
  pattern.lastIndex = 0;
  const def = pattern.exec(masked) as RegExpExecArray;
  let parens = 0;
  let brackets = 0;
  let i = def.index;
  let bodyStart = -1;
  let depth = 0;
  for (; i < masked.length; i++) {
    const c = masked[i];
    if (c === '(') parens++;
    else if (c === ')') parens = Math.max(0, parens - 1);
    else if (c === '[') brackets++;
    else if (c === ']') brackets = Math.max(0, brackets - 1);
    else if (c === '{' && parens === 0 && brackets === 0) {
      if (bodyStart < 0) {
        bodyStart = i + 1;
        depth = 1;
      } else depth++;
    } else if (c === '}' && bodyStart >= 0 && parens === 0 && brackets === 0) {
      depth--;
      if (depth === 0) {
        return { body: masked.slice(bodyStart, i), startLine: lineOf(masked, bodyStart) };
      }
    }
  }
  throw new Error(`${label}: unbalanced braces (masking limitation or edited region)`);
}

const BLOCK_WORDS = new Set(['else', 'try', 'catch', 'finally', 'do']);

function prevChar(body: string, index: number): string {
  for (let i = index - 1; i >= 0; i--) {
    const c = body[i];
    if (c !== ' ' && c !== '\t' && c !== '\n' && c !== '\r') return c;
  }
  return ';';
}

function prevWord(body: string, index: number): string {
  let i = index - 1;
  while (i >= 0 && (body[i] === ' ' || body[i] === '\t' || body[i] === '\n' || body[i] === '\r')) i--;
  let end = i;
  while (i >= 0 && /[A-Za-z0-9_$]/.test(body[i])) i--;
  return body.slice(i + 1, end + 1);
}

/** Returns failure strings (empty = region clean). All indices are masked-body offsets. */
function checkBody(body: string, startLine: number, method: string): string[] {
  const failures: string[] = [];
  const at = (index: number): string => `${method} @línea ${startLine + lineOf(body, index) - 1}`;

  let m: RegExpExecArray | null;
  const wordRe = /\bnew\s+|\bfunction\b|\.sort\s*\(|\.\.\./g;
  while ((m = wordRe.exec(body)) !== null) {
    failures.push(`${at(m.index)}: '${m[0].trim()}' — sintaxis de asignación en vía caliente`);
  }

  const arrowRe = /=>/g;
  while ((m = arrowRe.exec(body)) !== null) {
    failures.push(`${at(m.index)}: clausura de flecha por frame (ligar una vez fuera de la vía)`);
  }

  const forOfRe = /\bfor\s*\(([^;]*?)\bof\b([^)]*)\)/g;
  while ((m = forOfRe.exec(body)) !== null) {
    const binding = m[1];
    const iterated = m[2];
    if (
      binding.includes('[') ||
      /this\.tiles|\.values\s*\(|\.entries\s*\(|\.keys\s*\(|\bMap\b|\bSet\b/.test(iterated)
    ) {
      failures.push(`${at(m.index)}: 'for...of' con iterador de Map/destructuring (usa for indexed o forEach ligado)`);
    }
  }

  const mutRe = /\.(push|shift|splice|unshift)\s*\(/g;
  while ((m = mutRe.exec(body)) !== null) {
    failures.push(`${at(m.index)}: '.${m[1]}(' redimensiona por frame (anillo/búfer fijo en su lugar)`);
  }

  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '[') {
      const p = body[i - 1] ?? ';';
      if (!/[A-Za-z0-9_$\]\)\.\?!'`]/.test(p)) {
        failures.push(`${at(i)}: literal de array o destructuring de tupla`);
      }
    } else if (c === '{') {
      const p = prevChar(body, i);
      if (p === ')' || p === '{' || p === '}' || p === ';') continue; // bloque
      const w = prevWord(body, i);
      if (BLOCK_WORDS.has(w)) continue; // else/try/catch/finally/do
      // `const { ctx } = this` (minimap) solo liga locales a lecturas: no
      // crea ningún objeto. El literal del otro lado (`= {`, `( {`, `, {`)
      // sigue prohibido; la destructuring de tupla (`const [a, b] = ...`)
      // la atrapa la regla de `[`.
      if (w === 'const' || w === 'let' || w === 'var') continue;
      failures.push(`${at(i)}: literal de objeto en vía caliente`);
    }
  }
  return failures;
}

/** fmtTime must run only in paint behind the numeric-first guard, never in update. */
function checkFmtTimePosition(files: Map<string, string>): string[] {
  const failures: string[] = [];
  const race = files.get('src/world/race.ts') as string;
  const paint = extractBody(race, /^  private paint\(/m, 'RaceDirector.paint');
  const update = extractBody(race, /^  update\(/m, 'RaceDirector.update');
  const fmtInPaint = paint.body.indexOf('fmtTime(');
  const fmtInUpdate = update.body.indexOf('fmtTime(');
  if (fmtInPaint < 0) {
    failures.push('RaceDirector.paint: sin llamada a fmtTime (¿se movió el pintado de tiempo?)');
  } else {
    const guard = paint.body.indexOf('shownTenth');
    if (guard < 0 || guard > fmtInPaint) {
      failures.push('RaceDirector.paint: fmtTime( debe ir tras la guarda numérica shownTenth (T8)');
    }
  }
  if (fmtInUpdate >= 0) {
    failures.push('RaceDirector.update: fmtTime( en update — el formateo vive solo en paint tras la guarda');
  }
  return failures;
}

export function runZeroAllocScan(
  repoRoot: string,
  report: (name: string, ok: boolean, detail?: string) => void,
): number {
  const files = new Map<string, string>();
  for (const r of REGIONS) {
    if (!files.has(r.file)) {
      files.set(r.file, maskCode(readFileSync(`${repoRoot}/${r.file}`, 'utf8')));
    }
  }
  let failures = 0;
  for (const r of REGIONS) {
    const label = `${r.file} :: ${r.method}`;
    try {
      const masked = files.get(r.file) as string;
      const { body, startLine } = extractBody(masked, r.pattern, label);
      const problems = checkBody(body, startLine, label);
      if (problems.length === 0) {
        const lines = body.split('\n').length;
        report(`scan Layer A: ${label}`, true, `${lines} líneas sin sintaxis de asignación`);
      } else {
        for (const p of problems) report(`scan Layer A: ${label}`, false, p);
        failures += problems.length;
      }
    } catch (err) {
      report(`scan Layer A: ${label}`, false, (err as Error).message);
      failures++;
    }
  }
  try {
    const posProblems = checkFmtTimePosition(files);
    if (posProblems.length === 0) {
      report('scan Layer A: posición de fmtTime', true, 'solo en paint tras la guarda shownTenth');
    } else {
      for (const p of posProblems) report('scan Layer A: posición de fmtTime', false, p);
      failures += posProblems.length;
    }
  } catch (err) {
    report('scan Layer A: posición de fmtTime', false, (err as Error).message);
    failures++;
  }
  return failures;
}

/** Standalone entry (spot-checks without the full suite): `node scan.mjs <repoRoot>`. */
export function main(argv: string[], cwd: string): number {
  const root = argv[2] ?? cwd;
  let failures = 0;
  const n = runZeroAllocScan(root, (name, ok, detail) => {
    if (!ok) failures++;
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ` — ${detail}` : ''}`);
  });
  console.log(failures === 0 ? 'SCAN PASS: hot path sin sintaxis de asignación' : `SCAN FAIL: ${n} hallazgo(s)`);
  return failures === 0 ? 0 : 1;
}
