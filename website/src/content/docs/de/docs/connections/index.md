---
title: Verbindungen verwalten
description: Datenbankverbindungen in Colwerk anlegen, ordnen, farblich markieren und schützen.
sidebar:
  order: 1
---

Der Verbindungs-Button oben in der Seitenleiste öffnet die Liste der Verbindungen. **Neu** legt eine an, **Importieren**
übernimmt sie aus [anderen Tools](/de/docs/connections/import/), und der Stift-Button, der beim Darüberfahren mit der
Maus erscheint, bearbeitet eine. Dieselben Aktionen stehen im Menü **Ablage**.

## Der Verbindungsdialog

Jede Verbindung hat einen **Namen**, einen optionalen **Ordner** und ein **Datenbanksystem**. Die übrigen Felder hängen
von der Engine ab:

- [Datenbanken](/de/docs/connections/databases/): PostgreSQL, MySQL/MariaDB, SQL Server, Oracle, SAP HANA, ClickHouse,
  DuckDB und SQLite.
- [Lakehouses](/de/docs/connections/lakehouses/): Iceberg, Delta Lake, Unity Catalog und OneLake.
- [Dateien und URLs](/de/docs/connections/files/): CSV, Parquet, JSON und Excel über DuckDB.

Seltener gebrauchte Einstellungen liegen unter **Weitere Optionen**; der Bereich klappt von selbst auf, wenn eine
gespeicherte Verbindung eine davon nutzt: [SSH-Tunnel und TLS](/de/docs/connections/ssh-tls/), Engine-spezifische
Optionen, die [MCP-Anmeldung](/de/docs/mcp/#eine-eigene-anmeldung), die
[PII-Maskierung](/de/docs/data/masking/#spalten-einer-verbindung), die [Farbe](#farbe) und die
[Schutzfunktionen](#schutzfunktionen).

**Testen** versucht, mit den Werten im Dialog eine Verbindung herzustellen; **Speichern** (oder Enter) speichert die
Verbindung. Passwörter werden verschlüsselt gespeichert oder bei jedem Verbinden aus einem
[Passwort-Manager](/de/docs/connections/passwords/) gelesen. Wenn du eine Verbindung bearbeitest, behält ein leeres
Passwortfeld das gespeicherte Passwort; ein Schalter darunter entfernt es.

**Löschen** entfernt die Verbindung sofort, ohne Rückfrage.

### Ordner

Gib einen Ordnernamen ein, um Verbindungen zu gruppieren; vorhandene Ordner werden vorgeschlagen. Ordner haben nur eine
Ebene, stehen vor den Verbindungen ohne Ordner und lassen sich zuklappen. Lass das Feld für die oberste Ebene leer.

## Farbe

Gib einer Verbindung eine Farbe, zum Beispiel Rot für Produktion. Sie markiert die Verbindung in der Liste, ihre Tabs
und die Werkzeugleiste jedes Tabs, der sie nutzt. Zur Wahl: keine, Rot, Orange, Gelb, Grün, Blau und Lila.

## Schutzfunktionen

Diese Einstellungen stehen am Ende von **Weitere Optionen**. Sie schützen vor Versehen, nicht vor einem entschlossenen
Benutzer: Für echten Schutz verwende eine Datenbankanmeldung mit genau den Rechten, die sie braucht, und keinen
weiteren.

### Schreibgeschützt

Bevor irgendetwas läuft, lehnt Colwerk jedes Skript ab, das Daten oder Strukturen ändern könnte, und die Werkzeugleiste
zeigt das Abzeichen **Schreibgeschützt**. Wo die Datenbank es unterstützt, schränkt Colwerk auch die Sitzung ein:

| Engine     | Was „schreibgeschützt“ bewirkt                                                                                 |
| ---------- | -------------------------------------------------------------------------------------------------------------- |
| PostgreSQL | Setzt `default_transaction_read_only`. Eine Sitzung kann das mit `SET` wieder abschalten.                      |
| MySQL      | `SET SESSION TRANSACTION READ ONLY`. Temporäre Tabellen bleiben beschreibbar; eine Sitzung kann es abschalten. |
| SQL Server | Es gibt keine schreibgeschützte Sitzung: Colwerk prüft nur den SQL-Text.                                       |
| Oracle     | `ALTER SESSION SET READ_ONLY = TRUE` auf Oracle 23ai; ältere Versionen: nur Prüfung des SQL-Texts.             |
| SAP HANA   | Es gibt keine schreibgeschützte Sitzung: Colwerk prüft nur den SQL-Text.                                       |
| ClickHouse | Sendet `readonly = 2` mit jeder Anfrage (nur Lesen und Ändern von Einstellungen).                              |
| DuckDB     | Öffnet die Datenbankdatei schreibgeschützt. In-Memory-Datenbanken: nur Prüfung des SQL-Texts.                  |
| SQLite     | Öffnet die Datenbankdatei schreibgeschützt.                                                                    |
| Lakehouses | Nur Prüfung des SQL-Texts. Für echten Schutz Katalog-Zugangsdaten mit Lesezugriff verwenden.                   |

Schreibgeschützte Verbindungen zeigen in der Verbindungsliste ein Schloss. Das Bearbeiten von Zeilen im Grid, Probeläufe
und Datenimporte sind für sie nicht verfügbar.

### Schreibende Anweisungen bestätigen

Fragt nach, bevor eine Anweisung läuft, die Daten oder Strukturen ändern könnte, zeigt das SQL und bietet, wo verfügbar,
einen [Probelauf](/de/docs/editor/safety/#probelauf) an. Skripte werden Anweisung für Anweisung geprüft, ein Skript, das
nur aus `SELECT`s besteht, läuft also ohne Rückfrage. Standardmäßig aus.

### UPDATE und DELETE ohne WHERE stoppen

Führt `UPDATE` und `DELETE` ohne `WHERE` sowie `TRUNCATE` erst nach ausdrücklicher Bestätigung aus. Standardmäßig an,
wenn schreibende Anweisungen bestätigt werden.

### Vor vollständigem Lesen großer Tabellen warnen

Führt vor jeder Abfrage `EXPLAIN` aus (nie `ANALYZE`) und warnt, wenn der Plan eine große Tabelle vollständig liest. Die
**Zeilenschwelle** legt fest, was als groß gilt (Standard 1.000.000 Zeilen, laut Tabellenstatistik). Verfügbar für
PostgreSQL, MySQL/MariaDB, SQL Server und ClickHouse; standardmäßig an, wenn schreibende Anweisungen bestätigt werden.
Siehe [Schutzfunktionen](/de/docs/editor/safety/#planprüfung).

## Verbinden und trennen

Colwerk öffnet Datenbanksitzungen, wenn sie gebraucht werden: eine pro Editor-Tab, dazu eine pro Verbindung und
Datenbank für den Schemabaum. Einen eigenen Verbindungsschritt gibt es bei Server-Datenbanken nicht.

DuckDB sperrt seine Datenbankdatei, solange sie geöffnet ist. Eine DuckDB-Verbindung hat deshalb in der Seitenleiste
einen Button **Verbindung trennen** (und **Ablage → Verbindung trennen**), der alle ihre Sitzungen schließt und die
Datei für andere Programme freigibt. Offene Transaktionen in ihren Tabs werden zurückgerollt; Colwerk fragt vorher nach.

## Die Datenbank wählen

Bei Engines mit mehreren Datenbanken (PostgreSQL, MySQL/MariaDB, SQL Server, ClickHouse sowie die Kataloge von Unity
Catalog und die Lakehouses von OneLake) wählt die Auswahl unter der Verbindungsliste die Datenbank des Schemabaums und
neuer Tabs. Standard ist die Datenbank, die in der Verbindung eingetragen ist. Jeder Tab kann Verbindung und Datenbank
in seiner Werkzeugleiste wechseln; bei einer offenen Transaktion fragt Colwerk vorher nach, weil der Wechsel sie
zurückrollt.
