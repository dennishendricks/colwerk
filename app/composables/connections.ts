// Connections and drivers on the client: the list, the active connection and database, save, test and connect toggles
import type { ConnectionInput, ConnectionSummary, Dialect, DriverStatus, SplitDialect } from '#core'
import { forgetSchemas } from './schema'
import { forgetTransactions, hasOpenTransaction } from './tabs'

// Client-side state. The app is a single-window SPA, so module-level reactive state is sufficient.

const drivers = ref<DriverStatus[]>([])
const connections = ref<ConnectionSummary[]>([])
const activeConnectionId = ref<string>()
/** Database selected in the sidebar; undefined = the one configured in the connection. */
const activeDatabase = ref<string>()
const connectionOf = (id?: string) => connections.value.find((c) => c.id === id)
const activeConnection = computed(() => connectionOf(activeConnectionId.value))
/** Select items of all connections. */
const connectionItems = computed(() => connections.value.map((c) => ({ label: c.name, value: c.id })))

watch(activeConnectionId, () => (activeDatabase.value = undefined))

export function useConnections() {
  async function load() {
    ;[drivers.value, connections.value] = await Promise.all([
      api<DriverStatus[]>('/api/drivers'),
      api<ConnectionSummary[]>('/api/connections'),
    ])
    activeConnectionId.value ??= connections.value[0]?.id
  }

  function driverOf(connectionId?: string): DriverStatus | undefined {
    const dialect = connectionOf(connectionId)?.dialect
    return drivers.value.find((d) => d.dialect === dialect)
  }

  /** The SQL dialect of the connection's engine; PostgreSQL's without a connection. */
  function dialectOf(connectionId?: string): SplitDialect {
    return sqlDialect(connectionOf(connectionId)?.dialect ?? 'postgres')
  }

  /** `confirmed`: closing the connection's sessions may roll back open transactions (the server refuses otherwise). */
  async function saveConnection(input: Partial<ConnectionInput>, confirmed = false) {
    const saved = await api<ConnectionSummary & { sessionsClosed: boolean }>('/api/connections', {
      method: 'POST',
      body: { ...input, confirmed },
    })
    connections.value = await api<ConnectionSummary[]>('/api/connections')
    if (saved.sessionsClosed) forgetTransactions(saved.id)
    forgetSchemas(saved.id)
    activeConnectionId.value = saved.id
    return saved
  }

  /** Selects the saved connection of a database file, or first saves one named after the file. */
  async function openDatabaseFile(path: string, dialect: 'duckdb' | 'sqlite') {
    const existing = connections.value.find((c) => c.file === path)
    if (existing) activeConnectionId.value = existing.id
    else await saveConnection({ name: path.split(/[\\/]/).pop(), dialect, file: path })
  }

  async function removeConnection(id: string) {
    await api(`/api/connections/${id}`, { method: 'DELETE' })
    connections.value = connections.value.filter((c) => c.id !== id)
    forgetSchemas(id)
    if (activeConnectionId.value === id) activeConnectionId.value = connections.value[0]?.id
  }

  /** Disconnecting closes all sessions of the connection on the server; open transactions are rolled back. */
  async function setConnected(id: string, connected: boolean) {
    await api(`/api/connections/${id}/${connected ? 'connect' : 'disconnect'}`, { method: 'POST' })
    const connection = connectionOf(id)
    if (connection) connection.disconnected = !connected
    if (connected) return
    forgetSchemas(id)
    forgetTransactions(id)
  }

  function testConnection(input: Partial<ConnectionInput>) {
    return api('/api/connections/test', { method: 'POST', body: input })
  }

  /** Downloads the driver's native library; `drivers` shows the progress meanwhile. */
  async function installDriver(dialect: Dialect) {
    let done = false
    let timer: ReturnType<typeof setTimeout> | undefined
    // The next request once the last one answered; a failed one keeps the shown progress.
    const poll = async () => {
      const status = await api<DriverStatus[]>('/api/drivers').catch(() => undefined)
      if (done) return
      if (status) drivers.value = status
      timer = setTimeout(poll, 300)
    }
    timer = setTimeout(poll, 300)
    try {
      await api(`/api/drivers/${dialect}/install`, { method: 'POST', timeout: false })
    } finally {
      done = true
      clearTimeout(timer)
      // A failure here must not hide the install's own error.
      drivers.value = await api<DriverStatus[]>('/api/drivers').catch(() => drivers.value)
    }
  }

  return {
    drivers,
    connections,
    activeConnectionId,
    activeDatabase,
    activeConnection,
    connectionOf,
    connectionItems,
    load,
    driverOf,
    dialectOf,
    saveConnection,
    openDatabaseFile,
    removeConnection,
    setConnected,
    testConnection,
    installDriver,
  }
}

// ---------------------------------------------------------------------------------------------
// Connect/disconnect of the active connection (sidebar button and application menu).

const togglingConnection = ref(false)
// Disconnecting waits for confirmation while a tab of the connection has an open transaction.
const confirmingDisconnect = ref(false)

export function useConnectionToggle() {
  const { setConnected, driverOf } = useConnections()

  // Embedded databases are locked while Colwerk has them open; disconnecting frees them for other tools.
  const canToggle = computed(
    () => !!activeConnection.value && !!driverOf(activeConnectionId.value)?.capabilities.locksDatabase,
  )

  async function toggleConnection(confirmed = false) {
    const connection = activeConnection.value
    if (!connection) return
    if (!connection.disconnected && !confirmed && hasOpenTransaction(connection.id)) {
      confirmingDisconnect.value = true
      return
    }
    confirmingDisconnect.value = false
    togglingConnection.value = true
    try {
      await setConnected(connection.id, !!connection.disconnected)
    } finally {
      togglingConnection.value = false
    }
  }

  return { canToggle, togglingConnection, confirmingDisconnect, toggleConnection }
}
