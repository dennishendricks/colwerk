---
title: Passwörter und Passwort-Manager
description: Wie Colwerk Passwörter speichert und wie du sie stattdessen aus 1Password, Bitwarden, Bitwarden Secrets Manager oder KeePassXC liest.
sidebar:
  order: 6
---

## Gespeicherte Passwörter

Standardmäßig speichert Colwerk Passwörter, Client-Secrets, Tokens und SSH-Passphrasen mit AES-256-GCM verschlüsselt.
Der Schlüssel liegt im Schlüsselbund des Betriebssystems (macOS Keychain, Windows-Anmeldeinformationsverwaltung,
libsecret unter Linux). Mehr dazu unter [Sicherheit und Datenschutz](/de/docs/reference/security/).

## Passwort-Manager

Statt ein Geheimnis zu speichern, kann Colwerk es bei jedem Verbinden aus einem Passwort-Manager lesen. Wähle die
**Quelle** neben dem Passwortfeld (auch beim SSH-Passwort oder der Passphrase). Colwerk speichert nur den Verweis; das
Geheimnis bleibt im Arbeitsspeicher und wird nie auf die Festplatte geschrieben. Ein geändertes Passwort greift also
beim nächsten Verbinden.

| Quelle                    | Verweis                                                              | CLI             |
| ------------------------- | -------------------------------------------------------------------- | --------------- |
| 1Password                 | Secret Reference `op://vault/item/field`                             | `op`            |
| Bitwarden                 | Eintrags-ID und Feld                                                 | `bw`            |
| Bitwarden Secrets Manager | Secret-ID                                                            | `bws`           |
| KeePassXC                 | Datenbankdatei, Pfad des Eintrags, Attribut, optional Schlüsseldatei | `keepassxc-cli` |

Die CLI muss installiert sein. Colwerk sucht sie im `PATH` sowie in `/opt/homebrew/bin`, `/usr/local/bin`,
`/Applications/KeePassXC.app/Contents/MacOS` und `%ProgramFiles%\KeePassXC`. Unter Windows funktionieren nur
`.exe`-Dateien, nicht das `bw.cmd` von npm.

### 1Password

Wähle in 1Password am Feld **Geheimreferenz kopieren** und füge sie ein. Colwerk meldet sich über die 1Password-App
(schalte dort die CLI-Integration ein) oder mit `OP_SERVICE_ACCOUNT_TOKEN` an. Die App fragt eventuell nach, ob du den
Zugriff erlaubst.

### Bitwarden

Gib die Eintrags-ID (`bw list items`) und das Feld ein: `password`, `username`, `notes` oder den Namen eines eigenen
Felds. Melde dich einmal in einem Terminal mit `bw login` an. Ist der Tresor gesperrt, fragt Colwerk nach dem
Master-Passwort und behält nur den Sitzungsschlüssel im Speicher; ein geerbtes `BW_SESSION` funktioniert auch. `bw`
liest seine lokale Kopie: Colwerk synchronisiert einmal nach dem Entsperren; führe `bw sync` aus, um spätere Änderungen
zu übernehmen.

### Bitwarden Secrets Manager

Gib die Secret-ID ein. Colwerk fragt nach dem Zugriffstoken eines Maschinenkontos und behält es im Speicher, bis
Colwerk beendet wird; ein geerbtes `BWS_ACCESS_TOKEN` funktioniert auch.

### KeePassXC

Gib die Datenbankdatei (z. B. `~/Passwords.kdbx`), den Pfad des Eintrags (z. B. `Databases/Production`), das Attribut
(Standard `Password`) und, falls verwendet, die Schlüsseldatei ein. Colwerk fragt einmal nach dem Master-Passwort und
behält es im Speicher, bis Colwerk beendet wird. Lass das Feld leer, wenn die Datenbank nur mit der Schlüsseldatei
geschützt ist.

### Entsperren

Ist ein Tresor gesperrt, zeigt Colwerk **Entsperren** mit einem Feld für das Master-Passwort oder das Zugriffstoken.
Führe die Aktion nach dem Entsperren noch einmal aus.
