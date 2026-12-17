---
title: Datenbanken
description: Verbindungseinstellungen für PostgreSQL, MySQL und MariaDB, SQL Server, Oracle, SAP HANA, ClickHouse, DuckDB und SQLite in Colwerk.
sidebar:
  order: 2
---

## Server-Datenbanken

PostgreSQL, MySQL/MariaDB, SQL Server, Oracle, SAP HANA und ClickHouse haben diese Felder gemeinsam:

| Feld               | Hinweise                                                                                                              |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Host               | Standard `127.0.0.1`.                                                                                                 |
| Port               | Standards: PostgreSQL 5432, MySQL 3306, SQL Server 1433, Oracle 1521, SAP HANA 30015, ClickHouse 8123 (8443 mit TLS). |
| Datenbank          | Optional; die Standarddatenbank der Verbindung. Oracle: der Servicename; SAP HANA: die Tenant-Datenbank.              |
| Anmeldung          | Erscheint, wenn die Engine mehr als eine Anmeldung anbietet.                                                          |
| Benutzer, Passwort | Das Passwort kann aus einem [Passwort-Manager](/de/docs/connections/passwords/) kommen.                               |
| TLS verwenden      | Verschlüsselt die Verbindung; siehe [SSH-Tunnel und TLS](/de/docs/connections/ssh-tls/).                              |

### Anmeldungen

| Anmeldung                             | PostgreSQL | MySQL | SQL Server | Oracle | SAP HANA | ClickHouse |
| ------------------------------------- | :--------: | :---: | :--------: | :----: | :------: | :--------: |
| Benutzer und Passwort                 |     ✓      |   ✓   |     ✓      |   ✓    |    ✓     |     ✓      |
| Windows (NTLM)                        |            |       |     ✓      |        |          |            |
| Microsoft Entra: Azure CLI / Umgebung |     ✓      |   ✓   |     ✓      |        |          |            |
| Microsoft Entra: Browser (MFA)        |     ✓      |   ✓   |     ✓      |        |          |            |
| Microsoft Entra: Service Principal    |     ✓      |   ✓   |     ✓      |        |          |            |

- **Windows (NTLM)** fragt nach Domäne, Benutzer und Passwort.
- **Entra: Azure CLI / Umgebung** verwendet die Anmeldung von `az login`, Azure PowerShell, `azd` oder die
  `AZURE_*`-Umgebungsvariablen.
- **Entra: Browser (MFA)** öffnet beim Verbinden den Browser zur Anmeldung. Die Anmeldung gilt, bis Colwerk beendet
  wird. Bei SQL Server ist das **Konto** optional und wird bei der Anmeldung nur vorgeschlagen.
- **Entra: Service Principal** meldet sich mit einer App-Registrierung an: Tenant-ID, Client-ID und Client-Secret.
- Bei PostgreSQL und MySQL mit Entra ist der Benutzer der Entra-Benutzer oder die Entra-Gruppe, wie in der Datenbank
  angelegt. SQL Server nimmt den Benutzer aus dem Token.

Unter **Weitere Optionen** kannst du für Entra-Anmeldungen eine **Tenant-ID** angeben (leer: der Standard-Tenant des
Kontos) und für die Browser-Anmeldung eine **Client-ID** deiner eigenen App-Registrierung.

### PostgreSQL

- **Unix-Socket** (Weitere Optionen): das Verzeichnis des Sockets, z. B. `/var/run/postgresql`. Ersetzt den Host.
- **Suchpfad** (`search_path`): Schemas, in denen unqualifizierte Namen gesucht werden. Leer: die Einstellung des
  Servers.

### MySQL und MariaDB

- MySQL hat keine Schemas unterhalb der Datenbank: In der Datenbankauswahl wählst du die Datenbank, und der Schemabaum
  zeigt direkt ihre Tabellen.
- **Unix-Socket** (Weitere Optionen): der Pfad zum Socket, unter Windows die Named Pipe. Ersetzt Host und Port.

### SQL Server

