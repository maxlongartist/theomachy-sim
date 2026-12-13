// Persistent progression: stage clears, unlocks, Drachma, inventory.
//
// NOTE ON OWNERSHIP: items are recorded here as durable, uniquely-identified
// possessions, which is the shape the on-chain layer needs later. Nothing is
// minted yet - per docs/04 Gate A, no token or NFT ships before the game
// retains players. `tradeable: true` marks the tier that becomes an NFT.
import {
  CHARACTERS, ITEMS, ITEM_BY_ID, STAGES, DROP_TABLE, RARITY_COLOR, endlessCycleObol,
  TREASURE_BY_TIER, rollTreasureTier,
} from './content.js';
import { REAL_VALUE_ENABLED, LOCAL_CURRENCY_LABEL } from './release.js';
import type { ItemDef, Rarity, TreasureTier } from './content.js';
import type { CampaignBuild, PlayerStats } from './types.js';
import { rngFromSeed, rngInt, rngChance } from './rng.js';
import type { RngState } from './rng.js';

/** One rolled instance of an item. The values are what you actually chase. */
export interface ItemRoll {
  affixes: Record<string, number>;
  /** 0-100: how close this roll sits to the top of every range. */
  power: number;
}

export interface OwnedItem {
  itemId: string;
  /** Local instance id. Not stable across saves - do not use for minting. */
  uid: string;
  /** Canonical, deterministic on-chain identity. THIS is what gets minted. */
  tokenId?: string;
  /** Rolled values. Absent on shop-bought items, which are fixed. */
  roll?: ItemRoll;
  /** Chest provenance controls whether this exact roll is NFT-eligible. */
  treasureTier?: TreasureTier;
  obtainedAt: number;
  fromStage: number;
  attuned?: boolean;
  /** Hephaestus forge rank. Kept on the instance so traded rolls retain rank. */
  upgrade?: number;
}

export interface SaveData {
  version: number;
  obol: number;      // off-chain, non-transferable, earned by playing
  dinar: number;      // non-transferable playtest points; never proof of token ownership
  /** Non-transferable forge catalyst earned inside the game. */
  oridecon: number;
  cleared: number[];
  unlockedChars: string[];
  owned: OwnedItem[];
  equippedWeapon: string;
  equippedArmor: string;
  equippedRelics: string[];
  runs: number;
  totalKills: number;
  bestScore: number;
  seenStages: number[];
  playerName: string;
  board: BoardEntry[];
  bestCycle: number;
  daily: Record<string, number>;   // dayKey -> best score
  dailyPlayed: string[];           // days already attempted
  dailyBoardStore?: Record<string, BoardEntry[]>;
  /** Cosmetic/lore discoveries. Never enters combat or payout calculation. */
  foundSecrets: string[];
  /** Last victorious build per champion; only used in the next realm. */
  campaignBuilds?: Record<string, CampaignBuild>;
}

/** One leaderboard row. The shape a server would store verbatim. */
export interface BoardEntry {
  name: string;
  score: number;
  cycle: number;
  kills: number;
  level: number;
  mode: 'campaign' | 'endless' | 'daily';
  /** For daily entries, which day they belong to. */
  day?: string;
  /** A revived run cannot post to the board. */
  revived: boolean;
  at: number;
}

export const SAVE_VERSION = 3;

/** How many copies of the same relic you can hold. You keep the best rolls. */
export const STASH_PER_ITEM = 3;

export function newSave(): SaveData {
  return {
    version: SAVE_VERSION,
    obol: 0,
    dinar: 0,
    oridecon: 0,
    cleared: [],
    unlockedChars: CHARACTERS.filter((c) => c.unlockStage < 0).map((c) => c.id),
    owned: [],
    equippedWeapon: '',
    equippedArmor: '',
    equippedRelics: [],
    runs: 0,
    totalKills: 0,
    bestScore: 0,
    seenStages: [-1],
    playerName: 'MORTAL',
    board: [],
    bestCycle: 0,
    daily: {},
    dailyPlayed: [],
    dailyBoardStore: {},
    foundSecrets: [],
    campaignBuilds: {},
  };
}

// ------------------------------------------------------------------ unlocks
export function isStageUnlocked(save: SaveData, index: number): boolean {
  const st = STAGES[index];
  if (st === undefined) return false;
  if (st.unlockAfter < 0) return true;
  return save.cleared.indexOf(st.unlockAfter) >= 0;
}

export function isStageCleared(save: SaveData, index: number): boolean {
  return save.cleared.indexOf(index) >= 0;
}

export function isCharUnlocked(save: SaveData, id: string): boolean {
  if (save.unlockedChars.indexOf(id) >= 0) return true;
  const c = CHARACTERS.find((x) => x.id === id);
  if (c === undefined) return false;
  if (c.unlockStage < 0) return true;
  return save.cleared.indexOf(c.unlockStage) >= 0;
}

export function charUnlockLabel(id: string): string {
  const c = CHARACTERS.find((x) => x.id === id);
  if (c === undefined) return '';
  if (c.unlockStage < 0) return 'available';
  const st = STAGES[c.unlockStage];
  return 'clear ' + (st === undefined ? '?' : st.name);
}

/** Characters unlocked as a direct consequence of clearing `stage`. */
export function charsUnlockedBy(stageIndex: number): string[] {
  return CHARACTERS.filter((c) => c.unlockStage === stageIndex).map((c) => c.id);
}

// ------------------------------------------------------------------ economy
/** The owned instance of an item, if any. */
export function findOwned(save: SaveData, itemId: string): OwnedItem | undefined {
  for (const o of save.owned) if (o.itemId === itemId) return o;
  return undefined;
}

export function owns(save: SaveData, itemId: string): boolean {
  for (const o of save.owned) if (o.itemId === itemId) return true;
  return false;
}

export function findOwnedByUid(save: SaveData, uid: string): OwnedItem | undefined {
  for (const o of save.owned) if (o.uid === uid) return o;
  return undefined;
}

function rollPowerOf(o: OwnedItem): number {
  return o.roll === undefined ? 100 : o.roll.power;
}

/** Every owned instance of one relic, best roll first. */
export function instancesOf(save: SaveData, itemId: string): OwnedItem[] {
  const out: OwnedItem[] = [];
  for (const o of save.owned) if (o.itemId === itemId) out.push(o);
  out.sort((a, b) => rollPowerOf(b) - rollPowerOf(a));
  return out;
}

