---
title: Dateien und URLs
description: CSV-, TSV-, Parquet-, JSON- und Excel-Dateien auf der Festplatte, auf S3, Google Cloud Storage oder im Web mit SQL in Colwerk abfragen.
sidebar:
  order: 4
---

Colwerk fragt Datendateien mit DuckDB ab. Jede Datei oder URL wird zu einer View in einer In-Memory-DuckDB-Datenbank,
der Datei-Verbindung, und lässt sich dort mit SQL abfragen und joinen.

Unterstützte Formate: CSV, TSV (`.tsv`, `.tab`), Parquet, JSON, NDJSON (`.ndjson`, `.jsonl`) und Excel (`.xlsx`, nicht
`.xls`). Textformate dürfen mit gzip (`.gz`) oder Zstandard (`.zst`) komprimiert sein.

## Eine Datei abfragen

- **Zieh** Dateien auf das Colwerk-Fenster, oder
- wähle **Ablage → Datendatei abfragen …**, oder
- wähle **Ablage → URL abfragen …** für eine Datei auf S3 (`s3://`), Google Cloud Storage (`gs://`) oder einem
  Webserver (`https://`).

Jede Datei öffnet sich in einem neuen Tab mit `select * from "<view>"`, das sofort ausgeführt wird. Colwerk fügt die
Dateien der Datei-Verbindung des aktuellen Tabs hinzu, sonst der ersten Datei-Verbindung, sonst einer neuen namens
**Dateien**. Gelesen werden die Dateien mit dem enthaltenen
[DuckDB-Treiber](/de/docs/connections/databases/#der-duckdb-treiber).

Der Name der View ist der Dateiname ohne Endung in Kleinbuchstaben, wobei andere Zeichen durch `_` ersetzt werden (eine
führende Ziffer bekommt das Präfix `t_`, Duplikate bekommen `_2`, `_3` …).

## Die Datei-Verbindung

Wie jede Verbindung lässt sich auch eine Datei-Verbindung bearbeiten. Ihr Feld **Dateien und URLs** enthält einen
absoluten Pfad oder eine URL pro Zeile; jeder Eintrag wird beim Öffnen der Verbindung zu einer View.

Um private Buckets oder geschützte URLs zu lesen, wähle eine **Anmeldung**:

| Option                              | Felder                                                                         |
| ----------------------------------- | ------------------------------------------------------------------------------ |
| Keine                               |                                                                                |
| S3-Zugriffsschlüssel                | Access-Key-ID, Secret Access Key, AWS-Region (Standard `us-east-1`), Endpunkt. |
| Google-Cloud-Storage-HMAC-Schlüssel | HMAC-Schlüssel-ID und HMAC-Secret.                                             |
| Zugriffstoken                       | Wird als Bearer-Token an `https://`-Quellen gesendet.                          |

Der **Endpunkt** verweist auf S3-kompatiblen Speicher wie MinIO (`minio.example.com:9000`); leer bedeutet AWS. Pro
Datei-Verbindung gibt es einen Satz Zugangsdaten.

:::note
Tabellen, die du in einer Datei-Verbindung anlegst, liegen im Speicher und sind weg, wenn Colwerk beendet wird oder sich
die Einstellungen der Verbindung ändern. Die Views über den Dateien werden neu angelegt.
:::

## In einer DuckDB-Datei speichern

Um die Daten zu behalten, klick auf **Als DuckDB-Datei speichern …** (der Laufwerk-Button im Kopf des Schemabaums) und
wähle eine Datei. Jede Tabelle und View der Datei-Verbindung wird zu einer Tabelle dieser DuckDB-Datei, Views über
Dateien werden also mit ihren Daten gespeichert und brauchen die Dateien nicht mehr. Eine vorhandene DuckDB-Datei behält
ihre übrigen Tabellen; Tabellen gleichen Namens werden ersetzt. **Als Verbindung öffnen** in der folgenden Meldung fügt
die Datei als DuckDB-Verbindung hinzu.

Um eine Datei stattdessen in eine Datenbanktabelle zu laden, nutze den [Datenimport](/de/docs/data/import/).
