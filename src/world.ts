// THEOMACHY deterministic simulation core.
import {
  ARMS, armScale, MORTAL_ARM, PASSIVES, ENEMIES, ENEMY_BY_ID, SPAWN_TABLE, BOSSES, BIOMES,
  UNIONS, isFusionArm,
  CHARACTERS, STAGES,
  STATS, STAT_BY_ID, STAT_POINTS_PER_LEVEL, BASE_CRIT, BASE_CRIT_DMG, CRIT_CAP,
  ENDLESS, reviveCost, endlessCycleObol, DROP_TABLE, ABYSS_DROP_TABLE,
  RUN_TICKS, TICK_HZ,
  MAX_ENEMIES, MAX_PROJECTILES, MAX_PICKUPS, ARENA, DESPAWN_DIST, SPAWN_RING, xpForLevel,
  PACE_PCT, ENEMY_SPEED_PCT, SPAWN_BASE_MILLI, SPAWN_PER_MIN_MILLI, SPAWN_CAP_MILLI,
  SPAWN_UNIT_MILLI,
} from './content.js';
import { REAL_VALUE_ENABLED } from './release.js';
import { POS, VEC, ROT_N, isqrt, idiv, clamp, norm, rot, inArc } from './math.js';
import { rngFromSeed, rngInt, rngChance } from './rng.js';
import type { Run, InputFrame, Enemy, Area, DraftOption, PlayerStats, WeaponInst, CampaignBuild } from './types.js';

export const PLAYER_R = 11 * POS;
const MAX_ARMS = 6;
const MAX_PASSIVES = 6;
// Slightly below the fastest trash, so a horde can always close in.
/** Player walk speed, integer, derived from the PACE percentage. */
const BASE_SPEED = idiv(165 * PACE_PCT, 100);
const DASH_TICKS = 9;
export const DASH_COOLDOWN_TICKS = 54;
const DASH_MULT = 340;
const MAGNET_BASE = 300;
const PICKUP_PULL = 900;   // px/s - must exceed the dash (605) so gems never trail
export const BOSS_LEAD = 45 * 60;    // ticks between the realm boss arriving and the stage length

// ------------------------------------------------------------------ spatial grid
const GRID = 160;
const GRID_N = 64;
const cells: number[][] = new Array(GRID_N * GRID_N);
for (let i = 0; i < cells.length; i++) cells[i] = [];
const cellOf = (v: number) => clamp(idiv(v, GRID * POS), 0, GRID_N - 1);
function rebuildGrid(enemies: Enemy[]): void {
  for (let i = 0; i < cells.length; i++) if (cells[i].length) cells[i].length = 0;
  for (let i = 0; i < enemies.length; i++) {
    cells[cellOf(enemies[i].y) * GRID_N + cellOf(enemies[i].x)].push(i);
  }
}
const scratch: number[] = [];
const scratch2: number[] = [];
function nearby(x: number, y: number, out: number[], r = 1): number[] {
  out.length = 0;
  const cx = cellOf(x), cy = cellOf(y);
  for (let dy = -r; dy <= r; dy++) {
    const gy = cy + dy; if (gy < 0 || gy >= GRID_N) continue;
    for (let dx = -r; dx <= r; dx++) {
      const gx = cx + dx; if (gx < 0 || gx >= GRID_N) continue;
      const c = cells[gy * GRID_N + gx];
      for (let i = 0; i < c.length; i++) out.push(c[i]);
    }
  }
  return out;
}
function dist2(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy;
}
const FX_LIFE: Record<string, number> = {
  hit: 7, kill: 12, pickup: 9, heal: 18, dash: 10, playerhurt: 16,
  boom: 14, evade: 14, boss: 90, levelup: 45, evolve: 50, mute: 6, money: 18,
  hypurr: 24,
};

function addFx(run: Run, type: string, x: number, y: number, v = 0, k = 0): void {
  // Visual-only events remain bounded under high-area late builds. Hypurr can
  // deliberately emit forty route markers plus their hit/kill impacts, so the
  // ceiling leaves room for a complete max-level assassination sequence.
  if (run.fx.length >= 256) run.fx.shift();
  run.fx.push({ type: type as never, x, y, v, k, life: FX_LIFE[type] || 10 });
}

/** Retire expired effects. Without this the world fills with stale markers
 *  that read as un-collectable loot. */
function expireFx(run: Run): void {
  for (let i = run.fx.length - 1; i >= 0; i--) {
    run.fx[i].life--;
    if (run.fx[i].life <= 0) run.fx.splice(i, 1);
  }
}
function randPos(run: Run, dist: number): { x: number; y: number } {
  const d = rot(VEC, 0, rngInt(run.rng, ROT_N));
  return { x: run.player.x + idiv(d.x * dist, VEC), y: run.player.y + idiv(d.y * dist, VEC) };
}
function spawnPickup(run: Run, x: number, y: number, kind: 'xp' | 'heal', value: number): void {
  if (run.pickups.length >= MAX_PICKUPS) return;
  // keep drops inside the arena: enemies die outside the wall, and loot that
  // lands there can never be reached.
  const lo = PLAYER_R, hi = ARENA * POS - PLAYER_R;
  run.pickups.push({
    id: run.nextId++, kind,
    x: clamp(x, lo, hi), y: clamp(y, lo, hi),
    vx: 0, vy: 0, value, t: 0,
  });
}
function spawnChest(run: Run, x: number, y: number): void {
  run.chests.push({ id: run.nextId++, x, y, t: 0 });
  addFx(run, 'boom', x, y, 3, 0);
}

/** Roll a unique off a chest. It lands in runLoot - unsecured until a boss dies. */
function rollChestUnique(run: Run): void {
  if (rngChance(run.rng, 26 + run.cycle * 3) === false) return;
  // ABYSS exclusives are only ever found here, never on the campaign track.
  const table = run.mode === 'endless' ? DROP_TABLE.concat(ABYSS_DROP_TABLE) : DROP_TABLE;
  const pool = table.filter((id) => run.securedLoot.indexOf(id) < 0 && run.runLoot.indexOf(id) < 0);
  if (pool.length === 0) return;
  const pick = pool[rngInt(run.rng, pool.length)];
  run.runLoot.push(pick);
  // deeper cycles bias the roll upward, same as deeper stages in the campaign
  const floor = Math.min(72, run.cycle * 7);
  run.lootFloor = Math.max(run.lootFloor, floor);
  addFx(run, 'evolve', run.player.x, run.player.y, 4, 0);
}

function nearestEnemy(run: Run, x: number, y: number, maxDist: number): Enemy | null {
  let best: Enemy | null = null; let bd = maxDist * maxDist;
  for (let i = 0; i < run.enemies.length; i++) {
    const e = run.enemies[i];
    const d2 = dist2(e.x, e.y, x, y);
    if (d2 < bd) { bd = d2; best = e; }
  }
  return best;
}

export function zeroStats(): PlayerStats {
  return {
    might: 0, area: 0, cooldown: 0, speed: 0, armor: 0, regen: 0, greed: 0,
    luck: 0, magnet: 0, maxhp: 0, projAdd: 0, duration: 0, dashCharges: 1, aegis: 0,
    crit: BASE_CRIT, critDmg: 0,
  };
}

/** Apply one allocated stat point. Exported so the UI can call it. */
export function spendStat(run: Run, statId: string): boolean {
  const def = Object.hasOwn(STAT_BY_ID, statId) ? STAT_BY_ID[statId] : undefined;
  const p = run.player;
  if (def === undefined) return false;
  if (p.statPoints < 1) return false;
  if ((p.alloc[statId] || 0) >= def.max) return false;
  p.statPoints -= 1;
  p.alloc[statId] = (p.alloc[statId] || 0) + 1;
  recomputeStats(run);
  return true;
}

/** Total points invested in a stat. */
export function statInvested(run: Run, statId: string): number {
  return run.player.alloc[statId] || 0;
}

/** Crit chance as a human string, since it is stored in tenths. */
export function critPct(run: Run): string {
  return (run.st.crit / 10).toFixed(1) + '%';
}

/** Current effective value of a stat, for the UI. */
export function statValue(run: Run, statId: string): number {
  const s = run.st as unknown as Record<string, number>;
  return s[statId] === undefined ? 0 : s[statId];
}

export function recomputeStats(run: Run): void {
  const p = run.player;
  const oldDynamicMaxHp = Math.max(0, run.st.maxhp - (run.base.maxhp || 0));
  const st: PlayerStats = Object.assign(zeroStats(), run.base);
  // Allocated stat points: the primary progression axis. Each attribute
  // declares what it grants, so adding one is a content change, not a code change.
  for (let i = 0; i < STATS.length; i++) {
    const def = STATS[i];
    const ranks = p.alloc[def.id] || 0;
    if (ranks === 0) continue;
    for (let g = 0; g < def.grants.length; g++) {
      const grant = def.grants[g];
      const key = grant.stat as keyof PlayerStats;
      // 'tenths' means the amount is already expressed in the internal unit
      // (crit is stored in tenths of a percent), so it is added as-is.
      const add = grant.amount * ranks;
      const next = (((st[key] as number) || 0) + add);
      st[key] = next as never;
    }
  }

  for (let i = 0; i < PASSIVES.length; i++) {
    const def = PASSIVES[i];
    const lv = p.passives[def.id] || 0;
    if (lv === 0) continue;
    switch (def.id) {
      case 'might': st.might += lv * 12; break;
      case 'area': st.area += lv * 10; break;
      case 'cooldown': st.cooldown += lv * 7; break;
      case 'speed': st.speed += lv * 8; break;
      case 'armor': st.armor += lv; break;
      case 'regen': st.regen += lv * 35; break;
      case 'greed': st.greed += lv * 12; break;
      case 'luck': st.luck += lv * 8; break;
      case 'magnet': st.magnet += lv * 22; break;
      case 'maxhp': st.maxhp += lv * 22; break;
      case 'projcount': st.projAdd += lv; break;
      case 'duration': st.duration += lv * 12; break;
      case 'aegis': st.aegis += lv * 8; break;
    }
  }
  // Layered defensive ceilings: equipment and blessings remain valuable, but
  // no combination can erase the attrition game entirely.
  st.regen = Math.min(st.regen, MAX_REGEN_HUNDREDTHS);
  st.armor = Math.min(st.armor, MAX_PLAYER_ARMOR);
  st.aegis = Math.min(st.aegis, MAX_PLAYER_AEGIS_PCT);
  const newDynamicMaxHp = Math.max(0, st.maxhp - (run.base.maxhp || 0));
  const hpDelta = newDynamicMaxHp - oldDynamicMaxHp;
  if (hpDelta !== 0) {
    p.maxHp = Math.max(1, p.maxHp + hpDelta);
    p.hp = Math.max(1, Math.min(p.maxHp, p.hp + Math.max(0, hpDelta)));
  }
  run.st = st;
}

function damageEnemy(
  run: Run, e: Enemy, raw: number, canCrit: boolean, knock: number, kx: number, ky: number,
  forceCrit = false,
): void {
  if (e.dead) return;
  // a faded wraith is untouchable - you must wait for it to solidify
  if (e.stealth > 130 && e.ai === 'phaser') return;
  const st = run.st;
  let dmg = raw;
  let crit = false;
  const critChance = Math.min(CRIT_CAP, st.crit + idiv(st.luck, 10));
  if (forceCrit) {
    // Hypurr's identity is a slow, surgical liquidation rather than ordinary
    // pet contact. It always lands a large, visible crit without consuming RNG.
    dmg = idiv(dmg * (250 + st.critDmg), 100);
    crit = true;
  } else if (canCrit && critChance > 0 && rngInt(run.rng, 1000) < critChance) {
    dmg = idiv(dmg * (BASE_CRIT_DMG + st.critDmg), 100);
    crit = true;
  }
  dmg = Math.max(1, dmg - e.armor);
  e.hp -= dmg;
  e.hitFlash = 4;
  run.damageDealt += dmg;
  if (crit) addFx(run, 'hit', e.x, e.y, 2, dmg);
  else if ((run.tick + e.id) % 5 === 0) addFx(run, 'hit', e.x, e.y, 1, dmg);
  if (knock > 0 && e.boss === false) {
    const n = norm(kx, ky);
    e.vx += idiv(n.x * knock, VEC); e.vy += idiv(n.y * knock, VEC);
  }
  if (e.hp <= 0) killEnemy(run, e);
}

