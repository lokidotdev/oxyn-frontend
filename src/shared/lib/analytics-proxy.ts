// First-party Umami proxy, per the Umami Proxy Playbook (same setup in every project).
// Ad blockers block the Umami host, so the browser only ever talks to this origin under /_e/*;
// this forwards to Umami and passes the visitor IP as x-visitor-ip.
// The Umami server reads it via CLIENT_IP_HEADER=x-visitor-ip (plus SKIP_LOCATION_HEADERS=1).
// UMAMI_ORIGIN is a runtime env var (a Worker var in wrangler.jsonc here); when it's unset, /_e/* is a 404.
declare const process: { env: Record<string, string | undefined> }

export const ANALYTICS_PATH = '/_e'
const UMAMI_WEBSITE_ID = import.meta.env.VITE_UMAMI_WEBSITE_ID ?? ''
const FORWARDED_HEADERS = ['content-type', 'user-agent', 'accept-language', 'x-umami-website-id', 'x-umami-hostname', 'x-umami-cache']

type Route = { upstream: string; methods: readonly string[]; script?: boolean }

function route(path: string): Route | undefined {
  switch (path) {
    case '/p.js':
      return { upstream: '/script.js', methods: ['GET', 'HEAD'], script: true }
    case '/r.js':
      return { upstream: '/recorder.js', methods: ['GET', 'HEAD'], script: true }
    case '/api/send':
    case '/api/record':
      return { upstream: path, methods: ['POST'] }
  }
  if (UMAMI_WEBSITE_ID && path === `/api/websites/${UMAMI_WEBSITE_ID}/recorder`) return { upstream: path, methods: ['GET'] }
}

function clientIp(h: Headers) {
  return h.get('cf-connecting-ip') ?? h.get('x-real-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? undefined
}

/** Returns a Response for /_e/* requests, or undefined so the app handles the rest. */
export async function proxyAnalytics(request: Request): Promise<Response | undefined> {
  const url = new URL(request.url)
  if (url.pathname !== ANALYTICS_PATH && !url.pathname.startsWith(`${ANALYTICS_PATH}/`)) return undefined

  const origin = process.env.UMAMI_ORIGIN?.replace(/\/+$/, '')
  const target = route(url.pathname.slice(ANALYTICS_PATH.length))
  if (!origin || !target) return new Response('Not found', { status: 404 })
  if (!target.methods.includes(request.method)) {
    return new Response('Method not allowed', { status: 405, headers: { Allow: target.methods.join(', ') } })
  }

  const headers = new Headers()
  for (const name of FORWARDED_HEADERS) {
    const value = request.headers.get(name)
    if (value) headers.set(name, value)
  }
  const ip = clientIp(request.headers)
  if (ip) {
    headers.set('x-visitor-ip', ip)
    headers.set('x-forwarded-for', ip)
  }

  let upstream: Response
  try {
    upstream = await fetch(`${origin}${target.upstream}${url.search}`, {
      method: request.method,
      headers,
      body: request.method === 'POST' ? await request.arrayBuffer() : undefined,
      redirect: 'manual',
    })
  } catch {
    return new Response(null, { status: 502 })
  }

  // Fresh headers: fetch already decoded the body, so upstream content-encoding/length would be wrong.
  const out = new Headers()
  const type = upstream.headers.get('content-type')
  if (type) out.set('content-type', type)
  out.set('cache-control', target.script && upstream.ok ? 'public, max-age=3600, stale-while-revalidate=86400' : 'no-store')
  out.set('x-robots-tag', 'noindex')
  return new Response(request.method === 'HEAD' ? null : upstream.body, { status: upstream.status, headers: out })
}
