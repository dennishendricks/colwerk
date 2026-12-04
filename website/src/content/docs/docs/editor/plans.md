---
title: Execution plans
description: Show estimated and actual execution plans, as a tree for PostgreSQL, MySQL, MariaDB and SQL Server, and open .sqlplan files.
sidebar:
  order: 5
---

Press :kbd[meta+E] in the editor (or **Query → Execution Plan**) to show the estimated plan of the statement under the cursor.
The menu next to **Run** offers **Plan** (estimated) and **Analyze** (actual).

**Analyze** runs the statement to measure it, so Colwerk refuses it for statements that may write. Plans work for one
statement at a time.

| Engine     | Plan                           | Analyze                                               |
| ---------- | ------------------------------ | ----------------------------------------------------- |
| PostgreSQL | tree (`EXPLAIN (FORMAT JSON)`) | tree, with actual rows and times (`ANALYZE, BUFFERS`) |
| MySQL      | tree (`EXPLAIN FORMAT=JSON`)   | tree (`ANALYZE FORMAT=JSON`, MariaDB with times)      |
| SQL Server | tree (Showplan XML)            | tree, with actual rows                                |
| DuckDB     | `EXPLAIN`                      | `EXPLAIN ANALYZE`                                     |
| Oracle     | `DBMS_XPLAN.DISPLAY`           | `DBMS_XPLAN.DISPLAY_CURSOR`                           |
| SAP HANA   | `EXPLAIN PLAN`                 | –                                                     |
| SQLite     | `EXPLAIN QUERY PLAN`           | –                                                     |
| ClickHouse | `EXPLAIN indexes = 1`          | –                                                     |

Text plans appear in the result area with a **Copy** button. Plans shown as a tree switch to the text the database
returned (JSON or XML) with **Text**, and back with **Tree**.

Oracle and SAP HANA write the plan into `PLAN_TABLE` or `EXPLAIN_PLAN_TABLE` and Colwerk deletes it afterwards. Oracle's
**Analyze** reads the actual plan from the cursor cache, which needs `SELECT` on the `V$` views (e.g.
`SELECT_CATALOG_ROLE`).

## Plans as a tree

PostgreSQL, MySQL, MariaDB and SQL Server plans are shown as a tree of operators. Per statement you see the estimated
cost and whether the plan is estimated or actual. The operator table shows object, the operator's own cost (as a bar,
high costs highlighted), estimated and actual rows (highlighted when they differ by a factor of ten or more), subtree
cost and, in actual plans of PostgreSQL and MariaDB, the time in milliseconds including the operators below; operators
can be collapsed.

- **PostgreSQL**: rows are per loop, as in `EXPLAIN`; times are over all loops.
- **MySQL and MariaDB**: only tables (and MySQL's sorts) have a cost of their own; table accesses are named as in
  MySQL Workbench, e.g. `Full Table Scan` for access type `ALL`.
- **SQL Server**: the SQL of each statement is shown above its plan. Warnings and **missing indexes** are listed
  too, the latter with a `CREATE INDEX` statement you can copy.

## .sqlplan files

Open a `.sqlplan` file saved by SQL Server Management Studio by double-clicking it (macOS and Linux), dropping it onto the window or with
**File → Open …**. It opens in a new tab with the plan's statements as SQL and the graphical plan below.
