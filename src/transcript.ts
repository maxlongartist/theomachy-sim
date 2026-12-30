// Replay transcript protocol (finding D2).
//
// Determinism proves a run is REPRODUCIBLE. It does not define WHAT is replayed.
// InputFrame alone is insufficient: a run also depends on the seed, the character,
// the stage, the mode, the starting loadout, and every boon and stat decision the
// player made. Without a canonical transcript a validator cannot reproduce a run,
// and without that it cannot derive a reward - it can only trust the client.
//
// The governing rule: THE VALIDATOR DERIVES, IT NEVER TRUSTS. Claimed values are
// carried for UX and cross-checking only. Score, loot and payout come from the
// replayed state.

import { createRun, stepRun, chooseUpgrade, rerollDraft, spendStat } from './world.js';
import { commitState, SIM_VERSION } from './commit.js';
import { ARMS, CHARACTERS, STAGES } from './content.js';
import type { InputFrame, Phase, PlayerStats } from './types.js';

/** Hard limits, so a malformed or hostile transcript cannot exhaust the server. */
export const REPLAY_LIMITS = {
  /** 60 minutes of simulated time. */
  maxTicks: 60 * 60 * 60,
  /** One action per tick plus slack for decisions. */
  maxActions: 60 * 60 * 60 + 4096,
  maxPayloadBytes: 4 * 1024 * 1024,
  /** A single level-up may not spend more than this many points. */
  maxStatSpendPerDecision: 64,
  maxSpendTotal: 4096,
  /** A single itemBonus stat may not exceed this magnitude. Rolled relic
   * affixes top out far below it; the cap exists so a hostile ticket cannot
   * inject an absurd starting loadout. */
  maxItemBonusStat: 512,
};

/**
 * Server-issued. This is what binds a transcript to one attempt by one player,
 * and it is the reason a replayed run cannot be replayed twice.
 */
export interface RunTicket {
  runId: string;
  seed: number;
  simVersion: number;
  character: number;
  stage: number;
  mode: 'campaign' | 'endless' | 'daily';
  /** Starting progression snapshot, so the server controls the start state. */
  startStatPoints: number;
  startArmLevel: number;
  itemBonus: Partial<PlayerStats>;
  itemStartArm: number;
  /** Server clock, milliseconds. Expiry is enforced at validation time. */
  issuedAt: number;
  expiresAt: number;
  /** Bound player wallet address, if restricted at issuance. */
  player?: string;
}

/** One recorded action. `t` is the tick it belongs to. */
export type ReplayAction =
  | { t: number; k: 0; mx: number; my: number; dash: number }
  | { t: number; k: 1; spend: string[]; pick: number }
  | { t: number; k: 2 };

export interface ReplayTranscriptV1 {
  v: 1;
  ticket: RunTicket;
  actions: ReplayAction[];
  /** Client-side claims. Compared, never trusted. */
  claimed: {
    score: number;
    kills: number;
    ticks: number;
    stateDigest: string;
  };
}

export interface DerivedResult {
  seed: number;
  runId: string;
  ticks: number;
  phase: Phase;
  score: number;
  kills: number;
  level: number;
  obolGathered: number;
  securedLoot: string[];
  bossesKilled: number;
  stateDigest: string;
}

export type ReplayOutcome =
  | { ok: true; result: DerivedResult; claimsMatch: boolean; mismatch: string[] }
  | { ok: false; reason: string };

function fail(reason: string): ReplayOutcome {
  return { ok: false, reason };
}

function ticketToRun(ticket: RunTicket) {
  // A daily trial is a campaign run with a server-chosen seed and no loadout,
  // so it maps onto campaign mechanics rather than being its own mode.
  const mode = ticket.mode === 'endless' ? 'endless' : 'campaign';
  return createRun(
    ticket.seed, 0, ticket.character, ticket.stage,
    ticket.itemBonus, ticket.itemStartArm, mode,
    ticket.startStatPoints, ticket.startArmLevel,
  );
}

