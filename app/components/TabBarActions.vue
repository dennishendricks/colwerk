<!-- The buttons at the right end of the tab bar: compare, history, MCP setup, color mode, shortcuts, settings and
     about -->
<script setup lang="ts">
// The buttons at the right end of the tab bar: compare, history, MCP setup, color mode, shortcuts, settings and about
const emit = defineEmits<{ mcp: [] }>()
const { dialogs } = useDialogs()
const { t } = useI18n()

// Toggles between the system setting and its opposite; the opposite is stored as a fixed mode (localStorage),
// so it no longer differs from the system once the system setting changes.
const colorMode = useColorMode()
const isDark = computed(() => colorMode.value === 'dark')
const colorModeLabel = computed(() =>
  colorMode.preference !== 'system' ? t('app.systemDesign') : isDark.value ? t('app.lightDesign') : t('app.darkDesign'),
)

const { groups, start } = useTours()
const tutorialItems = computed(() =>
  groups.value.map(({ category, tours }) => ({
    label: t(`tours.categories.${category}`),
    children: tours.map((tour) => ({ label: t(`tours.${tour.id}.title`), onSelect: () => start(tour) })),
  })),
)
</script>

<template>
  <UButton
    icon="i-lucide-git-compare"
    data-tour="compare"
    size="xs"
    variant="ghost"
    color="neutral"
    class="ml-auto"
    :title="t('compare.open')"
    :aria-label="t('compare.open')"
    @click="dialogs.compare = true"
  />
  <UButton
    icon="i-lucide-history"
    data-tour="history"
    size="xs"
    variant="ghost"
    color="neutral"
    :title="t('app.history')"
    :aria-label="t('app.history')"
    @click="dialogs.history = true"
  />
  <UButton
    v-if="!isDesktop"
    :icon="isDark ? 'i-lucide-moon' : 'i-lucide-sun'"
    size="xs"
    variant="ghost"
    color="neutral"
    :title="colorModeLabel"
    :aria-label="colorModeLabel"
    @click="colorMode.preference = colorMode.preference !== 'system' ? 'system' : isDark ? 'light' : 'dark'"
  />
  <UButton
    v-if="!isDesktop"
    icon="i-lucide-keyboard"
    size="xs"
    variant="ghost"
    color="neutral"
    :title="t('app.shortcuts')"
    :aria-label="t('app.shortcuts')"
    @click="dialogs.shortcuts = true"
  />
  <!-- In the desktop app it is in the application menu (Help → Tutorials). -->
  <UDropdownMenu v-if="!isDesktop" :items="tutorialItems">
    <UButton
      icon="i-lucide-graduation-cap"
      size="xs"
      variant="ghost"
      color="neutral"
      :title="t('tours.menu')"
      :aria-label="t('tours.menu')"
    />
  </UDropdownMenu>
  <UButton
    icon="i-lucide-settings"
    size="xs"
    variant="ghost"
    color="neutral"
    :title="t('app.settings')"
    :aria-label="t('app.settings')"
    @click="dialogs.settings = true"
  />
  <!-- In the desktop app it is in the application menu. -->
  <UButton
    v-if="!isDesktop"
    icon="i-lucide-info"
    size="xs"
    variant="ghost"
    color="neutral"
    :title="t('app.about')"
    :aria-label="t('app.about')"
    @click="dialogs.about = true"
  />
</template>
