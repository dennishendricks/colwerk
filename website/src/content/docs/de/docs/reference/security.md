---
title: Sicherheit und Datenschutz
description: Wie Colwerk seinen lokalen Server schützt, Passwörter verschlüsselt und welche Netzwerkverbindungen es aufbaut.
sidebar:
  order: 4
---

## Keine Telemetrie

Colwerk hat keine Telemetrie, keine Analyse und kein Konto. Abfragen gehen direkt von deinem Computer zu deinen
Datenbanken. Siehe auch die [Datenschutzhinweise](/de/privacy/).

Colwerk selbst verbindet sich nur mit:

- **GitHub**, um nach Updates zu suchen und sie herunterzuladen;
- **dem Erweiterungs-Repository von DuckDB**, um die Erweiterungen zu installieren, die eine Funktion braucht;
- den Datenbanken, Katalogen und Cloud-Diensten, die du einrichtest.

## Der lokale Server

Colwerk besteht aus einem Fenster und einem lokalen Server, der mit den Datenbanken spricht. Der Server:

- lauscht nur auf `127.0.0.1`, auf einem zufälligen Port;
- verlangt bei jeder API-Anfrage ein zufälliges Token, das bei jedem Start neu erzeugt wird; das Token steht weder in
  den Argumenten eines Prozesses noch in der Umgebung der Programme, die Colwerk startet;
- lehnt Anfragen mit fremdem `Host`- oder `Origin`-Header ab, zum Schutz vor DNS-Rebinding und Anfragen von Websites;
- liefert seine Seite mit einer strengen Content Security Policy aus.

Der [MCP-Server](/de/docs/mcp/) nutzt ein eigenes Token, das nur die MCP-Brücke auf deinem Computer liest. Die Brücke
sendet es erst, wenn der Server bewiesen hat, dass er das Token kennt; ein anderes Programm auf dem Port erhält es nicht.

## Passwörter

Passwörter, Client-Secrets, Tokens, SSH-Passphrasen und MCP-Passwörter werden mit AES-256-GCM verschlüsselt. Der
Schlüssel liegt im Schlüsselbund des Betriebssystems: im macOS-Schlüsselbund, in der Windows-Anmeldeinformationsverwaltung
oder unter Linux in libsecret (über `secret-tool`). Ohne nutzbaren Schlüsselbund oder mit `COLWERK_KEYCHAIN=off`
liegt der Schlüssel in der Datei `secret.key` im [Datenverzeichnis](/de/docs/reference/data-directory/), nur für deinen
Benutzer lesbar. Das schützt vor versehentlicher Weitergabe (Backups, Sync-Ordner), aber nicht vor jemandem mit Zugriff auf
dein Benutzerkonto.

Colwerk erreicht den Schlüsselbund über die Kommandozeilenwerkzeuge des Systems (`security`, `secret-tool`,
PowerShell). Der Schlüsselbund fragt deshalb nicht nach, bevor er den Schlüssel herausgibt: Andere Programme, die unter
deinem Benutzer laufen, können ihn auf demselben Weg lesen. Ein nativer Zugriff über die Desktop-App mit Zugriffsliste
ist geplant.

Mit einem [Passwort-Manager](/de/docs/connections/passwords/) speichert Colwerk nur einen Verweis und hält das Geheimnis
im Arbeitsspeicher.

KI-Assistenten sehen nie Zugangsdaten.

## Signierte Downloads

Updates sind signiert, und Colwerk prüft die Signatur, bevor es eines installiert. Jedes Release enthält Prüfsummen,
eine Software-Stückliste und Build-Provenance-Attestierungen (siehe
[Installieren und aktualisieren](/de/docs/start/install/)).

## Sicherheitslücke melden

Bitte melde Sicherheitsprobleme vertraulich, wie in
[SECURITY.md](https://github.com/dennishendricks/colwerk/blob/main/SECURITY.md) beschrieben.
