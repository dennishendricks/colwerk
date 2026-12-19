// CodeMirror completion, linting with quick fixes and hover info for the editor, from the analysis in sql-scope.ts
import { type CompletionSource, snippetCompletion } from '@codemirror/autocomplete'
import { syntaxTree } from '@codemirror/language'
import { type Diagnostic, linter } from '@codemirror/lint'
import { hoverTooltip } from '@codemirror/view'
import type { ColumnInfo, TableInfo } from '../../core/types/index.ts'
import { hoverTarget, type HoverTarget } from './sql-hover.ts'
import { identifier } from './sql-ident.ts'
import { SQL_FUNCTIONS } from './sql-functions.ts'
import { lintSql, type LintOptions, type SqlDiagnostic, type SqlFix } from './sql-lint.ts'
import { findTable, joinSuggestions, resolveQualifier, scopeAt, type SchemaModel } from './sql-scope.ts'
import { maskLiterals, type SplitDialect } from './sql-split.ts'

// CodeMirror glue for the editor: completion and linting from the analysis in sql-scope.ts.

// After these a table is expected, not a function.
const TABLE_KEYWORDS = new Set(['from', 'join', 'into', 'update', 'table'])

function unquote(ident: string): string {
  const close = { '"': '"', '`': '`', '[': ']' }[ident[0]!]
  return close ? ident.slice(1, -1).replaceAll(close + close, close) : ident
}

/** Loads what completion needs and the model does not hold yet. */
export interface AssistLoad {
  /** Table names of a schema, its name matched case-insensitively; undefined if there is no such schema. */
  tables(schema: string): Promise<string[] | undefined>
  /** Column names of a table of the model. */
  columns(schema: string, table: string): Promise<string[] | undefined>
  /** Catalog details of a table of the model and its columns, for the hover info. */
  details(schema: string, table: string): Promise<{ table?: TableInfo; columns?: ColumnInfo[] }>
}

/**
 * Completion beyond `@codemirror/lang-sql`, which only knows tables and columns by their full names: tables related
 * by foreign keys after `join`, columns of aliases, CTEs and subqueries after `x.`, tables of schemas not loaded yet
 * after `schema.`, columns of the tables in scope, and functions of the dialect.
 */
export function assistCompletion(
  get: () => { dialect: SplitDialect; model?: SchemaModel; load?: AssistLoad },
): CompletionSource {
  return async (context) => {
    const { dialect, model, load } = get()
    const { state, pos } = context
    if (!model || ['String', 'LineComment', 'BlockComment'].includes(syntaxTree(state).resolveInner(pos, -1).name)) {
      return null
    }
    const doc = state.doc.toString()
    // Same offsets as the text; quoted names are `___`, so their original is read from `doc`.
    const before = maskLiterals(doc.slice(0, pos), dialect)

    // Columns of a table of the model, loaded first where they are not yet.
    const tableColumns = async (schema: string | undefined, name: string) => {
      const table = findTable(model, schema, name)
      if (!table) return null
      return table.columns ?? (await load?.columns(table.schema, table.name)) ?? null
    }

    const join = /\bjoin\s+([\w$.]*)$/i.exec(before)
    if (join) {
      const options = joinSuggestions(doc, pos, dialect, model).map((s) => ({ ...s, type: 'class', boost: 10 }))
      return options.length ? { from: pos - join[1]!.length, options, validFor: /^[\w$.]*$/ } : null
    }

    const dot = /([\w$]+)\s*\.\s*([\w$]*)$/.exec(before)
    if (dot) {
      const qualifier = unquote(doc.slice(dot.index, dot.index + dot[1]!.length))
      const resolved = resolveQualifier(doc, pos, qualifier, dialect, model)
      const columns = !resolved
        ? null
        : 'table' in resolved
          ? await tableColumns(resolved.table.schema, resolved.table.name)
          : resolved.columns
      // No detail: lang-sql lists the same columns of a table, and CodeMirror merges options that look alike.
      if (columns) {
        return {
          from: pos - dot[2]!.length,
          options: columns.map((label) => ({ label, type: 'property' })),
          validFor: /^[\w$]*$/,
        }
      }
      // A schema (`from sales.` reads as a table `sales` too): lang-sql lists its tables once they are loaded, but
      // only for the name as in the catalog.
      if (qualifier in model.tables) return null
      const tables = await load?.tables(qualifier)
      return tables
        ? {
            from: pos - dot[2]!.length,
            options: tables.map((label) => ({ label, type: 'type', apply: identifier(dialect, label) })),
            validFor: /^[\w$]*$/,
          }
        : null
    }

    const word = context.matchBefore(/[\w$]+/)
    if (!word && !context.explicit) return null
    if (TABLE_KEYWORDS.has(/(\w+)\s+[\w$]*$/.exec(before)?.[1]?.toLowerCase() ?? '')) return null
    // lang-sql completes unqualified names as tables only: add the columns of the tables in scope.
    const scope = scopeAt(doc, pos, dialect, model)
    const columns = await Promise.all(
      scope.map((s) => (s.kind === 'derived' ? s.columns : s.target ? null : tableColumns(s.schema, s.name))),
    )
    const options = [
      ...[...new Set(columns.flatMap((c) => c ?? []))].map((label) => ({ label, type: 'property', boost: 5 })),
      ...SQL_FUNCTIONS[dialect].map(([name, args]) =>
        snippetCompletion(`${name}(\${})`, { label: name, type: 'function', detail: `(${args})` }),
      ),
      ...model.functions.map((name) =>
        snippetCompletion(`${identifier(dialect, name)}(\${})`, {
          label: name,
          type: 'function',
          detail: 'user-defined',
        }),
      ),
    ]
    return { from: word?.from ?? pos, options, validFor: /^[\w$]*$/ }
  }
}

