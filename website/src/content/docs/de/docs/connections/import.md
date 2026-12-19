---
title: Verbindungen importieren
description: Verbindungen aus DBeaver, Beekeeper Studio, Azure Data Studio, .pgpass und dbt profiles.yml übernehmen und Verbindungen mit deinem Team teilen.
sidebar:
  order: 7
---

Öffne **Importieren** in der Verbindungsliste, **Ablage → Verbindungen importieren …** oder **Verbindungen importieren**
auf dem leeren Startbildschirm. Colwerk liest die Dateien der anderen Tools nur und ändert nichts daran.

Bei jeder Quelle steht die Datei, die Colwerk am Standardort gefunden hat. **Verbindungen anzeigen** liest sie,
**Datei wählen …** liest eine andere Datei.

| Quelle            | Standardort                                                                    |
| ----------------- | ------------------------------------------------------------------------------ |
| DBeaver           | `DBeaverData/workspace6/General/.dbeaver/data-sources.json` im App-Datenordner |
| Beekeeper Studio  | `beekeeper-studio/app.db` im App-Datenordner (auch Snap und Flatpak)           |
| Azure Data Studio | `azuredatastudio/User/settings.json` im App-Datenordner                        |
| .pgpass           | `$PGPASSFILE`, sonst `~/.pgpass` (Windows: `%APPDATA%\postgresql\pgpass.conf`) |
| dbt               | `$DBT_PROFILES_DIR/profiles.yml`, sonst `~/.dbt/profiles.yml`                  |
| Colwerk-Export    | keiner, Datei wählen (siehe [Verbindungen teilen](#verbindungen-teilen))       |

Der App-Datenordner ist `~/Library/Application Support` unter macOS, `%APPDATA%` unter Windows und `~/.config` (bei
DBeaver `~/.local/share`) unter Linux.

## Was importiert wird

- **DBeaver**: PostgreSQL-, MySQL-, SQL-Server-, ClickHouse-, SQLite- und DuckDB-Verbindungen mit Ordner, Host, Port,
  Datenbank, Benutzer und Passwort (entschlüsselt mit dem eingebauten Schlüssel von DBeaver), dazu Windows-
  und Azure-Anmeldungen, SSH-Tunnel (ohne Jump-Hosts) und TLS. Verbindungen vom Typ „prod“ werden rot markiert, und
  **Schreibende Anweisungen bestätigen** wird eingeschaltet.
- **Beekeeper Studio**: PostgreSQL, MySQL/MariaDB, SQL Server, SQLite, DuckDB und ClickHouse mit Ordnern, Socket,
  TLS-Einstellungen, SSH-Tunneln (ohne Bastion-Hosts), Farbe und Passwörtern. Der Nur-Lese-Modus von Beekeeper wird zu
  **Schreibende Anweisungen bestätigen**.
- **Azure Data Studio**: SQL-Server- und PostgreSQL-Verbindungen mit Instanz, Verschlüsselung, Application Intent,
  Failover- und Wiederholungseinstellungen; Verbindungsgruppen werden zu Ordnern. Azure Data Studio legt Passwörter im
  Anmeldedatenspeicher des Systems ab, daher fragt die Vorschau danach.
- **.pgpass**: Jede Zeile wird zu einer PostgreSQL-Verbindung namens `user@host:port/db`. Zeilen mit `*` als Host werden
  übersprungen.
- **dbt**: Jede Ausgabe eines Profils wird zu einer Verbindung namens „profile (output)“ (postgres, sqlserver, fabric,
  mysql, mariadb, clickhouse, duckdb). Werte aus `env_var()` werden nicht ausgefüllt, sondern markiert, damit du sie
  danach eintragen kannst.
- **Colwerk-Export**: die Einstellungen der exportierten Verbindungen, außer denen, die das Vertrauen betreffen (siehe unten).

Client-Zertifikate werden nicht importiert. Eine SQL-Server-Verbindung mit **Trust Server Certificate**, aber ohne
eingeschaltete Verschlüsselung (Beekeeper Studio, Azure Data Studio), wird mit **TLS verwenden** und
**Zertifikat nicht prüfen** importiert: Die Einstellung wirkt nur, wenn der Server Verschlüsselung erzwingt, und setzt in
Colwerk TLS voraus.

## Vorschau

Die Vorschau listet jede Verbindung mit ihrem Ziel und Hinweisen auf, zum Beispiel zu Einstellungen, die nicht übernommen
wurden. Verbindungen, die sich nicht importieren lassen, stehen mit Begründung in der Liste. Verbindungen, die es in
Colwerk schon gibt (gleiche Engine und Datei oder gleicher Host, Port, gleiche Datenbank und gleicher Benutzer), sind
markiert und lassen sich nicht auswählen. Fehlt ein Passwort, bietet die Vorschau ein Feld dafür an; lass es leer, um
keins zu speichern.

**Importieren** speichert die ausgewählten Verbindungen. Ihre Passwörter werden wie alle anderen verschlüsselt
gespeichert.

## Verbindungen teilen

Um deine eigene Einrichtung samt Passwörtern auf einen anderen Computer mitzunehmen, nimm stattdessen
[Einstellungen exportieren](/de/docs/reference/data-directory/#auf-einen-anderen-computer-umziehen).

**Ablage → Verbindungen exportieren …** oder der Teilen-Button in der Verbindungsliste speichert Verbindungen als
JSON-Datei (`colwerk-connections.json`), die dein Team weitergeben oder in einem Repository ablegen kann. Anfangs
sind alle Verbindungen ausgewählt; entferne den Haken bei denen, die du nicht teilen willst.

Die Datei enthält jede Einstellung einer Verbindung (Engine, Ordner, Host, Port, Datenbank, Benutzer, Dateipfade, TLS,
SSH, Farbe, Schutzfunktionen, Maskierung), aber keine Geheimnisse: Passwörter, SSH-Passwörter und Key-Passphrasen sowie
Passwörter von MCP-Anmeldungen fehlen, ebenso der SSH-Host-Key, den Colwerk beim ersten Verbinden gespeichert
hat. Verweise auf einen Passwort-Manager (1Password, Bitwarden, Bitwarden Secrets Manager, KeePassXC) bleiben in der
Datei: Sie benennen das Geheimnis, enthalten es aber nicht; jedes Teammitglied liest es also mit seinem eigenen Zugang.

Um die Datei zu importieren, wähle im Importdialog bei **Colwerk-Export** den Button **Datei wählen …**. Die Vorschau
funktioniert wie bei den anderen Quellen: Vorhandene Verbindungen sind markiert, fehlende Passwörter kannst du direkt
eingeben.

Eine geteilte Datei soll nicht entscheiden, wie sehr dieser Rechner einem Server vertraut. Der Import verwirft deshalb
diese Einstellungen und nennt sie in der Vorschau: den SSH-Host-Key, **Zertifikat nicht prüfen** und alle
Einstellungen zu MCP und Maskierung (MCP-Anmeldung, Zugriff, Sandbox, maskierte und nicht maskierte Spalten). Setz sie
bei Bedarf im Verbindungsdialog neu. Verweise auf einen Passwort-Manager zeigt die Vorschau an; importiert werden sie nur,
wenn du jeden einzeln ankreuzt. Colwerk schickt das gelesene Geheimnis an den Server der Verbindung; bestätige also nur
Verweise, die du kennst. Pfade in der Datei (DuckDB- und SQLite-Dateien, CA-Zertifikate, SSH-Keys) müssen auf dem importierenden
Rechner existieren.
