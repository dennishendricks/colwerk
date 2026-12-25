<!-- CodeMirror SQL editor: dialect highlighting, completion, linting with quick fixes, hover info, variables, code
     folding, error marks and run keys -->
<script setup lang="ts">
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import {
  bracketMatching,
  codeFolding,
  foldAll,
  foldCode,
  foldGutter,
  HighlightStyle,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
  unfoldAll,
  unfoldCode,
} from '@codemirror/language'
import { forceLinting, lintGutter, lintKeymap } from '@codemirror/lint'
import { sql } from '@codemirror/lang-sql'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState, StateEffect, StateField } from '@codemirror/state'
import {
  crosshairCursor,
  Decoration,
  type DecorationSet,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  highlightTrailingWhitespace,
  highlightWhitespace,
  keymap,
  lineNumbers,
  MatchDecorator,
  placeholder,
  rectangularSelection,
  scrollPastEnd,
  tooltips,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view'
import { tags } from '@lezer/highlight'
import type { Snippet, SplitDialect } from '#core'
import { editorDialects } from '~~/engines/editor.ts'
import type { EditorSnapshot } from '~/composables/tab-panel'
import type { LintOptions } from '~/utils/sql-lint'
import type { AssistLoad } from '~/utils/sql-assist'
import type { SchemaModel } from '~/utils/sql-scope'

const props = defineProps<{
  dialect: SplitDialect
  schema: Record<string, Record<string, string[]>>
  defaultSchema?: string
  /** What completion and linting know beyond `schema`: foreign keys, functions, aliases need columns. */
  schemaModel?: SchemaModel
  /** Loads tables and columns completion is about to list. */
  load?: AssistLoad
  lint: LintOptions
  /** Document offset of the last run's error. */
  errorAt?: number
  /** Saved snippets offered by completion. */
  snippets?: readonly Snippet[]
}>()
const emit = defineEmits<{ run: []; explain: [] }>()
const model = defineModel<string>({ required: true })
// Taken over by the next mount: the panel of a tab is only mounted while the tab is active.
const snapshot = defineModel<EditorSnapshot>('snapshot')

const highlight = HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--sql-keyword)', fontWeight: '600' },
  { tag: [tags.string, tags.special(tags.string)], color: 'var(--sql-string)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--sql-number)' },
  { tag: [tags.lineComment, tags.blockComment], color: 'var(--sql-comment)', fontStyle: 'italic' },
  { tag: [tags.typeName, tags.standard(tags.name)], color: 'var(--sql-type)' },
])

