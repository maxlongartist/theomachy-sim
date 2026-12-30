import {
  createRun, stepRun, chooseUpgrade, autoInput, spendStat,
  recordTranscript, validateTranscript, commitState, SIM_VERSION, REPLAY_LIMITS, STATS,
} from '../src/index.js';
import type { RunTicket, ReplayTranscriptV1 } from '../src/index.js';

// Finding D2 required a canonical replay protocol. These tests check that a
// transcript round-trips, and that every tampering route the audit listed is
// REJECTED rather than silently accepted.
const checks: [string, boolean][] = [];
const log: string[] = [];
const ck = (n: string, p: boolean) => checks.push([n, p]);

const NOW = 1_800_000_000_000;
function ticket(over: Partial<RunTicket> = {}): RunTicket {
  return Object.assign({
    runId: 'run-001',
    seed: 0x51a7e,
    simVersion: SIM_VERSION,
    character: 2,
    stage: 0,
    mode: 'campaign' as const,
    startStatPoints: 0,
    startArmLevel: 1,
    itemBonus: {},
    itemStartArm: -1,
    issuedAt: NOW - 1000,
    expiresAt: NOW + 60_000,
  }, over);
}

function boundedSpend(run: ReturnType<typeof createRun>, preferred = 'might'): string[] {
  const order = [preferred, ...STATS.map((s) => s.id).filter((id) => id !== preferred)];
  const ranks: Record<string, number> = { ...run.player.alloc };
  const spend: string[] = [];
  for (let left = run.player.statPoints; left > 0; left--) {
    const id = order.find((candidate) => {
      const def = STATS.find((s) => s.id === candidate);
      return def !== undefined && (ranks[candidate] || 0) < def.max;
    });
    if (id === undefined) break;
    spend.push(id);
    ranks[id] = (ranks[id] || 0) + 1;
  }
  return spend;
}

// A short run so the test is fast: force a quick death by pinning HP.
const policy = {
  // A policy may ONLY choose an input frame. Reaching in and setting hp (or any
  // other state) is not reproducible from the transcript, and the validator
  // correctly refuses such a run - verified while writing this test.
  input: (run: ReturnType<typeof createRun>) => autoInput(run),
  // IMPORTANT: a policy must NOT mutate the run. The recorder applies the
  // recorded spend itself, so spending here as well would double-apply and the
  // transcript would not replay. Decide from state, change nothing.
  decide: (run: ReturnType<typeof createRun>) => ({ spend: boundedSpend(run), pick: 0 }),
};

const t0 = ticket();
const transcript = recordTranscript(t0, policy);
log.push('recorded ' + transcript.actions.length + ' actions, terminal ticks ' +
  transcript.claimed.ticks + ', score ' + transcript.claimed.score +
  ', kills ' + transcript.claimed.kills);
ck('the recorder produced a terminal transcript',
  transcript.claimed.ticks > 0 && transcript.actions.length > 0);

// Rerolls are first-class replay actions. Insert one immediately before the
// first real draft decision and validate the deterministic prefix.
const firstDecision = transcript.actions.findIndex((a) => a.k === 1);
ck('the transcript reaches a level-up decision', firstDecision >= 0);
if (firstDecision >= 0) {
  const rerolled: ReplayTranscriptV1 = structuredClone(transcript);
  const decision = rerolled.actions[firstDecision];
  rerolled.actions.splice(firstDecision, 0, { t: decision.t, k: 2 });
  rerolled.actions = rerolled.actions.slice(0, firstDecision + 2);
  const rerolledOut = validateTranscript(rerolled, NOW, { requireTerminal: false, checkDigest: false });
  ck('a legal draft reroll replays successfully', rerolledOut.ok === true);
}

// ---- the honest case passes and the claims match
const good = validateTranscript(transcript, NOW);
ck('an honest transcript validates', good.ok === true);
ck('the validator reproduces the claimed score', good.ok === true && good.claimsMatch === true);
if (good.ok) {
  log.push('validated: phase ' + good.result.phase + ', score ' + good.result.score +
    ', kills ' + good.result.kills + ', digest ' + good.result.stateDigest.slice(0, 20) + '...');
  ck('the validator returns a title-usable result',
    good.result.stateDigest.length === 64 && good.result.runId === 'run-001');
}

// ---- the validator DERIVES; it never trusts a client claim
const inflated: ReplayTranscriptV1 = structuredClone(transcript);
inflated.claimed.score = transcript.claimed.score + 999999;
inflated.claimed.kills = transcript.claimed.kills + 99999;
const inflatedOut = validateTranscript(inflated, NOW);
ck('an inflated claim is flagged, not believed',
  inflatedOut.ok === true && inflatedOut.claimsMatch === false);
if (inflatedOut.ok) {
  ck('the derived score ignores the client claim', inflatedOut.result.score !== inflated.claimed.score);
  ck('the mismatch names the tampered fields',
    inflatedOut.mismatch.indexOf('score') >= 0 && inflatedOut.mismatch.indexOf('kills') >= 0);
  log.push('inflated claims -> derived score ' + inflatedOut.result.score +
    ' while client claimed ' + inflated.claimed.score + '  (mismatch: ' + inflatedOut.mismatch.join(',') + ')');
}

