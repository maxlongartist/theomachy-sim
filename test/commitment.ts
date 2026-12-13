import { createRun, stepRun, chooseUpgrade, autoSpendStats, autoInput, commitState, encodeState, sha256Hex, SIM_VERSION } from '../src/index.js';
import type { Run } from '../src/index.js';

// Finding D1 required: a commitment must cover EVERY outcome-relevant field, and
// changing any of them must change the digest. This test mutates each field in
// turn on a real mid-run state and requires the digest to move. A field that can
// be changed without moving the digest is a field a cheater could exploit.
const checks: [string, boolean][] = [];
const log: string[] = [];
const ck = (n: string, p: boolean) => checks.push([n, p]);

// A mid-run state, so arrays are populated and the mutations are meaningful.
function midRun(): Run {
  const run = createRun(0x51a7e, 0, 2, 0);
  let guard = 0;
  while (guard < 60 * 150 && run.phase !== 'dead' && run.phase !== 'victory') {
    guard++;
    if (run.phase === 'levelup') { autoSpendStats(run); chooseUpgrade(run, 0); continue; }
    run.player.hp = run.player.maxHp;
    stepRun(run, autoInput(run));
  }
  return run;
}

const base = midRun();
const baseDigest = commitState(base);
log.push('mid-run state: tick ' + base.tick + ', ' + base.enemies.length + ' enemies, ' +
  base.projectiles.length + ' projectiles, ' + base.pickups.length + ' pickups, ' +
  base.areas.length + ' areas, ' + base.hazards.length + ' hazards');
log.push('base digest: ' + baseDigest.slice(0, 24) + '...');
ck('the state is populated enough to be a meaningful test',
  base.enemies.length > 0 && base.projectiles.length > 0);

