// Plain Markdown of the docs pages for AI assistants and crawlers (/docs/<page>.md, llms.txt, llms-full.txt).
import type { CollectionEntry } from 'astro:content'
import reference from './data/reference.json'
import { formatKeys } from './keys'

export const site = 'https://colwerk.app'

/** Page URL → its Markdown version: /docs/start/ → /docs/start.md */
export const markdownPath = (pathname: string) => `${pathname.replace(/\/$/, '')}.md`

/** Docs entry id → page URL: docs/start/index → /docs/start/ */
export const pagePath = (id: string) => `/${id.replace(/(^|\/)index$/, '')}/`.replace(/\/+/g, '/')

const table = (head: string[], rows: string[][]) =>
  [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n')

const keys = (names: string[], other?: string) => {
  const { mac, other: f } = formatKeys(names)
  const rest = other ?? f
  return mac === rest ? mac : `${mac} / ${rest}`
}

// The generated tables of the .mdx pages (src/components/docs/), as Markdown in the page's language
const components: Record<string, (t: App.Locals['t'], locale: string) => string> = {
  FeatureMatrix: (t) => {
    const { engines } = reference
    type Features = (typeof engines)[number]['features']
    const rows: [string, (f: Features) => boolean | string][] = [
      [t('docs.features.schemas'), (f) => f.schemas],
      [t('docs.features.databases'), (f) => f.databases],
      [t('docs.features.cancel'), (f) => f.cancel],
      [t('docs.features.editRows'), (f) => f.editRows],
      [t('docs.features.dryRun'), (f) => f.dryRun],
      [t('docs.features.planCheck'), (f) => f.planCheck],
      [t('docs.features.schemaCompare'), (f) => f.schemaCompare],
      [t('docs.features.dataCompare'), (f) => f.dataCompare],
      [t('docs.features.sessions'), (f) => f.sessionActions.join(', ') || false],
    ]
    const cell = (v: boolean | string) =>
      v === true ? t('docs.features.yes') : v === false ? t('docs.features.no') : v
    return table(
      [t('docs.features.feature'), ...engines.map((e) => e.label)],
      rows.map(([label, value]) => [label, ...engines.map((e) => cell(value(e.features)))]),
    )
  },
  McpTools: (t) =>
    reference.mcpTools
      .map((tool) => {
        const summary = tool.description.split(/\n\s*\n/)[0]!.replace(/\s+/g, ' ')
        const params = tool.parameters.length
          ? table(
              [t('docs.mcpTools.parameter'), t('docs.mcpTools.type'), t('docs.mcpTools.description')],
              tool.parameters.map((p) => [
                `\`${p.name}\`${p.required ? '' : ` ${t('docs.mcpTools.optional')}`}`,
                p.type,
                `${p.description}${p.default !== null ? ` ${t('docs.mcpTools.default')} ${p.default}.` : ''}`.replace(
                  /\s+/g,
                  ' ',
                ),
              ]),
            )
          : t('docs.mcpTools.none')
        return `## \`${tool.name}\`\n\n${summary}${tool.readOnly ? ` ${t('docs.mcpTools.readOnly')}` : ''}\n\n${params}`
      })
      .join('\n\n'),
  Shortcuts: (t, locale) =>
    table(
      [t('docs.shortcuts.keys'), t('docs.shortcuts.action')],
      (reference.shortcuts[locale as keyof typeof reference.shortcuts] ?? reference.shortcuts.en).map((s) => [
        keys(s.keys),
        s.label,
      ]),
    ),
}

/**
 * Markdown of a docs page: title, description, then the body with components, directives and links resolved; `t` and
 * `locale` of the page's language.
 */
export function docsMarkdown(entry: CollectionEntry<'docs'>, t: App.Locals['t'], locale = 'en') {
  const body = (entry.body ?? '')
    .replace(/^import .*$/gm, '')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/<(\w+) \/>/g, (all, name: string) => components[name]?.(t, locale) ?? all)
    // :kbd[meta+shift+D]{other="Ctrl+Y"} → ⇧⌘D / Ctrl+Y
    .replace(/:kbd\[((?:\\.|[^\]])*)\](?:\{other="([^"]*)"\})?/g, (_, k: string, other?: string) =>
      keys(k.replace(/\\(.)/g, '$1').split(/\+(?=.)/), other),
    )
    .replace(/\]\(\//g, `](${site}/`)
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  const { title, description } = entry.data
  return `# ${title}\n\n${description ? `> ${description}\n\n` : ''}Source: ${site}${pagePath(entry.id)}\n\n${body}\n`
}
