---
title: DuckDB-GUI für Mac, Windows und Linux
description: Colwerk ist eine kostenlose Open-Source-GUI für DuckDB auf dem Desktop. Öffne .duckdb-Dateien per Doppelklick, frag Parquet, CSV und Lakehouses ab, bearbeite Zeilen und exportiere Ergebnisse.
---

Colwerk ist eine kostenlose Open-Source-GUI für DuckDB unter macOS, Windows und Linux. Es öffnet `.duckdb`-Dateien per
Doppelklick, fragt Parquet-, CSV-, JSON- und Excel-Dateien sowie Lakehouses mit dem SQL von DuckDB ab und läuft
komplett auf deinem Rechner. Colwerk begann als Desktop-Client für DuckDB, und DuckDB steckt bis heute hinter den
Funktionen für Dateien, Lakehouses und Import.

[Colwerk herunterladen](/de/#download) oder die [Verbindungseinstellungen für DuckDB](/de/docs/connections/databases/#duckdb) lesen.

## Was du mit DuckDB in Colwerk tun kannst

- **Eine Datenbankdatei direkt öffnen**: Doppelklick auf eine `.duckdb`-Datei, die Datei ins Fenster ziehen oder
  **Ablage → Öffnen …** wählen. Colwerk wählt die vorhandene Verbindung zu dieser Datei aus oder legt eine an. Lass den
  Pfad leer oder nutze `:memory:` für eine In-Memory-Datenbank, die sich die Tabs der Verbindung teilen. Siehe
  [Datenbanken](/de/docs/connections/databases/#dateien-direkt-öffnen).
- **Ohne Einrichtung starten**: Die native Bibliothek von DuckDB ist Teil von Colwerk, du musst also nichts
  installieren. DuckDB lädt die Erweiterungen für Excel, HTTP, S3 und die Lakehouse-Formate bei der ersten Nutzung selbst.
  Siehe [Der DuckDB-Treiber](/de/docs/connections/databases/#der-duckdb-treiber).
- **Datendateien mit SQL abfragen**: CSV-, TSV-, Parquet-, JSON-, NDJSON- oder Excel-Dateien ins Fenster ziehen oder
  eine URL auf S3, Google Cloud Storage oder im Web abfragen. Jede Datei wird zu einer View, die du mit anderen joinen
  kannst. Siehe [Dateien und URLs](/de/docs/connections/files/) und den [Parquet-Viewer](/de/parquet-viewer/).
- **Lakehouses lesen**: Apache Iceberg, Delta Lake, Databricks Unity Catalog und Microsoft Fabric OneLake, abgefragt
  mit dem SQL von DuckDB. Siehe [Lakehouses](/de/docs/connections/lakehouses/).
- **SQL mit Autovervollständigung** und Formatierung schreiben und Pläne mit `EXPLAIN` und `EXPLAIN ANALYZE` lesen.
  Siehe [Der Editor](/de/docs/editor/) und [Ausführungspläne](/de/docs/editor/plans/).
- **Zeilen im Ergebnis bearbeiten**, ein `UPDATE` oder `DELETE` vorher mit einem Probelauf prüfen und alle Änderungen
  in einer Transaktion speichern. Siehe [Zeilen bearbeiten](/de/docs/data/editing/) und
  [Schutzfunktionen](/de/docs/editor/safety/).
- **Daten importieren und exportieren**: CSV-, JSON-, Excel- oder Parquet-Dateien und Tabellen anderer Verbindungen in
  DuckDB importieren und Ergebnisse als Parquet, CSV, Excel, JSON oder SQL-`INSERT` exportieren. Siehe
  [Daten importieren](/de/docs/data/import/) und [Ergebnisse exportieren](/de/docs/data/export/).
- **Tabellendaten vergleichen** zwischen zwei Verbindungen und ein Sync-Skript erhalten. Siehe
  [Schema- und Datenvergleich](/de/docs/data/compare/).

Ein KI-Assistent wie Claude, Codex oder Cursor kann eine DuckDB-Datenbank über den [MCP-Server](/de/docs/mcp/) von
Colwerk erkunden. Standardmäßig öffnet der MCP-Server die Datei nur lesend, in einer eigenen DuckDB-Instanz, die keine Dateien oder
URLs lesen kann.

## Auf Mac, Windows und Linux

### DuckDB-GUI für Mac

Colwerk läuft nativ auf Macs mit Apple Silicon und installiert signierte Updates selbst. Doppelklicke im Finder auf eine
`.duckdb`-Datei, um sie zu öffnen; DuckDB ist enthalten.

### DuckDB-GUI für Windows

Unter Windows (x64) installiert sich Colwerk mit einem Setup-Programm und aktualisiert sich selbst. Es braucht die
WebView2-Runtime, die in Windows 11 enthalten ist. Colwerk registriert sich für `.duckdb`-Dateien, ein Doppelklick
öffnet sie also.

### DuckDB-GUI für Linux

Unter Linux (x64 und arm64) kommt Colwerk als `.deb`-Paket; der Paketmanager installiert WebKitGTK mit. Neue Versionen
werden in der App angekündigt und wie jedes Paket installiert. Auch hier ist Colwerk für `.duckdb`-Dateien registriert.

Downloads und Voraussetzungen findest du unter [Installieren und aktualisieren](/de/docs/start/install/).

## Für wen es gedacht ist

Data Engineers und Analysten, die DuckDB für lokale Analysen nutzen und statt der Kommandozeile einen Desktop-Client
möchten: um in eine `.duckdb`-Datei zu schauen, einen Parquet-Export zu prüfen, eine CSV mit einer Tabelle zu joinen
oder eine Iceberg-Tabelle zu lesen, ohne einen Server aufzusetzen.

## Grenzen

- DuckDB sperrt die Datei, solange sie geöffnet ist. **Verbindung trennen** gibt sie für andere Programme frei.
- Ein Skript committet jede Anweisung einzeln, sofern es nicht selbst eine Transaktion startet.
- Dateien, die mit DuckDB 2 erstellt wurden, kann DuckDB 1.x nicht öffnen. Legt Colwerk eine neue Datei an, sorgt
  **Neue Datei kompatibel mit DuckDB 1.x anlegen** (unter **Weitere Optionen**) dafür, dass ältere Tools sie lesen können.
- Tabellen, die in einer Datei-Verbindung angelegt werden, liegen im Arbeitsspeicher und sind weg, wenn Colwerk beendet
  wird.
- Für DuckDB gibt es in Colwerk keinen Sitzungsmonitor und keinen Schemavergleich. Excel-Dateien im Format `.xls`
  lassen sich nicht lesen, nur `.xlsx`.

Die vollständige Liste steht unter [Bekannte Einschränkungen](/de/docs/reference/limitations/).

## Fragen

### Gibt es eine Desktop-GUI für DuckDB?

Ja. Colwerk ist ein kostenloser Open-Source-Desktop-Client für DuckDB unter macOS (Apple Silicon), Windows (x64) und
Linux (x64 und arm64). DuckDB ist enthalten, du installierst also nur Colwerk.

### Wie öffne ich eine .duckdb-Datei?

Doppelklicke darauf oder ziehe sie ins Colwerk-Fenster. Colwerk legt eine Verbindung mit dem Namen der Datei an, und
du kannst ihre Schemas und Tabellen in der Seitenleiste durchsuchen.

### Kann ich Parquet- und CSV-Dateien mit DuckDB in einer GUI abfragen?

Ja. Zieh die Dateien ins Fenster: Jede wird zu einer View in einer In-Memory-Datenbank von DuckDB, und ihre Zeilen
erscheinen sofort. Mit SQL kannst du die Dateien miteinander joinen.

## Loslegen

1. [Installiere Colwerk](/de/docs/start/install/) für macOS, Windows oder Linux.
2. Folge den [ersten Schritten](/de/docs/start/first-steps/), um eine Verbindung anzulegen und eine Abfrage auszuführen.
3. Sieh dir die [Verbindungseinstellungen für DuckDB](/de/docs/connections/databases/#duckdb) und
   [Dateien und URLs](/de/docs/connections/files/) an.