/** The power of your best copy, or -1 if you hold none. */
export function bestRoll(save: SaveData, itemId: string): number {
  const list = instancesOf(save, itemId);
  return list.length === 0 ? -1 : rollPowerOf(list[0]);
}

/**
 * Stash a newly found instance - the Diablo comparison loop.
 *  room in the stash            -> keep it
 *  full, and it beats the worst -> replace the worst
 *  full, and it is worse        -> auto-salvage into Obol
 */
export function stashInstance(
  save: SaveData, itemId: string, roll: ItemRoll | undefined, uid: string, fromStage: number,
): { kept: boolean; replaced: boolean; salvaged: number } {
  const list = instancesOf(save, itemId);
  const it = ITEM_BY_ID[itemId];
  const salvage = it === undefined ? 200 : (it.salvage || 200);
  const entry: OwnedItem = { itemId, uid, roll, obtainedAt: Date.now(), fromStage, attuned: true };

  if (list.length < STASH_PER_ITEM) {
    save.owned.push(entry);
    return { kept: true, replaced: false, salvaged: 0 };
  }
  const worst = list[list.length - 1];
  if (rollPowerOf(entry) > rollPowerOf(worst)) {
    const at = save.owned.indexOf(worst);
    if (at >= 0) save.owned.splice(at, 1);
    save.owned.push(entry);
    return { kept: true, replaced: true, salvaged: 0 };
  }
  save.obol += salvage;
  return { kept: false, replaced: false, salvaged: salvage };
}

/** Power stock: bought with Obol. Unique relics are found, never sold. */
export function shopStock(save: SaveData, kind?: ItemDef['kind']): ItemDef[] {
  const out: ItemDef[] = [];
  for (const it of ITEMS) {
    if (it.tradeable) continue;            // relics are found, never bought
    if (it.kind === 'cosmetic') continue;
    if (kind !== undefined && it.kind !== kind) continue;
    if (owns(save, it.id)) continue;       // one of each
    out.push(it);
  }
  return out;
}

/** Cosmetic stock: bought with non-transferable playtest points. Grants no power. */
export function cosmeticStock(save: SaveData): ItemDef[] {
  return ITEMS.filter((it) => it.kind === 'cosmetic' && owns(save, it.id) === false);
}

export function balanceOf(save: SaveData, c: 'obol' | 'dinar'): number {
  return c === 'dinar' ? save.dinar : save.obol;
}

export interface PurchaseResult { ok: boolean; save: SaveData; message: string }

export function buyItem(save: SaveData, itemId: string): PurchaseResult {
  const it = ITEM_BY_ID[itemId];
  if (it === undefined) return { ok: false, save, message: 'no such item' };
  if (it.tradeable) return { ok: false, save, message: it.name + ' cannot be bought \u2014 it must be taken from the gods.' };
  if (owns(save, itemId)) return { ok: false, save, message: 'already owned' };

  // Base power gear remains play-earned; paid power exists only in the separate,
  // odds-disclosed forge path and cannot bypass the Oridecon play gate.
  if (it.power && it.currency === 'dinar') {
    return { ok: false, save, message: it.name + ' is power, and power is bought with Obol.' };
  }
  const purse = balanceOf(save, it.currency);
  if (purse < it.cost) {
    return { ok: false, save, message: 'not enough ' + (it.currency === 'dinar' ? LOCAL_CURRENCY_LABEL : it.currency) + ' (need ' + it.cost + ')' };
  }
  const next: SaveData = JSON.parse(JSON.stringify(save)) as SaveData;
  if (it.currency === 'dinar') next.dinar -= it.cost; else next.obol -= it.cost;
  next.owned.push({ itemId, uid: uidFor(itemId, next), obtainedAt: Date.now(), fromStage: -1 });
  if (it.kind === 'weapon' && next.equippedWeapon === '') next.equippedWeapon = itemId;
  if (it.kind === 'armor' && next.equippedArmor === '') next.equippedArmor = itemId;
  return { ok: true, save: next, message: 'Acquired ' + it.name };
}

// ------------------------------------------------------- the relic economy
// Uniques are FOUND, never bought. From here they can go one of two ways:
//   salvage -> Obol, the free-to-play loop for duplicates
//   list    -> a real player buys it for DINAR through the on-chain marketplace
export interface RelicActionResult { ok: boolean; save: SaveData; message: string; amount: number }

export function salvageRelic(save: SaveData, uid: string): RelicActionResult {
  const next: SaveData = JSON.parse(JSON.stringify(save)) as SaveData;
  const idx = next.owned.findIndex((o) => o.uid === uid);
  if (idx < 0) return { ok: false, save, message: 'not in your armoury', amount: 0 };
  const it = ITEM_BY_ID[next.owned[idx].itemId];
  if (it === undefined || it.kind !== 'relic') {
    return { ok: false, save, message: 'only relics can be salvaged', amount: 0 };
  }
  const amount = it.salvage || 200;
  next.owned.splice(idx, 1);
  next.obol += amount;
  const ei = next.equippedRelics.indexOf(uid);
  if (ei >= 0) next.equippedRelics.splice(ei, 1);
  return { ok: true, save: next, message: 'Salvaged ' + it.name + ' for ' + amount + ' Obol', amount };
}

/** Suggested starting list price only; this never creates or guarantees DINAR. */
export function relicMarketValue(it: ItemDef): number {
  if (it.rarity === 'mythic') return 220;
  if (it.rarity === 'epic') return 90;
  if (it.rarity === 'rare') return 35;
  return 12;
}

export function sellRelic(save: SaveData, uid: string): RelicActionResult {
  const idx = save.owned.findIndex((o) => o.uid === uid);
  if (idx < 0) return { ok: false, save, message: 'not in your armoury', amount: 0 };
  const it = ITEM_BY_ID[save.owned[idx].itemId];
  if (it === undefined || it.kind !== 'relic') {
    return { ok: false, save, message: 'only relics can be traded', amount: 0 };
  }
  if (!REAL_VALUE_ENABLED) {
    return {
      ok: false,
      save,
      message: 'Marketplace sales are disabled during the off-chain playtest.',
      amount: relicMarketValue(it),
    };
  }
  return {
    ok: false,
    save,
    message: 'List ' + it.name + ' on the DINAR marketplace; local sales cannot mint DINAR.',
    amount: relicMarketValue(it),
  };
}

