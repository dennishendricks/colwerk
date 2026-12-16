// Result sets of a query tab: the current one, pinned ones, and which of them is shown
import { runOf } from './tab-run'
import type { QueryTab } from './tabs'

/** Pinned results per tab: each holds its rows in memory. */
export const MAX_PINS = 5

export function usePinnedResults(tab: QueryTab) {
  const { t } = useI18n()
  const run = runOf(tab)

  const currentSet = computed(() => run.result?.resultSets[run.resultIndex])
  const pinView = computed(() => run.pinned?.find((p) => p.id === run.viewPin))
  // A pinned result replaces the current one, except in the comparison, where both are shown.
  const viewedPin = computed(() => (run.compare ? undefined : pinView.value))
  const shown = computed(() => viewedPin.value?.set ?? currentSet.value)
  const canPin = computed(
    () => !!currentSet.value?.columns.length && !viewedPin.value && (run.pinned?.length ?? 0) < MAX_PINS,
  )

  function pinResult() {
    const { result, source } = run
    const set = currentSet.value
    if (!result || !source || !set) return
    const pin = markRaw({
      id: crypto.randomUUID(),
      // Its own array: "Load more" appends to the current set's rows in place.
      set: { ...set, rows: set.rows.slice() },
      source: { ...source },
      executedAt: run.executedAt ?? Date.now(),
      durationMs: result.durationMs,
    })
    ;(run.pinned ??= []).push(pin)
  }

  function closePin(id: string) {
    run.pinned = run.pinned?.filter((p) => p.id !== id)
    if (run.viewPin === id) {
      run.viewPin = undefined
      run.compare = false
    }
  }

  function selectResult(i: number) {
    run.resultIndex = i
    if (!run.compare) run.viewPin = undefined
  }

  const resultItems = computed(
    () => run.result?.resultSets.map((_, i) => ({ label: t('query.result', { n: i + 1 }), value: i })) ?? [],
  )

  return { currentSet, pinView, viewedPin, shown, canPin, resultItems, pinResult, closePin, selectResult }
}