const theme = EditorView.theme({
  '&': { fontSize: 'var(--font-size)', backgroundColor: 'var(--ui-bg)', color: 'var(--ui-text)' },
  // Not on `&` alone: the tooltip container in the body carries the theme classes too and would extend the page.
  '&.cm-editor': { height: '100%' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)' },
  // Colors from the theme tokens so both color modes keep a readable contrast (WCAG AA):
  // `drawSelection` draws its own cursor, which is black by default and invisible in dark mode.
  '.cm-gutters': { backgroundColor: 'var(--ui-bg-muted)', color: 'var(--ui-text-muted)', border: 'none' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in oklab, var(--ui-primary) 6%, transparent)' },
  '.cm-activeLineGutter': {
    backgroundColor: 'color-mix(in oklab, var(--ui-primary) 6%, transparent)',
    color: 'var(--ui-text-highlighted)',
  },
  '.cm-variable': { backgroundColor: 'color-mix(in oklab, var(--ui-primary) 15%, transparent)', borderRadius: '2px' },
  '.cm-errorLine': { backgroundColor: 'color-mix(in oklab, var(--ui-error) 10%, transparent)' },
  '.cm-errorMark': {
    textDecoration: 'underline wavy var(--ui-error)',
    textDecorationSkipInk: 'none',
    textUnderlineOffset: '3px',
  },
  '.cm-content': { caretColor: 'var(--ui-text-highlighted)' },
  '.cm-cursor, .cm-dropCursor': { borderLeft: '2px solid var(--ui-text-highlighted)' },
  '.cm-placeholder': { color: 'var(--ui-text-muted)' },
  '.cm-foldGutter .cm-gutterElement': { cursor: 'pointer', padding: '0 4px' },
  '.cm-foldPlaceholder': {
    backgroundColor: 'var(--ui-bg-accented)',
    border: 'none',
    color: 'var(--ui-text-muted)',
    padding: '0 4px',
  },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
    backgroundColor: 'color-mix(in oklab, var(--ui-primary) 25%, transparent) !important',
  },
  '.cm-tooltip': {
    backgroundColor: 'var(--ui-bg-elevated)',
    border: '1px solid var(--ui-border)',
    color: 'var(--ui-text)',
  },
  '.cm-diagnostic-warning': { borderLeftColor: 'var(--ui-warning)' },
  // Quick fixes below a warning
  '.cm-diagnosticAction': {
    backgroundColor: 'var(--ui-primary)',
    color: 'var(--ui-bg)',
    borderRadius: '4px',
    padding: '1px 6px',
  },
  '.cm-selectionMatch': { backgroundColor: 'color-mix(in oklab, var(--ui-primary) 15%, transparent)' },
  '.cm-trailingSpace': { backgroundColor: 'color-mix(in oklab, var(--ui-error) 20%, transparent)' },
  // Hover info on tables and columns
  '.cm-hover': { padding: '6px 8px', maxWidth: '28rem', fontSize: '12px' },
  '.cm-hover-title': { fontFamily: 'var(--font-mono)', fontWeight: '600', color: 'var(--ui-text-highlighted)' },
  '.cm-hover-comment': { color: 'var(--ui-text-muted)', marginTop: '2px' },
  '.cm-hover-columns': {
    display: 'grid',
    gridTemplateColumns: 'auto auto',
    columnGap: '12px',
    marginTop: '4px',
    fontFamily: 'var(--font-mono)',
  },
  '.cm-hover-key': { fontWeight: '600' },
  '.cm-hover-type': { color: 'var(--ui-text-muted)', fontFamily: 'var(--font-mono)' },
  '.cm-hover-more': { gridColumn: '1 / -1', color: 'var(--ui-text-muted)' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': {
    backgroundColor: 'var(--ui-bg-accented)',
    color: 'var(--ui-text-highlighted)',
  },
  // Search panel (⌘F)
  '.cm-panels': { backgroundColor: 'var(--ui-bg-muted)', color: 'var(--ui-text)' },
  '.cm-panels-top': { borderBottom: '1px solid var(--ui-border)' },
  '.cm-textfield': {
    backgroundColor: 'var(--ui-bg)',
    border: '1px solid var(--ui-border-accented)',
    borderRadius: '4px',
  },
  '.cm-button': {
    backgroundImage: 'none',
    backgroundColor: 'var(--ui-bg-elevated)',
    border: '1px solid var(--ui-border-accented)',
    borderRadius: '4px',
  },
  '.cm-searchMatch': { backgroundColor: 'color-mix(in oklab, var(--ui-warning) 30%, transparent)' },
  '.cm-searchMatch-selected': { backgroundColor: 'color-mix(in oklab, var(--ui-primary) 45%, transparent)' },
})

// CodeMirror's own texts are English; other languages translate them.
const PHRASES: Partial<Record<string, Record<string, string>>> = {
  de: {
    Find: 'Suchen',
    Replace: 'Ersetzen',
    next: 'Weiter',
    previous: 'Zurück',
    all: 'Alle',
    'match case': 'Groß-/Kleinschreibung',
    regexp: 'Regulärer Ausdruck',
    'by word': 'Ganzes Wort',
    replace: 'Ersetzen',
    'replace all': 'Alle ersetzen',
    close: 'Schließen',
    'current match': 'Aktueller Treffer',
    'on line': 'in Zeile',
    'replaced $ matches': '$ Treffer ersetzt',
    'replaced match on line $': 'Treffer in Zeile $ ersetzt',
    'Go to line': 'Gehe zu Zeile',
    go: 'OK',
    Diagnostics: 'Warnungen',
    'No diagnostics': 'Keine Warnungen',
    'Control character': 'Steuerzeichen',
  },
}