/** How many of each relic you hold - duplicates are the salvage feedstock. */
export function relicCounts(save: SaveData): Record<string, number> {
  const out: Record<string, number> = {};
  for (const o of save.owned) {
    const it = ITEM_BY_ID[o.itemId];
    if (it === undefined || it.kind !== 'relic') continue;
    out[o.itemId] = (out[o.itemId] || 0) + 1;
  }
  return out;
}

/** Roll every affix on an item. Returns undefined for fixed (shop) items. */
export function rollItem(it: ItemDef, rng: RngState): ItemRoll | undefined {
  const def = it.affixes;
  if (def === undefined || def.length === 0) return undefined;
  const affixes: Record<string, number> = {};
  let pctSum = 0;
  for (let i = 0; i < def.length; i++) {
    const a = def[i];
    const span = a.max - a.min;
    const q = rngInt(rng, 10001) / 10000;          // 0..1, deterministic
    affixes[a.stat] = Math.round(a.min + span * q);
    pctSum += q;
  }
  return { affixes, power: Math.round((pctSum / def.length) * 100) };
}

/** Raise every actual affix into a chest's promised quality band. The previous
 * implementation changed only the displayed power score, leaving weak stats
 * behind a valuable-looking label. */
export function raiseRollFloor(it: ItemDef, roll: ItemRoll, floor: number): ItemRoll {
  if (it.affixes === undefined || it.affixes.length === 0) return roll;
  const boundedFloor = Math.max(0, Math.min(100, floor));
  const affixes: Record<string, number> = {};
  let pctSum = 0;
  for (const def of it.affixes) {
    const span = def.max - def.min;
    const current = roll.affixes[def.stat] === undefined ? def.min : roll.affixes[def.stat];
    const currentBps = span <= 0 ? 10_000 : Math.max(0, Math.min(10_000,
      idiv((current - def.min) * 10_000, span),
    ));
    const raisedBps = boundedFloor * 100 + idiv((10_000 - boundedFloor * 100) * currentBps, 10_000);
    affixes[def.stat] = def.min + idiv(span * raisedBps + 5_000, 10_000);
    pctSum += raisedBps;
  }
  return { affixes, power: idiv(pctSum + it.affixes.length * 50, it.affixes.length * 100) };
}

/** Effective stat bonus of an owned item, rolled values included. */
export function itemBonus(it: ItemDef, roll?: ItemRoll): Partial<PlayerStats> {
  if (roll !== undefined && it.affixes !== undefined) {
    const out: Partial<PlayerStats> = {};
    const src = roll.affixes as Record<string, number>;
    for (const k in src) {
      const v = src[k];
      if (v === undefined || v === 0) continue;
      out[k as keyof PlayerStats] = v as never;
    }
    return out;
  }
  return it.bonus;
}

// ------------------------------------------------------------- blacksmith
// Odds are basis points so the UI, tests, and eventual server can share the
// exact same table. A failed forge consumes its disclosed price, but NEVER
// destroys or downgrades the item.
export const MAX_FORGE_LEVEL = 10;
export const FORGE_CHANCE_BPS = [10_000, 9_200, 8_000, 6_500, 5_000, 3_600, 2_400, 1_500, 900, 500] as const;
export const FORGE_DINAR_COST = [5, 10, 20, 35, 60, 100, 160, 250, 400, 650] as const;
export const FORGE_ORIDECON_COST = [1, 1, 2, 2, 3, 4, 5, 7, 10, 15] as const;
/** Every successful rank adds 3% to this item's numeric bonuses; +10 = +30%. */
export const FORGE_POWER_PER_LEVEL_PCT = 3;

export interface ForgeQuote {
  level: number;
  nextLevel: number;
  chanceBps: number;
  dinar: number;
  oridecon: number;
  maxed: boolean;
}

export interface ForgeResult {
  ok: boolean;
  success: boolean;
  save: SaveData;
  quote: ForgeQuote;
  message: string;
}

export function forgeQuote(item: OwnedItem): ForgeQuote {
  const level = Math.max(0, Math.min(MAX_FORGE_LEVEL, Math.trunc(item.upgrade || 0)));
  const maxed = level >= MAX_FORGE_LEVEL;
  return {
    level,
    nextLevel: maxed ? MAX_FORGE_LEVEL : level + 1,
    chanceBps: maxed ? 0 : FORGE_CHANCE_BPS[level],
    dinar: maxed ? 0 : FORGE_DINAR_COST[level],
    oridecon: maxed ? 0 : FORGE_ORIDECON_COST[level],
    maxed,
  };
}

/** Point-only forge transition for the off-chain playtest; the on-chain release
 * replaces this with the server-authoritative flow. `rollBps` must be an
 * independently generated integer in [0,9999]; never derive it from a
 * player-controlled uid. Token-backed instances never forge locally. */
export function attemptForge(save: SaveData, uid: string, rollBps: number): ForgeResult {
  const owned = findOwnedByUid(save, uid);
  const empty: ForgeQuote = { level: 0, nextLevel: 0, chanceBps: 0, dinar: 0, oridecon: 0, maxed: false };
  if (owned === undefined) return { ok: false, success: false, save, quote: empty, message: 'Item not found.' };
  const it = ITEM_BY_ID[owned.itemId];
  if (it === undefined || it.kind === 'cosmetic') {
    return { ok: false, success: false, save, quote: forgeQuote(owned), message: 'This item cannot be forged.' };
  }
  const quote = forgeQuote(owned);
  if (quote.maxed) return { ok: false, success: false, save, quote, message: it.name + ' is already +10.' };
  if (owned.tokenId !== undefined) {
    return { ok: false, success: false, save, quote, message: 'Token-backed items cannot be forged with ' + LOCAL_CURRENCY_LABEL + '.' };
  }
  if (!Number.isInteger(rollBps) || rollBps < 0 || rollBps >= 10_000) {
    return { ok: false, success: false, save, quote, message: 'Invalid forge roll.' };
  }
  if (save.dinar < quote.dinar || save.oridecon < quote.oridecon) {
    return { ok: false, success: false, save, quote, message: 'Not enough ' + LOCAL_CURRENCY_LABEL + ' or Oridecon.' };
  }
  const next: SaveData = JSON.parse(JSON.stringify(save)) as SaveData;
  next.dinar -= quote.dinar;
  next.oridecon -= quote.oridecon;
  const target = findOwnedByUid(next, uid) as OwnedItem;
  const success = rollBps < quote.chanceBps;
  if (success) target.upgrade = quote.nextLevel;
  return {
    ok: true, success, save: next, quote,
    message: success
      ? it.name + ' reached +' + quote.nextLevel + '.'
      : 'The forging failed. The item remains +' + quote.level + '.',
  };
}

