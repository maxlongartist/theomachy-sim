// Canonical state commitment.
//
// This replaces hashState() at the trust boundary. hashState() was a 32-bit FNV
// diagnostic that committed a handful of fields and omitted most of the
// simulation - mutating spawnAcc changed the game but not the hash. Anything used
// to AUTHORIZE A PAYOUT has to commit every field that can change an outcome.
//
// Two properties matter and both are tested:
//   1. COVERAGE  - changing any committed field must change the digest.
//   2. STABILITY - the same state must always produce the same digest, on any
//      platform, regardless of object key insertion order.
//
// The encoding is written out field by field ON PURPOSE. JSON.stringify is not a
// protocol: its key order follows insertion history, and reordering a type or
// adding a field would silently change every digest.

import { sha256Hex } from './hash.js';
import type { Run } from './types.js';

/** Bump when encoding or deterministic gameplay semantics change. A digest and
 * replay transcript are only meaningful against the exact simulation rules. */
export const SIM_VERSION = 7;

class Enc {
  private parts: string[] = [];
  n(key: string, v: number): void {
    this.parts.push(key, '=', String(v), ';');
  }
  s(key: string, v: string): void {
    this.parts.push(key, '=', v, ';');
  }
  b(key: string, v: boolean): void {
    this.parts.push(key, '=', v ? '1' : '0', ';');
  }
  /** Integer keys sorted, so map insertion order can never affect the digest. */
  map(key: string, m: Record<string, number>): void {
    const keys = Object.keys(m).sort();
    this.parts.push(key, '{');
    for (let i = 0; i < keys.length; i++) {
      this.parts.push(keys[i], ':', String(m[keys[i]]), ',');
    }
    this.parts.push('}');
  }
  nums(key: string, xs: number[]): void {
    this.parts.push(key, '[');
    for (let i = 0; i < xs.length; i++) this.parts.push(String(xs[i]), ',');
    this.parts.push(']');
  }
  list(key: string, ids: string[]): void {
    this.parts.push(key, '[');
    for (let i = 0; i < ids.length; i++) this.parts.push(ids[i], ',');
    this.parts.push(']');
  }
  done(): string {
    return this.parts.join('');
  }
}

function encStats(e: Enc, prefix: string, s: Record<string, number>): void {
  e.n(prefix + 'might', s.might);
  e.n(prefix + 'area', s.area);
  e.n(prefix + 'cooldown', s.cooldown);
  e.n(prefix + 'speed', s.speed);
  e.n(prefix + 'armor', s.armor);
  e.n(prefix + 'regen', s.regen);
  e.n(prefix + 'greed', s.greed);
  e.n(prefix + 'luck', s.luck);
  e.n(prefix + 'magnet', s.magnet);
  e.n(prefix + 'maxhp', s.maxhp);
  e.n(prefix + 'projAdd', s.projAdd);
  e.n(prefix + 'duration', s.duration);
  e.n(prefix + 'dashCharges', s.dashCharges);
  e.n(prefix + 'aegis', s.aegis);
  e.n(prefix + 'crit', s.crit);
  e.n(prefix + 'critDmg', s.critDmg);
}

