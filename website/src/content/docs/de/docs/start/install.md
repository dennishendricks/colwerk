---
title: Installieren und aktualisieren
description: Colwerk für macOS, Windows oder Linux herunterladen, den Download prüfen und aktuell halten.
sidebar:
  order: 2
---

## Herunterladen

Die neueste Version gibt es unter [GitHub Releases](https://github.com/dennishendricks/colwerk/releases/latest):

| System  | Architektur   | Datei                                     |
| ------- | ------------- | ----------------------------------------- |
| macOS   | Apple Silicon | `Colwerk-<version>-macos-arm64.dmg`       |
| Windows | x64           | `Colwerk-<version>-windows-x64-setup.exe` |
| Linux   | x64           | `Colwerk-<version>-linux-x64.deb`         |
| Linux   | arm64         | `Colwerk-<version>-linux-arm64.deb`       |

Voraussetzungen:

- **Windows** braucht die WebView2-Runtime. Windows 11 bringt sie mit, und auf den meisten Geräten mit Windows 10 ist
  sie schon vorhanden. Das Installationsprogramm installiert sie nicht; falls sie fehlt, lade sie bei
  [Microsoft](https://developer.microsoft.com/microsoft-edge/webview2/consumer/) herunter.
- **Linux** braucht WebKitGTK 4.1; der Paketmanager installiert es mit dem `.deb`-Paket.

## Download prüfen

Jedes Release enthält die Prüfsummen aller Dateien in `SHA256SUMS.txt`, dazu eine Software-Stückliste der
npm-Pakete und Rust-Crates (`Colwerk-<version>.cdx.json`, CycloneDX) und Build-Provenance-Attestierungen aus GitHub
Actions. Die Attestierung prüfst du mit der GitHub CLI:

```sh
gh attestation verify Colwerk-<version>-macos-arm64.dmg --repo dennishendricks/colwerk
```

## Nach der Installation

Colwerk registriert sich für `.sql`-Dateien sowie DuckDB- und SQLite-Datenbanken (`.duckdb`, `.sqlite`, `.sqlite3`).
Unter macOS und Linux wird es außerdem für Ausführungspläne von SQL Server (`.sqlplan`) und für CSV-, TSV-, Parquet-,
JSON- und Excel-Dateien angeboten. Mit einem Doppelklick auf eine solche Datei [öffnest du sie in
Colwerk](/de/docs/editor/tabs/#dateien). Läuft Colwerk schon, kommt sein Fenster nach vorn, statt dass eine zweite
Instanz startet.

## Updates

Colwerk sucht bei jedem Start nach einer neuen Version und auf Wunsch über **Colwerk → Nach Updates suchen …**.

- Unter **macOS und Windows** installiert Colwerk Updates selbst. Colwerk lädt eine neue Version im Hintergrund herunter
  und installiert sie beim nächsten Start; ein Hinweis zeigt das an, und **Jetzt neu starten** darin startet die neue
  Version sofort. Die Update-Pakete sind signiert, und Colwerk prüft die Signatur vor der Installation.
- Unter **Linux (.deb)** zeigt Colwerk einen Hinweis mit dem Link **Herunterladen** zur Release-Seite; installiere das neue Paket
  wie gewohnt.

Willst du Updates nur selbst installieren, schalte **Colwerk → Automatische Updates** aus (macOS und Windows). Eine neue
Version erscheint dann als Hinweis; klicke darin auf **Installieren und neu starten**. Beim Ausschalten löscht Colwerk
auch ein heruntergeladenes Update, das noch nicht installiert ist. Unter macOS installiert Colwerk ein Update nur dann im
Hintergrund, wenn du die App ohne Administratorpasswort ändern darfst; sonst erscheint ebenfalls der Hinweis mit
**Installieren und neu starten**.

Nach einem Update zeigt Colwerk einmal einen Hinweis mit einem Link zum [Changelog](/changelog/), der die Änderungen
jeder Version auflistet. **Hilfe → Versionshinweise** öffnet ihn jederzeit.

Die Update-Suche verbindet sich nur mit GitHub. Ohne Netzwerkverbindung schlägt sie ohne Meldung fehl, außer du hast sie
selbst gestartet.
