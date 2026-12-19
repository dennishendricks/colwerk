---
title: Tabs, windows and files
description: Work with tabs, split view and windows, open and save SQL files, find tables quickly and search the query history.
sidebar:
  order: 6
---

## Tabs

:kbd[meta+T] opens a new tab on the connection and database selected in the sidebar. Each tab has its own
[session](/docs/editor/transactions/), connection, SQL, row limit, timeout and variables.

- **Rename**: double-click the title, or press F2 while the tab is focused.
- **Duplicate**: :kbd[meta+shift+D] copies SQL, limit, timeout and variables into a new tab.
- **Switch**: :kbd[meta+1] to :kbd[meta+9], or :kbd[shift+meta+\[] and :kbd[shift+meta+\]] for the previous and next tab.
- **Close**: :kbd[meta+W]. Colwerk asks if the tab contains a query or an open transaction. Right-click a tab to close the
  others, or those to its left or right.

A tab shows a spinner while it runs, a warning icon with an open transaction and the color of its connection.

Colwerk saves the open tabs of every window and restores them on the next start, with SQL, connection, limit, timeout
and variables. Results and transactions are not restored.

## Split view

To compare two queries and their results, show two tabs side by side: drag a tab from the tab bar onto the editor, or
right-click it and choose **Open in Split View** (desktop app). Each pane keeps its own tab, session and result. The
pane with the colored line at the top has the focus: :kbd[meta+Enter] runs its query, and a tab chosen in the tab bar
opens there. The tab of the other pane has a dashed outline in the tab bar.

Drag a tab onto a pane to show it there; dragging the tab of one pane onto the other swaps them. The buttons next to
**+** in the tab bar show the panes side by side or one above the other, or close the split view. Closing one of the
two tabs closes the split view as well. Colwerk restores the split view with the tabs on the next start.

## Windows

In the desktop app, right-click a tab and choose **Move to New Window**. Each window has its own tabs and menu. **Move
to Main Window** moves it back; closing a window moves its tabs back to the main window. The last tab of a window, and
tabs with an open transaction or a running query or export, cannot be moved to a new window.

## Command palette

:kbd[meta+P] (**View → Command Palette …**) searches three things at once:

- **Tables and views** of all schemas of the selected connection; type part of the schema name too, e.g. `sales.ord`.
  Enter queries all columns of the selection, like **Query** in the schema tree's context menu.
- **Commands** of the menus, e.g. `new conn` for **New Connection …** or `dark` for the dark appearance. Their shortcut
  is shown next to them.
- **Settings**: opens the settings dialog at the chosen section.

## Query history

The history icon in the tab bar (or **Query → History …**) lists the last queries you ran (50 by default, **Settings → General** keeps 10 to 1000), newest first, with
connection, time, duration, row count and error. SQL and error messages are kept up to 10,000 characters; longer ones
are cut off. Search the SQL, or turn off **Current connection only** to see all.
Click an entry to open it in a new tab; it is not run. **Clear history** deletes all entries. An empty tab shows the
recent queries of its connection.

## Files

- **Open** (:kbd[meta+O]): opens a `.sql` file in a new tab, titled with the file name. If it is already open, Colwerk switches to
  its tab. Files larger than 20 MB are not opened.
- **Save** (:kbd[meta+S]) writes the tab to its file, or asks for a name. **Save As …** (:kbd[meta+shift+S]) always asks.
- Double-click a `.sql` file in your file manager to open it in Colwerk.

Dropping files onto the window opens them too: `.sql` and `.sqlplan` files in a tab, DuckDB and SQLite files as a
[connection](/docs/connections/databases/#opening-files-directly), data files as a
[query](/docs/connections/files/).
