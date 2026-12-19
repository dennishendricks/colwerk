// Display text of grid cells by the display settings (app/utils/cell-display.ts)
import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { displayText } from '../app/utils/cell-display.ts'
import { defaultDisplayOptions, type DisplayOptions } from '../core/data/settings.ts'

const show = (value: string | number, type: string, options: Partial<DisplayOptions> = {}, locale = 'de-DE') =>
  displayText(value, type, { ...defaultDisplayOptions, ...options }, locale)

test('displayText: the defaults show values as they are, timestamps with a zone in UTC', () => {
  assertEquals(show('2024-03-05', 'date'), '2024-03-05')
  assertEquals(show('2024-03-05T10:20:30.123456', 'timestamp'), '2024-03-05T10:20:30.123456')
  assertEquals(show('2024-03-05T10:20:30.5+02:00', 'timestamptz'), '2024-03-05T08:20:30.5Z')
  assertEquals(show('12:30:00', 'time'), '12:30:00')
  assertEquals(show(1234567.5, 'float8'), '1234567.5')
  assertEquals(show('12345678901234567890.10', 'numeric'), '12345678901234567890.10')
  // Text columns stay text, even when their values look like dates or numbers.
  assertEquals(show('2024-03-05', 'varchar'), '2024-03-05')
  assertEquals(show('01234', 'text'), '01234')
})

test('displayText: custom patterns per kind, literals in quotes', () => {
  const custom = {
    dateFormat: 'custom',
    datePattern: 'dd.MM.yyyy',
    timePattern: 'h:mm a',
    timestampPattern: "d.M.yy 'um' HH:mm:ss.SSS",
  } as const
  assertEquals(show('2024-03-05', 'date', custom), '05.03.2024')
  assertEquals(show('15:07:09', 'time', custom), '3:07 PM')
  assertEquals(show('2024-03-05 10:20:30.5', 'datetime', custom), '5.3.24 um 10:20:30.500')
  assertEquals(show('2024-03-05T23:30:00-01:00', 'timestamptz', custom), '6.3.24 um 00:30:00.000')
})

test('displayText: locale dates, and values a pattern cannot read stay as they are', () => {
  assertEquals(show('2024-03-05', 'date', { dateFormat: 'locale' }), '05.03.2024')
  assertEquals(show('2024-03-05 10:20:30', 'timestamp', { dateFormat: 'locale' }), '05.03.2024, 10:20:30')
  assertEquals(show('infinity', 'timestamp', { dateFormat: 'locale' }), 'infinity')
  assertEquals(show('2024-02-30', 'date', { dateFormat: 'locale' }), '2024-02-30')
})

test('displayText: local time zone moves timestamps with a zone only', () => {
  const date = new Date('2024-03-05T08:20:30Z')
  const minutes = -date.getTimezoneOffset()
  const offset = `${minutes < 0 ? '-' : '+'}${String(Math.floor(Math.abs(minutes) / 60)).padStart(2, '0')}:${String(Math.abs(minutes) % 60).padStart(2, '0')}`
  const local = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:30`
  assertEquals(show('2024-03-05T08:20:30Z', 'timestamptz', { timeZone: 'local' }), local + offset)
  assertEquals(show('2024-03-05T08:20:30', 'timestamp', { timeZone: 'local' }), '2024-03-05T08:20:30')
})

test('displayText: numbers by locale and with fixed decimals, integers without decimals', () => {
  assertEquals(show(1234567.5, 'float8', { numberFormat: 'locale' }), '1.234.567,5')
  assertEquals(show('12345678901234567890.10', 'numeric', { numberFormat: 'locale' }), '12.345.678.901.234.567.890,10')
  assertEquals(show('9007199254740993', 'bigint', { numberFormat: 'locale' }), '9.007.199.254.740.993')
  assertEquals(show(2.345, 'double', { decimals: 2 }), '2.35')
  assertEquals(show('1234.5', 'decimal(10,2)', { decimals: 3 }), '1234.500')
  assertEquals(show(1234.5, 'real', { numberFormat: 'locale', decimals: 0 }), '1.235')
  assertEquals(show(42, 'integer', { decimals: 2 }), '42')
  assertEquals(show('42', 'int8', { decimals: 2 }), '42')
})
