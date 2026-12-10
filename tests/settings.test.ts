// Validation of the settings stored in settings.json
import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { defaultEditorOptions, defaultSettings, defaultSqlFormatOptions, parseSettings } from '../core/data/settings.ts'

test('settings: keeps valid values and replaces missing or invalid ones by the default', () => {
  assertEquals(parseSettings(null), defaultSettings)
  assertEquals(
    parseSettings({
      csv: { delimiter: '\t', quote: "'", escape: 'nope', encoding: 'latin9', escapeFormulas: true },
      other: 1,
    }),
    {
      editor: defaultEditorOptions,
      csv: { delimiter: '\t', quote: "'", escape: 'double', encoding: 'utf-8-bom', escapeFormulas: true },
      sqlFormat: defaultSqlFormatOptions,
      masking: defaultSettings.masking,
      history: defaultSettings.history,
    },
  )
  assertEquals(
    parseSettings({ sqlFormat: { keywordCase: 'upper', indent: 'tab', expressionWidth: 5, bangNotEqual: 'no' } })
      .sqlFormat,
    { ...defaultSqlFormatOptions, keywordCase: 'upper', indent: 'tab' },
  )
})

test('settings: history limit within its bounds', () => {
  assertEquals(parseSettings({ history: { limit: 200 } }).history.limit, 200)
  assertEquals(parseSettings({ history: { limit: 5 } }).history.limit, defaultSettings.history.limit)
  assertEquals(parseSettings({ history: { limit: 12.5 } }).history.limit, defaultSettings.history.limit)
})

test('settings: editor checks and the row limit and timeout of new tabs', () => {
  assertEquals(parseSettings({ editor: { lintNames: false, lintWrites: 'no', rowLimit: 1000, timeout: 300 } }).editor, {
    lintNames: false,
    lintWrites: true,
    rowLimit: 1000,
    timeout: 300,
  })
  assertEquals(parseSettings({ editor: { rowLimit: 0, timeout: 100_000 } }).editor, defaultEditorOptions)
  assertEquals(parseSettings({ editor: { rowLimit: 1.5 } }).editor.rowLimit, defaultEditorOptions.rowLimit)
})
