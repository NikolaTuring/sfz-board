# SFZ Board

Kanban-Scrumboard und Live-Whiteboard fürs Schülerforschungszentrum. Läuft komplett im Browser als Web-App (GitHub Pages + Firebase Realtime Database).

- **Website:** https://nikolaturing.github.io/sfz-board/

## Räume & Zugangscodes

- Jeder Raum wird über einen frei gewählten **SFZ-Code** geöffnet (z. B. `SFZ-2026`). Es gibt kein Passwort – der Code wird im Browser per SHA-256 gehasht, sodass niemand fremde Räume auflisten kann.
- Kinder geben denselben SFZ-Code und ihren Namen ein und sehen sofort alle gemeinsamen Projekte, Aufgaben und Whiteboards in Echtzeit.
- **Leitungs-Board:** Einfach einen zweiten, geheimen Code nutzen – das eröffnet automatisch einen getrennten Raum.

## Kostenloser Betrieb (Firebase Spark)

- **GitHub Pages:** beliebig viele öffentliche Seiten kostenfrei (ca. 1 GB/Repo, 100 GB Traffic/Monat).
- **Firebase Realtime Database (Spark):** 1 GB Speicher, 10 GB Download/Monat, 100 gleichzeitige Verbindungen kostenlos. Fotos auf dem Whiteboard werden vor dem Hochladen automatisch auf max. 1600 px / JPEG komprimiert.

## Regeln aktualisieren

```bash
firebase deploy --only database --project sfz-board-4829 --non-interactive
```
