<!-- Input of a date, time or timestamp: the value as text, with pickers for its date and time below -->
<script setup lang="ts">
// Input of a date, time or timestamp: the value as text, with pickers for its date and time below
import { type CalendarDate, parseDate, parseTime, type Time } from '@internationalized/date'
import type { TemporalKind } from '~/utils/temporal-edit'

const props = defineProps<{ kind: TemporalKind; label: string }>()
/** ISO 8601, or any other text the database understands: the pickers are empty then. */
const text = defineModel<string>({ required: true })
const emit = defineEmits<{ submit: [] }>()
const { t, locale } = useI18n()

/** `parse(value)`, undefined for a missing or impossible one (Feb 30). */
function parsed<T>(parse: (value: string) => T, value?: string): T | undefined {
  try {
    return value ? parse(value) : undefined
  } catch {
    return undefined
  }
}
const parts = computed(() => temporalParts(text.value))
// Clearing a segment of a picker reports no value: the text stays, so nothing is lost by accident.
const date = computed({
  get: () => parsed(parseDate, parts.value?.date),
  set: (value?: CalendarDate) => {
    if (value) text.value = withPart(text.value, props.kind, { date: value.toString() })
  },
})
const time = computed({
  get: () => parsed(parseTime, parts.value?.time),
  set: (value?: Time) => {
    if (value) text.value = withPart(text.value, props.kind, { time: value.toString().slice(0, 8) })
  },
})

const placeholder = computed(
  () =>
    ({ date: 'YYYY-MM-DD', time: 'hh:mm:ss', timestamp: 'YYYY-MM-DDThh:mm:ss', timestamptz: 'YYYY-MM-DDThh:mm:ssZ' })[
      props.kind
    ],
)
const calendarOpen = ref(false)
</script>

<template>
  <div class="flex flex-col gap-2">
    <UInput v-model="text" :placeholder="placeholder" :aria-label="label" size="xs" autofocus />
    <div class="flex items-center gap-2">
      <UFieldGroup v-if="kind !== 'time'" size="xs" class="flex-1">
        <UInputDate
          v-model="date"
          :locale="locale"
          :aria-label="t('grid.date')"
          class="flex-1"
          @keydown.enter.prevent="emit('submit')"
        />
        <UPopover v-model:open="calendarOpen">
          <UButton
            icon="i-lucide-calendar"
            color="neutral"
            variant="outline"
            :title="t('grid.openCalendar')"
            :aria-label="t('grid.openCalendar')"
          />
          <template #content>
            <UCalendar
              v-model="date"
              :locale="locale"
              size="sm"
              class="p-2"
              @update:model-value="calendarOpen = false"
            />
          </template>
        </UPopover>
      </UFieldGroup>
      <!-- Without a date there is no timestamp yet. -->
      <UInputTime
        v-if="kind !== 'date'"
        v-model="time"
        :locale="locale"
        :hour-cycle="24"
        granularity="second"
        :disabled="kind !== 'time' && !date"
        :aria-label="t('grid.time')"
        size="xs"
        @keydown.enter.prevent="emit('submit')"
      />
    </div>
  </div>
</template>
