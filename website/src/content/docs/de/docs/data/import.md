---
title: Daten importieren
description: Lade CSV-, TSV-, JSON-, NDJSON-, Excel- und Parquet-Dateien oder eine Tabelle einer anderen Verbindung in eine neue oder vorhandene Tabelle.
sidebar:
  order: 5
---

Der Import-Assistent lädt eine Datei oder eine Tabelle bzw. Abfrage aus einer anderen Verbindung in eine Tabelle. Du
öffnest ihn über **Ablage → Daten importieren …**, den Import-Button im Kopf des Schemabaums oder das Kontextmenü einer
Tabelle: **Daten importieren …** (in diese Tabelle) oder **In Verbindung kopieren …** (aus dieser Tabelle).

## 1. Quelle

- **Datei**: eine lokale Datei. Unterstützt werden CSV, TSV (`.tsv`, `.tab`), JSON, NDJSON (`.ndjson`, `.jsonl`), Excel
  (`.xlsx`) und Parquet; Textformate dürfen mit `.gz` oder `.zst` komprimiert sein. Dateien werden mit dem
  mitgelieferten DuckDB gelesen.
- **Tabelle oder Abfrage einer Verbindung**: eine Tabelle oder eine einzelne lesende `SELECT`- oder `WITH`-Abfrage.
  Eine Tabelle behält ihre deklarierten Spaltentypen.

## 2. Ziel und Zuordnung

Die Vorschau zeigt die ersten 20 Zeilen. Wähle die **Zielverbindung**: PostgreSQL, MySQL/MariaDB, SQL Server, Oracle,
SAP HANA, ClickHouse, DuckDB oder SQLite; sie darf nicht schreibgeschützt sein. Oracle und SAP HANA nehmen nur eine
Zeile pro `INSERT` an, daher sind Importe dorthin langsamer.

- **Vorhandene Tabelle**: Ordne jede Quellspalte einer Zielspalte zu oder überspringe sie. Spalten mit gleichem Namen
  (ohne Beachtung der Groß-/Kleinschreibung) werden automatisch zugeordnet.
- **Neue Tabelle**: Gib Schema und Tabellennamen ein (standardmäßig der Dateiname). Lege für jede Spalte fest, ob sie
  importiert wird, wie sie heißt, welchen Typ sie hat und ob sie zum Primärschlüssel gehört. Colwerk übersetzt die
  Quelltypen in den Zieldialekt und zeigt die `CREATE TABLE`-Anweisung, die es ausführen wird, damit du sie vorher
  prüfen kannst.
  ClickHouse-Tabellen werden als `MergeTree` angelegt, sortiert nach dem Schlüssel.

## 3. Laden

| Strategie            | Was passiert                                                                                                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Anhängen             | Fügt die Zeilen der Tabelle hinzu.                                                                                                                                                                                             |
| Leeren und neu laden | Löscht zuerst alle Zeilen der Tabelle.                                                                                                                                                                                         |
| Upsert               | Aktualisiert Zeilen, deren Schlüsselspalten übereinstimmen, und fügt die übrigen ein. Braucht einen Primärschlüssel oder Unique-Constraint; für ClickHouse nicht verfügbar. MySQL vergleicht über jeden eindeutigen Schlüssel. |

In eine neue Tabelle werden die Zeilen immer angehängt.

- **Zeilen je Stapel**: Standard 500 (bis 10.000, auf SQL Server bis 1.000). Jeder Stapel wird in einer eigenen
  Transaktion geschrieben; auf ClickHouse, das keine Transaktionen kennt, ist jeder Stapel ein Insert.
- **Bei Fehlern**: **Abbrechen** (der fehlerhafte Stapel wird zurückgerollt) oder **Fehlerhafte Zeilen überspringen**
  (der fehlerhafte Stapel wird Zeile für Zeile wiederholt, und die fehlerhaften Zeilen werden gezählt).
- **Ein fehlgeschlagenes `COMMIT`** (Timeout, Abbruch, Verbindung verloren) stoppt den Import, unabhängig von **Bei
  Fehlern**: Die Datenbank kann die Zeilen trotzdem gespeichert haben, deshalb werden sie nicht erneut geschrieben.
  Colwerk nennt die Zahl der Zeilen mit unbekanntem Ausgang; prüfe die Zieltabelle, bevor du erneut importierst. Dasselbe
  gilt, wenn die Verbindung während eines Inserts abbricht, der sich selbst committet (ClickHouse, einzeln wiederholte
  Zeilen).
- **Alles oder nichts**: führt den ganzen Import in einer Transaktion aus statt in einer pro Stapel. Ein Fehler oder
  ein Abbruch rollt jede Zeile zurück, die Tabelle bleibt also, wie sie war; fehlerhafte Zeilen werden nicht
  übersprungen. Auf PostgreSQL, SQL Server, DuckDB und SQLite werden auch das Anlegen einer neuen Tabelle und das Leeren
  zurückgerollt. Auf MySQL/MariaDB, Oracle und SAP HANA committen `CREATE TABLE` und `TRUNCATE` sofort, daher laufen sie
  vor der Transaktion: Eine neue Tabelle bleibt dann leer, eine geleerte Tabelle ebenfalls. Für ClickHouse gibt es die
  Option nicht, da es keine Transaktionen kennt. Ein langer Import hält seine Sperren bis zum Ende.

Fragt die Zielverbindung vor schreibenden Anweisungen nach oder hast du **Leeren und neu laden** gewählt, zeigt Colwerk,
was es ausführen wird, und fragt vor dem Start nach.

## Fortschritt

Der Assistent zeigt gelesene, eingefügte, aktualisierte und fehlgeschlagene Zeilen. Der Balken füllt sich mit dem bisher
gelesenen Teil einer Datei, bei einer Tabelle gemessen an der Zeilenzahl aus den Statistiken der Datenbank. Bei einer
Abfrage, deren Zeilenzahl nicht bekannt ist, zeigt er nur, dass der Import läuft. **Abbrechen** stoppt den Import;
bereits geschriebene Stapel bleiben erhalten, außer bei **Alles oder nichts**.
Am Ende öffnet **Zieltabelle abfragen** das Ergebnis in einem neuen Tab.

:::note
Der Import committet Stapel für Stapel, daher hinterlässt ein gestoppter Import die bis dahin geschriebenen Stapel;
wähle **Alles oder nichts**, um das zu vermeiden. Quelle und Ziel in derselben
SQLite-Datei werden nicht unterstützt.
:::
