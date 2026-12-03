// Published Colwerk releases at build time (changelog, version, download section).
import { GITHUB_TOKEN } from 'astro:env/server'
import { fetchReleases, minorOf, type Release } from './releases'

export { minorOf, versionOf, type Release } from './releases'

// Fetched once per build, lazily: Cloudflare's prerender runtime forbids fetch() in global scope.
let cached: Promise<{ releases: Release[]; latest: Release; version: string }> | undefined

export const getReleases = () =>
  (cached ??= (async () => {
    const releases = await fetchReleases(GITHUB_TOKEN)
    const latest = releases.find((r) => !r.prerelease)!
    return { releases, latest, version: latest.tag_name.replace(/^v/, '') }
  })())

export const formatDate = (iso: string, lang = 'en') =>
  new Date(iso).toLocaleDateString(lang === 'en' ? 'en-GB' : lang, { day: 'numeric', month: 'long', year: 'numeric' })

/** Releases grouped by minor version (0.9 → [0.9.2, 0.9.1, 0.9.0]), newest first like the releases. */
export const byMinor = (releases: Release[]) => Map.groupBy(releases, minorOf)