/**
 * Bounds-check the loadout fields of a ticket. ticketToRun indexes content
 * tables with these, so a hostile value would crash or corrupt the replay;
 * the validator must reject BEFORE createRun is ever called.
 */
const PLAYER_STAT_KEYS = new Set([
  'might', 'area', 'cooldown', 'speed', 'armor', 'regen', 'greed', 'luck',
  'magnet', 'maxhp', 'projAdd', 'duration', 'dashCharges', 'aegis',
  'crit', 'critDmg',
]);

function validateTicket(ticket: RunTicket): string | null {
  if (typeof ticket.runId !== 'string' || ticket.runId.trim().length === 0) {
    return 'runId must be a non-empty string';
  }
  if (ticket.mode !== 'campaign' && ticket.mode !== 'endless' && ticket.mode !== 'daily') {
    return 'unknown run mode';
  }
  if (!Number.isInteger(ticket.character) || ticket.character < -1 || ticket.character >= CHARACTERS.length) {
    return 'character index out of range';
  }
  if (!Number.isInteger(ticket.stage) || ticket.stage < 0 || ticket.stage >= STAGES.length) {
    return 'stage index out of range';
  }
  if (!Number.isInteger(ticket.itemStartArm) || ticket.itemStartArm < -1 || ticket.itemStartArm >= ARMS.length) {
    return 'itemStartArm index out of range';
  }
  if (!Number.isInteger(ticket.startStatPoints) || ticket.startStatPoints < 0 ||
      ticket.startStatPoints > REPLAY_LIMITS.maxSpendTotal) {
    return 'startStatPoints out of range';
  }
  // createRun clamps the arm level into [1, 8]; accept only what the content
  // actually supports so a ticket cannot smuggle in a clamped-away value.
  // Level 0 is the legacy "no item arm level" value and clamps to 1.
  if (!Number.isInteger(ticket.startArmLevel) || ticket.startArmLevel < 0 || ticket.startArmLevel > 8) {
    return 'startArmLevel out of range';
  }
  const bonus = ticket.itemBonus;
  if (bonus === null || typeof bonus !== 'object' || Array.isArray(bonus)) {
    return 'itemBonus must be a stat map';
  }
  for (const k in bonus as Record<string, unknown>) {
    if (!PLAYER_STAT_KEYS.has(k)) return 'itemBonus has unknown stat "' + k + '"';
    const v = (bonus as Record<string, unknown>)[k];
    if (!Number.isInteger(v) || Math.abs(v as number) > REPLAY_LIMITS.maxItemBonusStat) {
      return 'itemBonus stat "' + k + '" out of range';
    }
  }
  if (!Number.isInteger(ticket.issuedAt) || !Number.isInteger(ticket.expiresAt)) {
    return 'ticket timestamps must be integers';
  }
  return null;
}

/**
 * Replay a transcript and derive the result. This is the only function that
 * should ever be allowed to authorize a payout.
 */
