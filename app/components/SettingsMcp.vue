<!-- MCP section of the settings dialog: how to configure MCP clients with the bridge command, and a link to the audit log -->
<script setup lang="ts">
const emit = defineEmits<{ audit: [] }>()

const bridge = ref<{ command: string; args: string[] }>()
onMounted(async () => (bridge.value = await api('/api/mcp')))

const json = computed(() => bridge.value && JSON.stringify({ mcpServers: { colwerk: bridge.value } }, null, 2))
const cli = computed(
  () =>
    bridge.value && [bridge.value.command, ...bridge.value.args].map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' '),
)
const toml = computed(
  () =>
    bridge.value &&
    `[mcp_servers.colwerk]\ncommand = ${JSON.stringify(bridge.value.command)}\nargs = ${JSON.stringify(
      bridge.value.args,
    )}`,
)
</script>

<template>
  <section class="space-y-3">
    <div class="flex items-start justify-between gap-3">
      <h3 class="font-semibold">{{ $t('mcp.title') }}</h3>
      <UButton
        data-tour="mcp-audit"
        :label="$t('mcp.openAudit')"
        icon="i-lucide-scroll-text"
        color="neutral"
        variant="ghost"
        size="sm"
        @click="emit('audit')"
      />
    </div>
    <p class="text-sm text-muted">{{ $t('mcp.description') }}</p>
    <div v-if="bridge" class="space-y-4 text-sm">
      <UAlert
        color="warning"
        variant="subtle"
        icon="i-lucide-shield-alert"
        :title="$t('mcp.injectionTitle')"
        :description="$t('mcp.injectionNotice')"
      />
      <section class="space-y-1" data-tour="mcp-config">
        <h4 class="font-medium">Claude Desktop</h4>
        <i18n-t keypath="mcp.claudeDesktop" tag="p" class="text-muted">
          <template #file><code>claude_desktop_config.json</code></template>
        </i18n-t>
        <pre class="overflow-x-auto rounded bg-elevated p-2 text-xs select-all">{{ json }}</pre>
      </section>
      <section class="space-y-1">
        <h4 class="font-medium">Claude Code</h4>
        <pre class="overflow-x-auto rounded bg-elevated p-2 text-xs select-all">
claude mcp add colwerk -- {{ cli }}</pre>
      </section>
      <section class="space-y-1">
        <h4 class="font-medium">ChatGPT / Codex</h4>
        <i18n-t keypath="mcp.codex" tag="p" class="text-muted">
          <template #file><code>~/.codex/config.toml</code></template>
        </i18n-t>
        <pre class="overflow-x-auto rounded bg-elevated p-2 text-xs select-all">codex mcp add colwerk -- {{ cli }}</pre>
        <pre class="overflow-x-auto rounded bg-elevated p-2 text-xs select-all">{{ toml }}</pre>
      </section>
      <p class="text-muted">{{ $t('mcp.others') }}</p>
      <p class="text-muted">{{ $t('mcp.hardening') }}</p>
    </div>
  </section>
</template>
