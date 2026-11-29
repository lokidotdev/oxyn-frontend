/**
 * The theme switch's reveal effects. Each one paints, for a progress p, where the new theme is already visible, as
 * an SVG mask over the incoming snapshot (theme.ts runs them; docs/DESIGN.md §9). They share the loaders' dot grid,
 * so whichever one plays, the change is made of the same dots the site is about.
 */

/** Grid pitch and the width of the band where dots are still growing, in CSS px. */
const DOT_PITCH = 14
const DOT_BAND = 200
/** Just past half the cell diagonal, so full-size neighbours close every gap. */
const DOT_R = DOT_PITCH * 0.72

/** CSS cubic-bezier(x1, y1, x2, y2) as a function of progress (bisection on x; plenty for one curve a frame). */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const at = (t: number, a: number, b: number) => 3 * a * (1 - t) ** 2 * t + 3 * b * (1 - t) * t * t + t ** 3
  return (x: number) => {
    let lo = 0
    let hi = 1
    let t = x
    for (let i = 0; i < 24; i++) {
      t = (lo + hi) / 2
      if (at(t, x1, x2) < x) lo = t
      else hi = t
    }
    return at(t, y1, y2)
  }
}

/** Fast out of the button, long soft settle at the far corners (the select menu's curve). */
export const REVEAL_EASE = cubicBezier(0.32, 0.72, 0, 1)
const linear = (p: number) => p
const clamp = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
/** Overshoots past 1 and settles back, for the jelly dots. */
const backOut = (x: number) => 1 + (x - 1) ** 2 * (3.2 * (x - 1) + 2.2)
const n1 = (v: number) => Math.round(v * 10) / 10

/** A stable 0..1 per integer cell, so a run's random pattern holds still from frame to frame. */
function hash(x: number, y: number, seed: number) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

