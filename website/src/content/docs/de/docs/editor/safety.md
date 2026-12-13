---
title: Schutzfunktionen
description: Schreibbestätigung, der Stopp für UPDATE und DELETE ohne WHERE, Probeläufe und die Planprüfung in Colwerk.
sidebar:
  order: 4
---

Colwerk hat mehrere Prüfungen gegen teure oder unbeabsichtigte Anweisungen. Die meisten stellst du pro Verbindung im
[Verbindungsdialog](/de/docs/connections/#schutzfunktionen) ein; dort findest du auch die Einstellung
[Schreibgeschützt](/de/docs/connections/#schreibgeschützt).

## Schreibende Anweisungen bestätigen

Ist **Schreibende Anweisungen bestätigen** aktiviert, fragt Colwerk „Schreibende Anweisung ausführen?“, bevor eine
Anweisung läuft, die Daten oder Strukturen ändern kann, und zeigt das SQL. Wähle **Ausführen**, **Abbrechen** oder, wo
verfügbar, **Probelauf**. Die Prüfung liest den SQL-Text: Sie ist ein Sicherheitsnetz, kein Berechtigungssystem.

Eine Abfrage, die ein KI-Assistent in einem neuen Tab geöffnet hat ([MCP](/de/docs/mcp/#was-der-assistent-kann)),
fragt vor der ersten Ausführung nach, wenn sie schreiben kann, unabhängig von dieser Einstellung.

## UPDATE und DELETE ohne WHERE

Ist **UPDATE und DELETE ohne WHERE stoppen** aktiviert, fragt Colwerk „Alle Zeilen ändern?“ vor `UPDATE` oder `DELETE`
ohne `WHERE` und vor `TRUNCATE`. Ein Join zählt als Filter. Schreibzugriffe innerhalb einer CTE werden nicht erkannt.

Unabhängig von dieser Einstellung unterstreicht der Editor solche Anweisungen schon beim Tippen (siehe
[Prüfungen](/de/docs/editor/#prüfungen)).

## Probelauf

Ein Probelauf zeigt dir, wie viele Zeilen ein `INSERT`, `UPDATE`, `DELETE` oder `MERGE` ändern würde, ohne sie zu
ändern. Wähle **Probelauf** im Menü neben **Ausführen** oder in der Schreibbestätigung.

Colwerk führt die Anweisung in einer separaten Sitzung innerhalb einer Transaktion aus und rollt diese zurück. Die
eigene Transaktion des Tabs bleibt unberührt, seine temporären Tabellen und `SET`-Optionen sind dort aber nicht
sichtbar.

- Verfügbar für PostgreSQL, MySQL/MariaDB, SQL Server, DuckDB und SQLite, nicht auf schreibgeschützten Verbindungen.
- Nur für eine einzelne Anweisung, auch mit vorangestelltem `WITH`.
- MySQL lehnt Tabellen ab, deren Engine kein Rollback unterstützt (z. B. MyISAM).

:::caution
Trigger und Sequenzen können trotzdem Nebenwirkungen haben, und Sperren bleiben bis zum Rollback bestehen.
:::

## Planprüfung

Ist **Vor vollständigem Lesen großer Tabellen warnen** aktiviert, führt Colwerk vor jeder Abfrage `EXPLAIN` aus (nie
`ANALYZE`) und fragt „Aufwendige Abfrage?“, wenn der Plan eine große Tabelle vollständig liest. Der Dialog listet die
Tabellen mit ihrer ungefähren Zeilenzahl auf; wähle **Trotzdem ausführen**, **Plan anzeigen** oder **Abbrechen**.

| Engine     | Gilt als vollständiges Lesen                 | Zeilen aus        |
| ---------- | -------------------------------------------- | ----------------- |
| PostgreSQL | Seq Scan                                     | Tabellenstatistik |
| MySQL      | Zugriffstyp `ALL`                            | dem Plan          |
| SQL Server | Table Scan, Clustered Index Scan, Index Scan | Tabellenstatistik |
| ClickHouse | `EXPLAIN ESTIMATE`                           | dem Plan          |

Die **Zeilenschwelle** (Standard 1.000.000) legt fest, was als groß gilt. Colwerk prüft die ersten zehn Anweisungen
eines Skripts; schlägt ein `EXPLAIN` fehl oder dauert länger als 10 Sekunden, überspringt Colwerk die Prüfung dieser Anweisung.
