// Open editor tabs per window in a file, restored on the next start
import { join } from 'node:path'
import { defaultDataDir, readJsonFile, serializer, writeAtomic } from '#core'

// Open editor tabs per window (desktop app: `main` and the windows tabs were moved to), restored on the next start.
// A file instead of localStorage: the app's origin (port) changes with every start.

interface WindowWorkspace {
  tabs: unknown[]
  activeTabId?: string
  split?: unknown
}

export interface Workspace {
  windows: Record<string, WindowWorkspace>
}

// Several windows save at the same time; each write reads the others' tabs first.
const serialized = serializer()

const file = () => join(defaultDataDir(), 'workspace.json')

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

// Before windows, the file held the tabs of the only window.
const valid = (value: unknown): value is Workspace | WindowWorkspace =>
  isObject(value) && (isObject(value.windows) || Array.isArray(value.tabs))

async function load(): Promise<Workspace> {
  const saved = await readJsonFile(file(), valid)
  if (!saved) return { windows: {} }
  return 'windows' in saved ? saved : { windows: { main: saved } }
}

export const getWorkspace = () => serialized(load)

/** Saves the window's tabs; a window other than `main` without tabs is removed. */
export const saveWindowWorkspace = (window: string, workspace: WindowWorkspace) =>
  serialized(async () => {
    const others = Object.entries((await load()).windows).filter(([label]) => label !== window)
    const windows = Object.fromEntries(
      workspace.tabs.length || window === 'main' ? [...others, [window, workspace]] : others,
    )
    await writeAtomic(file(), JSON.stringify({ windows } satisfies Workspace))
  })
