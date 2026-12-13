import type { ArmDef, EnemyDef, BossDef, PlayerStats } from './types.js';

export const TICK_HZ = 60;

// ---------------------------------------------------------------- pacing
// The single knob for how frantic the game feels. Scaling the player, the horde
// AND the spawn rate together changes tempo without disturbing balance; scaling
// only one of them changes difficulty instead, which is not the same thing.
//
// 1.00 = the frantic version. Lower is calmer.
// EVERY tuning value below is an INTEGER with an explicit unit. This is not
// stylistic: the simulation may not contain a float that reaches game state,
// because float rounding can compound over 12,000 ticks into different spawn
// counts, and the server has to be able to reproduce a run exactly.
//
//   _PCT   percent      (92  = 0.92x)
//   _PM    per-mille    (450 = 0.45)
//   _MILLI thousandths  (2800 = 2.8 per second)
//   _X1000 thousandths of a minute
export const PACE_PCT = 92;
/** Global enemy speed multiplier, as an integer percent. 100 = as written. */
export const ENEMY_SPEED_PCT = 100;
/** Enemies added per second, in thousandths. */
export const SPAWN_BASE_MILLI = 2800;
/** Enemies added per minute of elapsed run time, in thousandths. */
export const SPAWN_PER_MIN_MILLI = 1500;
/** Hard ceiling on the spawn rate, in thousandths per second. */
export const SPAWN_CAP_MILLI = 24000;
/** Spawn accumulator threshold: 60 ticks x 1000 = one enemy. */
export const SPAWN_UNIT_MILLI = 60000;
// Slower enemies spend longer on screen, so spawn must come down with them or
// the arena silently fills to the entity cap and the game gets HARDER, not calmer.
export const SPAWN_BASE = 2.8;
export const SPAWN_PER_MIN = 1.5;
export const SPAWN_CAP = 24;
export const RUN_SECONDS = 20 * 60;
export const RUN_TICKS = RUN_SECONDS * TICK_HZ;
export const MAX_ENEMIES = 1600;
export const MAX_PROJECTILES = 900;
export const MAX_PICKUPS = 1100;
export const ARENA = 5200;            // px, square bounded arena
export const DESPAWN_DIST = 2400;     // px from player before enemies despawn
export const SPAWN_RING = 720;        // px off-screen spawn radius

