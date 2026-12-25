import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { parseTsv, rangeStats, toHtmlTable, toTsv } from '../app/utils/grid-selection.ts'

test('toTsv writes NULL as empty and quotes tabs, line breaks and leading quotes', () => {
  assertEquals(
    toTsv([
      ['a', 1, null],
      ['x\ty', 'two\nlines', 'say "hi"'],
      [true, { k: 1 }, '0x0a'],
    ]),
    'a\t1\t\n"x\ty"\t"two\nlines"\tsay "hi"\ntrue\t{"k":1}\t0x0a',
  )
})

test('toHtmlTable has the column names as header, escapes markup and keeps line breaks in the cell', () => {
  assertEquals(
    toHtmlTable(
      ['id', 'a<b'],
      [
        [1, null],
        ['x & <i>y</i>', 'two\r\nlines'],
        [{ k: 1 }, ''],
      ],
      '<null>',
    ),
    '<meta charset="utf-8"><table><thead><tr><th>id</th><th>a&lt;b</th></tr></thead><tbody>' +
      '<tr><td>1</td><td>&lt;null&gt;</td></tr>' +
      '<tr><td>x &amp; &lt;i&gt;y&lt;/i&gt;</td><td>two<br style="mso-data-placement:same-cell">lines</td></tr>' +
      '<tr><td>{"k":1}</td><td></td></tr></tbody></table>',
  )
})

test('parseTsv reads what spreadsheets copy', () => {
  assertEquals(parseTsv('a\tb\r\nc\td\r\n'), [
    ['a', 'b'],
    ['c', 'd'],
  ])
  assertEquals(parseTsv('one'), [['one']])
  assertEquals(parseTsv('\t\n'), [['', '']])
  assertEquals(parseTsv('"x\ty"\t"two\nlines"\t"say ""hi"""\t""'), [['x\ty', 'two\nlines', 'say "hi"', '']])
})

test('parseTsv reads toTsv back', () => {
  const rows = [
    ['a', 'b\tc', ''],
    ['"q"', 'l\r\nm', 'z'],
  ]
  assertEquals(parseTsv(toTsv(rows)), rows)
})

test('rangeStats counts non-NULL values and sums numeric ones', () => {
  assertEquals(rangeStats(['a', null, true]), { count: 2 })
  assertEquals(rangeStats([1, 2, 'x', null]), { count: 3, sum: '3', average: 1.5 })
})

test('rangeStats sums BIGINT and DECIMAL strings exactly', () => {
  assertEquals(rangeStats(['9007199254740993', '1']).sum, '9007199254740994')
  assertEquals(rangeStats(['0.1', '0.2']), { count: 2, sum: '0.3', average: 0.15 })
  assertEquals(rangeStats(['-1.25', '1', 3]).sum, '2.75')
  assertEquals(rangeStats(['-0.5', '0.25']).sum, '-0.25')
})

test('rangeStats falls back to floats for fractions and exponents', () => {
  assertEquals(rangeStats([0.5, '1e2']), { count: 2, sum: '100.5', average: 50.25 })
})
