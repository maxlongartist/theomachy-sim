import { createRun, stepRun, chooseUpgrade, autoSpendStats, autoInput } from '../src/index.js';
import type { Run } from '../src/index.js';

// The project contract says no float may reach simulation state, because float
// rounding compounds over 12,000 ticks into different spawn counts and breaks
// server-side replay. This test walks the whole Run every checkpoint and fails
// on the first non-integer.
const checks: [string, boolean][] = [];
const log: string[] = [];
const ck = (n: string, p: boolean) => checks.push([n, p]);

const INTEGER_FIELDS = new Set(['phase', 'mode']);

function walk(node: unknown, path: string, bad: string[]): void {
  if (typeof node === 'number') {
    if (Number.isFinite(node) === false) { bad.push(path + ' = ' + String(node)); return; }
    if (Number.isSafeInteger(node) === false) bad.push(path + ' = ' + String(node));
    return;
  }
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) walk(node[i], path + '[' + i + ']', bad);
    return;
  }
  if (node === null || typeof node !== 'object') return;
  const obj = node as Record<string, unknown>;
  for (const k of Object.keys(obj)) {
    if (INTEGER_FIELDS.has(k) === false) walk(obj[k], (path ? path + '.' : '') + k, bad);
  }
}

// A full run, checked at every checkpoint. Health is topped up so the run
// reaches victory and exercises the late-game spawn paths, which is where a
// fractional accumulator would drift.
const run = createRun(0x51a7e, 0, 2, 0);
const allBad: string[] = [];
let guard = 0;
let checkpoints = 0;
while (run.phase !== 'dead' && run.phase !== 'victory' && guard < run.stageTicks + 30000) {
  guard++;
  if (run.phase === 'levelup') { autoSpendStats(run); chooseUpgrade(run, 0); continue; }
  run.player.hp = run.player.maxHp;
  stepRun(run, autoInput(run));
  if (run.tick % 600 === 0) {
    checkpoints++;
    const bad: string[] = [];
    walk(run, '', bad);
    if (bad.length > 0 && allBad.length < 12) {
      for (let i = 0; i < bad.length && allBad.length < 12; i++) allBad.push('t' + run.tick + ' ' + bad[i]);
    }
  }
}

ck('the run reached a terminal state', run.phase === 'victory' || run.phase === 'dead');
ck('checkpoints were inspected', checkpoints > 5);
ck('every number reaching simulation state is a safe integer', allBad.length === 0);
log.push('inspected ' + checkpoints + ' full-state checkpoints over ' +
  (run.tick / 60).toFixed(0) + 's, terminal phase ' + run.phase);
log.push('non-integer values found: ' + allBad.length);
for (let i = 0; i < allBad.length; i++) log.push('   ' + allBad[i]);

// The spawn accumulator specifically: it is the field that used to be a
// fractional carry, and the one the determinism audit flagged.
ck('the spawn accumulator is integer at rest', Number.isSafeInteger(run.spawnAccMilli));
log.push('spawnAccMilli at end = ' + run.spawnAccMilli + ' (thousandths of an enemy)');

// A deliberately sabotaged run must be caught, so the test can fail.
const sabotaged = createRun(1, 0, 2, 0);
(sabotaged as unknown as Record<string, number>).spawnAccMilli = 1.5;
const caught: string[] = [];
walk(sabotaged, '', caught);
ck('the checker detects a planted float', caught.length > 0);
log.push('planted-float probe: ' + (caught.length > 0 ? 'caught ' + caught[0] : 'MISSED'));

let ok = true;
for (const c of checks) if (c[1] === false) ok = false;
for (const l of log) process.stdout.write('  ' + l + '\n');
process.stdout.write('\n' + checks.filter((c) => c[1]).length + '/' + checks.length + ' checks passed\n');
for (const c of checks) if (c[1] === false) process.stdout.write('  FAIL  ' + c[0] + '\n');
process.stdout.write(ok ? '\nINTEGERS OK\n' : '\nINTEGERS FAILED\n');
void (null as unknown as Run);
