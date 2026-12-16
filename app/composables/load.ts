// Loads a modal's data each time it opens: the data, the error in the UI's language, whether it loads, and reloading

/**
 * Calls `load` each time `open` turns true (with the error reset) and on `reload`. Only the latest call counts: an
 * answer after a later call, closing or unmounting is dropped. A failed call keeps the last data.
 */
export function useLoad<T>(open: Ref<boolean>, load: () => Promise<T>) {
  const data = ref<T>()
  const error = ref<string>()
  const loading = ref(false)
  let call = 0

  async function reload() {
    const current = ++call
    loading.value = true
    try {
      const result = await load()
      if (current !== call) return
      data.value = result
      error.value = undefined
    } catch (e) {
      if (current === call) error.value = errorMessage(e)
    } finally {
      if (current === call) loading.value = false
    }
  }

  function drop() {
    call++
    loading.value = false
  }

  watch(
    open,
    (v) => {
      if (!v) return drop()
      error.value = undefined
      void reload()
    },
    { immediate: true },
  )
  onScopeDispose(drop)
  return { data, error, loading, reload }
}
