// Dates and times changed by the pickers of the cell editor (app/utils/temporal-edit.ts)
import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { temporalParts, withPart } from '../app/utils/temporal-edit.ts'

test('withPart keeps what the picker does not change', () => {
  const text = '2024-05-06T07:08:09.123456+02:00'
  assertEquals(withPart(text, 'timestamptz', { date: '2025-01-02' }), '2025-01-02T07:08:09.123456+02:00')
  assertEquals(withPart(text, 'timestamptz', { time: '10:00:00' }), '2024-05-06T10:00:00.123456+02:00')
  assertEquals(withPart('2024-05-06 07:08:09', 'timestamp', { date: '2025-01-02' }), '2025-01-02 07:08:09')
  assertEquals(withPart('07:08:09.5+01', 'time', { time: '10:00:00' }), '10:00:00.5+01')
  assertEquals(withPart('2024-05-06', 'date', { date: '2025-01-02' }), '2025-01-02')
})

test('withPart starts an empty or unreadable value at midnight, in UTC for types with a time zone', () => {
  assertEquals(withPart('', 'date', { date: '2025-01-02' }), '2025-01-02')
  assertEquals(withPart('', 'timestamp', { date: '2025-01-02' }), '2025-01-02T00:00:00')
  assertEquals(withPart('infinity', 'timestamptz', { date: '2025-01-02' }), '2025-01-02T00:00:00Z')
  assertEquals(withPart('2025-01-02', 'timestamptz', { time: '10:00:00' }), '2025-01-02T10:00:00Z')
  assertEquals(withPart('', 'time', { time: '10:00:00' }), '10:00:00')
})

test('temporalParts reads ISO 8601 only', () => {
  assertEquals(temporalParts('2024-05-06T07:08'), {
    date: '2024-05-06',
    separator: 'T',
    time: '07:08:00',
    fraction: '',
    zone: '',
  })
  for (const text of [
    'infinity',
    '-12:30:00',
    '123:00:00',
    '2024-05-06T',
    '2024-05-0607:08:09',
    '06.05.2024',
    'now()',
  ]) {
    assertEquals(temporalParts(text), undefined)
  }
})
