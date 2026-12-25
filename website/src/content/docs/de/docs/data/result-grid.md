---
title: Ergebnisgrid
description: Sortiere, filtere, fixiere, verberge Spalten und ändere ihre Breite, sieh dir Werte an, kopiere Zeilen und vergleiche Ergebnisse im Ergebnisgrid von Colwerk.
sidebar:
  order: 2
---

Ergebnisse erscheinen in einem Grid unter dem Editor. Die Statuszeile zeigt die Anzahl der Zeilen, die Dauer und ob das
Ergebnis am Zeilenlimit abgeschnitten wurde; **Mehr laden** hängt dann die nächsten Zeilen an (siehe
[Zeilenlimit und Timeout](/de/docs/editor/running-queries/#zeilenlimit-und-timeout)).

## Große Ergebnisse

Das Grid hält ein Ergebnis im Speicher, daher begrenzt Colwerk, was es lädt:

- Ein Tab lädt höchstens 500.000 Zeilen eines Ergebnisses. Dann weicht **Mehr laden** einem Hinweis: Exportiere das
  gesamte Ergebnis, das die Datenbank direkt in die Datei schreibt.
- Eine Ausführung liefert über alle ihre Ergebnisse zusammen etwa 50 Millionen Zeichen (ebenso eine Seite von **Mehr
  laden**). Zeilen darüber hinaus fehlen, und das Ergebnis gilt als am Zeilenlimit abgeschnitten, sodass **Mehr laden**
  oder der Export des gesamten Ergebnisses sie trotzdem erreichen.
- Ein Wert mit mehr als 65.536 Zeichen kommt gekürzt im Grid an; die Zelle endet mit …, und ihr Tooltip nennt die volle
  Länge. Anzeigen, Kopieren oder Bearbeiten der Zelle lädt den vollständigen Wert, sodass eine Änderung nie den
  gekürzten Wert zurückschreibt. Colwerk hält vollständige Werte eine Zeit lang vor; nach vielen großen Ergebnissen
  führe die Abfrage erneut aus.
- Ein Ergebnis mit mehr als 50.000 Zeilen wird freigegeben, wenn sein Tab fünf Minuten im Hintergrund war, außer das Grid
  hat ungespeicherte Änderungen. Die Abfrage bleibt im Tab; führe sie erneut aus, um das Ergebnis zu sehen.

## Spalten

Ein Klick auf einen Spaltennamen sortiert nach der Spalte, ein zweiter absteigend, ein dritter hebt die Sortierung auf.
Ein Rechtsklick oder der Pfeil, der beim Darüberfahren mit der Maus rechts im Spaltenkopf erscheint, öffnet ihr Menü:

- **Aufsteigend sortieren** / **Absteigend sortieren**, **Sortierung aufheben**. Zahlen, die als Text gespeichert sind
  (`BIGINT`, `DECIMAL`), werden als Zahlen sortiert, anderer Text in natürlicher Reihenfolge („2“ vor „10“); `NULL`
  steht immer am Ende.
- **Links fixieren** / **Rechts fixieren**, **Fixierung lösen**.
- **Filtern …**: zeigt nur Zeilen, deren Wert in dieser Spalte den Text enthält.
- **Profil …**: siehe [Spaltenprofil](#spaltenprofil).
- **Ausblenden**. Der Button im Kopf der Spalte `#` blendet Spalten ein und aus.

Zieh am Rand eines Spaltenkopfs, um die Breite zu ändern; ein Doppelklick setzt sie zurück. Sortierung, Filter und
Layout werden zurückgesetzt, wenn ein neues Ergebnis kommt.

## Suche

:kbd[meta+F], während das Ergebnis den Fokus hat, oder die Lupe in der Statuszeile öffnet die Suche über dem Grid. Sie
durchsucht die sichtbaren Spalten und hebt die Zellen hervor, die den Text enthalten, ohne Beachtung der
Groß-/Kleinschreibung. **Enter** und die Pfeil-Buttons springen zum nächsten Treffer, :kbd[shift+enter] im Suchfeld zum
vorherigen; der Treffer wird ausgewählt. **Esc** schließt die Suche.

- **Groß-/Kleinschreibung beachten**, **Ganzes Wort** und **Regulärer Ausdruck** funktionieren wie in der Suche des
  Editors. Ein ungültiger regulärer Ausdruck wird rot angezeigt.
- **Nur Zeilen mit Treffern** blendet die übrigen Zeilen aus; die Statuszeile zeigt dann die Anzahl der verbliebenen
  Zeilen.
- Die Suche zählt höchstens 10.000 Treffer (**10.000+ Treffer**).

Neben einem angehefteten Ergebnis (**Vergleichen**) gilt die Suche für beide Grids; die Trefferzahl und die Pfeile
gehören zum aktuellen Ergebnis.

## Werte

| Wert                  | Angezeigt als           |
| --------------------- | ----------------------- |
| `NULL`                | _NULL_, kursiv          |
| `BIGINT`, `DECIMAL`   | exakt, als Text         |
| Datum und Zeitstempel | ISO 8601                |
| Binärdaten            | Hex, beginnend mit `0x` |
| JSON, Arrays, Structs | JSON                    |
| Geometrien            | WKT                     |

Langer Text wird in der Zelle gekürzt. Doppelklicke auf eine Zelle (oder **Wert anzeigen …** im Kontextmenü), um den
vollständigen Wert zu sehen (JSON formatiert) und ihn zu kopieren.

### Anzeigeeinstellungen

**Einstellungen → Anzeige** ändert, wie das Grid Werte und Zeilen zeigt; die Tabelle oben nennt die Vorgaben. Nur die
Anzeige ändert sich: Kopieren, Exportieren, Suchen, Filtern und Bearbeiten verwenden die Werte unverändert, eine
formatierte Zahl oder ein formatiertes Datum wird also nie zurückgelesen.

| Einstellung       | Optionen                                                                                            |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| Datum und Uhrzeit | ISO 8601, die Systemsprache oder je ein eigenes Muster für Datum, Uhrzeit und Zeitstempel           |
| Zeitzone          | UTC oder Ortszeit, für Zeitstempel mit Zeitzone                                                     |
| Zahlen            | ohne Tausendertrennzeichen oder mit den Tausender- und Dezimaltrennzeichen der Systemsprache        |
| Nachkommastellen  | eine feste Anzahl (0 bis 10) für Gleitkomma- und Dezimalwerte; leer lässt sie unverändert           |
| NULL              | _NULL_ kursiv, eine leere Zelle oder ein eigener Text wie `<null>` oder `∅`, abgeblendet und kursiv |
| Zeilendichte      | normal oder kompakt                                                                                 |
| Zebrastreifen     | jede zweite Zeile hinterlegt (standardmäßig an)                                                     |

Ein eigenes Muster kennt `yyyy` (Jahr), `yy`, `MM` (Monat), `M`, `dd` (Tag), `d`, `HH` (Stunde 0–23), `H`, `hh` (Stunde
1–12), `h`, `mm` (Minute), `ss` (Sekunde), `SSS` (Sekundenbruchteile, so viele Stellen wie `S`) und `a` (AM/PM); Text in
einfachen Anführungszeichen wird wörtlich übernommen: `dd.MM.yyyy 'um' HH:mm`. Welche Spalten Datumswerte und Zahlen
enthalten, folgt aus ihrem Datentyp; Werte, die das Format nicht lesen kann, etwa `infinity`, bleiben unverändert. Eine
formatierte Zelle zeigt ihren Rohwert als Tooltip.

## Zellen auswählen

Zieh über Zellen oder klicke eine an und eine andere mit gedrückter Umschalttaste, um einen Bereich auszuwählen. Ab zwei
Zellen zeigt die Statuszeile die **Anzahl** der Werte, die nicht `NULL` sind, und für Zahlen ihre **Summe** und ihren
**Mittelwert**; `BIGINT`- und `DECIMAL`-Werte werden exakt summiert.

:kbd[meta+C] (oder **Auswahl kopieren** im Kontextmenü) kopiert den Bereich als tabulatorgetrennten Text, der sich in
Excel, Numbers oder Google Sheets als Zellen einfügen lässt. `NULL` wird zu einer leeren Zelle.
Ab zwei Zellen enthält die Kopie außerdem eine formatierte Tabelle mit den Spaltennamen als Kopfzeile, die
Mailprogramme, Word, Google Docs, Confluence oder Notion einfügen; dort sieht `NULL` aus wie im Grid.
Tabellenkalkulationen, die die formatierte Kopie bevorzugen, zeigen ebenfalls Kopfzeile und `NULL`; füge ohne
Formatierung ein, um nur die Werte zu übernehmen.

## Datensatzansicht

**Zeile als Datensatz anzeigen** im Kontextmenü oder :kbd[shift+Enter] bei ausgewählter Zelle zeigt die Zeile als
Formular: eine Zeile pro Spalte mit Name, Typ und vollem Wert. Die Pfeile wechseln zur vorherigen und nächsten Zeile, in
der Reihenfolge und mit dem Filter des Grids. Lässt sich das Ergebnis [bearbeiten](/de/docs/data/editing/), klicke auf
einen Wert, um ihn zu ändern.

## Transponieren

Der Pfeil-Button in der Statuszeile vertauscht Zeilen und Spalten: Jede Spalte wird zu einer Zeile, jede Zeile zu einer
Spalte, nummeriert ab 1. Das eignet sich für breite Ergebnisse mit wenigen Zeilen, etwa einem einzelnen Datensatz mit
vielen Spalten. Es funktioniert für Ergebnisse mit bis zu 200 Zeilen; ein transponiertes Ergebnis lässt sich nicht
bearbeiten.

## Spaltenprofil

**Profil …** im Menü einer Spalte zeigt für die geladenen Zeilen:

- die Anzahl verschiedener Werte, Anzahl und Anteil der `NULL`s, Minimum und Maximum,
- die fünf häufigsten Werte mit ihrer Anzahl,
- ein Histogramm von Zahlen, Datumswerten und Zeitstempeln.

Wurde das Ergebnis am Zeilenlimit abgeschnitten, beziehen sich diese Zahlen nur auf die geladenen Zeilen. Liest die
Abfrage eine einzige Tabelle oder Materialized View, ergänzt der Dialog die Statistik der Spalte in dieser Tabelle,
aus dem Katalog oder einer kleinen Stichprobe (siehe [Spaltenstatistik](/de/docs/data/statistics/)). Auf DuckDB
(und den Datei- und Lakehouse-Verbindungen, die darauf laufen) führt der Dialog die Anweisung zusätzlich unter
`SUMMARIZE` erneut aus, in einer eigenen Sitzung, und zeigt dessen Statistik über das gesamte Ergebnis: ungefähre
Anzahl verschiedener Werte, `NULL`-Anteil, Minimum, Maximum, Mittelwert, Standardabweichung und Quartile.

## Kopieren

Rechtsklick auf eine Zeile: **Wert kopieren**, **Auswahl kopieren**, **Datensatz als JSON kopieren**, **CSV**,
**Markdown** oder **SQL INSERT**. CSV verwendet Trennzeichen und Anführungszeichen aus den
[CSV-Einstellungen](/de/docs/data/export/#csv-einstellungen).

**Kopieren als** in der Exportleiste kopiert das ganze Ergebnis als Markdown, JSON oder SQL INSERT, genau so, wie das
Grid es zeigt: sichtbare Spalten in ihrer Reihenfolge, Zeilen sortiert und gefiltert. Es kopiert höchstens eine Million
Zellen; lange Werte, die das Grid gekürzt hält, bleiben in der Kopie gekürzt, der Export schreibt sie vollständig.

## Mehrere Ergebnisse und angeheftete Ergebnisse

Ein Skript, das mehrere Ergebnisse liefert, zeigt **Ergebnis 1**, **Ergebnis 2** … in der Statuszeile.

**Ergebnis anheften** behält das aktuelle Ergebnis im Tab, während du andere Abfragen ausführst. Klicke auf eine
Stecknadel, um es wieder anzusehen, oder auf **Vergleichen**, um es neben dem aktuellen Ergebnis zu sehen, mit
gemeinsamer Suche. Angeheftete Ergebnisse lassen sich exportieren und kopieren, aber nicht bearbeiten; sie bleiben
nicht erhalten, wenn Colwerk beendet wird. Ein Tab behält bis zu fünf angeheftete Ergebnisse.

## Bearbeiten

Stammt das Ergebnis aus einer einzigen Tabelle mit Schlüssel, kannst du es direkt im Grid bearbeiten. Siehe
[Zeilen bearbeiten](/de/docs/data/editing/).