// Every mutation below must change the digest.
type Mutator = { name: string; apply: (r: Run) => void };
const mutators: Mutator[] = [
  { name: 'seed', apply: (r) => { r.seed += 1; } },
  { name: 'tick', apply: (r) => { r.tick += 1; } },
  { name: 'phase', apply: (r) => { r.phase = r.phase === 'running' ? 'dead' : 'running'; } },
  { name: 'mode', apply: (r) => { r.mode = r.mode === 'campaign' ? 'endless' : 'campaign'; } },
  { name: 'stage', apply: (r) => { r.stage += 1; } },
  { name: 'biome', apply: (r) => { r.biome += 1; } },
  { name: 'stageDiff', apply: (r) => { r.stageDiff += 1; } },
  { name: 'stageTicks', apply: (r) => { r.stageTicks += 1; } },
  { name: 'minibossIdx', apply: (r) => { r.minibossIdx += 1; } },
  { name: 'nextBossTick', apply: (r) => { r.nextBossTick += 1; } },
  { name: 'bossSpawned', apply: (r) => { r.bossSpawned = r.bossSpawned === false; } },
  { name: 'bossDead', apply: (r) => { r.bossDead = r.bossDead === false; } },
  { name: 'cycle', apply: (r) => { r.cycle += 1; } },
  { name: 'score', apply: (r) => { r.score += 1; } },
  { name: 'elitesKilled', apply: (r) => { r.elitesKilled += 1; } },
  { name: 'bossesKilled', apply: (r) => { r.bossesKilled += 1; } },
  { name: 'damageDealt', apply: (r) => { r.damageDealt += 1; } },
  { name: 'damageTaken', apply: (r) => { r.damageTaken += 1; } },
  { name: 'nextId', apply: (r) => { r.nextId += 1; } },
  { name: 'spawnAccMilli (D1 blind spot)', apply: (r) => { r.spawnAccMilli += 125; } },
  { name: 'obolGathered', apply: (r) => { r.obolGathered += 1; } },
  { name: 'lootFloor', apply: (r) => { r.lootFloor += 1; } },
  { name: 'revived', apply: (r) => { r.revived = r.revived === false; } },
  { name: 'revives', apply: (r) => { r.revives += 1; } },
  { name: 'draftRerolls', apply: (r) => { r.draftRerolls -= 1; } },
  { name: 'runLoot', apply: (r) => { r.runLoot.push('r-ichor'); } },
  { name: 'securedLoot', apply: (r) => { r.securedLoot.push('r-apple'); } },
  { name: 'rng.a', apply: (r) => { r.rng.a = (r.rng.a + 1) >>> 0; } },
  { name: 'rng.b', apply: (r) => { r.rng.b = (r.rng.b + 1) >>> 0; } },
  { name: 'rng.c', apply: (r) => { r.rng.c = (r.rng.c + 1) >>> 0; } },
  { name: 'rng.d', apply: (r) => { r.rng.d = (r.rng.d + 1) >>> 0; } },
  { name: 'player.x', apply: (r) => { r.player.x += 1; } },
  { name: 'player.y', apply: (r) => { r.player.y += 1; } },
  { name: 'player.vx', apply: (r) => { r.player.vx += 1; } },
  { name: 'player.vy', apply: (r) => { r.player.vy += 1; } },
  { name: 'player.hp', apply: (r) => { r.player.hp -= 1; } },
  { name: 'player.maxHp', apply: (r) => { r.player.maxHp += 1; } },
  { name: 'player.fx', apply: (r) => { r.player.fx += 1; } },
  { name: 'player.fy', apply: (r) => { r.player.fy += 1; } },
  { name: 'player.level', apply: (r) => { r.player.level += 1; } },
  { name: 'player.xp', apply: (r) => { r.player.xp += 1; } },
  { name: 'player.xpNext', apply: (r) => { r.player.xpNext += 1; } },
  { name: 'player.dashT', apply: (r) => { r.player.dashT += 1; } },
  { name: 'player.dashCd', apply: (r) => { r.player.dashCd += 1; } },
  { name: 'player.invuln (D1 blind spot)', apply: (r) => { r.player.invuln += 1; } },
  { name: 'player.regenAcc', apply: (r) => { r.player.regenAcc += 1; } },
  { name: 'player.hitFlash', apply: (r) => { r.player.hitFlash += 1; } },
  { name: 'player.kills', apply: (r) => { r.player.kills += 1; } },
  { name: 'player.gold', apply: (r) => { r.player.gold += 1; } },
  { name: 'player.statPoints', apply: (r) => { r.player.statPoints += 1; } },
  { name: 'weapon level (D1 blind spot)', apply: (r) => { r.player.weapons[0].level += 1; } },
  { name: 'weapon cooldown (D1 blind spot)', apply: (r) => { r.player.weapons[0].cd += 1; } },
  { name: 'weapon evolved', apply: (r) => { r.player.weapons[0].evolved = r.player.weapons[0].evolved === false; } },
  { name: 'passives', apply: (r) => { r.player.passives.might = (r.player.passives.might || 0) + 1; } },
  { name: 'alloc', apply: (r) => { r.player.alloc.might = (r.player.alloc.might || 0) + 1; } },
  { name: 'st.might (D1 blind spot)', apply: (r) => { r.st.might += 1; } },
  { name: 'st.crit (D1 blind spot)', apply: (r) => { r.st.crit += 1; } },
  { name: 'base.might', apply: (r) => { r.base.might += 1; } },
  { name: 'enemy x', apply: (r) => { r.enemies[0].x += 1; } },
  { name: 'enemy y', apply: (r) => { r.enemies[0].y += 1; } },
  { name: 'enemy hp', apply: (r) => { r.enemies[0].hp += 1; } },
  { name: 'enemy kind (D1 blind spot)', apply: (r) => { r.enemies[0].kind += 1; } },
  { name: 'enemy vx', apply: (r) => { r.enemies[0].vx += 1; } },
  { name: 'enemy armor', apply: (r) => { r.enemies[0].armor += 1; } },
  { name: 'enemy slow', apply: (r) => { r.enemies[0].slow += 1; } },
  { name: 'enemy dead', apply: (r) => { r.enemies[0].dead = r.enemies[0].dead === false; } },
  { name: 'enemy isRealmBoss', apply: (r) => { r.enemies[0].isRealmBoss = r.enemies[0].isRealmBoss !== true; } },
  { name: 'projectile x (D1 blind spot)', apply: (r) => { r.projectiles[0].x += 1; } },
  { name: 'projectile damage (D1 blind spot)', apply: (r) => { r.projectiles[0].dmg += 1; } },
  { name: 'projectile life', apply: (r) => { r.projectiles[0].life += 1; } },
  { name: 'pickup value', apply: (r) => { r.pickups[0].value += 1; } },
  { name: 'hazard damage', apply: (r) => { r.hazards[0].dmg += 1; } },
];

