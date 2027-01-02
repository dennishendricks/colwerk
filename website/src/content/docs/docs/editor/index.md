---
title: The editor
description: Autocomplete, checks with quick fixes, hover info, formatting, multiple cursors and search in Colwerk's SQL editor.
sidebar:
  order: 1
---

Each tab has a SQL editor with syntax highlighting in the dialect of its connection, line numbers, bracket matching and
automatic indentation.

## Autocomplete

Suggestions appear while you type; :kbd[ctrl+Space] opens them. Colwerk knows:

- **tables and columns** of the connection. Without a qualifier it suggests the columns of the tables in the query;
  after `schema.` the tables of that schema. Tables and columns not loaded yet load when they are suggested.
- **aliases**: after `o.` it suggests the columns of the table, CTE or subquery named `o`.
- **joins along foreign keys**: after `JOIN` it suggests the tables linked to those already in the query, in either
  direction, with the complete `ON` clause and an alias, e.g. `order_items oi on oi.order_id = o.id`.
- **functions** of the engine with their signature, and user-defined functions. They are inserted with the cursor
  between the parentheses.

There are no suggestions inside strings and comments.

## Checks

Colwerk underlines likely mistakes shortly after you stop typing:

- **Unknown names**: "Unknown table …", "… has no column …" (PostgreSQL, MySQL, SQL Server and SQLite), and
  ambiguous columns that exist in several tables of the query (all engines). Only schemas whose tables are loaded are
  checked; temporary tables and tables created in the same script are known.
- **UPDATE or DELETE without WHERE**: "… without WHERE affects all rows".

A warning sign in the gutter marks each line with a warning. Hover over the underlined text to read the warning and
apply a quick fix where one exists:

- **Replace with …** for an unknown table or column with a similarly named one, e.g. `ordrs` → `orders`.
- **Write …** for an ambiguous column, qualified with the alias of each table that has it, e.g. `o.id`.
- **Add WHERE** for an UPDATE or DELETE without WHERE; the cursor lands after the new `WHERE`.

:kbd[meta+shift+M] lists all warnings of the tab, F8 jumps to the next one.