// ---------------------------------------------------------------- Divine Arms
// Findable arms across the Olympian pantheon. Patterns are data-driven so each
// god feels distinct without requiring a bespoke combat system for every arm.
export const ARMS: ArmDef[] = [
  { id:'zeus', god:'Zeus', name:'Thunder Sigil', icon:'⚡', pattern:'projectile', evoPassive:'aegis',
    evoName:'Keraunos', evoDesc:'Sky-splitting bolt. Chains further and stuns.',
    dmg:9, cd:42, count:1, countMax:4, speed:434, pierce:0, radius:7, life:74, homing:0, chain:3, every:0, blades:0, slow:0, heal:0, knock:0,
    desc:'Hurls a chained bolt at the nearest foe.' },
  { id:'poseidon', god:'Poseidon', name:'Trident of Tides', icon:'🔱', pattern:'projectile', evoPassive:'duration',
    evoName:'Earthshaker', evoDesc:'Shockwave rings erupt along the path.',
    dmg:10, cd:42, count:1, countMax:3, speed:410, pierce:4, radius:9, life:86, homing:0, chain:0, every:0, blades:0, slow:0, heal:0, knock:5200,
    desc:'Piercing tidal lance that shoves enemies back.' },
  { id:'artemis', god:'Artemis', name:'Moon Bow', icon:'🏹', pattern:'projectile', evoPassive:'might',
    evoName:"Selene's Hunt", evoDesc:'Moonbeam pillars fall on marked prey.',
    dmg:6, cd:30, count:1, countMax:5, speed:490, pierce:1, radius:5, life:71, homing:1, chain:0, every:0, blades:0, slow:0, heal:0, knock:0,
    desc:'Homing arrows that seek the nearest enemy.' },
  { id:'hephaestus', god:'Hephaestus', name:'Forge Hammer', icon:'🔨', pattern:'projectile', evoPassive:'area',
    evoName:'Aegis Automaton', evoDesc:'Deploys a hammering sentry turret.',
    dmg:22, cd:58, count:1, countMax:3, speed:340, pierce:2, radius:12, life:91, homing:0, chain:0, every:0, blades:0, slow:0, heal:0, knock:3400,
    desc:'Heavy thrown hammer. Slow, brutal, pierces.' },
  { id:'ares', god:'Ares', name:'Spear of Rout', icon:'🗡️', pattern:'arc', evoPassive:'might',
    evoName:'Phobos & Deimos', evoDesc:'Twin blades orbit and carve the arc.',
    dmg:14, cd:45, count:1, countMax:3, speed:0, pierce:99, radius:80, life:10, homing:0, chain:0, every:0, blades:0, slow:0, heal:0, knock:4200,
    desc:'Wide critical sweep in your facing arc.' },
  { id:'demeter', god:'Demeter', name:'Grain Scythe', icon:'🌾', pattern:'orbit', evoPassive:'area',
    evoName:'Harvest Eternal', evoDesc:'A growing reap-field orbits and widens.',
    dmg:5, cd:0, count:0, countMax:0, speed:0, pierce:99, radius:64, life:0, homing:0, chain:0, every:14, blades:2, slow:0, heal:0, knock:0,
    desc:'Orbiting blades that reap on contact.' },
  { id:'hermes', god:'Hermes', name:'Caduceus Whip', icon:'🪄', pattern:'arc', evoPassive:'speed',
    evoName:'Talaria Blitz', evoDesc:'Dash trail burns everything you pass.',
    dmg:6, cd:22, count:1, countMax:4, speed:0, pierce:99, radius:94, life:6, homing:0, chain:0, every:0, blades:0, slow:0, heal:0, knock:1200,
    desc:'Blisteringly fast short-range lash.' },
  { id:'hades', god:'Hades', name:'Helm of Darkness', icon:'💀', pattern:'projectile', evoPassive:'luck',
    evoName:'Bident of the Underworld', evoDesc:'Executes foes below 20% health.',
    dmg:18, cd:60, count:1, countMax:3, speed:406, pierce:1, radius:8, life:80, homing:0, chain:0, every:0, blades:0, slow:0, heal:0, knock:0,
    desc:'Bursts from the shadows for heavy damage.' },
  { id:'apollo', god:'Apollo', name:'Sun Cithara', icon:'☀️', pattern:'aura', evoPassive:'regen',
    evoName:'Delphic Chorus', evoDesc:'Resonating pulses scorch the aura.',
    dmg:4, cd:0, count:0, countMax:0, speed:0, pierce:99, radius:76, life:0, homing:0, chain:0, every:20, blades:0, slow:0, heal:0, knock:0,
    desc:'Scorching aura that mends you as it burns.' },
  { id:'athena', god:'Athena', name:'Aegis Barrier', icon:'🛡️', pattern:'orbit', evoPassive:'aegis',
    evoName:'Strategos', evoDesc:'Barrier retaliates against every blow.',
    dmg:6, cd:0, count:0, countMax:0, speed:0, pierce:99, radius:68, life:0, homing:0, chain:0, every:14, blades:2, slow:0, heal:0, knock:1200,
    desc:'A shield that circles you and repels attacks.' },
  { id:'dionysus', god:'Dionysus', name:'Thyrsus', icon:'🍇', pattern:'random', evoPassive:'luck',
    evoName:'Madness of Thebes', evoDesc:'Charmed foes turn and detonate.',
    dmg:7, cd:40, count:3, countMax:8, speed:364, pierce:1, radius:7, life:77, homing:0, chain:0, every:0, blades:0, slow:0, heal:0, knock:0,
    desc:'Scatters chaos bolts in every direction.' },
  { id:'hecate', god:'Hecate', name:'Crossroads Torch', icon:'🔥', pattern:'random', evoPassive:'duration',
    evoName:'Trivia', evoDesc:'Casts three-faced, at three places at once.',
    dmg:8, cd:58, count:2, countMax:4, speed:380, pierce:1, radius:8, life:80, homing:1, chain:1, every:0, blades:0, slow:0, heal:0, knock:0,
    desc:'Wild magic — every cast behaves differently.' },
  { id:'asclepius', god:'Asclepius', name:'Rod of Healing', icon:'⚕️', pattern:'heal', evoPassive:'regen',
    evoName:'Panacea', evoDesc:'Revives you once per run with a burst of light.',
    dmg:14, cd:180, count:1, countMax:3, speed:0, pierce:99, radius:130, life:0, homing:0, chain:0, every:0, blades:0, slow:0, heal:8, knock:1600,
    desc:'Pulses restorative light, damaging the impure.' },
  { id:'aphrodite', god:'Aphrodite', name:'Girdle of Desire', icon:'💗', pattern:'zone', evoPassive:'luck',
    evoName:'Judgement of Paris', evoDesc:'Charmed enemies detonate on death.',
    dmg:3, cd:90, count:1, countMax:3, speed:0, pierce:99, radius:110, life:200, homing:0, chain:0, every:22, blades:0, slow:52, heal:0, knock:0,
    desc:'A charming field that turns foes sluggish.' },
  { id:'nyx', god:'Nyx', name:'Veil of Night', icon:'🌙', pattern:'zone', evoPassive:'duration',
    evoName:'Erebos', evoDesc:'Foes inside take heavily amplified damage.',
    dmg:3, cd:80, count:1, countMax:3, speed:0, pierce:99, radius:128, life:220, homing:0, chain:0, every:25, blades:0, slow:40, heal:0, knock:0,
    desc:'Darkness that clings, slows and drains.' },
  { id:'nemesis', god:'Nemesis', name:'Scales of Retribution', icon:'⚖️', pattern:'reflect', evoPassive:'armor',
    evoName:'Adrasteia', evoDesc:'Returns all damage taken, doubled.',
    dmg:5, cd:24, count:1, countMax:1, speed:0, pierce:99, radius:130, life:0, homing:0, chain:0, every:0, blades:0, slow:0, heal:0, knock:3000,
    desc:'Stores every wound and answers in kind.' },

  // ------------------------------------------------ second wave of Divine Arms
  // New mechanics, not reskins: a beam that burns a lane, a rotating sweep, a
  // companion that hunts on its own, a gravity well that drags the horde in,
  // panic that makes them run, mines, and a thrown weapon that comes back.
  { id:'helios', god:'Helios', name:'Sun Chariot', icon:'\u2600', pattern:'beam', evoPassive:'area',
    evoName:'The Daystar', evoDesc:'The beam splits into three and never blinks.',
    dmg:7, cd:26, count:1, countMax:3, speed:0, pierce:99, radius:250, life:0, homing:0, chain:0,
    every:8, blades:0, slow:0, heal:0, knock:0,
    desc:'A lance of noon light that burns everything in a lane.' },
  { id:'selene', god:'Selene', name:'Crescent Sweep', icon:'\u263E', pattern:'sweep', evoPassive:'duration',
    evoName:'Moonfall', evoDesc:'The crescent widens and slows to a crawl, and nothing escapes.',
    dmg:5, cd:0, count:0, countMax:0, speed:0, pierce:99, radius:165, life:0, homing:0, chain:0,
    every:9, blades:0, slow:0, heal:0, knock:0,
    desc:'A crescent of moonlight that orbits you, slicing as it turns.' },
  { id:'cerberus', god:'Cerberus', name:'Hound of Hades', icon:'\u265E', pattern:'pet', evoPassive:'might',
    evoName:'The Three-Headed', evoDesc:'He splits into three. They do not argue.',
    dmg:11, cd:0, count:1, countMax:3, speed:330, pierce:99, radius:200, life:0, homing:0, chain:0,
    every:12, blades:1, slow:0, heal:0, knock:0,
    desc:'A hound that hunts on its own. You do not need to aim him.' },
  { id:'pegasus', god:'Pegasus', name:'Winged Steed', icon:'\u2658', pattern:'pet', evoPassive:'speed',
    evoName:'Stormborn', evoDesc:'He strikes twice for every beat of his wings.',
    dmg:7, cd:0, count:1, countMax:3, speed:430, pierce:99, radius:200, life:0, homing:0, chain:0,
    every:7, blades:1, slow:0, heal:0, knock:0,
    desc:'Faster and lighter than the hound. He moves like a rumour.' },
  { id:'atlas', god:'Atlas', name:'Weight of the World', icon:'\u26F0', pattern:'pull', evoPassive:'area',
    evoName:'The Unmoved', evoDesc:'The well deepens and grinds them where they stand.',
    dmg:5, cd:0, count:0, countMax:0, speed:0, pierce:99, radius:140, life:0, homing:0, chain:0,
    every:14, blades:0, slow:0, heal:0, knock:0,
    desc:'A gravity well. The horde comes to you whether it wants to or not.' },
  { id:'pan', god:'Pan', name:'Pipes of Pan', icon:'\u266B', pattern:'fear', evoPassive:'luck',
    evoName:'The Great Panic', evoDesc:'They turn on each other as they run.',
    dmg:5, cd:0, count:0, countMax:0, speed:0, pierce:99, radius:150, life:0, homing:0, chain:0,
    every:20, blades:0, slow:0, heal:0, knock:0,
    desc:'A note they cannot bear. Enemies flee instead of fight.' },
  { id:'prometheus', god:'Prometheus', name:'Stolen Ember', icon:'\u2668', pattern:'mine', evoPassive:'might',
    evoName:'Firebringer', evoDesc:'The embers arm instantly and leave a burning floor.',
    dmg:11, cd:96, count:1, countMax:4, speed:0, pierce:99, radius:74, life:0, homing:0, chain:0,
    every:0, blades:0, slow:0, heal:0, knock:0,
    desc:'Drops embers that arm, then erupt under the horde.' },
  { id:'eris', god:'Eris', name:'Apple of Discord', icon:'\u25CF', pattern:'boomerang', evoPassive:'duration',
    evoName:'Strife Unending', evoDesc:'It returns thrice, and each pass cuts deeper.',
    dmg:9, cd:44, count:1, countMax:4, speed:430, pierce:99, radius:10, life:110, homing:0, chain:0,
    every:0, blades:0, slow:0, heal:0, knock:0,
    desc:'Thrown gold that curves back through everything it passed.' },

  // ------------------------------------------------ compatibility anchor
  // Keep the innate arm at index 24 so existing recorded replays remain valid.
  { id:'mortal', god:'Mortal', name:'Thrown Stone', icon:'\u25CF', pattern:'projectile',
    evoPassive:'might', evoName:'Sling of David', evoDesc:'The stone finds the skull every time.',
    dmg:5, cd:34, count:1, countMax:5, speed:390, pierce:0, radius:6, life:64, homing:0, chain:0,
    every:0, blades:0, slow:0, heal:0, knock:600,
    desc:'A stone from the road. Weak, but it never stops being useful.' },
  { id:'morpheus', god:'Morpheus', name:'Dream Sand', icon:'\u2737', pattern:'fear', evoPassive:'duration',
    evoName:'Oneiros', evoDesc:'The nightmare grows wider and leaves foes helpless.',
    dmg:4, cd:0, count:0, countMax:0, speed:0, pierce:99, radius:145, life:0, homing:0, chain:0,
    every:18, blades:0, slow:26, heal:0, knock:0, unlockStage:2, desc:'A drowsing haze that scatters the horde in panic.' },
  { id:'boreas', god:'Boreas', name:'North Wind', icon:'\u2744', pattern:'beam', evoPassive:'cooldown',
    evoName:'Whiteout', evoDesc:'Three frozen lanes lock the battlefield in winter.',
    dmg:6, cd:24, count:1, countMax:3, speed:0, pierce:99, radius:275, life:0, homing:0, chain:0,
    every:7, blades:0, slow:35, heal:0, knock:1000, unlockStage:3, desc:'A cutting lane of winter that chills everything ahead.' },
  { id:'tyche', god:'Tyche', name:'Wheel of Fortune', icon:'\u25C9', pattern:'random', evoPassive:'luck',
    evoName:'Fortuna', evoDesc:'The wheel throws twice as many impossible outcomes.',
    dmg:8, cd:38, count:4, countMax:9, speed:390, pierce:1, radius:7, life:84, homing:1, chain:1,
    every:0, blades:0, slow:0, heal:0, knock:0, unlockStage:4, desc:'Fate fires in every direction. The lucky shots return.' },
  { id:'thanatos', god:'Thanatos', name:'Black Wing', icon:'\u2660', pattern:'sweep', evoPassive:'might',
    evoName:'Gentle Death', evoDesc:'A second wing follows the first without a sound.',
    dmg:8, cd:0, count:0, countMax:0, speed:0, pierce:99, radius:175, life:0, homing:0, chain:0,
    every:10, blades:0, slow:18, heal:0, knock:800, unlockStage:5, desc:'A silent wing circles you and cuts the weakest thread.' },
  { id:'eos', god:'Eos', name:'Dawn Mantle', icon:'\u2600', pattern:'aura', evoPassive:'regen',
    evoName:'Rosy-Fingered Dawn', evoDesc:'Every pulse heals as morning burns the dead away.',
    dmg:5, cd:0, count:0, countMax:0, speed:0, pierce:99, radius:88, life:0, homing:0, chain:0,
    every:17, blades:0, slow:0, heal:2, knock:0, unlockStage:6, desc:'Warm light grows around you, scorching shades at close range.' },
  { id:'orpheus', god:'Orpheus', name:'Lyre of Mourning', icon:'\u266B', pattern:'pet', evoPassive:'area',
    evoName:'Song Beyond Death', evoDesc:'Three living notes hunt across the whole arena.',
    dmg:9, cd:0, count:1, countMax:3, speed:360, pierce:99, radius:215, life:0, homing:0, chain:0,
    every:10, blades:1, slow:12, heal:0, knock:0, unlockStage:7, desc:'A living note hunts enemies beyond the reach of your hands.' },
  { id:'persephone', god:'Persephone', name:'Asphodel Bloom', icon:'\u2698', pattern:'mine', evoPassive:'area',
    evoName:'Queen Below', evoDesc:'The flowers arm instantly and leave a field of thorns.',
    dmg:12, cd:88, count:1, countMax:5, speed:0, pierce:99, radius:78, life:0, homing:0, chain:0,
    every:0, blades:0, slow:25, heal:0, knock:600, unlockStage:8, desc:'Funeral flowers wait beneath the feet of the horde.' },
  { id:'chiron', god:'Chiron', name:'Centaur Bow', icon:'\u27B6', pattern:'projectile', evoPassive:'might',
    evoName:'Teacher of Heroes', evoDesc:'Every arrow finds another pupil to punish.',
    dmg:8, cd:27, count:1, countMax:6, speed:500, pierce:2, radius:5, life:78, homing:1, chain:2,
    every:0, blades:0, slow:0, heal:0, knock:400, unlockStage:9, desc:'Precise arrows pierce a line, then seek the next target.' },
  { id:'triton', god:'Triton', name:'Conch of the Deep', icon:'\u224B', pattern:'arc', evoPassive:'area',
    evoName:'World-Tide', evoDesc:'The blast becomes a full circle and throws armies backward.',
    dmg:13, cd:48, count:1, countMax:3, speed:0, pierce:99, radius:106, life:8, homing:0, chain:0,
    every:0, blades:0, slow:16, heal:0, knock:6000, unlockStage:10, desc:'A crushing wave-cone that clears breathing room.' },
  // ------------------------------------------------ final lost blessing
  // Together with the nine blessings above, Nike completes the ten new skills.
  { id:'nike', god:'Nike', name:'Laurel Spear', icon:'\u2726', pattern:'boomerang', evoPassive:'speed',
    evoName:'Victory Unending', evoDesc:'Each returning pass flies faster and hits harder.',
    dmg:10, cd:40, count:1, countMax:4, speed:470, pierce:99, radius:8, life:104, homing:0, chain:0,
    every:0, blades:0, slow:0, heal:0, knock:1800, unlockStage:1, desc:'A victor\'s spear that refuses to stay thrown.' },
  // ------------------------------------------------ unions
  // VS-style: TWO maxed weapons fuse into one far greater power. These are never
  // offered in the draft - the only route is to max both halves and open a chest.
  { id:'union-eclipse', god:'Helios & Selene', name:'Eclipse', icon:'\u25D0', pattern:'sweep',
    evoPassive:'area', evoName:'Eclipse', evoDesc:'A blade of black sun that turns as it burns.',
    dmg:26, cd:0, count:0, countMax:0, speed:0, pierce:99, radius:250, life:0, homing:0, chain:0,
    every:5, blades:0, slow:24, heal:0, knock:1400, union:true,
    desc:'The Sun Chariot and the Crescent Sweep, forced into one motion.' },
  { id:'union-hunt', god:'Cerberus & Pegasus', name:'The Wild Hunt', icon:'\u265E', pattern:'pet',
    evoPassive:'speed', evoName:'The Wild Hunt', evoDesc:'Three hounds that fly, and nothing outruns them.',
    dmg:30, cd:0, count:3, countMax:3, speed:520, pierce:99, radius:230, life:0, homing:0, chain:0,
    every:9, blades:3, slow:0, heal:0, knock:0, union:true,
    desc:'Every hound of Hades, loosed at once.' },
  { id:'union-despair', god:'Atlas & Pan', name:'Despair', icon:'\u26F0', pattern:'pull',
    evoPassive:'luck', evoName:'Despair', evoDesc:'They are dragged in, and they do not stop screaming.',
    dmg:14, cd:0, count:0, countMax:0, speed:0, pierce:99, radius:200, life:0, homing:0, chain:0,
    every:12, blades:0, slow:30, heal:0, knock:0, union:true, fearOverride:true,
    desc:'The weight of the world, and the note they cannot bear.' },
  { id:'union-pandora', god:'Prometheus & Eris', name:"Pandora's Box", icon:'\u25C6', pattern:'mine',
    evoPassive:'might', evoName:"Pandora's Box", evoDesc:'Each ember splits into three on the way out.',
    dmg:18, cd:75, count:3, countMax:3, speed:0, pierce:99, radius:85, life:0, homing:0, chain:0,
    every:0, blades:0, slow:0, heal:0, knock:0, union:true,
    desc:'Every gift of the gods, opened at once.' },
  { id:'union-stormdead', god:'Zeus & Hades', name:'Storm of the Dead', icon:'\u26A1', pattern:'projectile',
    evoPassive:'might', evoName:'Storm of the Dead', evoDesc:'Every bolt that lands raises what it killed.',
    dmg:24, cd:26, count:4, countMax:4, speed:430, pierce:3, radius:10, life:80, homing:1, chain:6,
    every:0, blades:0, slow:0, heal:0, knock:2200, union:true,
    desc:'The sky and the underworld, answering the same call.' },
  { id:'union-judgement', god:'Athena & Nemesis', name:'Judgement', icon:'\u2696', pattern:'reflect',
    evoPassive:'armor', evoName:'Judgement', evoDesc:'Every wound struck is returned threefold.',
    dmg:20, cd:16, count:1, countMax:1, speed:0, pierce:99, radius:190, life:0, homing:0, chain:0,
    every:0, blades:0, slow:0, heal:0, knock:4000, union:true,
    desc:'The aegis and the scales, closed as a fist.' },
  { id:'union-triumph', god:'Nike & Tyche', name:'Triumph', icon:'\u2605', pattern:'boomerang',
    evoPassive:'luck', evoName:'Triumph', evoDesc:'Fortune crowns every returning spear.',
    dmg:28, cd:24, count:4, countMax:4, speed:500, pierce:99, radius:11, life:125, homing:1, chain:3,
    every:0, blades:0, slow:0, heal:0, knock:2600, union:true, desc:'Victory and fortune agree on one impossible outcome.' },
  { id:'union-quietus', god:'Morpheus & Thanatos', name:'Quietus', icon:'\u263D', pattern:'fear',
    evoPassive:'duration', evoName:'Quietus', evoDesc:'Sleep and death become indistinguishable.',
    dmg:16, cd:0, count:0, countMax:0, speed:0, pierce:99, radius:235, life:0, homing:0, chain:0,
    every:10, blades:0, slow:45, heal:0, knock:0, union:true, desc:'A nightmare so complete the horde forgets to fight.' },
  { id:'union-horizon', god:'Boreas & Eos', name:'Burning Horizon', icon:'\u2604', pattern:'beam',
    evoPassive:'cooldown', evoName:'Burning Horizon', evoDesc:'Winter and dawn split the entire arena.',
    dmg:24, cd:16, count:3, countMax:3, speed:0, pierce:99, radius:340, life:0, homing:0, chain:0,
    every:5, blades:0, slow:42, heal:0, knock:1800, union:true, desc:'The coldest wind carrying the first fire of morning.' },
  { id:'union-lament', god:'Orpheus & Persephone', name:'Underworld Lament', icon:'\u2698', pattern:'pet',
    evoPassive:'area', evoName:'Underworld Lament', evoDesc:'The dead flowers sing and hunt.',
    dmg:30, cd:0, count:3, countMax:3, speed:450, pierce:99, radius:260, life:0, homing:0, chain:0,
    every:7, blades:3, slow:24, heal:0, knock:800, union:true, desc:'A funeral garden carried by a song no living throat knows.' },
  { id:'union-tidehunt', god:'Chiron & Triton', name:'Tide Hunt', icon:'\u27B6', pattern:'projectile',
    evoPassive:'might', evoName:'Tide Hunt', evoDesc:'A wave of arrows crosses the arena and returns.',
    dmg:23, cd:20, count:6, countMax:6, speed:500, pierce:5, radius:8, life:94, homing:1, chain:4,
    every:0, blades:0, slow:15, heal:0, knock:2200, union:true, desc:'The master hunter fires through a god-made sea.' },

  // ------------------------------------------------ chain blessings
  // Appended after every existing arm and union so recorded weapon indices and
  // replay transcripts remain stable. Each enters the draft on a later realm,
  // avoiding any change to the Realm 0 golden-run pool.
  { id:'rug', god:'RUG', name:'Rug Pull', icon:'RUG', iconSprite:'w-rug', pattern:'projectile', evoPassive:'area',
    evoName:'Magic Carpet Exit', evoDesc:'The rug grows wider, pierces the whole crowd, and pulls the last laugh back with it.',
    dmg:11, cd:46, count:1, countMax:4, speed:360, pierce:2, radius:12, life:92, homing:1, chain:0,
    every:0, blades:0, slow:12, heal:0, knock:1800, unlockStage:1,
    desc:'Throws a rolling rug through the nearest enemies.' },
  { id:'btc', god:'Bitcoin', name:"Bitcoin's Saylor Moon", icon:'\u20BF', iconSprite:'portrait-saylor', pattern:'pet', evoPassive:'might',
    evoName:'Infinite Moon Strategy', evoDesc:'Saylor splits into three moon guardians and never sells the attack.',
    dmg:12, cd:0, count:1, countMax:3, speed:375, pierce:99, radius:210, life:0, homing:0, chain:0,
    every:13, blades:1, slow:0, heal:0, knock:2600, unlockStage:2,
    desc:'Michael Saylor appears in a moon-guardian uniform and hunts the closest target.' },
  { id:'eth', god:'Ethereum', name:'ETH Liquidity Shower', icon:'\u039E', iconSprite:'portrait-tomlee', pattern:'rain', evoPassive:'greed',
    evoName:'Ultrasound Money', evoDesc:'Tom Lee doubles the downpour and every bill lands like a brick.',
    dmg:15, cd:74, count:4, countMax:10, speed:0, pierce:99, radius:460, life:0, homing:0, chain:0,
    every:0, blades:0, slow:0, heal:0, knock:800, unlockStage:3,
    desc:'Tom Lee appears and showers the nearest enemies with lethal money.' },
  { id:'sol', god:'Solana', name:'SOL Meme Barrage', icon:'SOL', iconSprite:'logo-sol', pattern:'radial', evoPassive:'projcount',
    evoName:'Meme Supercycle', evoDesc:'A second rotating ring fills every gap in the barrage.',
    dmg:6, cd:43, count:8, countMax:16, speed:390, pierce:1, radius:7, life:86, homing:0, chain:0,
    every:0, blades:0, slow:0, heal:0, knock:600, unlockStage:4,
    desc:'Launches meme tiles in every direction at once.' },
  { id:'hype', god:'Hyperliquid', name:'HYPE Hypurr Assassin', icon:'HYPE', iconSprite:'logo-hype', pattern:'pet', evoPassive:'luck',
    evoName:'Hypercat Liquidator', evoDesc:'Three white Hypurr afterimages blink between prey and every claw remains a massive critical hit.',
    dmg:12, cd:0, count:1, countMax:3, speed:540, pierce:99, radius:210, life:0, homing:0, chain:0,
    every:30, blades:1, slow:0, heal:0, knock:4200, unlockStage:5,
    desc:'A white Hypurr assassin pounces through 5 unique targets per level with guaranteed massive critical damage.' },
  { id:'lit', god:'Lighter', name:"Lighter's Proof of Flames", icon:'LIT', iconSprite:'logo-lit', pattern:'radial', evoPassive:'duration',
    evoName:'Full Liquidation', evoDesc:'The flamethrower becomes a white-hot double ring that keeps enemies burning.',
    dmg:5, cd:22, count:10, countMax:18, speed:320, pierce:1, radius:8, life:54, homing:0, chain:0,
    every:0, blades:0, slow:0, heal:0, knock:400, unlockStage:6,
    desc:'Fires a circular flamethrower burst and leaves every target burning.' },
  { id:'hood', god:'Robinhood', name:"HOOD's Green Order Arrow", icon:'HOOD', iconSprite:'logo-hood', pattern:'line', evoPassive:'cooldown',
    evoName:'Sherwood Execution', evoDesc:'A second emerald lane follows the first and crosses the arena at maximum range.',
    dmg:13, cd:34, count:1, countMax:1, speed:680, pierce:99, radius:7, life:160, homing:0, chain:0,
    every:0, blades:0, slow:0, heal:0, knock:2400, unlockStage:7,
    desc:'Fires a green arrow in a straight line through every enemy to maximum range.' },

  // 53: four-of-seven chain fusion. Appended after the chain blessings so no
  // historic or previously shipped blockchain-skill index moves.
  { id:'union-satoshi', god:'Satoshi Nakamoto', name:'Satoshi', icon:'₿', iconSprite:'logo-satoshi', pattern:'radial', evoPassive:'might',
    evoName:'Father of Blockchain', evoDesc:'The Genesis burst releases twenty-one chained blocks through the entire horde.',
    dmg:40, cd:22, count:21, countMax:21, speed:540, pierce:5, radius:10, life:120, homing:1, chain:2,
    every:0, blades:0, slow:0, heal:0, knock:3600, union:true,
    desc:'Satoshi manifests the Genesis block as the strongest chain blessing.' },
];

