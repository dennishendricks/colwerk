---
title: ER-Diagramme
description: Zeichne Entity-Relationship-Diagramme eines Schemas oder einer Tabelle und ihrer Nachbarn aus den Fremdschlüsseln und exportiere sie als Mermaid oder DBML.
sidebar:
  order: 7
---

Klicke mit der rechten Maustaste auf ein Schema oder eine Tabelle im Schemabaum und wähle **ER-Diagramm**. Wo Tabellen
direkt unter der Datenbank stehen (MySQL/MariaDB), bietet das Menü einer Tabelle auch **ER-Diagramm des Schemas**. Das
Diagramm ist schreibgeschützt und wird aus den Fremdschlüsseln aufgebaut.

- **Schema**: alle Tabellen des Schemas (Views bleiben außen vor). Bei mehr als 100 Tabellen zeigt Colwerk die 100 mit
  den meisten Beziehungen; öffne das Diagramm von einer Tabelle aus, um ihre Umgebung zu sehen.
- **Tabelle**: die Tabelle in der Mitte, rechts die Tabellen, auf die sie verweist, links die Tabellen, die auf sie
  verweisen.

Tabellen außerhalb des Ausschnitts, etwa in anderen Schemas, erscheinen als gestrichelte Kästen, nur mit ihren
Schlüsselspalten.

## Navigieren

- Das Mausrad zoomt an der Position des Mauszeigers, Ziehen verschiebt das Diagramm; **An Fenster anpassen** zeigt
  alles.
- **Nur Schlüssel** zeigt nur Primär- und Fremdschlüsselspalten. Ab 30 Tabellen ist die Option standardmäßig an.
- Ein Doppelklick auf eine Tabelle zentriert das Diagramm auf sie und ihre Beziehungen.

Beziehungslinien enden in einer Markierung für „eins“ oder, bei Fremdschlüsseln, die `NULL` erlauben, „null oder eins“.

## Mermaid und DBML

Die Ansichten **Mermaid** und **DBML** zeigen das Diagramm als Text für Dokumentation oder andere Werkzeuge.
**Kopieren** kopiert ihn in die Zwischenablage, **Speichern unter** schreibt eine `.mmd`- oder `.dbml`-Datei.
