// Formats SQL with sql-formatter plus Colwerk's own rules for joins, commas and operators
import { format } from 'sql-formatter'
import { editorDialects } from '../../engines/editor.ts'
import { sqlDialects } from '../../engines/index.ts'
import { defaultSqlFormatOptions, type SqlFormatOptions } from '../../core/data/settings.ts'
import { literalEnd, maskLiterals, type SplitDialect, splitStatements } from './sql-split.ts'

const JOIN = /^\s*(?:(?:natural|cross|inner|left|right|full|outer)\s+)*join\b/i
const WITH = /^\s*with(?:\s+recursive)?\s*$/i
const SET_OPERATOR = /^\s*(?:union|intersect|except)(?:\s+(?:all|distinct))?\s*$/i
// `${name}` (core/sql/params.ts) as one token, with the name around it (`sales_${year}`).
const VARIABLE = String.raw`[\p{L}\p{N}_]*(?:\$\{[A-Za-z_][A-Za-z0-9_]*\}[\p{L}\p{N}_]*)+`

// Blocks: `begin` followed by a statement (a transaction's `begin` and a column of that name are not), `case`, `end`.
const BLOCK_WORD =
  /\bbegin(?=\s+(?:atomic|begin|not\s+atomic|try|catch|declare|set|select|insert|update|delete|merge|with|if|while|exec|execute|print|raiserror|throw|return|truncate|create|alter|drop|commit|rollback|save|open|fetch|close|deallocate|break|continue|waitfor|call)\b)|\bcase\b|\bend\b(?![ \t]+(?:if|loop|while|repeat|for)\b)/g
// A MERGE's branches, what follows them (`output`, `returning`, `log errors`) and what hides both.
const MERGE_TOKEN =
  /[()]|\b(?:case|end|then|when(?=\s+(?:not\s+)?matched\b)|(?<![.,]\s*|\bset\s+)(?:output|returning|log(?=\s+errors))(?!\s*[=,.)]))\b/gi
const CONTROL_FLOW = /^(?:do|if|else|while)\b/
const VIEW = /^(?:create(?:\s+or\s+alter)?|alter)\s+view\b/
// A `GO` or `/` line between statements ends any open block.
const BATCH_END = /^[ \t]*(?:go\b|\/)/im

/** One indentation step of each setting; the editor indents with it too (SqlEditor.vue). */
export const INDENTS: Record<SqlFormatOptions['indent'], string> = { spaces4: '    ', spaces2: '  ', tab: '\t' }

/**
 * Formats SQL like the former sqlfluff setup (the defaults): 4-space indent, joins indented below `from`,
 * `on` on its own line with its conditions at the same level, leading commas touching the
 * next item, no trailing comma before a clause, and `!=` instead of `<>`.
 */
export function formatSql(sql: string, dialect: SplitDialect, options = defaultSqlFormatOptions): string {
  return formatScript(sql, dialect, options).sql
}

/**
 * Formats a script statement by statement (see `formatSql`) and keeps the text between the statements. Routines,
 * triggers, procedural blocks and statements sql-formatter cannot parse stay as written; `skipped` counts them.
 */
export function formatScript(
  sql: string,
  dialect: SplitDialect,
  options = defaultSqlFormatOptions,
): { sql: string; skipped: number } {
  let out = ''
  let at = 0
  let depth = 0
  let skipped = 0
  // Whether the previous statement was formatted and ended with `;`: then a blank line follows it.
  let separate = false
  let formatted = false
  for (const { from, to } of splitStatements(sql, dialect)) {
    const gap = sql.slice(at, from)
    if (BATCH_END.test(maskLiterals(gap, dialect))) depth = 0
    const code = maskLiterals(sql.slice(from, to), dialect).trim().toLowerCase()
    const outside = !depth
    let blocks = false
    for (const [word] of code.matchAll(BLOCK_WORD)) {
      blocks ||= word === 'begin'
      depth = Math.max(0, depth + (word === 'end' ? -1 : 1))
    }
    const routine = !!sqlDialects[dialect].split.routine?.test(code) && !VIEW.test(code)
    let text = sql.slice(from, to)
    let end = to
    formatted = false
    if (outside && !blocks && !routine && !CONTROL_FLOW.test(code)) {
      // The `;` is formatted with its statement, which keeps it out of a trailing line comment.
      const semicolon = /^\s*;/.exec(sql.slice(to))?.[0] ?? ''
      try {
        text = layout(sql.slice(from, to + semicolon.length), dialect, options)
        end += semicolon.length
        formatted = true
      } catch {
        // Left as written.
      }
    }
    // A block that spans several statements counts once.
    if (!formatted && outside && code) skipped++
    const blank = !gap.trim()
    if (!at) out = blank && formatted ? '' : blank ? gap.slice(gap.lastIndexOf('\n') + 1) : gap
    else out += blank && formatted && separate ? '\n\n' : gap
    out += text
    separate = formatted && text.endsWith(';')
    at = end
  }
  const rest = sql.slice(at)
  out += formatted && !rest.trim() ? '' : rest.trimEnd()
  return { sql: at ? out : out.trim(), skipped }
}