/** Human text for a roll, e.g. "MIGHT +41  HASTE +11". */
export function describeRoll(it: ItemDef, roll: ItemRoll): string {
  if (it.affixes === undefined) return '';
  const labels: Record<string, string> = {
    might: 'DMG', crit: 'CRIT', critDmg: 'CRIT DMG', cooldown: 'ATK SPD', maxhp: 'HEALTH',
    regen: 'REGEN', armor: 'ARMOUR', speed: 'MOVE', luck: 'LUCK', greed: 'GAIN',
    magnet: 'REACH', area: 'AREA', duration: 'DURATION', aegis: 'AEGIS', projAdd: 'VOLLEY',
  };
  const parts: string[] = [];
  for (let i = 0; i < it.affixes.length; i++) {
    const a = it.affixes[i];
    const v = roll.affixes[a.stat];
    if (v === undefined) continue;
    const shown = a.stat === 'regen' ? (v / 100).toFixed(1) + '/s' : (v > 0 ? '+' : '') + v;
    parts.push((labels[a.stat] || a.stat) + ' ' + shown);
  }
  return parts.join('   ');
}

/** Roll grade, for colour and sorting. */
export function rollGrade(power: number): 'poor' | 'fine' | 'excellent' | 'perfect' {
  if (power >= 95) return 'perfect';
  if (power >= 80) return 'excellent';
  if (power >= 50) return 'fine';
  return 'poor';
}

let uidCounter = 0;
function uidFor(itemId: string, save: SaveData): string {
  uidCounter++;
  const seed = save.owned.length * 7919 + uidCounter * 104729 + itemId.length;
  return 'ui_' + seed.toString(36) + '_' + uidCounter.toString(36);
}

// ------------------------------------------------------------------ loadout
export interface Loadout { bonus: Partial<PlayerStats>; startArm: number; names: string[] }

export function resolveLoadout(save: SaveData): Loadout {
  const bonus: Partial<PlayerStats> = {};
  let startArm = -1;
  const names: string[] = [];
  const ids = [save.equippedWeapon, save.equippedArmor].concat(save.equippedRelics);
  for (const id of ids) {
    if (id === '' || id === undefined) continue;
    if (owns(save, id) === false && findOwnedByUid(save, id) === undefined) continue;
    const it = ITEM_BY_ID[id] === undefined
      ? ITEM_BY_ID[(findOwnedByUid(save, id) || { itemId: '' }).itemId]
      : ITEM_BY_ID[id];
    if (it === undefined) continue;
    let owned = findOwnedByUid(save, id);
    if (owned === undefined) {
      const list = instancesOf(save, id);
      owned = list.length === 0 ? undefined : list[0];
    }
    const roll = owned === undefined ? undefined : owned.roll;
    // Relic Attunement Check: Un-attuned tradeable relics grant 0 stats until attuned
    if (it.kind === 'relic' && it.tradeable && owned !== undefined && owned.attuned === false) {
      names.push(it.name + ' [UNATTUNED]');
      continue;
    }
    const shownForgeLevel = owned === undefined ? 0 : Math.max(0, Math.min(MAX_FORGE_LEVEL, Math.trunc(owned.upgrade || 0)));
    names.push(it.name + (shownForgeLevel > 0 ? ' +' + shownForgeLevel : '') +
      (roll === undefined ? '' : ' (' + roll.power + '%)'));
    if (it.startArm !== undefined) startArm = it.startArm;
    const src = itemBonus(it, roll) as Record<string, number>;
    const forgeLevel = owned === undefined ? 0 : Math.max(0, Math.min(MAX_FORGE_LEVEL, Math.trunc(owned.upgrade || 0)));
    const forgePct = 100 + forgeLevel * FORGE_POWER_PER_LEVEL_PCT;
    for (const k in src) {
      if (k === 'dashCharges') continue;
      const v = src[k];
      if (v === undefined || v === 0) continue;
      const key = k as keyof PlayerStats;
      const forged = idiv(v * forgePct + (v >= 0 ? 50 : -50), 100);
      bonus[key] = (((bonus[key] as number) || 0) + forged) as never;
    }
  }
  return { bonus, startArm, names };
}

export function toggleEquip(save: SaveData, itemId: string, uid?: string): SaveData {
  const it = ITEM_BY_ID[itemId];
  if (it === undefined || owns(save, itemId) === false) return save;
  const next: SaveData = JSON.parse(JSON.stringify(save)) as SaveData;
  if (it.kind === 'weapon') next.equippedWeapon = next.equippedWeapon === itemId ? '' : itemId;
  else if (it.kind === 'armor') next.equippedArmor = next.equippedArmor === itemId ? '' : itemId;
  else {
    // Relics are pinned by UID so you can wear a specific roll. With no uid
    // given, wear your best copy.
    const list = instancesOf(next, itemId);
    const target = uid === undefined ? (list.length === 0 ? itemId : list[0].uid) : uid;
    const at = next.equippedRelics.indexOf(target);
    if (at >= 0) {
      next.equippedRelics.splice(at, 1);
    } else if (next.equippedRelics.length < 2) {
      next.equippedRelics.push(target);
    } else {
      next.equippedRelics.shift();
      next.equippedRelics.push(target);
    }
  }
  return next;
}