/** Index of the innate Thrown Stone. Every champion who does not already open
 *  with a projectile gets this as well, so nobody is ever unable to kill. */
export const MORTAL_ARM = ARMS.findIndex((a) => a.id === 'mortal');

/** Per-level scaling applied to arm params. */
export function armScale(level: number, evolved: boolean): { dmg: number; cd: number; area: number; extra: number } {
  const lv = level - 1;
  const dmg = 100 + lv * 26 + (evolved ? 90 : 0);
  const cd = Math.max(30, 100 - lv * 7 - (evolved ? 20 : 0));
  const area = 100 + lv * 8 + (evolved ? 25 : 0);
  const extra = Math.floor(lv / 3);
  return { dmg, cd, area, extra };
}

// ---------------------------------------------------------------- Passives
export interface PassiveDef { id: string; name: string; icon: string; desc: string; max: number }
export const PASSIVES: PassiveDef[] = [
  { id:'might',    name:'Might',        icon:'💪', desc:'+12% damage',              max:8 },
  { id:'area',     name:'Area',         icon:'🌀', desc:'+10% effect radius',       max:8 },
  { id:'cooldown', name:'Swiftness',    icon:'⏱️', desc:'-7% weapon cooldown',      max:8 },
  { id:'speed',    name:'Fleet Foot',   icon:'👣', desc:'+8% move speed',           max:8 },
  { id:'armor',    name:'Bulwark',      icon:'🛡️', desc:'+1 armour (flat reduction)',max:8 },
  { id:'regen',    name:'Vitality',     icon:'❤️', desc:'+0.35 HP/s regeneration',  max:8 },
  { id:'greed',    name:'Greed',        icon:'💰', desc:'+12% experience gained',   max:8 },
  { id:'luck',     name:'Favour',       icon:'🍀', desc:'+8% luck (crits, drops)',  max:8 },
  { id:'magnet',   name:'Magnetism',    icon:'🧲', desc:'+22% pickup radius',       max:6 },
  { id:'maxhp',    name:'Endurance',    icon:'🩸', desc:'+22 max HP',               max:8 },
  { id:'projcount',name:'Multiplicity', icon:'✨', desc:'+1 projectile',            max:4 },
  { id:'duration', name:'Eternity',     icon:'⌛', desc:'+12% effect duration',     max:6 },
  { id:'aegis',    name:'Aegis',        icon:'🏛️', desc:'+8% damage reduction',     max:6 },
];
export const PASSIVE_BY_ID: Record<string, PassiveDef> = Object.fromEntries(PASSIVES.map(p => [p.id, p]));

