---
title: SQL-Server-Client für Mac, Windows und Linux
description: Colwerk ist ein kostenloser Open-Source-SQL-Server-Client. Verbinde dich mit SQL Server und Azure SQL, führe T-SQL mit GO-Batches aus, lies grafische Pläne und bearbeite Zeilen.
---

Colwerk ist ein kostenloser Open-Source-SQL-Server-Client für macOS, Windows und Linux. Er verbindet sich mit Microsoft
SQL Server und Azure SQL, teilt Skripte wie SQL Server Management Studio bei `GO` auf und zeigt Ausführungspläne
grafisch an. Colwerk läuft komplett auf deinem Rechner und arbeitet auch mit PostgreSQL, MySQL, Oracle, SAP HANA,
ClickHouse, DuckDB und SQLite.

[Colwerk herunterladen](/de/#download) · [SQL-Server-Verbindungseinstellungen](/de/docs/connections/databases/#sql-server)

## Mit SQL Server verbinden

Eine SQL-Server-Verbindung braucht Host, Port (Standard 1433), Datenbank, Benutzer und Passwort. Host und Benutzer
kannst du so eingeben, wie SQL-Server-Tools sie schreiben: Aus `10.0.0.5\SQLERP` werden Host und **Benannte Instanz**,
aus `CORP\jdoe` werden Benutzer und Domäne mit der Anmeldung **Windows (NTLM)**. Siehe
[Datenbanken](/de/docs/connections/databases/#sql-server).

Anmeldungen:

- Benutzer und Passwort,
- **Windows (NTLM)** mit Domäne, Benutzer und Passwort,
- Microsoft Entra über die Azure CLI oder Umgebungsvariablen, im Browser mit MFA oder als Service Principal
  ([Anmeldung](/de/docs/connections/databases/#anmeldungen)).

Unter **Weitere Optionen** findest du **Verbindungsversuche** (für Azure SQL Serverless, während die Datenbank
fortgesetzt wird), **Nur-Lese-Zugriff anfordern** (`ApplicationIntent=ReadOnly`) und **MultiSubnetFailover**.
Verbindungen können TLS und SSH-Tunnel nutzen ([SSH-Tunnel und TLS](/de/docs/connections/ssh-tls/)).

## Was Colwerk mit SQL Server kann

- **T-SQL-Skripte** werden bei `GO` in Batches aufgeteilt (auch `GO 5`).
- **Ausführungspläne** erscheinen als Baum von Operatoren mit Kosten, geschätzten und tatsächlichen Zeilen, Warnungen
  und fehlenden Indizes samt `CREATE INDEX`-Anweisung. Von SQL Server Management Studio gespeicherte `.sqlplan`-Dateien
  öffnen sich in einem neuen Tab ([Ausführungspläne](/de/docs/editor/plans/)).
- **Zeilen bearbeiten** im Ergebnis und in einer Transaktion speichern ([Zeilen bearbeiten](/de/docs/data/editing/)).
- **Schema- und Datenvergleich** mit einem Deploy- oder Sync-Skript, das du selbst ausführst
  ([Schema- und Datenvergleich](/de/docs/data/compare/)).
- **Sitzungsmonitor**, um Sitzungen zu sehen und zu beenden ([Sitzungsmonitor](/de/docs/data/session-monitor/)).
- **Export** nach CSV, Parquet, Excel, JSON und mehr ([Ergebnisse exportieren](/de/docs/data/export/)).

Die [Funktionsübersicht](/de/docs/reference/features/) zeigt, was jede Datenbank unterstützt.

## Auf Mac, Windows und Linux

### SQL-Server-Client für Mac

Colwerk läuft nativ auf Macs mit Apple Silicon und installiert signierte Updates selbst. SQL Server Management Studio
gibt es nicht für macOS, und SQL Server selbst läuft nicht unter macOS: Auf dem Mac betreiben Entwickler ihn meist in
einem Docker-Container oder verbinden sich mit einem Server im Netzwerk oder in Azure. Colwerk verbindet sich in
allen drei Fällen.

### SQL-Server-Client für Windows

Unter Windows (x64) wird Colwerk mit einem Setup-Programm installiert und aktualisiert sich selbst. Es braucht die
WebView2-Runtime, die in Windows 11 enthalten ist. Es ergänzt SQL Server Management Studio für alltägliche Abfragen
über mehrere Datenbanksysteme hinweg; für die Serveradministration (Agent-Jobs, Backups, Sicherheitseinstellungen) bleibt SSMS das
Werkzeug von Microsoft.

### SQL-Server-Client für Linux

Unter Linux (x64 und arm64) kommt Colwerk als `.deb`-Paket. Es verbindet sich mit SQL Server unter Linux, in Docker oder
auf Windows-Servern, auch mit **Windows (NTLM)**-Anmeldungen mit Domäne.

Downloads und Voraussetzungen findest du unter [Installieren und aktualisieren](/de/docs/start/install/).

## Eine Alternative zu Azure Data Studio

Microsoft hat Azure Data Studio am 28. Februar 2026 eingestellt; es bekommt weder Updates noch Sicherheitskorrekturen mehr
([Microsoft Learn](https://learn.microsoft.com/en-us/sql/tools/whats-happening-azure-data-studio)). Als Nachfolger
empfiehlt Microsoft Visual Studio Code mit der MSSQL-Erweiterung.

Wenn du stattdessen einen eigenständigen SQL-Client willst: Colwerk importiert die SQL-Server- und
PostgreSQL-Verbindungen aus Azure Data Studio mit Instanz, Verschlüsselung, Application Intent, Failover- und
Wiederholungseinstellungen sowie Verbindungsgruppen als Ordner. Azure Data Studio speichert Passwörter im
Anmeldedatenspeicher des Systems, daher fragt der Import danach ([Verbindungen importieren](/de/docs/connections/import/)).

## Für wen es gedacht ist

Für Entwickler und Analysten, die T-SQL für SQL Server oder Azure SQL schreiben und in derselben App auch mit PostgreSQL,
MySQL, Oracle, SAP HANA, ClickHouse, DuckDB oder SQLite arbeiten, auf allen drei Betriebssystemen.

## Grenzen

- macOS: nur Apple Silicon. Linux: nur `.deb`-Pakete, ohne automatische Updates.
- SQL-Server-Sitzungen lassen sich im Sitzungsmonitor nur beenden, nicht abbrechen.
- Eine schreibgeschützte SQL-Server-Verbindung verlässt sich auf die Prüfung des SQL-Texts durch Colwerk; für echten
  Schutz nimm einen Login, der nur Leserechte hat.

Siehe [Bekannte Einschränkungen](/de/docs/reference/limitations/).

## Fragen

### Gibt es SQL Server Management Studio für Mac?

Nein. SQL Server Management Studio läuft nur unter Windows. Auf dem Mac kannst du einen SQL-Server-Client wie Colwerk
nutzen oder Visual Studio Code mit der MSSQL-Erweiterung, die Microsoft empfiehlt.

### Kann ich SQL Server auf einem Mac betreiben?

Nicht nativ. Du kannst SQL Server in einem Docker-Container betreiben oder einen Server im Netzwerk oder in Azure nutzen
und Colwerk damit verbinden.

### Funktioniert Colwerk mit Azure SQL und Microsoft Entra?

Ja. Colwerk verbindet sich mit Azure SQL über Entra-Anmeldungen per Azure CLI, im Browser mit MFA oder als Service
Principal und wiederholt den Verbindungsversuch, während eine Serverless-Datenbank fortgesetzt wird.

## Loslegen

- [Colwerk herunterladen](/de/#download)
- [Installieren und aktualisieren](/de/docs/start/install/)
- [Verbindungen aus Azure Data Studio importieren](/de/docs/connections/import/)
- [Erste Schritte](/de/docs/start/first-steps/)
