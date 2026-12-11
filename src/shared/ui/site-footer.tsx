import { Link } from '@tanstack/react-router'
import { groupedAs, states } from '#/features/states'
import { ArrowUpRightIcon, CoffeeIcon, HeartIcon } from './icons'
import { LogoMark } from './logo-mark'
import { REPO_URL } from './site-header'

const AUTHOR_URL = 'https://x.com/lokidotdev'
const GITHUB_SPONSOR_URL = 'https://github.com/sponsors/lokidotdev'
const BUY_ME_A_COFFEE_URL = 'https://buymeacoffee.com/loki.exe'

const pillClass =
  'inline-flex w-fit items-center gap-2 rounded-full border border-line px-3 py-1.5 font-sans text-[13px] text-muted transition-colors hover:border-line-strong hover:text-fg'

/** Other things by the same author. */
const more = [
  { name: 'designeng.tools', href: 'https://designeng.tools' },
  { name: 'oxyn.space', href: 'https://oxyn.space' },
]

// Padding widens the hit area; the negative margin cancels it so text stays aligned with its column.
const linkClass = 'group -m-1.5 inline-flex p-1.5 font-sans text-muted transition-colors hover:text-fg'
const textClass = 'link-underline inline-flex items-center gap-1.5 leading-none'

/** One entry per page: grouped animations collapse into their group's component. */
const components = [
  ...new Map(
    states.map((s) => {
      const grouped = groupedAs(s)
      const page = grouped?.group ?? s
      return [page.slug, { slug: page.slug, name: page.name }] as const
    }),
  ).values(),
]

export function SiteFooter() {
  return (
    <footer className="relative mt-8">
      {/* Edge fade instead of a hard divider: the page dissolves into the footer. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-line-strong to-transparent" />
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:grid-cols-[1fr_auto_auto_auto] sm:items-start sm:gap-16 sm:px-6">
        <div className="flex flex-col gap-3">
          <Link to="/" className="flex w-fit items-center gap-2.5 text-sm font-medium tracking-tight">
            <LogoMark />
            <span>oxyn</span>
          </Link>
          <p className="max-w-xs font-mono text-[13px] leading-relaxed text-faint">
            Loaders for when your interface is thinking.
          </p>
          <div className="mt-1 flex flex-wrap gap-2">
            <a href={GITHUB_SPONSOR_URL} target="_blank" rel="noreferrer" className={pillClass}>
              <span className="text-pink-500">
                <HeartIcon />
              </span>
              Sponsor on GitHub
            </a>
            <a href={BUY_ME_A_COFFEE_URL} target="_blank" rel="noreferrer" className={pillClass}>
              <span className="text-amber-500">
                <CoffeeIcon />
              </span>
              Buy me a coffee
            </a>
          </div>
        </div>

        <FooterGroup title="Library">
          <ul className="grid grid-cols-2 gap-x-8 gap-y-3">
            {components.map((c) => (
              <li key={c.slug}>
                <Link to="/components/$slug" params={{ slug: c.slug }} className={linkClass}>
                  <span className={textClass}>{c.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </FooterGroup>

        <FooterGroup title="Elsewhere">
          <ul className="flex flex-col gap-3">
            <li>
              <Link to="/about" className={linkClass}>
                <span className={textClass}>About</span>
              </Link>
            </li>
            <li>
              <Link to="/sponsors" className={linkClass}>
                <span className={textClass}>Sponsors</span>
              </Link>
            </li>
            <li>
              <a href={REPO_URL} target="_blank" rel="noreferrer" className={linkClass}>
                <span className={textClass}>
                  GitHub
                  <ArrowUpRightIcon />
                </span>
              </a>
            </li>
          </ul>
        </FooterGroup>

        <FooterGroup title="More">
          <ul className="flex flex-col gap-3">
            {more.map((m) => (
              <li key={m.href}>
                <a href={m.href} target="_blank" rel="noreferrer" className={linkClass}>
                  <span className={textClass}>
                    {m.name}
                    <ArrowUpRightIcon />
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </FooterGroup>
      </div>

      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 pb-10 font-mono text-xs text-faint sm:px-6">
        <span>© {new Date().getFullYear()} oxyn</span>
        <span>
          Built by{' '}
          <a href={AUTHOR_URL} target="_blank" rel="noreferrer" className="group -m-1.5 inline-flex p-1.5 text-fg">
            <span className="link-underline">lokidotdev</span>
          </a>
        </span>
      </div>
    </footer>
  )
}

function FooterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 text-[13px]">
      <span className="font-mono text-xs tracking-wide text-faint">{title}</span>
      {children}
    </div>
  )
}
