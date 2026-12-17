---
title: Databases
description: Connection settings for PostgreSQL, MySQL and MariaDB, SQL Server, Oracle, SAP HANA, ClickHouse, DuckDB and SQLite in Colwerk.
sidebar:
  order: 2
---

## Server databases

PostgreSQL, MySQL/MariaDB, SQL Server, Oracle, SAP HANA and ClickHouse share these fields:

| Field          | Notes                                                                                                                 |
| -------------- | --------------------------------------------------------------------------------------------------------------------- |
| Host           | Default `127.0.0.1`.                                                                                                  |
| Port           | Defaults: PostgreSQL 5432, MySQL 3306, SQL Server 1433, Oracle 1521, SAP HANA 30015, ClickHouse 8123 (8443 with TLS). |
| Database       | Optional; the default database of the connection. Oracle: the service name; SAP HANA: the tenant database.            |
| Authentication | Shown when the engine offers more than one login.                                                                     |
| User, Password | The password can come from a [password manager](/docs/connections/passwords/).                                        |
| Use TLS        | Encrypts the connection; see [SSH tunnel and TLS](/docs/connections/ssh-tls/).                                        |

### Logins

| Login                                    | PostgreSQL | MySQL | SQL Server | Oracle | SAP HANA | ClickHouse |
| ---------------------------------------- | :--------: | :---: | :--------: | :----: | :------: | :--------: |
| User and password                        |     ✓      |   ✓   |     ✓      |   ✓    |    ✓     |     ✓      |
| Windows (NTLM)                           |            |       |     ✓      |        |          |            |
| Microsoft Entra: Azure CLI / environment |     ✓      |   ✓   |     ✓      |        |          |            |
| Microsoft Entra: browser (MFA)           |     ✓      |   ✓   |     ✓      |        |          |            |
| Microsoft Entra: service principal       |     ✓      |   ✓   |     ✓      |        |          |            |

- **Windows (NTLM)** asks for domain, user and password.
- **Entra: Azure CLI / environment** uses the sign-in of `az login`, Azure PowerShell, `azd` or the `AZURE_*`
  environment variables.
- **Entra: browser (MFA)** opens the browser to sign in when connecting. The sign-in lasts until Colwerk quits. For SQL
  Server the **Account** is optional and only suggested when signing in.
- **Entra: service principal** signs in with an app registration: tenant ID, client ID and client secret.
- For PostgreSQL and MySQL with Entra, the user is the Entra user or group as created in the database. SQL Server takes
  the user from the token.

