---
title: KI-Assistenten verbinden
description: Den eingebauten MCP-Server von Colwerk in Claude Desktop, Claude Code, Codex, Cursor oder VS Code einrichten und festlegen, was der Assistent lesen darf.
sidebar:
  order: 1
---

Colwerk enthält keine KI. Stattdessen betreibt es einen MCP-Server (Model Context Protocol), über den der Assistent,
den du schon nutzt, deine Schemas durchsuchen, Beispielzeilen ansehen und lesende Abfragen ausführen kann. Hat er eine
Abfrage für dich, öffnet er sie in einem neuen Editor-Tab, und du entscheidest, ob sie ausgeführt wird.

MCP ist immer verfügbar, solange Colwerk läuft. Einschalten musst du nichts, aber ein Assistent braucht den unten
beschriebenen Eintrag, und Colwerk muss laufen, wenn der Assistent es aufruft.

## Client einrichten

:::tip[Konfiguration aus der App kopieren]
Die Beispiele unten verwenden den Platzhalter `<path-to-colwerk-server>`. Der echte Pfad hängt von deinem System ab und
davon, wo du Colwerk installiert hast. Colwerk zeigt die fertige Konfiguration mit dem richtigen Pfad zum Kopieren an:

- **Desktop-App:** Menü **Colwerk → MCP einrichten …**
- **Browser-Version:** der Button mit den Funken am rechten Ende der Tableiste