// ---------------------------------------------------------------- Enemies
export const ENEMIES: EnemyDef[] = [
  { id:'shade',   name:'Shade',            hp:12,  speed:84,  dmg:6,  xp:1,  r:11, ai:'chase',   armor:0, split:0, elite:false, color:0x6b7bab },
  { id:'kobalos', name:'Kobalos',          hp:8,   speed:130,  dmg:4,  xp:1,  r:9,  ai:'chase',   armor:0, split:0, elite:false, color:0x9b7bbf },
  { id:'stymph',  name:'Stymphalian Bird', hp:10,  speed:111,  dmg:5,  xp:2,  r:10, ai:'zigzag',  armor:0, split:0, elite:false, color:0xc9a227 },
  { id:'empusa',  name:'Empusa',           hp:22,  speed:70,  dmg:9,  xp:2,  r:13, ai:'chase',   armor:0, split:0, elite:false, color:0xb5436a },
  { id:'harpy',   name:'Harpy',            hp:15,  speed:140, dmg:7,  xp:3,  r:11, ai:'dasher',  armor:0, split:0, elite:false, color:0x5fa8a0 },
  { id:'satyr',   name:'Satyr',            hp:18,  speed:119,  dmg:8,  xp:3,  r:12, ai:'orbiter', armor:0, split:0, elite:false, color:0x8f6b3f },
  { id:'centaur', name:'Centaur',          hp:33,  speed:97,  dmg:13, xp:4,  r:15, ai:'charger', armor:0, split:0, elite:false, color:0x7a5c3a },
  { id:'hydra',   name:'Hydra Head',       hp:42,  speed:78,  dmg:11, xp:5,  r:14, ai:'chase',   armor:0, split:2, elite:false, color:0x4e8f5a },
  { id:'gorgon',  name:'Gorgon Sentry',    hp:63,  speed:65,  dmg:10, xp:7,  r:16, ai:'ranged',  armor:2, split:0, elite:false, color:0x5c8f3a },
  { id:'cyclops', name:'Cyclops',          hp:97,  speed:59,  dmg:17, xp:8,  r:20, ai:'chase',   armor:3, split:0, elite:false, color:0xa0744a },
  { id:'talos',   name:'Talos Bronze',     hp:128, speed:54,  dmg:19, xp:10, r:21, ai:'charger', armor:6, split:0, elite:false, color:0xb08d3c },
  { id:'erinyes', name:'Erinyes',          hp:190, speed:130,  dmg:16, xp:24, r:19, ai:'chase',   armor:2, split:0, elite:true,  color:0x8b2f4f },
  { id:'chimera', name:'Chimera',          hp:240, speed:84,  dmg:23, xp:26, r:23, ai:'charger', armor:4, split:0, elite:true,  color:0xa8412f },
  { id:'cerberus',name:'Cerberus',         hp:280, speed:103,  dmg:19, xp:30, r:24, ai:'dasher',  armor:4, split:0, elite:true,  color:0x6f4a8f },
  { id:'siren',   name:'Siren',            hp:160, speed:92,  dmg:12, xp:22, r:18, ai:'ranged',  armor:1, split:0, elite:true,  color:0x3f8f9f },
  // ---- Act II roster: each of these changes how a fight is fought
  { id:'wraith',   name:'Wraith',           hp:70,  speed:100,  dmg:14, xp:6,  r:15, ai:'phaser',  armor:0, split:0, elite:false, color:0x7f9fd8 },
  { id:'toxotes',  name:'Toxotes',          hp:43,  speed:70,  dmg:9,  xp:5,  r:13, ai:'volley',  armor:1, split:0, elite:false, color:0x9a7f4a },
  { id:'lamia',    name:'Lamia',            hp:110, speed:62,  dmg:10, xp:9,  r:16, ai:'healer',  armor:2, split:0, elite:false, color:0x7a5f9f },
  { id:'scylla',   name:'Scylla',           hp:150, speed:68,  dmg:16, xp:11, r:19, ai:'puller',  armor:2, split:0, elite:false, color:0x4f6f8f },
  { id:'gigantes', name:'Gigantes',         hp:240, speed:51,  dmg:24, xp:14, r:23, ai:'slammer', armor:5, split:0, elite:false, color:0x8f7f5f },
  { id:'empusa2',  name:'Empusa Leaper',    hp:80,  speed:89,  dmg:15, xp:7,  r:14, ai:'leaper',  armor:1, split:0, elite:false, color:0xb5436a },
  { id:'skeleton', name:'Skeleton Hoplite', hp:130, speed:59,  dmg:13, xp:8,  r:16, ai:'chase',   armor:8, split:0, elite:false, color:0xd8d2c0 },
  { id:'harpy2',   name:'Harpy Flock',      hp:27,  speed:170, dmg:8,  xp:3,  r:9,  ai:'dasher',  armor:0, split:0, elite:false, color:0x5fa8a0 },
  { id:'mormo',    name:'Mormo',            hp:95,  speed:81,  dmg:12, xp:6,  r:15, ai:'zigzag',  armor:1, split:2, elite:false, color:0x8f5f7f },
  { id:'stymph2',  name:'Bronze Flock',     hp:58,  speed:130,  dmg:11, xp:6,  r:12, ai:'orbiter', armor:3, split:0, elite:false, color:0xc9a227 },
  { id:'shade2',   name:'Greater Shade',    hp:175, speed:76,  dmg:18, xp:12, r:18, ai:'chase',   armor:3, split:3, elite:false, color:0x4f5f8f },
  { id:'titan',    name:'Titan Spawn',      hp:420, speed:46,  dmg:30, xp:30, r:28, ai:'slammer', armor:9, split:0, elite:true,  color:0xd8c27a },
];
export const ENEMY_BY_ID: Record<string, EnemyDef> = Object.fromEntries(ENEMIES.map(e => [e.id, e]));

