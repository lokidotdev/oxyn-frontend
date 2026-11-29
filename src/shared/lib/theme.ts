import { useSyncExternalStore } from 'react'
import { type EffectName, pickEffect, revealEase, revealMask, revealShift } from './theme-transitions'

export type Theme = 'dark' | 'light'

const STORAGE_KEY = 'oxyn-theme'

/** Loader dot color per theme. Hex, because the color param and its input only take hex (docs/DESIGN.md §2). */
export const DOT_COLOR: Record<Theme, string> = {
  dark: '#e4e4e7',
  light: '#27272a',
}

/** Runs inline in <head> before paint: stored choice, else the system preference. */
export const THEME_INIT_SCRIPT = `try{var t=localStorage.getItem('${STORAGE_KEY}');if(t!=='light'&&t!=='dark')t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';document.documentElement.dataset.theme=t}catch(e){}`

function read(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
}

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  return () => observer.disconnect()
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, read, () => 'dark')
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {}
}

/** How long a switch's reveal runs, whichever effect plays; the curve is each effect's own (theme-transitions.ts). */
const REVEAL_DURATION = 900
const FADE_DURATION = 200
/** A reversed or resumed reveal takes its share of the full duration, but never less than this fraction of it. */
const MIN_LEG = 0.35

/**
 * The switch in flight. Only one runs at a time: toggling again mid-reveal doesn't start a second View Transition
 * (that would snap the half-revealed screen to the new theme and restart), it turns this one around instead.
 */
type Run = {
  transition: ViewTransition
  from: Theme
  to: Theme
  /** Where the reveal is heading: 1 shows `to`, 0 rewinds back to `from`. */
  goal: 0 | 1
  done: boolean
  /** The animation holding the transition open; it never ends by itself, so it's cancelled once the switch is over. */
  hold?: Animation
}
let run: Run | undefined

/** Whether a switch's reveal is running. */
export function isThemeSwitching() {
  return run !== undefined
}

/** The theme the switch is heading to, so the toggle answers at once while the reveal is still running. */
let target: Theme | undefined
const targetListeners = new Set<() => void>()
function setTarget(theme: Theme | undefined) {
  target = theme
  for (const listener of targetListeners) listener()
}
function subscribeTarget(onChange: () => void) {
  targetListeners.add(onChange)
  return () => void targetListeners.delete(onChange)
}

/** The theme being switched to while a switch runs, else the current one. For the toggle, not for colors. */
export function useThemeTarget(): Theme {
  const theme = useTheme()
  return useSyncExternalStore(subscribeTarget, () => target, () => undefined) ?? theme
}

/**
 * Runs one switch's reveal on the new snapshot, in legs: it heads for `run.goal`, and when that flips mid-way a new
 * leg starts from wherever the reveal is, so it turns around without jumping. Each frame's mask is decoded before
 * it's swapped in, so the previous mask stays up while the next one loads and the reveal never blanks out.
 */
function reveal(root: HTMLElement, current: Run, x: number, y: number, effect: EffectName | undefined) {
  const w = innerWidth
  const h = innerHeight
  const r = { w, h, x, y, reach: Math.hypot(Math.max(x, w - x), Math.max(y, h - y)), seed: Math.floor(Math.random() * 1e9) }
  const ease = effect ? revealEase(effect) : (t: number) => t
  const duration = effect ? REVEAL_DURATION : FADE_DURATION
  // Reduced motion fades instead: a uniform mask alpha is an opacity, and turns around the same way.
  const fade = (p: number) => `linear-gradient(rgb(0 0 0 / ${p}), rgb(0 0 0 / ${p}))`

  // Holds the transition open until the reveal settles, and carries the mask and shake straight to the new snapshot.
  // Setting them on the pseudo-element (not as variables on :root) keeps each frame from restyling the whole page.
  let mask = fade(0)
  let shift = 0
  const frameOf = () => {
    const k = { maskImage: mask, translate: `${shift}px 0` }
    return [k, k]
  }
  const hold = root.animate(frameOf(), { duration: 1000, iterations: Infinity, pseudoElement: '::view-transition-new(root)' })
  current.hold = hold
  const show = (nextMask = mask, nextShift = shift) => {
    if (nextMask === mask && nextShift === shift) return
    mask = nextMask
    shift = nextShift
    ;(hold.effect as KeyframeEffect).setKeyframes(frameOf())
  }

  let p = 0
  let leg = { from: 0, goal: current.goal, start: performance.now(), length: duration }
  let ended = false
  let busy = false

  const settle = (goal: 0 | 1) => {
    ended = true
    if (goal === 1) show('none', 0)
    else {
      // Rewound all the way: the new snapshot is fully hidden, so the page can go back to the old theme unseen.
      show(fade(0), 0)
      applyTheme(current.from)
    }
    current.transition.skipTransition()
  }

  const frame = (now: number) => {
    if (current.done || ended) return
    if (current.goal !== leg.goal) leg = { from: p, goal: current.goal, start: now, length: duration * Math.max(MIN_LEG, Math.abs(current.goal - p)) }
    // A frame's timestamp can be a hair before the leg's start, so clamp both ends.
    const u = Math.min(1, Math.max(0, (now - leg.start) / leg.length))
    p = leg.from + (leg.goal - leg.from) * ease(u)
    if (u >= 1) return settle(leg.goal)
    if (!effect) show(fade(p))
    else {
      show(mask, revealShift(effect, u))
      if (!busy) {
        busy = true
        const url = revealMask(effect, r, p)
        const img = new Image()
        img.src = url
        img
          .decode()
          .then(() => !ended && !current.done && show(`url("${url}")`))
          .catch(() => {})
          .finally(() => (busy = false))
      }
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

/**
 * Switches theme. Given an origin (the toggle's center), the new theme is revealed from it by one of a few dot-grid
 * effects picked at random (never the same one twice in a row), made of the same dots the loaders are, so the change
 * reads as coming from the button instead of the whole screen flashing (docs/DESIGN.md §9). Toggling again mid-reveal
 * turns the reveal around. Falls back to an instant switch where View Transitions aren't supported, and to a short
 * cross-fade under reduced motion.
 */
export function setTheme(theme: Theme, origin?: { x: number; y: number }) {
  const root = document.documentElement
  if (run) {
    if (origin) {
      run.goal = theme === run.to ? 1 : 0
      return setTarget(theme)
    }
    run.transition.skipTransition()
  }
  if (!origin || typeof document.startViewTransition !== 'function') return applyTheme(theme)
  const from = read()
  if (theme === from) return

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  // Pauses color transitions so the revealed area is already in its final colors (styles.css).
  root.dataset.themeSwitching = ''
  const transition = document.startViewTransition(() => applyTheme(theme))
  const current: Run = { transition, from, to: theme, goal: 1, done: false }
  run = current
  setTarget(theme)

  transition.ready.then(() => reveal(root, current, origin.x, origin.y, reduce ? undefined : pickEffect())).catch(() => {})
  transition.finished.finally(() => {
    current.done = true
    current.hold?.cancel()
    if (run !== current) return
    run = undefined
    setTarget(undefined)
    delete root.dataset.themeSwitching
  })
}

/** The current theme's dot color, or the given one when the user picked their own. */
export function useDotColor(picked?: unknown): string {
  const dot = DOT_COLOR[useTheme()]
  return typeof picked === 'string' && picked !== DOT_COLOR.dark ? picked : dot
}