Beide öffnen den Abschnitt MCP der [Einstellungen](/de/docs/reference/data-directory/#einstellungen). Dort gibt es je
einen Eintrag für Claude Desktop, Claude Code und Codex. Ein Klick auf einen Codeblock markiert ihn vollständig, dann
kannst du ihn kopieren.
:::

Der Client startet `colwerk-server mcp`, eine kleine Brücke, die seine Anfragen an die laufende App weiterleitet. Sie
findet die App selbst, du kannst Colwerk also vor oder nach dem Assistenten starten.

### Claude Desktop

Öffne in Claude **Einstellungen → Entwickler → Konfiguration bearbeiten**, füge den Eintrag in
`claude_desktop_config.json` ein und starte Claude neu:

```json
{
  "mcpServers": {
    "colwerk": {
      "command": "<path-to-colwerk-server>",
      "args": ["mcp"]
    }
  }
}
```

### Claude Code

```sh
claude mcp add colwerk -- <path-to-colwerk-server> mcp
```

### Codex

ChatGPT akzeptiert nur MCP-Server im Internet über HTTPS, keine lokalen Programme wie Colwerk. Codex (CLI und App)
unterstützt sie, per Befehl oder in `~/.codex/config.toml`:

```sh
codex mcp add colwerk -- <path-to-colwerk-server> mcp
```

```toml
[mcp_servers.colwerk]
command = "<path-to-colwerk-server>"
args = ["mcp"]
```

### Andere Clients

Cursor, VS Code und andere Clients binden denselben Befehl als stdio-Server ein: den Pfad zu `colwerk-server` mit dem
Argument `mcp`.

## Was der Assistent kann

Der Assistent bekommt [vierzehn Werkzeuge](/de/docs/mcp/tools/): Er kann deine Verbindungen, Schemas, Tabellen,
Routinen und Fremdschlüssel auflisten, das Schema nach Namen durchsuchen, Tabellen beschreiben, den Quelltext von Views
und Routinen lesen, Beispielzeilen lesen, sich den Ausführungsplan einer Abfrage ansehen und ihn auf vollständige
Tabellenscans prüfen, ein `SELECT` ausführen, zwei Schemas vergleichen und eine Abfrage in einem neuen Tab öffnen. Auf
Servern mit mehreren Datenbanken (PostgreSQL, SQL Server, MySQL/MariaDB, ClickHouse, Unity Catalog, OneLake) kann er in
jeder Datenbank arbeiten, auf die die Anmeldung Zugriff hat, nicht nur in der, die in der Verbindung eingetragen ist.

Clients, die sie unterstützen, bekommen außerdem [Prompts und Ressourcen](/de/docs/mcp/tools/#prompts): fertige
Aufgaben wie „Erkläre die Beziehungen eines Schemas“ und eine Schemaübersicht, die der Assistent auf einmal lesen kann.

Er kann nicht:

- Passwörter oder andere Zugangsdaten sehen,
- Zeilen einfügen, ändern oder löschen oder das Schema ändern,
- etwas in deinen Editor-Tabs ausführen,
- sich ohne das MCP-Token verbinden, das nur die Brücke auf deinem Computer hat.

Eine typische Sitzung: Du stellst eine Frage, der Assistent erkundet das Schema, probiert ein paar Abfragen aus und
übergibt schließlich seine Abfrage mit `open-query`. [Beispiel-Prompts](/de/docs/mcp/prompts/) zeigen, was du fragen
kannst. Die Abfrage öffnet sich in einem neuen Tab, mit der Erklärung des Assistenten als SQL-Kommentar darüber, und
wird nicht ausgeführt. Bis du sie ausführst, trägt der Tab ein Funken-Symbol. Kann die Abfrage Daten oder Strukturen
ändern, fragt **Ausführen** zuerst „Schreibende Anweisung ausführen?“, auch bei Verbindungen, die
[schreibende Anweisungen nicht bestätigen](/de/docs/editor/safety/#schreibende-anweisungen-bestätigen).

## Wie Abfragen geschützt sind

Jede Abfrage eines Assistenten durchläuft drei Ebenen:

1. **Textprüfung.** Akzeptiert wird nur eine einzelne Anweisung, die mit `SELECT` oder `WITH` beginnt. Das gilt auch
   für `explain-query` und `check-query`, die die Abfrage nie ausführen (kein `ANALYZE`).
2. **Eine Transaktion, die nie committet wird.** Die Abfrage läuft in einer eigenen Sitzung, in einer lesenden
   Transaktion, die danach zurückgerollt wird (PostgreSQL `BEGIN READ ONLY`, MySQL `START TRANSACTION READ ONLY`,
   SQLite `query_only`, ClickHouse `readonly = 2`, Oracle und SAP HANA `SET TRANSACTION READ ONLY`, SQL Server und
   DuckDB eine Transaktion, die zurückgerollt wird).
3. **Limits.** Ein Timeout von 30 Sekunden pro Anweisung und ein Zeilenlimit: `run-query` liefert höchstens 1000 Zeilen
   (Standard 100), `sample-rows` höchstens 50 (Standard 10). Zellen mit mehr als 100.000 Zeichen werden gekürzt, und
   eine Antwort endet nach etwa 1 MB an Zeilen, mit einem Hinweis für den Assistenten. Listen von Schemas, Tabellen,
   Fremdschlüsseln und Routinen enden nach 1000 Einträgen, die Ressource `schema` beschreibt höchstens 500 Tabellen, und
   eine DDL wird nach etwa 1 MB gekürzt.

Assistenten starten nie eine Anmeldung bei Microsoft Entra; sie können nur eine Anmeldung nutzen, die noch gültig ist.
Eine Verbindung, die du getrennt hast, bleibt auch für sie getrennt.

### Personenbezogene Daten

Standardmäßig maskiert Colwerk in den Antworten an Assistenten Spalten mit personenbezogenen Daten, etwa
E-Mail-Adressen oder Namen, und lehnt Abfragen ab, die diese Spalten nennen. Muster und Ausnahmen sind unter
[Personenbezogene Daten maskieren](/de/docs/data/masking/#ki-assistenten) beschrieben.

### Eine eigene Anmeldung

Den stärksten Schutz bekommst du, wenn MCP eine eigene Datenbankanmeldung mit reinen Leserechten hat. Öffne im
Verbindungsdialog **Weitere Optionen**, schalte **Eigene Anmeldung für KI-Assistenten (MCP)** ein und gib den
MCP-Benutzer und das Passwort (oder Token) ein. Assistenten nutzen dann immer diese Anmeldung, nie die Hauptanmeldung,
und zwar in eigenen Sitzungen. Das funktioniert für Anmeldungen mit Passwort, Windows und Token; Anmeldungen über
Entra und OAuth haben keine eigene MCP-Anmeldung.

Bei PostgreSQL und Oracle ist eine eigene Anmeldung der einzige verlässliche Schutz vor Funktionen mit Nebenwirkungen.
Ein `SELECT` kann `dblink_exec` oder `pg_read_file` (PostgreSQL), `UTL_HTTP` oder eine Funktion mit
`PRAGMA AUTONOMOUS_TRANSACTION` (Oracle) aufrufen; die Textprüfung sieht nicht, was eine Funktion tut, und eine lesende
Transaktion hält nicht alle davon auf. Gib der MCP-Anmeldung `SELECT` auf die Tabellen, die der Assistent braucht, und
sonst nichts.

### DuckDB-Dateien

Standardmäßig öffnet ein Assistent eine DuckDB-Datenbankdatei schreibgeschützt, in einer eigenen DuckDB-Instanz, die
keine Dateien, URLs oder Erweiterungen lesen kann. Die Instanz wird nach jeder Anfrage geschlossen. Das schlägt fehl,
solange Colwerk die Datei zum Schreiben geöffnet hat; trenne in dem Fall die Verbindung oder öffne sie
schreibgeschützt.

Braucht der Assistent die Dateien und URLs, auf die die Datenbank verweist, schalte im Verbindungsdialog unter
**Weitere Optionen** die Option **KI-Assistenten (MCP) Dateien und URLs lesen lassen** ein. Seine Abfragen laufen dann in der
DuckDB-Instanz des Editors, weiterhin in einer Transaktion, die zurückgerollt wird.

Delta- und Datei-Verbindungen sind genauso geschützt: Die Abfragen eines Assistenten laufen in einer eigenen
DuckDB-Instanz, die nur den Ordner oder die Quellen der Verbindung liest (bei einer Quelle mit Platzhaltern alles
unterhalb des Ordners vor dem ersten Platzhalter), aber keine anderen Dateien, URLs oder Erweiterungen. Derselbe
Schalter hebt das auf. Iceberg-, Unity-Catalog- und OneLake-Verbindungen brauchen Netzwerkzugriff auf ihren Katalog;
Assistenten fragen sie genauso ab wie der Editor.

## Prompt Injection

:::caution
Abfrageergebnisse können Text von anderen enthalten, der dem Assistenten Anweisungen zu geben versucht. Der reine
Lesezugriff hindert den Assistenten nicht daran, mit seinen anderen Werkzeugen danach zu handeln, etwa mit Zugriff auf
Dateien, Shell oder Web. Gib dem Assistenten nur Zugriff auf Daten, denen du vertraust, und prüfe, was der Assistent
tut.
:::

Jeder Werkzeugaufruf wird im [MCP-Protokoll](/de/docs/mcp/audit-log/) festgehalten.

## Das MCP-Token

Die Brücke authentifiziert sich mit einem Token, das Colwerk beim ersten Start erzeugt und behält, damit die
Client-Konfiguration auch nach Updates gültig bleibt. Es liegt im Schlüsselbund des Betriebssystems (gibt es keinen,
in der Datei `mcp-token` im [Datenverzeichnis](/de/docs/reference/data-directory/)). Die Umgebungsvariable
`COLWERK_MCP_TOKEN` setzt ein eigenes Token.

Läuft Colwerk nicht, bekommt der Assistent die Antwort „Colwerk is not running. Start the app and try again.“