function killEnemy(run: Run, e: Enemy): void {
  if (e.dead) return;
  e.dead = true;
  const p = run.player;
  p.kills++;
  run.score += e.boss ? 5000 : e.elite ? 300 : 12;
  addFx(run, e.boss ? 'boss' : 'kill', e.x, e.y, e.boss ? 3 : e.elite ? 2 : 1, e.kind);
  if (e.split > 0 && run.enemies.length < MAX_ENEMIES - 2) {
    for (let i = 0; i < 2; i++) {
      const np = randPos(run, 4000);
      spawnEnemyAt(run, e.kind, np.x, np.y, 55, e.split - 1);
    }
  }
  // Removing repeated minibosses must not remove the early levels they paid.
  // Award more XP from ordinary campaign kills instead of forcing boss farming.
  const xpBonus = run.mode === 'campaign' ? 35 : 0;
  const xp = e.xp <= 0 ? 0 : Math.max(1, idiv(e.xp * (100 + xpBonus + run.st.greed), 100));
  if (xp > 0) spawnPickup(run, e.x, e.y, 'xp', xp);
  const healChance = e.boss ? 100 : run.mode === 'campaign' ? (e.elite ? 22 : 4) : (e.elite ? 18 : 2);
  if (rngChance(run.rng, healChance)) {
    spawnPickup(run, e.x, e.y, 'heal', e.boss ? 60 : 18);
  }
  // Obol drops straight off the corpse: every kill is progress you keep
  const roll = 1 + ((e.id * 2654435761) % 3);
  const obol = e.boss ? 200 : e.elite ? 30 : roll;
  p.gold += obol;
  run.obolGathered += obol;
  if (e.boss) {
    p.hp = Math.min(p.maxHp, p.hp + 25);
    run.bossesKilled++;
    spawnChest(run, e.x, e.y);
    if (e.kind !== 2000) {
      if (run.mode === 'campaign') {
        // Only killing the stage's REALM BOSS banks what you are carrying and clears the stage.
        // Mid-stage mini-bosses drop chests and grant XP without ending the run.
        const isRealmBoss = e.isRealmBoss === true;
        if (isRealmBoss) {
          run.bossDead = true;
          run.clearTime = run.tick;
          for (let i = 0; i < run.runLoot.length; i++) run.securedLoot.push(run.runLoot[i]);
          run.runLoot.length = 0;
          run.phase = 'victory';
        } else {
          addFx(run, 'levelup', p.x, p.y, 3, 0);
        }
      } else {
        // ENDLESS: the boss is a checkpoint. Everything found so far is banked.
        run.cycle++;
        for (let i = 0; i < run.runLoot.length; i++) run.securedLoot.push(run.runLoot[i]);
        run.runLoot.length = 0;
        run.nextBossTick = run.tick + ENDLESS.bossEvery * 60 * 60;
        run.bossSpawned = false;
        p.hp = Math.min(p.maxHp, p.hp + 40);
        addFx(run, 'levelup', p.x, p.y, 3, 0);
      }
    }
  }
  if (e.elite) {
    run.elitesKilled++;
    if (rngChance(run.rng, 22)) spawnChest(run, e.x, e.y);
  }
}

export const MAX_REGEN_HUNDREDTHS = 600; // 6 HP/s
export const MAX_PLAYER_ARMOR = 12;
export const MAX_PLAYER_AEGIS_PCT = 50;
export const MIN_INCOMING_DAMAGE_PCT = 30;

/** Realm difficulty raises lethality more slowly than durability. This keeps
 * later realms demanding without requiring the old, bugged 60x regeneration. */
export function stageDamagePct(stageDiff: number, mode: 'campaign' | 'endless' = 'campaign'): number {
  // Deeper realms already introduce harder enemy types and denser waves.
  // Their damage should rise gradually, not erase a carried campaign build.
  return 100 + idiv(Math.max(0, stageDiff - 100) * (mode === 'campaign' ? 8 : 70), 100);
}

/** Armour and Aegis can soften a hit, never delete it. At least 30% of the
 * incoming attack survives all mitigation so late threats stay meaningful. */
export function mitigatedPlayerDamage(raw: number, armor: number, aegis: number): number {
  const floor = Math.max(1, idiv(Math.max(0, raw) * MIN_INCOMING_DAMAGE_PCT + 99, 100));
  const afterArmor = Math.max(floor, raw - Math.min(MAX_PLAYER_ARMOR, Math.max(0, armor)));
  return Math.max(floor, idiv(afterArmor * (100 - Math.min(MAX_PLAYER_AEGIS_PCT, Math.max(0, aegis))) + 99, 100));
}

function hurtPlayer(run: Run, raw: number): void {
  const p = run.player;
  if (p.invuln > 0) return;
  const st = run.st;
  const dmg = mitigatedPlayerDamage(raw, st.armor, st.aegis);
  p.hp -= dmg;
  p.regenAcc = 0;
  p.invuln = 27;
  p.hitFlash = 8;
  run.damageTaken += dmg;
  addFx(run, 'playerhurt', p.x, p.y, dmg, 0);
  for (const w of p.weapons) if (ARMS[w.kind].pattern === 'reflect') w.t += dmg;
  if (p.hp <= 0) { p.hp = 0; run.phase = 'dead'; }
}

// ------------------------------------------------------------------ spawning
/** Elapsed run time in thousandths of a minute. Integer, never a float. */
function elapsedMinX1000(run: Run): number {
  return idiv(run.tick * 1000, 3600);
}

export function scaleEnemy(run: Run, kind: number): { hp: number; dmg: number } {
  const d = ENEMIES[kind];
  const m = elapsedMinX1000(run);
  // `stageDiff` MUST be applied here. Previously `idiv(run.stageDiff, 100)` truncated
  // any difficulty in [100..199] to 1, causing stages 1-4 and early endless cycles
  // to completely discard their difficulty scaling.
  //
  // Durability climbs faster than player power or late waves evaporate. Early
  // trash still dies fast, so the opening feels good.
  //   100 + 34% per minute + 6% per minute squared, all in integer per-cent.
  const timeHpPct = 100 + idiv(m * 34, 1000) + idiv(m * m * 6, 1000000);
  const timeDmgPct = 100 + idiv(m * 9, 1000);

  const hpMulPct = idiv(timeHpPct * run.stageDiff, 100);
  // Campaign damage uses the carried-build curve; Endless keeps its original
  // cycle pressure. HP still uses full stage scaling for ordinary enemies.
  const dmgMulPct = idiv(timeDmgPct * stageDamagePct(run.stageDiff, run.mode), 100);
  return { hp: idiv(d.hp * hpMulPct, 100), dmg: idiv(d.dmg * dmgMulPct, 100) };
}

/** hpMulPct is an integer percent: 100 = the enemy's base HP. */
export function spawnEnemyAt(run: Run, kind: number, x: number, y: number, hpMulPct = 100, split = -1): Enemy | null {
  if (kind < 0 || kind >= ENEMIES.length) return null;
  if (run.enemies.length >= MAX_ENEMIES) return null;
  const d = ENEMIES[kind];
  const s = scaleEnemy(run, kind);
  const hp = idiv(s.hp * hpMulPct, 100);
  const e: Enemy = {
    id: run.nextId++, kind, x, y, vx: 0, vy: 0, hp, maxHp: hp,
    r: d.r * POS, speed: d.speed, dmg: s.dmg, xp: d.xp, ai: d.ai,
    t: rngInt(run.rng, 240), contactCd: 0, hitFlash: 0, slow: 0, burn: 0, burnCd: 0,
    boss: false, elite: d.elite, phase: 0, atkCd: 120, chargeT: 0, dead: false,
    split: split >= 0 ? split : d.split, stealth: 0, armor: d.armor, flee: 0, drag: 0,
  };
  run.enemies.push(e);
  return e;
}

export function scaleBoss(stageDiff: number, bi: number, isMiniboss = false,
  mode: 'campaign' | 'endless' = 'campaign'): { hp: number; dmg: number } {
  const d = BOSSES[bi];
  if (d === undefined) return { hp: 1, dmg: 1 };
  const baseHp = isMiniboss ? idiv(d.hp * 50, 100) : d.hp;
  // Boss definitions already grow with realm depth; multiplying that growth
  // by stage difficulty again made late bosses disproportionately durable.
  const hp = mode === 'endless' ? idiv(baseHp * stageDiff, 100) : baseHp;
  const dmg = Math.max(1, idiv(d.dmg * stageDamagePct(stageDiff, mode) * (isMiniboss ? 80 : 100), 10000));
  return { hp, dmg };
}

function spawnBoss(run: Run, bi: number, isMiniboss = false): void {
  const d = BOSSES[bi];
  const s = scaleBoss(run.stageDiff, bi, isMiniboss, run.mode);
  const p = randPos(run, 620 * POS);
  const e: Enemy = {
    id: run.nextId++, kind: 1000 + bi, x: p.x, y: p.y, vx: 0, vy: 0,
    hp: s.hp, maxHp: s.hp, r: d.r * POS, speed: d.speed, dmg: s.dmg,
    xp: isMiniboss ? idiv(d.xp * 60, 100) : d.xp, ai: 'boss', t: 0, contactCd: 0, hitFlash: 0, slow: 0, burn: 0, burnCd: 0,
    boss: true, elite: true, isRealmBoss: !isMiniboss, phase: 0, atkCd: 150, chargeT: 0, dead: false,
    split: 0, stealth: 0, armor: bi + 2, flee: 0, drag: 0,
  };
  run.enemies.push(e);
  if (run.mode === 'endless' || (!isMiniboss && bi === STAGES[run.stage].boss)) {
    run.bossSpawned = true;
  }
  addFx(run, 'boss', e.x, e.y, 3, bi);
}

function pickSpawnKind(run: Run): number {
  // Each realm fields its own roster, and gate each enemy RELATIVE to its own
  // pool, so every realm opens on its own lightest units and builds from there.
  // An absolute HP threshold breaks on pools with no lightweight members
  // (Olympus is all heavies, so nothing would be legal at the start).
  const ids = run.mode === 'endless' ? ENDLESS_POOL : STAGES[run.stage].enemies;
  let minHp = Infinity, maxHp = 0;
  for (let i = 0; i < ids.length; i++) {
    const d = ENEMY_BY_ID[ids[i]];
    if (d === undefined) continue;
    if (d.hp < minHp) minHp = d.hp;
    if (d.hp > maxHp) maxHp = d.hp;
  }
  if (minHp === Infinity) { minHp = 0; maxHp = 1; }
  const span = Math.max(1, maxHp - minHp);
  // depth in per-mille: 1000 = fully open, >1000 only in the Abyss
  const depthPm = run.mode === 'endless'
    ? Math.min(1600, run.cycle * 220)
    : Math.min(1000, idiv(elapsedMinX1000(run), 6));

  let total = 0;
  const w: number[] = [];
  const kinds: number[] = [];
  for (let i = 0; i < ids.length; i++) {
    const idx = ENEMY_BY_ID[ids[i]] === undefined ? -1 : ENEMIES.findIndex((e) => e.id === ids[i]);
    if (idx < 0) { w.push(0); kinds.push(0); continue; }
    const e = ENEMIES[idx];
    // tougher enemies need more depth before they appear, and stay rarer
    let gatePm = e.elite ? 500 : Math.min(450, idiv((e.hp - minHp) * 450, span));
    if (e.split > 0) gatePm = Math.max(gatePm, 240);
    const ww = depthPm >= gatePm ? Math.max(2, idiv(900, e.hp + 25)) : 0;
    w.push(ww); kinds.push(idx); total += ww;
  }
  if (total <= 0) return 0;
  let roll = rngInt(run.rng, total);
  for (let i = 0; i < w.length; i++) {
    roll -= w[i];
    if (roll < 0) return kinds[i];
  }
  return 0;
}

// ------------------------------------------------------------------ weapons
/** Endless fields the whole bestiary, including the Act II roster. */
const ENDLESS_POOL: string[] = [
  'shade', 'kobalos', 'stymph', 'empusa', 'harpy', 'harpy2', 'satyr', 'centaur',
  'mormo', 'hydra', 'gorgon', 'cyclops', 'toxotes', 'talos', 'wraith', 'skeleton',
  'empusa2', 'lamia', 'scylla', 'stymph2', 'shade2', 'erinyes', 'chimera',
  'cerberus', 'siren', 'gigantes', 'titan',
];

/** Aim a beam at the nearest enemy, falling back to facing. */
function aimAngle(run: Run, p: Run['player']): number {
  const tgt = nearestEnemy(run, p.x, p.y, 900 * POS);
  if (tgt === null) {
    for (let i = 0; i < ROT_N; i++) {
      const d = rot(VEC, 0, i);
      if (d.x === p.fx && d.y === p.fy) return i;
    }
    return 0;
  }
  const n = norm(tgt.x - p.x, tgt.y - p.y);
  let best = 0, bestDot = -1e9;
  for (let i = 0; i < ROT_N; i++) {
    const d = rot(VEC, 0, i);
    const dot = d.x * n.x + d.y * n.y;
    if (dot > bestDot) { bestDot = dot; best = i; }
  }
  return best;
}

