// CodeMirror completion and linting for the editor, from the analysis in sql-scope.ts
import { type CompletionSource, snippetCompletion } from '@codemirror/autocomplete'
import { syntaxTree } from '@codemirror/language'
import { type Diagnostic, linter } from '@codemirror/lint'
import { identifier } from './sql-ident.ts'
import { SQL_FUNCTIONS } from './sql-functions.ts'
import { lintSql, type LintOptions, type SqlDiagnostic } from './sql-lint.ts'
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

/** Warnings from `lintSql`, shown after the user paused typing; `message` words a diagnostic. */
export function assistLinter(
  get: () => { dialect: SplitDialect; model?: SchemaModel; options: LintOptions },
  message: (d: SqlDiagnostic) => string,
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
      }))
    },
    { delay: 750 },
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