// `${name}` query variables (see utils/sql-variables.ts); also marked in comments, where they are not replaced.
const variableMatcher = new MatchDecorator({
  regexp: /\$\{[A-Za-z_][A-Za-z0-9_]*\}/g,
  decoration: Decoration.mark({ class: 'cm-variable' }),
})
const variableMarks = ViewPlugin.fromClass(
  class {
    marks: DecorationSet
    constructor(view: EditorView) {
      this.marks = variableMatcher.createDeco(view)
    }
    update(u: ViewUpdate) {
      this.marks = variableMatcher.updateDeco(u, this.marks)
    }
  },
  { decorations: (v) => v.marks },
)

// The error mark refers to the text that was run, so any edit removes it.
const setError = StateEffect.define<number | undefined>()
const errorField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    if (tr.docChanged) marks = Decoration.none
    for (const e of tr.effects) {
      if (e.is(setError)) marks = e.value === undefined ? Decoration.none : errorDecorations(tr.state, e.value)
    }
    return marks
  },
  provide: (f) => EditorView.decorations.from(f),
})

/** Underlines the word at `pos` (at least one character) and highlights its line. */
function errorDecorations(state: EditorState, pos: number): DecorationSet {
  const { length } = state.doc
  if (!length) return Decoration.none
  // A position at the end (e.g. "end of input") marks the last character.
  const from = Math.max(0, Math.min(pos, length - 1))
  const to = Math.max(state.wordAt(from)?.to ?? 0, from + 1)
  return Decoration.set([
    Decoration.line({ class: 'cm-errorLine' }).range(state.doc.lineAt(from).from),
    Decoration.mark({ class: 'cm-errorMark' }).range(from, to),
  ])
}

const host = ref<HTMLElement>()
const language = new Compartment()
const localization = new Compartment()
const linting = new Compartment()
const highlighting = new Compartment()
const layout = new Compartment()
const { t, locale } = useI18n()
const { settings } = useSettings()
let view: EditorView | undefined

function languageExtension() {
  return sql({
    dialect: editorDialects[props.dialect].codemirror,
    schema: props.schema,
    defaultSchema: props.defaultSchema,
    upperCaseKeywords: false,
  })
}

// One source for the editor's lifetime: CodeMirror tells sources apart by identity.
const assist = assistCompletion(() => ({
  dialect: props.dialect,
  model: props.schemaModel,
  load: props.load,
}))
const snippetSource = savedSnippetCompletion(() => props.snippets ?? [])

function lintExtension() {
  if (!props.lint.names && !props.lint.writes) return []
  return [
    assistLinter(
      () => ({ dialect: props.dialect, model: props.schemaModel, options: props.lint }),
      (d) => t(`lint.${d.key}`, d.params),
      (f) => t(`lint.fix.${f.kind}`, { name: f.insert }),
    ),
    lintGutter(),
  ]
}

// What the settings (section Editor) switch on: whitespace, matches of the selection, hover info.
function highlightingExtension() {
  const { whitespace, selectionMatches, hoverInfo } = settings.value.editor
  return [
    whitespace === 'all' ? highlightWhitespace() : whitespace === 'trailing' ? highlightTrailingWhitespace() : [],
    selectionMatches ? highlightSelectionMatches() : [],
    hoverInfo
      ? assistHover(
          () => ({ dialect: props.dialect, model: props.schemaModel, load: props.load }),
          () => ({
            subquery: t('editor.hover.subquery'),
            primaryKey: t('editor.hover.primaryKey'),
            more: (count) => t('editor.hover.more', count),
          }),
        )
      : [],
  ]
}

