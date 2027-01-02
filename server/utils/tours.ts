// Progress of the guided tours in `tours.json` in the data directory (see core/data/tours.ts)
import { join } from 'node:path'
import {
  defaultDataDir,
  parseTourStates,
  readJsonFile,
  serializer,
  type TourStates,
  type TourStatus,
  withTourStatus,
  writeAtomic,
} from '#core'

const file = () => join(defaultDataDir(), 'tours.json')
// Read and write of one change run before the next one reads: two tours ending at once both stay recorded.
const serialized = serializer()

const isObject = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

// A missing or damaged file means all tours are open; a damaged one is moved aside instead of overwritten.
const load = async () => parseTourStates(await readJsonFile(file(), isObject))

export const getTourStates = () => serialized(load)

/** Sets the status of one tour; returns the states of all tours. */
export const setTourStatus = (id: string, status: TourStatus): Promise<TourStates> =>
  serialized(async () => {
    const states = withTourStatus(await load(), id, status)
    await writeAtomic(file(), JSON.stringify(states, null, 2))
    return states
  })
