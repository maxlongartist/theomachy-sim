import type { RngState } from './rng.js';

export type Vec2 = { x: number; y: number };

export interface InputFrame {
  mx: number;
  my: number;
  dash: boolean;
}

export interface WeaponInst {
  kind: number;
  level: number;
  cd: number;
  evolved: boolean;
  t: number;
}

/** A cleared campaign realm's build, ready for the immediately following realm. */
export interface CampaignBuild {
  nextStage: number;
  charIndex: number;
  level: number;
  xp: number;
  weapons: Pick<WeaponInst, 'kind' | 'level' | 'evolved'>[];
  passives: Record<string, number>;
  statPoints: number;
  alloc: Record<string, number>;
}

export interface Player {
  x: number; y: number;
  vx: number; vy: number;
  hp: number; maxHp: number;
  fx: number; fy: number;
  level: number; xp: number; xpNext: number;
  weapons: WeaponInst[];
  passives: Record<string, number>;
  dashT: number; dashCd: number;
  invuln: number;
  regenAcc: number;
  hitFlash: number;
  kills: number;
  gold: number;
  statPoints: number;
  alloc: Record<string, number>;
}

export type AiKind = 'chase' | 'zigzag' | 'charger' | 'dasher' | 'orbiter' | 'ranged' | 'boss'
  | 'phaser'    // fades out, cannot be hit, reappears closer
  | 'healer'    // mends nearby allies; the priority target
  | 'puller'    // drags the player toward itself
  | 'slammer'   // telegraphed ground pound
  | 'leaper'    // blinks toward the player in bursts
  | 'volley';   // fires a three-shot spread

export interface Enemy {
  id: number;
  kind: number;
  x: number; y: number;
  vx: number; vy: number;
  hp: number; maxHp: number;
  r: number;
  speed: number;
  dmg: number;
  xp: number;
  ai: AiKind;
  t: number;
  contactCd: number;
  hitFlash: number;
  slow: number;
  burn: number; burnCd: number;
  boss: boolean;
  elite: boolean;
  isRealmBoss?: boolean;
  phase: number;
  atkCd: number;
  chargeT: number;
  dead: boolean;
  split: number;
  stealth: number;
  armor: number;
  /** Fear: while positive the enemy flees the player instead of chasing. */
  flee: number;
  /** Pulled toward a gravity well: position only, not AI. */
  drag: number;
}

export interface Projectile {
  id: number;
  x: number; y: number;
  vx: number; vy: number;
  r: number;
  dmg: number;
  pierce: number;
  life: number;
  homing: number;
  chain: number;
  hostile: boolean;
  hits: number[];
  kind: number;
  spin: number;
  lvl: number;
  evo: number;
  /** boomerang: ticks travelling outward before it turns and comes home. */
  back: number;
  /** mines/pets use this as a generic timer. */
  t: number;
}

export interface Area {
  id: number;
  kind: 'orbit' | 'aura' | 'zone' | 'pulse' | 'beam' | 'pet' | 'mine' | 'sweep';
  x: number; y: number;
  r: number;
  dmg: number;
  every: number; cd: number;
  life: number;
  blades: number;
  spin: number; rot: number;
  owner: 'player' | 'enemy';
  follow: boolean;
  slow: number;
  /** beam / sweep: aim angle in rotation-table steps. */
  aim: number;
  /** beam: length in internal units. sweep: angular speed. */
  len: number;
  /** pet: independent position and chase target. */
  px: number; py: number;
  chase: number;
  /** pet chain attacks: enemy ids already struck in the current sequence. */
  hits: number[];
  /** mine: ticks before it arms, then it detonates on contact. */
  arm: number;
  /** zone variants: fear applied per hit, drag strength (can be negative). */
  fear: number;
  drag: number;
  /** visuals: which weapon sprite to draw. */
  art: number;
  hue: number;
}

export interface Pickup {
  id: number;
  kind: 'xp' | 'heal';
  x: number; y: number;
  vx: number; vy: number;
  value: number;
  t: number;
}

export interface Chest {
  id: number;
  x: number; y: number;
  t: number;
}

export interface FxEvent {
  type: 'hit' | 'kill' | 'levelup' | 'heal' | 'boom' | 'boss' | 'evolve' | 'dash' | 'pickup' | 'playerhurt' | 'mute' | 'money' | 'hypurr';
  x: number; y: number;
  v: number;
  k: number;
  life: number;
}