// Line wrapping (section Editor) and the indentation of Format SQL, so typed and formatted SQL line up.
function layoutExtension() {
  const { indent } = settings.value.sqlFormat
  return [
    settings.value.editor.wrapLines ? EditorView.lineWrapping : [],
    indentUnit.of(INDENTS[indent]),
    EditorState.tabSize.of(indent === 'spaces2' ? 2 : 4),
  ]
}

function localizationExtension() {
  return [
    EditorState.phrases.of(PHRASES[locale.value] ?? {}),
    placeholder(t('editor.placeholder')),
    EditorView.contentAttributes.of({ 'aria-label': t('editor.label') }),
  ]
}

onMounted(() => {
  const extensions = [
    lineNumbers(),
    // CTEs, subqueries, BEGIN … END blocks, comments and statements (utils/sql-fold.ts).
    sqlFolding,
    codeFolding(),
    foldGutter(),
    history(),
    // Multiple cursors (⌘⌥↑/↓ from the default keymap, ⌘D); `drawSelection` renders them.
    EditorState.allowMultipleSelections.of(true),
    drawSelection(),
    // Where dragged text or a table from the schema tree lands.
    dropCursor(),
    // Invisible characters (zero-width spaces, control characters) as placeholders.
    highlightSpecialChars(),
    // ⌥-drag selects a block across lines.
    rectangularSelection(),
    crosshairCursor(),
    highlightActiveLine(),
    highlightActiveLineGutter(),
    scrollPastEnd(),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    autocompletion(),
    // Outside the editor so the completion list is not clipped by the panel and can flip upwards.
    tooltips({ parent: document.body }),
    search({ top: true }),
    syntaxHighlighting(highlight),
    localization.of(localizationExtension()),
    language.of(languageExtension()),
    EditorState.languageData.of(() => [{ autocomplete: assist }, { autocomplete: snippetSource }]),
    linting.of(lintExtension()),
    highlighting.of(highlightingExtension()),
    layout.of(layoutExtension()),
    errorField,
    variableMarks,
    keymap.of([
      { key: 'Mod-Enter', run: () => (emit('run'), true) },
      { key: 'Mod-e', run: () => (emit('explain'), true) },
      { key: 'Mod-Alt-[', run: foldCode },
      { key: 'Mod-Alt-]', run: unfoldCode },
      { key: 'Mod-Alt-Shift-[', run: foldAll },
      { key: 'Mod-Alt-Shift-]', run: unfoldAll },
      ...closeBracketsKeymap,
      ...completionKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...lintKeymap,
      ...defaultKeymap,
      indentWithTab,
    ]),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) model.value = u.state.doc.toString()
    }),
    theme,
  ]
  const saved = snapshot.value
  // The state of the last mount keeps its content, selection and undo history, with the extensions of this one.
  const state = saved
    ? saved.state.update({ effects: StateEffect.reconfigure.of(extensions) }).state
    : EditorState.create({ doc: model.value, extensions })
  view = new EditorView({ parent: host.value!, state, scrollTo: saved?.scroll })
  if (!saved) {
    // A new tab is ready for typing right away.
    view.focus()
    return
  }
  if (saved.error !== undefined) view.dispatch({ effects: setError.of(saved.error) })
  // Changed while the editor was not mounted.
  syncModel(model.value)
  if (props.errorAt !== saved.errorAt) showError(props.errorAt)
})

onBeforeUnmount(() => {
  if (!view) return
  // The position of the error mark, if it is still there.
  let error: number | undefined
  view.state.field(errorField).between(0, view.state.doc.length, (from, to, deco) => {
    if (deco.spec.class !== 'cm-errorMark') return
    error = from
    return false
  })
  snapshot.value = markRaw({ state: view.state, scroll: view.scrollSnapshot(), error, errorAt: props.errorAt })
  view.destroy()
})