Host und Benutzer kannst du so eingeben, wie SQL-Server-Tools sie schreiben. Bei **Testen** und **Speichern** zerlegt
Colwerk sie in die passenden Felder:

- `10.0.0.5\SQLERP` in **Host** wird zu Host `10.0.0.5` und benannter Instanz `SQLERP`.
- `CORP\jdoe` in **Benutzer** wird zu Benutzer `jdoe` und Domäne `CORP`, und die Anmeldung wechselt zu
  **Windows (NTLM)**.

Unter Weitere Optionen:

- **Benannte Instanz**, z. B. `SQLEXPRESS`: wird über den SQL Server Browser (UDP 1434) gefunden und ersetzt den Port.
- **Verbindungsversuche** (Standard 3): Wiederholungen bei vorübergehenden Fehlern, etwa während Azure SQL Serverless
  aufwacht.
- **Sprache** (`SET LANGUAGE`, z. B. `Deutsch`) und **Datumsformat** (nach Sprache oder `dmy`, `mdy`, `ymd` …).
- **Nur-Lese-Zugriff anfordern** (`ApplicationIntent=ReadOnly`): leitet auf lesbare Replikate einer Availability Group
  oder von Azure SQL um.
- **MultiSubnetFailover**: schnelleres Wiederverbinden nach einem Failover von Listenern, die sich über mehrere Subnetze
  erstrecken.

Skripte werden wie in SQL Server Management Studio an `GO` (auch `GO 5`) in Batches aufgeteilt. Variablen gelten nicht
über ein `GO` hinaus.

### Oracle

Colwerk verbindet sich über node-oracledb im Thin-Modus: Weder Oracle Client noch Instant Client sind nötig.

- **Servicename** (das Feld Datenbank), z. B. `FREEPDB1` oder `ORCLPDB1`. Leer: der Standardservice des Listeners.
- **Host** nimmt auch einen vollständigen Connect-Deskriptor an, `(DESCRIPTION=(ADDRESS=…)(CONNECT_DATA=…))`, der dann
  Port und Servicename ersetzt.
- **TLS verwenden** verbindet über `tcps`. Das Serverzertifikat wird gegen die CAs des Systems geprüft; **Zertifikat
  nicht prüfen** überspringt nur die Prüfung des Hostnamens. Eine CA-Datei wird nicht unterstützt.
- Native Netzwerkverschlüsselung (`SQLNET.ENCRYPTION_SERVER`) wird nicht unterstützt; verwende TLS.

Skripte trennt Colwerk wie SQL\*Plus: `;` beendet eine SQL-Anweisung, ein `/` allein in einer Zeile beendet einen PL/SQL-Block
(`begin … end;`, `declare …`) oder ein `create procedure`, `function`, `package`, `trigger` oder `type`. Mit
`DBMS_SQL.RETURN_RESULT` zurückgegebene Ergebnisse erscheinen als Ergebnismengen. `q'[…]'`-Strings werden erkannt.

Oracle hat keine `BEGIN`-Anweisung: Jede Anweisung wird einzeln committet, bis `set transaction` oder `savepoint` eine
Transaktion startet, die dann bis `commit` oder `rollback` dauert. DDL committet die offene Transaktion, wie in Oracle
üblich.

Datums- und Zeitwerte werden auf die Millisekunde genau angezeigt. `NUMBER`-Spalten mit Scale 0 und bis zu 15 Stellen
erscheinen als Zahlen, alle anderen `NUMBER`-Werte exakt als Text. Eine **schreibgeschützte Verbindung** macht auf
Oracle 23ai auch die Sitzung schreibgeschützt; auf älteren Versionen greift nur die Prüfung des SQL-Texts durch Colwerk.

### SAP HANA

Colwerk verbindet sich über den JavaScript-Client `hdb` von SAP; den SAP-HANA-Client musst du nicht installieren.

- **Port**: der SQL-Port der Datenbank, `3<instance>15` bei einer einzelnen Datenbank, oder der Port der
  Systemdatenbank (`3<instance>13`) zusammen mit einer **Tenant-Datenbank**.