/** Spawn table unlocks: [minute, enemy id, weight]. */
export const SPAWN_TABLE: [number, string, number][] = [
  [0.0,  'shade',   60], [0.0,  'kobalos', 45],
  [2.0,  'stymph',  34], [2.0,  'empusa',  26],
  [4.0,  'harpy',   30], [4.0,  'satyr',   22],
  [6.5,  'centaur', 20], [6.5,  'hydra',   16],
  [9.0,  'gorgon',  16], [9.0,  'cyclops', 12],
  [12.0, 'talos',   10], [14.0, 'erinyes', 7],
  [16.0, 'chimera', 6],  [16.0, 'cerberus',6], [16.0, 'siren', 6],
];

// ---------------------------------------------------------------- Bosses
export const BOSSES: BossDef[] = [
  { id:'lion',  name:'Nemean Lion', god:'—',        hp:2700,  speed:74, dmg:22, r:32, xp:400, color:0xc9a227, attacks:['charge','radial'] },
  { id:'medusa',name:'Medusa',      god:'—',        hp:4500, speed:60, dmg:24, r:33, xp:700, color:0x5c8f3a, attacks:['volley','summon','radial'] },
  { id:'ladon', name:'Ladon',       god:'—',        hp:7200, speed:56, dmg:26, r:36, xp:1100,color:0x4e8f5a, attacks:['radial','summon','volley'] },
  { id:'ares',  name:'Ares',        god:'God of War',       hp:10800, speed:78, dmg:32, r:38, xp:1800,color:0xa8412f, attacks:['charge','volley','radial','summon'] },
  { id:'zeus',  name:'Zeus',        god:'King of Olympus',  hp:18000, speed:66, dmg:38, r:42, xp:3000,color:0x6ba8ff, attacks:['radial','volley','summon','charge'] },
  // ---- second act: the ones the first five were keeping locked up
  { id:'hades', name:'Hades',       god:'Lord of the Underworld', hp:27000, speed:62, dmg:44, r:44, xp:4200, color:0x5c3f8f, attacks:['radial','beam','summon','spiral'] },
  { id:'poseidon', name:'Poseidon', god:'Earthshaker',      hp:33000, speed:58, dmg:48, r:45, xp:5200, color:0x3f8fc4, attacks:['slam','volley','radial','beam'] },
  { id:'minotaur', name:'The Minotaur', god:'Bull of Knossos', hp:24000, speed:76, dmg:42, r:43, xp:4600, color:0xa06a3a, attacks:['charge','slam','charge'] },
  { id:'hydra',  name:'The Lernaean Hydra', god:'Nine Heads', hp:42000, speed:54, dmg:42, r:48, xp:6400, color:0x4e8f5a, attacks:['volley','summon','spiral','radial'] },
  { id:'cronus', name:'Cronus',     god:'Devourer of Sons',  hp:57000, speed:60, dmg:54, r:47, xp:8200, color:0xd8c27a, attacks:['spiral','beam','summon','slam'] },
  { id:'cerberus', name:'Cerberus', god:'The Three-Headed',  hp:32000, speed:78, dmg:44, r:46, xp:6000, color:0x6f4a8f, attacks:['charge','summon','slam'] },
  { id:'typhon', name:'Typhon',     god:'Father of All Monsters', hp:78000, speed:56, dmg:62, r:54, xp:11000, color:0xb03a2e, attacks:['spiral','slam','beam','summon','volley'] },
];

// ---------------------------------------------------------------- Biomes
export interface BiomeDef { name: string; sub: string; floor: number; floor2: number; accent: number; danger: string }
export const BIOMES: BiomeDef[] = [
  { name:'NEMEA',        sub:'Fields of the Fallen',  floor:0x33402c, floor2:0x3b4a32, accent:0x8fae5e, danger:'ancient battlefield' },
  { name:'TARTARUS',     sub:'The Burning Pit',       floor:0x241114, floor2:0x2d1719, accent:0xc4452f, danger:'molten fissures' },
  { name:'ATLANTIS',     sub:'The Drowned Wilds',     floor:0x1b2f24, floor2:0x223a2b, accent:0x4fb87f, danger:'man-eating thicket' },
  { name:'OLYMPUS',      sub:'The High Passes',       floor:0x3b4048, floor2:0x454b54, accent:0xcfd6dc, danger:'frozen scree' },
  { name:'TITANOMACHY',  sub:'War of the Titans',     floor:0x241f33, floor2:0x2c2740, accent:0xb06bd8, danger:'cracked heaven' },
];
export const BIOME_TICKS = RUN_TICKS / BIOMES.length;

// ---------------------------------------------------------------- Tuning
export const XP_BASE = 5;
/** Integer-only XP curve — no Math.pow, so it is bit-identical everywhere. */
export function xpForLevel(level: number): number {
  return XP_BASE + level * 6 + level * level;
}


// ---------------------------------------------------------------- characters
export interface CharDef {
  id: string;
  name: string;
  title: string;
  startArm: number;
  weapon: string;
  bonus: Partial<PlayerStats>;
  unlockStage: number;   // stage index that unlocks them (-1 = open)
  desc: string;
}

export const CHARACTERS: CharDef[] = [
  { id:'perseus', name:'PERSEUS', title:'Slayer of Medusa', startArm:4, weapon:'Harpe',
    bonus:{ speed:16 }, unlockStage:-1,
    desc:'The winged sandals carry him further than any mortal walks.' },
  { id:'achilles', name:'ACHILLES', title:'The Unbroken', startArm:15, weapon:'Scales of Retribution',
    bonus:{ armor:4, might:12, speed:-6 }, unlockStage:0,
    desc:'Wrath given form. Very little reaches the part that matters.' },
  { id:'artemis', name:'ARTEMIS', title:'Swift Huntress', startArm:2, weapon:'Moon Bow',
    bonus:{ cooldown:18, projAdd:1, maxhp:-20 }, unlockStage:0,
    desc:'Strikes faster than anything alive. Ask Actaeon. Oh, you cannot.' },
  { id:'heracles', name:'HERACLES', title:'Nemean Champion', startArm:3, weapon:'Forge Hammer',
    bonus:{ might:28, maxhp:210, speed:-20 }, unlockStage:1,
    desc:'Twelve labours, and not one of them subtle. Everything he does lands like an anvil.' },
  { id:'medea', name:'MEDEA', title:'Witch of Colchis', startArm:11, weapon:'Crossroads Torch',
    bonus:{ cooldown:22, area:15, maxhp:-30 }, unlockStage:1,
    desc:'Wild magic answers her. Her hands are never clean.' },
  { id:'orpheus', name:'ORPHEUS', title:'Voice of the Underworld', startArm:8, weapon:'Sun Cithara',
    bonus:{ regen:300, maxhp:90, might:-12 }, unlockStage:2,
    desc:'He sang his way out of Hades once. He does not fight; he endures.' },
  { id:'odysseus', name:'ODYSSEUS', title:'Sacker of Cities', startArm:9, weapon:'Aegis Barrier',
    bonus:{ luck:28, greed:35, magnet:30 }, unlockStage:2,
    desc:'Favoured by Athena, and never short of a trick. Everything he finds is worth more.' },
  { id:'cassandra', name:'CASSANDRA', title:'She Who Sees', startArm:14, weapon:'Veil of Night',
    bonus:{ area:28, duration:22, luck:-20 }, unlockStage:3,
    desc:'Cursed to know exactly how this ends, and to be believed by no one.' },
];


// ---------------------------------------------------------------- stages
// Each stage is a self-contained run with a boss gate at the end. Clearing a
// stage unlocks the next, pays out Drachma and rolls for a unique drop.
export interface StageDef {
  id: string;
  name: string;
  sub: string;
  biome: number;
  hazard: 'lava' | 'water' | 'void' | 'ice' | 'bramble';
  hazardName: string;
  pools: number;
  poolR: number;
  poolDmg: number;
  poolSlow: number;
  minutes: number;      // length of the run
  boss: number;         // index into BOSSES
  diff: number;         // percent multiplier on enemy hp / damage / spawn rate
  reward: number;       // Drachma on clear
  unlockAfter: number;  // stage index required to enter (-1 = open)
  minibosses?: number[]; // mid-stage boss encounter(s)
  /** Enemy pool. Each realm fields its own roster, so Act II plays differently. */
  enemies: string[];
  blurb: string;
}

