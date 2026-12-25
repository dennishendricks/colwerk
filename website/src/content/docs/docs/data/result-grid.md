---
title: Result grid
description: Sort, filter, pin, hide and resize columns, inspect values, copy rows and compare results in Colwerk's result grid.
sidebar:
  order: 2
---

Results appear in a grid below the editor. The status line shows the number of rows, the duration, and whether the
result was cut at the row limit; **Load more** then appends the next rows (see
[Row limit and timeout](/docs/editor/running-queries/#row-limit-and-timeout)).

## Large results

The grid holds a result in memory, so Colwerk bounds what it loads:

- A tab loads at most 500,000 rows of a result. At that point **Load more** gives way to a hint: export the full
  result, which the database streams into the file.
- One run delivers about 50 million characters across all its results (a page of **Load more** as well). Rows past that
  are left out, and the result counts as cut at the row limit, so **Load more** or the full export still reach them.
- A value longer than 65,536 characters reaches the grid cut; the cell ends with … and its tooltip gives the full
  length. Showing, copying or editing the cell loads the full value, so an edit never writes the cut value back. Colwerk
  keeps full values for a while; after many large results, run the query again.
- A result of more than 50,000 rows is released when its tab has been in the background for five minutes, unless the
  grid has unsaved changes. The query stays in the tab; run it again to see the result.

## Columns

Click a column name to sort by it; click again to sort descending, a third time to clear the sorting. Right-click it,
or click the arrow that appears at the right of the header on hover, for its menu:

- **Sort ascending / descending**, **Clear sorting**. Numbers stored as text (`BIGINT`, `DECIMAL`) sort as numbers,
  other text in natural order ("2" before "10"); `NULL` always goes last.
- **Pin left / right**, **Unpin**.
- **Filter …**: only rows whose column contains the text.
- **Profile …**: see [Column profile](#column-profile).
- **Hide**. The button in the `#` header shows and hides columns.

Drag the edge of a header to resize a column; double-click it to reset. Sorting, filters and layout are reset when a new
result arrives.

## Search

:kbd[meta+F] while the result has focus, or the magnifier in the status bar, opens the search above the grid. It looks
through the visible columns and highlights the cells that contain the text, ignoring case. **Enter** and the arrow
buttons jump to the next hit, :kbd[shift+enter] in the search field to the previous one; the hit becomes the selection.
**Esc** closes the search.

- **Match case**, **Whole word** and **Regular expression** work as in the editor's search. An invalid regular
  expression is shown in red.
- **Only rows with hits** hides the other rows; the status bar then shows the number of rows left.
- The search stops counting at 10,000 hits (**10,000+ hits**).

Next to a pinned result (**Compare**), the search applies to both grids; the hit count and the arrows belong to the
current result.

## Values

| Value                 | Shown as                |
| --------------------- | ----------------------- |
| `NULL`                | _NULL_, in italics      |
| `BIGINT`, `DECIMAL`   | exact, as text          |
| dates and timestamps  | ISO 8601                |
| binary                | hex, starting with `0x` |
| JSON, arrays, structs | JSON                    |
| geometries            | WKT                     |

Long text is shortened in the cell. Double-click a cell (or **Show value …** in the context menu) to see the full value,
with JSON formatted, and copy it.

### Display settings

**Settings → Display** changes how the grid shows values and rows; the table above lists the defaults. Only the display
changes: copying, exporting, searching, filtering and editing use the values as they are, so a formatted number or date
is never read back.

| Setting         | Options                                                                                                |
| --------------- | ------------------------------------------------------------------------------------------------------ |
| Dates and times | ISO 8601, the system locale, or a custom pattern each for date, time and timestamp                     |
| Time zone       | UTC or local time, for timestamps with a time zone                                                     |
| Numbers         | no grouping, or the thousands and decimal separators of the system locale                              |
| Decimal places  | a fixed number (0 to 10) for floating point and decimal values; empty keeps them as they are           |
| NULL            | _NULL_ in italics, an empty cell, or a text of your own such as `<null>` or `∅`, dimmed and in italics |
| Row density     | normal or compact                                                                                      |
| Zebra stripes   | every other row shaded (on by default)                                                                 |

A custom pattern takes `yyyy` (year), `yy`, `MM` (month), `M`, `dd` (day), `d`, `HH` (hour 0–23), `H`, `hh` (hour
1–12), `h`, `mm` (minute), `ss` (second), `SSS` (fractions of a second, as many digits as `S`) and `a` (AM/PM); text in
single quotes is taken literally: `dd.MM.yyyy 'at' HH:mm`. Which columns hold dates and numbers follows their data type;
values the format cannot read, such as `infinity`, stay as they are. A formatted cell shows its raw value as tooltip.

## Selecting cells

Drag across cells, or click one and shift+click another, to select a range. From two cells on, the status line shows the
**Count** of values that are not `NULL`, and for numbers their **Sum** and **Average**; `BIGINT` and `DECIMAL` values
are summed exactly.

:kbd[meta+C] (or **Copy selection** in the context menu) copies the range as tab-separated text, which pastes into
Excel, Numbers or Google Sheets as cells. `NULL` becomes an empty cell. From two cells on, the copy also holds a
formatted table with the column names as header, which mail programs, Word, Google Docs, Confluence or Notion paste;
there `NULL` looks as in the grid. Spreadsheets that prefer the formatted copy show the header and `NULL` too; paste as
plain text to get the values only.

## Record view

**Show row as record** in the context menu, or :kbd[shift+Enter] with a cell selected, shows the row as a form: one line
per column with its name, type and full value. The arrows switch to the previous and next row, in the order and filter
of the grid. If the result can be [edited](/docs/data/editing/), click a value to change it.

## Transposing

The arrow button in the status line swaps rows and columns: each column becomes a row, each row a column named
after its row number. This suits wide results with few rows, such as a single record with many columns. It works for
results of up to 200 rows; a transposed result cannot be edited.

## Column profile

**Profile …** in a column's menu shows, for the rows loaded:

- the number of distinct values, the number and share of `NULL`s, minimum and maximum,
- the five most frequent values with their counts,
- a histogram of numbers, dates and timestamps.

If the result was cut at the row limit, these figures cover only the rows loaded. When the query reads a single table
or materialized view, the dialog adds the column's statistics in that table, from the catalog or a small sample (see
[Column statistics](/docs/data/statistics/)). On DuckDB (and the files and
lakehouse connections, which run on it) the dialog also runs the statement again under `SUMMARIZE`, in a session of its
own, and shows its statistics of the whole result: approximate distinct count, `NULL` percentage, min, max, average,
standard deviation and quartiles.

## Copying

Right-click a row: **Copy value**, **Copy selection**, **Copy row as JSON**, **CSV**, **Markdown** or **SQL INSERT**. CSV uses the separator
and quoting of the [CSV settings](/docs/data/export/#csv-settings).

**Copy as** in the export bar copies the whole result as Markdown, JSON or SQL INSERT, exactly as the grid shows it:
visible columns in their order, rows sorted and filtered. It copies at most a million cells; long values that the
grid holds cut stay cut in the copy, while the export writes them whole.

## Several results and pinned results

A script that returns several results shows **Result 1**, **Result 2** … in the status bar.

**Pin result** keeps the current result in the tab while you run other queries. Click a pin to look at it again, or
**Compare** to see it next to the current result, with a common search. Pinned results can be exported and copied, but
not edited; they are not kept when Colwerk quits. A tab keeps up to five pinned results.

## Editing

If the result comes from a single table with a key, you can edit it directly in the grid. See
[Edit rows](/docs/data/editing/).
