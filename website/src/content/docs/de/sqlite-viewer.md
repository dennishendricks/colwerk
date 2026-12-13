---
title: SQLite-Viewer und -Browser für Mac, Windows und Linux
description: Öffne eine SQLite-Datenbank in Colwerk, einem kostenlosen Open-Source-SQLite-Browser. Doppelklick auf die Datei, Tabellen durchsehen, Zeilen bearbeiten und nach CSV oder Excel exportieren.
---

Colwerk ist ein kostenloser Open-Source-SQLite-Viewer und SQL-Editor für macOS, Windows und Linux. Öffne eine `.sqlite`-
oder `.sqlite3`-Datei per Doppelklick, sieh dir ihre Tabellen im Schemabaum an und frag sie mit SQL ab. Colwerk steht
unter der MIT-Lizenz, läuft komplett auf deinem Rechner und braucht kein Konto.

[Colwerk herunterladen](/de/#download) oder die [SQLite-Verbindungseinstellungen](/de/docs/connections/databases/#sqlite) lesen.

## Was du mit SQLite in Colwerk machen kannst

- **Eine Datenbankdatei öffnen**: per Doppelklick, durch Ziehen auf das Fenster oder mit **Ablage → Öffnen …**.
  Colwerk legt eine Verbindung mit dem Namen der Datei an; `:memory:` gibt dir eine temporäre Datenbank. Siehe
  [Dateien direkt öffnen](/de/docs/connections/databases/#dateien-direkt-öffnen).
- **Tabellen, Views, Spalten, Schlüssel und Indizes** im Schemabaum durchsehen. Ein Doppelklick auf eine Tabelle
  zeigt ihre Zeilen, ein Rechtsklick bietet **DDL anzeigen**, **Zeilen zählen** und SQL-Vorlagen. Siehe
  [Schemabaum](/de/docs/data/schema-tree/).
- **Im Ergebnis sortieren, filtern und Werte ansehen** und Zeilen als JSON, CSV, Markdown oder SQL-`INSERT` kopieren.
  Siehe [Ergebnisgrid](/de/docs/data/result-grid/).
- **Zeilen bearbeiten**: Bei Tabellen mit Primärschlüssel änderst du Zeilen direkt im Ergebnis, prüfst das SQL und
  speicherst in einer Transaktion. Ein Probelauf zählt die Zeilen, die ein `UPDATE` oder `DELETE` ändern würde. Siehe
  [Zeilen bearbeiten](/de/docs/data/editing/).
- **SQL schreiben** mit Autovervollständigung für Tabellen, Spalten und Joins entlang von Fremdschlüsseln und mit
  Warnungen bei unbekannten Namen. `EXPLAIN QUERY PLAN` zeigt, wie SQLite eine Abfrage ausführt. Siehe
  [Der Editor](/de/docs/editor/) und [Ausführungspläne](/de/docs/editor/plans/).
- **Ein ER-Diagramm** aus den Fremdschlüsseln zeichnen und als Mermaid oder DBML speichern. Siehe
  [ER-Diagramme](/de/docs/data/er-diagrams/).
- **Exportieren und importieren**: ein Ergebnis als CSV, Excel, Parquet, JSON oder SQL-`INSERT` speichern und CSV-,
  Excel-, JSON- oder Parquet-Dateien in eine Tabelle laden. Siehe [Ergebnisse exportieren](/de/docs/data/export/) und
  [Daten importieren](/de/docs/data/import/).
- **Daten vergleichen**: die Daten einer Tabelle in zwei SQLite-Datenbanken gegenüberstellen und ein Sync-Skript
  erhalten. Siehe
  [Schema- und Datenvergleich](/de/docs/data/compare/#datenvergleich).

Wenn du eine Datei ansehen willst, ohne sie versehentlich zu ändern, markiere die Verbindung als
[schreibgeschützt](/de/docs/connections/#schreibgeschützt): Colwerk öffnet die Datei dann nur lesend. Ein KI-Assistent
wie Claude, Codex, Cursor oder VS Code kann die Datenbank auch über den [MCP-Server](/de/docs/mcp/) von Colwerk lesen,
in einer Sitzung, die nicht schreiben kann.

## Auf Mac, Windows und Linux

### SQLite-Viewer für Mac

Colwerk läuft nativ auf Macs mit Apple Silicon und installiert signierte Updates selbst. Doppelklicke im Finder auf eine
`.sqlite`- oder `.sqlite3`-Datei, um sie zu öffnen.

### SQLite-Viewer für Windows

Unter Windows (x64) wird Colwerk mit einem Setup-Programm installiert und aktualisiert sich selbst. Es braucht die
WebView2-Runtime, die in Windows 11 enthalten ist. Colwerk registriert sich für `.sqlite`- und `.sqlite3`-Dateien, sodass
ein Doppelklick sie öffnet.

### SQLite-Viewer für Linux

Unter Linux (x64 und arm64) kommt Colwerk als `.deb`-Paket; der Paketmanager installiert WebKitGTK mit. Neue Versionen
werden in der App angekündigt und wie jedes Paket installiert. Auch hier ist Colwerk für `.sqlite`- und
`.sqlite3`-Dateien registriert.

Downloads und Voraussetzungen findest du unter [Installieren und aktualisieren](/de/docs/start/install/).

## Für wen es gedacht ist

Für alle, die in eine SQLite-Datei schauen müssen: App-Entwickler, die prüfen, was ihre App gespeichert hat, Tester,
Analysten mit einem Datenbankexport oder Leute, die eine `.sqlite`-Datei bekommen haben und wissen wollen, was drinsteht.
Du kannst ohne SQL stöbern und in den Editor wechseln, wenn du eine Abfrage brauchst.

## Grenzen

- SQLite kann eine laufende Anweisung nicht unterbrechen. **Abbrechen** beendet die Sitzung des Tabs; dabei wird eine
  offene Transaktion zurückgerollt und temporäre Tabellen werden verworfen. Eine lange Anweisung ohne Ergebniszeilen
  läuft im Hintergrund trotzdem bis zum Ende.
- SQLite hat keine Dezimal- oder Zeitstempeltypen, daher kommen solche Werte so zurück, wie sie gespeichert sind, als
  Text oder Zahl.
- Ein Skript committet jede Anweisung einzeln, außer es startet mit `BEGIN` eine Transaktion.
- Für SQLite gibt es keinen Sitzungsmonitor und keinen Schemavergleich, und ein Import kann nicht dieselbe Datei als
  Quelle und Ziel nutzen.
- macOS-Builds gibt es nur für Apple Silicon; Linux nur als `.deb`-Pakete.

Die vollständige Liste steht unter [Bekannte Einschränkungen](/de/docs/reference/limitations/).

## Fragen

### Wie öffne ich eine SQLite-Datenbank auf dem Mac?

Installiere Colwerk und doppelklicke auf die `.sqlite`- oder `.sqlite3`-Datei oder zieh sie auf das Colwerk-Fenster. Die
Tabellen erscheinen im Schemabaum; ein Doppelklick auf eine Tabelle zeigt ihre Zeilen.

### Kann ich eine SQLite-Datenbank ohne SQL bearbeiten?

Ja, bei Tabellen mit Primärschlüssel. Doppelklicke auf die Tabelle, ändere Zellen, füge Zeilen hinzu, dupliziere oder lösche
sie im Ergebnis und klicke auf **Speichern …**. Colwerk zeigt dir vor dem Speichern das SQL, das ausgeführt wird.

### Kann ich eine SQLite-Tabelle nach CSV oder Excel exportieren?

Ja. Frag die Tabelle ab, wähle das Format in der Exportleiste und klicke auf **Speichern unter …**. Mit
**Gesamtes Ergebnis (ohne Limit)** schreibt Colwerk alle Zeilen, nicht nur die angezeigten.

## Loslegen

1. [Installiere Colwerk](/de/docs/start/install/) für macOS, Windows oder Linux.
2. Folge den [ersten Schritten](/de/docs/start/first-steps/), um eine Datei zu öffnen und eine Abfrage auszuführen.
3. Schau dir die [SQLite-Verbindungseinstellungen](/de/docs/connections/databases/#sqlite) an.
