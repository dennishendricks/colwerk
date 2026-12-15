<!-- Below an opened table of the schema tree: its comment, columns, and the groups of its indexes and checks -->
<script setup lang="ts">
import type { CheckInfo, ColumnInfo, IndexInfo, TableInfo } from '#core'

defineProps<{
  table: TableInfo
  columns?: ColumnInfo[]
  indexes?: IndexInfo[]
  checks?: CheckInfo[]
  errors: { columns?: string; indexes?: string; checks?: string }
}>()

const { t, locale } = useI18n()
// Long lists of columns show SCHEMA_TREE_PAGE at a time.
const pageLimit = ref(SCHEMA_TREE_PAGE)
const open = reactive(new Set<'indexes' | 'checks'>())
const toggle = (group: 'indexes' | 'checks') => (open.has(group) ? open.delete(group) : open.add(group))

function fkTitle(c: ColumnInfo) {
  return c.references ? `${c.references.schema}.${c.references.table}.${c.references.column}` : ''
}
</script>

<template>
  <div class="motion-expand pl-9 pr-2" :data-tour="`columns-${table.name}`">
    <p v-if="errors.columns" class="py-1 text-xs text-error">{{ errors.columns }}</p>
    <p v-if="table.comment" class="py-0.5 text-xs italic text-muted">{{ table.comment }}</p>
    <div v-for="col in columns?.slice(0, pageLimit)" :key="col.name" class="flex items-center gap-1.5 py-0.5 text-xs">
      <UIcon name="i-lucide-columns-3" class="size-3.5 shrink-0 text-dimmed" />
      <span
        class="max-w-[60%] shrink-0 truncate"
        :class="col.primaryKey ? 'font-semibold' : ''"
        :title="[col.name, col.comment].filter(Boolean).join('\n')"
        >{{ col.name }}</span
      >
      <UIcon
        v-if="col.comment"
        name="i-lucide-message-square-text"
        class="size-3 shrink-0 text-dimmed"
        :title="col.comment"
      />
      <span class="min-w-0 truncate text-dimmed" :title="col.type"
        >{{ col.type }}{{ col.nullable ? '' : ' not null' }}</span
      >
      <span class="ml-auto flex shrink-0 gap-1">
        <UBadge v-if="col.primaryKey" label="PK" size="sm" color="warning" variant="subtle" />
        <UBadge
          v-if="col.references"
          size="sm"
          color="info"
          variant="subtle"
          :title="t('schema.foreignKey', { target: fkTitle(col) })"
        >
          FK → {{ col.references.table }}
        </UBadge>
        <UBadge
          v-if="col.indexes.length"
          label="IDX"
          size="sm"
          color="neutral"
          variant="subtle"
          :title="col.indexes.join(', ')"
        />
      </span>
    </div>
    <button
      v-if="(columns?.length ?? 0) > pageLimit"
      class="flex w-full items-center gap-1.5 py-0.5 text-left text-xs text-muted hover:bg-elevated"
      @click="pageLimit += SCHEMA_TREE_PAGE"
    >
      <UIcon name="i-lucide-ellipsis" class="size-3.5 shrink-0 text-dimmed" />
      {{
        t('schema.showMore', { shown: pageLimit.toLocaleString(locale), total: columns!.length.toLocaleString(locale) })
      }}
    </button>
    <p v-if="errors.indexes" class="py-1 text-xs text-error">{{ errors.indexes }}</p>
    <template v-if="indexes?.length">
      <button
        class="flex w-full items-center gap-1.5 py-0.5 text-left text-xs text-muted hover:bg-elevated"
        @click="toggle('indexes')"
      >
        <UIcon
          name="i-lucide-chevron-right"
          class="motion-chevron size-3.5 shrink-0 text-dimmed"
          :class="open.has('indexes') ? 'rotate-90' : ''"
        />
        {{ t('schema.indexes', { n: indexes.length }) }}
      </button>
      <div v-if="open.has('indexes')" class="motion-expand pl-5">
        <div v-for="index in indexes" :key="index.name" class="flex items-center gap-1.5 py-0.5 text-xs">
          <UIcon name="i-lucide-list-ordered" class="size-3.5 shrink-0 text-dimmed" />
          <span class="max-w-[60%] shrink-0 truncate" :title="index.name">{{ index.name }}</span>
          <span class="min-w-0 truncate text-dimmed" :title="index.columns.join(', ')">{{
            index.columns.join(', ')
          }}</span>
          <span class="ml-auto flex shrink-0 gap-1">
            <UBadge v-if="index.primary" label="PK" size="sm" color="warning" variant="subtle" />
            <UBadge v-else-if="index.unique" label="UNIQUE" size="sm" color="neutral" variant="subtle" />
          </span>
        </div>
      </div>
    </template>
    <p v-if="errors.checks" class="py-1 text-xs text-error">{{ errors.checks }}</p>
    <template v-if="checks?.length">
      <button
        class="flex w-full items-center gap-1.5 py-0.5 text-left text-xs text-muted hover:bg-elevated"
        @click="toggle('checks')"
      >
        <UIcon
          name="i-lucide-chevron-right"
          class="motion-chevron size-3.5 shrink-0 text-dimmed"
          :class="open.has('checks') ? 'rotate-90' : ''"
        />
        {{ t('schema.checks', { n: checks.length }) }}
      </button>
      <div v-if="open.has('checks')" class="motion-expand pl-5">
        <div v-for="check in checks" :key="check.name" class="flex items-center gap-1.5 py-0.5 text-xs">
          <UIcon :name="OBJECT_ICONS.checks" class="size-3.5 shrink-0 text-dimmed" />
          <span class="max-w-[60%] shrink-0 truncate" :title="check.name">{{ check.name }}</span>
          <span class="min-w-0 truncate text-dimmed" :title="objectDetail(check)">{{ objectDetail(check) }}</span>
        </div>
      </div>
    </template>
  </div>
</template>
