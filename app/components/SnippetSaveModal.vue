<!-- Saves a snippet (the selection or the whole tab) or edits a saved one: name, description, SQL and engine -->
<script setup lang="ts">
const { t } = useI18n()
const { save } = useSnippets()
const { drivers } = useConnections()

const limited = ref(false)
const error = ref<string>()
watch(snippetDraft, (d) => {
  limited.value = !!d?.dialect
  error.value = undefined
})

const dialect = computed(() => snippetDraft.value && (snippetDraft.value.dialect ?? snippetDraft.value.current))
const engine = computed(() => drivers.value.find((d) => d.dialect === dialect.value)?.label ?? dialect.value)

async function submit() {
  const d = snippetDraft.value
  if (!d?.name.trim()) return
  try {
    await save([
      {
        id: d.id ?? crypto.randomUUID(),
        name: d.name.trim(),
        description: d.description?.trim() || undefined,
        sql: d.sql,
        dialect: limited.value ? dialect.value : undefined,
      },
    ])
    snippetDraft.value = undefined
  } catch (e) {
    error.value = errorMessage(e)
  }
}

const open = defineDialog(
  () => !!snippetDraft.value,
  () => (snippetDraft.value = undefined),
)
</script>

<template>
  <UModal
    v-model:open="open"
    :title="snippetDraft?.id ? t('snippets.editTitle') : t('snippets.saveTitle')"
    :description="t('snippets.saveHint')"
  >
    <template #body>
      <form v-if="snippetDraft" id="snippet-save" class="flex flex-col gap-3" @submit.prevent="submit">
        <UFormField :label="t('snippets.name')" required>
          <UInput v-model="snippetDraft.name" autofocus class="w-full" />
        </UFormField>
        <UFormField :label="t('snippets.descriptionLabel')">
          <UInput v-model="snippetDraft.description" class="w-full" />
        </UFormField>
        <UFormField label="SQL">
          <UTextarea v-model="snippetDraft.sql" :rows="6" autoresize :maxrows="14" class="w-full font-mono" />
        </UFormField>
        <UCheckbox v-model="limited" :label="t('snippets.onlyEngine', { engine })" />
        <UAlert v-if="error" color="error" variant="subtle" :description="error" />
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton :label="t('common.cancel')" color="neutral" variant="ghost" @click="open = false" />
        <UButton :label="t('common.save')" type="submit" form="snippet-save" :disabled="!snippetDraft?.name.trim()" />
      </div>
    </template>
  </UModal>
</template>