export function validateTranscript(
  transcript: ReplayTranscriptV1,
  now: number,
  opts: { requireTerminal?: boolean; checkDigest?: boolean } = {},
): ReplayOutcome {
  const requireTerminal = opts.requireTerminal === undefined ? true : opts.requireTerminal;
  const checkDigest = opts.checkDigest === undefined ? true : opts.checkDigest;

  if (transcript === null || typeof transcript !== 'object') return fail('missing transcript');
  if (transcript.v !== 1) return fail('unsupported transcript version');
  if (!Number.isFinite(now)) return fail('invalid reference clock');
  const ticket = transcript.ticket;
  if (ticket === null || typeof ticket !== 'object' || Array.isArray(ticket)) return fail('missing run ticket');
  const ticketErr = validateTicket(ticket);
  if (ticketErr !== null) return fail(ticketErr);
  if (ticket.simVersion !== SIM_VERSION) {
    return fail('sim version mismatch: transcript ' + ticket.simVersion +
      ', this build ' + SIM_VERSION);
  }
  if (now > ticket.expiresAt) return fail('run ticket expired');
  if (ticket.issuedAt > now) return fail('run ticket is not yet valid');
  if (ticket.seed !== (ticket.seed >>> 0)) return fail('seed must be a uint32');
  if (!Array.isArray(transcript.actions)) return fail('actions must be an array');
  if (transcript.actions.length > REPLAY_LIMITS.maxActions) return fail('too many actions');

  let payloadBytes = 0;
  for (let i = 0; i < transcript.actions.length; i++) {
    const a = transcript.actions[i];
    // Validate the action shape BEFORE touching any field. The ternary used
    // to read a.spend.length for unknown kinds, crashing on malformed input.
    if (a === null || typeof a !== 'object') return fail('malformed action at index ' + i);
    if (a.k !== 0 && a.k !== 1 && a.k !== 2) return fail('unknown action kind at index ' + i);
    if (!Number.isInteger(a.t) || a.t < 0) return fail('non-integer action tick at index ' + i);
    if (a.k === 0) {
      payloadBytes += 4;
      // NaN and non-numeric values pass range comparisons silently, so check
      // the type and finiteness before the bounds.
      if (typeof a.mx !== 'number' || !Number.isFinite(a.mx)) return fail('input axis must be a finite number');
      if (typeof a.my !== 'number' || !Number.isFinite(a.my)) return fail('input axis must be a finite number');
      if (a.mx < -1 || a.mx > 1 || a.my < -1 || a.my > 1) return fail('input axis out of range');
      if (a.dash !== 0 && a.dash !== 1) return fail('dash must be 0 or 1');
    } else if (a.k === 1) {
      if (!Array.isArray(a.spend)) return fail('decision without a spend array at index ' + i);
      for (let s = 0; s < a.spend.length; s++) {
        if (typeof a.spend[s] !== 'string') {
          return fail('non-string stat spend at index ' + i);
        }
      }
      if (!Number.isInteger(a.pick)) return fail('non-integer draft pick at index ' + i);
      payloadBytes += 32 + a.spend.length * 8;
    } else {
      payloadBytes += 4;
    }
  }
  if (payloadBytes > REPLAY_LIMITS.maxPayloadBytes) return fail('transcript too large');

  const run = ticketToRun(ticket);
  let lastTick = -1;
  let totalSpent = 0;
  let finished = false;

  for (let i = 0; i < transcript.actions.length; i++) {
    const a = transcript.actions[i];
    if (finished) return fail('action after the run had already ended at index ' + i);
    if (a.t < lastTick) return fail('actions are out of order at index ' + i);
    lastTick = a.t;

    if (a.k === 0) {
      // exactly one frame per tick, and never during a decision
      if (run.phase !== 'running' && run.phase !== 'reaper') {
        return fail('frame submitted while the run was not running at index ' + i);
      }
      if (a.t !== run.tick) {
        return fail('frame tick mismatch: expected ' + run.tick + ', got ' + a.t);
      }
      const input: InputFrame = {
        mx: a.mx, my: a.my, dash: a.dash === 1,
      };
      stepRun(run, input);
      continue;
    }

    if (a.k === 2) {
      if (run.phase !== 'levelup') return fail('reroll submitted outside a level-up at index ' + i);
      if (a.t !== run.tick) return fail('reroll tick mismatch at index ' + i);
      if (rerollDraft(run) === false) return fail('no draft rerolls remaining at index ' + i);
      continue;
    }

    // decision
    if (run.phase !== 'levelup') return fail('decision submitted outside a level-up at index ' + i);
    if (a.t !== run.tick) return fail('decision tick mismatch at index ' + i);
    if (a.spend.length > REPLAY_LIMITS.maxStatSpendPerDecision) {
      return fail('too many stat points in one decision');
    }
    totalSpent += a.spend.length;
    if (totalSpent > REPLAY_LIMITS.maxSpendTotal) return fail('too many stat points overall');
    for (let s = 0; s < a.spend.length; s++) {
      if (spendStat(run, a.spend[s]) === false) {
        return fail('illegal stat spend "' + a.spend[s] + '" at index ' + i);
      }
    }
    if (!Number.isInteger(a.pick) || a.pick < 0 || a.pick >= run.draft.length) {
      return fail('draft pick out of range at index ' + i);
    }
    chooseUpgrade(run, a.pick);

    if (run.tick > REPLAY_LIMITS.maxTicks) return fail('run exceeded the tick limit');
    // chooseUpgrade can end the run, so re-read the phase from the run object
    // rather than relying on a binding TypeScript has already narrowed.
    const afterPick = run.phase as string;
    if (afterPick === 'dead' || afterPick === 'victory') finished = true;
    continue;
  }

  if (run.tick > REPLAY_LIMITS.maxTicks) return fail('run exceeded the tick limit');
  if (requireTerminal && run.phase !== 'dead' && run.phase !== 'victory') {
    return fail('transcript did not reach a terminal state (phase ' + run.phase + ')');
  }

  const digest = commitState(run);
  const result: DerivedResult = {
    seed: run.seed,
    runId: ticket.runId,
    ticks: run.tick,
    phase: run.phase,
    score: run.score,
    kills: run.player.kills,
    level: run.player.level,
    obolGathered: run.obolGathered,
    securedLoot: run.securedLoot.slice(),
    bossesKilled: run.bossesKilled,
    stateDigest: digest,
  };

  // Claims are compared for telemetry and for flagging, never used as input.
  const claimed = transcript.claimed;
  if (claimed === null || typeof claimed !== 'object' || Array.isArray(claimed)) {
    return fail('missing claimed summary');
  }
  const mismatch: string[] = [];
  if (claimed.score !== result.score) mismatch.push('score');
  if (claimed.kills !== result.kills) mismatch.push('kills');
  if (claimed.ticks !== result.ticks) mismatch.push('ticks');
  if (checkDigest && claimed.stateDigest !== digest) mismatch.push('stateDigest');

  return { ok: true, result, claimsMatch: mismatch.length === 0, mismatch };
}