/** Attune an un-attuned relic in the player's inventory by burning DINAR by tier. */
export function attuneItem(save: SaveData, uid: string): { ok: boolean; save: SaveData; fee: number; message: string } {
  const o = findOwnedByUid(save, uid);
  if (!o) return { ok: false, save, fee: 0, message: 'Relic not found in stash' };
  const it = ITEM_BY_ID[o.itemId];
  if (!it || it.kind !== 'relic') return { ok: false, save, fee: 0, message: 'Only relics require attunement' };
  if (o.attuned === true) return { ok: false, save, fee: 0, message: 'Relic is already attuned' };

  if (!REAL_VALUE_ENABLED) {
    return { ok: false, save, fee: 0, message: 'Attunement is disabled during the off-chain playtest.' };
  }
  const tier = o.roll ? (o.roll.power === 100 ? 2 : (o.roll.power >= 98 ? 1 : 0)) : 0;
  const fee = tier === 2 ? 100 : (tier === 1 ? 25 : 10);
  const next: SaveData = JSON.parse(JSON.stringify(save)) as SaveData;
  const target = findOwnedByUid(next, uid);
  if (target) {
    target.attuned = true;
  }
  return { ok: true, save: next, fee, message: `Attuned ${it.name} (Tier ${tier}). Burned ${fee} DINAR.` };
}

// ------------------------------------------------------------------ rewards
export interface ClearRewards {
  save: SaveData;
  obol: number;
  dinar: number;
  oridecon: number;
  runObol: number;
  firstClear: boolean;
  drop: ItemDef | null;
  /** The rolled instance, including its power score. */
  dropRoll: ItemRoll | undefined;
  /** True when the drop rolled at or above the superior threshold. */
  superior: boolean;
  /** What the stash did with it: kept, replaced a worse roll, or salvaged. */
  stashOutcome: { kept: boolean; replaced: boolean; salvaged: number } | null;
  /** Which chest rarity produced the drop. */
  tier: TreasureTier;
  /** Extras paid by the treasure itself. */
  bonusObol: number;
  /** Relics banked by killing the realm boss - the hardcore payoff. */
  banked: BankedRelic[];
  unlockedChars: string[];
  unlockedStage: number;
}

/** Rare unique drop. First clear of a stage guarantees one; later clears roll. */
export function rollDrop(rng: RngState, save: SaveData, stageIndex: number, guaranteed: boolean): ItemDef | null {
  const missing = DROP_TABLE.filter((id) => owns(save, id) === false);
  if (missing.length === 0) return null;
  const chance = guaranteed ? 100 : 22 + stageIndex * 6;
  if (guaranteed === false && rngChance(rng, chance) === false) return null;
  // deeper stages bias toward the rarer end of the table
  const lo = Math.min(missing.length - 1, idiv(stageIndex, 2));
  const pick = missing[lo + rngInt(rng, Math.max(1, missing.length - lo))];
  return ITEM_BY_ID[pick] || null;
}

function idiv(a: number, b: number): number { return Math.trunc(a / b); }

export function completeStage(
  save: SaveData, stageIndex: number, score: number, kills: number, runObol = 0,
  revived = false, securedRelics: string[] = [],
): ClearRewards {
  const st = STAGES[stageIndex];
  const next: SaveData = JSON.parse(JSON.stringify(save)) as SaveData;
  const firstClear = next.cleared.indexOf(stageIndex) < 0;
  const reward = st === undefined ? 0 : st.reward;
  const base = firstClear ? reward : idiv(reward * 40, 100);
  const obol = revived ? idiv(base + runObol, 2) : (base + runObol);
  // Pons v2 distributes DINAR through its curve. Gameplay never fabricates a
  // transferable balance; players earn scarce relics and sell them to buyers.
  const dinar = 0;
  // The realm boss is the reliable source of forge material. Repeats remain
  // useful, while first clears and deeper realms accelerate early crafting.
  const oridecon = (firstClear ? 2 : 1) + idiv(Math.max(0, stageIndex), firstClear ? 3 : 5);

  next.obol += obol;
  next.oridecon += oridecon;
  next.runs++;
  next.totalKills += kills;
  if (score > next.bestScore) next.bestScore = score;
  if (firstClear) next.cleared.push(stageIndex);

  const newlyUnlocked = charsUnlockedBy(stageIndex).filter((id) => next.unlockedChars.indexOf(id) < 0);
  for (const id of newlyUnlocked) next.unlockedChars.push(id);

  // a stage unlocks the next one
  let unlockedStage = -1;
  const nxt = stageIndex + 1;
  if (STAGES[nxt] !== undefined && isStageUnlocked(next, nxt)) {
    if (next.seenStages.indexOf(nxt) < 0) next.seenStages.push(nxt);
    unlockedStage = nxt;
  }

  const rng = rngFromSeed((score * 2654435761 + stageIndex * 40503 + next.runs * 97) >>> 0);
  // Bosses drop treasure; the chest's rarity is rolled before the item.
  const res = rollDropWithQuality(rng, next, stageIndex, firstClear, DROP_TABLE, true);
  let drop: ItemDef | null = null;
  let dropRoll: ItemRoll | undefined;
  let superior = false;
  let stashOutcome: { kept: boolean; replaced: boolean; salvaged: number } | null = null;
  let tier: TreasureTier = 'common';
  let bonusObol = 0;
  if (res !== null) {
    drop = ITEM_BY_ID[res.itemId] || null;
    dropRoll = res.roll;
    superior = res.superior;
    tier = res.tier;
    bonusObol = res.bonusObol;
    next.obol += bonusObol;
    const newUid = uidFor(res.itemId, next);
    stashOutcome = stashInstance(next, res.itemId, res.roll, newUid, stageIndex);
    // Chest provenance stays local; playtest drops never claim a chain identity.
    const stored = findOwnedByUid(next, newUid);
    if (stored !== undefined) {
      if (REAL_VALUE_ENABLED) stored.tokenId = res.tokenId;
      stored.treasureTier = res.tier;
    }
  }

  // HARDCODE RULE: relics found mid-run are only yours if you BANKED them by
  // killing the realm boss. This is where the hardcore stakes live - dying with
  // them unbanked loses them for good, exactly like a Diablo 2 death costs you
  // what you were carrying. The stash itself always survives.
  const banked: BankedRelic[] = [];
  for (let i = 0; i < securedRelics.length; i++) {
    const id = securedRelics[i];
    const it = ITEM_BY_ID[id];
    if (it === undefined) continue;
    // each banked relic rolls its own affixes, using the run's RNG stream
    const rolled = rollItem(it, rng);
    const uid = uidFor(id, next);
    const outcome = stashInstance(next, id, rolled, uid, stageIndex);
    const stored = findOwnedByUid(next, uid);
    if (stored !== undefined && REAL_VALUE_ENABLED) {
      stored.tokenId = relicTokenId(id, rolled, stageIndex);
    }
    banked.push({ itemId: id, name: it.name, roll: rolled, kept: outcome.kept });
  }

  return {
    save: next, obol, dinar, oridecon, runObol, firstClear, drop, dropRoll, superior,
    stashOutcome, tier, bonusObol, banked, unlockedChars: newlyUnlocked, unlockedStage,
  };
}

