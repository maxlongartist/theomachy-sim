// Fixed-point integer math. No floats ever touch game state.
// Positions are integers in units of 1/POS px. All arithmetic stays exact.
import { ROT_COS, ROT_SIN } from './rotation.js';

export const POS = 1024;          // sub-units per pixel
export const VEC = 4096;          // direction-vector scale
export const ROT_N = 64;          // rotation table resolution
export const ROT_S = 16384;       // rotation table scale (2^14)

/** Deterministic integer sqrt (Newton, then exact correction). */
export function isqrt(n: number): number {
  if (n <= 0) return 0;
  if (n < 2) return n;
  let x = Math.floor(Math.sqrt(n));
  if (x < 1) x = 1;
  // exact correction: deterministic regardless of libm rounding
  while (x * x > n) x--;
  while ((x + 1) * (x + 1) <= n) x++;
  return x;
}

/** Truncating integer division (deterministic toward zero). */
export function idiv(a: number, b: number): number {
  return Math.trunc(a / b);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function dist2(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx, dy = ay - by;
  return dx * dx + dy * dy;
}

/** Unit-ish direction scaled to VEC. Returns {x,y}. */
export function norm(dx: number, dy: number): { x: number; y: number } {
  const d = isqrt(dx * dx + dy * dy);
  if (d === 0) return { x: 0, y: 0 };
  return { x: idiv(dx * VEC, d), y: idiv(dy * VEC, d) };
}

/** Rotate a VEC-scaled vector by `steps` units of 2*PI/ROT_N. Integer-only. */
export function rot(vx: number, vy: number, steps: number): { x: number; y: number } {
  const i = ((steps % ROT_N) + ROT_N) % ROT_N;
  const c = ROT_COS[i], s = ROT_SIN[i];
  return { x: idiv(vx * c - vy * s, ROT_S), y: idiv(vx * s + vy * c, ROT_S) };
}

/** Point in head-facing arc (cone) test. */
export function inArc(
  px: number, py: number, fx: number, fy: number, tx: number, ty: number, range: number, halfArcCos: number,
): boolean {
  const dx = tx - px, dy = ty - py;
  const d2 = dx * dx + dy * dy;
  if (d2 > range * range) return false;
  const d = isqrt(d2);
  if (d === 0) return true;
  // cos(theta) = dot / (|f||t|); f is VEC-scaled, t is raw
  const dot = idiv(fx * dx + fy * dy, VEC);
  return dot >= idiv(halfArcCos * d, 1000);
}