Under **More options**, Entra logins accept a **Tenant ID** (empty: the account's default tenant) and, for the browser
login, a **Client ID** of your own app registration.

### PostgreSQL

- **Unix socket** (More options): the directory of the socket, e.g. `/var/run/postgresql`. Replaces the host.
- **Search path** (`search_path`): schemas searched for unqualified names. Empty: the server's setting.

### MySQL and MariaDB

- MySQL has no schemas below the database: the database picker selects the database, and the schema tree shows its
  tables directly.
- **Unix socket** (More options): the path to the socket, or the named pipe on Windows. Replaces host and port.

### SQL Server

You can enter the host and user the way SQL Server tools write them. On **Test** and **Save**, Colwerk splits them into
its own fields:

- `10.0.0.5\SQLERP` in **Host** becomes host `10.0.0.5` and named instance `SQLERP`.
- `CORP\jdoe` in **User** becomes user `jdoe` and domain `CORP`, and the login switches to **Windows (NTLM)**.

Under More options:

- **Named instance**, e.g. `SQLEXPRESS`: found through the SQL Server Browser (UDP 1434), replaces the port.
- **Connection attempts** (default 3): retries on transient errors, for example while Azure SQL serverless resumes.
- **Language** (`SET LANGUAGE`, e.g. `Deutsch`) and **Date format** (by language, or `dmy`, `mdy`, `ymd` …).
- **Request read-only access** (`ApplicationIntent=ReadOnly`): routes to readable replicas of an Availability Group or
  Azure SQL.
- **MultiSubnetFailover**: faster reconnects after a failover of listeners spanning several subnets.

Scripts are split into batches at `GO` (also `GO 5`), as in SQL Server Management Studio. Variables do not survive a
`GO`.

### Oracle

Colwerk connects through node-oracledb in thin mode: no Oracle Client or Instant Client is needed.

- **Service name** (the Database field), e.g. `FREEPDB1` or `ORCLPDB1`. Empty: the listener's default service.
- **Host** also takes a complete connect descriptor, `(DESCRIPTION=(ADDRESS=…)(CONNECT_DATA=…))`, which then replaces
  port and service name.
- **Use TLS** connects with `tcps`. The server certificate is checked against the system's CAs; **Don't verify
  certificate** only skips the host name check. A CA file is not supported.
- Native network encryption (`SQLNET.ENCRYPTION_SERVER`) is not supported; use TLS.

Scripts follow SQL\*Plus: `;` ends a SQL statement, a `/` on its own line ends a PL/SQL block (`begin … end;`,
`declare …`) or a `create procedure`, `function`, `package`, `trigger` or `type`. Results returned with
`DBMS_SQL.RETURN_RESULT` appear as result sets. `q'[…]'` strings are recognized.

Oracle has no `BEGIN` statement: every statement is committed on its own until `set transaction` or `savepoint` starts
a transaction, which then lasts until `commit` or `rollback`. DDL commits the open transaction, as always in Oracle.

Dates and timestamps are shown to the millisecond. `NUMBER` columns with a scale of 0 and up to 15 digits are numbers,
all other `NUMBER` values are shown exactly as text. A **read-only connection** also makes the session read-only on
Oracle 23ai; on older versions only Colwerk's check of the SQL text applies.

### SAP HANA

Colwerk connects through SAP's JavaScript client `hdb`; no SAP HANA client installation is needed.

- **Port**: the SQL port of the database, `3<instance>15` for a single database, or the port of the system database
  (`3<instance>13`) together with a **Tenant database**.
- **Use TLS**: required by SAP HANA Cloud (port 443). **CA certificate** and **Don't verify certificate** apply.

Statements end at `;`; the bodies of `create procedure`, `create function`, `create trigger` and `do begin … end`
blocks stay together. As in Oracle, statements are committed one by one until `set transaction` starts a transaction.
Stopping a running query opens a second connection and runs `ALTER SYSTEM CANCEL SESSION`, which may need the
privilege `SESSION ADMIN`.

The plan is shown without runtime statistics (no **Analyze**).

### ClickHouse

Colwerk talks to ClickHouse through its HTTP interface (port 8123, or 8443 with TLS). Database and user default to
`default`. Each tab has its own ClickHouse session, so temporary tables and `SET` options persist per tab; ClickHouse
forgets them after an hour without a query. ClickHouse has no transactions.

## File databases

### DuckDB

- **Database file**: an absolute path, chosen with **Browse …**. Empty or `:memory:` creates an in-memory database,
  shared by the connection's tabs.
- **Create a new file compatible with DuckDB 1.x** (More options): only applies when the file does not exist yet. DuckDB 1.x cannot
  open files in the format of DuckDB 2.
- **Let AI assistants (MCP) read files and URLs** (More options): see [DuckDB files](/docs/mcp/#duckdb-files).

DuckDB locks its file while it is open; **Disconnect** releases it for other programs.

### SQLite

- **Database file**: an absolute path, or `:memory:` for a temporary database shared by the connection's tabs and
  deleted with the last one.

SQLite cannot interrupt a running statement: cancelling ends the tab's session, which rolls back an open transaction
and drops temporary tables. SQLite has no decimal or timestamp types, so such values come back as stored (text or
number).

### Opening files directly

Double-click a `.duckdb`, `.sqlite` or `.sqlite3` file, drop it onto the window or open it with **File → Open …**.
Colwerk selects the existing connection to that file or creates a new one named after the file.

On macOS, the system asks once whether Colwerk may access files in folders such as Documents or Downloads. If you
declined, the schema tree shows `Operation not permitted` and macOS does not ask again: **Allow access in System
Settings** opens Privacy & Security → Files and Folders, where you turn on the folder for Colwerk.

## The DuckDB driver

Colwerk includes DuckDB's native library, compressed. At the first start after an installation or update, Colwerk
unpacks it into the [data directory](/docs/reference/data-directory/); no download is needed. DuckDB installs its
extensions for Excel, HTTP and S3 itself on first use; those of the lakehouse formats are loaded with **Load database
driver** in the connection dialog.
