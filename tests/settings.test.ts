// Validation of the settings stored in settings.json
import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import {
  defaultColorOptions,
  defaultDisplayOptions,
  defaultEditorOptions,
  defaultSettings,
  defaultSqlFormatOptions,
  mergeSettings,
  parseSettings,
} from '../core/data/settings.ts'

test('settings: keeps valid values and replaces missing or invalid ones by the default', () => {
  assertEquals(parseSettings(null), defaultSettings)
  assertEquals(
    parseSettings({
      csv: { delimiter: '\t', quote: "'", escape: 'nope', encoding: 'latin9', escapeFormulas: true },
      other: 1,
    }),
    {
      editor: defaultEditorOptions,
      colors: defaultColorOptions,
      display: defaultDisplayOptions,
      csv: { delimiter: '\t', quote: "'", escape: 'double', encoding: 'utf-8-bom', escapeFormulas: true },
      sqlFormat: defaultSqlFormatOptions,
      masking: defaultSettings.masking,
      history: defaultSettings.history,
      updates: { automatic: true },
    },
  )
  assertEquals(
    parseSettings({ sqlFormat: { keywordCase: 'upper', indent: 'tab', expressionWidth: 5, bangNotEqual: 'no' } })
      .sqlFormat,
    { ...defaultSqlFormatOptions, keywordCase: 'upper', indent: 'tab' },
  )
})

test('settings: automatic updates on unless turned off', () => {
  assertEquals(parseSettings({ updates: { automatic: false } }).updates.automatic, false)
  assertEquals(parseSettings({ updates: { automatic: 'no' } }).updates.automatic, true)
})

test('settings: history limit within its bounds', () => {
  assertEquals(parseSettings({ history: { limit: 200 } }).history.limit, 200)
  assertEquals(parseSettings({ history: { limit: 5 } }).history.limit, defaultSettings.history.limit)
  assertEquals(parseSettings({ history: { limit: 12.5 } }).history.limit, defaultSettings.history.limit)
})

test('settings: editor checks and the row limit and timeout of new tabs', () => {
  assertEquals(parseSettings({ editor: { lintNames: false, lintWrites: 'no', rowLimit: 1000, timeout: 300 } }).editor, {
    ...defaultEditorOptions,
    lintNames: false,
    lintWrites: true,
    rowLimit: 1000,
    timeout: 300,
  })
  assertEquals(parseSettings({ editor: { rowLimit: 0, timeout: 100_000 } }).editor, defaultEditorOptions)
  assertEquals(parseSettings({ editor: { rowLimit: 1.5 } }).editor.rowLimit, defaultEditorOptions.rowLimit)
})

test('settings: what the editor highlights', () => {
  assertEquals(
    parseSettings({ editor: { whitespace: 'all', wrapLines: true, selectionMatches: false, hoverInfo: false } }).editor,
    {
      ...defaultEditorOptions,
      whitespace: 'all',
      wrapLines: true,
      selectionMatches: false,
      hoverInfo: false,
    },
  )
  assertEquals(
    parseSettings({ editor: { whitespace: 'tabs', wrapLines: 1, hoverInfo: 'no' } }).editor,
    defaultEditorOptions,
  )
})

test('settings: notifications of finished queries and exports', () => {
  assertEquals(parseSettings({ editor: { notify: false, notifyAfter: 30 } }).editor, {
    ...defaultEditorOptions,
    notify: false,
    notifyAfter: 30,
  })
  assertEquals(parseSettings({ editor: { notify: 'no', notifyAfter: 0 } }).editor, defaultEditorOptions)
  assertEquals(parseSettings({ editor: { notifyAfter: 3601 } }).editor.notifyAfter, defaultEditorOptions.notifyAfter)
})

test('settings: colors take only the palettes offered for each', () => {
  assertEquals(parseSettings({ colors: { primary: 'blue', neutral: 'zinc', keyword: 'rose', type: 'teal' } }).colors, {
    ...defaultColorOptions,
    primary: 'blue',
    neutral: 'zinc',
    keyword: 'rose',
    type: 'teal',
  })
  // Grays are no accent, the brand palette is primary only, `olive` misses the contrast of muted text.
  assertEquals(
    parseSettings({ colors: { primary: 'slate', neutral: 'olive', keyword: 'brand', string: 'gray', number: '#f00' } })
      .colors,
    defaultColorOptions,
  )
})

test('settings: display options, patterns and NULL text not empty and not too long', () => {
  assertEquals(
    parseSettings({
      display: { dateFormat: 'custom', datePattern: 'dd.MM.yyyy', nullDisplay: 'custom', nullText: '∅', zebra: false },
    }).display,
    {
      ...defaultDisplayOptions,
      dateFormat: 'custom',
      datePattern: 'dd.MM.yyyy',
      nullDisplay: 'custom',
      nullText: '∅',
      zebra: false,
    },
  )
  assertEquals(
    parseSettings({
      display: { dateFormat: 'us', timePattern: '', nullText: 'x'.repeat(41), decimals: 11, density: 'tiny' },
    }).display,
    defaultDisplayOptions,
  )
  assertEquals(parseSettings({ display: { decimals: 2 } }).display.decimals, 2)
  // `null` turns fixed decimals off again.
  assertEquals(
    mergeSettings(parseSettings({ display: { decimals: 2 } }), { display: { decimals: null } }).display.decimals,
    null,
  )
})

test('settings: a save merges only its changed keys into the stored settings', () => {
  // Window A changed the delimiter, window B (loaded before) changes the row limit: both stay.
  const stored = mergeSettings(defaultSettings, { csv: { delimiter: '\t' } })
  const merged = mergeSettings(stored, { editor: { rowLimit: 1000 } })
  assertEquals(merged.csv, { ...defaultSettings.csv, delimiter: '\t' })
  assertEquals(merged.editor, { ...defaultEditorOptions, rowLimit: 1000 })
  assertEquals(mergeSettings(merged, { editor: { lintNames: false } }).editor.rowLimit, 1000)
  // Arrays are replaced as a whole; invalid values and unknown keys change nothing.
  const rules = [{ id: 'iban', pattern: 'iban', method: 'redact', enabled: true }]
  assertEquals(mergeSettings(merged, { masking: { rules } }).masking, parseSettings({ masking: { rules } }).masking)
  assertEquals(mergeSettings(merged, { editor: { rowLimit: 0 }, other: 1 }), {
    ...merged,
    editor: { ...merged.editor, rowLimit: defaultEditorOptions.rowLimit },
  })
  assertEquals(mergeSettings(merged, null), merged)
})
