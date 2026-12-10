---
title: Beispiel-Prompts für KI-Assistenten
description: Was du Claude, Codex, Cursor oder einen anderen MCP-Client über Colwerk zu deinen Datenbanken fragen kannst, vom Erkunden eines Schemas bis zur fertigen Abfrage.
sidebar:
  label: Beispiel-Prompts
  order: 2
---

Sobald ein Assistent [mit Colwerk verbunden](/de/docs/mcp/) ist, stellst du ihm Fragen in normaler Sprache. Er erkundet
das Schema mit den [MCP-Werkzeugen](/de/docs/mcp/tools/) von Colwerk, führt lesende Abfragen aus und übergibt, wenn du
darum bittest, eine fertige Abfrage an einen neuen Editor-Tab. Diese Prompts funktionieren in Claude Desktop, Claude
Code, Codex, Cursor, VS Code und anderen MCP-Clients. Nenne die Verbindung, wenn du mehr als eine hast.

## In einer Datenbank zurechtfinden

- „Welche Verbindungen habe ich in Colwerk, und welche davon sind erreichbar?“
- „Gib mir einen Überblick über die Verbindung `shop`: Schemas, die größten Tabellen und wofür sie da sind.“
- „Wie hängen `orders`, `customers` und `products` zusammen? Liste die Fremdschlüssel und die Join-Pfade auf.“
- „Beschreibe die Tabelle `billing.invoices` und zeig mir ein paar Beispielzeilen.“
- „Welche Tabellen haben keinen Primärschlüssel?“

Der Assistent nutzt dafür `list-connections`, `list-schemas`, `list-tables`, `search-schema`, `describe-table`,
`list-relations` und `sample-rows`. Zeilenzahlen sind Schätzungen aus der Datenbankstatistik, der Assistent braucht
also kein `COUNT(*)` auf großen Tabellen.

## Eine Frage mit Daten beantworten

- „Welche Stadt hat letzten Monat den meisten Kaffee gekauft?“
- „Wie viele Neukunden hatten wir dieses Jahr pro Woche? Zeig den Verlauf.“
- „Welche Produkte wurden am häufigsten zusammen bestellt?“
- „Vergleiche den durchschnittlichen Bestellwert von Neu- und Stammkunden.“

Der Assistent prüft Abfragen auf großen Tabellen mit `check-query` und probiert sie mit `run-query` aus, bis er die
Antwort hat. Jede Abfrage läuft in einer lesenden Transaktion, die zurückgerollt wird, mit einem Timeout von 30
Sekunden und höchstens 1000 Zeilen (siehe [Wie Abfragen geschützt sind](/de/docs/mcp/#wie-abfragen-geschützt-sind)).

## Eine Abfrage zum Selbstausführen bekommen

- „Schreib eine Abfrage für den monatlichen Umsatz pro Land und öffne sie in Colwerk.“
- „Öffne in einem neuen Tab eine Abfrage, die alle Bestellungen ohne Rechnung auflistet, mit einem erklärenden
  Kommentar.“
- „Mach aus dieser Frage SQL für SQL Server und öffne es in Colwerk: Welche Sitzungen hielten heute am längsten
  Sperren?“

Mit `open-query` öffnet sich die Abfrage in einem neuen Tab, mit der Erklärung des Assistenten als SQL-Kommentar
darüber. Colwerk führt sie nicht aus: Du prüfst sie, änderst sie und führst sie mit :kbd[meta+Enter] aus. So kommst du
auch zu Abfragen, die Daten ändern und die der Assistent selbst nicht ausführen kann.

## Datenqualität prüfen

- „Finde doppelte Kunden anhand der E-Mail-Adresse in `crm.contacts`.“
- „Welche Spalten in `orders` sind immer NULL?“
- „Gibt es Bestellpositionen, deren Produkt nicht mehr existiert?“
- „Prüfe, ob `created_at` in der Tabelle `tickets` jemals nach `updated_at` liegt.“

## Ein Schema dokumentieren

- „Schreib eine kurze Beschreibung jeder Tabelle im Schema `public`, anhand der Spalten und Beispielzeilen.“
- „Zeichne ein Mermaid-ER-Diagramm der Tabellen rund um `orders`.“
- „Erkläre den Zweck der Spalte `status` in `shipments` und liste ihre Werte auf.“

Colwerk kann [ER-Diagramme](/de/docs/data/er-diagrams/) auch selbst aus den Fremdschlüsseln zeichnen, ohne Assistent.

## Eingebaute Prompts

Colwerk bietet auch eigene [Prompts](/de/docs/mcp/tools/#prompts) an: `explore-database`, `explain-relations`,
`answer-question` und `optimize-query`. Clients listen sie als Befehle auf, in Claude Code zum Beispiel als
`/mcp__colwerk__answer-question`, und fragen nach der Verbindung und der Frage.

## Tipps

- **Bitte um SQL im Dialekt deiner Datenbank.** Colwerk teilt dem Assistenten mit, welche Datenbank eine Verbindung
  nutzt, trotzdem hilft es bei den Details, sie zu nennen („für ClickHouse“, „für T-SQL“).
- **Gib ihm eine eigene Anmeldung.** Richte für Produktionsdatenbanken eine
  [eigene Anmeldung für KI-Assistenten](/de/docs/mcp/#eine-eigene-anmeldung) mit reinen Leserechten ein.
- **Personenbezogene Daten bleiben maskiert.** Spalten mit E-Mail-Adressen, Namen und anderen personenbezogenen Daten
  werden in den Antworten an Assistenten standardmäßig [maskiert](/de/docs/data/masking/#ki-assistenten), und
  Abfragen, die sie nennen, werden abgelehnt. Frag stattdessen nach Anzahlen oder Aggregaten.
- **Sieh nach, was passiert ist.** Jeder Werkzeugaufruf wird im [MCP-Protokoll](/de/docs/mcp/audit-log/)
  festgehalten.
