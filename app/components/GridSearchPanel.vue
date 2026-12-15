<!-- Search panel above the result grid: query, options as in the editor's search, hit count and next/previous hit -->
<script setup lang="ts">
import { type GridSearch, searchMatcher } from '~/utils/grid-search'

// `count` and `current` (-1 before the first step) are the grid's hits; `capped`: the grid stopped counting at `count`.
const props = defineProps<{ count: number; current: number; capped?: boolean }>()
const search = defineModel<GridSearch>({ required: true })
const emit = defineEmits<{ step: [dir: 1 | -1]; close: [] }>()
const { t, locale } = useI18n()

const invalid = computed(() => searchMatcher(search.value) === 'invalid')
const status = computed(() => {
  if (!search.value.query) return ''
  if (invalid.value) return t('gridSearch.invalid')
  const n = (v: number) => v.toLocaleString(locale.value)
  const count = `${n(props.count)}${props.capped ? '+' : ''}`
  if (props.current < 0) return t('gridSearch.hits', { n: count }, props.count)
  return t('gridSearch.position', { current: n(props.current + 1), count })
})

const options = computed(
  () =>
    [
      { key: 'caseSensitive', icon: 'i-lucide-case-sensitive', label: t('gridSearch.caseSensitive') },
      { key: 'wholeWord', icon: 'i-lucide-whole-word', label: t('gridSearch.wholeWord') },
      { key: 'regexp', icon: 'i-lucide-regex', label: t('gridSearch.regexp') },
      { key: 'onlyMatches', icon: 'i-lucide-list-filter', label: t('gridSearch.onlyMatches') },
    ] as const,
)

const input = useTemplateRef<{ inputRef?: HTMLInputElement }>('input')
function focus() {
  input.value?.inputRef?.focus()
  input.value?.inputRef?.select()
}
defineExpose({ focus })

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter') emit('step', e.shiftKey ? -1 : 1)
  else if (e.key === 'Escape') emit('close')
  else return
  e.preventDefault()
}
</script>

<template>
  <div class="flex items-center gap-1 border-b border-default px-3 py-1.5" data-tour="grid-search" @keydown="onKeydown">
    <UInput
      ref="input"
      v-model="search.query"
      :placeholder="t('gridSearch.placeholder')"
      :aria-label="t('gridSearch.placeholder')"
      :color="invalid ? 'error' : undefined"
      :highlight="invalid"
      icon="i-lucide-search"
      size="xs"
      class="w-64 min-w-32"
    />
    <UButton
      v-for="option in options"
      :key="option.key"
      :icon="option.icon"
      size="xs"
      :color="search[option.key] ? 'primary' : 'neutral'"
      :variant="search[option.key] ? 'soft' : 'ghost'"
      :title="option.label"
      :aria-label="option.label"
      :aria-pressed="search[option.key]"
      @click="search[option.key] = !search[option.key]"
    />
    <span class="mx-1 truncate text-xs" :class="invalid ? 'text-error' : 'text-muted'" aria-live="polite">{{
      status
    }}</span>
    <UButton
      icon="i-lucide-arrow-up"
      size="xs"
      color="neutral"
      variant="ghost"
      :disabled="!count"
      :title="t('gridSearch.previous')"
      :aria-label="t('gridSearch.previous')"
      @click="emit('step', -1)"
    />
    <UButton
      icon="i-lucide-arrow-down"
      size="xs"
      color="neutral"
      variant="ghost"
      :disabled="!count"
      :title="t('gridSearch.next')"
      :aria-label="t('gridSearch.next')"
      @click="emit('step', 1)"
    />
    <UButton
      icon="i-lucide-x"
      size="xs"
      color="neutral"
      variant="ghost"
      class="ml-auto"
      :title="t('gridSearch.close')"
      :aria-label="t('gridSearch.close')"
      @click="emit('close')"
    />
  </div>
</template>
