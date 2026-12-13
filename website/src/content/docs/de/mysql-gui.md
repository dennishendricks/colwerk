---
title: MySQL-GUI für Windows, Mac und Linux
description: Colwerk ist ein kostenloser Open-Source-Client für MySQL und MariaDB unter Windows, macOS und Linux, mit Autovervollständigung, EXPLAIN, Bearbeiten im Ergebnis, Probeläufen und Schemavergleich.
---

Colwerk ist ein kostenloser Open-Source-Client für MySQL und MariaDB unter Windows, macOS und Linux. Er ist ein
grafischer SQL-Editor mit Schemabaum, bearbeitbarem Ergebnisgrid, Ausführungsplänen, Sitzungsmonitor und
Schemavergleich. Er steht unter der MIT-Lizenz, läuft komplett auf deinem Rechner und braucht kein Konto.

[Colwerk herunterladen](/de/#download) oder die [Verbindungseinstellungen für MySQL und MariaDB](/de/docs/connections/databases/#mysql-und-mariadb) lesen.

## Was du mit MySQL in Colwerk tun kannst

- **Verbinden** über Host und Port 3306, einen Unix-Socket oder unter Windows eine Named Pipe, mit TLS und SSH-Tunnel,
  oder mit Microsoft-Entra-Anmeldungen für Azure. Siehe [Datenbanken](/de/docs/connections/databases/) und
  [SSH-Tunnel und TLS](/de/docs/connections/ssh-tls/).
- **Datenbanken wechseln** mit der Datenbankauswahl. MySQL hat keine Schemas unterhalb der Datenbank, deshalb zeigt der
  Schemabaum die Tabellen direkt, mit ungefähren Zeilenzahlen aus der Statistik statt `COUNT(*)`. Siehe
  [Schemabaum](/de/docs/data/schema-tree/).
- **Skripte ausführen**, die `DELIMITER`, Routinen- oder Trigger-Rümpfe enthalten: Colwerk teilt sie so in Anweisungen
  auf wie der MySQL-Client. Siehe [Abfragen ausführen](/de/docs/editor/running-queries/).
- **SQL mit Autovervollständigung** für Tabellen, Spalten, Aliasse, Funktionen und Joins entlang von Fremdschlüsseln
  schreiben, mit Warnungen bei unbekannten Namen und bei `UPDATE` oder `DELETE` ohne `WHERE`. Siehe
  [Der Editor](/de/docs/editor/).
- **Pläne als Baum lesen**, aus `EXPLAIN FORMAT=JSON` und `ANALYZE FORMAT=JSON`, und eine Warnung erhalten, bevor eine
  Abfrage eine große Tabelle vollständig liest (Zugriffstyp `ALL`). Siehe [Ausführungspläne](/de/docs/editor/plans/)
  und [Schutzfunktionen](/de/docs/editor/safety/).
- **Zeilen im Ergebnis bearbeiten** und in einer Transaktion speichern, oder mit einem Probelauf zählen, wie viele Zeilen
  eine Anweisung ändern würde. Siehe [Zeilen bearbeiten](/de/docs/data/editing/).
- **Sitzungen beobachten**, sehen, wer wen blockiert, Abfragen abbrechen und Sitzungen beenden. Siehe
  [Sitzungsmonitor](/de/docs/data/session-monitor/).
- **Schemas und Daten vergleichen** zwischen zwei MySQL- oder MariaDB-Datenbanken und ein Deploy- oder Sync-Skript
  erhalten. Siehe [Schema- und Datenvergleich](/de/docs/data/compare/).

Ergebnisse lassen sich als CSV, Parquet, Excel, JSON, Markdown oder SQL-`INSERT` exportieren, und der
[Import-Assistent](/de/docs/data/import/) lädt CSV-, Excel-, JSON- oder Parquet-Dateien in eine Tabelle. Geometrien von
MySQL und MariaDB werden als WKT angezeigt. Über den eingebauten [MCP-Server](/de/docs/mcp/) können Claude, Codex,
Cursor oder VS Code die Datenbank mit lesenden Abfragen erkunden.

## Auf Mac, Windows und Linux

### MySQL-GUI für Mac

Colwerk läuft nativ auf Macs mit Apple Silicon und installiert signierte Updates selbst. Es verbindet sich mit MySQL und
MariaDB auf deinem Mac, in Docker oder in der Cloud.

### MySQL-GUI für Windows

Unter Windows (x64) installiert sich Colwerk mit einem Setup-Programm und aktualisiert sich selbst. Es braucht die
WebView2-Runtime, die in Windows 11 enthalten ist.

### MySQL-GUI für Linux

Unter Linux (x64 und arm64) kommt Colwerk als `.deb`-Paket; der Paketmanager installiert WebKitGTK mit. Neue Versionen
werden in der App angekündigt und wie jedes Paket installiert.

Downloads und Voraussetzungen findest du unter [Installieren und aktualisieren](/de/docs/start/install/).

## Für wen es gedacht ist

Entwickler und Administratoren, die statt der `mysql`-Kommandozeile eine MySQL-GUI auf dem Desktop möchten, für lokale
Datenbanken, Docker-Container oder verwaltete Datenbanken wie Amazon RDS, Azure Database oder Google Cloud SQL. Wer
mehrere Datenbanksysteme nutzt, verbindet sich im selben Fenster auch mit PostgreSQL, SQL Server, Oracle, SAP HANA,
ClickHouse, DuckDB und SQLite.

## Grenzen

- Ein Probelauf lehnt Tabellen ab, deren Storage Engine kein Rollback unterstützt, etwa MyISAM.
- Eine schreibgeschützte Verbindung führt `SET SESSION TRANSACTION READ ONLY` aus; temporäre Tabellen bleiben
  beschreibbar, und eine Sitzung kann die Einstellung wieder abschalten. Für echten Schutz nutze eine Anmeldung, die nur
  Leserechte hat.
- Ein Deploy-Skript aus dem Schemavergleich lässt sich unter MySQL nicht zurückrollen, weil MySQL Strukturänderungen
  nicht zurückrollen kann.
- Ohne das Recht `PROCESS` zeigt der Sitzungsmonitor nur deine eigenen Sitzungen und keine Sperrbeziehungen.
- Die Windows-Version braucht die WebView2-Runtime und läuft auf x64. Die macOS-Version gibt es nur für Apple Silicon,
  die Linux-Version nur als `.deb`-Pakete.

Die vollständige Liste steht unter [Bekannte Einschränkungen](/de/docs/reference/limitations/).

## Fragen

### Gibt es einen kostenlosen MySQL-Client für Windows?

Ja. Colwerk ist kostenlos und Open Source unter der MIT-Lizenz und hat einen Installer für Windows x64. Windows 11
enthält die nötige WebView2-Runtime; auf den meisten Windows-10-Geräten ist sie ebenfalls vorhanden.

### Funktioniert Colwerk mit MariaDB?

Ja. MySQL und MariaDB teilen sich einen Verbindungstyp, und Bearbeiten, Probeläufe, Sitzungsmonitor sowie Schema- und
Datenvergleich funktionieren für beide.

### Ersetzt Colwerk den mysql-Kommandozeilen-Client?

Es ist ein grafischer Client: Du schreibst SQL in einem Editor, führst es aus und siehst die Ergebnisse in einer
Tabelle. Skripte mit `DELIMITER` teilt Colwerk so auf wie der MySQL-Client, Skripte mit Routinen- und Trigger-Rümpfen
laufen also am Stück.

## Loslegen

1. [Installiere Colwerk](/de/docs/start/install/) für Windows, macOS oder Linux.
2. Folge den [ersten Schritten](/de/docs/start/first-steps/), um eine Verbindung anzulegen und eine Abfrage auszuführen.
3. Sieh dir die [Verbindungseinstellungen für MySQL und MariaDB](/de/docs/connections/databases/#mysql-und-mariadb) und
   die [Einrichtung für Cloud-Datenbanken](/de/docs/connections/common-setups/#postgresql-und-mysql-in-der-cloud) an.
