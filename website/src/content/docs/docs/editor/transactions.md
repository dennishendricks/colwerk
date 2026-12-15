---
title: Sessions and transactions
description: How Colwerk keeps one database session per tab, detects open transactions and offers commit and rollback.
sidebar:
  order: 3
---

## One session per tab

Each editor tab holds its own database session. Transactions, temporary tables, variables and `SET` options of a tab
stay with that tab until it is closed or switches connection. Two tabs on the same connection do not see each other's
uncommitted changes.

The schema tree uses a separate metadata session per connection, so browsing never waits on a tab's locks. The
[session monitor](/docs/data/session-monitor/) and [grid edits](/docs/data/editing/) use sessions of their own too.

## Open transactions

After each run Colwerk asks the session whether a transaction is open. If so, the toolbar shows **Transaction open**,
the tab gets a warning icon, and **Commit** and **Rollback** appear in the toolbar and the **Query** menu. After an
error inside a transaction, the badge reads **Transaction failed** and only Rollback is offered.

Detection works on PostgreSQL, MySQL/MariaDB, SQL Server, Oracle, SAP HANA, DuckDB and SQLite. ClickHouse has no
transactions.

You start transactions yourself, with `BEGIN`, `START TRANSACTION` or `BEGIN TRANSACTION`; on Oracle and SAP HANA,
which have no `BEGIN`, with `SET TRANSACTION` or `SAVEPOINT`. Without one, statements are committed as they
run.

## When a transaction is rolled back

An open transaction is rolled back when its tab is closed, when the tab switches to another connection, when the
connection is disconnected, or when a change to the connection's settings is saved. Colwerk asks before each of these.
Changing only the name, folder or color of a connection keeps its sessions and transactions open. A tab with an open
transaction cannot be moved to a new window.

Quitting Colwerk ends all sessions, and the database rolls back their open transactions. In the desktop app, quitting
(menu or closing the main window) asks first while a transaction is open in any window or an export or import is
running.

## Idle tabs and closed windows

A tab's session that is unused for 60 minutes is closed, so idle tabs do not hold connections to the server. The next
run opens a new session, with the same notice as after a lost connection. A session with an open transaction is
never closed this way; it stays open until you commit, roll back or close the tab.

When a window is gone without closing its tabs (a browser tab with Colwerk closed, a window crashed),
Colwerk closes the sessions of its tabs after a minute, open transactions included. A reload within that time keeps
them. If the tab comes back later, its next run says that the transaction was rolled back.

## Lost connections

A tab's session can be lost while it sits idle: the computer sleeps, a firewall drops the idle connection, or the
server restarts. Before the next statement of a tab that has been idle for more than 30 seconds, Colwerk checks the
session with a short query.

- **No open transaction:** Colwerk opens a new session and runs the statement there. A notice says that the connection
  was re-established; temporary tables, variables and `SET` options of the old session are gone.
- **Open transaction:** the statement does not run. The error says that the connection was lost and the transaction
  was rolled back; the next run opens a new session.

If the connection breaks while a statement runs, the statement fails with the database's error and the next run opens
a new session. Colwerk does not repeat the statement, since it may have run in part.