/**
 * Warnings from `lintSql`, shown after the user paused typing, with their fixes as actions; `message` words a
 * diagnostic, `fixLabel` a fix.
 */
export function assistLinter(
  get: () => { dialect: SplitDialect; model?: SchemaModel; options: LintOptions },
  message: (d: SqlDiagnostic) => string,
  fixLabel: (f: SqlFix) => string,
) {
  return linter(
    (view): Diagnostic[] => {
      const { dialect, model, options } = get()
      if (!model) return []
      return lintSql(view.state.doc.toString(), dialect, model, options).map((d) => ({
        from: d.from,
        to: d.to,
        severity: 'warning',
        message: message(d),
        actions: d.fixes?.map((f) => ({
          name: fixLabel(f),
          // The offsets of the fix refer to the text that was linted, the same as the diagnostic's.
          apply: (view, from) => {
            const shift = from - d.from
            const at = f.from + shift
            view.dispatch({
              changes: { from: at, to: f.to + shift, insert: f.insert },
              selection: { anchor: at + f.insert.length },
              scrollIntoView: true,
            })
            view.focus()
          },
        })),
      }))
    },
    { delay: 750 },
  )
}

/** Words of the hover info, in the UI's language. */
export interface HoverTexts {
  subquery: string
  primaryKey: string
  more: (count: number) => string
}

// Columns listed in a table's hover info.
const HOVER_COLUMNS = 15

function element(tag: string, className: string, text?: string) {
  const el = document.createElement(tag)
  el.className = className
  if (text) el.textContent = text
  return el
}

/** The column list of a table or derived table, at most HOVER_COLUMNS of them. */
function columnList(columns: { name: string; type?: string; key?: boolean }[], texts: HoverTexts) {
  const list = element('div', 'cm-hover-columns')
  for (const c of columns.slice(0, HOVER_COLUMNS)) {
    list.append(element('span', c.key ? 'cm-hover-name cm-hover-key' : 'cm-hover-name', c.name))
    list.append(element('span', 'cm-hover-type', c.type ?? ''))
  }
  if (columns.length > HOVER_COLUMNS)
    list.append(element('span', 'cm-hover-more', texts.more(columns.length - HOVER_COLUMNS)))
  return list
}

async function hoverContent(target: HoverTarget, load: AssistLoad | undefined, texts: HoverTexts) {
  const dom = element('div', 'cm-hover')
  if (target.kind === 'derived') {
    dom.append(element('div', 'cm-hover-title', target.name || texts.subquery))
    if (target.columns)
      dom.append(
        columnList(
          target.columns.map((name) => ({ name })),
          texts,
        ),
      )
    return dom
  }
  if (target.kind === 'table') {
    const { table, columns } = (await load?.details(target.schema, target.name)) ?? {}
    dom.append(element('div', 'cm-hover-title', `${target.schema}.${target.name}`))
    if (table?.comment) dom.append(element('div', 'cm-hover-comment', table.comment))
    if (columns) {
      dom.append(
        columnList(
          columns.map((c) => ({ name: c.name, type: c.type, key: c.primaryKey })),
          texts,
        ),
      )
    }
    return dom
  }
  for (const s of target.sources) {
    if ('derived' in s) {
      dom.append(element('div', 'cm-hover-title', `${s.derived || texts.subquery}.${target.name}`))
      continue
    }
    const columns = (await load?.details(s.schema, s.table))?.columns
    const column = columns?.find((c) => c.name.toLowerCase() === target.name.toLowerCase())
    dom.append(element('div', 'cm-hover-title', `${s.schema}.${s.table}.${column?.name ?? target.name}`))
    if (!column) continue
    const facts = [column.type, column.nullable ? '' : 'NOT NULL', column.primaryKey ? texts.primaryKey : '']
    if (column.references) {
      const r = column.references
      facts.push(`→ ${r.schema}.${r.table}.${r.column}`)
    }
    dom.append(element('div', 'cm-hover-type', facts.filter(Boolean).join(' · ')))
    if (column.comment) dom.append(element('div', 'cm-hover-comment', column.comment))
  }
  return dom
}

/** Hover info on tables, aliases, CTEs and columns: what a name resolves to, with types and comments of the catalog. */
export function assistHover(
  get: () => { dialect: SplitDialect; model?: SchemaModel; load?: AssistLoad },
  texts: () => HoverTexts,
) {
  return hoverTooltip(
    async (view, pos) => {
      const { dialect, model, load } = get()
      const target = model && hoverTarget(view.state.doc.toString(), pos, dialect, model)
      if (!target) return null
      const dom = await hoverContent(target, load, texts())
      return { pos: target.from, end: target.to, above: true, create: () => ({ dom }) }
    },
    { hoverTime: 400 },
  )
}

/**
 * Saved snippets by name, outside strings and comments. Inserted as plain text: CodeMirror's snippet templates read
 * `${…}` as their own fields, which would turn the snippet's query variables into plain words.
 */
export function savedSnippetCompletion(get: () => readonly { name: string; description?: string; sql: string }[]) {
  const source: CompletionSource = (context) => {
    const word = context.matchBefore(/\w+/)
    if (!word && !context.explicit) return null
    if (
      ['String', 'LineComment', 'BlockComment'].includes(syntaxTree(context.state).resolveInner(context.pos, -1).name)
    ) {
      return null
    }
    const options = get().map((s) => ({ label: s.name, detail: s.description, type: 'text', apply: s.sql, boost: -1 }))
    return options.length ? { from: word?.from ?? context.pos, options, validFor: /^\w*$/ } : null
  }
  return source
}
