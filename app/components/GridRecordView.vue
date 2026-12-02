<!-- Slideover with one row of the result grid as a form, with previous and next row -->
<script setup lang="ts">
// Slideover with one row of the result grid as a form (column | value), previous/next row; editable values open the
// grid's cell editor through `edit`.
import type { ResultColumn } from '#core'
import type { EditValue } from '~/utils/table-edit'

defineProps<{ columns: ResultColumn[]; record?: { count: number; values: EditValue[]; editable: boolean[] } }>()
const emit = defineEmits<{ edit: [col: number, anchor: Element] }>()
// Position of the row in the grid's sorted and filtered rows; undefined while closed.
const position = defineModel<number>('position')
const { t, locale } = useI18n()
</script>

<template>
  <USlideover
    :open="position !== undefined && !!record"
    :title="
      t('grid.record', {
        n: ((position ?? 0) + 1).toLocaleString(locale),
        count: (record?.count ?? 0).toLocaleString(locale),
      })
    "
    @update:open="(open) => open || (position = undefined)"
  >
    <template #actions>
      <UButton
        icon="i-lucide-chevron-up"
        color="neutral"
        variant="ghost"
        :disabled="!position"
        :title="t('grid.previousRow')"
        :aria-label="t('grid.previousRow')"
        @click="position!--"
      />
      <UButton
        icon="i-lucide-chevron-down"
        color="neutral"
        variant="ghost"
        :disabled="position! + 1 >= (record?.count ?? 0)"
        :title="t('grid.nextRow')"
        :aria-label="t('grid.nextRow')"
        @click="position!++"
      />
    </template>
    <template #body>
      <dl v-if="record" class="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-x-3 gap-y-1 font-mono text-xs">
        <template v-for="(column, col) in columns" :key="col">
          <dt class="truncate py-1" :title="column.type">
            {{ column.name }} <span class="text-dimmed">{{ column.type }}</span>
          </dt>
          <dd>
            <component
              :is="record.editable[col] ? 'button' : 'div'"
              :type="record.editable[col] ? 'button' : undefined"
              :title="record.editable[col] ? t('grid.editValue') : undefined"
              class="w-full rounded px-1 py-1 text-left whitespace-pre-wrap wrap-anywhere"
              :class="record.editable[col] && 'cursor-pointer hover:bg-elevated'"
              @click="(e: MouseEvent) => record!.editable[col] && emit('edit', col, e.currentTarget as Element)"
            >
              <span v-if="'default' in record.values[col]!" class="italic text-dimmed">DEFAULT</span>
              <span v-else-if="record.values[col]!.value === null" class="italic text-dimmed">NULL</span>
              <template v-else>{{ detailText(record.values[col]!.value) }}</template>
            </component>
          </dd>
        </template>
      </dl>
    </template>
  </USlideover>
</template>
