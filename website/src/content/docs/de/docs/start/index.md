---
title: Einführung
description: Was Colwerk ist, mit welchen Datenbanken es sich verbindet und wie die Dokumentation aufgebaut ist.
sidebar:
  order: 1
---

Colwerk ist ein kostenloser Open-Source-SQL-Editor und Datenbank-Client für macOS, Windows und Linux. Es läuft
vollständig auf deinem Computer, ohne Konto, ohne Telemetrie und ohne Cloud-Dienst dazwischen.

## Datenbanken

Colwerk verbindet sich mit **PostgreSQL**, **MySQL und MariaDB**, **Microsoft SQL Server**, **Oracle**, **SAP HANA**,
**ClickHouse**, **DuckDB** und **SQLite**. Über DuckDB liest es auch Lakehouses: **Apache Iceberg** (REST-Katalog),
**Delta Lake**, **Databricks Unity Catalog** und **Microsoft Fabric OneLake**. Außerdem fragt es CSV-, Parquet-, JSON- und
Excel-Dateien auf der Festplatte, in S3, Google Cloud Storage oder im Web ab. Die
[Funktionsübersicht](/de/docs/reference/features/) zeigt, was jede Datenbank unterstützt.

## Was Colwerk anders macht

- **Eine Sitzung pro Tab.** Jeder Editor-Tab hat seine eigene Datenbankverbindung, damit Transaktionen, temporäre
  Tabellen und `SET`-Optionen so bleiben, wie du sie verlassen hast.
- **Schonend für die Datenbank.** Colwerk liest nur bis zum Zeilenlimit, lädt den Schemabaum erst bei Bedarf und
  ermittelt Tabellengrößen aus der Statistik statt mit `COUNT(*)`.
- **Schutzfunktionen für die Produktion.** Farbig markierte und schreibgeschützte Verbindungen, eine Bestätigung vor
  schreibenden Anweisungen, ein Stopp für `UPDATE` und `DELETE` ohne `WHERE`, Probeläufe und eine Warnung, bevor eine
  große Tabelle komplett gelesen wird.
- **Dein eigener KI-Assistent.** Colwerk enthält keine KI, aber über einen eingebauten MCP-Server kann der Assistent, den du schon
  nutzt, Schemas erkunden und lesende Abfragen ausführen. Seine fertige Abfrage übergibt er dir in einem neuen Tab, und
  du entscheidest, was ausgeführt wird.

## Aufbau dieser Dokumentation

- [Erste Schritte](/de/docs/start/install/): Colwerk installieren und die erste Abfrage ausführen.
- [Verbindungen](/de/docs/connections/): Datenbanken, Lakehouses und Dateien einrichten, SSH-Tunnel, TLS und
  Passwortmanager.
- [SQL schreiben](/de/docs/editor/): der Editor, Abfragen ausführen, Transaktionen, Schutzfunktionen und
  Ausführungspläne.
- [Mit Daten arbeiten](/de/docs/data/schema-tree/): Schemabaum, Ergebnisgrid, Bearbeiten, Export, Import, Vergleich,
  ER-Diagramme und der Sitzungsmonitor.
- [KI-Assistenten (MCP)](/de/docs/mcp/): Claude, Codex oder einen anderen MCP-Client verbinden.
- [Referenz](/de/docs/reference/shortcuts/): Tastenkürzel, Funktionsübersicht, Datenverzeichnis, Sicherheit und
  bekannte Einschränkungen.