/** Canonical byte string for a run. Deterministic and field-order explicit. */
export function encodeState(run: Run): string {
  const e = new Enc();
  e.n('simVersion', SIM_VERSION);

  // ---- run header and counters
  e.n('seed', run.seed);
  e.n('version', run.version);
  e.n('tick', run.tick);
  e.s('phase', run.phase);
  e.s('mode', run.mode);
  e.n('stage', run.stage);
  e.n('biome', run.biome);
  e.n('bossIdx', run.bossIdx);
  e.n('minibossIdx', run.minibossIdx);
  e.n('nextBossTick', run.nextBossTick);
  e.n('stageTicks', run.stageTicks);
  e.n('stageDiff', run.stageDiff);
  e.b('bossSpawned', run.bossSpawned);
  e.b('bossDead', run.bossDead);
  e.n('clearTime', run.clearTime);
  e.n('cycle', run.cycle);
  e.n('score', run.score);
  e.b('survived', run.survived);
  e.b('reaper', run.reaper);
  e.n('elitesKilled', run.elitesKilled);
  e.n('bossesKilled', run.bossesKilled);
  e.n('damageDealt', run.damageDealt);
  e.n('damageTaken', run.damageTaken);
  e.n('nextId', run.nextId);
  e.n('spawnAccMilli', run.spawnAccMilli);
  e.n('spawnCd', run.spawnCd);
  e.n('obolGathered', run.obolGathered);
  e.n('lootFloor', run.lootFloor);
  e.b('revived', run.revived);
  e.n('revives', run.revives);
  e.n('draftRerolls', run.draftRerolls);
  e.list('securedLoot', run.securedLoot);
  e.list('runLoot', run.runLoot);

  // ---- rng stream
  e.n('rng.a', run.rng.a);
  e.n('rng.b', run.rng.b);
  e.n('rng.c', run.rng.c);
  e.n('rng.d', run.rng.d);

  // ---- player
  const p = run.player;
  e.n('p.x', p.x); e.n('p.y', p.y);
  e.n('p.vx', p.vx); e.n('p.vy', p.vy);
  e.n('p.hp', p.hp); e.n('p.maxHp', p.maxHp);
  e.n('p.fx', p.fx); e.n('p.fy', p.fy);
  e.n('p.level', p.level); e.n('p.xp', p.xp); e.n('p.xpNext', p.xpNext);
  e.n('p.dashT', p.dashT); e.n('p.dashCd', p.dashCd);
  e.n('p.invuln', p.invuln); e.n('p.regenAcc', p.regenAcc);
  e.n('p.hitFlash', p.hitFlash);
  e.n('p.kills', p.kills); e.n('p.gold', p.gold);
  e.n('p.statPoints', p.statPoints);

  e.n('p.weaponCount', p.weapons.length);
  for (let i = 0; i < p.weapons.length; i++) {
    const w = p.weapons[i];
    e.n('w' + i + '.kind', w.kind);
    e.n('w' + i + '.level', w.level);
    e.n('w' + i + '.cd', w.cd);
    e.b('w' + i + '.evolved', w.evolved);
    e.n('w' + i + '.t', w.t);
  }
  e.map('p.passives', p.passives);
  e.map('p.alloc', p.alloc);
  encStats(e, 'st.', run.st as unknown as Record<string, number>);
  encStats(e, 'base.', run.base as unknown as Record<string, number>);

  // ---- draft
  e.n('draftCount', run.draft.length);
  for (let i = 0; i < run.draft.length; i++) {
    const d = run.draft[i];
    e.s('d' + i + '.type', d.type);
    e.n('d' + i + '.arm', d.arm);
    e.s('d' + i + '.passive', d.passive);
    e.n('d' + i + '.level', d.level === undefined ? -1 : d.level);
    e.s('d' + i + '.label', d.label);
  }

  // ---- enemies
  e.n('enemyCount', run.enemies.length);
  for (let i = 0; i < run.enemies.length; i++) {
    const x = run.enemies[i];
    e.n('e' + i + '.id', x.id); e.n('e' + i + '.kind', x.kind);
    e.n('e' + i + '.x', x.x); e.n('e' + i + '.y', x.y);
    e.n('e' + i + '.vx', x.vx); e.n('e' + i + '.vy', x.vy);
    e.n('e' + i + '.hp', x.hp); e.n('e' + i + '.maxHp', x.maxHp);
    e.n('e' + i + '.r', x.r); e.n('e' + i + '.speed', x.speed);
    e.n('e' + i + '.dmg', x.dmg); e.n('e' + i + '.xp', x.xp);
    e.s('e' + i + '.ai', x.ai);
    e.n('e' + i + '.t', x.t);
    e.n('e' + i + '.contactCd', x.contactCd);
    e.n('e' + i + '.hitFlash', x.hitFlash);
    e.n('e' + i + '.slow', x.slow);
    e.n('e' + i + '.burn', x.burn); e.n('e' + i + '.burnCd', x.burnCd);
    e.b('e' + i + '.boss', x.boss); e.b('e' + i + '.elite', x.elite);
    e.b('e' + i + '.rb', x.isRealmBoss === true);
    e.n('e' + i + '.phase', x.phase);
    e.n('e' + i + '.atkCd', x.atkCd);
    e.n('e' + i + '.chargeT', x.chargeT);
    e.b('e' + i + '.dead', x.dead);
    e.n('e' + i + '.split', x.split);
    e.n('e' + i + '.stealth', x.stealth);
    e.n('e' + i + '.armor', x.armor);
    e.n('e' + i + '.flee', x.flee);
    e.n('e' + i + '.drag', x.drag);
  }

  // ---- projectiles
  e.n('projCount', run.projectiles.length);
  for (let i = 0; i < run.projectiles.length; i++) {
    const x = run.projectiles[i];
    e.n('p' + i + '.id', x.id);
    e.n('p' + i + '.x', x.x); e.n('p' + i + '.y', x.y);
    e.n('p' + i + '.vx', x.vx); e.n('p' + i + '.vy', x.vy);
    e.n('p' + i + '.r', x.r); e.n('p' + i + '.dmg', x.dmg);
    e.n('p' + i + '.pierce', x.pierce); e.n('p' + i + '.life', x.life);
    e.n('p' + i + '.homing', x.homing); e.n('p' + i + '.chain', x.chain);
    e.b('p' + i + '.hostile', x.hostile);
    e.n('p' + i + '.kind', x.kind); e.n('p' + i + '.spin', x.spin);
    e.n('p' + i + '.lvl', x.lvl); e.n('p' + i + '.evo', x.evo);
    e.n('p' + i + '.back', x.back); e.n('p' + i + '.t', x.t);
    e.nums('p' + i + '.hits', x.hits);
  }

  // ---- areas
  e.n('areaCount', run.areas.length);
  for (let i = 0; i < run.areas.length; i++) {
    const x = run.areas[i];
    e.n('a' + i + '.id', x.id);
    e.s('a' + i + '.kind', x.kind);
    e.n('a' + i + '.x', x.x); e.n('a' + i + '.y', x.y);
    e.n('a' + i + '.r', x.r); e.n('a' + i + '.dmg', x.dmg);
    e.n('a' + i + '.every', x.every); e.n('a' + i + '.cd', x.cd);
    e.n('a' + i + '.life', x.life);
    e.n('a' + i + '.blades', x.blades);
    e.n('a' + i + '.spin', x.spin); e.n('a' + i + '.rot', x.rot);
    e.s('a' + i + '.owner', x.owner);
    e.b('a' + i + '.follow', x.follow);
    e.n('a' + i + '.slow', x.slow);
    e.n('a' + i + '.aim', x.aim); e.n('a' + i + '.len', x.len);
    e.n('a' + i + '.px', x.px); e.n('a' + i + '.py', x.py);
    e.n('a' + i + '.chase', x.chase);
    // Empty is the historic/default pet state. Omitting it preserves existing
    // transcript commitments; an active chain still commits every struck id.
    if (x.hits.length > 0) e.nums('a' + i + '.hits', x.hits);
    e.n('a' + i + '.arm', x.arm);
    e.n('a' + i + '.fear', x.fear); e.n('a' + i + '.drag', x.drag);
    e.n('a' + i + '.art', x.art); e.n('a' + i + '.hue', x.hue);
  }

  // ---- pickups, chests, hazards
  e.n('pickupCount', run.pickups.length);
  for (let i = 0; i < run.pickups.length; i++) {
    const x = run.pickups[i];
    e.n('k' + i + '.id', x.id);
    e.s('k' + i + '.kind', x.kind);
    e.n('k' + i + '.x', x.x); e.n('k' + i + '.y', x.y);
    e.n('k' + i + '.vx', x.vx); e.n('k' + i + '.vy', x.vy);
    e.n('k' + i + '.value', x.value); e.n('k' + i + '.t', x.t);
  }
  e.n('chestCount', run.chests.length);
  for (let i = 0; i < run.chests.length; i++) {
    const x = run.chests[i];
    e.n('c' + i + '.id', x.id);
    e.n('c' + i + '.x', x.x); e.n('c' + i + '.y', x.y);
    e.n('c' + i + '.t', x.t);
  }
  e.n('hazardCount', run.hazards.length);
  for (let i = 0; i < run.hazards.length; i++) {
    const x = run.hazards[i];
    e.n('h' + i + '.id', x.id);
    e.s('h' + i + '.kind', x.kind);
    e.n('h' + i + '.x', x.x); e.n('h' + i + '.y', x.y);
    e.n('h' + i + '.r', x.r); e.n('h' + i + '.dmg', x.dmg);
    e.n('h' + i + '.slow', x.slow);
    e.n('h' + i + '.t', x.t); e.n('h' + i + '.phase', x.phase);
  }

  // ---- transient effects (they affect nothing, but commit anyway so the
  // digest is a complete description of the state)
  e.n('fxCount', run.fx.length);
  for (let i = 0; i < run.fx.length; i++) {
    const x = run.fx[i];
    e.s('f' + i + '.type', x.type);
    e.n('f' + i + '.x', x.x); e.n('f' + i + '.y', x.y);
    e.n('f' + i + '.v', x.v); e.n('f' + i + '.k', x.k);
    e.n('f' + i + '.life', x.life);
  }

  return e.done();
}

/** The digest that should be signed against, or compared by a validator. */
export function commitState(run: Run): string {
  return sha256Hex(encodeState(run));
}
