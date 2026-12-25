// Badge and progress bar of the app icon for what the windows run (app/utils/app-icon.ts)
import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { iconState, type WindowActivity } from '../app/utils/app-icon.ts'

const activity = (a: Partial<WindowActivity> = {}): WindowActivity => ({
  queries: 0,
  transfers: [],
  cancelling: false,
  ...a,
})

test('idle windows show nothing', () => {
  assertEquals(iconState([activity(), activity()]), { badge: 0, bar: 'none' })
})

test('the badge counts the running queries of all windows, their progress is unknown', () => {
  assertEquals(iconState([activity({ queries: 2 }), activity({ queries: 1 })]), { badge: 3, bar: 'indeterminate' })
})

test('transfers show their mean progress; those without a total only while no other has one', () => {
  assertEquals(iconState([activity({ transfers: [0.5, null] }), activity({ transfers: [0.25] })]), {
    badge: 0,
    bar: 'normal',
    percent: 37,
  })
  assertEquals(iconState([activity({ transfers: [null] })]), { badge: 0, bar: 'indeterminate' })
  assertEquals(iconState([activity({ queries: 1, transfers: [0.5], cancelling: true })]), {
    badge: 1,
    bar: 'paused',
    percent: 50,
  })
})

test('a failed or cancelled run stays visible until something else runs', () => {
  assertEquals(iconState([activity({ ended: 'cancelled' }), activity({ ended: 'error' })]), {
    badge: 0,
    bar: 'error',
    percent: 100,
  })
  assertEquals(iconState([activity({ ended: 'cancelled' })]), { badge: 0, bar: 'paused', percent: 100 })
  assertEquals(iconState([activity({ ended: 'error', queries: 1 })]).bar, 'indeterminate')
})
