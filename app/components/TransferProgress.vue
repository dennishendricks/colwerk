<!-- Progress of a running export or import: bar, text, and the text again for screen readers every few seconds -->
<script setup lang="ts">
// Progress of a running export or import: bar, text, and the text again for screen readers every few seconds
import type { TransferProgress } from '~/utils/transfer-progress'

const props = defineProps<{
  /** Without it, or without a known total, the bar is indeterminate. */
  progress?: TransferProgress
  text: string
  /** Bar and text in one line, for a status bar. */
  inline?: boolean
}>()

const percent = computed(() => {
  const done = props.progress && fraction(props.progress)
  return done === undefined ? null : Math.floor(done * 100)
})

const ANNOUNCE_MS = 5000
const announced = ref('')
let last = Date.now()
watch(
  () => props.text,
  (text) => {
    if (Date.now() - last < ANNOUNCE_MS) return
    last = Date.now()
    announced.value = text
  },
)
</script>

<template>
  <div :class="inline ? 'flex items-center gap-2 whitespace-nowrap' : 'space-y-2'">
    <UProgress :class="inline && 'w-32'" :model-value="percent" size="sm" :get-value-label="() => text" />
    <span aria-hidden="true" class="tabular-nums">{{ text }}</span>
    <span role="status" class="sr-only">{{ announced }}</span>
  </div>
</template>