Both checks can be turned off in the menu next to the **Run** button ("Check table and column names", "Warn on
UPDATE/DELETE without WHERE") or under **Settings → General**. The setting applies to all tabs.

When the database reports an error with a position, Colwerk marks the place in the editor and moves the cursor there.

## Hover info

Rest the pointer on a name to see what it refers to:

- a **table** or its alias: the schema, the table comment and the columns with their types (primary key columns in
  bold);
- a **column**: its table, type, `NOT NULL`, primary key, the column it references and its comment. An ambiguous
  column shows every table that has it;
- a **CTE** or subquery: its columns.

Turn it off with **Show tables and columns under the pointer** under **Settings → General**.

## Highlighting

Selecting a word highlights its other occurrences in the tab (**Highlight other occurrences of the selected word**).
**Show whitespace** makes spaces and tabs visible as dots and arrows, either all of them or only those at line ends;
it is off by default. Invisible characters such as zero-width spaces or control characters, which pasted SQL sometimes
carries, always show as a placeholder. All of these are under **Settings → General**.

## Long lines and indentation

**Wrap long lines** under **Settings → General** continues long lines on the next row instead of scrolling sideways,
which helps with long `INSERT … VALUES` lines and generated SQL. It is off by default.

:kbd[Tab] and the automatic indentation insert the **Indentation** of the [format settings](#format-settings), so typed
and formatted SQL line up.

## Formatting

**Format** in the toolbar or :kbd[meta+shift+F] formats the whole query in the connection's dialect, one clause per line. :kbd[meta+Z] undoes it.
[Variables](/docs/editor/running-queries/#variables) such as `${from}` stay as they are.

A script is formatted statement by statement, with a blank line between statements that end in `;`. Other text between
statements, such as `DELIMITER`, `GO` and `/` lines, stays as written. These stay unchanged too, and a message says how
many were left unformatted:

- routines and triggers (`CREATE PROCEDURE`, `CREATE FUNCTION`, `CREATE TRIGGER`, PL/SQL units);
- procedural blocks such as `BEGIN … END`, `DO` and `IF … ELSE`;
- statements the formatter cannot parse.

In a `MERGE`, every `WHEN … THEN` branch starts on its own line, with its action indented below it.

### Format settings

Open **Settings** (gear icon in the tab bar; in the desktop app **Colwerk → Settings …**) to choose how SQL is
formatted. The choice is kept in `settings.json` in the [data directory](/docs/reference/data-directory/) and also
applies to the SQL the [schema tree](/docs/data/schema-tree/) generates; the indentation also applies while typing.

| Setting            | Options                                                               | Default           |
| ------------------ | --------------------------------------------------------------------- | ----------------- |
| Keywords           | Unchanged, upper case, lower case                                     | Unchanged         |
| Functions          | Unchanged, upper case, lower case                                     | Unchanged         |
| Data types         | Unchanged, upper case, lower case                                     | Unchanged         |
| Identifiers        | Unchanged, upper case, lower case                                     | Unchanged         |
| Indentation        | 4 spaces, 2 spaces, tab                                               | 4 spaces          |
| Commas in lists    | At the line start (`,b`) or at the line end (`a,`)                    | At the line start |
| AND / OR           | At the line start or at the line end                                  | At the line start |
| Expression width   | Parenthesized expressions up to this many characters stay on one line | 200               |
| Write `<>` as `!=` | On or off                                                             | On                |

Identifiers in quotes (`"MyColumn"`, `[MyColumn]`) keep their case. Unquoted identifiers are case-sensitive in
ClickHouse, so changing their case there changes what the query refers to.

## SQL from the schema

The [schema tree](/docs/data/schema-tree/) writes SQL for you: double-click a table to query all its columns, or
right-click it for **Generate SQL** with `SELECT`, `INSERT`, `UPDATE` and `DELETE` templates. The templates use the
placeholder style of the engine (`$1`, `?`, `@p1`, `{p1:String}`), and `UPDATE` and `DELETE` match on the primary key.

## Snippets

Save SQL you need again as a snippet: select it (or nothing, for the whole tab) and choose **Query → Save as
Snippet …**. Give it a name and optionally a description. **Only for** limits it to the SQL of the current
engine; without it the snippet is offered on every connection.

Insert a snippet at the cursor in one of three ways: type its name and pick it from the autocomplete, find it in the
command palette (:kbd[meta+P]), or open **Query → Snippets …**. The snippets dialog also edits and deletes them.

A snippet may contain [variables](/docs/editor/running-queries/#variables) such as `${tenant_id}`: they stay in the
inserted SQL and are asked for when it runs, like any other.

To share snippets with a team, **Export** them in the snippets dialog to a JSON file and **Import** that file
elsewhere. An imported snippet replaces one with the same name and engine; the others are added.

## Code folding

Long queries fold in the gutter next to the line numbers: click the arrow of a line to hide the block that starts there
and click the placeholder (…) to show it again. Blocks are CTEs and subqueries (anything in parentheses over several
lines), `BEGIN … END` and `CASE … END` blocks, comments over several lines and whole statements.

| Keys                    | Action                         |
| ----------------------- | ------------------------------ |
| :kbd[meta+alt+\[]       | Fold the block at the cursor   |
| :kbd[meta+alt+\]]       | Unfold the block at the cursor |
| :kbd[meta+alt+shift+\[] | Fold all blocks                |
| :kbd[meta+alt+shift+\]] | Unfold all blocks              |

## Multiple cursors and selection

| Keys                                | Action                       |
| ----------------------------------- | ---------------------------- |
| :kbd[meta+alt+↑] / :kbd[meta+alt+↓] | Add a cursor above / below   |
| :kbd[meta+D]                        | Select the next occurrence   |
| :kbd[meta+shift+L]                  | Select all occurrences       |
| :kbd[alt+drag]                      | Block selection across lines |
| Esc                                 | Back to a single cursor      |

## Search and replace

:kbd[meta+F] opens search and replace with options for case, regular expressions and whole words. F3 or :kbd[meta+G] jumps to the next
match (with :kbd[shift] to the previous one), :kbd[meta+alt+G] goes to a line.

More editing keys (comment lines, move lines, indent) are in the [shortcut reference](/docs/reference/shortcuts/).