// ---- a forged state digest is caught
const forgedDigest: ReplayTranscriptV1 = structuredClone(transcript);
forgedDigest.claimed.stateDigest = '00'.repeat(32);
const fd = validateTranscript(forgedDigest, NOW);
ck('a forged state digest is flagged', fd.ok === true && fd.claimsMatch === false);

// ---- tamper cases, all must be REJECTED
type Case = { name: string; mutate: (t: ReplayTranscriptV1) => void };
const cases: Case[] = [
  { name: 'expired ticket', mutate: (t) => { t.ticket.expiresAt = NOW - 1; } },
  { name: 'ticket from the future', mutate: (t) => { t.ticket.issuedAt = NOW + 1000; } },
  { name: 'missing runId', mutate: (t) => { delete (t.ticket as Partial<RunTicket>).runId; } },
  { name: 'empty runId', mutate: (t) => { t.ticket.runId = ''; } },
  { name: 'whitespace runId', mutate: (t) => { t.ticket.runId = '   '; } },
  { name: 'non-string runId', mutate: (t) => {
      (t.ticket as unknown as { runId: number }).runId = 42; } },
  { name: 'sim version mismatch', mutate: (t) => { t.ticket.simVersion = SIM_VERSION + 1; } },
  { name: 'bad transcript version', mutate: (t) => { (t as unknown as { v: number }).v = 2; } },
  { name: 'non-uint32 seed', mutate: (t) => { t.ticket.seed = -1; } },
  { name: 'extra action appended', mutate: (t) => {
      t.actions.push({ t: t.claimed.ticks + 10, k: 0, mx: 0, my: 0, dash: 0 }); } },
  { name: 'out-of-order actions', mutate: (t) => {
      const a = t.actions[0]; a.t = 99999; } },
  { name: 'removed frame (tick gap)', mutate: (t) => {
      for (let i = 0; i < t.actions.length; i++) {
        if (t.actions[i].k === 0) { t.actions.splice(i, 1); break; }
      }
    } },
  { name: 'input axis out of range', mutate: (t) => {
      for (const a of t.actions) if (a.k === 0) { a.mx = 7; break; } } },
  { name: 'illegal stat spend', mutate: (t) => {
      t.actions.unshift({ t: 0, k: 1, spend: ['might'], pick: 0 }); } },
  { name: 'prototype-key stat spend', mutate: (t) => {
      for (const a of t.actions) if (a.k === 1) { a.spend = ['__proto__']; break; } } },
  { name: 'constructor stat spend', mutate: (t) => {
      for (const a of t.actions) if (a.k === 1) { a.spend = ['constructor']; break; } } },
  { name: 'decision outside a level-up', mutate: (t) => {
      t.actions.push({ t: 0, k: 1, spend: [], pick: 0 }); } },
  { name: 'reroll outside a level-up', mutate: (t) => {
      t.actions.unshift({ t: 0, k: 2 }); } },
  { name: 'oversized payload', mutate: (t) => {
      t.actions.push({ t: 0, k: 1, spend: new Array(100).fill('might'), pick: 0 }); } },
  // ---- ticket field bounds: ticketToRun indexes content tables with these,
  // so an out-of-range value would crash or corrupt the replay.
  { name: 'character index out of range', mutate: (t) => { t.ticket.character = 99; } },
  { name: 'character index below -1', mutate: (t) => { t.ticket.character = -5; } },
  { name: 'stage index out of range', mutate: (t) => { t.ticket.stage = 99; } },
  { name: 'itemStartArm index out of range', mutate: (t) => { t.ticket.itemStartArm = 99; } },
  { name: 'itemStartArm below -1', mutate: (t) => { t.ticket.itemStartArm = -2; } },
  { name: 'startStatPoints above the spend cap', mutate: (t) => {
      t.ticket.startStatPoints = REPLAY_LIMITS.maxSpendTotal + 1; } },
  { name: 'startArmLevel above the content max', mutate: (t) => { t.ticket.startArmLevel = 9; } },
  { name: 'startArmLevel below zero', mutate: (t) => { t.ticket.startArmLevel = -1; } },
  { name: 'itemBonus value out of range', mutate: (t) => { t.ticket.itemBonus = { might: 999999 }; } },
  { name: 'itemBonus deep negative', mutate: (t) => { t.ticket.itemBonus = { speed: -9999 }; } },
  { name: 'itemBonus unknown stat', mutate: (t) => {
      t.ticket.itemBonus = { 'not-a-stat': 10 } as unknown as RunTicket['itemBonus']; } },
  // ---- malformed actions must be REJECTED, never thrown on. The payload
  // pre-pass reads a.spend.length, so an action of unknown kind or a decision
  // without a spend array used to crash the validator with a TypeError.
  { name: 'unknown action kind', mutate: (t) => {
      t.actions.push({ t: 0, k: 3 } as unknown as ReplayTranscriptV1['actions'][number]); } },
  { name: 'decision without a spend array', mutate: (t) => {
      t.actions.push({ t: 0, k: 1, pick: 0 } as unknown as ReplayTranscriptV1['actions'][number]); } },
  { name: 'non-string stat spend', mutate: (t) => {
      for (const a of t.actions) if (a.k === 1) {
        a.spend = [JSON.parse('{"toString":null}') as unknown as string];
        break;
      }
    } },
  { name: 'non-integer action tick', mutate: (t) => { t.actions[0].t = 0.5; } },
  { name: 'non-integer draft pick', mutate: (t) => {
      for (const a of t.actions) if (a.k === 1) { a.pick = 0.5; break; } } },
  { name: 'non-finite input axis', mutate: (t) => {
      for (const a of t.actions) if (a.k === 0) { a.mx = NaN; break; } } },
  { name: 'string input axis', mutate: (t) => {
      for (const a of t.actions) if (a.k === 0) { (a as unknown as { mx: string }).mx = '0.5'; break; } } },
];
let rejected = 0;
for (const c of cases) {
  const clone: ReplayTranscriptV1 = structuredClone(transcript);
  c.mutate(clone);
  const out = validateTranscript(clone, NOW);
  if (out.ok === false) { rejected++; log.push('   rejected: ' + c.name + '  (' + out.reason + ')'); }
  else log.push('   ACCEPTED (bad): ' + c.name);
}
ck('every tamper case is rejected', rejected === cases.length);
log.push('tamper cases rejected: ' + rejected + '/' + cases.length);

