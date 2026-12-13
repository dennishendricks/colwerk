---
title: Eine kostenlose Open-Source-Alternative zu DBeaver
description: Colwerk ist eine kostenlose DBeaver-Alternative unter MIT-Lizenz für Mac, Windows und Linux, mit eingebautem MCP-Server, ohne Telemetrie und mit Import von DBeaver-Verbindungen.
---

Colwerk ist ein kostenloser Open-Source-SQL-Client für macOS, Windows und Linux unter der MIT-Lizenz. Im Vergleich zu
DBeaver Community unterstützt er weniger Datenbanken, hat schon in der kostenlosen App einen eingebauten MCP-Server für
KI-Assistenten, fragt Dateien und Lakehouses über das mitgelieferte DuckDB ab und sammelt keine Nutzungsstatistiken.
Colwerk importiert DBeaver-Verbindungen einschließlich ihrer Passwörter.

[Colwerk herunterladen](/de/#download) · [Verbindungen importieren](/de/docs/connections/import/)

## Colwerk und DBeaver Community im Vergleich

Verglichene Versionen: **Colwerk 0.11.4** und **DBeaver Community 26.2.5.2** (erschienen am 24. November 2026), Stand
November 2026, auf Grundlage der öffentlichen Dokumentation beider Produkte (siehe [Quellen](#quellen)). Spätere
Versionen können abweichen.

|                                  | Colwerk                                                                                                                                                            | DBeaver Community                                                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Lizenz                           | MIT                                                                                                                                                                | Apache License 2.0 [1]                                                                                                    |
| Preis                            | Kostenlos                                                                                                                                                          | Kostenlos; PRO-Editionen ab 113 $ pro Jahr [2]                                                                            |
| Technik                          | Desktop-App mit der Web-Ansicht des Systems und einem lokalen Server                                                                                               | Java; die Installer für Windows und macOS enthalten OpenJDK [3]                                                           |
| Plattformen                      | macOS (Apple Silicon), Windows x64, Linux x64 und arm64 (`.deb`)                                                                                                   | Windows 10+, macOS 11+, die meisten Linux-Distributionen [3]                                                              |
| Datenbanken in der Gratisversion | PostgreSQL, MySQL/MariaDB, SQL Server, Oracle, SAP HANA, ClickHouse, DuckDB, SQLite; Iceberg, Delta Lake, Unity Catalog, Fabric OneLake; CSV, Parquet, JSON, Excel | Datenbanken mit JDBC-Treiber, darunter PostgreSQL, MySQL, MariaDB, SQL Server, SQLite, DuckDB [1]                         |
| MCP-Server für KI-Assistenten    | Eingebaut                                                                                                                                                          | Nur in den Editionen Lite, Enterprise und Ultimate [4]                                                                    |
| Eingebaute KI                    | Keine; dein eigener Assistent verbindet sich über MCP                                                                                                              | KI-Chat; in Community mit OpenAI oder GitHub Copilot [5]                                                                  |
| Was die KI erhält                | Schemas, Beispielzeilen und Ergebnisse lesender Abfragen, personenbezogene Daten standardmäßig maskiert                                                            | Tabellen- und Spaltennamen des aktuellen Schemas, nach einer Bestätigung pro Verbindung [5]                               |
| Nutzungsstatistiken              | Keine                                                                                                                                                              | Aktionen in der Oberfläche, Datenbanktypen, anonymisiert Betriebssystem und Sprache; in den Einstellungen abschaltbar [6] |

## Was Colwerk bietet

Diese Liste beschreibt Colwerk; einige der Funktionen gibt es in DBeaver in anderer Form.

- **MCP-Server in der kostenlosen App.** Claude, Codex, Cursor, VS Code und andere MCP-Clients können Schemas
  durchsuchen und lesende Abfragen in einer Transaktion ausführen, die zurückgerollt wird. Eine Abfrage, die der
  Assistent vorschlägt, öffnet sich in einem neuen Tab und wird nicht ausgeführt ([KI-Assistenten verbinden](/de/docs/mcp/)).
  ChatGPT akzeptiert nur MCP-Server im Internet, keine lokalen.
- **Maskierung personenbezogener Daten** in Exporten und in Antworten an Assistenten
  ([Personenbezogene Daten maskieren](/de/docs/data/masking/)).
- **Dateien und Lakehouses.** CSV-, Parquet-, JSON- und Excel-Dateien, Delta Lake, Apache Iceberg, Databricks Unity
  Catalog und Microsoft Fabric OneLake über das mitgelieferte DuckDB abfragen ([Dateien und URLs](/de/docs/connections/files/),
  [Lakehouses](/de/docs/connections/lakehouses/)).
- **Eine Sitzung pro Tab**, Schutzfunktionen wie Probeläufe und eine Rückfrage vor `UPDATE` ohne `WHERE`
  ([Schutzfunktionen](/de/docs/editor/safety/)) und grafische Pläne für SQL Server ([Ausführungspläne](/de/docs/editor/plans/)).
- **Schema- und Datenvergleich** mit einem Skript, das du selbst ausführst ([Schema- und Datenvergleich](/de/docs/data/compare/)).
- **Ohne Telemetrie und ohne Konto** ([Sicherheit und Datenschutz](/de/docs/reference/security/)).

## Wo DBeaver die bessere Wahl ist

- **Anzahl der Datenbanken.** DBeaver Community arbeitet mit jeder Datenbank, für die es einen JDBC-Treiber gibt, etwa
  Snowflake oder Redshift [1]; die PRO-Editionen ergänzen NoSQL- und Big-Data-Datenbanken [2]. Colwerk unterstützt acht
  Datenbanken sowie Lakehouses und Dateien ([Funktionsübersicht](/de/docs/reference/features/)).
- **ER-Diagramme.** DBeaver kann Tabellen aus verschiedenen Verbindungen in eigenen Diagrammen kombinieren [7]; die
  Editionen Enterprise, Ultimate und Team bieten zusätzlich einen Bearbeitungsmodus [2]. Die
  [ER-Diagramme](/de/docs/data/er-diagrams/) von Colwerk lassen sich nicht bearbeiten.
- **Datenübertragung.** DBeaver überträgt Daten zwischen Tabellen derselben oder verschiedener Datenbanken und
  exportiert und importiert viele Formate [8].
- **Verbindungsimport.** DBeaver importiert Verbindungen aus DbVisualizer, MySQL Workbench, DataGrip, Navicat, Oracle
  SQL Developer, pgAdmin 4, SQuirreL SQL und Toad [9]. Colwerk importiert aus DBeaver, Beekeeper Studio, Azure Data
  Studio, `.pgpass` und dbt.
- **Intel-Macs.** Colwerk läuft nur auf Apple Silicon.

## Von DBeaver umsteigen

Öffne **Ablage → Verbindungen importieren …** und wähle DBeaver. Colwerk liest `data-sources.json` und übernimmt
PostgreSQL-, MySQL-, SQL-Server-, ClickHouse-, SQLite- und DuckDB-Verbindungen mit Ordner, Host, Port, Datenbank,
Benutzer und Passwort, Windows- und Azure-Anmeldungen, SSH-Tunneln (ohne Jump-Hosts) und TLS. Verbindungen vom Typ
„prod“ werden rot markiert, und **Schreibende Anweisungen bestätigen** wird für sie eingeschaltet. Die Dateien von DBeaver werden
nur gelesen, nicht verändert ([Verbindungen importieren](/de/docs/connections/import/)).

## Grenzen

- macOS: nur Apple Silicon. Linux: nur `.deb`-Pakete, ohne automatische Updates.
- Der Schemavergleich umfasst PostgreSQL 12+, MySQL/MariaDB und SQL Server.
- Ergebnisse von ClickHouse lassen sich nicht bearbeiten.

Siehe [Bekannte Einschränkungen](/de/docs/reference/limitations/).

## Fragen

### Gibt es eine kostenlose DBeaver-Alternative für den Mac?

Ja. Colwerk ist kostenlos und Open Source und läuft nativ auf Macs mit Apple Silicon. Es verbindet sich mit
PostgreSQL, MySQL/MariaDB, SQL Server, Oracle, SAP HANA, ClickHouse, DuckDB und SQLite.

### Kann ich meine DBeaver-Verbindungen in Colwerk übernehmen?

Ja. **Ablage → Verbindungen importieren …** liest die Verbindungsdatei von DBeaver einschließlich der gespeicherten
Passwörter und zeigt eine Vorschau, bevor etwas gespeichert wird.

### Hat Colwerk einen KI-Assistenten wie DBeaver?

Colwerk hat keine eingebaute KI. Über den eingebauten MCP-Server kann ein Assistent, den du schon nutzt (etwa Claude,
Codex oder Cursor), Schemas erkunden und lesende Abfragen ausführen.

## Loslegen

- [Colwerk herunterladen](/de/#download)
- [Installieren und aktualisieren](/de/docs/start/install/)
- [Verbindungen importieren](/de/docs/connections/import/)
- [KI-Assistenten verbinden](/de/docs/mcp/)

## Quellen

1. [About DBeaver](https://dbeaver.io/about/), dbeaver.io; Version von [Download](https://dbeaver.io/download/)
2. [DBeaver editions](https://dbeaver.com/edition/), dbeaver.com
3. [Installation](https://dbeaver.com/docs/dbeaver/Installation/), DBeaver-Dokumentation
4. [Model Context Protocol Server](https://dbeaver.com/docs/dbeaver/Model-Context-Protocol-Server/), DBeaver-Dokumentation
5. [AI Assistance and Data Privacy](https://dbeaver.com/docs/dbeaver/AI-Assistance-and-Data-Privacy/), DBeaver-Dokumentation
6. [Statistics Collection](https://dbeaver.com/docs/dbeaver/Statistics-Collection/), DBeaver-Dokumentation
7. [ER Diagrams](https://dbeaver.com/docs/dbeaver/ER-Diagrams/), DBeaver-Dokumentation
8. [Data transfer](https://dbeaver.com/docs/dbeaver/Data-transfer/), DBeaver-Dokumentation
9. [Import connections from external tools](https://dbeaver.com/docs/dbeaver/How-to-import-Connections-from-External-Tools/), DBeaver-Dokumentation

DBeaver ist eine Marke ihres Inhabers. Colwerk steht in keiner Verbindung zum Inhaber von DBeaver und wird von ihm
weder unterstützt noch gesponsert.