function mkArea(run: Run, kind: Area['kind'], id: number, blades: number): Area {
  return {
    id, kind, x: run.player.x, y: run.player.y, r: 0, dmg: 0, every: 15, cd: 0,
    life: 999999, blades, spin: 0, rot: 0, owner: 'player', follow: true, slow: 0,
    aim: 0, len: 0, px: run.player.x, py: run.player.y, chase: 0, hits: [], arm: 0,
    fear: 0, drag: 0, art: 0, hue: 0,
  };
}

/** Hypurr gains five distinct assassination targets per skill level. */
export function hypurrTargetCap(level: number): number {
  return clamp(level, 1, 8) * 5;
}

function findArea(run: Run, id: number): Area | null {
  for (let i = 0; i < run.areas.length; i++) {
    if (run.areas[i].id === id) return run.areas[i];
  }
  return null;
}

function fireArm(run: Run, wi: number): void {
  const p = run.player;
  const w = p.weapons[wi];
  const def = ARMS[w.kind];
  const s = armScale(w.level, w.evolved);
  const st = run.st;
  const dmg = Math.max(1, idiv(idiv(def.dmg * s.dmg, 100) * (100 + st.might), 100));
  const radius = idiv(def.radius * POS * idiv(s.area * (100 + st.area), 100), 100);
  const cdBase = Math.max(4, idiv(idiv(def.cd * s.cd, 100) * (100 - Math.min(60, st.cooldown)), 100));
  const extra = s.extra + st.projAdd;
  const dur = idiv(100 + st.duration, 100);
  const evo = w.evolved ? 1 : 0;

  switch (def.pattern) {
    case 'projectile': {
      const n = Math.min(9, def.count + extra + evo);
      w.cd = cdBase;
      addFx(run, 'mute', p.x, p.y, 1 + Math.min(3, idiv(w.level, 3)) + evo * 2, w.kind);
      for (let i = 0; i < n; i++) {
        const tgt = nearestEnemy(run, p.x, p.y, 780 * POS);
        let ax = p.fx, ay = p.fy;
        if (tgt) { const nn = norm(tgt.x - p.x, tgt.y - p.y); ax = nn.x; ay = nn.y; }
        if (n > 1) { const rr = rot(ax, ay, idiv(ROT_N, n) * i - idiv(ROT_N, 4)); ax = rr.x; ay = rr.y; }
        if (run.projectiles.length >= MAX_PROJECTILES) break;
        run.projectiles.push({
          id: run.nextId++, x: p.x, y: p.y,
          vx: idiv(ax * def.speed * POS, VEC * TICK_HZ), vy: idiv(ay * def.speed * POS, VEC * TICK_HZ),
          r: idiv(def.radius * POS * 90, 100), dmg,
          pierce: def.pierce + 2 * evo, life: def.life * dur, homing: def.homing,
          chain: def.chain + 2 * evo, hostile: false, hits: [], kind: w.kind, spin: 0, lvl: w.level, evo: evo, back: 0, t: 0,
        });
      }
      break;
    }
    case 'arc': {
      w.cd = cdBase;
      addFx(run, 'mute', p.x, p.y, 2 + evo, w.kind);
      for (let i = 0; i < run.enemies.length; i++) {
        const e = run.enemies[i];
        if (inArc(p.x, p.y, p.fx, p.fy, e.x, e.y, radius, 780)) {
          damageEnemy(run, e, dmg, true, def.knock, e.x - p.x, e.y - p.y);
        }
      }
      addFx(run, 'boom', p.x, p.y, 2, w.kind);
      break;
    }
    case 'orbit': {
      w.cd = 999999;
      let a = findArea(run, 1000 + wi);
      if (a === null) { a = mkArea(run, 'orbit', 1000 + wi, def.blades); run.areas.push(a); }
      a.blades = def.blades + s.extra + 2 * evo;
      a.dmg = dmg; a.r = radius; a.every = def.every; a.follow = true; a.slow = def.slow; a.life = 999999;
      break;
    }
    case 'aura': {
      w.cd = 999999;
      let a = findArea(run, 1000 + wi);
      if (a === null) { a = mkArea(run, 'aura', 1000 + wi, 0); run.areas.push(a); }
      a.dmg = dmg; a.r = radius; a.every = def.every; a.follow = true; a.life = 999999;
      break;
    }

    case 'zone': {
      w.cd = cdBase;
      let a = findArea(run, 1000 + wi);
      if (a === null) { a = mkArea(run, 'zone', 1000 + wi, 0); run.areas.push(a); }
      a.x = p.x; a.y = p.y; a.dmg = dmg; a.r = radius; a.every = def.every;
      a.follow = false; a.slow = def.slow + 20 * evo; a.life = def.life * dur;
      break;
    }
    case 'heal': {
      w.cd = cdBase;
      const heal = def.heal + 6 * evo;
      p.hp = Math.min(p.maxHp, p.hp + heal);
      addFx(run, 'heal', p.x, p.y, heal, w.kind);
      for (let i = 0; i < run.enemies.length; i++) {
        const e = run.enemies[i];
        if (dist2(e.x, e.y, p.x, p.y) <= radius * radius) damageEnemy(run, e, dmg, false, 0, 0, 0);
      }
      break;
    }
    case 'reflect': {
      if (w.cd > 0) { w.cd--; }
      else if (w.t > 0) {
        const n = norm(p.fx, p.fy);
        const out = Math.max(1, w.t * (1 + evo));
        run.projectiles.push({
          id: run.nextId++, x: p.x, y: p.y,
          vx: idiv(n.x * 700 * POS, VEC * TICK_HZ), vy: idiv(n.y * 700 * POS, VEC * TICK_HZ),
          r: 10 * POS, dmg: out + dmg, pierce: 3, life: 70, homing: 0, chain: 0,
          hostile: false, hits: [], kind: w.kind, spin: 0, lvl: w.level, evo: evo, back: 0, t: 0,
        });
        w.t = 0; w.cd = cdBase;
        addFx(run, 'mute', p.x, p.y, 3, w.kind);
      }
      break;
    }
    case 'beam': {
      w.cd = cdBase;
      let a = findArea(run, 1700 + wi);
      if (a === null) { a = mkArea(run, 'beam', 1700 + wi, 0); run.areas.push(a); }
      a.x = p.x; a.y = p.y; a.dmg = dmg; a.r = radius; a.len = radius;
      a.every = def.every; a.follow = true; a.life = 999999;
      a.art = w.kind; a.aim = aimAngle(run, p);
      a.slow = 0;
      break;
    }
    case 'sweep': {
      w.cd = 999999;
      let a = findArea(run, 1800 + wi);
      if (a === null) { a = mkArea(run, 'sweep', 1800 + wi, 0); run.areas.push(a); }
      a.x = p.x; a.y = p.y; a.dmg = dmg; a.r = radius; a.len = radius;
      a.every = idiv(def.every * (100 - Math.min(50, st.cooldown)), 100);
      a.follow = true; a.life = 999999; a.art = w.kind;
      a.spin = evo > 0 ? 1 : 2;    // degrees of rotation per damage tick
      a.slow = 18 * evo;
      break;
    }
    case 'pet': {
      w.cd = 999999;
      let a = findArea(run, 1900 + wi);
      let created = false;
      if (a === null) { a = mkArea(run, 'pet', 1900 + wi, 0); run.areas.push(a); created = true; }
      a.dmg = dmg; a.r = idiv(radius, 100) * 6;
      a.every = def.every; a.life = 999999; a.art = w.kind;
      // Legacy pets historically snap to the hero every refresh. The new
      // blockchain companions are true roaming actors: initialize them once,
      // then preserve their simulated position while the weapon refreshes.
      const roaming = def.id === 'btc' || def.id === 'hype';
      if (created || roaming === false) { a.px = p.x; a.py = p.y; }
      a.chase = def.speed;
      a.blades = def.blades + s.extra + 2 * evo;   // 1, or 3 when evolved
      a.slow = 0;
      if (def.id !== 'hype') { a.hits.length = 0; a.arm = 0; }
      break;
    }
    case 'pull': {
      w.cd = 999999;
      let a = findArea(run, 2000 + wi);
      if (a === null) { a = mkArea(run, 'zone', 2000 + wi, 0); run.areas.push(a); }
      a.dmg = dmg; a.r = radius; a.every = def.every;
      a.follow = true; a.life = 999999; a.art = w.kind;
      a.drag = 34 + 10 * evo;
      a.slow = 14;
      break;
    }
    case 'fear': {
      w.cd = 999999;
      let a = findArea(run, 2100 + wi);
      if (a === null) { a = mkArea(run, 'zone', 2100 + wi, 0); run.areas.push(a); }
      a.dmg = dmg; a.r = radius; a.every = def.every;
      a.follow = true; a.life = 999999; a.art = w.kind;
      a.fear = 40 + 20 * evo;
      break;
    }
    case 'mine': {
      w.cd = cdBase;
      const n = Math.min(6, def.count + s.extra + evo);
      for (let i = 0; i < n; i++) {
        const off = rot(VEC, 0, rngInt(run.rng, ROT_N));
        const dist = 40 * POS + rngInt(run.rng, 130) * POS;
        let a = null as Area | null;
        for (let k = 0; k < run.areas.length; k++) {
          const cand = run.areas[k];
          if (cand.kind === 'mine' && cand.life <= 1 && cand.art === w.kind) { a = cand; break; }
        }
        if (a === null) {
          if (run.areas.length > 140) break;
          a = mkArea(run, 'mine', run.nextId++, 0);
          run.areas.push(a);
        }
        a.x = clamp(p.x + idiv(off.x * dist, VEC), 0, ARENA * POS);
        a.y = clamp(p.y + idiv(off.y * dist, VEC), 0, ARENA * POS);
        a.dmg = dmg; a.r = radius; a.art = w.kind;
        a.arm = evo > 0 ? 6 : 30;
        a.life = 60 * 8;
        a.follow = false;
        a.slow = 0;
      }
      break;
    }
    case 'boomerang': {
      w.cd = cdBase;
      const n = Math.min(6, def.count + s.extra + evo);
      for (let i = 0; i < n; i++) {
        const tgt = nearestEnemy(run, p.x, p.y, 700 * POS);
        let ax = p.fx, ay = p.fy;
        if (tgt) { const nn = norm(tgt.x - p.x, tgt.y - p.y); ax = nn.x; ay = nn.y; }
        if (n > 1) { const rr = rot(ax, ay, idiv(ROT_N, n) * i); ax = rr.x; ay = rr.y; }
        run.projectiles.push({
          id: run.nextId++, x: p.x, y: p.y,
          vx: idiv(ax * def.speed * POS, VEC * TICK_HZ), vy: idiv(ay * def.speed * POS, VEC * TICK_HZ),
          r: idiv(def.radius * POS * 120, 100), dmg,
          pierce: 99, life: def.life * dur, homing: 0, chain: 0,
          hostile: false, hits: [], kind: w.kind, spin: 0, lvl: w.level, evo, back: 42, t: 0,
        });
      }
      break;
    }
    case 'rain': {
      w.cd = cdBase;
      addFx(run, 'mute', p.x, p.y, 4 + evo, w.kind);
      const targets: { e: Enemy; d2: number }[] = [];
      for (let i = 0; i < run.enemies.length; i++) {
        const e = run.enemies[i];
        if (e.dead) continue;
        const d2 = dist2(e.x, e.y, p.x, p.y);
        if (d2 <= radius * radius) targets.push({ e, d2 });
      }
      targets.sort((a, b) => a.d2 === b.d2 ? a.e.id - b.e.id : a.d2 - b.d2);
      const n = Math.min(def.countMax, def.count + extra + 2 * evo, targets.length);
      for (let i = 0; i < n; i++) {
        const e = targets[i].e;
        damageEnemy(run, e, dmg, true, def.knock, e.x - p.x, e.y - p.y);
        addFx(run, 'money', e.x, e.y, 3 + evo, w.kind);
      }
      break;
    }
    case 'radial': {
      w.cd = cdBase;
      const n = Math.max(1, Math.min(def.countMax, def.count + extra + 2 * evo));
      const phase = (run.tick + w.kind * 17) % ROT_N;
      addFx(run, 'mute', p.x, p.y, 3 + evo, w.kind);
      for (let i = 0; i < n; i++) {
        if (run.projectiles.length >= MAX_PROJECTILES) break;
        const d = rot(VEC, 0, phase + idiv(ROT_N * i, n));
        run.projectiles.push({
          id: run.nextId++, x: p.x, y: p.y,
          vx: idiv(d.x * def.speed * POS, VEC * TICK_HZ), vy: idiv(d.y * def.speed * POS, VEC * TICK_HZ),
          r: idiv(def.radius * POS * (100 + 20 * evo), 100), dmg,
          pierce: def.pierce + evo, life: def.life * dur, homing: def.homing, chain: def.chain,
          hostile: false, hits: [], kind: w.kind, spin: 0, lvl: w.level, evo, back: 0, t: 0,
        });
      }
      break;
    }
    case 'line': {
      w.cd = cdBase;
      const lanes = evo > 0 ? 2 : 1;
      const facing = norm(p.fx, p.fy);
      addFx(run, 'mute', p.x, p.y, 4 + evo, w.kind);
      for (let i = 0; i < lanes; i++) {
        if (run.projectiles.length >= MAX_PROJECTILES) break;
        const spread = lanes === 1 ? 0 : (i === 0 ? -10 : 10);
        const d = spread === 0 ? facing : rot(facing.x, facing.y, spread);
        run.projectiles.push({
          id: run.nextId++, x: p.x, y: p.y,
          vx: idiv(d.x * def.speed * POS, VEC * TICK_HZ), vy: idiv(d.y * def.speed * POS, VEC * TICK_HZ),
          r: def.radius * POS, dmg, pierce: def.pierce, life: def.life * dur,
          homing: 0, chain: 0, hostile: false, hits: [], kind: w.kind,
          spin: 0, lvl: w.level, evo, back: 0, t: 0,
        });
      }
      break;
    }
    case 'random': {
      w.cd = cdBase;
      const pick = rngInt(run.rng, 3);
      if (pick === 0) {
        const n = Math.min(12, def.count + extra + 2);
        for (let i = 0; i < n; i++) {
          if (run.projectiles.length >= MAX_PROJECTILES) break;
          const d = rot(VEC, 0, rngInt(run.rng, ROT_N));
          run.projectiles.push({
            id: run.nextId++, x: p.x, y: p.y,
            vx: idiv(d.x * def.speed * POS, VEC * TICK_HZ), vy: idiv(d.y * def.speed * POS, VEC * TICK_HZ),
            r: idiv(def.radius * POS * (100 + 40 * evo), 100), dmg,
            pierce: def.pierce + extra, life: def.life * dur, homing: def.homing,
            chain: def.chain, hostile: false, hits: [], kind: w.kind, spin: 0, lvl: w.level, evo: evo, back: 0, t: 0,
          });
        }
      } else if (pick === 1) {
        const rr = radius * 2;
        for (let i = 0; i < run.enemies.length; i++) {
          const e = run.enemies[i];
          if (dist2(e.x, e.y, p.x, p.y) <= rr * rr) damageEnemy(run, e, dmg, true, 0, 0, 0);
        }
        addFx(run, 'boom', p.x, p.y, 2, w.kind);
      } else {
        let a = findArea(run, 1400 + wi);
        if (a === null) { a = mkArea(run, 'zone', 1400 + wi, 0); run.areas.push(a); }
        a.x = p.x; a.y = p.y; a.dmg = dmg; a.r = radius; a.every = def.every || 20;
        a.follow = false; a.slow = def.slow; a.life = 120 * dur;
      }
      break;
    }
  }
}

