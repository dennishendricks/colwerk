import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import { type GridSearch, searchMatcher } from '../app/utils/grid-search.ts'

const options: GridSearch = { query: '', caseSensitive: false, wholeWord: false, regexp: false, onlyMatches: false }
function matches(search: Partial<GridSearch>, texts: string[]) {
  const match = searchMatcher({ ...options, ...search })
  if (typeof match !== 'function') return match
  return texts.filter(match)
}

test('searchMatcher finds text ignoring case unless asked, and takes special characters literally', () => {
  assertEquals(matches({ query: 'ab' }, ['xAby', 'a b', 'AB']), ['xAby', 'AB'])
  assertEquals(matches({ query: 'ab', caseSensitive: true }, ['xAby', 'cab']), ['cab'])
  assertEquals(matches({ query: 'a.c' }, ['abc', 'a.c']), ['a.c'])
  assertEquals(matches({ query: '' }, ['a']), undefined)
})

test('searchMatcher with regular expressions, invalid ones reported', () => {
  assertEquals(matches({ query: '^\\d{3}$', regexp: true }, ['123', '1234', 'abc']), ['123'])
  // The same matcher again: a global regular expression must not keep its position between texts.
  assertEquals(matches({ query: 'a', regexp: true }, ['a', 'a', 'ba']), ['a', 'a', 'ba'])
  assertEquals(matches({ query: '(', regexp: true }, ['(']), 'invalid')
})

test('searchMatcher matches whole words, letters beyond ASCII included', () => {
  assertEquals(matches({ query: 'öl', wholeWord: true }, ['Öl', 'Heizöl', 'das Öl hier', 'Öl_1']), [
    'Öl',
    'das Öl hier',
  ])
  // A later occurrence counts when the first is inside a word.
  assertEquals(matches({ query: 'id', wholeWord: true }, ['ids, id', 'uuid']), ['ids, id'])
})