/** A relic carried out of a run by banking it at the boss. */
export interface BankedRelic {
  itemId: string;
  name: string;
  roll: ItemRoll | undefined;
  /** False when the stash was full of better rolls and it was auto-salvaged. */
  kept: boolean;
}

export function rarityColour(r: Rarity): string {
  return '#' + RARITY_COLOR[r].toString(16).padStart(6, '0');
}

export function describeBonus(b: Partial<PlayerStats>): string {
  const label: Record<string, string> = {
    might: 'MIGHT', area: 'AREA', cooldown: 'HASTE', speed: 'SWIFT', armor: 'ARMOUR',
    regen: 'REGEN', greed: 'GREED', luck: 'FAVOUR', magnet: 'MAGNET', maxhp: 'VIGOUR',
    projAdd: 'VOLLEY', duration: 'DURATION', aegis: 'AEGIS',
  };
  const parts: string[] = [];
  const src = b as Record<string, number>;
  for (const k in src) {
    const v = src[k];
    if (v === undefined || v === 0 || k === 'dashCharges') continue;
    const shown = k === 'regen' ? (v / 100).toFixed(1) + '/s' : String(v);
    parts.push((label[k] || k) + ' ' + (v > 0 ? '+' : '') + shown);
  }
  return parts.join('   ');
}


// ---------------------------------------------------------------- leaderboard
// Local board today; the exact shape a server would store. Sharing one type
// means the switch to a real backend is a transport change, not a redesign.
export const BOARD_MAX = 25;

export function submitScore(
  save: SaveData, entry: Omit<BoardEntry, 'at' | 'name' | 'revived'> & { revived: boolean },
): SaveData {
  const next: SaveData = JSON.parse(JSON.stringify(save)) as SaveData;
  if (entry.revived) return next;            // revived runs never rank
  const row: BoardEntry = {
    name: next.playerName || 'MORTAL',
    score: entry.score,
    cycle: entry.cycle,
    kills: entry.kills,
    level: entry.level,
    mode: entry.mode,
    revived: false,
    at: Date.now(),
  };
  next.board.push(row);
  next.board.sort((a, b) => (b.score - a.score));
  if (next.board.length > BOARD_MAX) next.board.length = BOARD_MAX;
  return next;
}

/** Scores for one day of the daily trial, best first. */
export function dailyBoard(save: SaveData, day: string): BoardEntry[] {
  return save.board.filter((e) => e.mode === 'daily' && e.day === day);
}

/** Has today already been attempted? */
export function dailyDone(save: SaveData, day: string): boolean {
  return save.dailyPlayed.indexOf(day) >= 0;
}

export function dailyBest(save: SaveData, day: string): number {
  const v = save.daily[day];
  return v === undefined ? 0 : v;
}

/** Record a daily attempt. Only the best score of the day is kept. */
export function recordDaily(
  save: SaveData, day: string, score: number, kills: number, level: number, revived: boolean,
): SaveData {
  let next: SaveData = JSON.parse(JSON.stringify(save)) as SaveData;
  if (next.dailyPlayed.indexOf(day) < 0) next.dailyPlayed.push(day);
  const best = next.daily[day] === undefined ? 0 : next.daily[day];
  if (score > best) next.daily[day] = score;
  if (revived) return next;              // revived dailies never rank
  const row: BoardEntry = {
    name: next.playerName || 'MORTAL', score, cycle: 0, kills, level,
    mode: 'daily', day, revived: false, at: Date.now(),
  };
  next.board.push(row);
  next.board.sort((a, b) => b.score - a.score);
  if (next.board.length > BOARD_MAX) next.board.length = BOARD_MAX;
  // keep a per-day board too, since the main board is capped
  next.dailyBoardStore = next.dailyBoardStore || {};
  const perDay = next.dailyBoardStore[day] || [];
  perDay.push(row);
  perDay.sort((a, b) => b.score - a.score);
  next.dailyBoardStore[day] = perDay.slice(0, BOARD_MAX);
  return next;
}

export function boardRank(save: SaveData, score: number): number {
  let rank = 1;
  for (const e of save.board) if (e.score > score) rank++;
  return rank;
}

/** True when this score would make the local board. */
export function makesBoard(save: SaveData, score: number): boolean {
  if (save.board.length < BOARD_MAX) return true;
  const worst = save.board[save.board.length - 1];
  return score > worst.score;
}

/** Merge a server board in. Dedupes on (name, score, at) so it is idempotent. */
export function mergeRemoteBoard(save: SaveData, remote: BoardEntry[]): SaveData {
  const next: SaveData = JSON.parse(JSON.stringify(save)) as SaveData;
  const seen = new Set<string>();
  const all: BoardEntry[] = [];
  for (const e of next.board.concat(remote)) {
    const key = e.name + '|' + e.score + '|' + e.at;
    if (seen.has(key)) continue;
    seen.add(key);
    all.push(e);
  }
  all.sort((a, b) => (b.score - a.score));
  next.board = all.slice(0, BOARD_MAX);
  return next;
}

// ---------------------------------------------------------------- run banking
/** Revive cost for a campaign stage. Deeper realms and repeat revives both
 *  raise it, so leaning on revives through Act II is expensive by design. */
export function stageReviveCost(stageIndex: number, revives: number): number {
  const depth = stageIndex * 22;
  const repeat = revives * revives * 45;
  return 30 + depth + repeat;
}

export interface BankResult {
  save: SaveData;
  obol: number;
  secured: string[];
  lost: string[];
  dinarPenalty: number;
  oridecon: number;
}

/** Cash an endless run in. `secured` relics are kept; `lost` are gone forever.
 *  A revived run pays reduced Obol, so reviving is a rescue, not a money printer. */