export const STAGES: StageDef[] = [
  { id:'nemea', name:'NEMEA', sub:'Fields of the Fallen', biome:0,
    hazard:'bramble', hazardName:'Thorned thickets', pools:14, poolR:150, poolDmg:0, poolSlow:42,
    minutes:3, boss:0, minibosses:[], diff:100, reward:400, unlockAfter:-1,
    enemies: ['shade', 'kobalos', 'stymph', 'empusa', 'harpy', 'satyr', 'centaur'],
    blurb:'A battlefield the gods abandoned. Broken columns and the dead who will not stay down.' },
  { id:'tartarus', name:'TARTARUS', sub:'The Burning Pit', biome:1,
    hazard:'lava', hazardName:'Molten fissures', pools:20, poolR:165, poolDmg:6, poolSlow:20,
    minutes:3, boss:1, minibosses:[], diff:120, reward:800, unlockAfter:0,
    enemies: ['shade', 'empusa', 'harpy', 'satyr', 'centaur', 'hydra', 'cyclops', 'erinyes'],
    blurb:'The floor is older than the sky and it is still angry. The fissures burn you and the horde alike.' },
  { id:'atlantis', name:'ATLANTIS', sub:'The Drowned Wilds', biome:2,
    hazard:'water', hazardName:'Flooded pools', pools:18, poolR:185, poolDmg:0, poolSlow:52,
    minutes:3, boss:2, minibosses:[], diff:145, reward:1400, unlockAfter:1,
    enemies: ['shade', 'harpy', 'hydra', 'gorgon', 'siren', 'cerberus', 'stymph', 'erinyes'],
    blurb:'A drowned jungle. The water is waist-deep, cold, and full of things that do not need to breathe.' },
  { id:'olympus', name:'OLYMPUS', sub:'The High Passes', biome:3,
    hazard:'ice', hazardName:'Frozen scree', pools:14, poolR:175, poolDmg:0, poolSlow:62,
    minutes:4, boss:3, minibosses:[], diff:170, reward:2200, unlockAfter:2,
    enemies: ['shade', 'kobalos', 'centaur', 'gorgon', 'cyclops', 'talos', 'siren', 'chimera'],
    blurb:'Switchbacks of black rock and ice, high enough that the gods take the long way round.' },
  { id:'titanomachy', name:'TITANOMACHY', sub:'War of the Titans', biome:4,
    hazard:'void', hazardName:'Rifts of the void', pools:18, poolR:160, poolDmg:10, poolSlow:35,
    minutes:4, boss:4, minibosses:[], diff:185, reward:3500, unlockAfter:3,
    enemies: ['shade', 'stymph', 'centaur', 'gorgon', 'cyclops', 'talos', 'chimera', 'cerberus', 'erinyes'],
    blurb:'Where the war never ended. The sky is cracked and something on the other side is looking back.' },
  { id:'underworld', name:'THE UNDERWORLD', sub:'What Hades Keeps', biome:4,
    hazard:'void', hazardName:'Rivers of the dead', pools:22, poolR:170, poolDmg:11, poolSlow:38,
    minutes:3, boss:5, minibosses:[], diff:240, reward:5000, unlockAfter:4,
    enemies: ['shade', 'skeleton', 'wraith', 'shade2', 'mormo', 'lamia', 'erinyes', 'cerberus', 'gigantes'],
    blurb:'Every soul that ever died is down here, and most of them are on his side.' },
  { id:'drowneddeep', name:'THE DROWNED DEEP', sub:'Beneath Atlantis', biome:2,
    hazard:'water', hazardName:'Crushing depths', pools:24, poolR:200, poolDmg:4, poolSlow:58,
    minutes:4, boss:6, minibosses:[], diff:285, reward:7000, unlockAfter:5,
    enemies: ['shade', 'harpy2', 'toxotes', 'scylla', 'hydra', 'gorgon', 'lamia', 'siren', 'stymph2'],
    blurb:'Past the last light. The pressure alone would kill a mortal. You are only mostly mortal.' },
  { id:'labyrinth', name:'THE LABYRINTH', sub:'No Way Out', biome:0,
    hazard:'bramble', hazardName:'Dead ends', pools:26, poolR:150, poolDmg:0, poolSlow:55,
    minutes:3, boss:7, minibosses:[], diff:335, reward:9500, unlockAfter:6,
    enemies: ['shade', 'skeleton', 'empusa2', 'mormo', 'toxotes', 'centaur', 'gigantes', 'titan'],
    blurb:'A maze built to hold one thing. You are not the one it was built to hold.' },
  { id:'serpentmarsh', name:'THE SERPENT MARSH', sub:'Where Heads Regrow', biome:2,
    hazard:'water', hazardName:'Venom pools', pools:22, poolR:180, poolDmg:5, poolSlow:44,
    minutes:4, boss:8, minibosses:[], diff:390, reward:12500, unlockAfter:7,
    enemies: ['shade', 'hydra', 'mormo', 'lamia', 'scylla', 'gorgon', 'toxotes', 'shade2'],
    blurb:'Cut one head and learn something about your arithmetic.' },
  { id:'hourglass', name:'THE HOURGLASS', sub:'Time Runs Backwards', biome:3,
    hazard:'ice', hazardName:'Frozen moments', pools:20, poolR:180, poolDmg:0, poolSlow:70,
    minutes:4, boss:9, minibosses:[], diff:410, reward:16000, unlockAfter:8,
    enemies: ['shade', 'wraith', 'skeleton', 'empusa2', 'toxotes', 'stymph2', 'gigantes', 'titan'],
    blurb:'He ate his own children to stop a prophecy. He has had a long time to think about it.' },
  { id:'othrys', name:'MOUNT OTHRYS', sub:'Father of All Monsters', biome:1,
    hazard:'lava', hazardName:'The world breaking', pools:18, poolR:165, poolDmg:6, poolSlow:15,
    minutes:4, boss:11, minibosses:[], diff:430, reward:24000, unlockAfter:9,
    enemies: ['shade', 'wraith', 'skeleton', 'shade2', 'scylla', 'gigantes', 'cerberus', 'titan'],
    blurb:'The last thing. Older than the gods, and it has been awake the whole time.' },
];

// ---------------------------------------------------------------- items
export type Rarity = 'common' | 'rare' | 'epic' | 'mythic';

/** Two currencies, two jobs.
 *  OBOL  - off-chain, non-transferable, earned by playing. Buys base gear.
 *  DINAR - on-chain, transferable. Buys expression and disclosed forge attempts.
 *  Oridecon remains the play-earned gate on every forge attempt. */
export type Currency = 'obol' | 'dinar';

export interface ItemDef {
  id: string;
  name: string;
  kind: 'weapon' | 'armor' | 'relic' | 'cosmetic';
  rarity: Rarity;
  cost: number;                 // in `currency`
  bonus: Partial<PlayerStats>;
  startArm?: number;            // weapons set your opening Divine Arm
  evoBoost?: boolean;           // relics: starts one evolving passive at rank 1
  desc: string;
  /** Rolled affixes. Every drop of the same relic rolls DIFFERENT values - this
   *  is what makes a grind exist: you are not hunting the item, you are hunting
   *  the roll. min/max are in each stat's native unit. */
  affixes?: { stat: string; min: number; max: number }[];
  tradeable: boolean;
  /** Only obtainable in THE ABYSS. The reason to risk an endless run. */
  abyssOnly?: boolean;           // unique drops are the NFT tier
  currency: Currency;
  /** Base item purchase currency; forging is a separate disclosed sink. */
  power: boolean;
  /** Salvage value in Obol when you find a duplicate. */
  salvage?: number;
}

export const RARITY_COLOR: Record<Rarity, number> = {
  common: 0xb9b2a0, rare: 0x5fb7e8, epic: 0xb06bd8, mythic: 0xe8b93c,
};

