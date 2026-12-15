---
title: Schema tree
description: Browse schemas, tables, columns, keys, indexes, functions, sequences, triggers and types in Colwerk's schema tree, and generate SQL from it.
sidebar:
  order: 1
---

The schema tree in the sidebar shows the selected connection and database. It follows the active tab: switching tabs,
or changing a tab's connection in its toolbar, selects that tab's connection and database in the sidebar. Picking
another connection or database in the sidebar leaves the tab as it is. The tree loads on demand: a schema's tables load
when you open it, a table's columns when you open the table. Long lists show 500 tables or columns at first; **Show
more** below them adds the next 500, and the search finds the others too. Loading runs one request after the other per
connection; one that takes longer than 2 minutes (for example while an open `ALTER TABLE` holds a lock) is cancelled,
so the next ones are not held up.

## What it shows

- **Schemas**, without system schemas (`pg_*`, `information_schema`, `mysql`, `sys`, `performance_schema`, ClickHouse
  `system`). MySQL shows the tables of the database directly.
- **Tables, views and materialized views** with their approximate row count from statistics (no `COUNT(*)`), and a
  **PART** badge for partitioned tables. The tooltip shows comment, partitioning and clustering. Materialized views
  (PostgreSQL, Oracle, ClickHouse) have their own icon and are queried like views.
- **Columns** with type and `not null`; primary key columns in bold. Badges mark the primary key (**PK**), foreign keys
  (**FK →** target table) and indexed columns (**IDX**).
- **Indexes** of a table with their columns, primary and unique indexes marked.
- **Checks** of a table: check constraints with their expression.
- **Functions** and procedures of a schema.
- **Sequences**, **Triggers** (with table, timing and events) and **Types** of a schema: enums with their labels, other
  user-defined types (domains, composite and alias types) with a short definition.

Groups appear only where the engine has the objects and the schema or table contains some:

| Engine          | Sequences | Triggers | Types | Checks |
| --------------- | :-------: | :------: | :---: | :----: |
| PostgreSQL      |    yes    |   yes    |  yes  |  yes   |
| Oracle          |    yes    |   yes    |       |  yes   |
| SQL Server      |    yes    |   yes    |  yes  |  yes   |
| MySQL / MariaDB |  MariaDB  |   yes    |       |  yes   |
| DuckDB          |    yes    |          |  yes  |  yes   |
| SQLite          |           |   yes    |       |        |

**Reload** in the header clears the cache. :kbd[meta+F] in the tree searches the objects that are loaded so far and opens the
branches with hits.

## Double-click

Double-clicking a table writes a `SELECT` of all its columns and runs it in a new tab, like **Query in new tab**.

## Context menu

Right-click a table or view:

- **Query**, **Query in new tab**, **Count rows**
- **Column statistics** (tables and materialized views): see [Column statistics](/docs/data/statistics/)
- **Generate SQL**: `SELECT`, `INSERT`, `UPDATE` and `DELETE` templates in a new tab, not run. Views and read-only
  connections offer `SELECT` only. `SELECT` has `limit 100` (SQL Server `top 100`, Oracle `fetch first 100 rows only`); parameters use the
  engine's style (`$1`, `?`, `@p1`, `:p1`, `{p1:String}`), and `UPDATE` and `DELETE` match on the primary key, or all columns without one.
- **Show DDL** in a new tab
- **Import data …** into the table, **Copy to connection …** from it (see [Import data](/docs/data/import/))
- **ER diagram** of the table and its neighbors (see [ER diagrams](/docs/data/er-diagrams/))
- **Copy name**, **Copy qualified name**, **Reload**
- **Truncate …** (tables only), **Rename …** and **Drop …**: a dialog shows the statement. **Open in tab** puts it into a
  new tab to check or change first; the red button runs it at once and reloads the schema. Read-only connections do not
  offer them. SQLite has no `TRUNCATE` and deletes all rows instead; Oracle renames views only in your own schema.

Schemas offer **ER diagram** and **Copy name**; functions and procedures **Show DDL** and **Copy name**; sequences,
triggers and types **Copy name**.