- **TLS verwenden**: SAP HANA Cloud verlangt TLS (Port 443). **CA-Zertifikat** und **Zertifikat nicht prüfen** werden
  unterstützt.

Anweisungen enden mit `;`; die Rümpfe von `create procedure`, `create function`, `create trigger` und
`do begin … end`-Blöcken bleiben zusammen. Wie bei Oracle werden Anweisungen einzeln committet, bis `set transaction` eine
Transaktion startet. Um eine laufende Abfrage zu stoppen, öffnet Colwerk eine zweite Verbindung und führt
`ALTER SYSTEM CANCEL SESSION` aus; dafür ist eventuell das Privileg `SESSION ADMIN` nötig.

Der Plan wird ohne Laufzeitstatistik angezeigt (kein **Analyze**).

### ClickHouse

Colwerk spricht mit ClickHouse über dessen HTTP-Schnittstelle (Port 8123 oder 8443 mit TLS). Datenbank und Benutzer
sind standardmäßig `default`. Jeder Tab hat seine eigene ClickHouse-Sitzung; temporäre Tabellen und `SET`-Optionen
bleiben also pro Tab erhalten. ClickHouse verwirft sie nach einer Stunde ohne Abfrage. ClickHouse hat keine
Transaktionen.

## Datei-Datenbanken

### DuckDB

- **Datenbankdatei**: ein absoluter Pfad, ausgewählt mit **Durchsuchen …**. Leer oder `:memory:` erzeugt eine
  In-Memory-Datenbank, die sich die Tabs der Verbindung teilen.
- **Neue Datei kompatibel mit DuckDB 1.x anlegen** (Weitere Optionen): gilt nur, wenn die Datei noch nicht existiert.
  DuckDB 1.x kann Dateien im Format von DuckDB 2 nicht öffnen.
- **KI-Assistenten (MCP) Dateien und URLs lesen lassen** (Weitere Optionen): siehe
  [DuckDB-Dateien](/de/docs/mcp/#duckdb-dateien).

DuckDB sperrt seine Datei, solange sie geöffnet ist; **Verbindung trennen** gibt sie für andere Programme frei.

### SQLite

- **Datenbankdatei**: ein absoluter Pfad oder `:memory:` für eine temporäre Datenbank, die sich die Tabs der Verbindung
  teilen und die mit dem letzten Tab gelöscht wird.

SQLite kann eine laufende Anweisung nicht unterbrechen: Abbrechen beendet die Sitzung des Tabs, was eine offene
Transaktion zurückrollt und temporäre Tabellen verwirft. SQLite hat keine Dezimal- oder Zeitstempeltypen; solche Werte
kommen also so zurück, wie sie gespeichert sind (Text oder Zahl).

### Dateien direkt öffnen

Doppelklicke auf eine `.duckdb`-, `.sqlite`- oder `.sqlite3`-Datei, zieh sie auf das Fenster oder öffne sie mit
**Ablage → Öffnen …**. Colwerk wählt die vorhandene Verbindung zu dieser Datei aus oder legt eine neue mit dem Namen
der Datei an.

Unter macOS fragt das System einmal, ob Colwerk auf Dateien in Ordnern wie Dokumente oder Downloads zugreifen darf.
Hast du abgelehnt, zeigt der Schemabaum `Operation not permitted`, und macOS fragt nicht erneut: **Zugriff in den
Systemeinstellungen erlauben** öffnet Datenschutz & Sicherheit → Dateien und Ordner, wo du den Ordner für Colwerk
einschaltest.

## Der DuckDB-Treiber

Colwerk enthält die native Bibliothek von DuckDB in komprimierter Form. Beim ersten Start nach einer Installation oder
einem Update entpackt Colwerk sie ins [Datenverzeichnis](/de/docs/reference/data-directory/); ein Download ist nicht
nötig. Seine Erweiterungen für Excel, HTTP und S3 installiert DuckDB bei der ersten Verwendung selbst; die Erweiterungen für
die Lakehouse-Formate lädst du mit **Datenbanktreiber laden** im Verbindungsdialog.
