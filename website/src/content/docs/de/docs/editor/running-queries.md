---
title: Abfragen ausführen
description: Anweisungen und Skripte ausführen, Zeilenlimit und Timeout festlegen, Abfragen abbrechen und Variablen in Colwerk nutzen.
sidebar:
  order: 2
---

## Was ausgeführt wird

Drücke :kbd[meta+Enter] oder klicke auf **Ausführen**:

- Ist Text **ausgewählt**, führt Colwerk die Auswahl aus.
- Ohne Auswahl führt es die **Anweisung unter dem Cursor** aus und wählt sie aus, damit du siehst, was gelaufen ist.
  Steht der Cursor zwischen zwei Anweisungen, nimmt es die vorherige.

Um ein ganzes Skript auszuführen, wähle alles aus (:kbd[meta+A]) und führe es aus. Colwerk zerlegt es so in Anweisungen, wie es der Client der jeweiligen Engine tut:
Es kennt Strings, Kommentare, Dollar-Quoting von PostgreSQL, `DELIMITER` von MySQL, Rümpfe von Routinen und Triggern
sowie `GO` von SQL Server. Die Anweisungen laufen nacheinander. Beim ersten Fehler bricht das Skript ab, und die
Meldung nennt die betroffene Anweisung.

Jede Anweisung kann ein Ergebnis liefern. Colwerk zeigt das letzte; mit den Buttons **Ergebnis 1**, **Ergebnis 2** …
wechselst du zwischen ihnen.

:::note
Bei PostgreSQL, DuckDB und SQLite wird jede Anweisung eines Skripts einzeln committet, es sei denn, das Skript startet
mit `BEGIN` eine eigene Transaktion. Siehe [Sitzungen und Transaktionen](/de/docs/editor/transactions/).
:::

## Zeilenlimit und Timeout

Jeder Tab hat in der Werkzeugleiste eigene Werte:

- **Limit**: standardmäßig 200 Zeilen (1 bis 100.000). Colwerk liest nur so viele Zeilen und bricht das Lesen dann ab, damit
  eine große Tabelle den Server nicht belastet. Die Statuszeile zeigt an, wenn das Ergebnis gekürzt wurde; **Mehr
  laden** daneben hängt die nächsten Zeilen an (so viele wie das Limit), und der [Export](/de/docs/data/export/) kann
  trotzdem das vollständige Ergebnis schreiben. Beim ersten **Mehr laden** führt Colwerk die
  Anweisung in der Sitzung des Tabs erneut aus und überspringt die bereits angezeigten Zeilen; deshalb gibt es **Mehr
  laden** nur für eine einzelne lesende Anweisung. Ohne `ORDER BY` kann die Datenbank die Zeilen beim zweiten Mal in
  anderer Reihenfolge liefern, sodass Zeilen fehlen oder doppelt vorkommen können; Änderungen, die andere inzwischen
  vorgenommen haben, erscheinen ebenfalls. Weitere Seiten lesen im
  selben Durchlauf weiter, solange im Tab nichts anderes läuft und die nächste Seite innerhalb von 20 Sekunden folgt;
  bis dahin bleibt die Anweisung auf dem Server offen. Sortierung, Filter und ausstehende Änderungen im Grid bleiben
  erhalten.
- **Timeout (s)**: standardmäßig 60 Sekunden (bis 86.400). Läuft er ab, bricht Colwerk die Anweisung ab. Hat sie 5
  Sekunden danach noch nicht aufgehört (das Netzwerk ist weg, der Abbruch erreicht den Server nicht), schließt Colwerk
  die Sitzung des Tabs und gibt den Tab frei; der nächste Lauf öffnet eine neue Sitzung. Ob die Anweisung etwas
  geändert hat, ist dann unbekannt.

