---
title: Zeilen bearbeiten
description: Ändere, ergänze, dupliziere und lösche Zeilen im Ergebnisgrid von Colwerk, prüfe das SQL und speichere alles in einer Transaktion.
sidebar:
  order: 3
---

Colwerk kann das Ergebnis einer Abfrage im Grid bearbeiten. Geschrieben wird erst, wenn du speicherst, und du siehst
das SQL, bevor es ausgeführt wird.

## Wann sich ein Ergebnis bearbeiten lässt

- Die Engine ist PostgreSQL, MySQL/MariaDB, SQL Server, DuckDB oder SQLite (Bearbeiten braucht Transaktionen).
- Die Verbindung ist nicht schreibgeschützt.
- Die Abfrage ist ein `SELECT` aus einer einzigen Tabelle, ohne Joins, `DISTINCT`, `GROUP BY`, `UNION` und
  Ähnliches. `WHERE`, `ORDER BY` und `LIMIT` sind erlaubt.
- Die Tabelle ist keine View und hat einen Primärschlüssel oder einen eindeutigen Schlüssel auf `NOT NULL`-Spalten, und
  das Ergebnis enthält alle Schlüsselspalten.

Andernfalls zeigt die Exportleiste **Nur lesen**; den Grund nennt der Tooltip.

Spalten, die Ausdrücke sind oder vom Typ Binär, Geometrie, Array, verschachtelt, `hierarchyid`, `sql_variant` oder
`rowversion`, lassen sich nicht bearbeiten. Dasselbe gilt für eine Spalte mit Alias (`parent_id as id`): Nur `*` und
einfache Spaltennamen in der `SELECT`-Liste lassen sich bearbeiten, und nur sie zählen als Schlüsselspalten. Steht neben
`*` noch anderes in der Liste, muss Colwerk die Spalten an ihrer Position unterscheiden können; mit `* exclude`,
`* replace` oder einem Ausdruck, der mehrere Spalten liefert, ist das Ergebnis nur lesbar.

## Werte ändern

Doppelklicke auf eine Zelle oder wähle **Wert bearbeiten …** in ihrem Kontextmenü. Der Editor passt zur Spalte: eine
Auswahl wahr/falsch für Booleans, eine Auswahl für Datum und Uhrzeit, ein Textfeld für lange Texte und JSON
(:kbd[meta+Enter] übernimmt). **NULL** und **DEFAULT** setzen diese Werte; beide stehen auch im Kontextmenü. In
vorhandenen Zeilen funktioniert `DEFAULT` unter PostgreSQL, MySQL und SQL Server.

Bei Datums-, Zeit- und Zeitstempelwerten bleibt der Wert über der Auswahl als Text bearbeitbar, z. B.
`2024-05-06T07:08:09.5+02:00`. Die Auswahl ändert nur das Datum oder die Uhrzeit bis zur Sekunde: Sekundenbruchteile
und Offset bleiben, wie sie sind. Ein Typ mit Zeitzone beginnt ohne vorhandenen Wert in UTC (`Z`).

Werte lassen sich auch in der [Datensatzansicht](/de/docs/data/result-grid/#datensatzansicht) ändern
(:kbd[shift+Enter]).

## Aus einer Tabellenkalkulation einfügen

Kopiere Zellen in Excel, Numbers oder Google Sheets, wähle eine Zelle im Grid und drücke :kbd[meta+V]. Die Werte
füllen die Zellen von dort nach rechts und nach unten; Zeilen über das Ende des Ergebnisses hinaus kommen als neue
Zeilen dazu. Jeder Wert wird gesetzt, als hättest du ihn in die Zelle getippt; eine leere Zelle wird zu `NULL`, wenn
die Spalte das erlaubt, und `true`/`1` oder `false`/`0` setzen einen Boolean. Nicht bearbeitbare Spalten und gelöschte
Zeilen werden übersprungen. Schreibgeschützte Ergebnisse ignorieren das Einfügen.

## Zeilen hinzufügen und löschen

- **Zeile hinzufügen** in der Fußleiste fügt eine Zeile mit `DEFAULT` in jeder Spalte hinzu.
- **Zeile duplizieren** kopiert eine Zeile; ihre Schlüsselspalten werden auf `DEFAULT` gesetzt, sodass
  Identity-Spalten neue Werte bekommen.
- **Zeile löschen** markiert eine Zeile zum Löschen.
- **Änderungen der Zeile verwerfen** setzt eine Zeile zurück, **Verwerfen** alle.

Geänderte Zellen sind gelb, neue Zeilen grün, gelöschte Zeilen rot und durchgestrichen.

## Speichern

**Speichern …** zeigt die Anweisungen, die ausgeführt werden: zuerst die `DELETE`s, dann die `UPDATE`s, dann die
`INSERT`s. Zeilen werden über ihren Schlüssel mit den geladenen Werten identifiziert. Bei einer Verbindung mit
**Schreibende Anweisungen bestätigen** weist der Dialog darauf hin, und der Button ist rot.

Alle Anweisungen laufen in einer Transaktion, in einer eigenen Sitzung (nicht der des Tabs). Ändert eine davon keine
Zeile, weil jemand anderes sie inzwischen geändert oder gelöscht hat, wird alles zurückgerollt und nichts gespeichert.
Nach dem Speichern läuft die Abfrage erneut.

Schlägt das `COMMIT` selbst fehl (Timeout, Abbruch, Verbindung verloren), kann die Datenbank die Änderungen trotzdem
gespeichert haben. Colwerk meldet dann, dass das Ergebnis unbekannt ist: Führe die Abfrage erneut aus und prüfe die
Zeilen, bevor du noch einmal speicherst, sonst können eingefügte Zeilen doppelt entstehen.
