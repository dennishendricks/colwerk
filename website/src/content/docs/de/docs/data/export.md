---
title: Ergebnisse exportieren
description: Speichere Abfrageergebnisse als CSV, Parquet, Excel, JSON, NDJSON, Markdown oder SQL-INSERT-Anweisungen, auch das vollständige Ergebnis ohne Limit.
sidebar:
  order: 4
---

Die Exportleiste unter dem Ergebnis speichert es in eine Datei: Wähle das Format, dann **Speichern unter …** (oder
**Ablage → Ergebnis speichern unter …**). Colwerk schreibt die Datei selbst direkt auf die Festplatte, daher laufen
auch große Exporte nie durch das Fenster. Dabei entsteht zuerst eine temporäre Datei, die am Ende umbenannt wird:
Ein fehlgeschlagener oder abgebrochener Export lässt eine vorhandene Datei unverändert. Eine temporäre Datei, die nach
einem Absturz übrig bleibt, entfernt der nächste Start. **Abbrechen** in der
Werkzeugleiste stoppt einen laufenden Export.

Bei DuckDB-, Lakehouse- und Dateiverbindungen schreibt DuckDB das gesamte Ergebnis als CSV oder Parquet selbst, das ist
um ein Mehrfaches schneller. Colwerk schreibt die Zeilen stattdessen, wenn der Export maskiert wird, die CSV-Kodierung
UTF-16 LE oder Windows-1252 ist oder das Ergebnis Spalten wie Listen, Structs oder Intervalle hat. Der Inhalt der Datei
ist in beiden Fällen gleich.

Während der Export läuft, zeigt die Statusleiste über dem Ergebnis, wie weit er ist: einen Balken mit den geschriebenen
Zeilen, wenn deren Anzahl bekannt ist, etwa bei den angezeigten Zeilen, sonst die bisher geschriebenen Zeilen, die Größe
der Datei und die Zeilen pro Sekunde. Schreibt DuckDB die Datei selbst, ist nur die Größe bekannt.

## Angezeigte Zeilen oder gesamtes Ergebnis

