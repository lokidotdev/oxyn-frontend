import handler, { createServerEntry } from '@tanstack/react-start/server-entry'
import { env, waitUntil } from 'cloudflare:workers'

// Installs are counted here: `npx shadcn add <site>/r/<slug>.json` fetches a static file, so
// wrangler.jsonc routes /r/* through this Worker (run_worker_first) instead of straight to the asset.
const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8790'
const ITEM = /^\/r\/([a-z0-9][a-z0-9-]*)\.json$/

// The CLI fetches with Node; browsers and most crawlers announce themselves as Mozilla.
const isCli = (request: Request) => !(request.headers.get('user-agent') ?? '').startsWith('Mozilla/')

// Lets the backend count repeat fetches by one client as one install. Only this hash leaves the Worker, never the IP.
async function visitorKey(request: Request) {
  const ip = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for') ?? 'local'
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${ip}|${request.headers.get('user-agent') ?? ''}`))
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function recordInstall(request: Request, slug: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (env.INSTALLS_TOKEN) headers['x-installs-token'] = env.INSTALLS_TOKEN
  // Counting never delays or breaks the install.
  waitUntil(
    visitorKey(request)
      .then((visitor) => fetch(new URL(`/api/v1/installs/${slug}`, API_URL), { method: 'POST', headers, body: JSON.stringify({ visitor }) }))
      .catch(() => {}),
  )
}

// Umami, served first-party so tracker blockers (Brave Shields, uBlock) don't drop it.
// /_o/v.js is the upstream script with its endpoint rewritten to /_o/e; /_o/e forwards events to /api/send.
// Neutral names on purpose: block lists match "umami", "script.js" and "/api/send".
const UMAMI_URL = import.meta.env.VITE_UMAMI_URL
const PROXY_SCRIPT = '/_o/v.js'
const PROXY_EVENT = '/_o/e'

async function proxyUmami(request: Request, pathname: string) {
  if (!UMAMI_URL) return new Response('Not found', { status: 404 })

  if (pathname === PROXY_SCRIPT) {
    const cache = (caches as unknown as { default: Cache }).default
    const key = new Request(new URL(PROXY_SCRIPT, request.url).toString())
    const hit = await cache.match(key)
    if (hit) return hit
    const upstream = await fetch(new URL('/script.js', UMAMI_URL))
    if (!upstream.ok) return new Response('', { status: 502 })
    const body = (await upstream.text()).replaceAll('/api/send', '/e')
    const res = new Response(body, {
      headers: { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'public, max-age=86400' },
    })
    waitUntil(cache.put(key, res.clone()))
    return res
  }

  if (pathname === PROXY_EVENT && request.method === 'POST') {
    const headers = new Headers({ 'content-type': 'application/json' })
    for (const h of ['user-agent', 'accept-language', 'cf-ipcountry', 'cf-region-code', 'cf-ipcity']) {
      const v = request.headers.get(h)
      if (v) headers.set(h, v)
    }
    // Cloudflare rewrites cf-connecting-ip on the hop to Umami, so the visitor IP goes in a header of our own.
    // Set CLIENT_IP_HEADER=x-oxyn-client-ip on the Umami server so it reads this one.
    const ip = request.headers.get('cf-connecting-ip')
    if (ip) headers.set('x-oxyn-client-ip', ip)
    const upstream = await fetch(new URL('/api/send', UMAMI_URL), { method: 'POST', headers, body: request.body })
    return new Response(upstream.body, { status: upstream.status, headers: { 'content-type': upstream.headers.get('content-type') ?? 'text/plain' } })
  }

  return new Response('Not found', { status: 404 })
}

export default createServerEntry({
  async fetch(request) {
    const pathname = new URL(request.url).pathname
    if (pathname.startsWith('/_o/')) return proxyUmami(request, pathname)

    const slug = pathname.match(ITEM)?.[1]
    if (slug && env.ASSETS) {
      const res = await env.ASSETS.fetch(request)
      if (res.ok && request.method === 'GET' && slug !== 'registry' && isCli(request)) recordInstall(request, slug)
      return res
    }
    return handler.fetch(request)
  },
})
