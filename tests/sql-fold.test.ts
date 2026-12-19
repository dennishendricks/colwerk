// Code folding of the editor: parenthesized blocks, BEGIN … END and CASE … END blocks, comments and statements
import { expect, test } from 'bun:test'
import { MSSQL, PostgreSQL, sql } from '@codemirror/lang-sql'
import { ensureSyntaxTree, foldable } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { sqlFolding } from '../app/utils/sql-fold.ts'

/** The folded text of the line `line` (1-based), or null when nothing folds there. */
function foldedAt(doc: string, line: number, dialect = PostgreSQL) {
  const state = EditorState.create({ doc, extensions: [sql({ dialect }), sqlFolding] })
  ensureSyntaxTree(state, doc.length, 5000)
  const { from, to } = state.doc.line(line)
  const range = foldable(state, from, to)
  return range && state.sliceDoc(range.from, range.to)
}

test('folds a CTE and a subquery inside its parentheses', () => {
  const doc = 'WITH x AS (\n  SELECT 1\n)\nSELECT *\nFROM (\n  SELECT 2\n) y'
  expect(foldedAt(doc, 1)).toBe('\n  SELECT 1\n')
  expect(foldedAt(doc, 5)).toBe('\n  SELECT 2\n')
})

test('takes the first block that opens on the line', () => {
  expect(foldedAt('SELECT f((\n  1\n)), (\n  2\n)', 1)).toBe('(\n  1\n)')
})

test('folds the statement, not parentheses on one line or unclosed ones', () => {
  expect(foldedAt('SELECT f(1), g(2)\nFROM t', 1)).toBe('\nFROM t')
  expect(foldedAt('SELECT (\n  1', 1)).toBe('\n  1')
})

test('folds BEGIN … END and CASE … END, nested', () => {
  const doc = 'BEGIN\n  SELECT CASE\n    WHEN a THEN 1\n  END\nEND'
  expect(foldedAt(doc, 1, MSSQL)).toBe('\n  SELECT CASE\n    WHEN a THEN 1\n  END\n')
  expect(foldedAt(doc, 2, MSSQL)).toBe('\n    WHEN a THEN 1\n  ')
})

test('ignores BEGIN of a transaction and END IF', () => {
  expect(foldedAt('BEGIN;\nSELECT 1;\nCOMMIT;', 1)).toBeNull()
  // Only lang-sql's statement folding: the statement runs on, as there is no `;`.
  expect(foldedAt('BEGIN TRANSACTION\nSELECT 1\nEND', 1, MSSQL)).toBe('\nSELECT 1\nEND')
  const doc = 'BEGIN\n  IF a THEN\n    x;\n  END IF;\nEND'
  expect(foldedAt(doc, 1)).toBe('\n  IF a THEN\n    x;\n  END IF;\n')
})

test('folds block comments and whole statements through lang-sql', () => {
  expect(foldedAt('/* one\n two */\nSELECT 1', 1)).toBe(' one\n two ')
  expect(foldedAt('SELECT a,\n  b\nFROM t;', 1)).toBe('\n  b\nFROM t;')
})
