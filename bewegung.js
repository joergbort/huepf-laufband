// Körpererkennung mit MediaPipe Pose: erkennt Sprünge und "Hände hoch".
import { FilesetResolver, PoseLandmarker } from './vendor/vision_bundle.mjs';

// Wichtige Körperpunkte (MediaPipe-Nummern)
const NASE = 0, SCHULTER_L = 11, SCHULTER_R = 12, HAND_L = 15, HAND_R = 16, HUEFTE_L = 23, HUEFTE_R = 24;

export const SKELETT = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24],
  [23, 24], [23, 25], [25, 27], [24, 26], [26, 28],
];

const sichtbar = p => (p?.visibility ?? 1) > 0.5;

export class Bewegung {
  constructor() {
    this.lm = null;          // aktuelle Körperpunkte (0..1)
    this.sichtbar = false;   // Person gut im Bild?
    this.haendeHoch = false;
    this.anstieg = 0;        // Hüfthöhe über Grundhöhe, in Rumpflängen
    this.schwelle = 0.25;    // ab hier zählt es als Sprung
    this.basis = null;       // Hüfthöhe im Stand (Bildkoordinate)
    this.rumpf = null;       // Abstand Schulter–Hüfte (zur Normierung)
    this.imSprung = false;
    this.letzterSprung = 0;
    this.onSprung = null;
    this.fps = 0;
  }

  setEmpfindlichkeit(stufe) { // 1 (unempfindlich) … 10 (sehr empfindlich)
    this.schwelle = 0.40 - stufe * 0.03;
  }

  async starten(video, status, wunsch = 'GPU') {
    status('Kamera wird gestartet …');
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
    });
    video.srcObject = stream;
    await video.play();

    status('Körpererkennung wird geladen …');
    const dateien = await FilesetResolver.forVisionTasks('./vendor/wasm');
    const optionen = delegate => ({
      baseOptions: { modelAssetPath: './models/pose_landmarker_lite.task', delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    const andere = wunsch === 'GPU' ? 'CPU' : 'GPU';
    try {
      this.erkenner = await PoseLandmarker.createFromOptions(dateien, optionen(wunsch));
      this.modus = wunsch;
    } catch {
      this.erkenner = await PoseLandmarker.createFromOptions(dateien, optionen(andere));
      this.modus = andere;
    }
    this.video = video;
    this.schleife();
  }

  // Nur rechnen, wenn die Kamera wirklich ein neues Bild liefert (meist 30 pro Sekunde),
  // statt bei jedem Bildschirmbild nachzusehen.
  schleife() {
    const v = this.video;
    let letzteZeit = -1, bilder = 0, fpsStart = performance.now(), summe = 0;
    this.dauer = 0;
    const naechstes = () => v.requestVideoFrameCallback ? v.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
    const tick = () => {
      if (v.readyState >= 2 && v.currentTime !== letzteZeit) {
        letzteZeit = v.currentTime;
        const t = performance.now();
        const ergebnis = this.erkenner.detectForVideo(v, t);
        this.analyse(ergebnis.landmarks?.[0], t);
        summe += performance.now() - t;
        bilder++;
        if (t - fpsStart > 1000) {
          this.fps = Math.round(bilder * 1000 / (t - fpsStart));
          this.dauer = Math.round(summe / bilder);
          bilder = 0; summe = 0; fpsStart = t;
        }
      }
      naechstes();
    };
    naechstes();
  }

  analyse(lm, t) {
    this.lm = lm || null;
    if (!lm || ![SCHULTER_L, SCHULTER_R, HUEFTE_L, HUEFTE_R].every(i => sichtbar(lm[i]))) {
      this.sichtbar = false; this.haendeHoch = false; this.anstieg = 0;
      return;
    }
    const huefte = (lm[HUEFTE_L].y + lm[HUEFTE_R].y) / 2;
    const schulter = (lm[SCHULTER_L].y + lm[SCHULTER_R].y) / 2;
    const rumpf = huefte - schulter;
    if (rumpf < 0.03) { this.sichtbar = false; return; }
    this.sichtbar = true;

    this.rumpf = this.rumpf ? this.rumpf * 0.9 + rumpf * 0.1 : rumpf;
    if (this.basis == null) this.basis = huefte;

    // Bildkoordinaten: y wächst nach unten, also ist "höher" ein kleineres y
    const anstieg = (this.basis - huefte) / this.rumpf;
    this.anstieg = anstieg;

    // Grundhöhe langsam nachführen, solange das Kind ruhig steht
    if (Math.abs(anstieg) < this.schwelle * 0.6) this.basis += (huefte - this.basis) * 0.08;
    else if (anstieg < 0) this.basis += (huefte - this.basis) * 0.02; // z. B. näher gekommen

    if (!this.imSprung && anstieg > this.schwelle && t - this.letzterSprung > 250) {
      this.imSprung = true;
      this.hochSeit = t;
      this.letzterSprung = t;
      this.onSprung?.();
    } else if (this.imSprung && anstieg < this.schwelle * 0.5) {
      this.imSprung = false;
    }
    // Länger als 1,5 s "oben"? Dann hat sich die Position verändert – neu einmessen
    if (this.imSprung && t - this.hochSeit > 1500) { this.basis = huefte; this.imSprung = false; }

    const nase = lm[NASE].y;
    this.haendeHoch = sichtbar(lm[HAND_L]) && sichtbar(lm[HAND_R]) && lm[HAND_L].y < nase && lm[HAND_R].y < nase;
  }
}