// ------------------------------------------------------------------ enemies
function updateEnemy(run: Run, e: Enemy): void {
  const p = run.player;
  const dx = p.x - e.x, dy = p.y - e.y;
  const d2 = dx * dx + dy * dy;
  const d = isqrt(d2) || 1;
  // Multiply FIRST, divide ONCE, and keep the multiplier an integer percent.
  // Nesting a fractional multiplier inside integer division truncated it to 1,
  // which froze the horde at ~1 px/s.
  const slowMul = e.slow > 0 ? 45 : 100;
  const spdScaled = idiv(e.speed * slowMul * ENEMY_SPEED_PCT, 10000);
  const spdTick = idiv(spdScaled * POS, TICK_HZ);

  if (e.hitFlash > 0) e.hitFlash--;
  if (e.slow > 0) e.slow--;
  if (e.flee > 0) e.flee--;
  if (e.contactCd > 0) e.contactCd--;
  if (e.burn > 0) {
    e.burn--;
    if (e.burnCd > 0) e.burnCd--;
    if (e.burnCd <= 0) {
      e.burnCd = 18;
      damageEnemy(run, e, 2, false, 0, 0, 0);
      if (e.dead) return;
    }
  }
  e.t++;

  let nx = idiv(dx * VEC, d), ny = idiv(dy * VEC, d);
  // PANIC: turn and run. Bosses are too proud to flee.
  if (e.flee > 0 && e.boss === false) { nx = -nx; ny = -ny; }
  if (e.ai === 'boss') { updateBoss(run, e, nx, ny); return; }

  if (e.chargeT > 0) {
    e.chargeT--;
    e.vx = idiv(nx * spdTick * 3, VEC);
    e.vy = idiv(ny * spdTick * 3, VEC);
  } else {
    let ax = nx, ay = ny;
    if (e.ai === 'zigzag') {
      const off = idiv((e.t % 60) - 30, 8);
      const r2 = rot(nx, ny, off); ax = r2.x; ay = r2.y;
    } else if (e.ai === 'charger') {
      if (d < 420 * POS) { e.chargeT = 26; addFx(run, 'dash', e.x, e.y, 1, 0); }
    } else if (e.ai === 'dasher') {
      if (e.t % 150 === 0 && d < 560 * POS) e.chargeT = 16;
    } else if (e.ai === 'orbiter') {
      if (d < 240 * POS) { const r3 = rot(nx, ny, 22); ax = r3.x; ay = r3.y; }
      else if (d > 300 * POS) { ax = nx; ay = ny; }
      else { const r4 = rot(nx, ny, -22); ax = r4.x; ay = r4.y; }
    } else if (e.ai === 'phaser') {
      // fades out, becomes untouchable, then reappears nearer
      e.stealth = (e.stealth + 1) % 200;
      if (e.stealth > 130) { ax = 0; ay = 0; }
      else if (e.stealth > 100) { ax = nx; ay = ny; }
      else { ax = idiv(nx, 3); ay = idiv(ny, 3); }
    } else if (e.ai === 'healer') {
      if (d < 300 * POS) { const r6 = rot(nx, ny, 40); ax = -r6.x; ay = -r6.y; }
      else if (d > 430 * POS) { ax = nx; ay = ny; }
      else { ax = 0; ay = 0; }
      if (e.atkCd > 0) { e.atkCd--; }
      else {
        e.atkCd = 150;
        const hc = nearby(e.x, e.y, scratch2, 2);
        let worst: Enemy | null = null; let worstFrac = 92;
        for (let ci = 0; ci < hc.length; ci++) {
          const o = run.enemies[hc[ci]];
          if (o === undefined || o.dead || o === e || o.boss) continue;
          const frac = idiv(o.hp * 100, o.maxHp);
          if (frac < worstFrac) { worstFrac = frac; worst = o; }
        }
        if (worst !== null) {
          worst.hp = Math.min(worst.maxHp, worst.hp + idiv(worst.maxHp * 22, 100));
          addFx(run, 'heal', worst.x, worst.y, 12, 0);
        }
      }
    } else if (e.ai === 'puller') {
      ax = idiv(nx, 2); ay = idiv(ny, 2);
      if (e.atkCd > 0) { e.atkCd--; }
      else {
        e.atkCd = 120;
        if (d < 430 * POS) {
          const pl = run.player;
          pl.x = clamp(pl.x + idiv(nx * 30 * POS, VEC), PLAYER_R, ARENA * POS - PLAYER_R);
          pl.y = clamp(pl.y + idiv(ny * 30 * POS, VEC), PLAYER_R, ARENA * POS - PLAYER_R);
          addFx(run, 'boom', pl.x, pl.y, 1, 0);
        }
      }
    } else if (e.ai === 'slammer') {
      ax = d < 200 * POS ? 0 : idiv(nx, 2);
      ay = d < 200 * POS ? 0 : idiv(ny, 2);
      if (e.atkCd > 0) { e.atkCd--; }
      else if (d < 240 * POS) {
        e.atkCd = 170;
        const rr = 150 * POS;
        addFx(run, 'boom', e.x, e.y, 4, 2);
        const pl = run.player;
        if (dist2(pl.x, pl.y, e.x, e.y) <= (rr + PLAYER_R) * (rr + PLAYER_R)) hurtPlayer(run, e.dmg);
      }
    } else if (e.ai === 'leaper') {
      if (e.chargeT > 0) { e.chargeT--; ax = idiv(nx, 3); ay = idiv(ny, 3); }
      else if (e.t % 150 === 0 && d < 580 * POS) {
        e.chargeT = 14;
        e.x = clamp(e.x + idiv(nx * 140 * POS, VEC), 0, ARENA * POS);
        e.y = clamp(e.y + idiv(ny * 140 * POS, VEC), 0, ARENA * POS);
        addFx(run, 'dash', e.x, e.y, 1, 0);
      } else { ax = idiv(nx, 2); ay = idiv(ny, 2); }
    } else if (e.ai === 'volley') {
      if (d < 340 * POS) { const r7 = rot(nx, ny, 34); ax = -r7.x; ay = -r7.y; }
      else if (d > 500 * POS) { ax = nx; ay = ny; }
      else { ax = 0; ay = 0; }
      if (e.atkCd > 0) { e.atkCd--; }
      else if (d < 640 * POS) {
        e.atkCd = 165 - run.biome * 10;
        for (let s = -1; s <= 1; s++) {
          if (run.projectiles.length >= MAX_PROJECTILES) break;
          const rr2 = rot(nx, ny, s * 3);
          run.projectiles.push({
            id: run.nextId++, x: e.x, y: e.y,
            vx: idiv(rr2.x * 310 * POS, VEC * TICK_HZ), vy: idiv(rr2.y * 310 * POS, VEC * TICK_HZ),
            r: 6 * POS, dmg: e.dmg, pierce: 0, life: 170, homing: 0, chain: 0,
            hostile: true, hits: [], kind: 90, spin: 0, lvl: 1, evo: 0, back: 0, t: 0,
          });
        }
      }
    } else if (e.ai === 'ranged') {
      if (d < 330 * POS) { const r5 = rot(nx, ny, 32); ax = -r5.x; ay = -r5.y; }
      else if (d > 470 * POS) { ax = nx; ay = ny; }
      else { ax = idiv(nx, 4); ay = idiv(ny, 4); }
      if (e.atkCd > 0) { e.atkCd--; }
      else if (d < 700 * POS) {
        e.atkCd = 150 - run.biome * 12;
        if (run.projectiles.length < MAX_PROJECTILES) {
          run.projectiles.push({
            id: run.nextId++, x: e.x, y: e.y,
            vx: idiv(nx * 330 * POS, VEC * TICK_HZ), vy: idiv(ny * 330 * POS, VEC * TICK_HZ),
            r: 7 * POS, dmg: e.dmg, pierce: 0, life: 150, homing: 0, chain: 0,
            hostile: true, hits: [], kind: 90, spin: 0, lvl: 1, evo: 0, back: 0, t: 0,
          });
        }
      }
    }
    e.vx = idiv(ax * spdTick, VEC);
    e.vy = idiv(ay * spdTick, VEC);
  }

  e.x += e.vx; e.y += e.vy;

  const neigh = nearby(e.x, e.y, scratch2);
  let sepX = 0, sepY = 0, sepN = 0;
  for (let i = 0; i < neigh.length && sepN < 5; i++) {
    const o = run.enemies[neigh[i]];
    if (o === undefined || o === e || o.dead) continue;
    if (dist2(o.x, o.y, e.x, e.y) < (o.r + e.r) * (o.r + e.r)) { sepX += e.x - o.x; sepY += e.y - o.y; sepN++; }
  }
  if (sepN > 0) { e.x += idiv(sepX, 14); e.y += idiv(sepY, 14); }

  if (d2 < (PLAYER_R + e.r) * (PLAYER_R + e.r) && e.contactCd <= 0) {
    hurtPlayer(run, e.dmg);
    e.contactCd = 30;
  }
  if (e.boss === false && d2 > (DESPAWN_DIST * POS) * (DESPAWN_DIST * POS)) e.dead = true;
}

