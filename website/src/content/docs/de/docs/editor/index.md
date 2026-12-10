---
title: Der Editor
description: Autovervollständigung, Prüfungen, Formatierung, mehrere Cursor und Suche im SQL-Editor von Colwerk.
sidebar:
  order: 1
---

Jeder Tab hat einen SQL-Editor mit Syntaxhervorhebung im Dialekt seiner Verbindung, Zeilennummern, Klammerhervorhebung
und automatischer Einrückung.

## Autovervollständigung

Vorschläge erscheinen beim Tippen; :kbd[ctrl+Space] öffnet sie. Colwerk kennt:

- **Tabellen und Spalten** der Verbindung. Ohne Qualifizierer schlägt es die Spalten der Tabellen in der Abfrage vor,
  nach `schema.` die Tabellen dieses Schemas. Noch nicht geladene Tabellen und Spalten werden geladen, sobald sie
  vorgeschlagen werden.
- **Aliasse**: Nach `o.` schlägt es die Spalten der Tabelle, CTE oder Unterabfrage mit dem Namen `o` vor.
- **Joins über Fremdschlüssel**: Nach `JOIN` schlägt es die Tabellen vor, die mit den bereits in der Abfrage
  vorhandenen verknüpft sind, in beide Richtungen, mit vollständiger `ON`-Klausel und Alias, z. B.
  `order_items oi on oi.order_id = o.id`.
- **Funktionen** der Engine mit ihrer Signatur sowie benutzerdefinierte Funktionen. Sie werden mit dem Cursor zwischen
  den Klammern eingefügt.

In Strings und Kommentaren gibt es keine Vorschläge.

## Prüfungen

Colwerk unterstreicht wahrscheinliche Fehler, kurz nachdem du mit dem Tippen aufhörst:

- **Unbekannte Namen**: „Unbekannte Tabelle …“, „… hat keine Spalte …“ (PostgreSQL, MySQL, SQL Server und SQLite)
  sowie mehrdeutige Spalten, die es in mehreren Tabellen der Abfrage gibt (alle Engines). Geprüft werden nur Schemas,
  deren Tabellen geladen sind; temporäre Tabellen und Tabellen, die im selben Skript angelegt werden, sind bekannt.
- **UPDATE oder DELETE ohne WHERE**: „… ohne WHERE betrifft alle Zeilen“.

Beide Prüfungen lassen sich im Menü neben dem Button **Ausführen** („Tabellen- und Spaltennamen prüfen“, „Bei
UPDATE/DELETE ohne WHERE warnen“) oder im Bereich **Editor** der Einstellungen abschalten. Die Einstellung gilt für alle
Tabs.

Meldet die Datenbank einen Fehler mit Position, markiert Colwerk die Stelle im Editor und setzt den Cursor dorthin.

## Formatieren

**Formatieren** in der Werkzeugleiste oder :kbd[meta+shift+F] formatiert die ganze Abfrage im Dialekt der Verbindung, eine Klausel pro Zeile. :kbd[meta+Z] macht das rückgängig.

### Formatierungseinstellungen

Unter **Einstellungen** (Zahnrad in der Tableiste; in der Desktop-App **Colwerk → Einstellungen …**) legst du fest, wie
SQL formatiert wird. Die Auswahl wird in `settings.json` im [Datenverzeichnis](/de/docs/reference/data-directory/)
gespeichert und gilt auch für das SQL, das der [Schemabaum](/de/docs/data/schema-tree/) erzeugt.

| Einstellung             | Optionen                                                               | Standard        |
| ----------------------- | ---------------------------------------------------------------------- | --------------- |
| Schlüsselwörter         | Unverändert, Großbuchstaben, Kleinbuchstaben                           | Unverändert     |
| Funktionen              | Unverändert, Großbuchstaben, Kleinbuchstaben                           | Unverändert     |
| Datentypen              | Unverändert, Großbuchstaben, Kleinbuchstaben                           | Unverändert     |
| Bezeichner              | Unverändert, Großbuchstaben, Kleinbuchstaben                           | Unverändert     |
| Einrückung              | 4 Leerzeichen, 2 Leerzeichen, Tabulator                                | 4 Leerzeichen   |
| Kommas in Listen        | Am Zeilenanfang (`,b`) oder Am Zeilenende (`a,`)                       | Am Zeilenanfang |
| AND / OR                | Am Zeilenanfang oder Am Zeilenende                                     | Am Zeilenanfang |
| Ausdrucksbreite         | Ausdrücke in Klammern bleiben bis zu so vielen Zeichen auf einer Zeile | 200             |
| `<>` als `!=` schreiben | An oder aus                                                            | An              |

Bezeichner in Anführungszeichen (`"MyColumn"`, `[MyColumn]`) behalten ihre Schreibweise. In ClickHouse unterscheiden
Bezeichner ohne Anführungszeichen Groß- und Kleinschreibung; wer dort ihre Schreibweise ändert, ändert also, worauf sich
die Abfrage bezieht.

## SQL aus dem Schema

Der [Schemabaum](/de/docs/data/schema-tree/) schreibt SQL für dich: Ein Doppelklick auf eine Tabelle fragt alle ihre
Spalten ab, ein Rechtsklick bietet **SQL erzeugen** mit Vorlagen für `SELECT`, `INSERT`, `UPDATE` und `DELETE`. Die
Vorlagen verwenden die Platzhalter der Engine (`$1`, `?`, `@p1`, `{p1:String}`), und `UPDATE` und `DELETE` filtern nach
dem Primärschlüssel.

## Mehrere Cursor und Auswahl

| Tasten                              | Aktion                               |
| ----------------------------------- | ------------------------------------ |
| :kbd[meta+alt+↑] / :kbd[meta+alt+↓] | Cursor darüber / darunter hinzufügen |
| :kbd[meta+D]                        | Nächstes Vorkommen auswählen         |
| :kbd[meta+shift+L]                  | Alle Vorkommen auswählen             |
| :kbd[alt+drag]                      | Blockauswahl über mehrere Zeilen     |
| Esc                                 | Zurück zu einem einzelnen Cursor     |

## Suchen und ersetzen

:kbd[meta+F] öffnet Suchen und Ersetzen mit Optionen für Groß-/Kleinschreibung, reguläre Ausdrücke und ganze Wörter. F3 oder :kbd[meta+G] springt zum nächsten
Treffer (mit :kbd[shift] zum vorherigen), :kbd[meta+alt+G] springt zu einer Zeile.

Weitere Tasten zum Bearbeiten (Zeilen auskommentieren, verschieben, einrücken) findest du in der
[Tastenkürzel-Übersicht](/de/docs/reference/shortcuts/).
