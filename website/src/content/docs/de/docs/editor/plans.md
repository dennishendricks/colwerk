---
title: Ausführungspläne
description: Geschätzte und tatsächliche Ausführungspläne anzeigen, als Baum für PostgreSQL, MySQL, MariaDB und SQL Server, und .sqlplan-Dateien öffnen.
sidebar:
  order: 5
---

Drücke :kbd[meta+E] im Editor (oder **Abfrage → Ausführungsplan**), um den geschätzten Plan der Anweisung unter dem Cursor anzuzeigen.
Das Menü neben **Ausführen** bietet **Plan** (geschätzt) und **Analyze** (tatsächlich).

**Analyze** führt die Anweisung aus, um sie zu messen; deshalb lehnt Colwerk es für Anweisungen ab, die schreiben
können. Ein Plan gilt immer für genau eine Anweisung.

| Engine     | Plan                           | Analyze                                                        |
| ---------- | ------------------------------ | -------------------------------------------------------------- |
| PostgreSQL | Baum (`EXPLAIN (FORMAT JSON)`) | Baum, mit tatsächlichen Zeilen und Zeiten (`ANALYZE, BUFFERS`) |
| MySQL      | Baum (`EXPLAIN FORMAT=JSON`)   | Baum (`ANALYZE FORMAT=JSON`, MariaDB mit Zeiten)               |
| SQL Server | Baum (Showplan XML)            | Baum, mit tatsächlichen Zeilen                                 |
| DuckDB     | `EXPLAIN`                      | `EXPLAIN ANALYZE`                                              |
| Oracle     | `DBMS_XPLAN.DISPLAY`           | `DBMS_XPLAN.DISPLAY_CURSOR`                                    |
| SAP HANA   | `EXPLAIN PLAN`                 | –                                                              |
| SQLite     | `EXPLAIN QUERY PLAN`           | –                                                              |
| ClickHouse | `EXPLAIN indexes = 1`          | –                                                              |

Textpläne erscheinen im Ergebnisbereich mit einem Button **Kopieren**. Pläne, die als Baum angezeigt werden, wechseln
mit **Text** zum Text, den die Datenbank geliefert hat (JSON oder XML), und mit **Baum** zurück.

Oracle und SAP HANA schreiben den Plan in `PLAN_TABLE` bzw. `EXPLAIN_PLAN_TABLE`, Colwerk löscht ihn danach wieder.
**Analyze** liest bei Oracle den tatsächlichen Plan aus dem Cursor-Cache; dafür ist `SELECT` auf die `V$`-Views nötig
(z. B. `SELECT_CATALOG_ROLE`).

## Pläne als Baum

Pläne von PostgreSQL, MySQL, MariaDB und SQL Server werden als Baum von Operatoren angezeigt. Pro Anweisung siehst du die
geschätzten Kosten und ob der Plan geschätzt oder tatsächlich ist. Die Operatortabelle zeigt das Objekt, die eigenen Kosten
des Operators (als Balken, hohe Kosten hervorgehoben), geschätzte und tatsächliche Zeilen (hervorgehoben, wenn sie um
den Faktor zehn oder mehr abweichen), Kosten des Teilbaums und, in tatsächlichen Plänen von PostgreSQL und MariaDB, die
Zeit in Millisekunden einschließlich der darunterliegenden Operatoren; Operatoren lassen sich einklappen.

- **PostgreSQL**: Zeilen gelten pro Schleife, wie in `EXPLAIN`; Zeiten über alle Schleifen.
- **MySQL und MariaDB**: Nur Tabellen (und bei MySQL Sortierungen) haben eigene Kosten; Tabellenzugriffe heißen wie in
  MySQL Workbench, z. B. `Full Table Scan` für den Zugriffstyp `ALL`.
- **SQL Server**: Über dem Plan jeder Anweisung steht ihr SQL. Warnungen und **fehlende Indizes** werden ebenfalls
  aufgelistet, Letztere mit einer `CREATE INDEX`-Anweisung zum Kopieren.

## .sqlplan-Dateien

Eine von SQL Server Management Studio gespeicherte `.sqlplan`-Datei öffnest du per Doppelklick (macOS und Linux), indem du sie auf das Fenster ziehst, oder mit
**Ablage → Öffnen …**. Sie öffnet sich in einem neuen Tab mit den Anweisungen des Plans als SQL und dem grafischen Plan darunter.