function updateBoss(run: Run, e: Enemy, nx: number, ny: number): void {
  const p = run.player;
  const d2 = dist2(e.x, e.y, p.x, p.y);
  const bi = clamp(e.kind - 1000, 0, BOSSES.length - 1);
  const atk = BOSSES[bi].attacks;
  const frac = idiv(e.hp * 100, e.maxHp);
  e.phase = frac > 66 ? 0 : frac > 33 ? 1 : 2;
  const spdTick = idiv(e.speed * POS * (100 + e.phase * 12), 100 * TICK_HZ);

  if (e.chargeT > 0) {
    e.chargeT--;
    e.vx = idiv(nx * spdTick * 4, VEC); e.vy = idiv(ny * spdTick * 4, VEC);
  } else {
    e.vx = idiv(nx * spdTick, VEC); e.vy = idiv(ny * spdTick, VEC);
    if (e.atkCd > 0) { e.atkCd--; }
    else {
      e.atkCd = Math.max(55, 152 - e.phase * 26 - run.biome * 5);
      const pick = atk[rngInt(run.rng, atk.length)];
      if (pick === 'radial') {
        const n = 10 + e.phase * 4;
        for (let i = 0; i < n; i++) {
          if (run.projectiles.length >= MAX_PROJECTILES) break;
          const d = rot(VEC, 0, idiv(ROT_N * i, n));
          run.projectiles.push({
            id: run.nextId++, x: e.x, y: e.y,
            vx: idiv(d.x * 300 * POS, VEC * TICK_HZ), vy: idiv(d.y * 300 * POS, VEC * TICK_HZ),
            r: 8 * POS, dmg: idiv(e.dmg * 70, 100), pierce: 0, life: 170, homing: 0,
            chain: 0, hostile: true, hits: [], kind: 91, spin: 0, lvl: 1, evo: 0, back: 0, t: 0,
          });
        }
      } else if (pick === 'volley') {
        for (let i = -1; i <= 1 + e.phase; i++) {
          if (run.projectiles.length >= MAX_PROJECTILES) break;
          const rr = rot(nx, ny, i * 3);
          run.projectiles.push({
            id: run.nextId++, x: e.x, y: e.y,
            vx: idiv(rr.x * 380 * POS, VEC * TICK_HZ), vy: idiv(rr.y * 380 * POS, VEC * TICK_HZ),
            r: 7 * POS, dmg: idiv(e.dmg * 60, 100), pierce: 0, life: 190, homing: 1,
            chain: 0, hostile: true, hits: [], kind: 92, spin: 0, lvl: 1, evo: 0, back: 0, t: 0,
          });
        }
      } else if (pick === 'spiral') {
        // a rotating stream: each volley is offset, so the swirl is the threat
        const arms = 4 + e.phase * 2;
        const base = (e.t * 3) % ROT_N;
        for (let i = 0; i < arms; i++) {
          if (run.projectiles.length >= MAX_PROJECTILES) break;
          const d = rot(VEC, 0, base + idiv(ROT_N * i, arms));
          run.projectiles.push({
            id: run.nextId++, x: e.x, y: e.y,
            vx: idiv(d.x * 250 * POS, VEC * TICK_HZ), vy: idiv(d.y * 250 * POS, VEC * TICK_HZ),
            r: 8 * POS, dmg: idiv(e.dmg * 55, 100), pierce: 0, life: 260, homing: 0,
            chain: 0, hostile: true, hits: [], kind: 91, spin: 0, lvl: 1, evo: 0, back: 0, t: 0,
          });
        }
      } else if (pick === 'slam') {
        // telegraphed ground pound: big damage in a ring, and it staggers
        const rr = 260 * POS;
        addFx(run, 'boom', e.x, e.y, 5, 1);
        for (let i = 0; i < run.enemies.length; i++) {
          const o = run.enemies[i];
          if (o === e || o.dead) continue;
          if (dist2(o.x, o.y, e.x, e.y) <= rr * rr) damageEnemy(run, o, 0, false, 0, 0, 0);
        }
        if (dist2(p.x, p.y, e.x, e.y) <= rr * rr) hurtPlayer(run, e.dmg);
        // and a ring of shrapnel
        const shards = 8 + e.phase * 3;
        for (let i = 0; i < shards; i++) {
          if (run.projectiles.length >= MAX_PROJECTILES) break;
          const d = rot(VEC, 0, idiv(ROT_N * i, shards));
          run.projectiles.push({
            id: run.nextId++, x: e.x, y: e.y,
            vx: idiv(d.x * 340 * POS, VEC * TICK_HZ), vy: idiv(d.y * 340 * POS, VEC * TICK_HZ),
            r: 7 * POS, dmg: idiv(e.dmg * 60, 100), pierce: 0, life: 120, homing: 0,
            chain: 0, hostile: true, hits: [], kind: 91, spin: 0, lvl: 1, evo: 0, back: 0, t: 0,
          });
        }
      } else if (pick === 'beam') {
        // a wide lance along the line to the player, telegraphed by the muzzle
        const n = norm(p.x - e.x, p.y - e.y);
        const len = 900 * POS;
        const halfW = (26 + e.phase * 8) * POS;
        for (let i = 0; i < run.enemies.length; i++) { void i; }
        const dx = p.x - e.x, dy = p.y - e.y;
        const along = idiv(dx * n.x + dy * n.y, VEC);
        const perp = idiv(dx * n.y - dy * n.x, VEC);
        if (along > 0 && along < len && Math.abs(perp) < halfW + PLAYER_R) hurtPlayer(run, e.dmg);
        for (let s = 1; s < 14; s++) {
          const t2 = idiv(len * s, 14);
          addFx(run, 'hit', e.x + idiv(n.x * t2, VEC), e.y + idiv(n.y * t2, VEC), 2, 0);
        }
      } else if (pick === 'summon') {
        const n = 4 + e.phase * 3;
        for (let i = 0; i < n; i++) {
          const pp = randPos(run, 220 * POS);
          spawnEnemyAt(run, pickSpawnKind(run), pp.x, pp.y, 1);
        }
      } else if (d2 < (900 * POS) * (900 * POS)) {
        e.chargeT = 30 + e.phase * 8;
      }
    }
  }
  if (d2 < (PLAYER_R + e.r) * (PLAYER_R + e.r) && e.contactCd <= 0) {
    hurtPlayer(run, e.dmg);
    e.contactCd = 40;
  }
  e.x += e.vx; e.y += e.vy;
}

