// Pure helper of the result grid's search panel: whether a cell's text matches, with the options of the editor's search
// The query and options of the search panel; `onlyMatches` hides the rows without a match.
export type GridSearch = {
  query: string
  caseSensitive: boolean
  wholeWord: boolean
  regexp: boolean
  onlyMatches: boolean
}

const WORD_CHAR = /[\p{L}\p{N}_]/u
// Whether a cell's text matches; undefined without a query, 'invalid' for a regular expression that does not compile.
// A whole word has no letter, digit or underscore next to it, checked here because `\b` knows only ASCII letters.
export function searchMatcher(search: GridSearch): ((text: string) => boolean) | 'invalid' | undefined {
  if (!search.query) return undefined
  const source = search.regexp ? search.query : search.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  let re: RegExp
  try {
    re = new RegExp(source, search.caseSensitive ? 'g' : 'gi')
  } catch {
    return 'invalid'
  }
  if (!search.wholeWord) {
    return (text) => {
      re.lastIndex = 0
      return re.test(text)
    }
  }
  return (text) => {
    for (const m of text.matchAll(re)) {
      const end = m.index + m[0].length
      if (m[0] && !WORD_CHAR.test(text[m.index - 1] ?? '') && !WORD_CHAR.test(text[end] ?? '')) return true
    }
    return false
  }
}
