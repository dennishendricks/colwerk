---
title: Data directory and settings
description: Where Colwerk stores connections, tabs, history and logs, and the environment variables it reads.
sidebar:
  order: 3
---

## Location

| System  | Data directory                                             |
| ------- | ---------------------------------------------------------- |
| macOS   | `~/Library/Application Support/colwerk`                    |
| Windows | `%APPDATA%\colwerk`                                        |
| Linux   | `$XDG_CONFIG_HOME/colwerk`, by default `~/.config/colwerk` |

## Contents

| File or folder            | Content                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------- |
| `connections.json`        | Connections; passwords and other secrets encrypted.                                         |
| `workspace.json`          | Open tabs per window, restored on the next start.                                           |
| `settings.json`           | The options of the [settings dialog](#settings).                                            |
| `history.json`            | The last queries, [50 by default](/docs/editor/tabs/#query-history).                        |
| `snippets.json`           | The saved SQL snippets.                                                                     |
| `tours.json`              | Which [tutorials](/docs/start/first-steps/#tutorials) you have completed or cancelled.      |
| `mcp-audit.jsonl`         | The [MCP audit log](/docs/mcp/audit-log/); `mcp-audit-settings.json` its retention.         |
| `instance.json`           | Port and process of the running app, for the MCP bridge; removed on exit.                   |
| `open.html`               | Only without the desktop app: opens the app with its token in the browser; removed on exit. |
| `drivers/`                | DuckDB's library, unpacked from the app at the first start of a version.                    |
| `logs/`                   | Logs of the desktop app (5 MB each, the last three are kept).                               |
| `part-files/`             | Temporary files of running exports; the next start removes those a crash left behind.       |
| `secret.key`, `mcp-token` | Only without a usable keychain: the encryption key and the MCP token.                       |

Files with secrets are readable only by your user. DuckDB keeps its extensions in its own folder, `~/.duckdb/extensions`.

If `workspace.json`, `history.json`, `snippets.json`, `settings.json` or `tours.json` cannot be read, Colwerk renames it
to `<name>.corrupt-<time>` and starts with an empty one (for the settings: the defaults). To get the content back,
repair the renamed file, quit Colwerk and give it its old name again. A damaged `connections.json` is never replaced: Colwerk shows an error with its path until you repair or
remove the file.

Colwerk creates no new encryption key while `connections.json` holds encrypted secrets. If the key is not available
(the keychain is locked or not running, `secret.key` is missing), connecting or saving a password shows an error. Make
the keychain available and try again. If the key is lost, delete the connections with stored secrets and add them again.

Only one Colwerk runs per data directory: if the desktop app runs, `colwerk-server` started in a terminal ends with a
message, and the other way round. Otherwise both would overwrite each other's connections, tabs and history. Quit the
other one, or start the second one with its own `COLWERK_DATA_DIR`. An `instance.json` left behind by a crash or power
cut does not block the next start once the computer has restarted.

## Move to another computer

**File → Export Settings …** saves your setup as one file (`colwerk-settings.json`): the connections with all their
settings (trust settings, SSH host keys, MCP and masking included), the [settings](#settings), the query history and
the snippets. Clear the parts you do not want to take along.

Passwords, SSH passwords and key passphrases and MCP login passwords are only included if you enter a passphrase. They
are then encrypted with a key derived from it (scrypt, AES-256-GCM); without a passphrase the file holds no secrets.
Keep the passphrase: Colwerk cannot recover it.

**File → Import Settings …** on the other computer reads the file and shows a preview of its parts and connections:

- **New**: not on this computer yet; selected, so it is added.
- **Unchanged**: a connection with the same settings exists already.
- **Differs**: a connection with the same id, or the same server, user and database, has other settings. Select it to
  replace the existing connection, otherwise it stays as it is.

The imported settings replace the current ones; the history and the snippets are merged with the existing ones (a
snippet with the same name replaces the existing one). If the file holds passwords, the preview asks for the
passphrase; leave it empty to import the connections without them. Imported passwords are stored with the key of this
computer. Replacing a connection closes its sessions, so Colwerk refuses while a tab of it has a transaction open.

Copying the data directory works too, but stored passwords cannot be decrypted on the other computer: their key stays
in the old computer's keychain. On the other computer, delete the connections with stored passwords and add them again.

To share connections with a team instead, use the [connection export](/docs/connections/import/#share-connections),
which leaves out secrets and trust settings.

## Settings

**Settings** (gear icon in the tab bar; in the desktop app **Colwerk → Settings …**) holds the options that apply
everywhere. The [command palette](/docs/editor/tabs/#command-palette) opens it at a section by its name. Each change is
saved at once in `settings.json`.

| Section     | Content                                                                                                                                                                                                                                                                                      |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| General     | Row limit and timeout of new tabs, the editor's [checks](/docs/editor/#checks), [notifications](/docs/editor/running-queries/#notifications) of finished queries and exports, the [colors](#colors) and how many queries the [history](/docs/editor/tabs/#query-history) keeps (10 to 1000). |
| Display     | How the [result grid](/docs/data/result-grid/#display-settings) shows dates, time zones, numbers, NULL and rows.                                                                                                                                                                             |
| CSV         | Separator, encoding, quoting and escaping of [CSV exports](/docs/data/export/#csv-settings).                                                                                                                                                                                                 |
| Format SQL  | How [Format](/docs/editor/#format-settings) writes SQL.                                                                                                                                                                                                                                      |
| PII masking | The [patterns](/docs/data/masking/#patterns) of the columns to mask.                                                                                                                                                                                                                         |
| MCP         | The configuration of [MCP clients](/docs/mcp/) and the button to the audit log.                                                                                                                                                                                                              |

Other settings live where they apply:

- **Per connection**: color, read-only and the [guard rails](/docs/connections/#guard-rails).
- **Per tab**: row limit, timeout and variables.
- **View menu**: language, appearance and font size.

### Colors

Six colors, each a palette, apply to the light and the dark design alike: Colwerk takes darker shades on light
backgrounds and lighter ones on dark backgrounds, so text stays readable in both.

| Color                      | Used for                             |
| -------------------------- | ------------------------------------ |
| Accent                     | Buttons, links, selection            |
| Grays                      | Backgrounds, text, borders, comments |
| SQL keywords               | `SELECT`, `FROM`, `WHERE` …          |
| Strings                    | `'text'`                             |
| Numbers, booleans and NULL | `42`, `TRUE`, `NULL`                 |
| Data types                 | `INTEGER`, `VARCHAR` …               |

**Reset colors** goes back to Colwerk's own colors.

## Environment variables

| Variable               | Effect                                                                  |
| ---------------------- | ----------------------------------------------------------------------- |
| `COLWERK_DATA_DIR`     | Use another data directory.                                             |
| `COLWERK_KEYCHAIN=off` | Keep the encryption key and MCP token in files instead of the keychain. |
| `COLWERK_MCP_TOKEN`    | Use this MCP token instead of the stored one.                           |

Colwerk also passes on variables that other tools read: `SSH_AUTH_SOCK` for the SSH agent, `AZURE_*` for Entra logins,
and `OP_SERVICE_ACCOUNT_TOKEN`, `BW_SESSION` and `BWS_ACCESS_TOKEN` for password managers.

## Diagnostics

**Help → Export Diagnostics …** saves a text file with the Colwerk version, the system, the state of the server and the
logs, for a bug report. The logs contain no tokens or passwords, but may contain SQL and error messages from your
databases: look through the file before you share it.
