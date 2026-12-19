---
title: Datenschutzerklärung
description: 'Wie colwerk.app und die Desktop-App Colwerk mit personenbezogenen Daten umgehen: keine Cookies, kein Tracking, keine Telemetrie.'
pagefind: false
head:
  - tag: meta
    attrs:
      name: robots
      content: noindex, follow
---

Stand: November 2026

Diese Erklärung beschreibt, welche personenbezogenen Daten verarbeitet werden, wenn du diese Website besuchst und wenn du
die Desktop-App Colwerk nutzt.

## Verantwortlicher

<address>
Dennis Hendricks<br />
Droste-Hülshoff-Str. 21<br />
49632 Essen Oldb.<br />
Deutschland<br />
E-Mail: dennis@hendricks.rocks
</address>

## Diese Website

### Hosting

Diese Website wird bei Cloudflare Pages gehostet, einem Dienst der Cloudflare, Inc., 101 Townsend St, San Francisco, CA
94107, USA. Wenn du eine Seite aufrufst, sendet dein Browser technische Daten an die Server von Cloudflare: deine
IP-Adresse, Datum und Uhrzeit der Anfrage, die angeforderte URL, die verweisende Seite und den User-Agent deines
Browsers. Cloudflare braucht diese Daten, um die Website auszuliefern und vor Angriffen zu schützen.

Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO. Unser berechtigtes Interesse ist eine sichere und zuverlässige Website.
Cloudflare kann Daten in den USA verarbeiten. Cloudflare, Inc. ist nach dem EU-U.S. Data Privacy Framework zertifiziert,
die Übermittlung stützt sich daher auf den Angemessenheitsbeschluss der Europäischen Kommission (Art. 45 DSGVO).
Einzelheiten findest du in der [Datenschutzerklärung von Cloudflare](https://www.cloudflare.com/privacypolicy/).

### Keine Cookies, kein Tracking

Diese Website setzt keine Cookies und nutzt keine Analyse-, Tracking- oder Werbedienste. Sie lädt keine Schriften,
Skripte oder sonstigen Inhalte von Dritten. Das Video auf der Startseite wird von dieser Website ausgeliefert.

Wenn du ein Farbschema wählst (dunkel, hell oder automatisch), speichert dein Browser diese Wahl in seinem lokalen
Speicher (Local Storage), damit die Website das Schema beim nächsten Besuch anzeigen kann. Die Wahl wird weder an uns
noch an andere übermittelt. Die Suche läuft vollständig in deinem Browser, mit einem Index, der von dieser Website
geladen wird.

### Links zu GitHub

Quellcode und Downloads von Colwerk liegen bei GitHub, einem Dienst der GitHub, Inc., 88 Colin P Kelly Jr St, San
Francisco, CA 94107, USA. Solange du diese Website besuchst, werden keine Daten an GitHub übermittelt. Erst wenn du einem
Link zu GitHub folgst, verarbeitet GitHub deine Daten, wie im
[GitHub General Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)
beschrieben.

## Die App Colwerk

Colwerk läuft vollständig auf deinem Rechner. Die App hat keine Telemetrie, keine Analyse und kein Benutzerkonto.
Verbindungseinstellungen, Abfrageverlauf und Passwörter werden lokal gespeichert; Passwörter werden mit AES-256-GCM
verschlüsselt, und der Schlüssel liegt im Schlüsselbund deines Betriebssystems. Abfragen gehen direkt von deinem Rechner
an die Datenbanken, mit denen du dich verbindest. Keine dieser Daten wird an uns übermittelt. Dasselbe gilt für
Cloud-Dienste, die du selbst einrichtest, etwa Databricks Unity Catalog, Microsoft Fabric OneLake oder eine Anmeldung
mit Microsoft Entra: Colwerk verbindet sich direkt von deinem Rechner mit dem jeweiligen Anbieter, und es gilt dessen
Datenschutzerklärung.

### Updates

Wenn die Desktop-App startet und wenn du im Menü „Nach Updates suchen …“ wählst, lädt Colwerk eine kleine Datei mit
Angaben zur neuesten Version (latest.json) von GitHub (github.com). Im Browser oder wenn diese Prüfung fehlschlägt, fragt
Colwerk stattdessen die GitHub-API (api.github.com) nach der neuesten Version. Das Update-Paket wird von GitHub heruntergeladen, wenn du
ein Update installierst, oder im Hintergrund, wenn automatische Updates eingeschaltet sind (Standard; **Colwerk →
Automatische Updates**).

Bei diesen Anfragen werden deine IP-Adresse und die üblichen technischen Anfragedaten an GitHub, Inc. übermittelt. Sie
enthalten keine Angaben über dich, deine Datenbanken oder deine Nutzung der App. Rechtsgrundlage ist Art. 6 Abs. 1
lit. f DSGVO. Unser berechtigtes Interesse ist, dich über neue Versionen einschließlich Sicherheitskorrekturen zu
informieren und sie auf deinen Wunsch zu installieren. GitHub, Inc. ist nach dem EU-U.S. Data Privacy Framework
zertifiziert. Wenn du diese Anfragen blockierst, etwa mit einer Firewall, funktioniert Colwerk wie bisher, nur ohne
Hinweise auf Updates und ohne Updates aus der App heraus.

### DuckDB-Bibliothek und -Erweiterungen

Colwerk liefert die native DuckDB-Bibliothek mit und entpackt sie beim ersten Start auf deinem Rechner; ein Download ist
nicht nötig. Lakehouse- und Datei-Verbindungen sowie Importe von Excel-Dateien oder URLs laden DuckDB-Erweiterungen aus
dem Erweiterungs-Repository von DuckDB (extensions.duckdb.org), wenn sie zum ersten Mal gebraucht werden. Bei diesen
Anfragen werden deine IP-Adresse und die üblichen technischen Anfragedaten an die Betreiber dieser Dienste übermittelt.
Sie enthalten keine Angaben über dich, deine Datenbanken oder deine Nutzung der App. Wenn du diese Anfragen blockierst,
stehen diese Funktionen nicht zur Verfügung, bis die Erweiterungen heruntergeladen sind.

### KI-Assistenten (MCP)

Colwerk enthält keine KI und sendet nichts an KI-Dienste. Wenn du einen KI-Assistenten über den eingebauten MCP-Server
verbindest, kann dieser Assistent die Schemas und Abfrageergebnisse lesen, die du ihm erlaubst. Welche Daten dann zu
welchem Anbieter gelangen, hängt vom gewählten Assistenten ab, und es gilt die Datenschutzerklärung seines Anbieters.

## Deine Rechte

Du hast das Recht auf Auskunft über deine personenbezogenen Daten (Art. 15 DSGVO), auf Berichtigung (Art. 16), Löschung
(Art. 17) oder Einschränkung der Verarbeitung (Art. 18) sowie auf Datenübertragbarkeit (Art. 20). Einer Verarbeitung,
die auf Art. 6 Abs. 1 lit. f DSGVO beruht, kannst du jederzeit widersprechen (Art. 21). Um diese Rechte auszuüben,
wende dich an die oben genannte Adresse.

Außerdem hast du das Recht, dich bei einer Datenschutz-Aufsichtsbehörde zu beschweren (Art. 77 DSGVO).