// ------------------------------------------------------------------ tick
function stepRunning(run: Run, input: InputFrame): void {
  const p = run.player;
  const st = run.st;

  const mx = clamp(input.mx | 0, -1, 1), my = clamp(input.my | 0, -1, 1);
  if (mx === 0 && my === 0) { } else {
    const n = norm(mx, my);
    p.fx = n.x; p.fy = n.y;
  }
  const spd = idiv(BASE_SPEED * (100 + st.speed), 100) * POS;
  if (input.dash && p.dashCd <= 0) { p.dashT = DASH_TICKS; p.dashCd = DASH_COOLDOWN_TICKS; addFx(run, 'dash', p.x, p.y, 1, 0); }
  if (p.dashT > 0) { p.dashT--; if (p.invuln < 2) p.invuln = 2; }
  const mult = p.dashT > 0 ? DASH_MULT : 100;
  // A stationary dodge uses the last facing direction. Otherwise pressing
  // dash without a movement key spends its cooldown while standing still.
  const dashMx = p.dashT > 0 && mx === 0 && my === 0 ? Math.sign(p.fx) : mx;
  const dashMy = p.dashT > 0 && mx === 0 && my === 0 ? Math.sign(p.fy) : my;
  p.vx = idiv(dashMx * spd * mult, TICK_HZ * 100);
  p.vy = idiv(dashMy * spd * mult, TICK_HZ * 100);
  p.x = clamp(p.x + p.vx, PLAYER_R, ARENA * POS - PLAYER_R);
  p.y = clamp(p.y + p.vy, PLAYER_R, ARENA * POS - PLAYER_R);
  if (p.dashCd > 0) p.dashCd--;
  if (p.invuln > 0) p.invuln--;
  if (p.hitFlash > 0) p.hitFlash--;

  // Regen values are hundredths of HP *per second*. The old threshold paid
  // that amount every tick, making 0.5 HP/s become 30 HP/s at 60 Hz.
  if (st.regen > 0 && p.invuln === 0 && p.hp < p.maxHp) {
    p.regenAcc += st.regen;
    const hpUnit = 100 * TICK_HZ;
    if (p.regenAcc >= hpUnit) { const h = idiv(p.regenAcc, hpUnit); p.regenAcc -= h * hpUnit; p.hp = Math.min(p.maxHp, p.hp + h); }
  } else if (p.hp >= p.maxHp) p.regenAcc = 0;

  if (run.mode === 'campaign') {
    const stg = STAGES[run.stage];
    const mbs = stg.minibosses;
    if (mbs && mbs.length > 0 && run.minibossIdx < mbs.length) {
      const frac = mbs.length === 1 ? 45 : (run.minibossIdx === 0 ? 32 : 60);
      const spawnAt = idiv(run.stageTicks * frac, 100);
      if (run.tick >= spawnAt) {
        spawnBoss(run, mbs[run.minibossIdx], true);
        run.minibossIdx++;
      }
    }
    if (run.bossSpawned === false && run.tick >= run.stageTicks - BOSS_LEAD) {
      spawnBoss(run, stg.boss, false);
      run.bossIdx = 1;
    }
  } else if (run.bossSpawned === false && run.tick >= run.nextBossTick) {
    // cycle bosses rotate through the pantheon, scaling with depth
    spawnBoss(run, run.cycle % BOSSES.length);
    run.bossSpawned = true;
  }

  // Difficulty already scales enemy HP and damage. Scaling the SPAWN RATE by
  // the same factor too triple-dips, turning 1.35x into roughly 2.5x.
  // A horde shooter needs a HORDE. This was 1.5-15/s, which the player's damage
  // deleted as fast as it arrived, so the screen never filled and the game read
  // as trivially easy however the numbers were tuned.
  // Density-aware spawning. Slower enemies linger, so a fixed rate lets the
  // arena fill to the entity cap - which reads as a wall rather than a horde.
  // Spawn pressure eases off as the field fills, so the screen stays busy but
  // bounded no matter how long a run goes.
  // All integer. The accumulator holds thousandths of an enemy and spawns one
  // at a time, so there is no fractional carry to drift over a long run.
  const m = elapsedMinX1000(run);
  const rateBaseMilli = Math.min(
    SPAWN_CAP_MILLI,
    SPAWN_BASE_MILLI + idiv(m * SPAWN_PER_MIN_MILLI, 1000),
  );
  const diffScalePct = 100 + idiv((run.stageDiff - 100) * 100, 260);
  const pressurePm = idiv(run.enemies.length * 1000, MAX_ENEMIES);
  // ease off as the field fills, so the arena stays busy but bounded
  const throttlePm = pressurePm < 450
    ? 1000
    : Math.max(120, 1000 - idiv((pressurePm - 450) * 1900, 1000));
  const rateMilli = idiv(idiv(rateBaseMilli * throttlePm, 1000) * diffScalePct, 100);
  run.spawnAccMilli += rateMilli;
  while (run.spawnAccMilli >= SPAWN_UNIT_MILLI) {
    run.spawnAccMilli -= SPAWN_UNIT_MILLI;
    const kind = pickSpawnKind(run);
    const pp = randPos(run, SPAWN_RING * POS);
    const sx = clamp(pp.x, 0, ARENA * POS), sy = clamp(pp.y, 0, ARENA * POS);
    spawnEnemyAt(run, kind, sx, sy);
    const minWhole = idiv(run.tick, 3600);
    if (minWhole > 6 && rngChance(run.rng, Math.min(9, 1 + idiv(minWhole, 2)))) {
      const el = ENEMIES.filter((e) => e.elite);
      const ed = el[rngInt(run.rng, el.length)];
      spawnEnemyAt(run, ENEMIES.findIndex((e) => e.id === ed.id), sx, sy, 160);
    }
  }

  for (let i = 0; i < p.weapons.length; i++) {
    const w = p.weapons[i];
    if (w.cd >= 99999) { fireArm(run, i); }
    else if (w.cd > 0) { w.cd--; }
    else { fireArm(run, i); }
  }

  rebuildGrid(run.enemies);
  for (let i = 0; i < run.enemies.length; i++) {
    const e = run.enemies[i];
    if (e.dead) continue;
    updateEnemy(run, e);
  }
  for (let i = run.enemies.length - 1; i >= 0; i--) { if (run.enemies[i].dead) run.enemies.splice(i, 1); }
  rebuildGrid(run.enemies);

  for (let i = run.areas.length - 1; i >= 0; i--) {
    const a = run.areas[i];
    if (a.follow) { a.x = p.x; a.y = p.y; }
    a.rot = (a.rot + 2) % ROT_N;
    if (a.life < 99999) { a.life--; if (a.life <= 0) { run.areas.splice(i, 1); continue; } }
    // ---- PET: hunts on its own, independent of the player
    if (a.kind === 'pet') {
      const isHypurr = ARMS[a.art]?.id === 'hype';
      if (isHypurr) {
        if (a.cd > 0) { a.cd--; continue; }

        const wi = a.id - 1900;
        const weaponLevel = p.weapons[wi]?.level || 1;
        if (a.arm <= 0) {
          a.arm = hypurrTargetCap(weaponLevel);
          a.hits.length = 0;
        }

        const huntRange = 1600 * POS;
        const outerOrbit = 320 * POS;
        let tgt: Enemy | null = null;
        let best = huntRange * huntRange + 1;
        for (let ei = 0; ei < run.enemies.length; ei++) {
          const cand = run.enemies[ei];
          if (cand.dead || a.hits.includes(cand.id)) continue;
          // Preserve Hypurr's established opening behavior: the first pounce
          // favors prey beyond the hero's immediate orbit. Later bounces may
          // cross back through the crowd as the chain seeks unique targets.
          if (a.hits.length === 0 && dist2(cand.x, cand.y, p.x, p.y) < outerOrbit * outerOrbit) continue;
          const d2 = dist2(cand.x, cand.y, a.px, a.py);
          if (d2 <= huntRange * huntRange && (d2 < best || (d2 === best && (tgt === null || cand.id < tgt.id)))) {
            best = d2;
            tgt = cand;
          }
        }
        // Sparse encounters should still get an attack instead of making the
        // cat wait off-screen for an outer-orbit target to spawn.
        if (tgt === null && a.hits.length === 0) {
          for (let ei = 0; ei < run.enemies.length; ei++) {
            const cand = run.enemies[ei];
            if (cand.dead || a.hits.includes(cand.id)) continue;
            const d2 = dist2(cand.x, cand.y, a.px, a.py);
            if (d2 <= huntRange * huntRange && (d2 < best || (d2 === best && (tgt === null || cand.id < tgt.id)))) {
              best = d2;
              tgt = cand;
            }
          }
        }

        if (tgt === null) {
          a.arm = 0;
          a.hits.length = 0;
          a.cd = a.every;
          continue;
        }

        const fromX = a.px, fromY = a.py;
        a.px = tgt.x; a.py = tgt.y;
        a.hits.push(tgt.id);
        const ordinal = a.hits.length;
        addFx(run, 'hypurr', tgt.x, tgt.y, ordinal, hypurrTargetCap(weaponLevel));
        damageEnemy(run, tgt, a.dmg, false, 4200, tgt.x - fromX, tgt.y - fromY, true);
        a.arm--;
        if (a.arm <= 0) {
          a.hits.length = 0;
          a.cd = a.every;
        } else {
          // Four simulation ticks between victims makes each leap legible at
          // 60 Hz while keeping a max-level forty-target chain ferocious.
          a.cd = 3;
        }
        continue;
      }
      if (a.chase > 0) {
        const huntRange = 900 * POS;
        let tgt: Enemy | null = null;
        if (tgt === null) tgt = nearestEnemy(run, a.px, a.py, huntRange);
        if (tgt !== null) {
          const n = norm(tgt.x - a.px, tgt.y - a.py);
          a.px += idiv(n.x * a.chase * POS, VEC * TICK_HZ);
          a.py += idiv(n.y * a.chase * POS, VEC * TICK_HZ);
        }
      }
      if (a.cd > 0) { a.cd--; continue; }
      a.cd = a.every;
      const pcand = nearby(a.px, a.py, scratch2);
      for (let ci = 0; ci < pcand.length; ci++) {
        const e = run.enemies[pcand[ci]];
        if (e === undefined || e.dead) continue;
        const rr = e.r + 16 * POS;
        if (dist2(e.x, e.y, a.px, a.py) <= rr * rr) {
          damageEnemy(run, e, a.dmg, true, 4200, e.x - a.px, e.y - a.py);
        }
      }
      continue;
    }

    // ---- MINE: arms, then erupts when something steps on it
    if (a.kind === 'mine') {
      if (a.arm > 0) a.arm--;
      if (a.life <= 1) { run.areas.splice(i, 1); continue; }
      if (a.arm === 0) {
        const mcand = nearby(a.x, a.y, scratch2);
        let boom = false;
        for (let ci = 0; ci < mcand.length; ci++) {
          const e = run.enemies[mcand[ci]];
          if (e === undefined || e.dead) continue;
          const rr = e.r + a.r;
          if (dist2(e.x, e.y, a.x, a.y) <= rr * rr) { boom = true; break; }
        }
        if (boom) {
          // detonate: heavy damage in a wide ring
          const bcand = nearby(a.x, a.y, scratch2, 2);
          for (let ci = 0; ci < bcand.length; ci++) {
            const e = run.enemies[bcand[ci]];
            if (e === undefined || e.dead) continue;
            const rr = e.r + a.r * 2;
            if (dist2(e.x, e.y, a.x, a.y) <= rr * rr) damageEnemy(run, e, a.dmg * 2, true, 7000, e.x - a.x, e.y - a.y);
          }
          addFx(run, 'boom', a.x, a.y, 3, a.art);
          run.areas.splice(i, 1);
          continue;
        }
      }
      continue;
    }

    if (a.cd > 0) { a.cd--; continue; }
    a.cd = a.every;

    // ---- BEAM: a lane that burns along the aim angle
    if (a.kind === 'beam') {
      if (a.follow) { a.x = p.x; a.y = p.y; a.aim = aimAngle(run, p); }
      const bcand = nearby(a.x, a.y, scratch2, 2);
      const dir = rot(VEC, 0, a.aim);
      const hx = dir.x, hy = dir.y;
      for (let ci = 0; ci < bcand.length; ci++) {
        const e = run.enemies[bcand[ci]];
        if (e === undefined || e.dead) continue;
        const dx = e.x - a.x, dy = e.y - a.y;
        const along = idiv(dx * hx + dy * hy, VEC);
        if (along < 0 || along > a.len) continue;
        const perpNum = dx * hy - dy * hx;
        const perp = idiv(perpNum, VEC);
        if (perp * perp > (e.r + 20 * POS) * (e.r + 20 * POS)) continue;
        damageEnemy(run, e, a.dmg, true, 0, 0, 0);
      }
      continue;
    }

    // ---- SWEEP: a crescent that orbits the player
    if (a.kind === 'sweep') {
      if (a.follow) { a.x = p.x; a.y = p.y; }
      a.rot = (a.rot + (a.spin === 0 ? 2 : a.spin)) % ROT_N;
      const sc = nearby(a.x, a.y, scratch2, 2);
      const dir = rot(VEC, 0, a.rot);
      for (let ci = 0; ci < sc.length; ci++) {
        const e = run.enemies[sc[ci]];
        if (e === undefined || e.dead) continue;
        const dx = e.x - a.x, dy = e.y - a.y;
        const along = idiv(dx * dir.x + dy * dir.y, VEC);
        if (along < 0 || along > a.len) continue;
        const perp = idiv(dx * dir.y - dy * dir.x, VEC);
        if (perp * perp > (e.r + 26 * POS) * (e.r + 26 * POS)) continue;
        damageEnemy(run, e, a.dmg, true, 1200, dx, dy);
        if (a.slow > 0) e.slow = Math.max(e.slow, a.slow);
      }
      continue;
    }

    if (a.kind === 'orbit' && a.blades > 0) {
      for (let b = 0; b < a.blades; b++) {
        const off = rot(VEC, 0, idiv(ROT_N * b, a.blades) + a.rot);
        const bx = a.x + idiv(off.x * a.r, VEC), by = a.y + idiv(off.y * a.r, VEC);
        const cand = nearby(bx, by, scratch);
        for (let ci = 0; ci < cand.length; ci++) {
          const e = run.enemies[cand[ci]];
          if (e === undefined || e.dead) continue;
          const rr = e.r + 14 * POS;
          if (dist2(e.x, e.y, bx, by) <= rr * rr) damageEnemy(run, e, a.dmg, true, 0, 0, 0);
        }
      }
    } else if (a.r > 0) {
      const cand = nearby(a.x, a.y, scratch);
      for (let ci = 0; ci < cand.length; ci++) {
        const e = run.enemies[cand[ci]];
        if (e.dead) continue;
        const rr = e.r + a.r;
        if (dist2(e.x, e.y, a.x, a.y) <= rr * rr) {
          if (a.dmg > 0) damageEnemy(run, e, a.dmg, true, 0, 0, 0);
          if (a.slow > 0) e.slow = Math.max(e.slow, a.slow);
          if (a.fear > 0) e.flee = Math.max(e.flee, a.fear);
          if (a.drag > 0 && e.dead === false) {
            const n = norm(a.x - e.x, a.y - e.y);
            e.x += idiv(n.x * a.drag * POS, VEC);
            e.y += idiv(n.y * a.drag * POS, VEC);
          }
        }
      }
    }
  }

  for (let i = run.projectiles.length - 1; i >= 0; i--) {
    const pr = run.projectiles[i];
    if (pr.homing > 0) {
      const tgt = nearestEnemy(run, pr.x, pr.y, 460 * POS);
      if (tgt) {
        const n = norm(tgt.x - pr.x, tgt.y - pr.y);
        const sp = isqrt(pr.vx * pr.vx + pr.vy * pr.vy) || 1;
        pr.vx = idiv(pr.vx * 86, 100) + idiv(n.x * 420 * POS, VEC * TICK_HZ);
        pr.vy = idiv(pr.vy * 86, 100) + idiv(n.y * 420 * POS, VEC * TICK_HZ);
      }
    }
    pr.x += pr.vx; pr.y += pr.vy; pr.life--; pr.spin = (pr.spin + 3) % ROT_N;

    if (pr.hostile) {
      if (dist2(pr.x, pr.y, p.x, p.y) <= (pr.r + PLAYER_R) * (pr.r + PLAYER_R)) { hurtPlayer(run, pr.dmg); pr.life = 0; }
    } else {
      const cand = nearby(pr.x, pr.y, scratch);
      for (let ci = 0; ci < cand.length; ci++) {
        const e = run.enemies[cand[ci]];
        if (e === undefined || e.dead) continue;
        if (pr.hits.indexOf(e.id) >= 0) continue;
        const rr = e.r + pr.r;
        if (dist2(e.x, e.y, pr.x, pr.y) <= rr * rr) {
          damageEnemy(run, e, pr.dmg, true, 6000, pr.vx, pr.vy);
          if (ARMS[pr.kind]?.id === 'lit' && e.dead === false) {
            e.burn = Math.max(e.burn, 90 + 30 * pr.evo);
            e.burnCd = 0;
          }
          pr.hits.push(e.id);
          if (pr.chain > 0) {
            pr.chain--;
            const n2 = nearestEnemy(run, pr.x, pr.y, 240 * POS);
            if (n2 && pr.hits.indexOf(n2.id) < 0) {
              const n = norm(n2.x - pr.x, n2.y - pr.y);
              pr.vx = idiv(n.x * 640 * POS, VEC * TICK_HZ);
              pr.vy = idiv(n.y * 640 * POS, VEC * TICK_HZ);
              if (pr.life < 26) pr.life = 26;
              break;
            }
          }
          if (pr.pierce > 0) { pr.pierce--; } else { pr.life = 0; break; }
        }
      }
    }
    if (pr.life <= 0 || pr.x < -200 * POS || pr.y < -200 * POS || pr.x > (ARENA + 200) * POS || pr.y > (ARENA + 200) * POS) {
      run.projectiles.splice(i, 1);
    }
  }

  const magnet = idiv((run.mode === 'campaign' ? MAGNET_BASE : 88) * (100 + st.magnet), 100) * POS;
  for (let i = run.pickups.length - 1; i >= 0; i--) {
    const pk = run.pickups[i];
    pk.t++;
    const dx = p.x - pk.x, dy = p.y - pk.y;
    const d2 = dx * dx + dy * dy;
    const cr = PLAYER_R + 14 * POS;
    if (d2 <= cr * cr) {
      if (pk.kind === 'xp') grantXp(run, pk.value);
      else { p.hp = Math.min(p.maxHp, p.hp + pk.value); addFx(run, 'heal', p.x, p.y, pk.value, 0); }
      run.pickups.splice(i, 1);
      continue;
    }
    // Once a gem has been claimed by the magnet it keeps coming, however far
    // the player sprints. Commit-to-pull rather than a radius re-check avoids
    // the "I walked over it and it only half chased me" case.
    if (pk.vx === 0 && d2 <= magnet * magnet) pk.vx = 1;
    if (pk.vx !== 0) {
      const n = norm(dx, dy);
      const pull = idiv(PICKUP_PULL * POS, VEC * TICK_HZ);
      pk.x += idiv(n.x * pull, 1);
      pk.y += idiv(n.y * pull, 1);
      if (pk.vx > 0 && pk.vx < 200) pk.vx++;
    }
      // XP earned across the arena remains available through the boss fight.
      if (pk.t > (run.mode === 'campaign' ? 6 * 60 * 60 : 90 * 60)) run.pickups.splice(i, 1);
  }

  for (let i = run.chests.length - 1; i >= 0; i--) {
    const ch = run.chests[i];
    ch.t++;
    const cr = PLAYER_R + 16 * POS;
    if (dist2(ch.x, ch.y, p.x, p.y) <= cr * cr) {
      run.chests.splice(i, 1);
      openChest(run);
    }
  }

  updateHazards(run);
  for (let i = run.enemies.length - 1; i >= 0; i--) {
    if (run.enemies[i].dead) run.enemies.splice(i, 1);
  }
  expireFx(run);

  run.tick++;
  run.score += 1;
  if (run.mode === 'endless') {
    run.stageDiff = 100 + run.cycle * ENDLESS.diffPerCycle;
    const bi = ENDLESS.biomes[run.cycle % ENDLESS.biomes.length];
    if (bi === run.biome) { /* keep */ } else { run.biome = bi; }
  }
  if (run.phase === 'running' && p.xp >= p.xpNext) offerDraft(run);
}

