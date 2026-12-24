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
 * closures, every template literal (their `${...}` interpolations come back
 * as parenthesized expressions via `maskTemplate`, so nested allocation
 * syntax stays visible without leaking `${`/`}` brace shapes that would read
 * as object literals; the literal itself always allocates its string), every `for...of`
 * (even over plain arrays: each execution materializes an iterator), nested
 * `function`, and growing array mutators (`push`/`shift`/`splice`/`unshift`,
 * the R10/R8 growth shape). The only exception is the explicit cold-branch
 * list `BACKTICK_ALLOW` (narrow, marker-based, surfaced in its PASS detail).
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
 * exotic cases (regex literals containing `//`, a template literal nested
 * inside a `${}` interpolation) could mask code. None occur in the scanned
 * regions; any masking mistake fails LOUD (stray backtick/brace finding,
 * unbalanced braces / missing region) rather than passing silent.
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
  { file: 'src/vehicle/drivetrain.ts', method: 'Drivetrain.curveTorque', pattern: /^  private curveTorque\(/m },
  { file: 'src/vehicle/drivetrain.ts', method: 'Drivetrain.cutFactor', pattern: /^  private cutFactor\(/m },
  { file: 'src/vehicle/drivetrain.ts', method: 'Drivetrain.stepGear', pattern: /^  private stepGear\(/m },
  { file: 'src/vehicle/drivetrain.ts', method: 'Drivetrain.reflected', pattern: /^  private reflected\(/m },
  { file: 'src/vehicle/drivetrain.ts', method: 'Drivetrain.holdsInNextGear', pattern: /^  private holdsInNextGear\(/m },
  { file: 'src/vehicle/drivetrain.ts', method: 'Drivetrain.nextGearForce', pattern: /^  private nextGearForce\(/m },
  { file: 'src/vehicle/drivetrain.ts', method: 'Drivetrain.governedThrottle', pattern: /^  private governedThrottle\(/m },
  { file: 'src/vehicle/drivetrain.ts', method: 'splitAxleTorqueInto', pattern: /^export function splitAxleTorqueInto\(/m },
  { file: 'src/vehicle/vehicle.ts', method: 'Vehicle.step', pattern: /^  step\(/m },
  { file: 'src/vehicle/suspension.ts', method: 'stopForceFor', pattern: /^export function stopForceFor\(/m },
  { file: 'src/render/cameraRig.ts', method: 'CameraRig.apply', pattern: /^  apply\(/m },
  { file: 'src/render/carMesh.ts', method: 'CarMesh.update', pattern: /^  update\(/m },
  { file: 'src/render/carMesh.ts', method: 'CarMesh.updateArm', pattern: /^  private updateArm\(/m },
  { file: 'src/world/ring/groundTiles.ts', method: 'GroundTiles.update', pattern: /^  update\(/m },
  { file: 'src/render/minimap.ts', method: 'Minimap.update', pattern: /^  update\(/m },
  { file: 'src/world/race.ts', method: 'RaceDirector.update', pattern: /^  update\(/m },
  { file: 'src/world/race.ts', method: 'RaceDirector.paint', pattern: /^  private paint\(/m },
  { file: 'src/world/surfaceIndex.ts', method: 'SmallSurfaceIndex.queryFirstCover', pattern: /^  queryFirstCover\(/m },
  { file: 'src/world/surface.ts', method: 'surfaceInfoAt', pattern: /^export function surfaceInfoAt\(/m },
  { file: 'src/vehicle/vehicle.ts', method: 'Vehicle.surfaceSlot', pattern: /^  private surfaceSlot\(/m },
  { file: 'src/world/trailRun.ts', method: 'stepEffects', pattern: /^export function stepEffects\(/m },
  { file: 'src/world/trailRun.ts', method: 'CocoraRun.step', pattern: /^  step\(dt: number.*\{$/m },
  { file: 'src/world/trailRun.ts', method: 'CocoraRun.frame', pattern: /^  frame\(dt: number, paused: boolean\): void \{/m },
  { file: 'src/world/drive/driveRun.ts', method: 'DriveRun.step', pattern: /^  step\(dt/m },
  { file: 'src/world/drive/driveRun.ts', method: 'DriveRun.frame', pattern: /^  frame\(dt/m },
  { file: 'src/world/drive/driveRun.ts', method: 'DriveRun.follow', pattern: /^  private follow\(/m },
  { file: 'src/world/drive/driveProgress.ts', method: 'DriveProgress.update', pattern: /^  update\(/m },
  { file: 'src/ui/driveHud.ts', method: 'DriveHud.update', pattern: /^  update\(/m },
  { file: 'src/render/minimap.ts', method: 'Minimap.follow', pattern: /^  private follow\(/m },
  { file: 'src/render/minimap.ts', method: 'Minimap.marker', pattern: /^  private marker\(/m },
  { file: 'src/world/cocora/cocoraWorld.ts', method: 'CocoraWorld.countFrame', pattern: /^  countFrame\(/m },
  { file: 'src/world/cocora/grass.ts', method: 'GrassField.follow', pattern: /^  follow\(/m },
  { file: 'src/world/cocora/grass.ts', method: 'GrassField.list', pattern: /^  private list\(/m },
  { file: 'src/world/drive/plantsView.ts', method: 'PlantsView.update', pattern: /^  update\(/m },
  { file: 'src/world/drive/plantsView.ts', method: 'PlantsView.arrange', pattern: /^  private arrange\(/m },
  { file: 'src/world/drive/plantsView.ts', method: 'PlantsView.put', pattern: /^  private put\(/m },
  { file: 'src/world/cocora/fordWater.ts', method: 'FordWater.animate', pattern: /^  animate\(/m },
  { file: 'src/world/cocora/waveGrid.ts', method: 'WaveGrid.animate', pattern: /^  animate\(/m },
  { file: 'src/world/cocora/waveGrid.ts', method: 'WaveGrid.disturb', pattern: /^  private disturb\(/m },
  { file: 'src/world/cocora/waveGrid.ts', method: 'WaveGrid.ripple', pattern: /^  private ripple\(/m },
  { file: 'src/world/cocora/waveGrid.ts', method: 'WaveGrid.drift', pattern: /^  private drift\(/m },
  { file: 'src/world/drive/fordWaves.ts', method: 'FordWaves.follow', pattern: /^  follow\(/m },
  { file: 'src/world/drive/fordWaves.ts', method: 'FordWaves.paint', pattern: /^  private paint\(/m },
  { file: 'src/world/cocora/wheelEffects.ts', method: 'WheelEffects.clear', pattern: /^  clear\(/m },
  { file: 'src/world/cocora/wheelEffects.ts', method: 'WheelEffects.step', pattern: /^  step\(/m },
  { file: 'src/world/cocora/wheelEffects.ts', method: 'WheelEffects.rollOnDryGround', pattern: /^  private rollOnDryGround\(/m },
  { file: 'src/world/cocora/wheelEffects.ts', method: 'WheelEffects.random', pattern: /^  private random\(/m },
  { file: 'src/world/cocora/wheelEffects.ts', method: 'WheelEffects.emit', pattern: /^  private emit\(/m },
  { file: 'src/world/cocora/wheelEffects.ts', method: 'WheelEffects.layTracks', pattern: /^  private layTracks\(/m },
  { file: 'src/world/cocora/wheelEffects.ts', method: 'WheelEffects.vertexAt', pattern: /^  private vertexAt\(/m },
  { file: 'src/world/cocora/wheelEffects.ts', method: 'WheelEffects.render', pattern: /^  render\(/m },
  { file: 'src/world/cocora/soil.ts', method: 'soilAt', pattern: /^export function soilAt\(/m },
  { file: 'src/world/cocora/terrain.ts', method: 'CocoraTerrain.candidates', pattern: /^  private candidates\(/m },
  { file: 'src/world/cocora/terrain.ts', method: 'CocoraTerrain.sampleHeight', pattern: /^  private sampleHeight\(/m },
  { file: 'src/world/cocora/terrain.ts', method: 'CocoraTerrain.project', pattern: /^  project\(/m },
  { file: 'src/world/cocora/terrain.ts', method: 'CocoraTerrain.heightAt', pattern: /^  heightAt\(/m },
  { file: 'src/world/cocora/terrain.ts', method: 'CocoraTerrain.normalAt', pattern: /^  normalAt\(/m },
  { file: 'src/world/cocora/terrain.ts', method: 'CocoraTerrain.surfaceInfoAt', pattern: /^  surfaceInfoAt\(/m },
  { file: 'src/world/cocora/route.ts', method: 'pointOnSpan', pattern: /^function pointOnSpan\(/m },
  { file: 'src/world/cocora/route.ts', method: 'projectSpan', pattern: /^export function projectSpan\(/m },
  { file: 'src/world/cocora/route.ts', method: 'corridorHeight', pattern: /^export function corridorHeight\(/m },
  { file: 'src/world/cocora/route.ts', method: 'gradeHeight', pattern: /^export function gradeHeight\(/m },
  { file: 'src/ui/trialHud.ts', method: 'TrialHud.update', pattern: /^  update\(/m },
  { file: 'src/world/cocora/trial.ts', method: 'TrialDirector.step', pattern: /^  step\(/m },
  { file: 'src/world/cocora/trial.ts', method: 'TrialDirector.anchor', pattern: /^  anchor\(/m },
  { file: 'src/world/cocora/trial.ts', method: 'TrialDirector.invalidate', pattern: /^  invalidate\(/m },
  { file: 'src/world/cocora/trial.ts', method: 'TrialDirector.abandon', pattern: /^  private abandon\(/m },
  { file: 'src/world/cocora/trialGeometry.ts', method: 'TrialCorridor.contains', pattern: /^  contains\(/m },
  { file: 'src/world/cocora/trialGeometry.ts', method: 'TrialCorridor.clipPiece', pattern: /^  private clipPiece\(/m },
  { file: 'src/world/cocora/trialGeometry.ts', method: 'TrialCorridor.clipAxis', pattern: /^  private clipAxis\(/m },
  { file: 'src/world/cocora/trialGeometry.ts', method: 'TrialCorridor.append', pattern: /^  private append\(/m },
  { file: 'src/world/cocora/trialGeometry.ts', method: 'gateCrossing', pattern: /^export function gateCrossing\(/m },
  { file: 'src/vehicle/trailResistance.ts', method: 'TrailResistance.clear', pattern: /^  clear\(/m },
  { file: 'src/vehicle/trailResistance.ts', method: 'TrailResistance.addWheel', pattern: /^  addWheel\(/m },
  { file: 'src/vehicle/trailResistance.ts', method: 'TrailResistance.addChannel', pattern: /^  private addChannel\(/m },
  { file: 'src/vehicle/trailResistance.ts', method: 'TrailResistance.apply', pattern: /^  apply\(/m },
  { file: 'src/vehicle/vehicle.ts', method: 'Vehicle.publishAids', pattern: /^  private publishAids\(/m },
  { file: 'src/vehicle/vehicle.ts', method: 'Vehicle.stepRigidAxles', pattern: /^  private stepRigidAxles\(/m },
  { file: 'src/vehicle/vehicle.ts', method: 'Vehicle.housingContact', pattern: /^  private housingContact\(/m },
  { file: 'src/vehicle/vehicle.ts', method: 'Vehicle.openDiffCarriers', pattern: /^  private openDiffCarriers\(/m },
  { file: 'src/vehicle/vehicle.ts', method: 'Vehicle.centreLock', pattern: /^  private centreLock\(/m },
  { file: 'src/vehicle/solidContacts.ts', method: 'SolidContacts.apply', pattern: /^  apply\(/m },
  { file: 'src/vehicle/solidContacts.ts', method: 'SolidContacts.correct', pattern: /^  correct\(/m },
  { file: 'src/vehicle/solidContacts.ts', method: 'outlineFrameInto', pattern: /^export function outlineFrameInto\(/m },
  { file: 'src/vehicle/solidContacts.ts', method: 'outlineContactInto', pattern: /^export function outlineContactInto\(/m },
  { file: 'src/world/solids.ts', method: 'SolidStore.query', pattern: /^  query\(/m },
  { file: 'src/world/solids.ts', method: 'SolidStore.knock', pattern: /^  knock\(/m },
  { file: 'src/world/solids.ts', method: 'SolidStore.restore', pattern: /^  restore\(/m },
  { file: 'src/world/cocora/fence.ts', method: 'FenceView.update', pattern: /^  update\(/m },
  { file: 'src/world/cocora/fence.ts', method: 'FenceView.place', pattern: /^  private place\(/m },
  { file: 'src/vehicle/aids.ts', method: 'DriverAids.reset', pattern: /^  reset\(/m },
  { file: 'src/vehicle/aids.ts', method: 'DriverAids.preDrive', pattern: /^  preDrive\(/m },
  { file: 'src/vehicle/aids.ts', method: 'DriverAids.wheelBrake', pattern: /^  wheelBrake\(/m },
  { file: 'src/vehicle/aids.ts', method: 'DriverAids.endStep', pattern: /^  endStep\(/m },
  { file: 'src/vehicle/aids.ts', method: 'DriverAids.tractionControl', pattern: /^  private tractionControl\(/m },
  { file: 'src/vehicle/aids.ts', method: 'DriverAids.stability', pattern: /^  private stability\(/m },
  { file: 'src/vehicle/aids.ts', method: 'DriverAids.descentControl', pattern: /^  private descentControl\(/m },
  { file: 'src/audio/gameAudio.ts', method: 'GameAudio.update', pattern: /^  update\(/m },
  { file: 'src/audio/gameAudio.ts', method: 'GameAudio.updateWater', pattern: /^  updateWater\(/m },
  { file: 'src/audio/water.ts', method: 'WaterAudio.update', pattern: /^  update\(/m },
  { file: 'src/audio/water.ts', method: 'wheelWaterInto', pattern: /^export function wheelWaterInto\(/m },
  { file: 'src/audio/streamField.ts', method: 'hearInto', pattern: /^export function hearInto\(/m },
  { file: 'src/audio/loopStreams.ts', method: 'loopEarsInto', pattern: /^export const loopEarsInto/m },
  { file: 'src/main.ts', method: 'updateWaterSound', pattern: /^    const updateWaterSound = \(/m },
  { file: 'src/audio/gameAudio.ts', method: 'synthFrameInto', pattern: /^export function synthFrameInto\(/m },
  { file: 'src/audio/gameAudio.ts', method: 'loopMixOf', pattern: /^export function loopMixOf\(/m },
];

/** Region count for gate summaries (scripts/physics-smoke.ts): import this instead of hardcoding. */
export const ZERO_ALLOC_REGION_COUNT = REGIONS.length;

/** Block comments, line comments and string literals → spaces (newlines kept).
 *
 * Template literals get special handling (see `maskTemplate`): blanking
 * them wholesale would hide GAP-1-class allocations (`P[`${axle}Spring`]`
 * allocates a key string per substep) from Layer A, so their `${...}`
 * interpolations come back as parenthesized expressions and the literal
 * itself stays visible as a backtick for `checkBody` to fail on.
 */
function maskCode(src: string): string {
  return src.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g,
    (m) => (m.startsWith('`') ? maskTemplate(m) : m.replace(/[^\n]/g, ' ')),
  );
}

/**
 * Blanks the cooked text of one template-literal match but splices its
 * `${...}` interpolations back as parenthesized expressions (brace- and
 * quote-aware), keeping the opening backtick as the allocation sentinel.
 * `(expr)` parentheses keep nested allocation syntax inside an interpolation
 * (`new`, literals, arrows) visible to every `checkBody` rule without
 * leaking a `${` brace shape that would read as an object literal; the
 * literal itself fails the backtick rule (a template literal always
 * allocates its string).
 *
 * Residual limitation (lexical, no full TS parse): an interpolation
 * containing its own template literal truncates the match at the inner
 * backtick; the surviving `` `${ `` fragment then fails LOUD in `checkBody`
 * (stray backtick/brace) instead of passing silent. None occurs in the
 * scanned regions.
 */
function maskTemplate(m: string): string {
  let out = '`';
  let i = 1;
  const n = m.length;
  while (i < n) {
    const c = m[i];
    if (c === '\n') {
      out += '\n';
      i++;
      continue;
    }
    if (c === '\\') {
      out += '  ';
      i += 2;
      continue;
    }
    if (c === '`') {
      i++; // closing backtick: the kept opening one already marks the literal
      continue;
    }
    if (c === '$' && m[i + 1] === '{') {
      let depth = 0;
      let quote = '';
      let j = i + 1;
      for (; j < n; j++) {
        const d = m[j];
        if (quote !== '') {
          if (d === '\\') j++;
          else if (d === quote) quote = '';
          continue;
        }
        if (d === "'" || d === '"') quote = d;
        else if (d === '{') depth++;
        else if (d === '}') {
          depth--;
          if (depth === 0) break;
        }
      }
      out += `(${m.slice(i + 2, j)})`;
      i = Math.min(j + 1, n);
      continue;
    }
    out += ' ';
    i++;
  }
  return out;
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
  const end = i;
  while (i >= 0 && /[A-Za-z0-9_$]/.test(body[i])) i--;
  return body.slice(i + 1, end + 1);
}

/**
 * Estrechas exenciones de vía fría para la regla de backtick (explícitas,
 * revisables y visibles: cada uso aparece en el detalle PASS de su región).
 * - `RaceDirector.paint`: el literal `V${n}` vive en la rama `if (force)`,
 *   que solo corre en eventos de vuelta (cruce/reset), nunca en el pintado
 *   por frame en estado estable (force=false, tras la guarda numérica T8).
 *   Reescribirlo con `+` no eliminaría la asignación (concatena igual), así
 *   que la exención documentada es la opción honesta.
 */
const BACKTICK_ALLOW: Array<{ method: string; marker: string; reason: string }> = [
  {
    method: 'RaceDirector.paint',
    marker: 'elLap',
    reason: 'rama fría if(force): solo eventos de vuelta, nunca steady-state',
  },
];

/** Returns failure strings (empty = region clean). All indices are masked-body offsets. */
function checkBody(
  body: string,
  startLine: number,
  method: string,
  label: string,
  allowedHits: string[],
): string[] {
  const failures: string[] = [];
  const at = (index: number): string => `${label} @línea ${startLine + lineOf(body, index) - 1}`;
  const bodyLine = (index: number): string => {
    const s = body.lastIndexOf('\n', index - 1) + 1;
    let e = body.indexOf('\n', index);
    if (e < 0) e = body.length;
    return body.slice(s, e);
  };

  let m: RegExpExecArray | null;
  const wordRe = /\bnew\s+|\bfunction\b|\.sort\s*\(|\.\.\./g;
  while ((m = wordRe.exec(body)) !== null) {
    failures.push(`${at(m.index)}: '${m[0].trim()}' — sintaxis de asignación en vía caliente`);
  }

  // Todo literal de plantilla asigna su string (clase GAP-1:
  // `P[`${axle}Spring`]` = ~20 strings efímeros/subpaso). La única
  // excepción es la lista explícita de ramas frías `BACKTICK_ALLOW`.
  const tickRe = /`/g;
  while ((m = tickRe.exec(body)) !== null) {
    const allow = BACKTICK_ALLOW.find((a) => a.method === method && bodyLine(m!.index).includes(a.marker));
    if (allow !== undefined) {
      allowedHits.push(`backtick en rama fría (${allow.reason})`);
    } else {
      failures.push(`${at(m.index)}: literal de plantilla en vía caliente (aloca un string por paso/frame)`);
    }
  }

  const arrowRe = /=>/g;
  while ((m = arrowRe.exec(body)) !== null) {
    failures.push(`${at(m.index)}: clausura de flecha por frame (ligar una vez fuera de la vía)`);
  }

  // Todo `for...of` materializa un iterador por ejecución — también sobre
  // arrays planos (`for (const arm of w.arms)`), que la regla anterior
  // (solo Map/Set/destructuring) dejaba pasar en silencio. En vía caliente
  // solo vale `for` indexado o `forEach` ligado. Las vías frías
  // (`setTrack`, `ensureAround`, `refreshAll`, constructores, builders)
  // quedan fuera por construcción: el alcance del análisis ES la lista de
  // permitidos (solo se escanean los cuerpos de `REGIONS`).
  const forOfRe = /\bfor\s*\([^;]*?\bof\b[^)]*\)/g;
  while ((m = forOfRe.exec(body)) !== null) {
    failures.push(`${at(m.index)}: 'for...of' materializa un iterador por frame (usa for indexado o forEach ligado)`);
  }

  const mutRe = /\.(push|shift|splice|unshift)\s*\(/g;
  while ((m = mutRe.exec(body)) !== null) {
    failures.push(`${at(m.index)}: '.${m[1]}(' redimensiona por frame (anillo/búfer fijo en su lugar)`);
  }

  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '[') {
      const p = body[i - 1] ?? ';';
      if (!/[A-Za-z0-9_$\]).?!'`]/.test(p)) {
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
  const paint = extractBody(race, /^ {2}private paint\(/m, 'RaceDirector.paint');
  const update = extractBody(race, /^ {2}update\(/m, 'RaceDirector.update');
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
      const allowedHits: string[] = [];
      const problems = checkBody(body, startLine, r.method, label, allowedHits);
      if (problems.length === 0) {
        const lines = body.split('\n').length;
        const extra = allowedHits.length > 0 ? `; exenciones frías: ${allowedHits.join('; ')}` : '';
        report(`scan Layer A: ${label}`, true, `${lines} líneas sin sintaxis de asignación${extra}`);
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