Beide Werte werden mit dem Tab gespeichert und beim Duplizieren übernommen. Neue Tabs übernehmen die Standardwerte aus
dem Abschnitt **Allgemein** der [Einstellungen](/de/docs/reference/data-directory/#einstellungen).

## Abbrechen

Klicke auf **Abbrechen**, wähle **Abfrage → Abbrechen** oder drücke :kbd[ctrl+C] (unter Windows und Linux nur, wenn kein Text ausgewählt ist).
Alle Engines unterstützen das Abbrechen. Wird ein Tab geschlossen, bricht Colwerk zuerst seine laufende Anweisung ab.

## Benachrichtigungen

Endet eine Abfrage oder ein [Export](/de/docs/data/export/), der mindestens 10 Sekunden lief, außer Sicht, sagt Colwerk
Bescheid, mit dem Namen des Tabs, ob es geklappt hat, fehlgeschlagen ist oder abgebrochen wurde, und wie lange es
gedauert hat:

- **Eine Abfrage in einem anderen Tab**, während du in Colwerk arbeitest: ein Hinweis im Fenster, dessen Button
  **Tab anzeigen** zum Tab wechselt. Ein Export zeigt seinen Hinweis ohnehin.
- **Colwerk im Hintergrund**: eine Systembenachrichtigung. Die erste fragt nach der Erlaubnis. Im Browser holt ein Klick
  darauf das Fenster und den Tab zurück; in der Desktop-App holt er Colwerk nach vorn, ohne den Tab zu wechseln. Ohne
  Erlaubnis wartet der Hinweis einer Abfrage stattdessen im Fenster. Die Desktop-App macht außerdem an ihrem Symbol
  aufmerksam: Das Symbol im Dock hüpft, die Schaltfläche in der Taskleiste blinkt.

Unter **Benachrichtigen, wenn fertig** im Abschnitt **Allgemein** der
[Einstellungen](/de/docs/reference/data-directory/#einstellungen) schaltest du das aus oder änderst die 10 Sekunden.
Eine Abfrage, die ihr [Timeout](#zeilenlimit-und-timeout) beendet, gilt als fehlgeschlagen; sie kann nur dann
benachrichtigen, wenn ihr Timeout länger ist als diese Sekunden.

### Am App-Symbol

Die Desktop-App zeigt an ihrem Symbol im Dock oder in der Taskleiste, was gerade läuft:

- einen **Fortschrittsbalken** für Exporte und Importe, deren Umfang bekannt ist. Unter Windows bewegt er sich auch,
  während eine Abfrage oder eine Übertragung unbekannter Länge läuft. Schlägt ein Vorgang, der mindestens so lange wie
  die Sekunden oben lief, im Hintergrund fehl oder wird er abgebrochen, markiert der Balken das, bis du zum Fenster
  zurückkehrst;
- ein **Badge** mit der Anzahl laufender Abfragen (macOS und Linux-Desktops, die das unterstützen).

## Variablen

Schreibe `${name}` in eine Abfrage, um beim Ausführen einen Wert einzusetzen. Colwerk fragt alle Variablen der Abfrage
in einem Dialog ab, vorausgefüllt mit den für die Verbindung gespeicherten Werten, sonst mit denen, die du zuletzt in
diesem Tab verwendet hast.

```sql
select * from orders
where customer_id = ${customer} and status = '${status}'
```

Werte werden so eingesetzt, wie du sie eingibst, ohne Anführungszeichen: Für einen Textwert setzt du die Variable in
Anführungszeichen. Variablen werden im Code und in Strings in einfachen Anführungszeichen ersetzt, aber nicht in
Kommentaren, Bezeichnern in Anführungszeichen oder Dollar-Quoting-Rümpfen. Andere Platzhalter wie `$1`, `:name` oder
`{x:Type}` von ClickHouse bleiben unverändert. Variablen funktionieren auch bei Ausführungsplänen und Probeläufen.

**Für diese Verbindung speichern**, standardmäßig an, legt Werte und Modi bei der Verbindung ab: Jeder Tab der
Verbindung beginnt mit ihnen, etwa mit einem `${tenant_id}` oder `${from_date}`, das du in vielen Abfragen brauchst.
Schalte es aus, wenn die Werte nur für diese Ausführung gelten sollen. Die Werte sind nicht Teil einer
[exportierten Verbindungsdatei](/de/docs/connections/import/).

### Parameter

Neben jedem Wert hat der Dialog einen Modus. **Als SQL**, die Voreinstellung, setzt den Wert wie oben beschrieben ein.
Die Modi **Parameter** (Text, Zahl, Boolean, Datum, Zeitstempel) binden ihn stattdessen: Colwerk schickt den Wert
getrennt vom SQL-Text an die Datenbank. So wird er nie als SQL gelesen, und die Datenbank kann den Plan der Anweisung
wiederverwenden.

```sql
select * from orders
where customer_id = ${customer} and created_at >= ${since}
```

- Schreibe einen Parameter ohne Anführungszeichen. In einem String wie `'${status}'` wird eine Variable immer als SQL
  eingesetzt.
- Ein leerer Wert bindet `NULL`. Datumswerte schreibst du als `YYYY-MM-DD`, Zeitstempel als `YYYY-MM-DD HH:MM:SS`,
  Boolean-Werte als `true` oder `false`.
- Ein Parameter steht für einen Wert. Für Tabellen- und Spaltennamen oder andere Teile der Anweisung nimmst du **Als SQL**.
- Der Tab merkt sich den Modus jeder Variable. Parameter gelten auch bei **Mehr laden**, beim Export des
  vollständigen Ergebnisses, für Ausführungspläne, die Planprüfung und Probeläufe.
- SQL Server führt einen Batch mit Parametern über `sp_executesql` aus. Temporäre Tabellen und `SET`-Optionen, die der
  Batch anlegt, gelten deshalb nur bis zu seinem Ende. Der geschätzte Plan ist der für einen unbekannten Wert.

## Bevor eine Abfrage läuft

Je nach den [Schutzfunktionen](/de/docs/connections/#schutzfunktionen) der Verbindung prüft Colwerk in dieser
Reihenfolge: Variablen, `UPDATE`/`DELETE` ohne `WHERE`, Bestätigung schreibender Anweisungen, dann die Planprüfung.
Siehe [Schutzfunktionen](/de/docs/editor/safety/).

## Verlauf

Jede Abfrage, die du ausführst, landet im [Abfrageverlauf](/de/docs/editor/tabs/#abfrageverlauf), auch fehlgeschlagene.