export function stepRun(run: Run, input: InputFrame): void {
  if (run.phase === 'running' || run.phase === 'reaper') stepRunning(run, input);
}

// ------------------------------------------------------------------ progression
function grantXp(run: Run, v: number): void {
  run.player.xp += v;
  run.score += v * 2;
  addFx(run, 'pickup', run.player.x, run.player.y, v, 0);
}

function armUpgradeDesc(pattern: string, level: number): string {
  const parts = [`LEVEL ${level}`, '+26% DAMAGE', '+8% REACH'];
  if (['projectile', 'arc', 'zone', 'heal', 'reflect', 'mine', 'boomerang', 'rain', 'radial', 'line', 'random'].includes(pattern)) {
    parts.push('7% FASTER');
  }
  if ((level === 4 || level === 7) && ['projectile', 'orbit', 'pet', 'mine', 'boomerang', 'rain', 'radial', 'random'].includes(pattern)) {
    parts.push('+1 STRIKE');
  }
  if (level === 3 || level === 5 || level === 7) parts.push('VFX ASCENDS');
  return parts.join('  ·  ');
}

export const DRAFT_REROLLS_PER_STAGE = 6;

function draftKey(option: DraftOption): string {
  return `${option.type}:${option.arm}:${option.passive}`;
}

function draftWeight(run: Run, option: DraftOption): number {
  if (option.type === 'arm-up') {
    const weapon = run.player.weapons.find((w) => w.kind === option.arm);
    return 24 + Math.min(8, (weapon?.level || 1) * 2);
  }
  if (option.type === 'passive') {
    const level = run.player.passives[option.passive] || 0;
    const recipeMatch = run.player.weapons.some((w) => (
      !w.evolved && w.level >= 4 && ARMS[w.kind].evoPassive === option.passive
    ));
    if (recipeMatch) return 6;
    return level > 0 ? 4 : 2;
  }
  if (option.type === 'arm-new') return 3;
  if (option.type === 'evolve') return 12;
  return 1;
}

/** Deterministic weighted sampling without replacement. Owned upgrades remain
 * easier to pursue, but no skill is force-inserted into every level-up hand. */
function randomizedDraftOrder(run: Run, pool: DraftOption[]): DraftOption[] {
  const previous = new Set(run.draft.map(draftKey));
  const fresh = pool.filter((option) => !previous.has(draftKey(option)));
  // A reroll replaces the whole hand when enough alternatives exist. This is
  // the visible promise of a reroll, rather than paying a charge for repeats.
  const remaining = (fresh.length >= 3 ? fresh : pool).slice();
  const ordered: DraftOption[] = [];
  while (remaining.length > 0) {
    let total = 0;
    for (let i = 0; i < remaining.length; i++) total += draftWeight(run, remaining[i]);
    let roll = rngInt(run.rng, total);
    let picked = 0;
    for (; picked < remaining.length - 1; picked++) {
      const weight = draftWeight(run, remaining[picked]);
      if (roll < weight) break;
      roll -= weight;
    }
    ordered.push(remaining[picked]);
    remaining.splice(picked, 1);
  }
  return ordered;
}

/** Generate a fresh three-card hand without awarding another level or stat point. */
function buildDraft(run: Run): void {
  const p = run.player;
  const pool: DraftOption[] = [];
  const owned = new Set(p.weapons.map((w) => w.kind));
  for (const w of p.weapons) {
    const d = ARMS[w.kind];
    if (w.evolved === false && w.level < 8) {
      const nextLevel = w.level + 1;
      pool.push({ type: 'arm-up', arm: w.kind, passive: '', label: d.name + ' +', desc: armUpgradeDesc(d.pattern, nextLevel), icon: d.icon, level: nextLevel });
    }
  }
  if (p.weapons.length < MAX_ARMS) {
    for (let k = 0; k < ARMS.length; k++) {
      if (owned.has(k)) continue;
      if (isFusionArm(k)) continue;      // fusions are earned, never drafted
      const d = ARMS[k];
      if (d.unlockStage !== undefined && run.stage < d.unlockStage) continue;
      pool.push({ type: 'arm-new', arm: k, passive: '', label: d.name, desc: d.desc, icon: d.icon });
    }
  }
  let passiveCount = 0;
  for (let i = 0; i < PASSIVES.length; i++) {
    if ((p.passives[PASSIVES[i].id] || 0) > 0) passiveCount++;
  }
  for (const pas of PASSIVES) {
    const lv = p.passives[pas.id] || 0;
    if (lv >= pas.max) continue;
    if (lv === 0 && passiveCount >= MAX_PASSIVES) continue;
    pool.push({ type: 'passive', arm: -1, passive: pas.id, label: pas.name, desc: pas.desc, icon: pas.icon, level: lv + 1 });
  }
  if (pool.length === 0) {
    pool.push({ type: 'heal', arm: -1, passive: '', label: 'Ambrosia', desc: 'Restore 40 health', icon: '♥' });
    pool.push({ type: 'gold', arm: -1, passive: '', label: 'Drachma', desc: 'Gain 60 gold', icon: '$' });
  }
  const order = randomizedDraftOrder(run, pool);
  run.draft = [];

  // Evolution remains strongly weighted, but still participates in the same
  // random draw so the selection screen never becomes a scripted sequence.
  for (let i = 0; i < order.length && run.draft.length < 3; i++) {
    const option = order[i];
    if (run.draft.includes(option)) continue;
    run.draft.push(option);
  }
  run.phase = 'levelup';
}

export function offerDraft(run: Run): void {
  // Points arrive with the panel, not after it: a draft that opens showing
  // "0 points" is a draft where you cannot spend anything.
  run.player.statPoints += STAT_POINTS_PER_LEVEL;
  buildDraft(run);
}

/** Spend one of this stage's six refreshes and replace the whole draft hand. */
export function rerollDraft(run: Run): boolean {
  if (run.phase !== 'levelup' || run.draftRerolls <= 0) return false;
  run.draftRerolls--;
  buildDraft(run);
  return true;
}

/** Persistent player areas use weapon-slot-derived ids. Any fusion reindexes
 * those slots, so discard the permanent instances and let surviving weapons
 * recreate them on their next fire tick. This also prevents consumed pets and
 * auras from surviving their ingredients. */
function resetPersistentWeaponAreas(run: Run): void {
  for (let i = run.areas.length - 1; i >= 0; i--) {
    const a = run.areas[i];
    if (a.owner === 'player' && a.life >= 999999) run.areas.splice(i, 1);
  }
}

/** Opening a chest: evolve an eligible weapon, otherwise grant a reward. */
export function openChest(run: Run): void {
  const p = run.player;
  rollChestUnique(run);

  // 1. UNION: all listed parts by default, or the recipe's required number.
  // Candidate order is weapon-slot order, making subset recipes deterministic.
  for (let u = 0; u < UNIONS.length; u++) {
    const un = UNIONS[u];
    const needed = un.required === undefined ? un.parts.length : un.required;
    const eligible: number[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < p.weapons.length; i++) {
      const w = p.weapons[i];
      if (w.level < 8 || (w.evolved && un.allowEvolved !== true)) continue;
      const id = ARMS[w.kind].id;
      if (un.parts.includes(id) === false || seen.has(id)) continue;
      seen.add(id);
      eligible.push(i);
    }
    if (needed < 2 || eligible.length < needed) continue;
    const resultKind = ARMS.findIndex((a) => a.id === un.result);
    if (resultKind < 0) continue;
    // Consume exactly the required count and install the fusion in the first
    // selected slot. Extra qualifying parts remain in the loadout.
    const selected = eligible.slice(0, needed);
    const keep = selected[0];
    for (let i = selected.length - 1; i >= 1; i--) p.weapons.splice(selected[i], 1);
    p.weapons[keep] = { kind: resultKind, level: 9, cd: 0, evolved: true, t: 0 };
    resetPersistentWeaponAreas(run);
    addFx(run, 'evolve', p.x, p.y, 5, resultKind);
    recomputeStats(run);
    return;
  }

  // 2. EVOLUTION: one weapon at max plus its paired passive.
  for (const w of p.weapons) {
    const d = ARMS[w.kind];
    const evoPassive = p.passives[d.evoPassive] || 0;
    if (w.evolved === false && w.level >= 8 && evoPassive >= 3) {
      w.evolved = true;
      w.level = 9;
      addFx(run, 'evolve', p.x, p.y, 3, w.kind);
      recomputeStats(run);
      return;
    }
  }
  p.gold += 50;
  p.hp = Math.min(p.maxHp, p.hp + 20);
  addFx(run, 'heal', p.x, p.y, 20, 0);
}

export function chooseUpgrade(run: Run, idx: number): void {
  const opt = run.draft[idx];
  if (opt === undefined) return;
  const p = run.player;
  if (opt.type === 'arm-new') {
    p.weapons.push({ kind: opt.arm, level: 1, cd: 20, evolved: false, t: 0 });
  } else if (opt.type === 'arm-up') {
    for (const w of p.weapons) { if (w.kind === opt.arm) w.level++; }
  } else if (opt.type === 'evolve') {
    for (const w of p.weapons) { if (w.kind === opt.arm) { w.evolved = true; w.level = 9; } }
    addFx(run, 'evolve', p.x, p.y, 3, opt.arm);
  } else if (opt.type === 'heal') {
    p.hp = Math.min(p.maxHp, p.hp + 40);
  } else if (opt.type === 'gold') {
    p.gold += 60;
  } else if (opt.type === 'passive') {
    p.passives[opt.passive] = (p.passives[opt.passive] || 0) + 1;
  }
  p.level++;
  p.xp -= p.xpNext;
  p.xpNext = xpForLevel(p.level);
  recomputeStats(run);
  run.draft = [];
  if (p.xp >= p.xpNext) offerDraft(run);
  else run.phase = 'running';
}

function spawnReaper(run: Run): void {
  run.reaper = true;
  run.survived = true;
  run.enemies.length = 0;
  run.projectiles.length = 0;
  const p = randPos(run, 560 * POS);
  const hp = 9999999;
  const e: Enemy = {
    id: run.nextId++, kind: 2000, x: p.x, y: p.y, vx: 0, vy: 0, hp, maxHp: hp,
    r: 34 * POS, speed: 96, dmg: 9999, xp: 0, ai: 'boss', t: 0, contactCd: 0,
    hitFlash: 0, slow: 0, burn: 0, burnCd: 0, boss: true, elite: true, phase: 0,
    atkCd: 999999, chargeT: 0, dead: false, split: 0, stealth: 0, armor: 0, flee: 0, drag: 0,
  };
  run.enemies.push(e);
  run.phase = 'reaper';
  addFx(run, 'boss', e.x, e.y, 3, 4);
}

// ------------------------------------------------------------------ hazards
function buildHazards(run: Run, stageIndex: number): void {
  const st = STAGES[clamp(stageIndex, 0, STAGES.length - 1)];
  const lo = 400 * POS, hi = ARENA * POS - 400 * POS;
  for (let i = 0; i < st.pools; i++) {
    const x = lo + rngInt(run.rng, Math.max(1, hi - lo));
    const y = lo + rngInt(run.rng, Math.max(1, hi - lo));
    const r = (st.poolR + rngInt(run.rng, 60)) * POS;
    // keep the spawn point clear
    if (dist2(x, y, run.player.x, run.player.y) < (420 * POS) * (420 * POS)) continue;
    run.hazards.push({
      id: run.nextId++, kind: st.hazard, x, y, r,
      dmg: st.poolDmg, slow: st.poolSlow, t: rngInt(run.rng, 60), phase: rngInt(run.rng, 64),
    });
  }
}

function updateHazards(run: Run): void {
  const p = run.player;
  for (let i = 0; i < run.hazards.length; i++) {
    const h = run.hazards[i];
    h.t++;
    if (h.t % 60 !== 0) continue;
    const rr = h.r;
    if (dist2(p.x, p.y, h.x, h.y) <= (rr + PLAYER_R) * (rr + PLAYER_R)) {
      if (h.dmg > 0) hurtPlayer(run, h.dmg);
      // Hazards with a slow value (bramble thickets) used to have a dead
      // no-op statement here (`p.invuln = p.invuln;`). There is no player-slow
      // mechanic in the sim, and adding one would change committed state, so
      // the slow is intentionally unimplemented: the damage is the hazard.
    }
    // the pools bite the horde too - kiting into lava is a real tactic
    if (h.dmg > 0) {
      const cand = nearby(h.x, h.y, scratch, Math.max(1, idiv(rr, GRID * POS) + 1));
      for (let ci = 0; ci < cand.length; ci++) {
        const e = run.enemies[cand[ci]];
        if (e === undefined || e.dead) continue;
        if (dist2(e.x, e.y, h.x, h.y) <= rr * rr) damageEnemy(run, e, h.dmg * 2, false, 0, 0, 0);
      }
    }
  }
}