// Malformed input must produce {ok:false}, never an exception: a throwing
// validator is a denial of service at the payout boundary.
let threw = false;
try {
  for (const c of cases) {
    const clone: ReplayTranscriptV1 = structuredClone(transcript);
    c.mutate(clone);
    validateTranscript(clone, NOW);
  }
} catch (err) {
  threw = true;
  log.push('   THREW (bad): ' + String(err));
}
ck('the validator never throws on malformed input', threw === false);

// Top-level shapes can be malformed too; they must return {ok:false}, never throw.
const malformedTopLevel: unknown[] = [
  null,
  {},
  Object.assign(structuredClone(transcript), { actions: 'nope' }),
  Object.assign(structuredClone(transcript), { claimed: null }),
];
let malformedOk = true;
for (const bad of malformedTopLevel) {
  try {
    const out = validateTranscript(bad as ReplayTranscriptV1, NOW);
    if (out.ok !== false) malformedOk = false;
  } catch {
    malformedOk = false;
  }
}
ck('malformed transcript shapes return {ok:false} without throwing', malformedOk);
ck('a non-finite reference clock is rejected', validateTranscript(transcript, NaN).ok === false);

// ---- an unfinished transcript is refused unless explicitly allowed
const shortTicket = ticket({ runId: 'run-002' });
const partial = recordTranscript(shortTicket, {
  input: (run) => autoInput(run),
  decide: (run) => ({ spend: boundedSpend(run), pick: 0 }),
});
// truncate so the run cannot reach a terminal state
const truncated: ReplayTranscriptV1 = structuredClone(partial);
truncated.actions = truncated.actions.slice(0, 600);
truncated.claimed.ticks = 0;
const strict = validateTranscript(truncated, NOW);
ck('an unfinished transcript is refused by default', strict.ok === false);
const lenient = validateTranscript(truncated, NOW, { requireTerminal: false, checkDigest: false });
ck('and accepted when the caller opts out', lenient.ok === true);
if (lenient.ok) log.push('unfinished transcript allowed only with requireTerminal:false; derived ticks ' + lenient.result.ticks);

// ---- determinism through the protocol: validate twice, same digest
const again = validateTranscript(transcript, NOW);
ck('validating twice yields the same digest',
  good.ok === true && again.ok === true && good.result.stateDigest === again.result.stateDigest);
ck('replaying to a different seed yields a different digest',
  good.ok === true && commitState(createRun(1, 0, 2, 0)) !== good.result.stateDigest);

// ---- limits are declared and sane
ck('limits are bounded', REPLAY_LIMITS.maxTicks > 0 &&
  REPLAY_LIMITS.maxActions > REPLAY_LIMITS.maxTicks &&
  REPLAY_LIMITS.maxPayloadBytes > 0);
log.push('limits: ' + REPLAY_LIMITS.maxTicks + ' ticks, ' + REPLAY_LIMITS.maxActions +
  ' actions, ' + (REPLAY_LIMITS.maxPayloadBytes / 1024) + ' KiB');

let ok = true;
for (const c of checks) if (c[1] === false) ok = false;
for (const l of log) process.stdout.write('  ' + l + '\n');
process.stdout.write('\n' + checks.filter((c) => c[1]).length + '/' + checks.length + ' checks passed\n');
for (const c of checks) if (c[1] === false) process.stdout.write('  FAIL  ' + c[0] + '\n');
process.stdout.write(ok ? '\nTRANSCRIPT OK\n' : '\nTRANSCRIPT FAILED\n');
void stepRun; void chooseUpgrade;
