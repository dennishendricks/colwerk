---
title: Tabs, Fenster und Dateien
description: Mit Tabs, geteilter Ansicht und Fenstern arbeiten, SQL-Dateien öffnen und speichern, Tabellen schnell finden und den Abfrageverlauf durchsuchen.
sidebar:
  order: 6
---

## Tabs

:kbd[meta+T] öffnet einen neuen Tab für die Verbindung und Datenbank, die in der Seitenleiste ausgewählt sind. Jeder Tab
hat seine eigene [Sitzung](/de/docs/editor/transactions/) und eigene Werte für Verbindung, SQL, Zeilenlimit, Timeout
und Variablen.

- **Umbenennen**: Doppelklick auf den Titel oder F2, wenn der Tab den Fokus hat.
- **Duplizieren**: :kbd[meta+shift+D] kopiert SQL, Limit, Timeout und Variablen in einen neuen Tab.
- **Wechseln**: :kbd[meta+1] bis :kbd[meta+9] oder :kbd[shift+meta+\[] und :kbd[shift+meta+\]] für den vorherigen bzw. nächsten Tab.
- **Schließen**: :kbd[meta+W]. Colwerk fragt nach, wenn der Tab eine Abfrage oder eine offene Transaktion enthält. Per
  Rechtsklick auf einen Tab schließt du die anderen oder die links bzw. rechts davon.

Ein Tab zeigt eine Ladeanimation, während seine Abfrage läuft, ein Warnsymbol bei offener Transaktion und die Farbe seiner Verbindung.

Colwerk speichert die offenen Tabs jedes Fensters und stellt sie beim nächsten Start wieder her, mit SQL, Verbindung,
Limit, Timeout und Variablen. Ergebnisse und Transaktionen werden nicht wiederhergestellt.

## Geteilte Ansicht

Um zwei Abfragen und ihre Ergebnisse zu vergleichen, zeigst du zwei Tabs nebeneinander: Zieh einen Tab aus der
Tab-Leiste auf den Editor oder klicke ihn mit der rechten Maustaste an und wähle **In geteilter Ansicht öffnen**
(Desktop-App). Jeder Bereich behält seinen eigenen Tab, seine Sitzung und sein Ergebnis. Der Bereich mit der farbigen
Linie oben hat den Fokus: :kbd[meta+Enter] führt seine Abfrage aus, und ein in der Tab-Leiste gewählter Tab öffnet sich
dort. Der Tab des anderen Bereichs ist in der Tab-Leiste gestrichelt umrandet.

Ziehst du einen Tab auf einen Bereich, erscheint er dort; ziehst du den Tab eines Bereichs auf den anderen, tauschen
beide die Plätze. Die Buttons neben **+** in der Tab-Leiste zeigen die Bereiche nebeneinander oder untereinander oder
schließen die geteilte Ansicht. Wird einer der beiden Tabs geschlossen, endet auch die geteilte Ansicht. Colwerk stellt
die geteilte Ansicht mit den Tabs beim nächsten Start wieder her.

## Fenster

In der Desktop-App klickst du mit der rechten Maustaste auf einen Tab und wählst **In neues Fenster verschieben**. Jedes
Fenster hat eigene Tabs und ein eigenes Menü. **In Hauptfenster verschieben** holt den Tab zurück; wird ein Fenster
geschlossen, wandern seine Tabs zurück ins Hauptfenster. Der letzte Tab eines Fensters sowie Tabs mit offener
Transaktion, laufender Abfrage oder laufendem Export lassen sich nicht in ein neues Fenster verschieben.

## Befehlspalette

:kbd[meta+P] (**Darstellung → Befehlspalette …**) durchsucht drei Dinge gleichzeitig:

- **Tabellen und Views** aller Schemas der ausgewählten Verbindung; du kannst auch einen Teil des Schemanamens voranstellen, z. B.
  `sales.ord`. Enter fragt alle Spalten der Auswahl ab, wie **Abfragen** im Kontextmenü des Schemabaums.
- **Befehle** der Menüs, z. B. `neue verb` für **Neue Verbindung …** oder `dunkel` für das dunkle Design. Ihr
  Tastenkürzel steht daneben.
- **Einstellungen**: öffnet den Einstellungsdialog im gewählten Bereich.

## Abfrageverlauf

Das Verlaufssymbol in der Tableiste (oder **Abfrage → Verlauf …**) listet die zuletzt ausgeführten Abfragen auf
(standardmäßig 50, unter **Einstellungen → Allgemein** 10 bis 1000), die neueste zuerst, mit Verbindung, Zeit,
Dauer, Zeilenzahl und Fehler. SQL und Fehlermeldungen werden bis 10.000 Zeichen gespeichert, längere gekürzt. Du
kannst das SQL durchsuchen oder **Nur aktuelle Verbindung** ausschalten, um alle zu sehen. Ein Klick auf einen Eintrag
öffnet ihn in einem neuen Tab, ohne ihn auszuführen. **Verlauf leeren** löscht alle Einträge. Ein leerer Tab zeigt die
letzten Abfragen seiner Verbindung.

## Dateien

- **Öffnen** (:kbd[meta+O]): öffnet eine `.sql`-Datei in einem neuen Tab mit dem Dateinamen als Titel. Ist sie schon offen, wechselt Colwerk
  zu ihrem Tab. Dateien über 20 MB werden nicht geöffnet.
- **Speichern** (:kbd[meta+S]) schreibt den Tab in seine Datei oder fragt nach einem Namen. **Speichern unter …** (:kbd[meta+shift+S]) fragt immer.
- Ein Doppelklick auf eine `.sql`-Datei im Dateimanager öffnet sie in Colwerk.

Auch Dateien, die du auf das Fenster ziehst, werden geöffnet: `.sql`- und `.sqlplan`-Dateien in einem Tab, DuckDB- und
SQLite-Dateien als [Verbindung](/de/docs/connections/databases/#dateien-direkt-öffnen), Datendateien als
[Abfrage](/de/docs/connections/files/).
