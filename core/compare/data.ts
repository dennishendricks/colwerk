import { createReadStream } from 'node:fs'
import { type FileHandle, open, rename, rm } from 'node:fs/promises'
import { trackPartFile } from '../data/part-files.ts'
import { sqlDialects } from '../../engines/index.ts'
import { sqlLiteral } from '../sql/literals.ts'
import type { SplitDialect } from '../sql/split.ts'
import { AppError, type CellValue, type ColumnInfo, type RowSink } from '../types/index.ts'
import type { Workbench } from '../session/workbench.ts'
import type { CompareHook, WritableColumns } from './hook.ts'
import { compareHook } from './registry.ts'
import { qualified, quoteIdent } from './sql.ts'
import { type DataCompareRequest, type DataCompareResult, SAMPLE_LIMIT, SCRIPT_LIMIT, type TableRef } from './types.ts'

type Row = CellValue[]
type KeyKind = 'number' | 'guid' | 'text'

/** A pull-based view on a streamed result that holds at most one batch: the stream waits until it is consumed. */
export function pull(start: (sink: RowSink) => Promise<void>): { next(): Promise<Row | undefined>; close(): void } {
  interface Batch {
    rows: Row[]
    resolve: () => void
    reject: (e: Error) => void
  }
  let current: Batch | undefined
  let at = 0
  let incoming: Batch | undefined
  let arrived: (() => void) | undefined
  let done = false
  let failure: { error: unknown } | undefined
  let closed = false
  const wake = () => {
    arrived?.()
    arrived = undefined
  }
  start({
    columns() {},
    rows: (rows) =>
      new Promise<void>((resolve, reject) => {
        if (closed) return reject(new Error('closed'))
        incoming = { rows, resolve, reject }
        wake()
      }),
  })
    .then(
      () => {
        done = true
      },
      (error) => {
        done = true
        failure = { error }
      },
    )
    .finally(wake)
  return {
    async next() {
      for (;;) {
        if (current && at < current.rows.length) return current.rows[at++]
        current?.resolve()
        current = incoming
        incoming = undefined
        at = 0
        if (current) continue
        if (failure) throw failure.error
        if (done) return undefined
        await new Promise<void>((resolve) => (arrived = resolve))
      }
    },
    close() {
      closed = true
      for (const batch of [current, incoming]) batch?.reject(new Error('closed'))
    },
  }
}

