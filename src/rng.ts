// Deterministic PRNG (sfc32). State lives inside the run so replays reproduce.
export type RngState = { a: number; b: number; c: number; d: number };

export function rngFromSeed(seed: number): RngState {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x9e3779b9) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 16), 0x21f0aaad);
    t = Math.imul(t ^ (t >>> 15), 0x735a2d97);
    return (t ^ (t >>> 15)) >>> 0;
  };
  return { a: next(), b: next(), c: next(), d: next() };
}

/** Raw uint32. */
export function rngU32(s: RngState): number {
  const t = (s.a + s.b) >>> 0;
  s.a = s.b ^ (s.b >>> 9);
  s.b = (s.c + (s.c << 3)) >>> 0;
  s.c = ((s.c << 21) | (s.c >>> 11)) >>> 0;
  s.d = (s.d + 1) >>> 0;
  const r = (t + s.d) >>> 0;
  s.c = (s.c + r) >>> 0;
  return r;
}

/** Uniform integer in [0, n). */
export function rngInt(s: RngState, n: number): number {
  if (n <= 1) return 0;
  return rngU32(s) % n;
}

/** Chance in [0,100). */
export function rngChance(s: RngState, pct: number): boolean {
  return rngInt(s, 100) < pct;
}

/** Deterministic Fisher-Yates over indexes, using the run RNG. */
export function shuffled<T>(s: RngState, arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = rngInt(s, i + 1);
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
