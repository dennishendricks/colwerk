---
title: SSH-Tunnel und TLS
description: Eine Datenbank über einen SSH-Server erreichen und Verbindungen in Colwerk mit TLS verschlüsseln.
sidebar:
  order: 5
---

Beide Einstellungen gibt es für PostgreSQL, MySQL/MariaDB, SQL Server, Oracle, SAP HANA und ClickHouse; du findest
sie unter **Weitere Optionen** im Verbindungsdialog.

## SSH-Tunnel

Schalte **SSH-Tunnel** ein, um die Datenbank über einen SSH-Server zu erreichen. Host und Port der Verbindung werden dann
auf dem SSH-Server aufgelöst. Ein Tunnel lässt sich nicht mit einem Unix-Socket oder einer benannten Instanz kombinieren.

| Feld          | Hinweise                                    |
| ------------- | ------------------------------------------- |
| SSH-Host      | Pflichtfeld.                                |
| SSH-Port      | Standard 22.                                |
| SSH-Benutzer  | Pflichtfeld.                                |
| SSH-Anmeldung | Passwort, Private-Key-Datei oder SSH-Agent. |

- **Passwort**: wird auch verwendet, wenn der Server per Keyboard-Interactive (PAM) fragt.
- **Private-Key-Datei**: z. B. `~/.ssh/id_ed25519`, mit optionaler Passphrase.
- **SSH-Agent**: verwendet den Agent aus `SSH_AUTH_SOCK`, unter Windows den OpenSSH-Agent. Pageant wird nicht
  unterstützt.

Das SSH-Passwort oder die Passphrase kann aus einem [Passwort-Manager](/de/docs/connections/passwords/) kommen.

### Host-Key

Vor der Anmeldung prüft Colwerk den Host-Key des SSH-Servers. Ein Key aus `~/.ssh/known_hosts` gilt ohne Rückfrage; steht
der Host dort mit einem anderen Key (oder ist der Key mit `@revoked` markiert), lehnt Colwerk ab. Für einen Server, der
nicht in `known_hosts` steht, zeigt Colwerk den Fingerprint des Keys und fragt, ob du ihm vertraust: Vergleiche ihn mit
dem Key des Servers (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` auf dem Server). Bevor du bestätigst, sendet
Colwerk nichts an den Server, weder Benutzername noch Passwort; **Abbrechen** beendet den Versuch. Nach einem Klick auf
**Vertrauen** verbindest du dich erneut. MCP-Clients können keinen Key bestätigen: Verbinde dich zuerst einmal in Colwerk.

Colwerk speichert den Host-Key beim ersten erfolgreichen Verbinden (nicht bei **Testen**) und lehnt danach einen anderen
Key ab. Der gespeicherte Fingerprint steht im Dialog. Hat sich der Key absichtlich geändert, klick auf
**Host-Key vergessen**. Ändern sich SSH-Host oder -Port, vergisst Colwerk ihn automatisch.

Alle Sitzungen einer Verbindung teilen sich einen Tunnel. Er wird mit der letzten Sitzung geschlossen und bei Bedarf neu
geöffnet.

## TLS

Schalte **TLS verwenden** ein, um die Verbindung zu verschlüsseln. Unter Weitere Optionen:

- **CA-Zertifikat**: eine PEM-Datei, z. B. für Server mit selbstsigniertem Zertifikat. Leer: die Zertifizierungsstellen
  des Systems. Nicht für Oracle, das immer gegen die CAs des Systems prüft.
- **Zertifikat nicht prüfen**: verschlüsselt, aber ohne Schutz vor Man-in-the-Middle-Angriffen. Nutze das nur zum Testen
  oder in einem vertrauenswürdigen Netz für einen Server mit selbstsigniertem Zertifikat. SQL-Server-Tools nennen das
  **Trust Server Certificate**; ein CA-Zertifikat ist die sicherere Wahl.

SQL Server bietet außerdem:

- **Hostname im Zertifikat**: wenn du dich über eine IP-Adresse oder einen Alias verbindest, das Zertifikat aber auf
  einen anderen Namen ausgestellt ist.
- **Strikte Verschlüsselung (TDS 8.0)**: TLS schon vor der Anmeldung, wie von SQL Server 2022 mit „Force Strict
  Encryption“ verlangt.
