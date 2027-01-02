---
title: Edit rows
description: Change, add, clone and delete rows in Colwerk's result grid, review the SQL and save it in one transaction.
sidebar:
  order: 3
---

Colwerk can edit the result of a query in the grid. Nothing is written until you save, and you see the SQL before it
runs.

## When a result can be edited

- The engine is PostgreSQL, MySQL/MariaDB, SQL Server, DuckDB or SQLite (editing needs transactions).
- The connection is not read-only.
- The query is a `SELECT` from a single table, without joins, `DISTINCT`, `GROUP BY`, `UNION` and the like. `WHERE`,
  `ORDER BY` and `LIMIT` are fine.
- The table is not a view and has a primary key or a unique key on `NOT NULL` columns, and the result contains all key
  columns.

Otherwise the export bar shows **Read-only** with the reason in its tooltip.

Columns that are expressions, or of binary, geometry, array, nested, `hierarchyid`, `sql_variant` or `rowversion` type,
cannot be edited. The same goes for a column with an alias (`parent_id as id`): only `*` and plain column names in
the `SELECT` list can be edited, and only they count as key columns. If the list also holds other items beside `*`,
Colwerk must be able to tell the columns apart by position; with `* exclude`, `* replace` or an expression that returns
several columns the result is read-only.

## Changing values

Double-click a cell, or choose **Edit value …** in its context menu. The editor fits the column: a true/false choice
for booleans, pickers for dates and times, a text area for long text and JSON (:kbd[meta+Enter] applies). **NULL** and **DEFAULT**
set those values; both are also in the context menu. `DEFAULT` on an existing row works on PostgreSQL, MySQL and SQL
Server.

For dates, times and timestamps the value stays editable as text above the pickers, e.g. `2024-05-06T07:08:09.5+02:00`.
The pickers change only the date or the time down to the second: fractional seconds and the offset stay as they are. A
time zone type without a value starts in UTC (`Z`).

Values can also be changed in the [record view](/docs/data/result-grid/#record-view) (:kbd[shift+Enter]).

## Pasting from a spreadsheet

Copy cells in Excel, Numbers or Google Sheets, select a cell in the grid and press :kbd[meta+V]. The values fill the
cells from there to the right and down; rows past the end of the result are added as new rows. Each value is set as if
typed into the cell; an empty cell becomes `NULL` if the column allows it, and `true`/`1` or `false`/`0` set a boolean.
Columns that cannot be edited and deleted rows are skipped. Read-only results ignore pasting.

## Adding and deleting rows

- **Add row** in the footer adds a row with `DEFAULT` in every column.
- **Clone row** copies a row; its key columns are set to `DEFAULT`, so identity columns get new values.
- **Delete row** marks a row for deletion.
- **Undo changes to row** reverts one row; **Discard** reverts all.

Changed cells are yellow, new rows green, deleted rows red and struck through.

## Saving

**Save …** shows the statements that will run: first the `DELETE`s, then the `UPDATE`s, then the `INSERT`s. Rows are
identified by their key with the values loaded. On a connection with **Confirm writing statements**, the dialog says so
and the button is red.

All statements run in one transaction, in a session of their own (not the tab's). If one of them changes no row,
because someone else changed or deleted it meanwhile, everything is rolled back and nothing is saved. After saving,
the query runs again.

If the `COMMIT` itself fails (timeout, cancel, lost connection), the database may have saved the changes all the same.
Colwerk then says that the outcome is unknown: run the query again and check the rows before you save again, otherwise
inserted rows may end up twice.
