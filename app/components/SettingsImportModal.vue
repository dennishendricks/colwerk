<!-- Imports a settings file of SettingsExportModal: preview per part and per connection, conflicts decided one by one -->
<script setup lang="ts">
import type { FileConnection, SettingsFilePreview, SettingsPart } from '#core'

const open = defineModel<boolean>('open', { default: false })

const { drivers, load } = useConnections()
const { reload: reloadSettings } = useSettings()
const { reload: reloadSnippets } = useSnippets()
const { t } = useI18n()
const toast = useToast()

const preview = ref<SettingsFilePreview>()
const parts = reactive(new Set<SettingsPart>())
// Ids (in the file) of the connections to import: new ones are added, matching ones replace the local connection.
const chosen = reactive(new Set<string>())
const passphrase = ref('')
const loading = ref(false)
const importing = ref(false)
const error = ref<string>()
const failed = ref<{ name: string; message: string }[]>([])

watch(
  open,
  (v) => {
    if (!v) return
    preview.value = undefined
    error.value = undefined
    failed.value = []
  },
  { immediate: true },
)

async function choose() {
  error.value = undefined
  try {
    const path = await fileDialog('open', t('settingsFile.importTitle'))
    if (!path) return
    loading.value = true
    const p = await api('/api/settings-file/preview', { method: 'POST', body: { path } })
    preview.value = p
    parts.clear()
    for (const part of p.parts) parts.add(part)
    chosen.clear()
    // Only new connections by default: replacing a local one is the user's choice.
    for (const c of p.connections) if (c.status === 'new') chosen.add(c.connection.id)
    passphrase.value = ''
    failed.value = []
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    loading.value = false
  }
}

function togglePart(part: SettingsPart, on: boolean | 'indeterminate') {
  if (on === true) parts.add(part)
  else parts.delete(part)
}

function toggle(id: string, on: boolean | 'indeterminate') {
  if (on === true) chosen.add(id)
  else chosen.delete(id)
}

const partCount = (part: SettingsPart) => {
  const p = preview.value!
  const n = part === 'connections' ? p.connections.length : part === 'history' ? p.history : p.snippets.length
  return part === 'settings' ? '' : ` (${n})`
}

const dialectLabel = (dialect: string) => drivers.value.find((d) => d.dialect === dialect)?.label ?? dialect
const statusColor = { new: 'success', existing: 'neutral', conflict: 'warning' } as const

function target(c: FileConnection) {
  if (c.file) return c.file
  if (!c.host) return c.socket ?? ''
  return `${c.host}${c.port ? `:${c.port}` : ''}${c.database ? ` / ${c.database}` : ''}`
}

async function runImport() {
  const p = preview.value
  if (!p) return
  importing.value = true
  error.value = undefined
  failed.value = []
  try {
    const ids = (status: 'new' | 'match') =>
      p.connections
        .filter((c) => chosen.has(c.connection.id) && (c.status === 'new') === (status === 'new'))
        .map((c) => c.connection.id)
    const result = await api('/api/settings-file/import', {
      method: 'POST',
      body: {
        path: p.path,
        parts: [...parts],
        add: ids('new'),
        replace: ids('match'),
        passphrase: passphrase.value || undefined,
      },
    })
    await Promise.all([load(), reloadSettings(), reloadSnippets()])
    toast.add({ title: t('settingsFile.imported'), color: 'success', icon: 'i-lucide-check' })
    if (result.failed.length) failed.value = result.failed
    else open.value = false
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    importing.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('settingsFile.importTitle')"
    :description="t('settingsFile.importDescription')"
    :ui="{ content: 'max-w-2xl' }"
  >
    <template #body>
      <div class="space-y-4">
        <UAlert v-if="error" color="error" variant="subtle" :description="error" />

        <div v-if="!preview" class="flex justify-center py-6">
          <UButton
            :label="t('settingsFile.chooseFile')"
            icon="i-lucide-folder-open"
            :loading="loading"
            @click="choose"
          />
        </div>

        <template v-else>
          <p class="truncate text-xs text-muted" :title="preview.path">{{ preview.path }}</p>
          <div v-if="failed.length" class="space-y-1">
            <UAlert color="error" variant="subtle" :description="t('connectionImport.failed')" />
            <ul class="text-xs text-error">
              <li v-for="f in failed" :key="f.name">{{ f.name }}: {{ f.message }}</li>
            </ul>
          </div>
          <div class="space-y-1">
            <UCheckbox
              v-for="part in preview.parts"
              :key="part"
              :model-value="parts.has(part)"
              :label="t(`settingsFile.parts.${part}`) + partCount(part)"
              :description="t(`settingsFile.importHints.${part}`)"
              @update:model-value="togglePart(part, $event)"
            />
          </div>

          <template v-if="parts.has('connections') && preview.connections.length">
            <ul class="space-y-1">
              <li
                v-for="c in preview.connections"
                :key="c.connection.id"
                class="flex items-start gap-2 rounded p-2 hover:bg-elevated/60"
              >
                <UCheckbox
                  :model-value="chosen.has(c.connection.id)"
                  :aria-label="c.connection.name"
                  class="mt-0.5"
                  @update:model-value="toggle(c.connection.id, $event)"
                />
                <div class="min-w-0 flex-1 text-sm">
                  <div class="flex items-center gap-2">
                    <span class="truncate font-medium">
                      <span v-if="c.connection.folder" class="font-normal text-muted">{{ c.connection.folder }} / </span
                      >{{ c.connection.name }}
                    </span>
                    <UBadge :label="dialectLabel(c.connection.dialect)" color="neutral" variant="subtle" size="sm" />
                    <UBadge
                      :label="t(`settingsFile.status.${c.status}`, { name: c.local ?? '' })"
                      :color="statusColor[c.status]"
                      variant="subtle"
                      size="sm"
                    />
                  </div>
                  <p class="truncate text-xs text-muted" :title="target(c.connection)">
                    {{ target(c.connection) }}
                  </p>
                  <p v-if="c.status !== 'new' && chosen.has(c.connection.id)" class="text-xs text-warning">
                    {{ t('settingsFile.replaces', { name: c.local ?? '' }) }}
                  </p>
                </div>
              </li>
            </ul>
            <UFormField
              v-if="preview.hasSecrets"
              :label="t('settingsFile.passphrase')"
              :description="t('settingsFile.importPassphraseHint')"
            >
              <UInput v-model="passphrase" type="password" autocomplete="off" class="w-full" />
            </UFormField>
          </template>
        </template>
      </div>
    </template>
    <template v-if="preview" #footer>
      <div class="flex w-full justify-between">
        <UButton
          :label="t('connectionImport.back')"
          icon="i-lucide-arrow-left"
          color="neutral"
          variant="ghost"
          :disabled="importing"
          @click="preview = undefined"
        />
        <UButton :label="t('settingsFile.import')" :disabled="!parts.size" :loading="importing" @click="runImport" />
      </div>
    </template>
  </UModal>
</template>