/** Smooth value noise in 0..1: blotches about one lattice unit across. */
function valueNoise(x: number, y: number, seed: number) {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const u = (x - xi) ** 2 * (3 - 2 * (x - xi))
  const v = (y - yi) ** 2 * (3 - 2 * (y - yi))
  const a = hash(xi, yi, seed)
  const b = hash(xi + 1, yi, seed)
  const c = hash(xi, yi + 1, seed)
  const d = hash(xi + 1, yi + 1, seed)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

/** 8x8 ordered-dither thresholds in (0, 1). */
const BAYER = (() => {
  let m = [[0]]
  while (m.length < 8) {
    const s = m.length
    m = Array.from({ length: 2 * s }, (_, y) =>
      Array.from({ length: 2 * s }, (_, x) => m[y % s][x % s] * 4 + (y < s ? (x < s ? 0 : 2) : x < s ? 3 : 1)),
    )
  }
  return m.map((row) => row.map((v) => (v + 0.5) / 64))
})()

/** One switch: the viewport, the origin, the farthest corner's distance from it, and this run's random seed. */
export type Reveal = { w: number; h: number; x: number; y: number; reach: number; seed: number }

/** Collects the mask's shapes as one SVG path. */
class Shapes {
  d = ''
  /** Every shape winds counterclockwise, so overlaps add up under nonzero fill instead of punching holes. */
  rect(x: number, y: number, w: number, h: number) {
    if (w > 0 && h > 0) this.d += `M${n1(x)} ${n1(y)}v${n1(h)}h${n1(w)}v${n1(-h)}z`
  }
  dot(x: number, y: number, r: number) {
    r = n1(r)
    if (r > 0.2) this.d += `M${n1(x - r)} ${n1(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
  }
  /**
   * Walks a grid column by column. `cover` returns a cell's coverage: 1 or more is fully in, and consecutive full
   * cells merge into one rect per column so the path stays small; anything between 0 and 1 goes to `partial`.
   */
  grid(w: number, h: number, pitch: number, cover: (x: number, y: number, ix: number, iy: number) => number, partial?: (x: number, y: number, q: number) => void) {
    for (let ix = 0, x = pitch / 2; x - pitch / 2 < w; ix++, x += pitch) {
      let run = -1
      let iy = 0
      for (let y = pitch / 2; y - pitch / 2 < h; iy++, y += pitch) {
        const q = cover(x, y, ix, iy)
        if (q >= 1) {
          if (run < 0) run = y - pitch / 2
          continue
        }
        if (run >= 0) this.rect(x - pitch / 2, run, pitch, y - pitch / 2 - run)
        run = -1
        if (q > 0 && partial) partial(x, y, q)
      }
      if (run >= 0) this.rect(x - pitch / 2, run, pitch, iy * pitch - run)
    }
  }
}

type Effect = {
  /** Maps the switch's linear time to the progress `paint` gets. */
  ease: (t: number) => number
  paint: (s: Shapes, r: Reveal, p: number) => void
  /** Optional horizontal shake of the incoming snapshot, in CSS px. */
  shift?: (t: number) => number
}

export const EFFECTS = {
  /** Dots swell in place in a ring that spreads from the button, behind it a solid disc. */
  'dot-dissolve': {
    ease: REVEAL_EASE,
    paint(s, r, p) {
      const front = p * (r.reach + DOT_BAND)
      s.dot(r.x, r.y, Math.max(0, front - DOT_BAND))
      for (let i = DOT_PITCH / 2; i < r.w; i += DOT_PITCH)
        for (let j = DOT_PITCH / 2; j < r.h; j += DOT_PITCH) {
          const q = (front - Math.hypot(i - r.x, j - r.y)) / DOT_BAND
          if (q > 0 && q < 1) s.dot(i, j, q * DOT_R)
        }
    },
  },
  /** The same ring on a wider grid, each dot overshooting and springing back. */
  'jelly-dots': {
    ease: REVEAL_EASE,
    paint(s, r, p) {
      const pitch = DOT_PITCH * 1.7
      const band = DOT_BAND * 1.2
      const front = p * (r.reach + band)
      s.grid(r.w, r.h, pitch, (x, y) => (front - Math.hypot(x - r.x, y - r.y)) / band, (x, y, q) => s.dot(x, y, backOut(q) * pitch * 0.72))
    },
  },
  /** An ordered 8x8 dither ramp spreading from the button, in crisp square pixels. */
  'bayer-dither': {
    ease: REVEAL_EASE,
    paint(s, r, p) {
      const px = 8
      const front = p * (r.reach + DOT_BAND)
      s.grid(r.w, r.h, px, (x, y, ix, iy) => {
        const v = (front - Math.hypot(x - r.x, y - r.y)) / DOT_BAND
        return v >= 1 || v > BAYER[iy & 7][ix & 7] ? 1 : 0
      })
    },
  },
  /** Organic blotches of dots from value noise, loosely spreading out from the button. */
  'noise-bloom': {
    ease: REVEAL_EASE,
    paint(s, r, p) {
      const l = DOT_PITCH * 9
      s.grid(
        r.w,
        r.h,
        DOT_PITCH,
        (x, y) => {
          const n = 0.66 * valueNoise(x / l, y / l, r.seed) + 0.34 * valueNoise((x * 2.3) / l, (y * 2.3) / l, r.seed + 1)
          return (p * 1.4 - (0.55 * n + 0.45 * (Math.hypot(x - r.x, y - r.y) / r.reach))) / 0.4
        },
        (x, y, q) => s.dot(x, y, q * DOT_R),
      )
    },
  },
  /** Thin bars open outward from the button's row, each widening from the button's x. */
  'scanline-blinds': {
    ease: linear,
    paint(s, r, p) {
      const bar = DOT_PITCH * 1.2
      for (let y = 0; y < r.h; y += bar) {
        const mid = y + bar / 2
        const q = REVEAL_EASE(clamp((p - (Math.abs(mid - r.y) / r.h) * 0.5) / 0.5))
        if (q > 0) s.rect(r.x - q * r.w, mid - (q * bar) / 2 - 0.5, 2 * q * r.w, q * bar + 1)
      }
    },
  },
  /** Horizontal slices snap in from either side in stepped jumps while the snapshot shakes. */
  'glitch-slices': {
    ease: linear,
    paint(s, r, p) {
      for (let y = 0, k = 0; y < r.h; k++) {
        const slice = 3 + Math.floor(hash(k, 0, r.seed) * DOT_PITCH * 2.4)
        const q = Math.round(clamp((p - hash(k, 1, r.seed) * 0.55) / 0.3) * 5) / 5
        if (q > 0) s.rect(hash(k, 2, r.seed) < 0.5 ? 0 : r.w - q * r.w, y, q * r.w, slice)
        y += slice
      }
    },
    shift: (t) => (t < 0.85 ? Math.round((Math.random() - 0.5) * 6) : 0),
  },
} satisfies Record<string, Effect>

export type EffectName = keyof typeof EFFECTS
export const EFFECT_NAMES = Object.keys(EFFECTS) as EffectName[]

/** The curve an effect's reveal runs on, mapping linear time to the progress `revealMask` takes. */
export function revealEase(name: EffectName) {
  const effect: Effect = EFFECTS[name]
  return effect.ease
}

/** The mask for one effect at progress p (0..1, already eased), as an SVG data URL in CSS px of the viewport. */
export function revealMask(name: EffectName, r: Reveal, p: number) {
  const effect: Effect = EFFECTS[name]
  const s = new Shapes()
  effect.paint(s, r, p)
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${r.w}' height='${r.h}'><path d='${s.d}'/></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

/** The snapshot's shake at linear time t, for effects that have one. */
export function revealShift(name: EffectName, t: number) {
  const effect: Effect = EFFECTS[name]
  return effect.shift?.(t) ?? 0
}

let last: EffectName | undefined
/** A random effect, never the one that played last, so two switches in a row always look different. */
export function pickEffect(): EffectName {
  const pool = EFFECT_NAMES.filter((n) => n !== last)
  last = pool[Math.floor(Math.random() * pool.length)]
  return last
}
