---
title: Schemabaum
description: Durchsuche Schemas, Tabellen, Spalten, Schlüssel, Indizes, Funktionen, Sequenzen, Trigger und Typen im Schemabaum von Colwerk und erzeuge daraus SQL.
sidebar:
  order: 1
---

Der Schemabaum in der Seitenleiste zeigt die gewählte Verbindung und Datenbank. Er folgt dem aktiven Tab: Wechselst du
den Tab oder änderst die Verbindung eines Tabs in seiner Werkzeugleiste, wählt die Seitenleiste Verbindung und
Datenbank dieses Tabs. Wählst du in der Seitenleiste eine andere Verbindung oder Datenbank, bleibt der Tab, wie er ist.
Der Baum lädt bei Bedarf: Die Tabellen eines
Schemas werden geladen, wenn du es öffnest, die Spalten einer Tabelle, wenn du die Tabelle öffnest. Lange Listen zeigen
zunächst 500 Tabellen oder Spalten; **Mehr anzeigen** darunter fügt die nächsten 500 hinzu, und die Suche findet auch
die übrigen. Geladen wird pro Verbindung eine Anfrage nach der anderen; dauert eine länger als 2 Minuten (etwa weil ein
offenes `ALTER TABLE` eine Sperre hält), wird sie abgebrochen, damit die nächsten nicht warten.

## Was er zeigt

- **Schemas**, ohne Systemschemas (`pg_*`, `information_schema`, `mysql`, `sys`, `performance_schema`, ClickHouse
  `system`). MySQL zeigt die Tabellen der Datenbank direkt.
- **Tabellen, Views und Materialized Views** mit ihrer ungefähren Zeilenzahl aus der Statistik (kein `COUNT(*)`) und
  einem **PART**-Badge für partitionierte Tabellen. Der Tooltip zeigt Kommentar, Partitionierung und Clustering.
  Materialized Views (PostgreSQL, Oracle, ClickHouse) haben ein eigenes Symbol und werden wie Views abgefragt.
- **Spalten** mit Typ und `not null`; Primärschlüsselspalten fett. Badges markieren den Primärschlüssel (**PK**),
  Fremdschlüssel (**FK →** Zieltabelle) und indizierte Spalten (**IDX**).
- **Indizes** einer Tabelle mit ihren Spalten, Primär- und Unique-Indizes markiert.
- **Checks** einer Tabelle: Check-Constraints mit ihrem Ausdruck.
- **Funktionen** und Prozeduren eines Schemas.
- **Sequenzen**, **Trigger** (mit Tabelle, Zeitpunkt und Ereignissen) und **Typen** eines Schemas: Enums mit ihren
  Werten, andere benutzerdefinierte Typen (Domains, Composite- und Alias-Typen) mit einer kurzen Definition.

Gruppen erscheinen nur, wo die Engine die Objekte kennt und das Schema oder die Tabelle welche enthält:

| Engine          | Sequenzen | Trigger | Typen | Checks |
| --------------- | :-------: | :-----: | :---: | :----: |
| PostgreSQL      |    ja     |   ja    |  ja   |   ja   |
| Oracle          |    ja     |   ja    |       |   ja   |
| SQL Server      |    ja     |   ja    |  ja   |   ja   |
| MySQL / MariaDB |  MariaDB  |   ja    |       |   ja   |
| DuckDB          |    ja     |         |  ja   |   ja   |
| SQLite          |           |   ja    |       |        |

**Neu laden** im Kopf leert den Cache. :kbd[meta+F] im Baum durchsucht die bisher geladenen Objekte und öffnet die
Zweige mit Treffern.

## Doppelklick

Ein Doppelklick auf eine Tabelle schreibt ein `SELECT` aller ihrer Spalten und führt es in einem neuen Tab aus, wie
**In neuem Tab abfragen**.

## Kontextmenü

Rechtsklick auf eine Tabelle oder View:

- **Abfragen**, **In neuem Tab abfragen**, **Zeilen zählen**
- **Spaltenstatistik** (Tabellen und Materialized Views): siehe [Spaltenstatistik](/de/docs/data/statistics/)
- **SQL erzeugen**: Vorlagen für `SELECT`, `INSERT`, `UPDATE` und `DELETE` in einem neuen Tab, nicht ausgeführt. Views
  und schreibgeschützte Verbindungen bieten nur `SELECT`. `SELECT` hat `limit 100` (SQL Server `top 100`, Oracle
  `fetch first 100 rows only`); Parameter folgen dem Stil der Engine (`$1`, `?`, `@p1`, `:p1`, `{p1:String}`), und
  `UPDATE` und `DELETE` filtern über den Primärschlüssel oder, wenn es keinen gibt, über alle Spalten.
- **DDL anzeigen** in einem neuen Tab
- **Daten importieren …** in die Tabelle, **In Verbindung kopieren …** aus ihr (siehe
  [Daten importieren](/de/docs/data/import/))
- **ER-Diagramm** der Tabelle und ihrer Nachbarn (siehe [ER-Diagramme](/de/docs/data/er-diagrams/))
- **Name kopieren**, **Qualifizierten Namen kopieren**, **Neu laden**
- **Leeren …** (nur Tabellen), **Umbenennen …** und **Löschen …**: Ein Dialog zeigt die Anweisung. **In Tab öffnen**
  übernimmt sie in einen neuen Tab, um sie vorher zu prüfen oder zu ändern; der rote Button führt sie sofort aus und
  lädt das Schema neu. Schreibgeschützte Verbindungen bieten sie nicht an. SQLite kennt kein `TRUNCATE` und löscht
  stattdessen alle Zeilen; Oracle benennt Views nur im eigenen Schema um.

Schemas bieten **ER-Diagramm** und **Name kopieren**; Funktionen und Prozeduren **DDL anzeigen** und **Name kopieren**;
Sequenzen, Trigger und Typen **Name kopieren**.
