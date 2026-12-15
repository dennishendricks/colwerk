---
title: Sitzungen und Transaktionen
description: Wie Colwerk pro Tab eine Datenbanksitzung hält, offene Transaktionen erkennt und Commit und Rollback anbietet.
sidebar:
  order: 3
---

## Eine Sitzung pro Tab

Jeder Editor-Tab hat seine eigene Datenbanksitzung. Transaktionen, temporäre Tabellen, Variablen und `SET`-Optionen
eines Tabs bleiben bei diesem Tab, bis er geschlossen wird oder die Verbindung wechselt. Zwei Tabs auf derselben
Verbindung sehen die nicht committeten Änderungen des jeweils anderen nicht.

Der Schemabaum nutzt pro Verbindung eine eigene Metadaten-Sitzung, sodass das Durchsuchen nie auf Sperren eines Tabs
wartet. Der [Sitzungsmonitor](/de/docs/data/session-monitor/) und das [Bearbeiten im Grid](/de/docs/data/editing/)
verwenden ebenfalls eigene Sitzungen.

## Offene Transaktionen

Nach jeder Ausführung prüft Colwerk in der Sitzung, ob eine Transaktion offen ist. Wenn ja, zeigt die Werkzeugleiste
**Transaktion offen**, der Tab bekommt ein Warnsymbol, und **Commit** und **Rollback** erscheinen in der Werkzeugleiste
und im Menü **Abfrage**. Nach einem Fehler innerhalb einer Transaktion lautet die Anzeige **Transaktion fehlgeschlagen**,
und es wird nur noch **Rollback** angeboten.

Die Erkennung funktioniert bei PostgreSQL, MySQL/MariaDB, SQL Server, Oracle, SAP HANA, DuckDB und SQLite. ClickHouse
hat keine Transaktionen.

Transaktionen startest du selbst mit `BEGIN`, `START TRANSACTION` oder `BEGIN TRANSACTION`; bei Oracle und SAP HANA,
die kein `BEGIN` kennen, mit `SET TRANSACTION` oder `SAVEPOINT`. Ohne Transaktion wird jede Anweisung direkt beim
Ausführen committet.

## Wann eine Transaktion zurückgerollt wird

Eine offene Transaktion wird zurückgerollt, wenn ihr Tab geschlossen wird, wenn der Tab zu einer anderen Verbindung
wechselt, wenn die Verbindung getrennt wird oder wenn geänderte Einstellungen der Verbindung gespeichert werden. Colwerk
fragt jeweils vorher nach. Ändert sich nur Name, Ordner oder Farbe der Verbindung, bleiben ihre Sitzungen und
Transaktionen offen. Ein Tab mit offener Transaktion lässt sich nicht in ein neues Fenster verschieben.

Beim Beenden von Colwerk enden alle Sitzungen, und die Datenbank rollt ihre offenen Transaktionen zurück. In der
Desktop-App fragt Colwerk beim Beenden (Menü oder Schließen des Hauptfensters) vorher nach, solange in einem Fenster eine
Transaktion offen ist oder ein Export oder Import läuft.

## Unbenutzte Tabs und geschlossene Fenster

Die Sitzung eines Tabs, der 60 Minuten unbenutzt ist, wird geschlossen, damit unbenutzte Tabs keine Verbindungen zum
Server belegen. Die nächste Ausführung öffnet eine neue Sitzung, mit demselben Hinweis wie nach einer verlorenen
Verbindung. Eine Sitzung mit offener Transaktion wird so nie geschlossen; sie bleibt offen, bis du committest,
zurückrollst oder den Tab schließt.

Verschwindet ein Fenster, ohne seine Tabs zu schließen (ein Browser-Tab mit Colwerk wird geschlossen, ein
Fenster stürzt ab), schließt Colwerk die Sitzungen seiner Tabs nach einer Minute, offene Transaktionen eingeschlossen.
Ein Neuladen innerhalb dieser Zeit behält sie. Kommt der Tab später zurück, meldet seine nächste Ausführung, dass die
Transaktion zurückgerollt wurde.

## Verlorene Verbindungen

Die Sitzung eines Tabs kann verloren gehen, während er unbenutzt ist: Der Rechner geht in den Ruhezustand, eine
Firewall trennt die ungenutzte Verbindung oder der Server startet neu. Vor der nächsten Anweisung eines Tabs, der länger
als 30 Sekunden unbenutzt war, prüft Colwerk die Sitzung mit einer kurzen Abfrage.

- **Keine offene Transaktion:** Colwerk öffnet eine neue Sitzung und führt die Anweisung dort aus. Ein Hinweis meldet,
  dass die Verbindung neu aufgebaut wurde; temporäre Tabellen, Variablen und `SET`-Optionen der alten Sitzung sind
  verloren.
- **Offene Transaktion:** Die Anweisung läuft nicht. Die Fehlermeldung sagt, dass die Verbindung verloren und die
  Transaktion zurückgerollt wurde; die nächste Ausführung öffnet eine neue Sitzung.

Bricht die Verbindung ab, während eine Anweisung läuft, schlägt die Anweisung mit dem Fehler der Datenbank fehl, und die
nächste Ausführung öffnet eine neue Sitzung. Colwerk wiederholt die Anweisung nicht, da sie teilweise gelaufen sein
kann.
