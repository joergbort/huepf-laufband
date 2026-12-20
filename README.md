# Hüpf-Laufband – Prototyp

Bewegungsspiel für Kinder: Die Handykamera erkennt Sprünge und Gesten (MediaPipe Pose, läuft komplett auf dem Gerät – keine Bilder verlassen das Handy).

## Starten
Die Kamera funktioniert im Browser nur über **https://** (oder `localhost`). Am einfachsten über GitHub Pages:
1. Ordnerinhalt in ein GitHub-Repository hochladen.
2. Repository → Settings → Pages → „Deploy from a branch“, Branch `main`, Ordner `/ (root)`.
3. Nach ca. 1 Minute ist das Spiel unter `https://<name>.github.io/<repo>/` erreichbar – in Chrome auf dem Handy öffnen.

Lokal am PC: `python3 -m http.server 8000` im Ordner, dann `http://localhost:8000` öffnen.

## Spielen
- Handy quer aufstellen, Frontkamera zu den Kindern, 2–3 m Abstand, ganzer Körper im Bild.
- **Hände über den Kopf** (1 Sekunde) = Start / nächste Runde.
- **Hochspringen** = Sprung. Wer aus dem Bild läuft, pausiert das Spiel automatisch.
- Im Kamerabild zeigt die gestrichelte gelbe Linie, wie hoch die Hüfte für einen Sprung muss. Unter „Einstellungen“ lässt sich die Empfindlichkeit anpassen.
- **Sprunghilfe:** Kommt ein Hindernis, erscheint vor der Figur ein grünes Tor mit Zone auf dem Band. Ist das Hindernis in der Zone, wird sie gelb und „HÜPF!“ erscheint – jetzt springen. Abschaltbar in den Einstellungen, ebenso die durchsichtige Spielfigur.
- Ohne Kamera: Tippen oder Leertaste.

## Wenn es ruckelt
- Unter „Einstellungen“ die **Leistungsanzeige** einschalten: unten links stehen dann Bilder pro Sekunde von Spiel und Körpererkennung.
- **Grafik**: „Automatisch“ schaltet selbst herunter, wenn das Spiel unter 45 Bilder/s fällt. Sonst „Schnell“ von Hand wählen.
- **Körpererkennung rechnet auf**: „Prozessor“ ausprobieren – dann teilen sich 3D-Grafik und Erkennung nicht den Grafikchip. Wird beim nächsten Laden übernommen.
- Handy am Ladekabel, Energiesparmodus aus. Bildschirmübertragung zum Fernseher kostet zusätzlich Leistung.

## Dateien
- `index.html` – Seite und Menü
- `spiel.js` – Spiel-Logik, Anzeige (Herzen, Punkte, Texte) und Kamerabild
- `grafik3d.js` – 3D-Welt mit three.js: Laufband, Landschaft, Gegenstände, Spielfigur
- `bewegung.js` – Sprung- und Gestenerkennung
- `vendor/`, `models/` – MediaPipe Tasks Vision 1.5.0 und Pose-Modell (Apache-2.0), three.js 0.187 (MIT)