export function bankRun(
  save: SaveData, secured: string[], lost: string[], obolGathered: number,
  cycle: number, revived: boolean, score: number, kills: number, level: number,
): BankResult {
  const next: SaveData = JSON.parse(JSON.stringify(save)) as SaveData;
  const gross = obolGathered + endlessCycleObol(cycle);
  const penalty = revived ? Math.floor(gross * 0.5) : 0;
  const obol = gross - penalty;
  const oridecon = Math.max(0, cycle);

  next.obol += obol;
  next.oridecon += oridecon;
  let added = 0;
  for (const id of secured) {
    const it = ITEM_BY_ID[id];
    if (it === undefined) continue;
    const rolled = rollItem(it, rngFromSeed((score + added * 7919 + cycle * 131) >>> 0));
    const outcome = stashInstance(next, id, rolled, uidFor(id, next), -1);
    if (outcome.kept) added++;
  }
  next.runs++;
  next.totalKills += kills;
  if (score > next.bestScore) next.bestScore = score;
  if (cycle > next.bestCycle) next.bestCycle = cycle;

  next.board = submitScore(next, { score, cycle, kills, level, mode: 'endless', revived }).board;

  return { save: next, obol, secured, lost, dinarPenalty: penalty, oridecon };
}


// ---------------------------------------------------------------- trading
// Player-to-player trading with no server: a "deed" is a portable code that
// carries the item AND its exact roll. Give a friend the code and they hold the
// item. This is the offline shape of the on-chain trade - the same payload the
// RelicNFT + marketplace would carry, minus the chain enforcing single owner.
export interface Deed { itemId: string; roll?: ItemRoll }