export const ITEMS: ItemDef[] = [
  // --- weapons: set your opening Divine Arm (Obol - power)
  { id:'w-zeus', name:'Sigil of the Storm', kind:'weapon', rarity:'rare', cost:600, currency:'obol', power:true, startArm:0,
    bonus:{ might:8 }, desc:'Open every run with the Thunder Sigil.', tradeable:false },
  { id:'w-poseidon', name:'Tidecaller Trident', kind:'weapon', rarity:'rare', cost:600, currency:'obol', power:true, startArm:1,
    bonus:{ area:10 }, desc:'Open with the Trident of Tides.', tradeable:false },
  { id:'w-artemis', name:'Bow of Selene', kind:'weapon', rarity:'epic', cost:1100, currency:'obol', power:true, startArm:2,
    bonus:{ projAdd:1 }, desc:'Open with the Moon Bow. One extra projectile.', tradeable:false },
  { id:'w-heph', name:'Anvil-Forged Hammer', kind:'weapon', rarity:'epic', cost:1200, currency:'obol', power:true, startArm:3,
    bonus:{ area:12 }, desc:'Open with the Forge Hammer.', tradeable:false },
  { id:'w-hades', name:'Helm of the Unseen', kind:'weapon', rarity:'epic', cost:1300, currency:'obol', power:true, startArm:7,
    bonus:{ might:14 }, desc:'Open with the Helm of Darkness.', tradeable:false },
  { id:'w-athena', name:'Aegis of the Wise', kind:'weapon', rarity:'epic', cost:1200, currency:'obol', power:true, startArm:9,
    bonus:{ armor:3, aegis:10 }, desc:'Open with the Aegis Barrier.', tradeable:false },
  { id:'w-nemesis', name:'Scales of Debt', kind:'weapon', rarity:'mythic', cost:2400, currency:'obol', power:true, startArm:15,
    bonus:{ might:18 }, desc:'Open with the Scales of Retribution.', tradeable:false },
  { id:'w-hecate', name:'Torch of Three Roads', kind:'weapon', rarity:'mythic', cost:2200, currency:'obol', power:true, startArm:11,
    bonus:{ cooldown:10 }, desc:'Open with the Crossroads Torch.', tradeable:false },

  // --- armour (Obol - power)
  { id:'a-linen', name:'Linothorax', kind:'armor', rarity:'common', cost:250, currency:'obol', power:true,
    bonus:{ armor:2 }, desc:'Layered linen. Light, cheap, stops a spear.', tradeable:false },
  { id:'a-bronze', name:'Bronze Cuirass', kind:'armor', rarity:'common', cost:450, currency:'obol', power:true,
    bonus:{ armor:4, speed:-4 }, desc:'Heavy bronze plate. Protects, slows.', tradeable:false },
  { id:'a-sandals', name:'Talaria', kind:'armor', rarity:'rare', cost:700, currency:'obol', power:true,
    bonus:{ speed:18 }, desc:'Winged sandals. Nothing catches you.', tradeable:false },
  { id:'a-hide', name:'Nemean Pelt', kind:'armor', rarity:'rare', cost:900, currency:'obol', power:true,
    bonus:{ armor:3, maxhp:40 }, desc:'Nothing cuts it. Nothing.', tradeable:false },
  { id:'a-ithaca', name:'Cloak of Ithaca', kind:'armor', rarity:'rare', cost:850, currency:'obol', power:true,
    bonus:{ greed:25, luck:15 }, desc:'Worn by a man who always came home richer.', tradeable:false },
  { id:'a-oracle', name:'Veil of the Pythia', kind:'armor', rarity:'epic', cost:1400, currency:'obol', power:true,
    bonus:{ duration:20, area:12 }, desc:'Fumes of the oracle cling to it.', tradeable:false },
  { id:'a-forge', name:'Adamantine Harness', kind:'armor', rarity:'epic', cost:1600, currency:'obol', power:true,
    bonus:{ armor:6, might:10, speed:-6 }, desc:'Forged in the crater of Lemnos.', tradeable:false },
  { id:'a-ambrosia', name:'Ambrosial Shroud', kind:'armor', rarity:'mythic', cost:2600, currency:'obol', power:true,
    bonus:{ regen:250, maxhp:50 }, desc:'The food of gods, woven into cloth.', tradeable:false },

  // --- unique relics: FOUND, never bought. The tradeable (NFT) tier.
  { id:'r-ichor', name:'Vial of Ichor', kind:'relic', rarity:'epic', cost:0, currency:'obol', power:true, affixes: [{ stat:'regen', min:120, max:320 }, { stat:'maxhp', min:10, max:34 }, { stat:'armor', min:0, max:2 }], salvage:350,
    bonus:{ regen:200, maxhp:20 }, evoBoost:true, desc:'Golden blood of the gods.', tradeable:true },
  { id:'r-thunder', name:'Shard of Thunder', kind:'relic', rarity:'epic', cost:0, currency:'obol', power:true, affixes: [{ stat:'might', min:10, max:30 }, { stat:'cooldown', min:4, max:14 }, { stat:'crit', min:10, max:40 }], salvage:400,
    bonus:{ might:20, cooldown:8 }, evoBoost:true, desc:'A splinter of a bolt that fell short.', tradeable:true },
  { id:'r-caduceus', name:'Caduceus', kind:'relic', rarity:'epic', cost:0, currency:'obol', power:true, affixes: [{ stat:'speed', min:12, max:32 }, { stat:'magnet', min:20, max:60 }, { stat:'luck', min:4, max:14 }], salvage:450,
    bonus:{ speed:22, magnet:40 }, evoBoost:true, desc:'Two serpents, one staff, no arguments.', tradeable:true },
  { id:'r-apple', name:'Golden Apple', kind:'relic', rarity:'mythic', cost:0, currency:'obol', power:true, affixes: [{ stat:'maxhp', min:50, max:120 }, { stat:'regen', min:80, max:220 }], salvage:800,
    bonus:{ maxhp:240, regen:150, speed:-6 }, evoBoost:true, desc:'From the garden at the edge of the world.', tradeable:true },
  { id:'r-fleece', name:'Golden Fleece', kind:'relic', rarity:'mythic', cost:0, currency:'obol', power:true, affixes: [{ stat:'armor', min:3, max:8 }, { stat:'greed', min:20, max:60 }, { stat:'luck', min:12, max:38 }], salvage:850,
    bonus:{ armor:5, greed:40, luck:25 }, evoBoost:true, desc:'Worth a kingdom. Guards the one who carries it.', tradeable:true },
  { id:'r-aegis', name:'Aegis Fragment', kind:'relic', rarity:'mythic', cost:0, currency:'obol', power:true, affixes: [{ stat:'aegis', min:12, max:30 }, { stat:'armor', min:2, max:7 }, { stat:'maxhp', min:20, max:60 }], salvage:900,
    bonus:{ aegis:20, armor:4 }, evoBoost:true, desc:'A scale of the shield of Athena.', tradeable:true },
  { id:'r-moirai', name:'Thread of the Moirai', kind:'relic', rarity:'mythic', cost:0, currency:'obol', power:true, affixes: [{ stat:'duration', min:18, max:44 }, { stat:'cooldown', min:8, max:22 }], salvage:950,
    bonus:{ duration:30, cooldown:14 }, evoBoost:true, desc:'Cut before you were born. Still attached.', tradeable:true },
  { id:'r-tartarus', name:'Key to Tartarus', kind:'relic', rarity:'mythic', cost:0, currency:'obol', power:true, affixes: [{ stat:'might', min:18, max:44 }, { stat:'maxhp', min:20, max:64 }, { stat:'armor', min:1, max:5 }], salvage:1200,
    bonus:{ might:30, maxhp:120, armor:3 }, evoBoost:true, desc:'It opens. It also closes.', tradeable:true },

  // --- cosmetics: DINAR only. Zero power. Forging is the other DINAR sink.
  { id:'c-pelt', name:'God-Touched Pelt', kind:'cosmetic', rarity:'rare', cost:60, currency:'dinar', power:false,
    bonus:{}, desc:'A cloak that smoulders faintly. Purely for the eyes of others.', tradeable:false },
  { id:'c-wreath', name:'Wreath of Olympus', kind:'cosmetic', rarity:'epic', cost:140, currency:'dinar', power:false,
    bonus:{}, desc:'Laurel that never wilts. Worn by those who have already won something.', tradeable:false },
  { id:'c-ichor-trail', name:'Ichor Trail', kind:'cosmetic', rarity:'epic', cost:180, currency:'dinar', power:false,
    bonus:{}, desc:'You bleed gold, and it stays on the ground a moment longer.', tradeable:false },
  { id:'c-thunder-sigil', name:'Storm Sigil', kind:'cosmetic', rarity:'mythic', cost:320, currency:'dinar', power:false,
    bonus:{}, desc:'Lightning answers your kills. It does nothing else.', tradeable:false },
  { id:'c-titan-crown', name:'Crown of the Titans', kind:'cosmetic', rarity:'mythic', cost:500, currency:'dinar', power:false,
    bonus:{}, desc:'Taken from something that should not have been killable.', tradeable:false },
];

// --- ABYSS EXCLUSIVES: found only in endless, never in the campaign.
// These are the answer to "why risk it" - a tier of power that simply does not
// exist on the campaign track.
export const ABYSS_RELICS: ItemDef[] = [
  { id:'x-styx', name:'Water of the Styx', kind:'relic', rarity:'epic', cost:0, currency:'obol', power:true,
    affixes: [{ stat:'maxhp', min:34, max:90 }, { stat:'regen', min:160, max:360 }, { stat:'armor', min:1, max:4 }], salvage:600, abyssOnly:true, bonus:{ maxhp:180, regen:250, armor:2 }, evoBoost:true,
    desc:'One dip and the blade will not find you.', tradeable:true },
  { id:'x-nectar', name:'Nectar of the Gods', kind:'relic', rarity:'epic', cost:0, currency:'obol', power:true,
    affixes: [{ stat:'might', min:14, max:34 }, { stat:'cooldown', min:6, max:18 }, { stat:'crit', min:12, max:44 }], salvage:700, abyssOnly:true, bonus:{ might:22, cooldown:12 }, evoBoost:true,
    desc:'Poured rather than earned. It tastes of unfairness.', tradeable:true },
  { id:'x-ambrosia-seed', name:'Seed of the First Tree', kind:'relic', rarity:'mythic', cost:0, currency:'obol', power:true,
    affixes: [{ stat:'maxhp', min:60, max:130 }, { stat:'regen', min:200, max:420 }, { stat:'luck', min:10, max:32 }], salvage:1100, abyssOnly:true, bonus:{ maxhp:270, regen:300, luck:20 }, evoBoost:true,
    desc:'It grows while you sleep. That should not be possible.', tradeable:true },
  { id:'x-titan-heart', name:'Heart of a Titan', kind:'relic', rarity:'mythic', cost:0, currency:'obol', power:true,
    affixes: [{ stat:'might', min:24, max:58 }, { stat:'maxhp', min:34, max:90 }, { stat:'speed', min:-14, max:-2 }], salvage:1600, abyssOnly:true, bonus:{ might:38, maxhp:180, speed:-8 }, evoBoost:true,
    desc:'Still beating. Someone should study that. Someone should run.', tradeable:true },
  { id:'x-chronos', name:'Sand of Chronos', kind:'relic', rarity:'mythic', cost:0, currency:'obol', power:true,
    affixes: [{ stat:'cooldown', min:16, max:38 }, { stat:'duration', min:20, max:50 }, { stat:'speed', min:6, max:20 }], salvage:1800, abyssOnly:true, bonus:{ cooldown:26, duration:34, speed:12 }, evoBoost:true,
    desc:'Time is a river. This is a handful of it, going the wrong way.', tradeable:true },
  { id:'x-apeiron', name:'The Apeiron', kind:'relic', rarity:'mythic', cost:0, currency:'obol', power:true,
    affixes: [{ stat:'might', min:28, max:64 }, { stat:'armor', min:3, max:9 }, { stat:'maxhp', min:50, max:120 }, { stat:'cooldown', min:8, max:24 }], salvage:2600, abyssOnly:true, bonus:{ might:44, crit:0, armor:6, maxhp:240, cooldown:14 }, evoBoost:true,
    desc:'The boundless. It has no top and no bottom, which is exactly the problem.', tradeable:true },
];

/** Everything obtainable, in one list. */
export const ALL_RELICS: ItemDef[] = ITEMS.filter((i) => i.kind === 'relic').concat(ABYSS_RELICS);

export const ABYSS_DROP_TABLE: string[] = ABYSS_RELICS.map((i) => i.id);


/** Direct-purchase cosmetic stock. Forging is handled by the smithy. */
export const COSMETICS: ItemDef[] = ITEMS.filter((i) => i.kind === 'cosmetic');

export const ITEM_BY_ID: Record<string, ItemDef> = Object.fromEntries(ITEMS.map((i) => [i.id, i]));

// ABYSS exclusives live outside ITEMS (they are never sold and never drop on
// the campaign track) but must still resolve for loadouts and the armoury.
for (const it of ABYSS_RELICS) ITEM_BY_ID[it.id] = it;

/** Unique drops rolled on a stage clear, weighted by stage difficulty. */
export const DROP_TABLE: string[] = [
  'r-ichor', 'r-caduceus', 'r-thunder', 'r-apple', 'r-fleece', 'r-aegis', 'r-moirai', 'r-tartarus',
];


