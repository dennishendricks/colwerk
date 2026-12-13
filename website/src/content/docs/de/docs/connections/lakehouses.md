---
title: Lakehouses
description: Apache Iceberg, Delta Lake, Databricks Unity Catalog und Microsoft Fabric OneLake mit Colwerk abfragen.
sidebar:
  order: 3
---

Colwerk liest Lakehouses über DuckDB. Jede Lakehouse-Verbindung ist eine In-Memory-DuckDB-Datenbank mit den
Erweiterungen ihres Formats; Abfragen schreibst du im SQL-Dialekt von DuckDB. Vor der ersten Verbindung eines Typs zeigt der
Dialog **Datenbanktreiber laden** statt **Testen** und **Speichern**: Der Button lädt die Erweiterungen herunter, die
das Format für den enthaltenen [DuckDB-Treiber](/de/docs/connections/databases/#der-duckdb-treiber) braucht.

Lakehouse-Verbindungen haben keinen TLS-Schalter: Die URL entscheidet (`https://`). Ob schreibende Anweisungen möglich
sind, hängt davon ab, was Format und Katalog erlauben; markiere die Verbindung als schreibgeschützt, damit Colwerk solche
Anweisungen ablehnt.

## Apache Iceberg (REST-Katalog)

| Feld        | Hinweise                                                                    |
| ----------- | --------------------------------------------------------------------------- |
| Katalog-URL | Der REST-Katalog, z. B. Apache Polaris, Lakekeeper oder Nessie.             |
| Warehouse   | Wie im Katalog konfiguriert.                                                |
| Anmeldung   | OAuth2-Client-Credentials (Client-ID und Secret), Zugriffstoken oder keine. |

Unter Weitere Optionen: der **Token-Endpunkt** (leer: Katalog-URL + `/v1/oauth/tokens`) und der **Scope**, z. B.
`PRINCIPAL_ROLE:ALL` für Apache Polaris. Der Katalog wird als Datenbank `iceberg` eingebunden; seine Namespaces sind die
Schemas.

## Delta Lake (Ordner)

**Ordner**: der absolute Pfad eines Ordners mit Delta-Tabellen (Unterordner mit `_delta_log`) oder einer einzelnen
Tabelle. Jede Tabelle wird zu einer View im Schema `main`.

## Databricks Unity Catalog

| Feld          | Hinweise                                                         |
| ------------- | ---------------------------------------------------------------- |
| Workspace-URL | z. B. `https://adb-1234567890123456.7.azuredatabricks.net`.      |
| Katalog       | Der Standardkatalog; die anderen stehen in der Datenbankauswahl. |
| Zugriffstoken | z. B. ein Personal Access Token von Databricks.                  |

Unter Weitere Optionen: die **AWS-Region** des S3-Speichers (unter Azure und Google Cloud nicht nötig).

## Microsoft Fabric OneLake

| Feld      | Hinweise                                                                                                 |
| --------- | -------------------------------------------------------------------------------------------------------- |
| Workspace | Name oder ID des Fabric-Workspace.                                                                       |
| Lakehouse | Das Standard-Lakehouse; die anderen stehen in der Datenbankauswahl.                                      |
| Anmeldung | Eine der Microsoft-Entra-Anmeldungen (siehe [Anmeldungen](/de/docs/connections/databases/#anmeldungen)). |

Die Delta-Tabellen unter `Tables/` werden zu Views. Bei Lakehouses mit Schemas erscheinen `Tables/<schema>/<table>` als
Schemas.