Wurde das Ergebnis am [Zeilenlimit](/de/docs/editor/running-queries/#zeilenlimit-und-timeout) abgeschnitten, wähle,
was gespeichert wird:

- **Angezeigte Zeilen**: die bereits geladenen Zeilen, lange Werte vollständig, auch wo das Grid sie gekürzt hält. Sind
  es zu viele, um sie dem Server auf einmal zu übergeben, liest Colwerk stattdessen dieselbe Anzahl Zeilen erneut aus der
  Datenbank (nur bei lesenden Anweisungen; ohne `ORDER BY` kann die Datenbank andere Zeilen liefern).
- **Gesamtes Ergebnis (ohne Limit)**: Colwerk führt die Anweisung in der Sitzung des Tabs erneut aus, ohne Limit, und
  streamt jede Zeile in die Datei. Nur für lesende Anweisungen. In einem Skript funktioniert das für die Anweisung des
  angezeigten Ergebnisses, aber nicht, wenn MySQL oder SQL Server mehrere Anweisungen als einen Batch ausgeführt haben.

Der Export schreibt das Ergebnis so, wie die Abfrage es geliefert hat, mit allen Spalten in ihrer ursprünglichen
Reihenfolge. Sortierung, Filter und ausgeblendete Spalten des Grids gelten für **Kopieren als**, nicht für die Datei.

## Personenbezogene Daten maskieren

**PII maskieren** in der Exportleiste maskiert Spalten mit personenbezogenen Daten, etwa E-Mail-Adressen oder Namen, in
der Datei. Welche Spalten das sind, legst du in den Einstellungen fest; siehe
[Personenbezogene Daten maskieren](/de/docs/data/masking/).

## Formate

| Format     | Details                                                                                                                                                                  |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| CSV        | Jedes Feld in Anführungszeichen, CRLF-Zeilenenden, `NULL` als leeres Feld. Trennzeichen, Anführungszeichen und Kodierung wie in den [Einstellungen](#csv-einstellungen). |
| Parquet    | Typisierte Spalten (Boolean, Ganzzahlen, Gleitkomma, Decimal, Datum, Uhrzeit, Zeitstempel, UUID); eine Spalte mit Werten, die nicht passen, wird zu Text.                |
| Excel      | Ein Blatt mit fixierter Kopfzeile; Zahlen, Datums- und Zeitwerte typisiert. Zahlen mit mehr als 15 Stellen bleiben Text, damit jede Stelle erhalten bleibt.              |
| JSON       | Ein Array von Objekten.                                                                                                                                                  |
| NDJSON     | Ein Objekt pro Zeile.                                                                                                                                                    |
| Markdown   | Eine Tabelle.                                                                                                                                                            |
| SQL INSERT | `INSERT`-Anweisungen im Dialekt der Verbindung.                                                                                                                          |

### Komprimierung

CSV, JSON, NDJSON, Markdown und SQL INSERT lassen sich schon beim Schreiben komprimieren: Wähle neben dem Format
**gzip (.gz)** oder **Zstandard (.zst)**. Der vorgeschlagene Dateiname bekommt die passende Endung, z. B.
`export.csv.gz`. Komprimierte CSV-, JSON- und NDJSON-Dateien kannst du [importieren](/de/docs/data/import/) und
[abfragen](/de/docs/connections/files/), ohne sie zu entpacken. Parquet- und Excel-Dateien sind bereits komprimiert.

### CSV-Einstellungen

Öffne **Einstellungen** (Zahnrad in der Tab-Leiste; in der Desktop-App **Colwerk → Einstellungen …**), um festzulegen,
wie CSV geschrieben wird. Die Auswahl wird in `settings.json` im [Datenverzeichnis](/de/docs/reference/data-directory/)
gespeichert und gilt für jeden CSV-Export und für **Datensatz als CSV kopieren** im Ergebnisgrid.

| Einstellung          | Optionen                                                        | Standard      |
| -------------------- | --------------------------------------------------------------- | ------------- |
| Trennzeichen         | Semikolon `;`, Komma `,`, Tabulator, senkrechter Strich `\|`    | Semikolon     |
| Anführungszeichen    | Doppelt `"` oder einfach `'`                                    | Doppelt       |
| Maskierung           | Anführungszeichen verdoppeln (`""`) oder Backslash (`\"`, `\\`) | Verdoppeln    |
| Zeichenkodierung     | UTF-8 mit BOM, UTF-8, UTF-16 LE (mit BOM), Windows-1252         | UTF-8 mit BOM |
| Vor Formeln schützen | Ein oder aus                                                    | Aus           |

Mit Backslash werden auch Backslashes in den Werten verdoppelt. Windows-1252 deckt westeuropäische Sprachen ab; andere
Zeichen, etwa Emoji, werden zu `?`. Excel öffnet UTF-8 mit BOM und UTF-16 LE, ohne nach der Kodierung zu fragen.

**Vor Formeln schützen** setzt `'` vor Text, der mit `=`, `+`, `-` oder `@` beginnt. Excel und andere
Tabellenkalkulationen zeigen ihn dann als Text an, statt ihn als Formel auszuführen. Zahlen wie `-12.50` bleiben
unverändert. Schalte die Option ein, wenn die Daten aus nicht vertrauenswürdigen Quellen stammen und die Datei in einer
Tabellenkalkulation geöffnet wird; ist sie aus, werden die Werte unverändert geschrieben.

### SQL INSERT

- **Zieltabelle**: standardmäßig die Tabelle, aus der die Abfrage liest, sonst `export_table`. Bis zu drei Teile
  (`database.schema.table`).
- **Zeilen je INSERT**: Standard 100 (bis 10.000, auf SQL Server bis 1.000).

Binärwerte werden zu Literalen des Dialekts. Arrays, Structs und Maps werden als JSON-Text geschrieben; solche Spalten
brauchen beim Laden der Datei eventuell einen Cast. Auf MySQL und MariaDB werden Strings mit Backslash als Hex geschrieben
(`_utf8mb4 X'…'`), damit die Datei gleich geladen wird, ob der Server mit `NO_BACKSLASH_ESCAPES` läuft oder nicht.

### Grenzen von Excel

Ein Excel-Blatt fasst höchstens 1.048.576 Zeilen und 16.384 Spalten, eine Zelle höchstens 32.767 Zeichen. Die
Excel-Dateien von Colwerk sind auf 4 GB begrenzt. Größere Ergebnisse exportierst du als CSV oder Parquet.

## Kopieren statt speichern

**Kopieren als** kopiert das Ergebnis als Markdown, JSON oder SQL INSERT in die Zwischenablage, genau so, wie das
Grid es zeigt. Einzelne Zeilen lassen sich über ihr Kontextmenü kopieren (siehe
[Ergebnisgrid](/de/docs/data/result-grid/#kopieren)).