/**
 * Record a transcript from a live run. Supplied a policy, so tests and the client
 * share one recorder and there is no second implementation to drift.
 */
export interface RecordPolicy {
  input: (run: ReturnType<typeof createRun>) => InputFrame;
  /** Which stat points to spend on this level-up, and which draft card to take. */
  decide: (run: ReturnType<typeof createRun>, index: number) => { spend: string[]; pick: number };
}

export function recordTranscript(
  ticket: RunTicket,
  policy: RecordPolicy,
): ReplayTranscriptV1 {
  const run = ticketToRun(ticket);
  const actions: ReplayAction[] = [];
  let guard = 0;
  let decisions = 0;

  while (run.phase !== 'dead' && run.phase !== 'victory' && guard < REPLAY_LIMITS.maxTicks) {
    guard++;
    if (run.phase === 'levelup') {
      let choice = { spend: [] as string[], pick: 0 };
      while ((run.phase as Phase) === 'levelup') {
        choice = policy.decide(run, decisions);
        decisions++;
        actions.push({ t: run.tick, k: 1, spend: choice.spend, pick: choice.pick });
        for (let i = 0; i < choice.spend.length; i++) spendStat(run, choice.spend[i]);
        chooseUpgrade(run, choice.pick);
      }
      continue;
    }
    const input = policy.input(run);
    actions.push({ t: run.tick, k: 0, mx: input.mx, my: input.my, dash: input.dash ? 1 : 0 });
    stepRun(run, input);
  }

  return {
    v: 1,
    ticket,
    actions,
    claimed: {
      score: run.score,
      kills: run.player.kills,
      ticks: run.tick,
      stateDigest: commitState(run),
    },
  };
}
