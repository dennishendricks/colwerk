<!-- Truncate, rename or drop a table or view of the schema tree: shows the statement to open in a tab or run -->
<script setup lang="ts">
import type { TableInfo } from '#core'
import type { SchemaTarget } from '~/composables/schema'
import type { TableChange } from '~/composables/schema-tree-actions'

const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{ target: SchemaTarget; change: TableChange; schema: string; table: TableInfo }>()

const { t } = useI18n()
const toast = useToast()
const { changeSql, runChange, openTab } = useSchemaTreeActions(computed(() => props.target))

const newName = ref('')
watch(open, (v) => v && (newName.value = props.table.name), { immediate: true })

const kinds = { table: 'kindTable', view: 'kindView', 'materialized view': 'kindMaterializedView' } as const
const kind = computed(() => t(`schema.change.${kinds[props.table.kind]}`))
const ready = computed(
  () => props.change !== 'rename' || (!!newName.value.trim() && newName.value !== props.table.name),
)
const sql = computed(() =>
  ready.value ? changeSql(props.change, props.schema, props.table, newName.value.trim()) : '',
)

function toTab() {
  openTab(props.table.name, sql.value)
  open.value = false
}

const running = ref(false)
async function run() {
  running.value = true
  try {
    await runChange(props.schema, sql.value)
    toast.add({ title: t(`schema.change.done.${props.change}`, { name: props.table.name }), icon: 'i-lucide-check' })
    open.value = false
  } catch (e) {
    toast.add({
      title: t('schema.change.failed'),
      description: errorMessage(e),
      color: 'error',
      icon: 'i-lucide-circle-alert',
    })
  } finally {
    running.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t(`schema.change.title.${change}`, { kind, name: table.name })"
    :description="t(`schema.change.hint.${change}`)"
  >
    <template #body>
      <form class="space-y-3" @submit.prevent="ready && run()">
        <UFormField v-if="change === 'rename'" :label="t('schema.change.newName')">
          <UInput v-model="newName" autofocus class="w-full font-mono" />
        </UFormField>
        <pre class="overflow-x-auto rounded bg-elevated p-2 text-xs">{{ sql || ' ' }}</pre>
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton :label="t('common.cancel')" color="neutral" variant="ghost" @click="open = false" />
        <UButton
          :label="t('schema.change.openInTab')"
          icon="i-lucide-square-plus"
          color="neutral"
          variant="outline"
          :disabled="!ready"
          @click="toTab"
        />
        <UButton
          :label="t(`schema.change.run.${change}`)"
          icon="i-lucide-play"
          :color="change === 'rename' ? 'primary' : 'error'"
          :disabled="!ready"
          :loading="running"
          @click="run"
        />
      </div>
    </template>
  </UModal>
</template>
