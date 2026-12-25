---
title: Running queries
description: Run statements and scripts, set the row limit and timeout, cancel queries and use variables in Colwerk.
sidebar:
  order: 2
---

## What runs

Press :kbd[meta+Enter] or click **Run**:

- With a **selection**, Colwerk runs the selection.
- Without one, it runs the **statement under the cursor** and selects it, so you see what ran. If the cursor is between
  statements, it takes the one before.

To run a whole script, select all (:kbd[meta+A]) and run. Colwerk splits it into statements the way the engine's own client does:
it knows strings, comments, PostgreSQL dollar quoting, MySQL `DELIMITER`, routine and trigger bodies, and SQL Server
`GO`. The statements run one after another; the first error stops the script and names the statement.

Each statement can return a result. Colwerk shows the last one; the buttons **Result 1**, **Result 2** … switch between
them.

:::note
On PostgreSQL, DuckDB and SQLite each statement of a script is committed on its own, unless the script starts its own
transaction with `BEGIN`. See [Transactions](/docs/editor/transactions/).
:::

## Row limit and timeout

Every tab has its own values in the toolbar:

- **Limit**: 200 rows by default (1 to 100,000). Colwerk reads only that many rows and cancels the rest, so a large
  table does not strain the server. The status line says when the result was truncated; **Load more** next to it
  appends the next rows (as many as the limit), and the [export](/docs/data/export/) can still write the full result.
  The first Load more runs the statement again in the tab's session and skips the rows already shown, so it is only
  offered for a single read-only statement. Without `ORDER BY` the database may return the rows in a different order
  the second time, and rows can be missing or repeated; changes made meanwhile by others show up too. Further pages
  read on in that same run, as long as nothing else runs in the tab and the next page follows within 20 seconds;
  until then the statement stays open on the server. Sorting, filters and pending edits in the grid are kept.
- **Timeout (s)**: 60 seconds by default (up to 86,400). When it runs out, Colwerk cancels the statement. If the
  statement has not stopped 5 seconds after that (the network is gone, so the cancel cannot reach the server), Colwerk
  closes the tab's session and frees the tab; the next run opens a new session. Whether the statement changed
  anything is then unknown.

Both are saved with the tab and copied when you duplicate it. New tabs take the defaults from the section **General**
of the [settings](/docs/reference/data-directory/#settings).

## Cancel

Click **Cancel**, choose **Query → Cancel** or press :kbd[ctrl+C] (on Windows and Linux only when no text is selected).
Every engine supports cancelling. Closing a tab cancels its running statement first.

## Notifications

When a query or an [export](/docs/data/export/) that ran at least 10 seconds finishes out of view, Colwerk tells you,
with the tab's name, whether it succeeded, failed or was cancelled, and how long it took:

- **A query in another tab** while you work in Colwerk: a notice in the window, whose **Show tab** button switches to
  the tab. An export shows its notice anyway.
- **Colwerk in the background**: a system notification. The first one asks for permission. In the browser, clicking
  it brings back the window and the tab; in the desktop app it brings Colwerk to the front, without switching tabs.
  Without permission, a query's notice waits in the window instead. The desktop app also draws attention at its icon:
  the Dock icon bounces, the taskbar button flashes.

Turn this off or change the 10 seconds under **Notify when finished** in the section **General** of the
[settings](/docs/reference/data-directory/#settings). A query stopped by its [timeout](#row-limit-and-timeout) counts
as failed; it can only notify when its timeout is longer than these seconds.

### At the app icon

The desktop app shows at its icon in the Dock or the taskbar what is running:

- a **progress bar** for exports and imports whose total is known. On Windows it also moves while a query, or a
  transfer of unknown length, runs. If a run as long as the seconds above fails or is cancelled in the background, the
  bar marks it until you return to the window;
- a **badge** with the number of running queries (macOS and Linux desktops that support it).

## Variables

Write `${name}` in a query to fill in a value when it runs. Colwerk asks for all variables of the query in a dialog,
prefilled with the values saved for the connection, otherwise with those you used last in this tab.

```sql
select * from orders
where customer_id = ${customer} and status = '${status}'
```

Values are inserted as typed, without quotes: put the variable in quotes for a text value. Variables are replaced in
code and inside single-quoted strings, but not in comments, quoted identifiers or dollar-quoted bodies. Other
placeholders such as `$1`, `:name` or ClickHouse's `{x:Type}` are left alone. Variables also work for execution plans
and dry runs.

**Save for this connection**, on by default, keeps the values and modes with the connection: every tab on it starts
with them, such as a `${tenant_id}` or `${from_date}` you use in many queries. Turn it off to use the values for this
run only. The values are not part of an [exported connection file](/docs/connections/import/).

### Parameters

Next to each value the dialog has a mode. **As SQL**, the default, inserts the value as described above. The
**Parameter** modes (text, number, boolean, date, timestamp) bind it instead: Colwerk sends the value to the database
apart from the SQL, so it is never read as SQL, and the database can reuse the statement's plan.

```sql
select * from orders
where customer_id = ${customer} and created_at >= ${since}
```

- Write a parameter without quotes. Inside a string literal, as in `'${status}'`, a variable is always inserted as SQL.
- An empty value binds `NULL`. Dates are written `YYYY-MM-DD`, timestamps `YYYY-MM-DD HH:MM:SS`, booleans `true` or
  `false`.
- A parameter stands for a value. For table and column names or other parts of the SQL, use **As SQL**.
- The tab keeps each variable's mode. Parameters also apply when loading more rows, exporting the full result, to
  execution plans, the plan check and dry runs.
- SQL Server runs a batch with parameters through `sp_executesql`, so temporary tables and `SET` options it creates end
  with it. Its estimated plan is the one for an unknown value.

## Before a query runs

Depending on the connection's [guard rails](/docs/connections/#guard-rails), Colwerk checks in this order: variables,
`UPDATE`/`DELETE` without `WHERE`, confirmation of writing statements, then the plan check. See
[Guard rails](/docs/editor/safety/).

## History

Every query you run is recorded in the [query history](/docs/editor/tabs/#query-history), including failed ones.
