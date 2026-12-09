// Guided tours (app/tours): the ones that exist, each one's status for the user (tours.json via /api/tours) and the
// one running (TourHost.vue). The tour files are separate chunks, loaded on first use together with the states.
// On start, the most important tours not completed yet are offered as toasts (offerTours).
import type { TourStates, TourStatus } from '#core'
import { type Tour, tourCategories } from '~/utils/tour'

/** Number of tours offered as toasts on start. */
export const INTRO_TOURS = 3

const modules = import.meta.glob<Tour>('../tours/*.ts', { import: 'default' })

/** All tours, the most important first; empty until loaded. */
const tours = shallowRef<Tour[]>([])
const states = ref<TourStates>()
const running = ref<Tour>()
/** Tours whose offers a started tour removed, offered again one by one as tours end (offerNext). */
const queued: string[] = []
let loading: Promise<void> | undefined

export function useTours() {
  loading ??= Promise.all([Promise.all(Object.values(modules).map((load) => load())), api<TourStates>('/api/tours')])
    .then(([loaded, s]) => {
      tours.value = loaded.sort((a, b) => b.priority - a.priority)
      states.value = s
    })
    .catch(() => (loading = undefined))

  const toast = useToast()
  const { t } = useNuxtApp().$i18n

  const statusOf = (id: string): TourStatus => states.value?.[id] ?? 'open'
  /** The most important tours not completed yet; empty until loaded. */
  const suggested = computed(() =>
    states.value ? tours.value.filter((t) => statusOf(t.id) !== 'completed').slice(0, INTRO_TOURS) : [],
  )

  /** The tours per category (Help → Tutorials), categories in the order of `tourCategories`. */
  const groups = computed(() =>
    tourCategories
      .map((category) => ({ category, tours: tours.value.filter((t) => t.category === category) }))
      .filter((g) => g.tours.length),
  )

  async function setStatus(id: string, status: TourStatus) {
    states.value = await api<TourStates>('/api/tours', { method: 'POST', body: { id, status } })
  }

  // A running tour removes the offers; when it ends, the next one comes back (offerNext).
  function start(tour: Tour) {
    for (const { id } of toast.toasts.value) {
      if (!String(id).startsWith('tour-offer-')) continue
      const offered = String(id).slice('tour-offer-'.length)
      if (!queued.includes(offered)) queued.push(offered)
      toast.remove(id)
    }
    if (queued.includes(tour.id)) queued.splice(queued.indexOf(tour.id), 1)
    running.value = tour
  }

  /** Offers the most important tour whose offer a started tour removed, if it is not completed yet. */
  function offerNext() {
    const tour = tours.value.find((t) => queued.includes(t.id) && statusOf(t.id) !== 'completed')
    if (!tour) return
    queued.splice(queued.indexOf(tour.id), 1)
    offer(tour)
  }

  function offer(tour: Tour) {
    toast.add({
      id: `tour-offer-${tour.id}`,
      title: t(`tours.${tour.id}.title`),
      description:
        statusOf(tour.id) === 'cancelled'
          ? `${t(`tours.${tour.id}.description`)} · ${t('tours.cancelled')}`
          : t(`tours.${tour.id}.description`),
      icon: 'i-lucide-graduation-cap',
      duration: 0,
      actions: [
        {
          label: t('tours.dontShowAgain'),
          icon: 'i-lucide-eye-off',
          color: 'neutral',
          variant: 'ghost',
          // Counts as completed. The toast closes itself after the click.
          onClick: () =>
            setStatus(tour.id, 'completed').catch((e) =>
              toast.add({
                title: t('tours.failed'),
                description: errorMessage(e),
                color: 'error',
                icon: 'i-lucide-circle-alert',
              }),
            ),
        },
        { label: t('tours.start'), icon: 'i-lucide-play', onClick: () => start(tour) },
      ],
    })
  }

  /**
   * Offers each suggested tour as a toast, once, as soon as the tours are loaded. Toasts closed or hidden for good
   * are not replaced by the next tours until the next start; those a started tour removed come back (offerNext).
   */
  function offerTours() {
    watch(
      suggested,
      (offered) => {
        for (const tour of offered) offer(tour)
      },
      { once: true },
    )
  }

  return { tours, groups, running, suggested, statusOf, setStatus, start, offerNext, offerTours }
}
