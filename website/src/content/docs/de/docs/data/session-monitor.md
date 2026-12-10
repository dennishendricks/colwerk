---
title: Sitzungsmonitor
description: Sieh dir laufende Abfragen und Blockierketten auf PostgreSQL, MySQL, SQL Server, Oracle, SAP HANA und ClickHouse an, brich Abfragen ab oder beende Sitzungen.
sidebar:
  order: 8
---

Der Button **Sitzungen** neben einer Verbindung öffnet den Sitzungsmonitor: wer verbunden ist, was läuft und wer auf
wen wartet. Er nutzt eine eigene Sitzung und funktioniert daher auch, wenn andere Sitzungen blockiert sind.

## Engines und Aktionen

| Engine        | Abfrage abbrechen | Sitzung beenden |
| ------------- | :---------------: | :-------------: |
| PostgreSQL    |         ✓         |        ✓        |
| MySQL/MariaDB |         ✓         |        ✓        |
| SQL Server    |                   |        ✓        |
| Oracle        |     ✓ (18c+)      |        ✓        |
| SAP HANA      |         ✓         |        ✓        |
| ClickHouse    |         ✓         |                 |

DuckDB, SQLite und Lakehouses haben keinen Sitzungsmonitor.

## Die Liste

Die Liste zeigt ID, Benutzer, Datenbank, Client, Status, Dauer, worauf die Sitzung wartet, wer sie blockiert und die
Abfrage (ein Klick auf eine Zeile zeigt den vollen Text). Die eigene Sitzung des Sitzungsmonitors lässt Colwerk weg.

- **Aktualisieren** lädt die Liste neu; **Automatisch aktualisieren** alle 2, 5, 10 oder 30 Sekunden (standardmäßig
  aus; pausiert, solange das Fenster verborgen ist).
- **Inaktive anzeigen** nimmt inaktive Sitzungen auf; ohne diese Option erscheinen inaktive Sitzungen nur, wenn sie
  andere blockieren.
- **Filtern …** durchsucht Benutzer, Datenbank, Anwendung und Abfrage.

**Blockierketten** zeigt einen Baum der wartenden Sitzungen unter der Sitzung am Anfang der Kette, markiert mit
„blockiert andere“. Bei einem Deadlock wird die Sitzung mit der kleinsten ID als Anfang angezeigt.

## Abbrechen und beenden

- **Abfrage abbrechen** stoppt die laufende Anweisung; die Sitzung bleibt offen.
- **Sitzung beenden** trennt die Sitzung; ihre offene Transaktion wird zurückgerollt.

Colwerk fragt bei beidem vorher nach.

## Berechtigungen

Ohne diese Berechtigungen werden nur deine eigenen Sitzungen aufgelistet:

- PostgreSQL: `pg_read_all_stats`
- MySQL/MariaDB: `PROCESS` (ohne sie gibt es auch keine Sperrbeziehungen)
- SQL Server: `VIEW SERVER STATE`

Um Sitzungen anderer Benutzer abzubrechen oder zu beenden, brauchst du die entsprechenden Serverberechtigungen.
