// What the name under the pointer refers to, for the editor's hover info: a table, a CTE or subquery, or a column
import {
  analyse,
  blockAt,
  columnsOf,
  findTable,
  scopeOf,
  visibleName,
  type SchemaModel,
  type Source,
} from './sql-scope.ts'
import type { SplitDialect } from './sql-split.ts'

export type HoverTarget = { from: number; to: number } & (
  | { kind: 'table'; schema: string; name: string }
  | { kind: 'derived'; name: string; columns: string[] | null }
  /** `sources`: the tables (schema and name) or derived tables that have the column. */
  | { kind: 'column'; name: string; sources: ({ schema: string; table: string } | { derived: string })[] }
)

/** The target of `source` where the model knows it. */
function sourceTarget(source: Source | undefined, model: SchemaModel, from: number, to: number) {
  if (source?.kind === 'derived')
    return { kind: 'derived' as const, name: source.name, columns: source.columns, from, to }
  const table = source && findTable(model, source.schema, source.name)
  return table && { kind: 'table' as const, schema: table.schema, name: table.name, from, to }
}

/** What the name at `pos` refers to; undefined for keywords, functions and names the model does not know. */
export function hoverTarget(
  doc: string,
  pos: number,
  dialect: SplitDialect,
  model: SchemaModel,
): HoverTarget | undefined {
  const { tokens, blocks } = analyse(doc, dialect, model)
  const i = tokens.findIndex((t) => t.from <= pos && pos <= t.to && (t.kind === 'word' || t.kind === 'quoted'))
  if (i === -1) return
  const token = tokens[i]!
  const punct = (j: number, c: string) => tokens[j]?.kind === 'punct' && tokens[j]!.text === c
  if (punct(i + 1, '(')) return
  const block = blockAt(blocks, token.from)

  // A table in FROM, JOIN, UPDATE or INTO: the whole qualified name.
  for (const b of blocks) {
    const s = b.sources.find((s) => s.kind === 'table' && s.from <= token.from && token.to <= s.to)
    if (s?.kind === 'table') return sourceTarget(s, model, s.from, s.to)
  }
  if (!block) return
  const scope = scopeOf(block)
  const byName = (name: string) =>
    scope.find((s) => visibleName(s) === name) ?? scope.find((s) => visibleName(s).toLowerCase() === name.toLowerCase())

  // The qualifier of `q.col`: the source it names.
  if (punct(i + 1, '.') && !punct(i - 1, '.')) return sourceTarget(byName(token.text), model, token.from, token.to)
  // A CTE named in FROM or JOIN.
  const cte = punct(i - 1, '.') ? undefined : byName(token.text)
  if (cte?.kind === 'derived' && cte.name) return sourceTarget(cte, model, token.from, token.to)

  const name = token.text.toLowerCase()
  const has = (s: Source) => columnsOf(s, model)?.some((c) => c.toLowerCase() === name)
  const qualified = punct(i - 1, '.') && (tokens[i - 2]?.kind === 'word' || tokens[i - 2]?.kind === 'quoted')
  const owners = qualified
    ? [byName(tokens[i - 2]!.text)].filter((s): s is Source => !!s && !!has(s))
    : scope.filter((s) => (s.kind !== 'table' || !s.target || scope.length === 1) && has(s))
  if (!owners.length) return
  return {
    kind: 'column',
    name: columnsOf(owners[0]!, model)!.find((c) => c.toLowerCase() === name)!,
    sources: owners.map((s) => {
      if (s.kind === 'derived') return { derived: s.name }
      const table = findTable(model, s.schema, s.name)!
      return { schema: table.schema, table: table.name }
    }),
    from: token.from,
    to: token.to,
  }
}