/** sql-formatter does the layout; the rest is applied to its output outside of strings and comments. */
function layout(sql: string, dialect: SplitDialect, options: SqlFormatOptions): string {
  const indent = INDENTS[options.indent]
  let out = format(sql, {
    language: editorDialects[dialect].formatter,
    tabWidth: options.indent === 'spaces2' ? 2 : 4,
    useTabs: options.indent === 'tab',
    keywordCase: options.keywordCase,
    functionCase: options.functionCase,
    dataTypeCase: options.dataTypeCase,
    identifierCase: options.identifierCase,
    logicalOperatorNewline: options.logicalOperatorNewline,
    expressionWidth: options.expressionWidth,
    linesBetweenQueries: 1,
    paramTypes: { custom: [{ regex: VARIABLE }] },
  })
  if (options.bangNotEqual) {
    const masked = maskLiterals(out, dialect)
    out = out.replace(/<>/g, (match, offset: number) => (masked.slice(offset, offset + 2) === '<>' ? '!=' : match))
  }
  out = onOwnLine(out, dialect, indent)
  out = ctes(out, dialect, indent)
  out = setOperators(out, dialect)
  out = mergeBranches(out, dialect, indent)
  return commas(out, dialect, options.commas === 'leading')
}

const indentOf = (line: string) => /^\s*/.exec(line)![0].length

/** `join t on a = b` → `join t` / `    on a = b`, continuation lines of the condition move along. */
function onOwnLine(sql: string, dialect: SplitDialect, step: string): string {
  const lines = sql.split('\n')
  // Same positions as `lines`, with strings and comments blanked (see maskLiterals); kept in sync below.
  const masked = maskLiterals(sql, dialect).split('\n')
  for (let i = 0; i < lines.length; i++) {
    if (!JOIN.test(masked[i]!)) continue
    const indent = indentOf(lines[i]!)
    // A joined subquery ends on the line starting with `)` at the join's indent: `) s on …`.
    let j = i
    if (/\(\s*$/.test(masked[i]!)) {
      do j++
      while (j < lines.length && !(indentOf(lines[j]!) === indent && masked[j]!.trimStart().startsWith(')')))
      if (j === lines.length) continue
    }
    let depth = 0
    let at = -1
    for (const m of masked[j]!.matchAll(/[()]|\bon\b/gi)) {
      if (m[0] === '(') depth++
      else if (m[0] === ')') depth--
      else if (depth <= 0) {
        at = m.index
        break
      }
    }
    if (at === -1) continue
    const pad = lines[i]!.slice(0, indent) + step
    for (const arr of [lines, masked]) arr.splice(j, 1, arr[j]!.slice(0, at).trimEnd(), pad + arr[j]!.slice(at))
    // Continuation: deeper lines, and at the join's level lines starting with `and`/`or`/`)` or following one
    // that ends with `and`/`or` (logicalOperatorNewline `after`).
    // Joins nested in a joined subquery (before `j`) are handled as the loop goes on.
    for (let k = j + 2; k < lines.length; k++) {
      const code = masked[k]!
      const level = indentOf(lines[k]!)
      const joined = /^\s*(?:and\b|or\b|\))/i.test(code) || /\b(?:and|or)\s*$/i.test(masked[k - 1]!)
      if (!code.trim() || !(level > indent || (level === indent && joined))) break
      lines[k] = step + lines[k]
      masked[k] = step + code
    }
  }
  return lines.join('\n')
}

/** `with` / `    a as (` → `with a as (`, the CTEs at the level of `with` and a blank line after each one. */
function ctes(sql: string, dialect: SplitDialect, step: string): string {
  const lines = sql.split('\n')
  let masked = maskLiterals(sql, dialect).split('\n')
  for (let i = 0; i < lines.length; i++) {
    if (!WITH.test(lines[i]!) || !WITH.test(masked[i]!)) continue
    const indent = indentOf(lines[i]!)
    // The CTEs are the deeper lines up to the main statement.
    let end = i + 1
    while (end < lines.length && (!masked[end]!.trim() || indentOf(lines[end]!) > indent)) end++
    if (end === i + 1) continue
    const block = lines.slice(i + 1, end).flatMap((line, k) => {
      const out = line.startsWith(step) ? line.slice(step.length) : line
      return indentOf(out) === indent && masked[i + 1 + k]!.trimStart().startsWith(')') ? [out, ''] : [out]
    })
    lines.splice(i, end - i, lines[i]!.trimEnd() + ' ' + block.shift()!.trimStart(), ...block)
    // Nested `with`s are handled as the loop goes on, on the moved lines.
    masked = maskLiterals(lines.join('\n'), dialect).split('\n')
  }
  return lines.join('\n')
}

