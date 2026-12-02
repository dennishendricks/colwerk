<!-- Saves the selected connections without secrets as a file to share -->
<script setup lang="ts">
// Saves the selected connections without secrets as a file to share; ConnectionImportModal reads it again.
const open = defineModel<boolean>('open', { default: false })

const { connections } = useConnections()
const { t } = useI18n()
const toast = useToast()

const selected = reactive(new Set<string>())
const saving = ref(false)
const error = ref<string>()

watch(
  open,
  (v) => {
    if (!v) return
    error.value = undefined
    selected.clear()
    for (const c of connections.value) selected.add(c.id)
  },
  { immediate: true },
)

const sorted = computed(() =>
  [...connections.value].sort((a, b) =>
    `${a.folder ?? ''}/${a.name}`.localeCompare(`${b.folder ?? ''}/${b.name}`, undefined, { numeric: true }),
  ),
)
const allSelected = computed(() => connections.value.length > 0 && selected.size === connections.value.length)

function setAll(on: boolean | 'indeterminate') {
  selected.clear()
  if (on === true) for (const c of connections.value) selected.add(c.id)
}

function toggle(id: string, on: boolean | 'indeterminate') {
  if (on === true) selected.add(id)
  else selected.delete(id)
}

async function save() {
  saving.value = true
  error.value = undefined
  try {
    const path = await fileDialog('save', t('connectionExport.title'), 'colwerk-connections.json')
    if (!path) return
    const file = await api('/api/connections/export', { method: 'POST', body: { ids: [...selected] } })
    await api('/api/files/write', { method: 'POST', body: { path, sql: `${JSON.stringify(file, null, 2)}\n` } })
    toast.add({
      title: t('connectionExport.saved', { n: selected.size }, selected.size),
      description: path,
      color: 'success',
      icon: 'i-lucide-check',
    })
    open.value = false
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('connectionExport.title')"
    :description="t('connectionExport.description')"
    :ui="{ content: 'max-w-xl' }"
  >
    <template #body>
      <div class="space-y-3">
        <UAlert v-if="error" color="error" variant="subtle" :description="error" />
        <UCheckbox :model-value="allSelected" :label="t('connectionImport.selectAll')" @update:model-value="setAll" />
        <ul class="space-y-1">
          <li v-for="c in sorted" :key="c.id">
            <UCheckbox :model-value="selected.has(c.id)" @update:model-value="toggle(c.id, $event)">
              <template #label>
                <span v-if="c.folder" class="text-muted">{{ c.folder }} / </span>{{ c.name }}
              </template>
            </UCheckbox>
          </li>
        </ul>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end">
        <UButton
          :label="t('connectionExport.exportN', { n: selected.size }, selected.size)"
          icon="i-lucide-download"
          :disabled="!selected.size"
          :loading="saving"
          @click="save"
        />
      </div>
    </template>
  </UModal>
</template>
