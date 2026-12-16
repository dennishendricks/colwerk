<!-- Dialog for the values of a query's `${name}` variables before it runs, each inserted as SQL or bound as a parameter -->
<script setup lang="ts">
// Dialog for the values of a query's `${name}` variables, open while `variablePrompt` belongs to the tab
const props = defineProps<{ tabId: string }>()

const { t } = useI18n()

const modeItems = computed(() =>
  (['sql', ...paramTypes] as const).map((value) => ({ label: t(`query.variableModes.${value}`), value })),
)

const placeholders: Partial<Record<VariableMode, string>> = {
  boolean: 'true / false',
  date: 'YYYY-MM-DD',
  timestamp: 'YYYY-MM-DD HH:MM:SS',
}

function confirmVariables() {
  const p = variablePrompt.value
  p?.done({ values: { ...p.values }, modes: { ...p.modes } })
  variablePrompt.value = undefined
}

function cancelVariables() {
  variablePrompt.value?.done()
  variablePrompt.value = undefined
}
const open = defineDialog(() => variablePrompt.value?.tabId === props.tabId, cancelVariables)
</script>

<template>
  <UModal v-model:open="open" :title="t('query.variablesTitle')" :description="t('query.variablesHint')" :close="false">
    <template #body>
      <form id="query-variables" class="flex flex-col gap-3" @submit.prevent="confirmVariables">
        <UFormField v-for="(_, name) in variablePrompt?.values" :key="name" :label="name">
          <div class="flex gap-2">
            <UInput
              v-model="variablePrompt!.values[name]"
              :placeholder="placeholders[variablePrompt!.modes[name]!]"
              autofocus
              class="min-w-0 flex-1"
            />
            <USelect
              v-model="variablePrompt!.modes[name]"
              :items="modeItems"
              :aria-label="t('query.variableMode', { name })"
              class="w-48"
            />
          </div>
        </UFormField>
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton :label="t('common.cancel')" color="neutral" variant="ghost" @click="cancelVariables" />
        <UButton :label="t('common.run')" type="submit" form="query-variables" />
      </div>
    </template>
  </UModal>
</template>
