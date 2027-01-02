---
title: Der Editor
description: Autovervollständigung, Prüfungen mit Schnellkorrekturen, Infos beim Überfahren, Formatierung, mehrere Cursor und Suche im SQL-Editor von Colwerk.
sidebar:
  order: 1
---

Jeder Tab hat einen SQL-Editor mit Syntaxhervorhebung im Dialekt seiner Verbindung, Zeilennummern, Klammerhervorhebung
und automatischer Einrückung.

## Autovervollständigung

Vorschläge erscheinen beim Tippen; :kbd[ctrl+Space] öffnet sie. Colwerk kennt:

- **Tabellen und Spalten** der Verbindung. Ohne Präfix schlägt es die Spalten der Tabellen in der Abfrage vor,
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

Ein Warnzeichen am linken Rand markiert jede Zeile mit einer Warnung. Fährst du mit dem Mauszeiger über den
unterstrichenen Text, siehst du die Warnung und, wo es eine gibt, eine Schnellkorrektur:

- **Durch … ersetzen** ersetzt eine unbekannte Tabelle oder Spalte durch eine mit ähnlichem Namen, z. B. `ordrs` →
  `orders`.
- **… schreiben** qualifiziert eine mehrdeutige Spalte mit dem Alias einer der Tabellen, die sie haben, z. B. `o.id`.
- **WHERE ergänzen** fügt bei UPDATE oder DELETE ohne WHERE ein `WHERE` ein; der Cursor steht danach dahinter.

:kbd[meta+shift+M] listet alle Warnungen des Tabs auf, F8 springt zur nächsten.

Beide Prüfungen lassen sich im Menü neben dem Button **Ausführen** („Tabellen- und Spaltennamen prüfen“, „Bei
UPDATE/DELETE ohne WHERE warnen“) oder unter **Einstellungen → Allgemein** abschalten. Die Einstellung gilt für alle
Tabs.

Meldet die Datenbank einen Fehler mit Position, markiert Colwerk die Stelle im Editor und setzt den Cursor dorthin.

## Infos beim Überfahren

Lässt du den Mauszeiger auf einem Namen ruhen, zeigt Colwerk, worauf er sich bezieht:

- bei einer **Tabelle** oder ihrem Alias das Schema, den Tabellenkommentar und die Spalten mit ihren Typen
  (Primärschlüsselspalten fett);
- bei einer **Spalte** ihre Tabelle, den Typ, `NOT NULL`, Primärschlüssel, die referenzierte Spalte und den Kommentar.
  Bei einer mehrdeutigen Spalte erscheinen alle Tabellen, die sie haben;
- bei einer **CTE** oder Unterabfrage ihre Spalten.

Abschalten lässt sich das mit **Tabellen und Spalten unter dem Mauszeiger anzeigen** unter **Einstellungen →
Allgemein**.

## Hervorhebungen

Markierst du ein Wort, hebt der Editor seine weiteren Vorkommen im Tab hervor (**Weitere Vorkommen des markierten
Worts hervorheben**). **Leerzeichen anzeigen** macht Leerzeichen und Tabs als Punkte und Pfeile sichtbar, entweder
alle oder nur die am Zeilenende; standardmäßig ist das aus. Unsichtbare Zeichen wie Leerzeichen ohne Breite oder
Steuerzeichen, die eingefügtes SQL manchmal mitbringt, erscheinen immer als Platzhalter. Alles das steht unter
**Einstellungen → Allgemein**.

## Lange Zeilen und Einrückung

**Lange Zeilen umbrechen** unter **Einstellungen → Allgemein** setzt lange Zeilen in der nächsten Zeile fort, statt
seitlich zu scrollen. Das hilft bei langen `INSERT … VALUES`-Zeilen und erzeugtem SQL. Standardmäßig ist das aus.

