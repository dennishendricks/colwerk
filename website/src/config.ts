// Links to the Colwerk repository and its releases, the pages per engine and topic, and the documentation's sidebar.
export const repo = 'https://github.com/dennishendricks/colwerk'
export const releases = `${repo}/releases/latest`

// Pages live in src/content/docs/docs/<group>/ and are ordered by `sidebar.order` in their frontmatter. astro.config.ts
// adds the changelog below it.
export const docsSidebar = [
  {
    label: 'Getting started',
    translations: { de: 'Erste Schritte' },
    items: [{ autogenerate: { directory: 'docs/start' } }],
  },
  {
    label: 'Connections',
    translations: { de: 'Verbindungen' },
    items: [{ autogenerate: { directory: 'docs/connections' } }],
  },
  {
    label: 'Writing SQL',
    translations: { de: 'SQL schreiben' },
    items: [{ autogenerate: { directory: 'docs/editor' } }],
  },
  {
    label: 'Working with data',
    translations: { de: 'Mit Daten arbeiten' },
    items: [{ autogenerate: { directory: 'docs/data' } }],
  },
  {
    label: 'AI assistants (MCP)',
    translations: { de: 'KI-Assistenten (MCP)' },
    items: [{ autogenerate: { directory: 'docs/mcp' } }],
  },
  { label: 'Reference', translations: { de: 'Referenz' }, items: [{ autogenerate: { directory: 'docs/reference' } }] },
]

// Pages per engine and topic in src/content/docs/, outside the docs sidebar: linked from the footer and llms.txt; `label`
// is the key of the footer's link text in src/content/i18n
export const guides = [
  { label: 'footer.guide.postgresql-gui', href: '/postgresql-gui/' },
  { label: 'footer.guide.mysql-gui', href: '/mysql-gui/' },
  { label: 'footer.guide.sql-server-gui', href: '/sql-server-gui/' },
  { label: 'footer.guide.sqlite-viewer', href: '/sqlite-viewer/' },
  { label: 'footer.guide.duckdb-gui', href: '/duckdb-gui/' },
  { label: 'footer.guide.parquet-viewer', href: '/parquet-viewer/' },
  { label: 'footer.guide.dbeaver-alternative', href: '/dbeaver-alternative/' },
] as const