export type HazardKind = 'lava' | 'water' | 'void' | 'ice' | 'bramble';

export interface Hazard {
  id: number;
  kind: HazardKind;
  x: number; y: number;
  r: number;
  dmg: number;
  slow: number;
  t: number;
  phase: number;
}

export type Phase = 'running' | 'levelup' | 'dead' | 'victory' | 'reaper';

export interface DraftOption {
  type: 'arm-new' | 'arm-up' | 'passive' | 'evolve' | 'heal' | 'gold';
  arm: number;
  passive: string;
  label: string;
  desc: string;
  icon: string;
  level?: number;
}

export interface PlayerStats {
  might: number;
  area: number;
  cooldown: number;
  speed: number;
  armor: number;
  regen: number;
  greed: number;
  luck: number;
  magnet: number;
  maxhp: number;
  projAdd: number;
  duration: number;
  dashCharges: number;
  aegis: number;
  crit: number;      // percent chance
  critDmg: number;   // percent bonus damage on a crit (100 = double)
}

export interface Run {
  seed: number;
  rng: RngState;
  tick: number;
  phase: Phase;
  player: Player;
  enemies: Enemy[];
  projectiles: Projectile[];
  areas: Area[];
  pickups: Pickup[];
  chests: Chest[];
  hazards: Hazard[];
  fx: FxEvent[];
  draft: DraftOption[];
  /** Draft refreshes left for this stage. A fresh stage always starts with six. */
  draftRerolls: number;
  biome: number;
  stage: number;
  bossIdx: number;
  minibossIdx: number;
  stageTicks: number;
  stageDiff: number;
  bossSpawned: boolean;
  bossDead: boolean;
  clearTime: number;
  mode: 'campaign' | 'endless';
  cycle: number;            // endless: how many bosses felled
  nextBossTick: number;     // endless: when the next cycle boss descends
  securedLoot: string[];    // dropped relics that are safe
  runLoot: string[];        // dropped relics that are lost on death
  revived: boolean;
  revives: number;
  obolGathered: number;
  /** Endless: the minimum roll quality earned so far this run. */
  lootFloor: number;
  /** Spawn accumulator in thousandths of an enemy. Integer, no fractions. */
  spawnAccMilli: number;
  spawnCd: number;
  nextId: number;
  score: number;
  survived: boolean;
  reaper: boolean;
  elitesKilled: number;
  bossesKilled: number;
  damageDealt: number;
  damageTaken: number;
  st: PlayerStats;
  base: PlayerStats;
  version: number;
}

export interface ArmDef {
  id: string;
  god: string;
  name: string;
  icon: string;
  pattern: 'projectile' | 'arc' | 'orbit' | 'aura' | 'random' | 'heal' | 'zone' | 'reflect'
    | 'beam' | 'sweep' | 'pet' | 'pull' | 'fear' | 'mine' | 'boomerang'
    | 'rain' | 'radial' | 'line';
  /** Optional deterministic pixel-art logo used by draft cards and weapon slots. */
  iconSprite?: string;
  evoPassive: string;
  evoName: string;
  evoDesc: string;
  dmg: number;
  cd: number;
  count: number;
  countMax: number;
  speed: number;
  pierce: number;
  radius: number;
  life: number;
  homing: number;
  chain: number;
  every: number;
  blades: number;
  slow: number;
  heal: number;
  knock: number;
  desc: string;
  /** Only obtainable by fusing two maxed weapons. Never offered in the draft. */
  union?: boolean;
  fearOverride?: boolean;
  /** Realm index where this blessing enters the draft pool. */
  unlockStage?: number;
}

export interface EnemyDef {
  id: string;
  name: string;
  hp: number;
  speed: number;
  dmg: number;
  xp: number;
  r: number;
  ai: AiKind;
  armor: number;
  split: number;
  elite: boolean;
  color: number;
}

export interface BossDef {
  id: string;
  name: string;
  god: string;
  hp: number;
  speed: number;
  dmg: number;
  r: number;
  xp: number;
  color: number;
  attacks: ('radial' | 'volley' | 'summon' | 'charge' | 'spiral' | 'slam' | 'beam')[];
}
