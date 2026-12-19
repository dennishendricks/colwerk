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
| `tours.json`              | Which [tutorials](/docs/start/first-steps/#tutorials) you have completed or cancelled.      |
| `mcp-audit.jsonl`         | The [MCP audit log](/docs/mcp/audit-log/); `mcp-audit-settings.json` its retention.         |
| `instance.json`           | Port and process of the running app, for the MCP bridge; removed on exit.                   |
| `open.html`               | Only without the desktop app: opens the app with its token in the browser; removed on exit. |
| `drivers/`                | DuckDB's library, unpacked from the app at the first start of a version.                    |
| `logs/`                   | Logs of the desktop app (5 MB each, the last three are kept).                               |
| `part-files/`             | Temporary files of running exports; the next start removes those a crash left behind.       |
| `secret.key`, `mcp-token` | Only without a usable keychain: the encryption key and the MCP token.                       |

Files with secrets are readable only by your user. DuckDB keeps its extensions in its own folder, `~/.duckdb/extensions`.

If `workspace.json` or `history.json` cannot be read, Colwerk renames it to `<name>.corrupt-<time>` and starts with an
empty one. A damaged `connections.json` is never replaced: Colwerk shows an error with its path until you repair or
remove the file.

Only one Colwerk runs per data directory: if the desktop app runs, `colwerk-server` started in a terminal ends with a
message, and the other way round. Otherwise both would overwrite each other's connections, tabs and history. Quit the
other one, or start the second one with its own `COLWERK_DATA_DIR`.

To move Colwerk to another computer, copy the data directory. Stored passwords cannot be decrypted there, because their
key stays in the old computer's keychain; enter them again.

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
