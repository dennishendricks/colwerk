import type { APIRoute, GetStaticPaths } from 'astro'
import { getReleases, minorOf, versionOf } from '../github'

// Manual redirects: from → to, both with a trailing slash; the source also redirects without it
const manual: Record<string, string> = {
  '/docs/': '/docs/start/',
  '/de/docs/': '/de/docs/start/',
}

export const getStaticPaths = (() => [{ params: { redirects: '_redirects' } }]) satisfies GetStaticPaths

export const GET: APIRoute = async () => {
  // The release notes moved from one page per version to one per minor version (/changelog/0.9.2/ → /changelog/0.9/)
  const changelog = Object.fromEntries(
    (await getReleases()).releases.map((r) => [`/changelog/${versionOf(r)}/`, `/changelog/${minorOf(r)}/`]),
  )
  const lines = Object.entries({ ...manual, ...changelog }).flatMap(([from, to]) => [
    `${from} ${to} 301`,
    `${from.slice(0, -1)} ${to} 301`,
  ])
  return new Response(`${lines.join('\n')}\n`)
}
