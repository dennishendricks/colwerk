// Types of the parts of the SAP HANA client `hdb` that core/drivers/hana.ts uses (the package ships none)
declare module 'hdb' {
  import type { Readable } from 'node:stream'

  export interface ClientOptions {
    host?: string
    port?: number
    user?: string
    password?: string
    /** Tenant database, reached through the port of the system database. */
    databaseName?: string
    useTLS?: boolean
    ca?: (string | Buffer)[]
    rejectUnauthorized?: boolean
    servername?: string
  }

  export interface ColumnMetadata {
    columnDisplayName: string
    dataType: number
  }

  export interface Lob {
    read(cb: (err: Error | null, data: Buffer) => void): void
  }

  export interface ResultSet {
    metadata: ColumnMetadata[]
    /** Emits arrays of rows (each row an array with `rowsAsArray`, otherwise an object keyed by column name). */
    createArrayStream(): Readable
    close(cb?: (err: Error | null) => void): void
  }

  export interface Client {
    connect(cb: (err: Error | null) => void): void
    on(event: 'error', listener: (err: Error) => void): this
    exec(sql: string, cb: (err: Error | null, ...results: unknown[]) => void): void
    /** `rowsAsArray`: result set rows as arrays instead of objects keyed by column name. */
    execute(
      sql: string,
      options: { rowsAsArray?: boolean },
      cb: (err: Error | null, ...results: unknown[]) => void,
    ): void
    setAutoCommit(autoCommit: boolean): void
    end(): void
    readyState: string
  }

  export function createClient(options: ClientOptions): Client
  /** iconv-lite, which hdb uses to decode CESU-8. */
  export const iconv: { decode(buffer: Buffer, encoding: string): string }
  const hdb: { createClient: typeof createClient; iconv: typeof iconv }
  export default hdb
}
