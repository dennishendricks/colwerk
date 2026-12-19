---
title: Import connections
description: Take over connections from DBeaver, Beekeeper Studio, Azure Data Studio, .pgpass and dbt profiles.yml, and share connections with your team.
sidebar:
  order: 7
---

Open **Import** in the connection list, **File → Import Connections …** or **Import connections** on the empty start
screen. Colwerk only reads the other tools' files; it changes nothing there.

Each source shows the file found at its default location. **Show connections** reads it, **Choose file …** reads
another file.

| Source            | Default location                                                                   |
| ----------------- | ---------------------------------------------------------------------------------- |
| DBeaver           | `DBeaverData/workspace6/General/.dbeaver/data-sources.json` in the app data folder |
| Beekeeper Studio  | `beekeeper-studio/app.db` in the app data folder (also Snap and Flatpak)           |
| Azure Data Studio | `azuredatastudio/User/settings.json` in the app data folder                        |
| .pgpass           | `$PGPASSFILE`, else `~/.pgpass` (Windows: `%APPDATA%\postgresql\pgpass.conf`)      |
| dbt               | `$DBT_PROFILES_DIR/profiles.yml`, else `~/.dbt/profiles.yml`                       |
| Colwerk export    | none, choose the file (see [Share connections](#share-connections))                |

The app data folder is `~/Library/Application Support` on macOS, `%APPDATA%` on Windows and `~/.config` (or
`~/.local/share` for DBeaver) on Linux.

## What is imported

- **DBeaver**: PostgreSQL, MySQL, SQL Server, ClickHouse, SQLite and DuckDB connections with folder, host, port,
  database, user and password (decrypted with DBeaver's built-in key). Windows and Azure logins, SSH tunnels (without
  jump hosts) and TLS. Connections of type "prod" become red with **Confirm writing statements** on.
- **Beekeeper Studio**: PostgreSQL, MySQL/MariaDB, SQL Server, SQLite, DuckDB and ClickHouse with folders, socket, TLS
  settings, SSH tunnels (without bastion hosts), color and passwords. Beekeeper's read-only mode becomes **Confirm
  writing statements**.
- **Azure Data Studio**: SQL Server and PostgreSQL connections with instance, encryption, application intent, failover
  and retry settings, and connection groups as folders. Azure Data Studio keeps passwords in the system's credential
  store, so the preview asks for them.
- **.pgpass**: every line becomes a PostgreSQL connection named `user@host:port/db`. Lines with a `*` host are skipped.
- **dbt**: every output of a profile becomes a connection named "profile (output)" (postgres, sqlserver, fabric, mysql,
  mariadb, clickhouse, duckdb). Values from `env_var()` are not filled in but marked, so you can enter them afterwards.
- **Colwerk export**: the settings of the exported connections, except those that concern trust (see below).

Client certificates are not imported. A SQL Server connection with **Trust Server Certificate** but without encryption
turned on (Beekeeper Studio, Azure Data Studio) is imported with **Use TLS** and **Don't verify certificate**: the
setting only has an effect when the server enforces encryption, and in Colwerk it requires TLS.

## Preview

The preview lists every connection with its target and notes, for example settings that were not taken over. Those
that cannot be imported are listed with the reason. Connections that already exist in Colwerk (same engine and file,
or same host, port, database and user) are marked and cannot be selected. Where a password is missing, the preview
offers a field for it; leave it empty to store none.

**Import** saves the selected connections. Their passwords are stored encrypted like all others.

## Share connections

To move your own setup to another computer, passwords included, use
[Export Settings](/docs/reference/data-directory/#move-to-another-computer) instead.

**File → Export Connections …** or the share button in the connection list saves connections as a JSON file
(`colwerk-connections.json`) that a team can pass around or keep in a repository. All connections are selected; clear
those you do not want to share.

The file holds every setting of a connection (engine, folder, host, port, database, user, file paths, TLS, SSH, color,
guard rails, masking) but no secrets: passwords, SSH passwords and key passphrases and MCP login passwords are left
out, and so is the SSH host key Colwerk recorded on the first connect. References to a password manager (1Password,
Bitwarden, Bitwarden Secrets Manager, KeePassXC) stay in the file: they name the secret but do not contain it, so each team member reads it with
their own access.

To import the file, choose **Choose file …** at **Colwerk export** in the import dialog. The preview works as for the
other sources: existing connections are marked, and missing passwords can be entered right away.

A shared file must not decide how much this machine trusts a server, so the import drops these settings and lists
them in the preview: the SSH host key, **Don't verify certificate**, and all MCP and masking settings (MCP login,
access, sandbox, masked and unmasked columns). Set them again in the connection dialog if needed. References to a
password manager are shown in the preview and imported only if you tick each one: Colwerk sends the secret it reads
to the connection's server, so confirm only references you know. Paths in the file
(DuckDB and SQLite files, CA certificates, SSH keys) must exist on the importing machine.
