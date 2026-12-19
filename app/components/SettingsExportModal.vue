<!-- Exports connections, settings, query history and snippets as one file to move Colwerk to another machine -->
<script setup lang="ts">
import type { SettingsPart } from '#core'

const settingsParts: SettingsPart[] = ['connections', 'settings', 'history', 'snippets']

const open = defineModel<boolean>('open', { default: false })

const { t } = useI18n()
const toast = useToast()

const parts = reactive(new Set<SettingsPart>())
const passphrase = ref('')
const repeat = ref('')
const saving = ref(false)
const error = ref<string>()

watch(
  open,
  (v) => {
    if (!v) return
    error.value = undefined
    passphrase.value = ''
    repeat.value = ''
    for (const p of settingsParts) parts.add(p)
  },
  { immediate: true },
)

function toggle(part: SettingsPart, on: boolean | 'indeterminate') {
  if (on === true) parts.add(part)
  else parts.delete(part)
}

const mismatch = computed(() => !!repeat.value && passphrase.value !== repeat.value)

async function save() {
  saving.value = true
  error.value = undefined
  try {
    const path = await fileDialog('save', t('settingsFile.exportTitle'), 'colwerk-settings.json')
    if (!path) return
    const result = await api('/api/settings-file/export', {
      method: 'POST',
      body: { path, parts: [...parts], passphrase: passphrase.value || undefined },
    })
    toast.add({
      title: t(result.secrets ? 'settingsFile.savedSecrets' : 'settingsFile.saved'),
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
    :title="t('settingsFile.exportTitle')"
    :description="t('settingsFile.exportDescription')"
    :ui="{ content: 'max-w-lg' }"
  >
    <template #body>
      <div class="space-y-4">
        <UAlert v-if="error" color="error" variant="subtle" :description="error" />
        <div class="space-y-1">
          <UCheckbox
            v-for="part in settingsParts"
            :key="part"
            :model-value="parts.has(part)"
            :label="t(`settingsFile.parts.${part}`)"
            @update:model-value="toggle(part, $event)"
          />
        </div>
        <div v-if="parts.has('connections')" class="space-y-2">
          <UFormField :label="t('settingsFile.passphrase')" :description="t('settingsFile.passphraseHint')">
            <UInput v-model="passphrase" type="password" autocomplete="new-password" class="w-full" />
          </UFormField>
          <UFormField
            v-if="passphrase"
            :label="t('settingsFile.passphraseRepeat')"
            :error="mismatch && t('settingsFile.passphraseMismatch')"
          >
            <UInput v-model="repeat" type="password" autocomplete="new-password" class="w-full" />
          </UFormField>
        </div>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end">
        <UButton
          :label="t('settingsFile.export')"
          icon="i-lucide-download"
          :disabled="!parts.size || (!!passphrase && passphrase !== repeat)"
          :loading="saving"
          @click="save"
        />
      </div>
    </template>
  </UModal>
</template>
