// Code folding of the editor: parenthesized blocks (CTEs, subqueries) and BEGIN … END / CASE … END blocks; whole
// statements and block comments fold through the folding of @codemirror/lang-sql
import { foldService, syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'

interface Range {
  from: number
  to: number
}

// A BEGIN that starts no block: a transaction (`BEGIN;`, `BEGIN TRANSACTION`, SQL Server's `BEGIN TRAN`).
const NO_BLOCK = /^\s*(;|$|transaction\b|tran\b|work\b|distributed\b|deferred\b|immediate\b|exclusive\b)/i
// An END that closes no BEGIN or CASE: `END IF`, `END LOOP` and the like of procedural SQL.
const OTHER_END = /^\s+(if|loop|while|repeat|for)\b/i

const blockCache = new WeakMap<ReturnType<typeof syntaxTree>, Range[]>()

/** BEGIN … END and CASE … END pairs as ranges from after the opening keyword to before END, in document order. */
function blocks(state: EditorState): Range[] {
  const tree = syntaxTree(state)
  const cached = blockCache.get(tree)
  if (cached) return cached
  const found: Range[] = []
  const open: number[] = []
  tree.iterate({
    enter: (node) => {
      if (node.name !== 'Keyword' && node.name !== 'Identifier') return
      const word = state.sliceDoc(node.from, node.to).toLowerCase()
      const after = state.sliceDoc(node.to, node.to + 30)
      if (word === 'case' || (word === 'begin' && !NO_BLOCK.test(after))) open.push(node.to)
      else if (word === 'end' && !OTHER_END.test(after)) {
        const from = open.pop()
        if (from !== undefined && state.doc.lineAt(from).number < state.doc.lineAt(node.from).number)
          found.push({ from, to: node.from })
      }
    },
  })
  found.sort((a, b) => a.from - b.from)
  blockCache.set(tree, found)
  return found
}

/** The first parenthesized block that opens on the line and closes on a later one. */
function parens(state: EditorState, lineStart: number, lineEnd: number): Range | null {
  let found: Range | null = null
  syntaxTree(state).iterate({
    from: lineStart,
    to: lineEnd,
    enter: (node) => {
      if (found) return false
      if (node.name !== 'Parens' || node.from < lineStart || node.to <= lineEnd) return
      // Unclosed: the node runs to the end of the text.
      if (node.node.lastChild?.name === ')') found = { from: node.from + 1, to: node.to - 1 }
    },
  })
  return found
}

export const sqlFolding = foldService.of((state, lineStart, lineEnd) => {
  const block = blocks(state).find((b) => b.from >= lineStart && b.from <= lineEnd)
  const paren = parens(state, lineStart, lineEnd)
  if (block && paren) return block.from < paren.from ? block : paren
  return block ?? paren
})
