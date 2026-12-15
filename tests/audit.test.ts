import { test } from 'bun:test'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import {
  AUDIT_LIMIT,
  AUDIT_PRUNE_EVERY,
  AUDIT_SQL_LIMIT,
  type AuditEntry,
  auditSql,
  parseAuditLog,
  pruneAudit,
} from '../core/mcp/audit.ts'
import { assertEquals } from './assert.ts'
import { tempDir } from './helpers.ts'

const now = Date.parse('2026-06-30T12:00:00Z')
const entry = (id: string, at: string): AuditEntry => ({
  id,
  at,
  client: 'test',
  tool: 'run-query',
  durationMs: 1,
  status: 'ok',
})

test('audit: unreadable lines are skipped and the order is kept', () => {
  const a = entry('a', '2026-06-01T00:00:00Z')
  const b = entry('b', '2026-06-02T00:00:00Z')
  const text = [JSON.stringify(a), '', 'not json', '{"id":"x"}', JSON.stringify(b), '{"id":"c","at":"2026-06-03'].join(
    '\n',
  )
  assertEquals(parseAuditLog(text), [a, b])
})

test('audit: pruning respects the retention and keeps the newest entries within the limit', () => {
  const old = entry('old', '2026-06-01T11:59:59Z')
  const recent = entry('recent', '2026-06-02T12:00:00Z')
  assertEquals(pruneAudit([old, recent], 28, now), [recent])
  assertEquals(pruneAudit([old, recent], 30, now), [old, recent])
  const many = Array.from({ length: AUDIT_LIMIT + 2 }, (_, i) => entry(String(i), '2026-06-29T00:00:00Z'))
  const kept = pruneAudit(many, 7, now)
  assertEquals([kept.length, kept[1]!.id, kept.at(-1)!.id], [AUDIT_LIMIT, '3', String(AUDIT_LIMIT + 1)])
})

test('audit: entries pushed out by the limit leave a marker with their number', () => {
  const many = Array.from({ length: AUDIT_LIMIT + 5 }, (_, i) => entry(String(i), '2026-06-29T00:00:00Z'))
  const kept = pruneAudit(many, 7, now)
  assertEquals([kept[0]!.tool, kept[0]!.dropped, kept[1]!.id], ['audit', 6, '6'])
  // A marker pushed out again adds its number to the next one.
  const again = pruneAudit([...kept, entry('x', '2026-06-29T00:00:00Z')], 7, now)
  assertEquals([again.length, again[0]!.dropped, again[1]!.id], [AUDIT_LIMIT, 7, '7'])
  assertEquals(pruneAudit(many.slice(0, 3), 7, now), many.slice(0, 3))
})

test('audit: long SQL is cut off with a note', () => {
  assertEquals(auditSql('select 1'), 'select 1')
  const sql = `select '${'x'.repeat(AUDIT_SQL_LIMIT)}'`
  const cut = auditSql(sql)
  assertEquals(cut.slice(0, AUDIT_SQL_LIMIT), sql.slice(0, AUDIT_SQL_LIMIT))
  assertEquals(cut.slice(AUDIT_SQL_LIMIT), `\n-- cut off, ${sql.length} characters in all`)
})

test('audit: a long-running server prunes the log every so many writes', async () => {
  const dir = await tempDir()
  const before = process.env.COLWERK_DATA_DIR
  process.env.COLWERK_DATA_DIR = dir
  try {
    const { recordAudit } = await import('../server/utils/audit.ts')
    const at = new Date().toISOString()
    const lines = Array.from({ length: AUDIT_LIMIT }, (_, i) => `${JSON.stringify(entry(String(i), at))}\n`)
    await writeFile(join(dir, 'mcp-audit.jsonl'), lines.join(''))
    const count = async () => parseAuditLog(await readFile(join(dir, 'mcp-audit.jsonl'), 'utf8')).length
    const call = { at, client: 'test', tool: 'run-query', durationMs: 1, status: 'ok' as const }
    // The first write prunes, the following ones only append until the next prune.
    for (let i = 0; i < AUDIT_PRUNE_EVERY; i++) await recordAudit(call)
    assertEquals(await count(), AUDIT_LIMIT + AUDIT_PRUNE_EVERY)
    await recordAudit(call)
    assertEquals(await count(), AUDIT_LIMIT + 1)
  } finally {
    if (before === undefined) delete process.env.COLWERK_DATA_DIR
    else process.env.COLWERK_DATA_DIR = before
    await rm(dir, { recursive: true })
  }
})
