---
title: MCP-Protokoll
description: Jeder Werkzeugaufruf eines KI-Assistenten wird im MCP-Protokoll von Colwerk festgehalten, ohne Ergebnisdaten.
sidebar:
  order: 4
---

Colwerk hält jeden Werkzeugaufruf eines KI-Assistenten fest, auch fehlgeschlagene. Du öffnest das Protokoll mit
**Colwerk → MCP-Protokoll …** oder mit dem Button **Protokoll** im Abschnitt MCP der Einstellungen.

## Was festgehalten wird

Jeder Eintrag enthält:

- den Zeitpunkt des Aufrufs und den Client (Name und Version, wie der Assistent sie meldet),
- das Werkzeug (oder die Ressource, als `resource:connections` oder `resource:schema`) und die Verbindung (unter dem
  Namen, den sie damals hatte),
- das SQL, falls vorhanden (nach 10.000 Zeichen abgeschnitten),
- die Dauer und bei `run-query` und `sample-rows` die Zahl der gelieferten Zeilen,
- die in der Antwort [maskierten](/de/docs/data/masking/) Spalten,
- den Status (ok, Fehler oder Zeitüberschreitung) und die Fehlermeldung. Bei Verbindungen, die MCP-Antworten
  [maskieren](/de/docs/data/masking/), steht statt der Meldung der Datenbank nur ihr Fehlercode, da sie Werte zitieren
  kann.

Ergebniszeilen und Zugangsdaten werden nie festgehalten.

## Ansehen und filtern

Filtere nach Verbindung und Zeitraum (letzte Stunde, letzte 24 Stunden, letzte 7 Tage oder alle). Das
Protokoll zeigt die neuesten 500 passenden Einträge; fehlgeschlagene Aufrufe und Zeitüberschreitungen sind markiert.
Ein Klick auf einen Eintrag mit SQL öffnet die Abfrage in einem neuen Tab. Einträge einer gelöschten Verbindung
behalten den Namen, den sie damals hatte, und lassen sich nicht öffnen.

## Aufbewahrung

Wie lange Einträge aufbewahrt werden, wählst du in der Fußzeile: 7, 30, 90 oder 365 Tage (Standard 30). Das Protokoll
behält höchstens die neuesten 10.000 Einträge. Fallen ältere heraus, nennt ein Eintrag des Werkzeugs `audit` ihre
Anzahl, damit eine Flut von Aufrufen sichtbar bleibt. Colwerk wendet beides an, wenn du das Protokoll öffnest, beim
ersten Aufruf nach dem Start und danach alle 1000 Aufrufe. **Protokoll leeren** löscht alle Einträge sofort, ohne Rückfrage.

Das Protokoll ist die Datei `mcp-audit.jsonl` (JSON Lines) im [Datenverzeichnis](/de/docs/reference/data-directory/),
nur für deinen Benutzer lesbar.