const NUMBER =
  /^(u?(tiny|small|medium|big|huge)?int(eger)?(\(|\s|$|\d)|serial|smallserial|bigserial|decimal|numeric|real|double|float|money|smallmoney|number|ubigint|uinteger|usmallint|utinyint)/i

function keyKind(hook: CompareHook, type: string): KeyKind {
  if (NUMBER.test(type)) return 'number'
  return hook.guidType?.test(type) ? 'guid' : 'text'
}

function compareDecimal(a: string, b: string): number {
  const parse = (s: string) => {
    const m = /^([+-]?)(\d*)\.?(\d*)$/.exec(s.trim())
    if (!m) return undefined
    const integer = m[2]!.replace(/^0+/, '')
    const fraction = m[3]!.replace(/0+$/, '')
    return { negative: m[1] === '-' && (!!integer || !!fraction), integer, fraction }
  }
  const x = parse(a)
  const y = parse(b)
  if (!x || !y) return Math.sign(Number(a) - Number(b))
  if (x.negative !== y.negative) return x.negative ? -1 : 1
  const magnitude =
    x.integer.length - y.integer.length ||
    (x.integer < y.integer ? -1 : x.integer > y.integer ? 1 : 0) ||
    (x.fraction < y.fraction ? -1 : x.fraction > y.fraction ? 1 : 0)
  return x.negative ? -magnitude : magnitude
}

/** By code point, like the binary order of the databases (`<` on strings compares UTF-16 code units). */
function compareText(a: string, b: string): number {
  const x = a[Symbol.iterator]()
  const y = b[Symbol.iterator]()
  for (;;) {
    const p = x.next()
    const q = y.next()
    if (p.done || q.done) return p.done === q.done ? 0 : p.done ? -1 : 1
    if (p.value !== q.value) return p.value.codePointAt(0)! - q.value.codePointAt(0)!
  }
}

export function compareKeys(kind: KeyKind, a: CellValue, b: CellValue): number {
  if (kind === 'number') {
    return typeof a === 'number' && typeof b === 'number' ? a - b : compareDecimal(String(a), String(b))
  }
  if (kind === 'guid') return compareText(String(a).toUpperCase(), String(b).toUpperCase())
  return compareText(String(a), String(b))
}

/** SQL literal of a value of a column of `type`, as the drivers return it (see CellValue). */
export function literal(dialect: SplitDialect, value: CellValue, type: string): string {
  return compareHook(dialect).literal?.(value, type) ?? sqlLiteral(dialect, value, type)
}

const writable = (wb: Workbench, hook: CompareHook, ref: TableRef): Promise<WritableColumns> =>
  hook.writableColumns
    ? wb.metadata(ref.connectionId, ref.database, (s) => hook.writableColumns!(s, ref))
    : Promise.resolve({ generated: new Set(), identity: new Map() })

type Side = 'source' | 'target'

/** Tab (and so session) a side of a compare streams in; the cancel route needs the names. */
export const compareTab = (id: string, side: Side) => `compare:${id}:${side}`

type Kind = 'delete' | 'update' | 'insert'
const SUFFIX: Record<Kind, string> = { delete: 'd', update: 'u', insert: 'i' }

/** The statements of the sync script: in memory up to SCRIPT_LIMIT, then in part files next to `path`, or only counted. */
class Script {
  private memory: Record<Kind, string[]> | undefined = { delete: [], update: [], insert: [] }
  private files: Record<Kind, { file: FileHandle; buffer: string[]; release: () => Promise<void> }> | undefined
  readonly counts: Record<Kind, number> = { delete: 0, update: 0, insert: 0 }

  constructor(private path?: string) {}

  get total() {
    return this.counts.delete + this.counts.update + this.counts.insert
  }

  async add(kind: Kind, statement: string) {
    this.counts[kind]++
    if (this.memory && this.total > SCRIPT_LIMIT) {
      const memory = this.memory
      this.memory = undefined
      if (this.path) {
        const kinds = Object.keys(SUFFIX) as Kind[]
        const [delete_, update, insert] = await Promise.all(
          kinds.map(async (k) => {
            const path = `${this.path}.${SUFFIX[k]}.part`
            const release = await trackPartFile(path)
            return { file: await open(path, 'w'), buffer: [] as string[], release }
          }),
        )
        this.files = { delete: delete_!, update: update!, insert: insert! }
        for (const k of kinds) for (const s of memory[k]) await this.write(k, s)
      }
    }
    if (this.memory) this.memory[kind].push(statement)
    else if (this.files) await this.write(kind, statement)
  }

  private async write(kind: Kind, statement: string) {
    const target = this.files![kind]
    target.buffer.push(statement)
    if (target.buffer.length >= 1000) await this.flush(kind)
  }

  private async flush(kind: Kind) {
    const target = this.files![kind]
    if (target.buffer.length) await target.file.write(`${target.buffer.join('\n')}\n`)
    target.buffer = []
  }

  /** The script text, or null when it was too large for memory (it is then written to `path` if there was one). */
  async finish(
    header: string[],
    begin: string,
    commit: string,
    insertOn: string | undefined,
    insertOff: string | undefined,
  ) {
    const framed = (deletes: string[], updates: string[], inserts: string[]) => [
      ...header,
      begin,
      ...deletes,
      ...updates,
      ...(inserts.length && insertOn ? [insertOn, ...inserts, insertOff!] : inserts),
      commit,
    ]
    if (this.memory) {
      const { delete: d, update: u, insert: i } = this.memory
      return this.total ? `${framed(d, u, i).join('\n')}\n` : `${header.join('\n')}\n-- No differences\n`
    }
    if (!this.files) return null
    const kinds = Object.keys(SUFFIX) as Kind[]
    for (const k of kinds) await this.flush(k)
    // Through a temporary file, so a failure leaves no partial script (nor an existing file half overwritten).
    const part = `${this.path}.${crypto.randomUUID()}.part`
    const release = await trackPartFile(part)
    const out = await open(part, 'w')
    let ok = false
    try {
      await out.write(`${[...header, begin].join('\n')}\n`)
      for (const k of kinds) {
        if (k === 'insert' && insertOn) await out.write(`${insertOn}\n`)
        await this.files[k].file.close()
        for await (const chunk of createReadStream(`${this.path}.${SUFFIX[k]}.part`)) await out.write(chunk)
        if (k === 'insert' && insertOn) await out.write(`${insertOff}\n`)
      }
      await out.write(`${commit}\n`)
      ok = true
    } finally {
      await out.close()
      await (ok ? rename(part, this.path!) : rm(part, { force: true }))
      await release()
    }
    return null
  }

  /** Closes and removes the part files. */
  async dispose() {
    if (!this.files) return
    const files = Object.entries(this.files)
    this.files = undefined
    for (const [k, { file, release }] of files) {
      await file.close().catch(() => {})
      await rm(`${this.path}.${SUFFIX[k as Kind]}.part`, { force: true })
      await release()
    }
  }
}

/**
 * Compares one table across two connections of the same engine: both sides stream in key order and are merged, so
 * memory is bounded by one batch per side. Nothing is written to the target; the result carries the INSERT, UPDATE
 * and DELETE statements that would make it equal.
 */
export async function compareData(
  wb: Workbench,
  dialect: SplitDialect,
  request: DataCompareRequest,
  signal: AbortSignal,
): Promise<DataCompareResult> {
  const { id, source, target } = request
  const hook = compareHook(dialect)
  const d = sqlDialects[dialect]
  const ident = (name: string) => quoteIdent(dialect, name)
  const sameName = (a: string, b: string) => (d.caseSensitiveNames ? a === b : a.toLowerCase() === b.toLowerCase())
  const columnsOf = (ref: TableRef) =>
    wb.introspect(ref.connectionId, { kind: 'columns', schema: ref.schema, table: ref.table }, true, ref.database)
  const [sourceColumns, targetColumns, sourceIndexes, sourceMeta, targetMeta] = await Promise.all([
    columnsOf(source),
    columnsOf(target),
    wb.introspect(
      source.connectionId,
      { kind: 'indexes', schema: source.schema, table: source.table },
      true,
      source.database,
    ),
    writable(wb, hook, source),
    writable(wb, hook, target),
  ])

  const common = sourceColumns.flatMap((s) => {
    const t = targetColumns.find((c) => sameName(c.name, s.name))
    return t && !sourceMeta.generated.has(s.name) && !targetMeta.generated.has(t.name) ? [{ source: s, target: t }] : []
  })
  const ignored = (columns: ColumnInfo[], side: 'source' | 'target') =>
    columns.filter((c) => !common.some((m) => m[side] === c)).map((c) => c.name)
  const keyNames = request.keys?.length
    ? request.keys
    : (sourceIndexes.find((i) => i.primary)?.columns ?? sourceColumns.filter((c) => c.primaryKey).map((c) => c.name))
  const keys = keyNames.map((name) => common.find((c) => sameName(c.source.name, name)))
  if (!keys.length || keys.includes(undefined)) {
    throw new AppError('compareNoKey', 'The table has no primary key or a key column is not on both sides.')
  }
  const unsupported = hook.unsupportedType
  for (const c of common) {
    for (const column of [c.source, c.target]) {
      if (unsupported?.test(column.type)) {
        throw new AppError('compareUnsupportedType', `Column ${column.name} (${column.type}) cannot be compared.`, {
          params: { column: column.name, type: column.type },
        })
      }
    }
  }

  const keyIndexes = keys.map((k) => common.indexOf(k!))
  const kinds = keys.map((k) => keyKind(hook, k!.source.type))
  // Text keys sort in binary order, so that the database agrees with `compareKeys`.
  const orderBy = (name: string, type: string, kind: KeyKind) =>
    kind === 'number' ? ident(name) : (hook.keyOrder?.(ident(name), type) ?? ident(name))

  const sides = { source, target }
  const select = (side: 'source' | 'target') =>
    `select ${common.map((c) => ident(c[side].name)).join(', ')} from ${qualified(dialect, sides[side].schema, sides[side].table)} order by ${keys.map((k, i) => orderBy(k![side].name, k![side].type, kinds[i]!)).join(', ')}`
  const tab = (side: Side) => compareTab(id, side)
  const cancelBoth = () =>
    Promise.all((['source', 'target'] as const).map((side) => wb.cancel(tab(side)).catch(() => {})))
  const onAbort = () => void cancelBoth()
  signal.addEventListener('abort', onAbort)
  const rows = {
    source: pull((sink) => wb.stream(tab('source'), source.connectionId, select('source'), sink, source.database)),
    target: pull((sink) => wb.stream(tab('target'), target.connectionId, select('target'), sink, target.database)),
  }

  const columnNames = common.map((c) => c.source.name)
  const targetTable = qualified(dialect, target.schema, target.table)
  const typeOf = common.map((c) => c.target.type)
  const identityColumns = common.filter((c) => targetMeta.identity.has(c.target.name))
  const identityInsert =
    hook.identityInsert?.(
      targetTable,
      identityColumns.map((c) => targetMeta.identity.get(c.target.name)!),
    ) ?? {}
  const lit = (row: Row, i: number) => literal(dialect, row[i]!, typeOf[i]!)
  const where = (row: Row) => keyIndexes.map((i) => `${ident(common[i]!.target.name)} = ${lit(row, i)}`).join(' and ')
  const script = new Script(request.path)
  const counts = { same: 0, onlyInSource: 0, onlyInTarget: 0, different: 0 }
  const samples: DataCompareResult['samples'] = { onlyInSource: [], onlyInTarget: [], different: [] }
  const sample = <T>(list: T[], item: T) => list.length < SAMPLE_LIMIT && list.push(item)

  const keyOf = (row: Row) => {
    for (const i of keyIndexes) if (row[i] === null) throw new AppError('compareNullKey', 'A key column contains NULL.')
    return keyIndexes.map((i) => row[i]!)
  }
  const compare = (a: CellValue[], b: CellValue[]) => {
    for (const [n, kind] of kinds.entries()) {
      const c = compareKeys(kind, a[n]!, b[n]!)
      if (c) return c
    }
    return 0
  }
  // Rows must come in strictly increasing key order on each side.
  const advance = async (side: 'source' | 'target', previous: CellValue[] | undefined) => {
    const row = await rows[side].next()
    if (row && previous && compare(keyOf(row), previous) <= 0) {
      throw new AppError('compareOrder', 'The key is not unique or the databases sort it differently.')
    }
    return row
  }

  try {
    let s = await advance('source', undefined)
    let t = await advance('target', undefined)
    let count = 0
    while (s || t) {
      if (++count % 1000 === 0 && signal.aborted) throw new AppError('cancelled', 'Query was cancelled')
      const order = !s ? 1 : !t ? -1 : compare(keyOf(s), keyOf(t))
      if (order < 0) {
        counts.onlyInSource++
        sample(samples.onlyInSource, s!)
        await script.add(
          'insert',
          `insert into ${targetTable} (${common.map((c) => ident(c.target.name)).join(', ')})${identityInsert.clause ?? ''} values (${s!.map((_, i) => lit(s!, i)).join(', ')});`,
        )
        s = await advance('source', keyOf(s!))
      } else if (order > 0) {
        counts.onlyInTarget++
        sample(samples.onlyInTarget, t!)
        await script.add('delete', `delete from ${targetTable} where ${where(t!)};`)
        t = await advance('target', keyOf(t!))
      } else {
        const changed = columnNames.flatMap((name, i) => (JSON.stringify(s![i]) === JSON.stringify(t![i]) ? [] : [i]))
        if (changed.length) {
          counts.different++
          sample(samples.different, { source: s!, target: t!, changed: changed.map((i) => columnNames[i]!) })
          await script.add(
            'update',
            `update ${targetTable} set ${changed.map((i) => `${ident(common[i]!.target.name)} = ${lit(s!, i)}`).join(', ')} where ${where(t!)};`,
          )
        } else counts.same++
        const [ks, kt] = [keyOf(s!), keyOf(t!)]
        s = await advance('source', ks)
        t = await advance('target', kt)
      }
    }
    if (signal.aborted) throw new AppError('cancelled', 'Query was cancelled')
    const text = await script.finish(
      [`-- Sync ${source.schema}.${source.table} → ${target.schema}.${target.table} (Colwerk)`],
      `${d.transaction!.begin};`,
      `${d.transaction!.commit};`,
      identityInsert.before,
      identityInsert.after,
    )
    return {
      columns: columnNames,
      keys: keys.map((k) => k!.source.name),
      ignored: { source: ignored(sourceColumns, 'source'), target: ignored(targetColumns, 'target') },
      counts,
      samples,
      statements: script.total,
      script: text,
    }
  } catch (e) {
    await cancelBoth()
    // Cancelling makes the drivers fail with their own error.
    throw signal.aborted && !(e instanceof AppError) ? new AppError('cancelled', 'Query was cancelled') : e
  } finally {
    signal.removeEventListener('abort', onAbort)
    rows.source.close()
    rows.target.close()
    await Promise.all([wb.closeTab(tab('source')), wb.closeTab(tab('target'))])
    await script.dispose()
  }
}