const missed: string[] = [];
for (const m of mutators) {
  const clone = structuredClone(base) as Run;
  m.apply(clone);
  const d = commitState(clone);
  if (d === baseDigest) missed.push(m.name);
}
ck('every committed field changes the digest', missed.length === 0);
log.push('mutated ' + mutators.length + ' fields; ' + missed.length + ' were invisible to the commitment');
for (const m of missed) log.push('   INVISIBLE: ' + m);

// Before this change, hashState missed these. Prove it explicitly.
const legacyBlind: string[] = [];
const blindProbes: Mutator[] = [
  { name: 'spawnAccMilli', apply: (r) => { r.spawnAccMilli += 125; } },
  { name: 'weapon level', apply: (r) => { r.player.weapons[0].level += 1; } },
  { name: 'st.might', apply: (r) => { r.st.might += 1; } },
  { name: 'projectile x', apply: (r) => { r.projectiles[0].x += 1; } },
  { name: 'enemy kind', apply: (r) => { r.enemies[0].kind += 1; } },
];
for (const m of blindProbes) {
  const clone = structuredClone(base) as Run;
  m.apply(clone);
  if (commitState(clone) === baseDigest) legacyBlind.push(m.name);
}
ck('the former blind spots are now covered', legacyBlind.length === 0);
log.push('fields that hashState() used to miss and the commitment now catches: ' +
  blindProbes.map((m) => m.name).join(', '));

// Stability: same state, same digest, regardless of key insertion order.
const a = structuredClone(base) as Run;
const b = structuredClone(base) as Run;
const reordered: Record<string, number> = {};
for (const k of Object.keys(b.player.alloc).reverse()) reordered[k] = b.player.alloc[k];
b.player.alloc = reordered;
ck('the digest is stable across key insertion order', commitState(a) === commitState(b));
ck('the digest is stable across repeated calls', commitState(a) === commitState(a));

// Coverage audit: the encoder must name the fields it commits, so a future
// contributor adding a field can see that it needs committing too.
const encoded = encodeState(base);
ck('the encoding declares a version', encoded.indexOf('simVersion=' + SIM_VERSION) === 0);
for (const probe of ['spawnAccMilli=', 'draftRerolls=', 'invuln=', 'w0.level=', 'st.might=', 'e0.kind=', 'p0.x=', 'securedLoot[', 'runLoot[', 'rng.a=', 'base.might=']) {
  ck('encoding commits ' + probe.replace(/[=\[]/g, ''), encoded.indexOf(probe) >= 0);
}
log.push('encoded length: ' + encoded.length + ' chars, digest ' + baseDigest.length + ' hex chars (256-bit)');

// SHA-256 known-answer vectors, so the primitive itself is trustworthy.
ck('sha256 matches the empty-string vector',
  sha256Hex('') === 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
ck('sha256 matches the abc vector',
  sha256Hex('abc') === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');

let ok = true;
for (const c of checks) if (c[1] === false) ok = false;
for (const l of log) process.stdout.write('  ' + l + '\n');
process.stdout.write('\n' + checks.filter((c) => c[1]).length + '/' + checks.length + ' checks passed\n');
for (const c of checks) if (c[1] === false) process.stdout.write('  FAIL  ' + c[0] + '\n');
process.stdout.write(ok ? '\nCOMMITMENT OK\n' : '\nCOMMITMENT FAILED\n');