/** Called when an endless run ends. Returns what was kept and what was lost. */
export function resolveEndlessDeath(run: Run): { secured: string[]; lost: string[] } {
  const lost = run.runLoot.slice();
  run.runLoot.length = 0;
  return { secured: run.securedLoot.slice(), lost };
}

/** Spend Dinar to stand back up. Marks the run as revived.
 * Paid revival is a value-bearing action: unavailable in the off-chain
 * playtest; the on-chain release mode owns re-enabling it. */
export function reviveRun(run: Run): boolean {
  if (REAL_VALUE_ENABLED === false) return false;
  const p = run.player;
  if (run.phase === 'victory') return false;
  run.revives++;
  run.revived = true;
  p.hp = p.maxHp;
  p.invuln = 180;
  run.phase = 'running';
  // clear the immediate area so you are not instantly killed again
  for (let i = run.enemies.length - 1; i >= 0; i--) {
    const e = run.enemies[i];
    const d2 = dist2(e.x, e.y, p.x, p.y);
    if (d2 < (420 * POS) * (420 * POS) && e.boss === false) run.enemies.splice(i, 1);
  }
  run.projectiles.length = 0;
  addFx(run, 'evolve', p.x, p.y, 5, 0);
  return true;
}

export { reviveCost, endlessCycleObol };

// ------------------------------------------------------------------ lifecycle
/** Every champion opens with something they can kill at range.
 *  A melee-only or aura-only start meant the first thirty seconds were
 *  unplayable: enemies closed in and there was no way to answer them. */
function buildStartingWeapons(startArm: number, armLevel: number): WeaponInst[] {
  const sig: WeaponInst = {
    kind: startArm, level: clamp(armLevel, 1, 8), cd: 0, evolved: false, t: 0,
  };
  const pat = ARMS[startArm] === undefined ? 'projectile' : ARMS[startArm].pattern;
  const hasRanged = pat === 'projectile' || pat === 'boomerang' || pat === 'beam';
  if (hasRanged) return [sig];
  const stone: WeaponInst = { kind: MORTAL_ARM, level: 1, cd: 0, evolved: false, t: 0 };
  return [stone, sig];
}

export function createRun(
  seed: number, startArm = 0, charIndex = -1, stageIndex = 0,
  itemBonus: Partial<PlayerStats> = {}, itemStartArm = -1, mode: 'campaign' | 'endless' = 'campaign',
  startStatPoints = 0, startArmLevel = 1, carry?: CampaignBuild,
): Run {
  const stg = STAGES[clamp(stageIndex, 0, STAGES.length - 1)];
  const bonus: Partial<PlayerStats> = Object.assign(
    {}, charIndex >= 0 ? CHARACTERS[charIndex].bonus : {}, itemBonus,
  );
  if (charIndex >= 0) startArm = CHARACTERS[charIndex].startArm;
  if (itemStartArm >= 0) startArm = itemStartArm;
  const base: PlayerStats = Object.assign(zeroStats(), bonus);
  const stageTicks = mode === 'endless' ? 0 : stg.minutes * 60 * 60;
  const firstBossTick = ENDLESS.bossEvery * 60 * 60;
  const maxHp = 150 + (base.maxhp || 0);
  const p = {
    x: idiv(ARENA * POS, 2), y: idiv(ARENA * POS, 2), vx: 0, vy: 0,
    hp: maxHp, maxHp, fx: VEC, fy: 0,
    level: 1, xp: 0, xpNext: xpForLevel(1),
    weapons: buildStartingWeapons(startArm, startArmLevel),
    passives: {} as Record<string, number>,
    dashT: 0, dashCd: 0, invuln: 60, regenAcc: 0, hitFlash: 0,
    kills: 0, gold: 0,
    // Deeper realms are entered by a hero who has already lived a life: the
    // stat points scale with the depth so a fresh Act II run is not a level-1
    // character walking into 400% enemies.
    statPoints: startStatPoints, alloc: {} as Record<string, number>,
  };
  if (mode === 'campaign' && carry?.nextStage === stageIndex && carry.charIndex === charIndex &&
      stageIndex > 0 && Array.isArray(carry.weapons) && carry.weapons.length > 0) {
    p.level = clamp(Math.trunc(carry.level || 1), 1, 200);
    p.xpNext = xpForLevel(p.level);
    // A boss can die on the same tick as an XP pickup; preserve any queued
    // level-up rather than silently shaving XP at the realm boundary.
    p.xp = clamp(Math.trunc(carry.xp || 0), 0, 1_000_000);
    const seen = new Set<number>();
    const weapons = carry.weapons.filter((w) => Number.isInteger(w.kind) && ARMS[w.kind] !== undefined &&
      Number.isInteger(w.level) && w.level >= 1 && w.level <= (isFusionArm(w.kind) ? 9 : 8) &&
      !seen.has(w.kind) && (seen.add(w.kind), true)).slice(0, MAX_ARMS);
    if (weapons.length > 0) p.weapons = weapons.map((w) => ({ kind: w.kind, level: w.level,
      evolved: Boolean(w.evolved), cd: 0, t: 0 }));
    p.passives = Object.fromEntries(PASSIVES.filter((d) => Number.isInteger(carry.passives?.[d.id]) &&
      carry.passives[d.id] > 0).slice(0, MAX_PASSIVES).map((d) =>
      [d.id, clamp(carry.passives[d.id], 1, d.max)]));
    p.alloc = Object.fromEntries(STATS.filter((d) => Number.isInteger(carry.alloc?.[d.id]) &&
      carry.alloc[d.id] > 0).map((d) => [d.id, clamp(carry.alloc[d.id], 1, d.max)]));
    p.statPoints = clamp(Math.trunc(carry.statPoints || 0), 0, 400);
  }
  const run: Run = {
    seed, rng: rngFromSeed(seed), tick: 0, phase: 'running', player: p,
    enemies: [], projectiles: [], areas: [], pickups: [], chests: [], hazards: [], fx: [], draft: [],
    draftRerolls: DRAFT_REROLLS_PER_STAGE,
    biome: stg.biome, stage: clamp(stageIndex, 0, STAGES.length - 1), bossIdx: 0, minibossIdx: 0,
    spawnAccMilli: 0, spawnCd: 0, nextId: 1,
    stageTicks, stageDiff: mode === 'endless' ? 100 : stg.diff,
    bossSpawned: false, bossDead: false, clearTime: 0,
    mode, cycle: 0, nextBossTick: firstBossTick,
    securedLoot: [], runLoot: [], revived: false, revives: 0, obolGathered: 0, lootFloor: 0,
    score: 0, survived: false, reaper: false, elitesKilled: 0, bossesKilled: 0, damageDealt: 0, damageTaken: 0,
    st: zeroStats(),
    base,
    version: 1,
  };
  recomputeStats(run);
  p.hp = p.maxHp;
  buildHazards(run, mode === 'endless' ? 1 : stageIndex);
  return run;
}

export function campaignBuildFromVictory(run: Run, charIndex: number): CampaignBuild | null {
  if (run.mode !== 'campaign' || run.phase !== 'victory' || run.stage + 1 >= STAGES.length) return null;
  const p = run.player;
  return {
    nextStage: run.stage + 1, charIndex, level: p.level, xp: p.xp,
    weapons: p.weapons.map((w) => ({ kind: w.kind, level: w.level, evolved: w.evolved })),
    passives: { ...p.passives }, statPoints: p.statPoints, alloc: { ...p.alloc },
  };
}

export function hashState(run: Run): string {
  let h = 0x811c9dc5;
  const mix = (v: number): void => {
    h ^= (v | 0) & 0xffffffff;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  mix(run.tick); mix(run.rng.a); mix(run.rng.b); mix(run.rng.c); mix(run.rng.d);
  mix(run.player.x); mix(run.player.y); mix(run.player.hp); mix(run.player.xp);
  mix(run.player.level); mix(run.score); mix(run.enemies.length); mix(run.projectiles.length);
  mix(run.pickups.length); mix(run.player.kills);
  for (let i = 0; i < run.enemies.length; i++) {
    const e = run.enemies[i];
    mix(e.id); mix(e.x); mix(e.y); mix(e.hp);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Sensible spending order for the headless bot / balance harness. */
export const AUTO_STAT_ORDER = [
  'might', 'vigour', 'haste', 'swiftness', 'fortune',
];

/** Spend every available point in the given order. Used by tests and the bot. */
export function autoSpendStats(run: Run, order: string[] = AUTO_STAT_ORDER): void {
  let guard = 0;
  while (run.player.statPoints > 0 && guard < 5000) {
    guard++;
    let spent = false;
    for (let i = 0; i < order.length; i++) {
      if (spendStat(run, order[i])) { spent = true; break; }
    }
    if (spent === false) break;
  }
}

/** How far this build actually needs to be from a target.
 *  A melee-arm bot that kites at 150px can never land a hit, which silently
 *  invalidates any balance measurement for short-range builds. */
export function engageRange(run: Run): number {
  let best = 45;
  for (let i = 0; i < run.player.weapons.length; i++) {
    const w = run.player.weapons[i];
    const def = ARMS[w.kind];
    if (def.pattern === 'projectile' || def.pattern === 'boomerang' || def.pattern === 'beam') {
      best = Math.max(best, 420);
    } else if (def.pattern === 'pet') {
      best = Math.max(best, 220);
    } else {
      best = Math.max(best, def.radius);
    }
  }
  return best;
}

export function autoInput(run: Run): InputFrame {
  const p = run.player;

  // 1. do not stand in something that hurts
  for (let i = 0; i < run.hazards.length; i++) {
    const h = run.hazards[i];
    if (h.dmg <= 0) continue;
    const dx = p.x - h.x, dy = p.y - h.y;
    const d2 = dx * dx + dy * dy;
    const near = h.r + 70 * POS;
    if (d2 < near * near) {
      return { mx: dx > 0 ? 1 : -1, my: dy > 0 ? 1 : -1, dash: true };
    }
  }

  // 2. something on top of us - disengage
  let best: Enemy | null = null;
  let bd = Infinity;
  for (let i = 0; i < run.enemies.length; i++) {
    const e = run.enemies[i];
    const d = dist2(e.x, e.y, p.x, p.y);
    if (d < bd) { bd = d; best = e; }
  }
  if (best !== null && bd < (78 * POS) * (78 * POS)) {
    return {
      mx: best.x < p.x ? 1 : -1,
      my: best.y < p.y ? 1 : -1,
      dash: bd < (52 * POS) * (52 * POS),
    };
  }

  // 3. collect XP. A bot that kites forever never levels, which silently
  //    invalidates every measurement of the power curve.
  // Only detour for gems that are already NEARBY. Chasing a gem across the
  // whole arena is not how anyone plays, and it drags the bot away from the
  // horde, which silently hides whether the screen actually fills up.
  const NEAR = 300;
  let tx = 0, ty = 0, have = false;
  let pd = Infinity;
  for (let i = 0; i < run.pickups.length; i++) {
    const pk = run.pickups[i];
    const d = dist2(pk.x, pk.y, p.x, p.y);
    if (d < pd && d < (NEAR * POS) * (NEAR * POS)) { pd = d; tx = pk.x; ty = pk.y; have = true; }
  }
  if (have) {
    const d = idiv(isqrt(pd), POS);
    if (d > 26) return { mx: tx > p.x ? 1 : -1, my: ty > p.y ? 1 : -1, dash: false };
  }

  // 4. otherwise hold the horde at arm's length
  if (best !== null) {
    const d = idiv(isqrt(bd), POS);
    if (d > 150) return { mx: best.x > p.x ? 1 : -1, my: best.y > p.y ? 1 : -1, dash: false };
    if (d < 74) return { mx: best.x < p.x ? 1 : -1, my: best.y < p.y ? 1 : -1, dash: false };
    // in the pocket: drift, so the horde stays on screen instead of trailing us
    return { mx: run.tick % 120 < 60 ? 1 : -1, my: run.tick % 240 < 120 ? 1 : -1, dash: false };
  }
  return { mx: run.tick % 240 < 120 ? 1 : -1, my: run.tick % 480 < 240 ? 1 : -1, dash: false };
}

/** Test helper: inject N enemies around the player to stress the sim. */
export function spawnMany(run: Run, n: number): void {
  for (let i = 0; i < n; i++) {
    const a = (i * 37) % 64;
    const d = rot(VEC, 0, a);
    const dist = (200 + (i % 40) * 12) * POS;
    const x = clamp(run.player.x + idiv(d.x * dist, VEC), 0, ARENA * POS);
    const y = clamp(run.player.y + idiv(d.y * dist, VEC), 0, ARENA * POS);
    spawnEnemyAt(run, i % ENEMIES.length, x, y, 1);
  }
}
