<!-- Saved snippets: search, insert into the editor, edit, delete, and import or export them as a file to share -->
<script setup lang="ts">
import type { Snippet, SplitDialect } from '#core'

const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{ dialect: SplitDialect }>()
const emit = defineEmits<{ insert: [snippet: Snippet] }>()

const { t } = useI18n()
const toast = useToast()
const { drivers } = useConnections()
const { snippets, reload, remove, importFile, exportFile } = useSnippets()
const search = ref('')
const error = ref<string>()

// Snippets saved in another window since.
watch(open, (v) => {
  if (!v) return
  error.value = undefined
  reload().catch((e: unknown) => (error.value = errorMessage(e)))
})

const shown = computed(() => {
  const term = search.value.trim().toLowerCase()
  return snippets.value.filter((s) =>
    [s.name, s.description ?? '', s.sql].some((text) => text.toLowerCase().includes(term)),
  )
})

const engine = (dialect: SplitDialect) => drivers.value.find((d) => d.dialect === dialect)?.label ?? dialect

function insert(s: Snippet) {
  emit('insert', s)
  open.value = false
}

const edit = (s: Snippet) => (snippetDraft.value = { ...s, current: props.dialect })

// Errors show in the dialog; a cancelled file dialog changes nothing.
async function attempt(action: () => Promise<unknown>) {
  error.value = undefined
  try {
    await action()
  } catch (e) {
    error.value = errorMessage(e)
  }
}

const importSnippets = () =>
  attempt(async () => {
    const n = await importFile(t('snippets.import'))
    if (n !== undefined)
      toast.add({ title: t('snippets.imported', { n }, n), color: 'success', icon: 'i-lucide-check' })
  })

const exportSnippets = () =>
  attempt(async () => {
    const path = await exportFile(t('snippets.export'))
    if (path) toast.add({ title: t('snippets.exported'), description: path, color: 'success', icon: 'i-lucide-check' })
  })
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('snippets.title')"
    :description="t('snippets.description')"
    :ui="{ content: 'max-w-2xl' }"
  >
    <template #body>
      <div class="space-y-3">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          :placeholder="t('snippets.search')"
          :aria-label="t('snippets.search')"
          class="w-full"
          autocorrect="off"
          autocapitalize="off"
          :spellcheck="false"
          autofocus
        />
        <UAlert v-if="error" color="error" variant="subtle" :description="error" />
        <p v-if="!shown.length" class="py-6 text-center text-sm text-muted">{{ t('snippets.empty') }}</p>
        <ul class="space-y-1">
          <li v-for="s in shown" :key="s.id" class="group flex items-start gap-1 rounded hover:bg-elevated">
            <button type="button" class="min-w-0 flex-1 p-2 text-left" @click="insert(s)">
              <div class="flex items-center gap-2 text-xs text-muted">
                <span class="font-medium text-default">{{ s.name }}</span>
                <UBadge v-if="s.dialect" :label="engine(s.dialect)" color="neutral" variant="subtle" size="sm" />
                <span class="truncate">{{ s.description }}</span>
              </div>
              <pre class="mt-1 line-clamp-3 font-mono text-xs break-all whitespace-pre-wrap">{{ s.sql }}</pre>
            </button>
            <UButton
              icon="i-lucide-pencil"
              color="neutral"
              variant="ghost"
              size="sm"
              class="mt-1"
              :aria-label="t('snippets.edit', { name: s.name })"
              @click="edit(s)"
            />
            <UButton
              icon="i-lucide-trash-2"
              color="neutral"
              variant="ghost"
              size="sm"
              class="mt-1 mr-1"
              :aria-label="t('snippets.delete', { name: s.name })"
              @click="attempt(() => remove(s.id))"
            />
          </li>
        </ul>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton
          :label="t('snippets.import')"
          icon="i-lucide-upload"
          color="neutral"
          variant="ghost"
          @click="importSnippets"
        />
        <UButton
          :label="t('snippets.export')"
          icon="i-lucide-download"
          color="neutral"
          variant="ghost"
          :disabled="!snippets.length"
          @click="exportSnippets"
        />
      </div>
    </template>
  </UModal>
</template>