function checksum(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Pack an owned item into a shareable code. Deeds are portable rewards, so the
 * off-chain playtest never issues one. */
export function encodeDeed(o: OwnedItem): string {
  if (!REAL_VALUE_ENABLED) return '';
  const parts: string[] = [o.itemId];
  if (o.roll !== undefined && o.roll.affixes !== undefined) {
    parts.push(String(o.roll.power));
    const keys = Object.keys(o.roll.affixes).sort();
    const vals: string[] = [];
    for (let i = 0; i < keys.length; i++) vals.push(keys[i] + ':' + o.roll.affixes[keys[i]]);
    parts.push(vals.join(','));
  }
  const body = parts.join('|');
  return 'DEED1.' + body + '.' + checksum(body).toString(36);
}

/** Unpack a deed code. Returns null when the code is malformed, tampered with,
 * or the release policy bars portable items. */
export function decodeDeed(code: string): Deed | null {
  if (!REAL_VALUE_ENABLED) return null;
  const trimmed = code.trim();
  if (trimmed.indexOf('DEED1.') === 0) { /* ok */ } else { return null; }
  const inner = trimmed.slice(6);
  const lastDot = inner.lastIndexOf('.');
  if (lastDot < 1) return null;
  const body = inner.slice(0, lastDot);
  const sum = inner.slice(lastDot + 1);
  if (checksum(body).toString(36) !== sum) return null;
  const seg = body.split('|');
  const itemId = seg[0];
  const it = ITEM_BY_ID[itemId];
  if (it === undefined) return null;
  let roll: ItemRoll | undefined;
  if (seg.length >= 3) {
    const power = parseInt(seg[1], 10);
    const affixes: Record<string, number> = {};
    const pairs = seg[2].split(',');
    for (let i = 0; i < pairs.length; i++) {
      const kv = pairs[i].split(':');
      if (kv.length === 2) affixes[kv[0]] = parseInt(kv[1], 10);
    }
    roll = { affixes, power: isNaN(power) ? 0 : power };
  }
  return { itemId, roll };
}

/** Give an item away: it leaves your armoury and becomes a code for a friend. */
export function giftItem(save: SaveData, uid: string): { ok: boolean; save: SaveData; code: string; message: string } {
  if (!REAL_VALUE_ENABLED) {
    return { ok: false, save, code: '', message: 'Item transfers are disabled during the off-chain playtest.' };
  }
  const next: SaveData = JSON.parse(JSON.stringify(save)) as SaveData;
  const idx = next.owned.findIndex((o) => o.uid === uid);
  if (idx < 0) return { ok: false, save, code: '', message: 'not in your armoury' };
  const o = next.owned[idx];
  const it = ITEM_BY_ID[o.itemId];
  if (it === undefined) return { ok: false, save, code: '', message: 'unknown item' };
  if (it.tradeable === false) {
    return { ok: false, save, code: '', message: it.name + ' is bound to you and cannot be given away.' };
  }
  const code = encodeDeed(o);
  next.owned.splice(idx, 1);
  const ei = next.equippedRelics.indexOf(it.id);
  if (ei >= 0) next.equippedRelics.splice(ei, 1);
  return { ok: true, save: next, code, message: 'Gifted ' + it.name + (o.roll === undefined ? '' : ' (' + o.roll.power + '%)') };
}

/** Redeem a deed. Keeps the better roll if you already hold that relic. */
export function redeemDeed(save: SaveData, code: string): { ok: boolean; save: SaveData; message: string } {
  const deed = decodeDeed(code);
  if (deed === null) return { ok: false, save, message: 'that code is damaged or not a deed' };
  const it = ITEM_BY_ID[deed.itemId];
  if (it === undefined) return { ok: false, save, message: 'unknown relic' };
  if (it.tradeable === false) return { ok: false, save, message: 'that item cannot be traded' };
  if (!REAL_VALUE_ENABLED) {
    return { ok: false, save, message: 'Item transfers are disabled during the off-chain playtest.' };
  }

  const next: SaveData = JSON.parse(JSON.stringify(save)) as SaveData;
  const existing = findOwned(next, deed.itemId);
  const label = it.name + (deed.roll === undefined ? '' : ' (' + deed.roll.power + '%)');

  if (existing === undefined) {
    next.owned.push({
      itemId: deed.itemId, uid: uidFor(deed.itemId, next), roll: deed.roll,
      obtainedAt: Date.now(), fromStage: -1,
    });
    return { ok: true, save: next, message: 'Received ' + label };
  }
  const cur = existing.roll === undefined ? -1 : existing.roll.power;
  const incoming = deed.roll === undefined ? -1 : deed.roll.power;
  if (incoming > cur) {
    existing.roll = deed.roll;
    existing.uid = uidFor(deed.itemId, next);
    return { ok: true, save: next, message: 'Upgraded to ' + label };
  }
  const salvage = it.salvage || 200;
  next.obol += salvage;
  return { ok: true, save: next, message: 'Kept your better roll. Turned it in for ' + salvage + ' Obol' };
}

// ---------------------------------------------------------------- super rares
// The chase item. A "superior" is a relic that rolled at or above the cap, and
// it only ever comes from the deep end of the game.
export const SUPERIOR_THRESHOLD = 90;
/** Only apex rolls enter the scarce Season 0 NFT collection. */
export const NFT_MINT_POWER_MIN = 95;

export interface DropResult {
  itemId: string;
  roll: ItemRoll | undefined;
  superior: boolean;
  /** Rarity of the chest that produced it. */
  tier: TreasureTier;
  /** Extra Obol paid by the chest itself. */
  bonusObol: number;
  /** How many relics the chest produced. */
  count: number;
  /** Canonical on-chain identity for this exact rolled relic. */
  tokenId: string;
}

/**
 * Canonical identity of a rolled relic. This is the exact thing an NFT would
 * mint against, so it has to be *deterministic*: same item + same affixes must
 * always produce the same id, and any change to a value must produce a new id.
 *
 * It deliberately does NOT include the owner, the time, or the uid - those are
 * mutable facts about an instance, not part of what the item *is*.
 */
export function relicTokenId(itemId: string, roll: ItemRoll | undefined, mintedAt: number): string {
  let h = 0x811c9dc5;
  const mix = (s: string): void => {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  };
  mix(itemId);
  if (roll !== undefined) {
    const keys = Object.keys(roll.affixes).sort();
    for (let i = 0; i < keys.length; i++) mix(keys[i] + '=' + roll.affixes[keys[i]] + ';');
    mix('p' + roll.power);
  }
  mix('t' + mintedAt);
  return '0x' + (h >>> 0).toString(16).padStart(8, '0') + itemId.slice(0, 8);
}

/**
 * Roll a treasure drop.
 * Rarity is rolled first (common / rare / mythic), then the rarity sets the
 * FLOOR of the affix roll and the bonus payout. So a mythic chest is not just
 * "more likely to drop something" - it is markedly better when it does.
 */
export function rollDropWithQuality(
  rng: RngState, save: SaveData, stageIndex: number, guaranteed: boolean, table: string[],
  fromBoss = true,
): DropResult | null {
  const tierRoll = rngInt(rng, 10000) / 100;
  const tier = rollTreasureTier(tierRoll, stageIndex, fromBoss);
  const tdef = TREASURE_BY_TIER[tier];

  const pool = table.filter((id) => {
    const list = instancesOf(save, id);
    if (list.length < STASH_PER_ITEM) return true;
    return rollPowerOf(list[list.length - 1]) < SUPERIOR_THRESHOLD;
  });
  if (pool.length === 0) return null;

  const chance = guaranteed ? 100 : Math.min(70, 22 + stageIndex * 6);
  if (guaranteed === false && rngChance(rng, chance) === false) return null;

  const lo = Math.min(pool.length - 1, Math.trunc(stageIndex / 2));
  const id = pool[lo + rngInt(rng, Math.max(1, pool.length - lo))];
  const it = ITEM_BY_ID[id];
  if (it === undefined) return null;
  let roll = rollItem(it, rng);
  if (roll === undefined) {
    return {
      itemId: id, roll: undefined, superior: false, tier,
      bonusObol: 0, count: 1, tokenId: relicTokenId(id, undefined, stageIndex),
    };
  }

  // A chest's rarity RAISES THE FLOOR of the roll, and the floor is a guarantee,
  // not a nudge - a mythic chest that can still produce a 64% relic is a lie in
  // the item text.
  const depthFloor = Math.min(70, stageIndex * 6);
  const floor = Math.max(depthFloor, tdef.rollFloor);
  roll = raiseRollFloor(it, roll, floor);
  const superior = roll.power >= SUPERIOR_THRESHOLD;
  const bonusObol = idiv((it.salvage || 200) * (tdef.obolMul - 1), 1);
  return {
    itemId: id, roll, superior, tier,
    bonusObol, count: 1 + tdef.extraRolls,
    tokenId: relicTokenId(id, roll, stageIndex),
  };
}


// ---------------------------------------------------------------- mint manifest
// The exact payload a RelicNFT contract would receive. Keeping it a first-class
// function means the client, the server and the contract all agree on the shape
// long before anything is deployed.
export interface MintManifest {
  tokenId: string;
  itemId: string;
  name: string;
  rarity: Rarity;
  /** The rolled affixes, as integers. */
  affixes: Record<string, number>;
  /** 0-100 roll quality. 0 for fixed items. */
  power: number;
  tier: TreasureTier;
  /** Provenance: which realm produced it, and how deep the run got. */
  fromStage: number;
  /** Chain id this is intended for (Robinhood Chain). */
  chainId: number;
  /** URI shape for metadata; filled by the server at mint time. */
  tokenUriBase: string;
}

export const ROBINHOOD_CHAIN_ID = 4663;

export function buildMintManifest(
  itemId: string, roll: ItemRoll | undefined, uid: string,
  fromStage: number, tier: TreasureTier = 'common', tokenId?: string,
): MintManifest | null {
  if (!REAL_VALUE_ENABLED) return null;
  const it = ITEM_BY_ID[itemId];
  if (it === undefined) return null;
  if (it.tradeable === false) return null;     // only the tradeable tier mints
  if (roll === undefined || roll.power < NFT_MINT_POWER_MIN) return null;
  return {
    tokenId: tokenId === undefined ? relicTokenId(itemId, roll, fromStage) : tokenId,
    itemId,
    name: it.name,
    rarity: it.rarity,
    affixes: roll === undefined ? {} : roll.affixes,
    power: roll === undefined ? 0 : roll.power,
    tier,
    fromStage,
    chainId: ROBINHOOD_CHAIN_ID,
    tokenUriBase: 'https://example.invalid/relic/',
  };
}

/** Everything in the armoury that is eligible to be minted, in one call. */
export function mintableItems(save: SaveData): MintManifest[] {
  if (!REAL_VALUE_ENABLED) return [];
  const out: MintManifest[] = [];
  for (const o of save.owned) {
    const m = buildMintManifest(
      o.itemId, o.roll, o.uid, o.fromStage, o.treasureTier || 'common', o.tokenId,
    );
    if (m !== null) out.push(m);
  }
  return out;
}