:kbd[Tab] und die automatische Einrückung verwenden die **Einrückung** aus den
[Formatierungseinstellungen](#formatierungseinstellungen), damit getipptes und formatiertes SQL zusammenpassen.

## Formatieren

**Formatieren** in der Werkzeugleiste oder :kbd[meta+shift+F] formatiert die ganze Abfrage im Dialekt der Verbindung, eine Klausel pro Zeile. :kbd[meta+Z] macht das rückgängig.
[Variablen](/de/docs/editor/running-queries/#variablen) wie `${von}` bleiben, wie sie sind.

Ein Skript wird Anweisung für Anweisung formatiert, mit einer Leerzeile zwischen Anweisungen, die mit `;` enden. Anderer
Text zwischen den Anweisungen, etwa Zeilen mit `DELIMITER`, `GO` und `/`, bleibt wie geschrieben. Auch Folgendes bleibt
unverändert, und eine Meldung nennt, wie viele Anweisungen nicht formatiert wurden:

- Routinen und Trigger (`CREATE PROCEDURE`, `CREATE FUNCTION`, `CREATE TRIGGER`, PL/SQL-Einheiten);
- prozedurale Blöcke wie `BEGIN … END`, `DO` und `IF … ELSE`;
- Anweisungen, die der Formatierer nicht parsen kann.

In einem `MERGE` beginnt jeder Zweig mit `WHEN … THEN` in einer eigenen Zeile, seine Aktion steht eingerückt darunter.

### Formatierungseinstellungen

Unter **Einstellungen** (Zahnrad in der Tableiste; in der Desktop-App **Colwerk → Einstellungen …**) legst du fest, wie
SQL formatiert wird. Die Auswahl wird in `settings.json` im [Datenverzeichnis](/de/docs/reference/data-directory/)
gespeichert und gilt auch für das SQL, das der [Schemabaum](/de/docs/data/schema-tree/) erzeugt; die Einrückung gilt auch
beim Tippen.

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
Bezeichner ohne Anführungszeichen Groß- und Kleinschreibung. Wer dort ihre Schreibweise ändert, ändert damit, worauf sich
die Abfrage bezieht.

## SQL aus dem Schema

Der [Schemabaum](/de/docs/data/schema-tree/) schreibt SQL für dich: Ein Doppelklick auf eine Tabelle fragt alle ihre
Spalten ab, ein Rechtsklick bietet **SQL erzeugen** mit Vorlagen für `SELECT`, `INSERT`, `UPDATE` und `DELETE`. Die
Vorlagen verwenden die Platzhalter der Engine (`$1`, `?`, `@p1`, `{p1:String}`); `UPDATE` und `DELETE` filtern nach
dem Primärschlüssel.

## Snippets

SQL, das du wieder brauchst, speicherst du als Snippet: Wähle es aus (oder nichts, für den ganzen Tab) und wähle
**Abfrage → Als Snippet speichern …**. Gib ihm einen Namen und optional eine Beschreibung. **Nur für** beschränkt es
auf das SQL der aktuellen Engine; ohne diese Option wird das Snippet bei jeder Verbindung angeboten.

Ein Snippet fügst du auf drei Wegen an der Cursorposition ein: Tippe seinen Namen und wähle es in der
Autovervollständigung, suche es in der Befehlspalette (:kbd[meta+P]) oder öffne **Abfrage → Snippets …**. Im
Snippets-Dialog kannst du sie auch bearbeiten und löschen.

Ein Snippet darf [Variablen](/de/docs/editor/running-queries/#variablen) wie `${tenant_id}` enthalten: Sie bleiben im
eingefügten SQL und werden beim Ausführen abgefragt wie alle anderen.

Um Snippets mit einem Team zu teilen, **exportierst** du sie im Snippets-Dialog als JSON-Datei und **importierst** diese
Datei anderswo. Ein importiertes Snippet ersetzt eines mit gleichem Namen und gleicher Engine; die anderen kommen hinzu.

## Code-Folding

Lange Abfragen klappst du in der Leiste neben den Zeilennummern ein: Ein Klick auf den Pfeil einer Zeile blendet den
Block aus, der dort beginnt, ein Klick auf den Platzhalter (…) zeigt ihn wieder. Blöcke sind CTEs und Unterabfragen
(alles in Klammern über mehrere Zeilen), `BEGIN … END`- und `CASE … END`-Blöcke, mehrzeilige Kommentare und ganze
Anweisungen.

| Tasten                  | Aktion                     |
| ----------------------- | -------------------------- |
| :kbd[meta+alt+\[]       | Block am Cursor einklappen |
| :kbd[meta+alt+\]]       | Block am Cursor ausklappen |
| :kbd[meta+alt+shift+\[] | Alle Blöcke einklappen     |
| :kbd[meta+alt+shift+\]] | Alle Blöcke ausklappen     |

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
