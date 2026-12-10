import { test } from 'bun:test'
import { assertEquals, assertRejects } from './assert.ts'
import { ENTRA_SCOPE, entraToken } from '../core/drivers/entra.ts'
import { withoutLogin } from '../core/mcp/login.ts'
import { AppError, type ConnectionConfig } from '../core/types/index.ts'

test('entra: without a login, MCP requests get an error instead of a browser window', async () => {
  const config: ConnectionConfig = {
    id: 'e',
    name: 'e',
    dialect: 'mssql',
    host: 'example.database.windows.net',
    auth: 'entra-interactive',
  }
  const e = await assertRejects(() => withoutLogin(() => entraToken(config, ENTRA_SCOPE.mssql)), AppError)
  assertEquals(e.key, 'entraLoginRequired')
})
