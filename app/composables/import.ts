// Opens the data import wizard with a preset source or target
import type { ImportProgress, ImportSource } from '#core'

// Data import wizard (DataImportModal): what it was opened with; `undefined` while closed.
export interface ImportRequest {
  source?: ImportSource
  target?: { connectionId?: string; database?: string; schema?: string; table?: string }
}

export const importRequest = ref<ImportRequest>()

/** Progress of the running import, `undefined` while none runs. */
export const runningImport = shallowRef<ImportProgress>()

export function useImport() {
  return { openImport: (r: ImportRequest = {}) => (importRequest.value = r) }
}
