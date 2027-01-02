---
title: Personenbezogene Daten maskieren
description: Maskiere Spalten mit personenbezogenen Daten (PII) in Exporten und in den Antworten an KI-Assistenten, mit anpassbaren Mustern für Spaltennamen.
sidebar:
  order: 4
---

Colwerk kann Spalten mit personenbezogenen Daten, etwa E-Mail-Adressen, Namen oder IBANs, an zwei Stellen maskieren:

- in **Exporten**, wenn du **PII maskieren** in der Exportleiste wählst,
- in den Antworten an **KI-Assistenten** ([MCP](/de/docs/mcp/)), standardmäßig für jede Verbindung aktiv.

Das Ergebnisgrid zeigt immer die echten Werte. Maskierte Spalten tragen ein Schildsymbol im Kopf, und wenn du sie im
Grid bearbeitest, wird geschrieben, was du eintippst, nie ein maskierter Wert.

## Muster

Welche Spalten maskiert werden, hängt von ihrem Namen ab. Öffne **Einstellungen → PII-Maskierung**, um die Muster zu
sehen. Jedes Muster ist ein regulärer Ausdruck, der auf den Spaltennamen in Kleinbuchstaben angewendet wird, wobei
camelCase und andere Trennzeichen als snake_case geschrieben werden (`firstName` wird als `first_name` geprüft, `E-Mail`
als `e_mail`). Das erste passende Muster bestimmt die Maskierung; deine eigenen Muster werden vor den eingebauten
geprüft.

| Eingebautes Muster                               | Beispiele                                                                               | Maskierung |
| ------------------------------------------------ | --------------------------------------------------------------------------------------- | ---------- |
| E-Mail-Adresse                                   | `email`, `E-Mail`, `customerEmail`, `mail`                                              | Teilweise  |
| Telefonnummer                                    | `phone`, `telefon`, `telnr`, `mobilnummer`, `mobil_1`, `fax1`                           | Teilweise  |
| Vor- und Nachname                                | `first_name`, `nachname`, `familienname`, `username`, `kontoinhaber`                    | Ersetzen   |
| IP- und Geräteadressen                           | `ip`, `ip_address`, `mac_address`, `device_id`, `imei`                                  | Hash       |
| Straße und Adresse                               | `street`, `strasse`, `address`, `adresszusatz`, `hausnr`                                | Ersetzen   |
| Postleitzahl                                     | `zip`, `postal_code`, `plz`, `postleitzahl`                                             | Ersetzen   |
| Geburtsdatum                                     | `birth_date`, `dob`, `geburtsdatum`, `geb_dat`, `gebtag`                                | Ersetzen   |
| Bank-, Karten- und Kreditdaten                   | `iban`, `blz`, `card_number`, `cvv`, `kredit`, `credit_limit`                           | Teilweise  |
| Ausweis-, Steuer- und Sozialversicherungsnummern | `ssn`, `steuernummer`, `svnr`, `versichertennummer`, `fuehrerschein`, `kfz_kennzeichen` | Ersetzen   |
| Geschlecht, Religion, Gesundheit und Herkunft    | `geschlecht`, `konfession`, `staatsangehoerigkeit`, `krankenkasse`, `diagnose`          | Ersetzen   |
| Passwörter, Tokens und Schlüssel                 | `password`, `kennwort`, `pin`, `api_key`, `token`                                       | Leer       |
| Koordinaten (standardmäßig aus)                  | `latitude`, `lng`, `geo_location`                                                       | Ersetzen   |
| Spalte `name` (standardmäßig aus)                | `name`                                                                                  | Ersetzen   |

Koordinaten und die Spalte `name` sind standardmäßig aus, weil sie oft Dinge statt Personen beschreiben, etwa den
Standort einer Filiale oder den Namen eines Produkts. Du kannst jedes Muster ein- oder ausschalten oder seine
Maskierung ändern. Unter der Liste fügst du eigene Muster hinzu, zum Beispiel
`kunden_?nr` für Kundennummern. Die Muster werden in `settings.json` im
[Datenverzeichnis](/de/docs/reference/data-directory/) gespeichert.

## Maskierung

| Maskierung | Ergebnis                                                                                                                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Ersetzen   | `***`                                                                                                                                                                                |
| Teilweise  | E-Mail-Adressen behalten den ersten Buchstaben und die Domain (`j***@example.com`), andere Werte die letzten 4 Zeichen (`***3000`); Werte mit weniger als 8 Zeichen werden zu `***`. |
| Hash       | Ein Hash aus 16 Zeichen. Derselbe Wert bekommt immer denselben Hash, daher funktionieren Joins über exportierte Tabellen weiterhin.                                                  |
| Leer       | `NULL`                                                                                                                                                                               |

`NULL` bleibt `NULL`. Eine maskierte Spalte wird als Text geschrieben, außer bei **Leer**. In JSON-Werten und Structs
werden Schlüssel, die auf ein Muster passen, in jeder Verschachtelungstiefe ebenfalls maskiert. PostgreSQL-Zeilen, die
als ein Wert selektiert werden (`select c from customers c`), werden immer ersetzt.

Der Hash wird mit einem geheimen Schlüssel gebildet, der aus dem Schlüssel von Colwerk im Schlüsselbund des
Betriebssystems abgeleitet ist. Er lässt sich also nicht umkehren, indem man bekannte Werte hasht, und
ist bei jedem Export von diesem Computer gleich. Gehashte Daten gelten als pseudonymisiert, nicht als anonymisiert:
Für einen anonymen Export nimm **Ersetzen** oder **Leer**.

## Spalten einer Verbindung

