---
title: PostgreSQL-GUI-Client für Mac, Windows und Linux
description: Colwerk ist ein kostenloser Open-Source-PostgreSQL-Client mit Autovervollständigung entlang von Fremdschlüsseln, EXPLAIN ANALYZE, Sitzungsmonitor, Schemavergleich und Bearbeitung im Ergebnis.
---

Colwerk ist ein kostenloser Open-Source-PostgreSQL-Client für macOS, Windows und Linux. Er kombiniert einen SQL-Editor mit
Schemabaum, bearbeitbarem Ergebnisgrid, Ausführungsplänen, Sitzungsmonitor und Schemavergleich. Colwerk
steht unter der MIT-Lizenz, läuft komplett auf deinem Rechner und braucht kein Konto.

[Colwerk herunterladen](/de/#download) oder die [PostgreSQL-Verbindungseinstellungen](/de/docs/connections/databases/#postgresql) lesen.

## Was du mit PostgreSQL in Colwerk machen kannst

- **Verbinden, wie dein Server es erwartet**: Host und Port 5432, ein Unix-Socket, ein `search_path`, TLS mit
  CA-Zertifikat, ein SSH-Tunnel oder Microsoft-Entra-Anmeldungen für Azure. Siehe [Datenbanken](/de/docs/connections/databases/)
  und [SSH-Tunnel und TLS](/de/docs/connections/ssh-tls/).
- **Vorhandene Verbindungen importieren** aus einer `.pgpass`-Datei, DBeaver, Beekeeper Studio, Azure Data Studio oder
  einer dbt-`profiles.yml`. Siehe [Verbindungen importieren](/de/docs/connections/import/).
- **SQL mit Autovervollständigung schreiben** für Tabellen, Spalten, Aliasse und Funktionen. Nach `JOIN` schlägt Colwerk
  verknüpfte Tabellen samt vollständiger `ON`-Klausel vor und unterstreicht unbekannte Tabellen und Spalten. Siehe
  [Der Editor](/de/docs/editor/).
- **Skripte ausführen**, die Dollar-Quoting und Funktionsrümpfe enthalten: Colwerk teilt sie so auf wie `psql`, und
  jeder Tab hat seine eigene Sitzung mit eigenen Transaktionen und temporären Tabellen. Siehe
  [Abfragen ausführen](/de/docs/editor/running-queries/) und [Sitzungen und Transaktionen](/de/docs/editor/transactions/).
- **Ausführungspläne als Baum lesen**, aus `EXPLAIN` oder `EXPLAIN (ANALYZE, BUFFERS)`, und eine Warnung bekommen, bevor
  eine Abfrage einen `Seq Scan` auf einer großen Tabelle ausführt. Siehe [Ausführungspläne](/de/docs/editor/plans/) und
  [Schutzfunktionen](/de/docs/editor/safety/).
- **Zeilen im Ergebnis bearbeiten**, wenn es aus einer einzelnen Tabelle mit Schlüssel stammt, das erzeugte SQL prüfen
  und in einer Transaktion speichern. Ein Probelauf zählt die Zeilen, die ein `UPDATE` oder `DELETE` ändern würde. Siehe
  [Zeilen bearbeiten](/de/docs/data/editing/).
- **Sitzungen und Blockierungsketten beobachten**, eine Abfrage abbrechen oder eine Sitzung beenden. Siehe
  [Sitzungsmonitor](/de/docs/data/session-monitor/).
- **Schemas und Daten vergleichen** zwischen zwei PostgreSQL-Datenbanken und ein Deploy- oder Sync-Skript erhalten, das
  du selbst ausführst. Siehe [Schema- und Datenvergleich](/de/docs/data/compare/).

Außerdem gibt es ER-Diagramme, den Export nach CSV, Parquet, Excel oder als SQL-`INSERT` und PostGIS-Geometrien als WKT.
Ein KI-Assistent wie Claude, Codex, Cursor oder VS Code kann die Datenbank über den [MCP-Server](/de/docs/mcp/) von Colwerk
mit lesenden Abfragen erkunden.

## Auf Mac, Windows und Linux

### PostgreSQL-GUI für Mac

Colwerk läuft nativ auf Macs mit Apple Silicon und installiert signierte Updates selbst. Es verbindet sich mit
PostgreSQL auf deinem Mac, auch über einen Unix-Socket, in Docker oder in der Cloud.

### PostgreSQL-GUI für Windows

Unter Windows (x64) wird Colwerk mit einem Setup-Programm installiert und aktualisiert sich selbst. Es braucht die
WebView2-Runtime, die in Windows 11 enthalten ist.

### PostgreSQL-GUI für Linux

Unter Linux (x64 und arm64) kommt Colwerk als `.deb`-Paket; der Paketmanager installiert WebKitGTK mit. Neue Versionen
werden in der App angekündigt und wie jedes Paket installiert. Lokale Server erreichst du über einen Unix-Socket.

Downloads und Voraussetzungen findest du unter [Installieren und aktualisieren](/de/docs/start/install/).

## Für wen es gedacht ist

Für Entwickler, Datenanalysten und Datenbankadministratoren, die mit PostgreSQL auf dem eigenen Rechner, in Docker oder
in der Cloud arbeiten (Amazon RDS, Azure Database, Google Cloud SQL). Farblich markierte und
[schreibgeschützte](/de/docs/connections/#schreibgeschützt) Verbindungen sowie eine Bestätigung vor schreibenden
Anweisungen helfen, wenn du dich auch mit Produktivdatenbanken verbindest.

## Grenzen

- Ein PostgreSQL-Skript committet jede Anweisung einzeln, außer es startet mit `BEGIN` eine eigene Transaktion.
- Eine schreibgeschützte Verbindung setzt `default_transaction_read_only`, was eine Sitzung mit `SET` wieder abschalten
  kann. Für echten Schutz nimm einen Login, der nur Leserechte hat.
- Der Schemavergleich braucht PostgreSQL 12 oder neuer und lässt Sequenzen außer serial und identity, Routinen,
  Trigger, Typen, Kommentare, Berechtigungen und Materialized Views aus.
- Ohne `pg_read_all_stats` zeigt der Sitzungsmonitor nur deine eigenen Sitzungen.
- macOS-Builds gibt es nur für Apple Silicon; Linux-Builds nur als `.deb`-Pakete.

Die vollständige Liste steht unter [Bekannte Einschränkungen](/de/docs/reference/limitations/).

## Fragen

### Gibt es eine kostenlose PostgreSQL-GUI für Mac?

Ja. Colwerk ist kostenlos und Open Source unter der MIT-Lizenz und läuft auf Macs mit Apple Silicon. Außerdem läuft es
unter Windows (x64) und Linux (x64 und arm64).

### Kann ich meine .pgpass-Datei mit einem PostgreSQL-Client nutzen?

Colwerk importiert eine `.pgpass`-Datei: Jede Zeile wird zu einer PostgreSQL-Verbindung mit dem Namen
`user@host:port/db`. Zeilen mit `*` als Host werden übersprungen.

### Unterstützt Colwerk EXPLAIN ANALYZE für Postgres?

Ja. **Plan** führt `EXPLAIN` aus, **Analyze** führt bei lesenden Anweisungen `EXPLAIN (ANALYZE, BUFFERS)` aus. Der Plan
erscheint als Baum von Operatoren mit Kosten, Zeilen und Zeiten; **Text** zeigt das JSON, **Kopieren** kopiert es.

## Loslegen

1. [Installiere Colwerk](/de/docs/start/install/) für macOS, Windows oder Linux.
2. Folge den [ersten Schritten](/de/docs/start/first-steps/), um eine Verbindung anzulegen und eine Abfrage auszuführen.
3. Schau dir die [PostgreSQL-Verbindungseinstellungen](/de/docs/connections/databases/#postgresql) und die
   [Einrichtung für Cloud-Datenbanken](/de/docs/connections/common-setups/#postgresql-und-mysql-in-der-cloud) an.
