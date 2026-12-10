// Progress of the guided tours in `tours.json` in the data directory (see core/data/tours.ts)
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  defaultDataDir,
  parseTourStates,
  serializer,
  type TourStates,
  type TourStatus,
  withTourStatus,
  writeAtomic,
} from '#core'

const file = () => join(defaultDataDir(), 'tours.json')
// Read and write of one change run before the next one reads: two tours ending at once both stay recorded.
const serialized = serializer()

export async function getTourStates(): Promise<TourStates> {
  try {
    return parseTourStates(JSON.parse(await readFile(file(), 'utf8')))
  } catch (e) {
    // A missing or broken file means all tours are open.
    if ((e as { code?: string }).code === 'ENOENT' || e instanceof SyntaxError) return {}
    throw e
  }
}

/** Sets the status of one tour; returns the states of all tours. */
export const setTourStatus = (id: string, status: TourStatus): Promise<TourStates> =>
  serialized(async () => {
    const states = withTourStatus(await getTourStates(), id, status)
    await writeAtomic(file(), JSON.stringify(states, null, 2))
    return states
  })