// ---------------------------------------------------------------- stat points
// FIVE attributes. Each bundles the internal stats it drives, so a point always
// means something legible: no trap stats, no spreadsheet.
// Everything else that used to be a stat (area, duration, extra projectiles,
// pickup radius) lives in the boon draft instead, where it belongs.
export interface StatGrant {
  stat: string;
  amount: number;   // per point
  /** 'tenths' means the raw value is stored x10 (crit chance style). */
  unit?: 'plain' | 'tenths';
}

export interface StatDef {
  id: string;
  name: string;
  icon: string;
  tagline: string;
  /** Attribute ranks are finite. Unbounded armour/regen created immortal builds. */
  max: number;
  grants: StatGrant[];
}

export const STATS: StatDef[] = [
  { id:'might', name:'MIGHT', icon:'\u2694', tagline:'Raw power. Damage, and the crits that ride on it.', max:12,
    grants:[ { stat:'might', amount:6 }, { stat:'crit', amount:12, unit:'tenths' }, { stat:'critDmg', amount:8 } ] },
  { id:'haste', name:'HASTE', icon:'\u26A1', tagline:'The hands move first. Every arm strikes sooner.', max:10,
    grants:[ { stat:'cooldown', amount:4 } ] },
  { id:'vigour', name:'VIGOUR', icon:'\u2764', tagline:'More life and measured recovery, not invulnerability.', max:12,
    grants:[ { stat:'maxhp', amount:10 }, { stat:'regen', amount:15 } ] },
  { id:'swiftness', name:'SWIFTNESS', icon:'\u27A4', tagline:'Feet like Hermes. Nothing lands on you.', max:10,
    grants:[ { stat:'speed', amount:4 } ] },
  { id:'fortune', name:'FORTUNE', icon:'\u2663', tagline:'Fate bends. Better drops, more coin, wider reach.', max:10,
    grants:[ { stat:'luck', amount:6 }, { stat:'greed', amount:8 }, { stat:'magnet', amount:8 } ] },
];

// ---------------------------------------------------------------- recipes
// The VS model exactly: TWO routes to a greater power, both gated behind a
// treasure chest so the payoff is never a menu choice.
//   EVOLUTION  one weapon at max level + its paired passive at rank 3
//   UNION      two different weapons, BOTH at max level
export interface UnionDef {
  id: string;
  /** Arm ids that must all be maxed. Order does not matter. */
  parts: string[];
  /** Number of listed parts required. Defaults to every part. */
  required?: number;
  /** Whether individually evolved ingredients still qualify as maxed parts. */
  allowEvolved?: boolean;
  /** Arm id of the fused result (must have union:true). */
  result: string;
  name: string;
  desc: string;
}

export const UNIONS: UnionDef[] = [
  { id:'eclipse', parts:['helios', 'selene'], result:'union-eclipse', name:'Eclipse',
    desc:'Sun Chariot + Crescent Sweep' },
  { id:'hunt', parts:['cerberus', 'pegasus'], result:'union-hunt', name:'The Wild Hunt',
    desc:'Hound of Hades + Winged Steed' },
  { id:'despair', parts:['atlas', 'pan'], result:'union-despair', name:'Despair',
    desc:'Weight of the World + Pipes of Pan' },
  { id:'pandora', parts:['prometheus', 'eris'], result:'union-pandora', name:"Pandora's Box",
    desc:'Stolen Ember + Apple of Discord' },
  { id:'stormdead', parts:['zeus', 'hades'], result:'union-stormdead', name:'Storm of the Dead',
    desc:'Thunder Sigil + Helm of Darkness' },
  { id:'judgement', parts:['athena', 'nemesis'], result:'union-judgement', name:'Judgement',
    desc:'Aegis Barrier + Scales of Retribution' },
  { id:'triumph', parts:['nike', 'tyche'], result:'union-triumph', name:'Triumph',
    desc:'Laurel Spear + Wheel of Fortune' },
  { id:'quietus', parts:['morpheus', 'thanatos'], result:'union-quietus', name:'Quietus',
    desc:'Dream Sand + Black Wing' },
  { id:'horizon', parts:['boreas', 'eos'], result:'union-horizon', name:'Burning Horizon',
    desc:'North Wind + Dawn Mantle' },
  { id:'lament', parts:['orpheus', 'persephone'], result:'union-lament', name:'Underworld Lament',
    desc:'Lyre of Mourning + Asphodel Bloom' },
  { id:'tidehunt', parts:['chiron', 'triton'], result:'union-tidehunt', name:'Tide Hunt',
    desc:'Centaur Bow + Conch of the Deep' },
  { id:'satoshi', parts:['rug', 'btc', 'eth', 'sol', 'hype', 'lit', 'hood'], required:4, allowEvolved:true,
    result:'union-satoshi', name:'Satoshi — Father of Blockchain',
    desc:'Any four max-level blockchain skills awaken the Genesis protocol.' },
];

/** Arms that only exist as fusion results, so the draft must never offer them. */
export function isFusionArm(index: number): boolean {
  const a = ARMS[index];
  return a === undefined ? true : a.union === true;
}

export const STAT_BY_ID: Record<string, StatDef> = Object.fromEntries(STATS.map((s) => [s.id, s]));

/** Points granted on every level. */
export const STAT_POINTS_PER_LEVEL = 2;
export const BASE_CRIT = 50;      // tenths of a percent (50 = 5.0%)
export const BASE_CRIT_DMG = 200; // percent (200 = double damage)
export const CRIT_CAP = 850;      // tenths (850 = 85.0%)


// ---------------------------------------------------------------- endless mode
// "THE ABYSS": no timer, no final boss. Escalating cycles, each ending in a
// boss. Killing the boss SECURES everything you have found so far; dying loses
// whatever is still unsecured. That single rhythm is the whole risk/reward loop:
// push for one more cycle, or cash out the one you have already earned.
export interface EndlessDef {
  id: string;
  name: string;
  sub: string;
  bossEvery: number;      // minutes per cycle
  diffPerCycle: number;   // percent difficulty added per cycle
  biomes: number[];
  reviveBase: number;     // Dinar for the first revive
  reviveStep: number;     // added per revive, and per cycle reached
  blurb: string;
}

export const ENDLESS: EndlessDef = {
  id: 'abyss',
  name: 'THE ABYSS',
  sub: 'No end. No mercy.',
  bossEvery: 3,
  diffPerCycle: 24,
  biomes: [0, 1, 2, 3, 4],
  reviveBase: 40,
  reviveStep: 30,
  blurb: 'Below Tartarus there is more Tartarus. Every third minute a god descends; ' +
    'kill it and everything you have found is yours to keep. Fall before that, and you keep only what you secured.',
};

export function reviveCost(cycle: number, revives: number): number {
  return ENDLESS.reviveBase + (cycle * ENDLESS.reviveStep) + (revives * revives * ENDLESS.reviveStep);
}

/** Endless pays a fraction of a campaign clear per cycle, and half if revived. */
export function endlessCycleObol(cycle: number): number {
  return 200 + cycle * 150 + cycle * cycle * 12;
}


// ---------------------------------------------------------------- daily trial
// One seed a day for everyone. Builds it from the calendar date so every
// player, on every machine, gets the identical run without a server.
export function dailyKey(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

/** FNV-1a over the date string, so the seed is stable and needs no lookup. */
export function dailySeed(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** The daily is fixed: one realm, one character, no loadout carry-over. */
export const DAILY_STAGE = 1;
export const DAILY_CHAR = 0;
export const DAILY_MINUTES = 3;

// ---------------------------------------------------------------- treasure
// The rare drop moment. Bosses and elites drop treasure; most of it is ordinary,
// but a small fraction is a genuine event. This is the D2 "unique dropped"
// spike, formalised: the rarity is rolled, then announced, then rolled again for
// quality, so the payoff is always a small escalation rather than a flat reward.
export type TreasureTier = 'common' | 'rare' | 'mythic';

export interface TreasureDef {
  tier: TreasureTier;
  name: string;
  /** Base chance in percent, before stage depth is added. */
  baseChance: number;
  /** Chance added per stage index, so deep realms are worth farming. */
  chancePerStage: number;
  /** Obol multiplier applied to the drop's salvage value. */
  obolMul: number;
  /** Minimum roll quality guaranteed on the relic, if one drops. */
  rollFloor: number;
  /** Extra relics rolled at this tier. */
  extraRolls: number;
  color: number;
  /** Which sources can produce this tier. */
  fromBoss: boolean;
  fromElite: boolean;
}

export const TREASURE: TreasureDef[] = [
  { tier:'common', name:'Worn Chest', baseChance:100, chancePerStage:0,
    obolMul:1, rollFloor:0, extraRolls:0, color:0x8a641e, fromBoss:true, fromElite:true },
  { tier:'rare', name:'Gilded Reliquary', baseChance:9, chancePerStage:1.6,
    obolMul:3, rollFloor:55, extraRolls:0, color:0x5fb7e8, fromBoss:true, fromElite:false },
  { tier:'mythic', name:'Seal of Olympus', baseChance:1.6, chancePerStage:1.1,
    obolMul:8, rollFloor:82, extraRolls:1, color:0xe8b93c, fromBoss:true, fromElite:false },
];

export const TREASURE_BY_TIER: Record<TreasureTier, TreasureDef> =
  Object.fromEntries(TREASURE.map((x) => [x.tier, x])) as Record<TreasureTier, TreasureDef>;

/** Rolled rarity for a chest. Deeper realms raise the odds of the good stuff. */
export function rollTreasureTier(
  rollPct: number, stageIndex: number, fromBoss: boolean,
): TreasureTier {
  for (let i = TREASURE.length - 1; i >= 0; i--) {
    const d = TREASURE[i];
    if (fromBoss
      ? d.fromBoss === false
      : d.fromElite === false) continue;
    const chance = d.baseChance + stageIndex * d.chancePerStage;
    if (rollPct < chance) return d.tier;
  }
  return 'common';
}
