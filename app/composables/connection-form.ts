// State of the connection dialog: the form, which fields the engine (its manifest's `form`) and login show, and the
// payload to save
import type { ConnectionAuth, ConnectionBody, ConnectionInput, ConnectionOption, ConnectionSummary } from '#core'

export function useConnectionForm(open: Ref<boolean>, connection: () => ConnectionSummary | undefined) {
  const { drivers } = useConnections()
  const { t } = useI18n()

  const form = reactive<Partial<ConnectionInput>>({})
  const clearPassword = ref(false)
  const clearSshSecret = ref(false)
  const clearMcpPassword = ref(false)
  const showAdvanced = ref(false)
  // Files: the sources, one per line.
  const sourcesText = ref('')

  watch(
    open,
    (isOpen) => {
      if (!isOpen) return
      const c = connection()
      clearPassword.value = false
      clearSshSecret.value = false
      clearMcpPassword.value = false
      sourcesText.value = c?.sources?.join('\n') ?? ''
      Object.assign(form, connectionFormValues(c))
      showAdvanced.value = usesAdvancedOptions(c)
    },
    { immediate: true },
  )

  const driver = computed(() => drivers.value.find((d) => d.dialect === form.dialect))
  const authItems = computed(() =>
    (driver.value?.auths ?? []).map((a) => ({ label: t(`connection.auths.${a}`), value: a })),
  )
  // Another dialect may not offer the selected login.
  watch(
    driver,
    (d) => {
      if (d && !d.auths.includes(form.auth as ConnectionAuth)) form.auth = d.auths[0]
    },
    { immediate: true },
  )
  const isEntra = computed(() => form.auth?.startsWith('entra-') ?? false)
  const target = computed(() => driver.value?.form.target)
  /** The engine offers the optional field. */
  const has = (option: ConnectionOption) => !!driver.value?.form.options?.includes(option)
  // Catalogs: the address is the catalog URL (Iceberg, Unity) or the workspace (OneLake), the database its
  // warehouse, catalog or lakehouse; they log in with a token or an Entra login, without user name.
  const catalog = computed(() => target.value === 'catalog')
  const hostField = computed(() => driver.value?.form.host ?? { label: 'host' })
  const databaseField = computed(() => driver.value?.form.database ?? { label: 'database' })
  // A host prefilled for a server is no catalog URL, workspace or S3 endpoint.
  watch(target, (to) => {
    if (to !== 'server' && form.host === '127.0.0.1') form.host = ''
    else if (to === 'server' && !form.host) form.host = '127.0.0.1'
  })
  // SQL Server takes the user from the Entra token; PostgreSQL and MySQL need the database user that belongs to it.
  const showUser = computed(
    () =>
      target.value === 'server' &&
      (!isEntra.value || !driver.value?.form.entraUserFromToken || form.auth === 'entra-interactive'),
  )
  const showPassword = computed(() =>
    (
      ['password', 'windows', 'entra-service-principal', 'token', 'oauth-client', 's3', 'gcs'] as (string | undefined)[]
    ).includes(form.auth),
  )
  const passwordLabel = computed(() =>
    form.auth === 'entra-service-principal' || form.auth === 'oauth-client'
      ? t('connection.clientSecret')
      : form.auth === 's3'
        ? t('connection.secretAccessKey')
        : form.auth === 'gcs'
          ? t('connection.hmacSecret')
          : form.auth === 'token'
            ? t('connection.token')
            : t('connection.password'),
  )
  const mcpLoginAvailable = computed(
    () => !!driver.value?.auths.length && mcpLoginAuths.includes(form.auth as ConnectionAuth),
  )
  // Catalogs have engine options only for some logins.
  const hasAdvanced = computed(
    () =>
      target.value === 'server' ||
      mcpLoginAvailable.value ||
      form.auth === 'oauth-client' ||
      form.auth === 'entra-default' ||
      form.auth === 'entra-interactive' ||
      !!driver.value?.form.options?.length,
  )

  // An empty password field keeps the stored password (sent as `undefined`), `''` removes it (also when the login needs none).
  // A reference to a password manager replaces a stored secret, which is then removed.
  function payload(): ConnectionBody {
    const passwordRef = showPassword.value ? form.passwordRef : undefined
    const password =
      passwordRef || clearPassword.value || !showPassword.value
        ? ''
        : form.password || (connection()?.hasPassword ? undefined : '')
    // Like the password: empty keeps the stored SSH secret, `''` removes it.
    const sshSecretRef = form.ssh && form.sshAuth !== 'agent' ? form.sshSecretRef : undefined
    const sshSecret =
      sshSecretRef || clearSshSecret.value || !form.ssh || form.sshAuth === 'agent'
        ? ''
        : form.sshSecret || (connection()?.hasSshSecret ? undefined : '')
    // Like the password: empty keeps the stored MCP password, `''` removes it.
    const mcpPassword =
      clearMcpPassword.value || !form.mcpLogin || !mcpLoginAvailable.value
        ? ''
        : form.mcpPassword || (connection()?.hasMcpPassword ? undefined : '')
    // The fields that exclude a tunnel are hidden with it on.
    const sources = target.value === 'sources' ? sourcesText.value.split('\n') : undefined
    return {
      ...form,
      // Set when the dialog opens (connectionFormValues).
      dialect: form.dialect!,
      password,
      passwordRef,
      sshSecret,
      sshSecretRef,
      mcpPassword,
      sources,
      ...(form.ssh && { socket: '', instanceName: '' }),
    }
  }

  return {
    form,
    clearPassword,
    clearSshSecret,
    clearMcpPassword,
    showAdvanced,
    sourcesText,
    driver,
    authItems,
    isEntra,
    has,
    catalog,
    hostField,
    databaseField,
    showUser,
    showPassword,
    passwordLabel,
    mcpLoginAvailable,
    hasAdvanced,
    payload,
  }
}
