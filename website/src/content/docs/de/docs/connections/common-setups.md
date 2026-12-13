---
title: Typische Konfigurationen
description: Typische Verbindungen in Colwerk Schritt für Schritt einrichten und wie andere Tools dieselben Optionen nennen.
sidebar:
  order: 8
---

Die Felder selbst sind unter [Datenbanken](/de/docs/connections/databases/) und
[SSH-Tunnel und TLS](/de/docs/connections/ssh-tls/) beschrieben. Diese Seite zeigt, wie sie in typischen Fällen
zusammenspielen.

## SQL Server in einer Windows-Domäne

Ein Server im Firmennetz mit benannter Instanz, Domänenanmeldung und selbstsigniertem Zertifikat; andere Tools
schreiben dafür `10.0.0.5\SQLERP` und `CORP\jdoe`.

1. **Host**: `10.0.0.5\SQLERP` oder `10.0.0.5` mit **Benannte Instanz** `SQLERP` unter Weitere Optionen. Die erste
   Form zerlegt Colwerk beim Testen und Speichern selbst. Lass den Port leer: Der SQL Server Browser meldet ihn.
2. **Anmeldung**: **Windows (NTLM)**, mit **Domäne** `CORP`, Benutzer `jdoe` und dem Windows-Passwort. Gibst du
   `CORP\jdoe` als Benutzer mit der Anmeldung **Benutzer und Passwort** ein, hat das dieselbe Wirkung: Colwerk wechselt
   zu Windows (NTLM) und trägt die Domäne ein.
3. **TLS verwenden** einschalten, dazu unter Weitere Optionen entweder ein **CA-Zertifikat** (die PEM-Datei deiner
   Firmen-CA) oder **Zertifikat nicht prüfen**. Letzteres heißt in anderen Tools **Trust Server Certificate**.

Wenn die Verbindung fehlschlägt:

- **Timeout oder „instance not found“**: Der SQL Server Browser läuft nicht oder UDP-Port 1434 ist gesperrt. Frag nach
  dem TCP-Port der Instanz und trag ihn statt der benannten Instanz als **Port** ein.
- **Zertifikatsfehler** (z. B. „self-signed certificate“): Der Server erzwingt Verschlüsselung mit einem Zertifikat, dem
  dein System nicht vertraut. Gib ein CA-Zertifikat an oder schalte Zertifikat nicht prüfen ein.
- **Anmeldung fehlgeschlagen**: Die Domäne ist meist der kurze (NetBIOS-)Name, also `CORP` statt `corp.example.com`.

## SQL Server hinter einem SSH-Server

Ein SSH-Tunnel kann keine benannte Instanz nachschlagen, weil die Abfrage über UDP läuft. Gib stattdessen den festen
TCP-Port der Instanz ein. Um ihn herauszufinden, führ Folgendes in einer bereits verbundenen Sitzung aus, z. B. in SQL
Server Management Studio:

```sql
select local_tcp_port from sys.dm_exec_connections where session_id = @@spid
```

Host und Port werden dann auf dem SSH-Server aufgelöst, `localhost` ist also der SSH-Server selbst.

## Azure SQL Database

1. **Host**: `myserver.database.windows.net`, Port 1433.
2. **TLS verwenden** einschalten. Die Zertifikate von Azure sind von öffentlichen CAs signiert; weitere
   TLS-Einstellungen sind nicht nötig.
3. **Anmeldung**: **Benutzer und Passwort** für SQL-Logins oder eine der Microsoft-Entra-Anmeldungen.
4. Optional unter Weitere Optionen: **Verbindungsversuche** für Serverless-Datenbanken, die einen Moment zum Aufwachen
   brauchen, und **Nur-Lese-Zugriff anfordern** für schreibgeschützte Replikate.

## PostgreSQL und MySQL in der Cloud

Verwaltete Datenbanken (Amazon RDS, Azure Database, Google Cloud SQL) verlangen meist TLS.

1. **TLS verwenden** einschalten.
2. **CA-Zertifikat**: das CA-Bundle des Anbieters als PEM-Datei. Ohne das Bundle schlägt die Zertifikatsprüfung bei
   Anbietern fehl, deren CA nicht im Zertifikatsspeicher deines Systems liegt.
3. Nur zum Ausprobieren einer Verbindung: **Zertifikat nicht prüfen** statt der CA-Datei.

## Namen in anderen Tools

| Andere Tools                                                       | Colwerk                                                     |
| ------------------------------------------------------------------ | ----------------------------------------------------------- |
| `Server=host\instance`, Host `host\instance`                       | Host und **Benannte Instanz** (automatisch zerlegt)         |
| `Server=host,1433`                                                 | Host und **Port**                                           |
| `DOMAIN\user`, Integrated Security, Windows-Authentifizierung      | **Windows (NTLM)** mit Domäne, Benutzer und Passwort        |
| `Encrypt=True`, `Encrypt=Mandatory`                                | **TLS verwenden**                                           |
| `Encrypt=Strict`                                                   | **TLS verwenden** und **Strikte Verschlüsselung (TDS 8.0)** |
| `TrustServerCertificate=True`                                      | **TLS verwenden** und **Zertifikat nicht prüfen**           |
| `HostNameInCertificate=…`                                          | **Hostname im Zertifikat**                                  |
| `ApplicationIntent=ReadOnly`                                       | **Nur-Lese-Zugriff anfordern**                              |
| `MultiSubnetFailover=True`                                         | **MultiSubnetFailover**                                     |
| PostgreSQL `sslmode=require`                                       | **TLS verwenden** und **Zertifikat nicht prüfen**           |
| PostgreSQL `sslmode=verify-full`, MySQL `ssl-mode=VERIFY_IDENTITY` | **TLS verwenden**, optional mit **CA-Zertifikat**           |
| `sslrootcert=…`, `ssl-ca=…`                                        | **CA-Zertifikat**                                           |

Windows (NTLM) braucht ein Passwort: Colwerk kann sich nicht mit der aktuellen Windows-Sitzung anmelden (Kerberos Single
Sign-on). Wie du Verbindungen aus anderen Tools in einem Rutsch übernimmst, steht unter
[Verbindungen importieren](/de/docs/connections/import/).
