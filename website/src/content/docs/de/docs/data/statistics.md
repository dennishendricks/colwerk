---
title: Spaltenstatistik
description: Ein Überblick über die Spalten einer Tabelle aus der Optimizer-Statistik der Datenbank oder einer kleinen Stichprobe, ohne die ganze Tabelle zu lesen.
sidebar:
  order: 8
---

Klicke mit der rechten Maustaste auf eine Tabelle oder Materialized View im Schemabaum und wähle **Spaltenstatistik**.
Für jede Spalte zeigt eine Zeile:

- den Anteil der `NULL`-Werte,
- die Anzahl verschiedener Werte,
- Minimum und Maximum,
- die häufigsten Werte mit ihrem Anteil an den Zeilen,
- woher die Werte stammen.

Colwerk liest nie die ganze Tabelle und erhebt selbst keine Statistiken.

## Woher die Werte stammen

Datenbanken führen Statistiken über ihre Tabellen für den Optimizer. Colwerk liest sie zuerst aus dem Katalog, was
nicht mehr kostet als eine Schemaabfrage:

| Engine                     | Katalogstatistik                                                                                                 |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| PostgreSQL                 | `pg_stats`: `NULL`-Anteil, verschiedene Werte, häufigste Werte, Histogrammgrenzen (Minimum und Maximum)          |
| Oracle                     | `ALL_TAB_COLUMNS`: Anzahl `NULL`, verschiedene Werte, Minimum und Maximum von Zahlen und Zeichenketten           |
| SQL Server                 | Die Histogramme der Statistikobjekte (Indizes und automatisch angelegte Statistiken), ab SQL Server 2016 SP1 CU2 |
| SAP HANA                   | Verschiedene Werte von Column-Store-Tabellen (`M_CS_COLUMNS`)                                                    |
| MySQL                      | Histogramme aus `ANALYZE TABLE … UPDATE HISTOGRAM`                                                               |
| MariaDB                    | `mysql.column_stats`, gefüllt von `ANALYZE TABLE … PERSISTENT FOR ALL`                                           |
| SQLite, DuckDB, ClickHouse | keine                                                                                                            |

Die Spalte **Quelle** unterscheidet sie:

- **Katalog**: Schätzwerte für die ganze Tabelle, Stand der letzten Erhebung durch die Datenbank (oben angezeigt).
- **Stichprobe**: Der Katalog enthält nichts zu der Spalte. Colwerk liest höchstens 10.000 Zeilen: zufällige Seiten, wo
  die Engine das kann (`TABLESAMPLE` bei PostgreSQL, SQL Server, SAP HANA und DuckDB, `SAMPLE BLOCK` bei Oracle), sonst
  die ersten Zeilen. Die Anzahl verschiedener Werte bezieht sich dann nur auf die Stichprobe.
- **Katalog + Stichprobe**: Der Katalog hat einen Teil der Zahlen, die Stichprobe ergänzt den Rest.

Hat der Katalog gar keine Statistik zu der Tabelle, zeigt der Dialog die Anweisung, die sie erheben würde, etwa
`analyze "public"."orders"`. Colwerk führt sie nicht aus: Das Erheben liest die ganze Tabelle und kann Ausführungspläne
ändern; darüber entscheidet, wer die Datenbank betreibt.

Views fehlen: Sie haben keine Statistik, und eine Stichprobe einer View kann bedeuten, sie ganz zu berechnen.

## Im Spaltenprofil

Liest eine Abfrage eine einzige Tabelle, ergänzt das [Spaltenprofil](/de/docs/data/result-grid/#spaltenprofil) des
Ergebnisgrids die Statistik der Spalte in dieser Tabelle, mit denselben Quellen.

## Für KI-Assistenten

Das MCP-Tool `column-stats` liefert dieselbe Statistik (siehe [MCP-Tools](/de/docs/mcp/tools/)). Maskierte Spalten
behalten ihren `NULL`-Anteil und die Anzahl verschiedener Werte, aber keine Werte: Minimum, Maximum und die häufigsten
Werte fehlen.
