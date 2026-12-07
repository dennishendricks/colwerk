<!-- Asks whether to trust the unknown host key of an SSH server; no login is tried before -->
<script setup lang="ts">
const { t } = useI18n()
const toast = useToast()

const open = computed({
  get: () => !!hostKeyToConfirm.value,
  set: (v) => {
    if (!v) hostKeyToConfirm.value = undefined
  },
})
const server = computed(() => hostKeyToConfirm.value)
const busy = ref(false)
const error = ref<string>()

watch(hostKeyToConfirm, () => (error.value = undefined))

async function trust() {
  const s = server.value
  if (!s) return
  busy.value = true
  error.value = undefined
  try {
    await api('/api/ssh/trust', { method: 'POST', body: s })
    toast.add({ title: t('hostKey.trusted'), color: 'success', icon: 'i-lucide-shield-check' })
    open.value = false
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('hostKey.title')"
    :description="t('hostKey.description', { host: server?.host ?? '', port: server?.port ?? '' })"
  >
    <template #body>
      <div class="space-y-3">
        <code class="block break-all rounded bg-elevated p-2 text-xs">{{ server?.fingerprint }}</code>
        <UAlert v-if="error" color="error" variant="subtle" :description="error" />
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton :label="t('hostKey.cancel')" color="neutral" variant="ghost" @click="open = false" />
        <UButton :label="t('hostKey.trust')" icon="i-lucide-shield-check" :loading="busy" @click="trust" />
      </div>
    </template>
  </UModal>
</template>