watch(
  () => [props.dialect, props.schema, props.defaultSchema],
  () => {
    view?.dispatch({ effects: language.reconfigure(languageExtension()) })
  },
  { deep: true },
)

// CodeMirror caches the character width and line height.
watch(useZoom().size, () => nextTick(() => view?.requestMeasure()))

watch(
  () => [props.lint.names, props.lint.writes, locale.value],
  () => view?.dispatch({ effects: linting.reconfigure(lintExtension()) }),
)

watch(
  () => [settings.value.editor.whitespace, settings.value.editor.selectionMatches, settings.value.editor.hoverInfo],
  () => view?.dispatch({ effects: highlighting.reconfigure(highlightingExtension()) }),
)

watch(
  () => [settings.value.editor.wrapLines, settings.value.sqlFormat.indent],
  () => view?.dispatch({ effects: layout.reconfigure(layoutExtension()) }),
)

// New columns, tables or keys change what is unknown.
watch(
  () => props.schemaModel,
  () => view && forceLinting(view),
)

watch(locale, () => {
  view?.dispatch({ effects: localization.reconfigure(localizationExtension()) })
})

watch(model, syncModel)
function syncModel(value: string) {
  if (!view) return
  const doc = view.state.doc.toString()
  if (value === doc) return
  if (value.startsWith(doc)) {
    // Appended from outside (e.g. a generated SELECT): keep the undo history and select the new part.
    const from = value.length - value.slice(doc.length).replace(/^[\s;]+/, '').length
    view.dispatch({
      changes: { from: doc.length, insert: value.slice(doc.length) },
      selection: { anchor: from, head: value.length },
      scrollIntoView: true,
    })
  } else {
    view.dispatch({ changes: { from: 0, to: doc.length, insert: value } })
  }
}

watch(() => props.errorAt, showError)
function showError(pos: number | undefined) {
  if (!view) return
  if (pos === undefined) return view.dispatch({ effects: setError.of(undefined) })
  const at = Math.min(pos, view.state.doc.length)
  view.dispatch({ effects: setError.of(at), selection: { anchor: at }, scrollIntoView: true })
  view.focus()
}

/** The selection if there is one, otherwise the statement under the cursor; `from`: its document offset. */
function runnableSql(): { sql: string; from: number } {
  if (!view) return { sql: '', from: 0 }
  const { state } = view
  const sel = state.selection.main
  if (!sel.empty) return { sql: state.sliceDoc(sel.from, sel.to), from: sel.from }
  const doc = state.doc.toString()
  const range = statementAt(doc, props.dialect, sel.head)
  if (!range) return { sql: '', from: 0 }
  // Select what is about to run, so it is visible which statement was executed.
  view.dispatch({ selection: { anchor: range.from, head: range.to } })
  return { sql: doc.slice(range.from, range.to), from: range.from }
}

// Only while focused: otherwise copy acts on the page's selection, not the editor's.
const hasSelection = () => !!view?.hasFocus && !view.state.selection.main.empty

/** The selected text, otherwise the whole content. */
function selectedSql(): string {
  if (!view) return model.value
  const sel = view.state.selection.main
  return sel.empty ? view.state.doc.toString() : view.state.sliceDoc(sel.from, sel.to)
}

/** Replaces the selection with `text` (a snippet) and selects it. */
function insert(text: string) {
  if (!view) return
  const { from, to } = view.state.selection.main
  view.dispatch({
    changes: { from, to, insert: text },
    selection: { anchor: from, head: from + text.length },
    scrollIntoView: true,
  })
  view.focus()
}

defineExpose({ runnableSql, hasSelection, selectedSql, insert, focus: () => view?.focus() })
</script>

<template>
  <div ref="host" class="h-full overflow-hidden" />
</template>