/** A blank line before and after `union [all]`, `intersect` and `except`. */
function setOperators(sql: string, dialect: SplitDialect): string {
  const masked = maskLiterals(sql, dialect).split('\n')
  return sql
    .split('\n')
    .flatMap((line, i) => (SET_OPERATOR.test(masked[i]!) ? ['', line, ''] : [line]))
    .join('\n')
}

/** Each `when … then` of a MERGE on a line of its own, its action indented below it. */
function mergeBranches(sql: string, dialect: SplitDialect, step: string): string {
  const masked = maskLiterals(sql, dialect)
  if (!/^\s*(?:with|merge)\b/i.test(masked) || !/\bmerge\b/i.test(masked)) return sql
  const branches: { when: number; action?: number }[] = []
  let end = sql.length
  let parens = 0
  let cases = 0
  for (const m of masked.matchAll(MERGE_TOKEN)) {
    const word = m[0].toLowerCase()
    if (word === '(') parens++
    else if (word === ')') parens--
    else if (word === 'case') cases++
    else if (word === 'end') cases = Math.max(0, cases - 1)
    else if (parens || cases) continue
    else if (word === 'when') branches.push({ when: m.index })
    else if (word === 'then') {
      const branch = branches.at(-1)
      if (branch) branch.action ??= m.index + word.length
    } else if (branches.length) {
      end = m.index
      break
    }
  }
  if (!branches.length || branches.some((b) => b.action === undefined)) return sql

  // Line breaks inside strings, which must stay as they are.
  const inString = new Set<number>()
  for (let i = 0; i < sql.length; i++) {
    const to = literalEnd(sql, dialect, i)
    if (to === undefined) continue
    if (masked[i] === '_') for (let k = i; k < to; k++) if (sql[k] === '\n') inString.add(k)
    i = to - 1
  }
  const indented = (from: number, to: number) =>
    sql
      .slice(from, to)
      .replace(/\n/g, (lf, at: number) => (inString.has(from + at) || sql[from + at + 1] === '\n' ? lf : lf + step))
  const trimmed = (from: number, to: number) => {
    const text = sql.slice(from, to)
    return indented(from + text.length - text.trimStart().length, from + text.trimEnd().length)
  }

  const out = [sql.slice(0, branches[0]!.when).trimEnd()]
  branches.forEach(({ when, action: from }, i) => {
    // One line, unless a comment or a string needs its line breaks.
    const condition = sql.slice(when, from)
    const plain = [...condition].every((c, k) => c === ' ' || masked[when + k] !== ' ')
    const multiline = [...inString].some((k) => k >= when && k < from!)
    out.push(plain && !multiline ? condition.replace(/\s*\n\s*/g, ' ') : indented(when, from!))
    const action = trimmed(from!, branches[i + 1]?.when ?? end)
    out.push(step + action.replace(/\b(update)[ \t]*\n\s*(set)\b/i, '$1 $2'))
  })
  if (end < sql.length) out.push(sql.slice(end))
  return out.join('\n')
}

/**
 * A comma before a less indented line (`select a, from`) is dropped; with `leading`, the others
 * move to the next item: `a,` / `b` → `a` / `,b`. A comma after a comment arrives on its own line.
 */
function commas(sql: string, dialect: SplitDialect, leading: boolean): string {
  const lines = sql.split('\n')
  const masked = maskLiterals(sql, dialect).split('\n')
  for (let i = 0; i < lines.length; i++) {
    const code = masked[i]!.trimEnd()
    if (!code.endsWith(',')) continue
    let k = i + 1
    while (k < lines.length && !masked[k]!.trim()) k++
    const dangling = k === lines.length || indentOf(lines[k]!) < indentOf(lines[i]!)
    const alone = code.trim() === ','
    if (!leading && !dangling && !alone) continue
    const comma = code.length - 1
    lines[i] = (lines[i]!.slice(0, comma) + lines[i]!.slice(comma + 1)).trimEnd()
    if (!dangling) {
      // A leading comma goes to the next item, a trailing one to the end of the code before the comment.
      let to = k
      if (!leading) for (to = i - 1; to > 0 && !masked[to]!.trim(); to--);
      const at = leading ? indentOf(lines[to]!) : masked[to]!.trimEnd().length
      lines[to] = lines[to]!.slice(0, at) + ',' + lines[to]!.slice(at)
      masked[to] = masked[to]!.slice(0, at) + ',' + masked[to]!.slice(at)
    }
    if (alone && !lines[i]!) {
      lines.splice(i, 1)
      masked.splice(i--, 1)
    }
  }
  return lines.join('\n')
}
