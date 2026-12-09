---
title: Column statistics
description: An overview of a table's columns from the database's optimizer statistics or a small sample, without reading the whole table.
sidebar:
  order: 8
---

Right-click a table or materialized view in the schema tree and choose **Column statistics**. One row per column shows:

- the share of `NULL` values,
- the number of distinct values,
- minimum and maximum,
- the most frequent values with their share of the rows,
- where the values come from.

Colwerk never reads the whole table and never gathers statistics itself.

## Where the values come from

Databases keep statistics about their tables for the query optimizer. Colwerk reads them from the catalog first, which
costs no more than a schema lookup:

| Engine                     | Catalog statistics                                                                                            |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- |
| PostgreSQL                 | `pg_stats`: `NULL` share, distinct values, most common values, histogram bounds (min and max)                 |
| Oracle                     | `ALL_TAB_COLUMNS`: `NULL` count, distinct values, min and max of numbers and strings                          |
| SQL Server                 | The histograms of statistics objects (indexes and auto-created statistics), SQL Server 2016 SP1 CU2 and later |
| SAP HANA                   | Distinct values of column store tables (`M_CS_COLUMNS`)                                                       |
| MySQL                      | Histograms created with `ANALYZE TABLE … UPDATE HISTOGRAM`                                                    |
| MariaDB                    | `mysql.column_stats`, filled by `ANALYZE TABLE … PERSISTENT FOR ALL`                                          |
| SQLite, DuckDB, ClickHouse | none                                                                                                          |

The **Source** column tells them apart:

- **Catalog**: estimates for the whole table, as of the last time the database gathered them (shown at the top).
- **Sample**: the catalog has nothing for the column. Colwerk reads at most 10,000 rows: random pages where the engine
  can sample them (`TABLESAMPLE` on PostgreSQL, SQL Server, SAP HANA and DuckDB, `SAMPLE BLOCK` on Oracle), otherwise
  the first rows. Distinct values then count only the values in the sample.
- **Catalog + sample**: the catalog has some figures, the sample fills in the rest.

When the catalog has no statistics for the table at all, the dialog shows the statement that would gather them, for
example `analyze "public"."orders"`. Colwerk does not run it: gathering statistics reads the whole table and can change
query plans, so it is a decision for whoever runs the database.

Views have no statistics and are left out, as reading a sample of a view can mean computing all of it.

## In the column profile

When a query reads a single table, the [column profile](/docs/data/result-grid/#column-profile) of the result grid adds
the column's statistics in that table, with the same sources.

## For AI assistants

The MCP tool `column-stats` returns the same statistics (see [MCP tools](/docs/mcp/tools/)). Masked columns keep their
`NULL` share and distinct count, but no values: minimum, maximum and the most frequent values are left out.
