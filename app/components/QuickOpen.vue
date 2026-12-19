<!-- Command palette: tables and views of the connection, saved snippets, the commands of the application menu and the
     settings -->
<script setup lang="ts">
import type { CommandPaletteGroup, CommandPaletteItem } from '@nuxt/ui'
import type { Snippet } from '#core'
import type { ApplicationMenuItem } from '~/utils/application-menu'
import { type SettingsSection, settingsSections } from '~/composables/settings'

const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{ connectionId?: string; database?: string; menu: ApplicationMenuItem[] }>()
const emit = defineEmits<{
  select: [schema: string, table: string]
  snippet: [snippet: Snippet]
  settings: [section: SettingsSection]
}>()

const { state, loadSchemas, loadTables } = useSchema()
const { dialectOf } = useConnections()
const { snippetsFor, reload } = useSnippets()
const { t } = useI18n()

const target = computed(() => props.connectionId && { connectionId: props.connectionId, database: props.database })
const loading = ref(false)

// Tables of all schemas, also those the tree has not opened. Results appear as each schema arrives; the loads
// share the tree's cache and run a few at a time, so slow catalogs (lakehouse) neither block the UI nor the search.
watch(
  open,
  async (v) => {
    // Snippets saved in another window since.
    if (v) reload().catch(() => {})
    const tg = target.value
    if (!v || !tg) return
    loading.value = true
    try {
      if (!state(tg).schemas) await loadSchemas(tg)
      const queue = (state(tg).schemas ?? []).map((x) => x.name).filter((name) => !state(tg).tables[name])
      await Promise.all(
        Array.from({ length: 4 }, async () => {
          for (let name = queue.shift(); name && open.value; name = queue.shift()) await loadTables(tg, name)
        }),
      )
    } finally {
      loading.value = false
    }
  },
  { immediate: true },
)

const run = (action: () => unknown) => () => {
  open.value = false
  action()
}

// Menu accelerators as UKbd values: CmdOrCtrl+Shift+D → meta, shift, D
const kbds = (accelerator?: string) =>
  accelerator?.split('+').map((k) => ({ CmdOrCtrl: 'meta', Shift: 'shift', Alt: 'alt' })[k] ?? k)

// Quitting and the diagnostics need the desktop app; the palette does not list itself.
const skipped = new Set(['quick-open', ...(isDesktop ? [] : ['quit', 'diagnostics'])])

// Enabled menu items with an action, the submenus they are in as suffix (searched as well).
function commands(entries: ApplicationMenuItem[], path: string[] = []): CommandPaletteItem[] {
  return entries.flatMap((entry) => {
    if (entry === 'separator' || 'role' in entry) return []
    if ('items' in entry) return commands(entry.items, [...path, entry.label])
    if (entry.enabled === false || skipped.has(entry.id)) return []
    return [
      {
        label: entry.label.replace(/\s*…$/, ''),
        suffix: path.join(' › '),
        icon: entry.checked ? 'i-lucide-check' : undefined,
        kbds: kbds(entry.accelerator),
        onSelect: run(() => runMenuAction(entry.id)),
      },
    ]
  })
}

// The schema is a search key too (`suffix`), so `sales.ord` finds sales.orders.
const groups = computed((): CommandPaletteGroup[] => [
  {
    id: 'tables',
    label: t('quickOpen.tables'),
    items: target.value
      ? Object.entries(state(target.value).tables).flatMap(([schema, tables]) =>
          tables.map((table) => ({
            label: table.name,
            suffix: schema,
            icon: table.kind === 'table' ? 'i-lucide-table-2' : 'i-lucide-eye',
            onSelect: run(() => emit('select', schema, table.name)),
          })),
        )
      : [],
  },
  {
    id: 'snippets',
    label: t('snippets.title'),
    items: snippetsFor(dialectOf(props.connectionId)).map((s) => ({
      label: s.name,
      suffix: s.description,
      icon: 'i-lucide-text-quote',
      onSelect: run(() => emit('snippet', s)),
    })),
  },
  { id: 'commands', label: t('quickOpen.commands'), items: commands(props.menu) },
  {
    id: 'settings',
    label: t('settings.title'),
    items: settingsSections.map((s) => ({
      label: t(`settings.${s.id}`),
      suffix: t('settings.title'),
      icon: s.icon,
      onSelect: run(() => emit('settings', s.id)),
    })),
  },
])
</script>

<template>
  <UModal v-model:open="open" :title="t('quickOpen.title')" :description="t('quickOpen.description')">
    <template #content>
      <UCommandPalette
        :groups="groups"
        :loading="loading"
        :placeholder="t('quickOpen.placeholder')"
        virtualize
        class="h-80"
        close
        @update:open="(v) => (open = v)"
      />
    </template>
  </UModal>
</template>
