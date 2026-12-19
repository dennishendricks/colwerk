---
title: Datenverzeichnis und Einstellungen
description: Wo Colwerk Verbindungen, Tabs, Verlauf und Logs speichert, und welche Umgebungsvariablen es liest.
sidebar:
  order: 3
---

## Ort

| System  | Datenverzeichnis                                              |
| ------- | ------------------------------------------------------------- |
| macOS   | `~/Library/Application Support/colwerk`                       |
| Windows | `%APPDATA%\colwerk`                                           |
| Linux   | `$XDG_CONFIG_HOME/colwerk`, standardmäßig `~/.config/colwerk` |

## Inhalt

| Datei oder Ordner         | Inhalt                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------- |
| `connections.json`        | Verbindungen; Passwörter und andere Geheimnisse verschlüsselt.                                    |
| `workspace.json`          | Offene Tabs pro Fenster, beim nächsten Start wiederhergestellt.                                   |
| `settings.json`           | Die Optionen des [Einstellungsdialogs](#einstellungen).                                           |
| `history.json`            | Die letzten Abfragen, [standardmäßig 50](/de/docs/editor/tabs/#abfrageverlauf).                   |
| `tours.json`              | Welche [Tutorials](/de/docs/start/first-steps/#tutorials) du abgeschlossen oder abgebrochen hast. |
| `mcp-audit.jsonl`         | Das [MCP-Protokoll](/de/docs/mcp/audit-log/); `mcp-audit-settings.json` seine Aufbewahrung.       |
| `instance.json`           | Port und Prozess der laufenden App, für die MCP-Brücke; wird beim Beenden entfernt.               |
| `open.html`               | Nur ohne Desktop-App: öffnet die App mit ihrem Token im Browser; wird beim Beenden entfernt.      |
| `drivers/`                | Die Bibliothek von DuckDB, beim ersten Start einer Version aus der App entpackt.                  |
| `logs/`                   | Logs der Desktop-App (je 5 MB, die letzten drei bleiben erhalten).                                |
| `part-files/`             | Temporäre Dateien laufender Exporte; der nächste Start entfernt, was ein Absturz übrig ließ.      |
| `secret.key`, `mcp-token` | Nur ohne nutzbaren Schlüsselbund: der Schlüssel für die Verschlüsselung und das MCP-Token.        |

Dateien mit Geheimnissen sind nur für deinen Benutzer lesbar. DuckDB legt seine Erweiterungen in einem eigenen Ordner
ab (`~/.duckdb/extensions`).

Lässt sich `workspace.json` oder `history.json` nicht lesen, benennt Colwerk die Datei in `<name>.corrupt-<zeit>` um und
beginnt mit einer leeren. Eine beschädigte `connections.json` wird nie ersetzt: Colwerk zeigt einen Fehler mit ihrem
Pfad, bis du die Datei reparierst oder entfernst.

Pro Datenverzeichnis läuft nur ein Colwerk: Läuft die Desktop-App, beendet sich ein im Terminal gestartetes
`colwerk-server` mit einer Meldung, und umgekehrt. Sonst würden beide gegenseitig ihre Verbindungen, Tabs und den
Verlauf überschreiben. Beende das andere, oder starte das zweite mit einem eigenen `COLWERK_DATA_DIR`.

Um mit Colwerk auf einen anderen Computer umzuziehen, kopiere das Datenverzeichnis. Gespeicherte Passwörter lassen sich
dort nicht entschlüsseln, weil ihr Schlüssel im Schlüsselbund des alten Computers bleibt; gib sie neu ein.

## Einstellungen

**Einstellungen** (Zahnrad in der Tableiste; in der Desktop-App **Colwerk → Einstellungen …**) enthält die Optionen, die
überall gelten. Über die [Befehlspalette](/de/docs/editor/tabs/#befehlspalette) öffnest du sie über den Namen eines
Abschnitts direkt bei diesem Abschnitt. Jede Änderung wird sofort in `settings.json` gespeichert.

| Abschnitt       | Inhalt                                                                                                                                                                                                                                                                                                                           |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Allgemein       | Zeilenlimit und Timeout neuer Tabs, die [Prüfungen](/de/docs/editor/#prüfungen) des Editors, [Benachrichtigungen](/de/docs/editor/running-queries/#benachrichtigungen) über fertige Abfragen und Exporte, die [Farben](#farben) und wie viele Abfragen der [Verlauf](/de/docs/editor/tabs/#abfrageverlauf) behält (10 bis 1000). |
| Anzeige         | Wie das [Ergebnisgrid](/de/docs/data/result-grid/#anzeigeeinstellungen) Datum, Zeitzonen, Zahlen, NULL und Zeilen zeigt.                                                                                                                                                                                                         |
| CSV             | Trennzeichen, Zeichenkodierung, Anführungszeichen und Maskierung bei [CSV-Exporten](/de/docs/data/export/#csv-einstellungen).                                                                                                                                                                                                    |
| SQL formatieren | Wie [Formatieren](/de/docs/editor/#formatierungseinstellungen) SQL schreibt.                                                                                                                                                                                                                                                     |
| PII-Maskierung  | Die [Muster](/de/docs/data/masking/#muster) der zu maskierenden Spalten.                                                                                                                                                                                                                                                         |
| MCP             | Die Konfiguration der [MCP-Clients](/de/docs/mcp/) und der Button zum Protokoll.                                                                                                                                                                                                                                                 |

Andere Einstellungen liegen dort, wo sie gelten:

- **Pro Verbindung**: Farbe, Schreibschutz und die [Schutzfunktionen](/de/docs/connections/#schutzfunktionen).
- **Pro Tab**: Zeilenlimit, Timeout und Variablen.
- **Menü Darstellung**: Sprache, Design und Schriftgröße.

### Farben

Sechs Farben, jede eine Palette, gelten für das helle und das dunkle Design: Colwerk nimmt auf hellem Hintergrund
dunklere Töne und auf dunklem hellere, damit Text in beiden gut lesbar bleibt.

| Farbe                           | Verwendet für                          |
| ------------------------------- | -------------------------------------- |
| Akzent                          | Buttons, Links, Auswahl                |
| Grautöne                        | Hintergründe, Text, Rahmen, Kommentare |
| SQL-Schlüsselwörter             | `SELECT`, `FROM`, `WHERE` …            |
| Zeichenketten                   | `'Text'`                               |
| Zahlen, Wahrheitswerte und NULL | `42`, `TRUE`, `NULL`                   |
| Datentypen                      | `INTEGER`, `VARCHAR` …                 |

**Farben zurücksetzen** stellt die Farben von Colwerk wieder her.

## Umgebungsvariablen

| Variable               | Wirkung                                                                                            |
| ---------------------- | -------------------------------------------------------------------------------------------------- |
| `COLWERK_DATA_DIR`     | Ein anderes Datenverzeichnis verwenden.                                                            |
| `COLWERK_KEYCHAIN=off` | Den Schlüssel für die Verschlüsselung und das MCP-Token in Dateien statt im Schlüsselbund ablegen. |
| `COLWERK_MCP_TOKEN`    | Dieses MCP-Token statt des gespeicherten verwenden.                                                |

Colwerk gibt außerdem Variablen weiter, die andere Werkzeuge lesen: `SSH_AUTH_SOCK` für den SSH-Agent, `AZURE_*` für
Anmeldungen über Entra und `OP_SERVICE_ACCOUNT_TOKEN`, `BW_SESSION` und `BWS_ACCESS_TOKEN` für Passwort-Manager.

## Diagnose

**Hilfe → Diagnose exportieren …** speichert eine Textdatei mit der Colwerk-Version, dem System, dem Zustand des
Servers und den Logs, für einen Fehlerbericht. Die Logs enthalten keine Tokens oder Passwörter, können aber SQL und
Fehlermeldungen deiner Datenbanken enthalten: Sieh dir die Datei an, bevor du sie weitergibst.
