---
title: Erste Schritte
description: Eine Verbindung anlegen, eine Abfrage ausführen und sich im Colwerk-Fenster zurechtfinden.
sidebar:
  order: 3
---

## Verbindung anlegen

Klicke in der Verbindungsliste oben in der Seitenleiste auf **Neu** (oder **Ablage → Neue Verbindung …**). Wähle das
Datenbanksystem, gib Host, Port, Datenbank, Benutzer und Passwort ein, klicke auf **Testen** und dann auf
**Speichern**. Die Details zu jeder Datenbank stehen unter [Datenbanken](/de/docs/connections/databases/).

Du nutzt DBeaver, Beekeeper Studio, Azure Data Studio, eine `.pgpass`-Datei oder dbt? Dann [importiere deine
Verbindungen](/de/docs/connections/import/).

Eine DuckDB- oder SQLite-Datei öffnest du mit einem Doppelklick oder indem du sie auf das Fenster ziehst.

## Abfrage ausführen

1. Wähle die Verbindung in der Seitenleiste. Der Schemabaum darunter zeigt ihre Schemas und Tabellen.
2. Drücke :kbd[meta+T] für einen neuen Tab. Er nutzt die gewählte Verbindung und Datenbank.
3. Tippe eine Abfrage und drücke :kbd[meta+Enter]. Colwerk führt die Anweisung unter dem Cursor aus oder, falls
   vorhanden, die Auswahl.

Ein Doppelklick auf eine Tabelle im Schemabaum fragt alle ihre Spalten ab. :kbd[meta+P] findet jede Tabelle oder View
über ihren Namen.

Neue Tabs starten mit einem Limit von 200 Zeilen und einem Timeout von 60 Sekunden: genug, um deine Daten zu sehen, und
zu wenig, um den Server zu belasten. Beides lässt sich in der Werkzeugleiste jedes Tabs ändern; die Vorgaben für neue
Tabs stehen im Abschnitt **Editor** der Einstellungen.

## Das Fenster

- **Seitenleiste:** die Verbindungsliste, die Datenbankauswahl und der [Schemabaum](/de/docs/data/schema-tree/).
  :kbd[meta+B] blendet sie ein oder aus.
- **Tableiste:** ein Tab pro Abfrage, jeder mit seiner eigenen Datenbanksitzung. Die Schaltflächen rechts öffnen den
  [Vergleich](/de/docs/data/compare/), den [Verlauf](/de/docs/editor/tabs/#abfrageverlauf), die Designauswahl und
  die Übersicht der Tastenkürzel. Im Browser gibt es dort außerdem Schaltflächen für die [MCP-Einrichtung](/de/docs/mcp/),
  die [Tutorials](#tutorials), die [Einstellungen](/de/docs/reference/data-directory/#einstellungen) und den Dialog
  „Über Colwerk“; in der Desktop-App stehen sie im Menü.
- **Werkzeugleiste:** die Verbindung des Tabs, die Schaltflächen **Ausführen**, **Formatieren** und **Abbrechen** sowie
  rechts Zeilenlimit und Timeout (bei einer offenen Transaktion außerdem **Commit** und **Rollback**).
- **Editor** oben, **[Ergebnisgrid](/de/docs/data/result-grid/)** unten.

Drücke **?** für alle Tastenkürzel oder sieh dir die [Übersicht der Tastenkürzel](/de/docs/reference/shortcuts/) an.

## Tutorials

Kurze geführte Touren zeigen Colwerk Funktion für Funktion. Viele davon nutzen eine Demo-Datenbank, eine
DuckDB-Datenbank im Arbeitsspeicher mit Beispieldaten, damit du alles ohne eigene Daten ausprobieren kannst. Colwerk
legt sie als Verbindung namens **Colwerk Demo** an (manche Touren fügen Varianten davon hinzu), sobald eine Tour sie
braucht, auch erneut, nachdem du sie gelöscht hast. Lösche diese Verbindungen, wenn du sie nicht mehr brauchst. Die
Demodaten werden bei jedem Neustart neu erzeugt; Änderungen aus einer Tour bleiben unter Umständen bis dahin erhalten.

Beim Start bieten Benachrichtigungen unten rechts die drei wichtigsten Tutorials an, die du noch nicht abgeschlossen
hast. **Starten** beginnt eines und blendet die übrigen Angebote aus; nach jedem beendeten Tutorial erscheint das
nächste davon wieder. **Nicht mehr anzeigen** blendet eines dauerhaft aus, die Schließen-Schaltfläche nur bis zum
nächsten Start; weitere Tutorials werden ab dem nächsten Start angeboten. Alle Tutorials findest du unter
**Hilfe → Tutorials**, nach Thema gruppiert (im Browser hinter dem Doktorhut in der Tableiste). Colwerk merkt sich in
`tours.json` im [Datenverzeichnis](/de/docs/reference/data-directory/), welche Tutorials du abgeschlossen hast.

## Sprache und Darstellung

Colwerk gibt es auf Englisch und Deutsch. Es folgt der Systemsprache; im Menü **Darstellung** kannst du sie wechseln.
Das Design (wie System, hell oder dunkel) wählst du im selben Menü oder über die Sonne/Mond-Schaltfläche in der
Tableiste. :kbd[meta++] und :kbd[meta+−] ändern die Schriftgröße von Editor und Ergebnisgrid, :kbd[meta+0] setzt sie
zurück.