Manche Spalten brauchen eine Entscheidung pro Datenbank. Dafür gibt es im Verbindungsdialog unter **Weitere Optionen**
zwei Listen:

- **Immer maskieren**: Spalten, die zusätzlich zu den Mustern maskiert werden, als `column`, `table.column` oder
  `schema.table.column`.
- **Nie maskieren**: Spalten, auf die ein Muster versehentlich passt.

Das Spaltenmenü im Ergebnisgrid macht dasselbe mit einem Klick: **Spalte maskieren** oder **Spalte nicht maskieren**
fügt den Spaltennamen einer dieser Listen hinzu, ohne neu zu verbinden.

Ein Abfrageergebnis verrät nicht, aus welcher Tabelle eine Spalte stammt. Wo die Tabelle unbekannt ist, gilt ein
qualifizierter Eintrag in **Immer maskieren** für jede Spalte dieses Namens, ein qualifizierter Eintrag in **Nie
maskieren** für keine. Die MCP-Tools `sample-rows`, `describe-table` und `search-schema` kennen die Tabelle, dort
gelten qualifizierte Einträge also genau.

## Exporte

Schalte **PII maskieren** in der Exportleiste vor **Speichern unter …** ein. Der Tooltip der Checkbox listet die Spalten
auf, die maskiert werden, und die Meldung nach dem Speichern nennt die maskierten Spalten. Die Maskierung gilt für jedes
Format und sowohl für die angezeigten Zeilen als auch für das gesamte Ergebnis. **Kopieren als** kopiert die Werte
unmaskiert.

## KI-Assistenten

Ist **PII für KI-Assistenten maskieren** aktiv (Verbindungsdialog, **Weitere Optionen**), maskiert Colwerk die Antworten
von `run-query` und `sample-rows`; `describe-table` und `search-schema` kennzeichnen maskierte Spalten mit
`masked: true`, die Schema-Ressource mit `masked`. `run-query`, `explain-query` und `check-query` lehnen eine Abfrage
ab, die eine maskierte Spalte irgendwo nennt (in der Spaltenliste, in `WHERE`, `JOIN` oder `ORDER BY`), damit der
Assistent nicht über Aliase, Ausdrücke oder Filter an die Werte kommt. Ebenso lehnen sie ganze Zeilen als einen Wert ab:
Funktionen wie `row_to_json` oder `FOR JSON` und eine Tabelle oder ihren Alias als Wert (`c::text`, `cast(c as
varchar)`).

Abgelehnt werden auch Abfragen, die eine Spalte unter einem anderen Namen liefern können: eine Spalten-Aliasliste an
einer Tabelle (`from customers c(a, b)`) sowie `*` in einem späteren Zweig von `UNION`, `INTERSECT` oder `EXCEPT` (der
erste Zweig benennt die Spalten) oder in einer Abfrage mit irgendeiner Spalten-Aliasliste
(`with t(a, b) as (select * from customers)`). Dasselbe gilt für:

- `*` in einer Unterabfrage, die als Wert dient (`select (select * from customers) as x`),
- `*` als Argument einer Funktion oder in einem Ausdruck (`concat(c.*)`, `c.*::text`); `count(*)` funktioniert weiter,
- `*` mit Alias (DuckDB: `select * as x`, `x: *`),
- `columns(…)` (DuckDB und ClickHouse), `* apply` (ClickHouse), `unpivot`, `summarize` und Spalten über ihre Position
  wie `#1` (DuckDB),
- Funktionen, die als Zeichenkette übergebenes SQL ausführen, etwa `query(…)` (DuckDB), `query_to_xml` und `dblink`
  (PostgreSQL), `openquery` und `openrowset` (SQL Server) oder `dbms_xmlgen` (Oracle).

Der Assistent muss dann die Spalten nennen.

Fehlermeldungen der Datenbank erreichen den Assistenten und das [MCP-Protokoll](/de/docs/mcp/audit-log/)
nur als Fehlercode, da sie Werte zitieren können. Das Protokoll hält fest, welche Spalten maskiert wurden.

:::caution
Die Prüfung liest den Text der Abfrage; sie ist keine Garantie. Wenn personenbezogene Daten einen Assistenten unter
keinen Umständen erreichen dürfen, gib MCP [eine eigene Anmeldung](/de/docs/mcp/#eine-eigene-anmeldung) ohne Rechte auf
diese Spalten, zum Beispiel mit Spaltenrechten oder einer View.
:::

### Grenzen

Die Maskierung kennt nur Spaltennamen, nicht ihren Inhalt oder ihre Herkunft. Nicht abgedeckt sind:

- **Views und Ausdrücke, die eine Spalte umbenennen**: Eine View mit `select email as kontakt from customers` zeigt
  `kontakt` unmaskiert. Trage solche Spalten unter **Immer maskieren** ein.
- **Kommentare und Standardwerte**: `describe-table`, `search-schema` und die Schema-Ressource zeigen Kommentare und
  Standardwerte unverändert.
- **Definitionen**: `get-ddl` liefert den Quelltext von Views, Routinen und Tabellen samt den Konstanten darin.
- **Pläne**: `explain-query` und `check-query` zeigen den Plan der Datenbank, der Konstanten der Abfrage oder
  Statistiken der Daten enthalten kann.

## Performance

Die Maskierung läuft, während die Zeilen geschrieben werden. Auf einem typischen Computer brauchen 100.000 Zeilen mit
fünf maskierten Spalten etwa 0,1 Sekunden, den größten Teil davon braucht der Hash; ohne gehashte Spalten sind es wenige
Hundertstelsekunden. Spalten ohne Treffer kosten fast nichts.
