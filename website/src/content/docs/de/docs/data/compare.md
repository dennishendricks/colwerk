---
title: Schema- und Datenvergleich
description: Vergleiche zwei Schemas oder eine Tabelle über zwei Verbindungen und erhalte ein Deploy- oder Abgleich-Skript, das du selbst ausführst.
sidebar:
  order: 6
---

**Vergleichen** in der Tab-Leiste vergleicht zwei Schemas oder eine Tabelle über zwei Verbindungen derselben
Datenbank-Engine. Nichts wird automatisch ausgeführt: Colwerk schreibt ein Skript, das du kopieren oder in einem neuen
Tab öffnen kannst.

Wähle Verbindung, Datenbank und Schema für **Quelle** und **Ziel**, beim Datenvergleich zusätzlich die Tabelle.

## Schemavergleich

Verfügbar für PostgreSQL 12+, MySQL/MariaDB und SQL Server.

Verglichen werden Tabellen, Spalten (Typ, NULL-Zulässigkeit, Default, Identity, generiert), Primärschlüssel, Unique-,
Check- und Fremdschlüssel-Constraints, Indizes und Views.

Nicht verglichen werden Sequenzen außer serial und identity, Routinen, Trigger, Typen und Enums, Kommentare,
Berechtigungen, Partitionierung, Tabellenoptionen, Materialized Views und die Reihenfolge der Spalten. Objekte, die
Colwerk nicht vergleichen kann, etwa funktionale Indizes, werden mit einem entsprechenden Hinweis aufgeführt.

Filtere das Ergebnis nach Unterschieden, Objekten nur in Quelle oder Ziel, unterschiedlichen oder identischen Objekten.
Klappst du ein Objekt auf, siehst du, welche Spalten, Constraints und Indizes sich unterscheiden, und die
`CREATE`-Anweisungen beider Seiten nebeneinander.

### Deploy-Skript

Das **Deploy-Skript** bringt das Ziel auf den Stand der Quelle. Es löscht, was nur im Ziel existiert (auch Tabellen!),
legt an, was nur in der Quelle existiert, und ändert, was sich unterscheidet, in einer Reihenfolge, die Fremdschlüssel
und Views berücksichtigt. Auf PostgreSQL läuft es in einer Transaktion, auf SQL Server in einer Transaktion mit
`GO`-Batches; MySQL kann Strukturänderungen nicht zurückrollen. Wird in PostgreSQL eine View gelöscht, nimmt sie die
von ihr abhängigen Views mit; das Skript legt sie danach wieder an. **In neuem Tab öffnen** öffnet es auf der
Zielverbindung.

:::caution
Lies das Deploy-Skript, bevor du es ausführst: Tabellen, die nur im Ziel existieren, werden gelöscht.
:::

## Datenvergleich

Verfügbar für PostgreSQL, MySQL/MariaDB, SQL Server, SQLite und DuckDB, jeweils für eine Tabelle.

- **Schlüsselspalten**: standardmäßig der Primärschlüssel der Quelle. Der Schlüssel muss eindeutig sein und darf kein
  `NULL` enthalten.
- Verglichen werden nur Spalten, die es auf beiden Seiten gibt; generierte und berechnete Spalten bleiben außen vor.
- Arrays, Geometrien, XML und verschachtelte Typen lassen sich nicht vergleichen.

Colwerk liest beide Tabellen nach Schlüssel sortiert und führt sie zusammen, daher brauchen auch große Tabellen wenig
Speicher. Das Ergebnis zählt identische Zeilen, Zeilen nur in Quelle oder Ziel und unterschiedliche Zeilen, mit jeweils
bis zu 1.000 Beispielen; bei unterschiedlichen Zeilen nennt es die geänderten Spalten.

### Abgleich-Skript

Das **Abgleich-Skript** gleicht die Zeilen des Ziels an die der Quelle an: `DELETE` für Zeilen nur im Ziel, `UPDATE`
der geänderten Spalten, `INSERT` für Zeilen nur in der Quelle, in einer Transaktion. Identity-Spalten werden
berücksichtigt (PostgreSQL `OVERRIDING SYSTEM VALUE`, SQL Server `IDENTITY_INSERT`). Ein Skript mit mehr als 10.000
Anweisungen wird nicht angezeigt, sondern mit **Skript speichern …** in einer Datei gespeichert.
