---
title: 'Parquet-Viewer: Parquet-Dateien mit SQL öffnen'
description: Öffne und betrachte Parquet-Dateien mit Colwerk, einem kostenlosen Parquet-Viewer für macOS, Windows und Linux. Frag Parquet, CSV, JSON und Excel mit SQL ab, filtere und joine sie.
---

Colwerk ist ein kostenloser Open-Source-Parquet-Viewer für macOS, Windows und Linux. Er öffnet eine Parquet-Datei als
View in einer In-Memory-Datenbank von DuckDB und zeigt ihre Zeilen in einem Ergebnisgrid, sodass du sie sortieren
und filtern oder die Datei mit SQL abfragen kannst. Derselbe SQL-Editor liest CSV-, TSV-, JSON-, NDJSON- und
Excel-Dateien, auf der Festplatte, in S3, in Google Cloud Storage oder im Web.

[Colwerk herunterladen](/de/#download) · [Dateien und URLs](/de/docs/connections/files/)

## Eine Parquet-Datei öffnen

- **Zieh** die Datei ins Colwerk-Fenster,
- wähle **Ablage → Datendatei abfragen …** oder
- doppelklicke unter macOS und Linux auf die Datei: Colwerk registriert sich für CSV-, TSV-, Parquet-, JSON- und Excel-Dateien
  ([Installieren und aktualisieren](/de/docs/start/install/#nach-der-installation)).

Die Datei öffnet sich in einem neuen Tab mit `select * from "<view>"`, das sofort ausgeführt wird. Die View heißt wie
die Datei: Aus `Sales 2026.parquet` wird `sales_2026`. Gelesen werden die Dateien mit dem
[DuckDB-Treiber](/de/docs/connections/databases/#der-duckdb-treiber), der in Colwerk enthalten ist; sonst muss nichts
installiert werden.

Für eine Datei, die nicht auf deinem Rechner liegt, wähle **Ablage → URL abfragen …** und gib eine `s3://`-, `gs://`-
oder `https://`-Adresse ein. Private Buckets und geschützte URLs brauchen einen S3-Zugriffsschlüssel, einen HMAC-Schlüssel
für Google Cloud Storage oder ein Zugriffstoken; S3-kompatibler Speicher wie MinIO funktioniert über das Feld
**Endpunkt**.

## Die Daten ansehen

Das [Ergebnisgrid](/de/docs/data/result-grid/) zeigt die Zeilen:

- Spalten sortieren, fixieren, ausblenden und filtern oder alle sichtbaren Spalten auf einmal durchsuchen, bei Bedarf
  mit regulären Ausdrücken,
- auf eine Zelle doppelklicken, um den vollständigen Wert zu sehen, verschachtelte Structs und Arrays als JSON formatiert,
- Zeilen als JSON, CSV, Markdown oder SQL-`INSERT` kopieren.

Colwerk liest nur bis zum Zeilenlimit des Tabs (standardmäßig 200 Zeilen) und bricht danach ab
([Zeilenlimit und Timeout](/de/docs/editor/running-queries/#zeilenlimit-und-timeout)).

## Parquet mit SQL abfragen

Jede Datei in einer Datei-Verbindung ist eine View, du kannst sie also wie eine Tabelle filtern, aggregieren und joinen:

```sql
select region, count(*), sum(amount)
from sales_2026
where order_date >= '2026-01-01'
group by region
order by 3 desc
```

Mehrere Dateien in verschiedenen Formaten können in einer Datei-Verbindung liegen und miteinander gejoint werden, zum
Beispiel eine Parquet-Datei mit einer CSV-Nachschlagetabelle. Das Feld **Dateien und URLs** der Verbindung enthält
einen Pfad oder eine URL pro Zeile; jeder Eintrag wird beim Öffnen der Verbindung zu einer View. Abfragen nutzen das
SQL von DuckDB.

## CSV, JSON und Excel

Dieselben Schritte funktionieren für:

| Format | Endungen                                |
| ------ | --------------------------------------- |
| CSV    | `.csv`                                  |
| TSV    | `.tsv`, `.tab`                          |
| JSON   | `.json`, NDJSON als `.ndjson`, `.jsonl` |
| Excel  | `.xlsx`                                 |

Textformate dürfen mit gzip oder Zstandard komprimiert sein.

## Umwandeln und laden

- **Exportiere** ein Abfrageergebnis als Parquet, CSV, Excel, JSON, NDJSON, Markdown oder SQL-`INSERT`. **Gesamtes
  Ergebnis (ohne Limit)** schreibt alle Zeilen, nicht nur die angezeigten ([Ergebnisse exportieren](/de/docs/data/export/)).
- **Importiere** eine Parquet-, CSV-, JSON- oder Excel-Datei mit dem Import-Assistenten in eine Tabelle von PostgreSQL,
  MySQL/MariaDB, SQL Server, Oracle, SAP HANA, ClickHouse, DuckDB oder SQLite ([Daten importieren](/de/docs/data/import/)).
- Für Parquet-Dateien in einem Data Lake liest Colwerk auch [Delta Lake, Apache Iceberg und andere Lakehouses](/de/docs/connections/lakehouses/).

## Auf Mac, Windows und Linux

### Parquet-Viewer für Mac

Colwerk läuft nativ auf Macs mit Apple Silicon und installiert signierte Updates selbst. Im Finder wird Colwerk zum
Öffnen von CSV-, TSV-, Parquet-, JSON- und Excel-Dateien angeboten.

### Parquet-Viewer für Windows

Unter Windows (x64) installiert sich Colwerk mit einem Setup-Programm und aktualisiert sich selbst. Es braucht die
WebView2-Runtime, die in Windows 11 enthalten ist. Zieh Parquet- oder CSV-Dateien ins Fenster oder nutze
**Ablage → Datendatei abfragen …**; Windows bietet Colwerk für diese Dateitypen nicht an.

### Parquet-Viewer für Linux

Unter Linux (x64 und arm64) kommt Colwerk als `.deb`-Paket; der Paketmanager installiert WebKitGTK mit. Neue Versionen
werden in der App angekündigt und wie jedes Paket installiert. Wie auf dem Mac wird Colwerk zum Öffnen von CSV-, TSV-,
Parquet-, JSON- und Excel-Dateien angeboten.

Downloads und Voraussetzungen findest du unter [Installieren und aktualisieren](/de/docs/start/install/).

## Für wen es gedacht ist

Data Engineers und Analysten, die Parquet- oder CSV-Exporte bekommen und sie ansehen, mit SQL prüfen oder in eine
Datenbank laden möchten, ohne ein Skript zu schreiben oder ein Notebook zu starten.

## Grenzen

- Tabellen, die du in einer Datei-Verbindung anlegst, liegen im Arbeitsspeicher und sind weg, wenn Colwerk beendet wird
  oder sich die Einstellungen der Verbindung ändern. Die Views auf die Dateien werden neu angelegt.
- Excel-Dateien im Format `.xls` lassen sich nicht lesen, nur `.xlsx`.
- Eine Datei-Verbindung hat genau einen Satz Zugangsdaten.
- macOS: nur Apple Silicon. Linux: nur `.deb`-Pakete.

Siehe [Bekannte Einschränkungen](/de/docs/reference/limitations/).

## Fragen

### Wie öffne ich eine Parquet-Datei?

Zieh sie ins Colwerk-Fenster oder wähle **Ablage → Datendatei abfragen …**. Colwerk öffnet sie in einem neuen Tab und
zeigt ihre Zeilen mit einem `select * from` auf die View der Datei.

### Kann ich eine Parquet-Datei in S3 öffnen, ohne sie herunterzuladen?

Ja. **Ablage → URL abfragen …** liest `s3://`-, `gs://`- und `https://`-Adressen direkt, mit Zugriffsschlüssel,
HMAC-Schlüssel oder Token für private Daten.

### Kann ich Parquet in CSV oder Excel umwandeln?

Ja. Frag die Datei ab und speichere das Ergebnis dann über die Exportleiste als CSV, Excel oder in einem anderen Format.
Wähle **Gesamtes Ergebnis (ohne Limit)**, um alle Zeilen zu schreiben.

## Loslegen

- [Colwerk herunterladen](/de/#download)
- [Installieren und aktualisieren](/de/docs/start/install/)
- [Dateien und URLs](/de/docs/connections/files/)
- [Ergebnisse exportieren](/de/docs/data/export/)
