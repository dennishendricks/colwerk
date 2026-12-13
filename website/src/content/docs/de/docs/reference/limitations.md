---
title: Bekannte Einschränkungen
description: Bekannte Einschränkungen von Colwerk nach Datenbank und Funktion.
sidebar:
  order: 5
---

## Sitzungen und Abfragen

- Skripte auf PostgreSQL, DuckDB und SQLite committen jede Anweisung einzeln, sofern sie keine eigene Transaktion
  starten.
- SQLite kann eine Anweisung nicht unterbrechen: Abbrechen beendet die Sitzung des Tabs, was eine offene Transaktion
  zurückrollt und temporäre Tabellen verwirft. Eine lange Anweisung, die keine Zeilen liefert (ein Aggregat, ein großes
  `UPDATE`), läuft im Hintergrund trotzdem bis zum Ende; außerhalb einer Transaktion werden ihre Änderungen committet.
- SQLite hat keine Dezimal- oder Zeitstempeltypen: Solche Werte kommen so zurück, wie sie gespeichert sind (Text oder
  Zahl).

## Schreibgeschützte Verbindungen

PostgreSQL, MySQL und Oracle schränken die Sitzung ein, und ClickHouse sendet `readonly = 2`, aber eine Sitzung kann das
wieder umstellen. SQL Server, SAP HANA und Lakehouses verlassen sich allein auf die Prüfung des SQL-Texts durch
Colwerk. Für echten Schutz nutze eine Anmeldung mit reinen Leserechten.

## Sitzungsmonitor

SQL Server kann Sitzungen nur beenden, ClickHouse kann nur Abfragen abbrechen. Oracle braucht `SELECT` auf `V$SESSION`
und `V$SQL` für den Monitor und `ALTER SYSTEM` zum Abbrechen oder Beenden; SAP HANA listet ohne `CATALOG READ` nur die
eigenen Sitzungen. Ohne `pg_read_all_stats`, `PROCESS` oder `VIEW SERVER STATE` sind nur die eigenen Sitzungen sichtbar
(MySQL: auch keine Sperrbeziehungen).

## Export

- INSERT-Exporte schreiben Arrays, Structs und Maps als JSON-Text; solche Spalten brauchen eventuell einen Cast.
- Excel fasst höchstens 1.048.576 Zeilen pro Tabellenblatt.

## Datei-Verbindungen

- Tabellen, die in einer Datei-Verbindung angelegt werden, liegen im Arbeitsspeicher und gehen verloren, wenn Colwerk beendet
  wird oder sich ihre Einstellungen ändern.
- Excel-Dateien im Format `.xls` lassen sich nicht lesen, nur `.xlsx`.

## Vergleich

- Der Schemavergleich deckt PostgreSQL 12+, MySQL/MariaDB und SQL Server ab, aber nicht jede Objektart (siehe
  [Schemavergleich](/de/docs/data/compare/#schemavergleich)).
- Der Datenvergleich deckt PostgreSQL, MySQL/MariaDB, SQL Server, SQLite und DuckDB ab und lehnt Array-, Geo- und
  verschachtelte Spalten ab.

## Import

Importe committen Batch für Batch; ein gestoppter oder abgebrochener Import behält die zuvor geschriebenen Batches,
außer bei **Alles oder nichts**. Quelle und Ziel in derselben SQLite-Datei werden nicht unterstützt.

## Plattformen

- macOS: nur Apple Silicon.
- Linux: nur `.deb`-Pakete, ohne automatische Updates.
