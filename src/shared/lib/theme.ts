import { useSyncExternalStore } from 'react'
import { type EffectName, pickEffect, revealMask, revealShift } from './theme-transitions'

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

/**
 * Runs one reveal on the new snapshot. Each frame's mask is decoded before it's swapped in, so the previous mask
 * stays up while the next one loads and the reveal never blanks out; a slow frame just holds a frame longer.
 */
function reveal(root: HTMLElement, x: number, y: number, effect: EffectName) {
  const w = innerWidth
  const h = innerHeight
  const r = { w, h, x, y, reach: Math.hypot(Math.max(x, w - x), Math.max(y, h - y)), seed: Math.floor(Math.random() * 1e9) }
  const setMask = (value: string) => root.style.setProperty('--theme-mask', value)
  setMask('linear-gradient(transparent, transparent)')

  // Holds the transition open for the whole reveal; the mask itself is driven per frame below.
  const hold = root.animate({ opacity: [1, 1] }, { duration: REVEAL_DURATION, pseudoElement: '::view-transition-new(root)' })
  const start = performance.now()
  let busy = false
  const frame = (now: number) => {
    const t = Math.min(1, (now - start) / REVEAL_DURATION)
    if (t >= 1) return setMask('none')
    root.style.setProperty('--theme-shift', `${revealShift(effect, t)}px`)
    if (!busy) {
      busy = true
      const url = revealMask(effect, r, t)
      const img = new Image()
      img.src = url
      img
        .decode()
        .then(() => hold.playState === 'running' && setMask(`url("${url}")`))
        .catch(() => {})
        .finally(() => (busy = false))
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

/**
 * Switches theme. Given an origin (the toggle's center), the new theme is revealed from it by one of a few dot-grid
 * effects picked at random (never the same one twice in a row), made of the same dots the loaders are, so the change
 * reads as coming from the button instead of the whole screen flashing (docs/DESIGN.md §9). Falls back to an instant switch where View Transitions aren't supported, and
 * to a short cross-fade under reduced motion.
 */
export function setTheme(theme: Theme, origin?: { x: number; y: number }) {
  const root = document.documentElement
  if (!origin || typeof document.startViewTransition !== 'function') return applyTheme(theme)

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  // Pauses color transitions so the revealed area is already in its final colors (styles.css).
  root.dataset.themeSwitching = ''
  const transition = document.startViewTransition(() => applyTheme(theme))

  transition.ready
    .then(() => {
      if (!reduce) return reveal(root, origin.x, origin.y, pickEffect())
      root.animate({ opacity: [0, 1] }, { duration: FADE_DURATION, easing: 'ease', pseudoElement: '::view-transition-new(root)' })
    })
    .catch(() => {})
  transition.finished.finally(() => {
    delete root.dataset.themeSwitching
    root.style.removeProperty('--theme-mask')
    root.style.removeProperty('--theme-shift')
  })
}

/** The current theme's dot color, or the given one when the user picked their own. */
export function useDotColor(picked?: unknown): string {
  const dot = DOT_COLOR[useTheme()]
  return typeof picked === 'string' && picked !== DOT_COLOR.dark ? picked : dot
}
