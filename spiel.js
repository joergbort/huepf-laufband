// Hüpf-Laufband – Spiel-Logik und Grafik
import { Bewegung, SKELETT } from './bewegung.js';
import { Grafik3D } from './grafik3d.js';

const $ = id => document.getElementById(id);
const cv = $('spiel'), ctx = cv.getContext('2d');
let welt; // 3D-Welt, wird nach dem Laden der Einstellungen erzeugt

// ---------- Welt-Maße: das Spiel rechnet immer mit 720 Einheiten Höhe ----------
const H = 720;
let W = 1280, S = 1;
function groesse() {
  const dpr = Math.min(devicePixelRatio || 1, 1.5); // Anzeige-Ebene: scharf genug, aber sparsam
  cv.width = Math.round(innerWidth * dpr);
  cv.height = Math.round(innerHeight * dpr);
  S = cv.height / H;
  W = cv.width / S;
  welt?.groesse(innerWidth, innerHeight);
}
addEventListener('resize', groesse);
groesse();

// ---------- Einstellungen ----------
const einst = Object.assign({ empf: 5, tempo: 'normal', ton: true, vorschau: true, durchsichtig: true, hilfe: true, grafik: 'auto', erkennung: 'GPU', leistung: false, rekord: 0 }, laden());
function laden() { try { return JSON.parse(localStorage.getItem('huepfband')) || {}; } catch { return {}; } }
function speichern() { try { localStorage.setItem('huepfband', JSON.stringify(einst)); } catch { /* egal */ } }

welt = new Grafik3D($('welt'), einst.grafik === 'auto' ? 'normal' : einst.grafik);
groesse();

// Automatische Grafikstufe: wird es ruckelig, schaltet das Spiel eine Stufe herunter
const leistung = { bilder: 0, zeit: 0, fps: 0, schlechteMessungen: 0 };
function leistungMessen(dt) {
  leistung.bilder++; leistung.zeit += dt;
  if (leistung.zeit < 2) return;
  leistung.fps = Math.round(leistung.bilder / leistung.zeit);
  leistung.bilder = 0; leistung.zeit = 0;
  if (einst.grafik !== 'auto' || zustand !== 'spiel') return;
  leistung.schlechteMessungen = leistung.fps < 45 ? leistung.schlechteMessungen + 1 : 0;
  if (leistung.schlechteMessungen >= 2 && welt.qualitaet !== 'schnell') {
    welt.setQualitaet(welt.qualitaet === 'hoch' ? 'normal' : 'schnell');
    leistung.schlechteMessungen = 0;
  }
}

const START_TEMPO = { langsam: 300, normal: 380, schnell: 470 };
const SPRUNG_KRAFT = 800, RIESEN_KRAFT = 1000, SCHWERKRAFT = 1880; // Sprunghöhe 170 bzw. 266, Flugzeit ca. 0,85 s

// ---------- Töne (selbst erzeugt, keine Dateien nötig) ----------
let audio;
function ton(f, dauer = 0.12, typ = 'sine', laut = 0.12, ziel = 0) {
  if (!einst.ton) return;
  try {
    audio ||= new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
    o.type = typ;
    o.frequency.setValueAtTime(f, t);
    if (ziel) o.frequency.exponentialRampToValueAtTime(ziel, t + dauer);
    g.gain.setValueAtTime(laut, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dauer);
    o.connect(g).connect(audio.destination);
    o.start(t); o.stop(t + dauer);
  } catch { /* kein Ton möglich */ }
}
const sfx = {
  muenze: () => { ton(988, 0.08, 'square', 0.06); setTimeout(() => ton(1319, 0.14, 'square', 0.06), 70); },
  sprung: () => ton(320, 0.2, 'sine', 0.1, 720),
  treffer: () => ton(220, 0.35, 'sawtooth', 0.12, 70),
  geschenk: () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => ton(f, 0.15, 'triangle', 0.1), i * 80)),
  zaehlen: () => ton(440, 0.15, 'triangle', 0.1),
  los: () => ton(880, 0.35, 'triangle', 0.12),
  schild: () => ton(600, 0.3, 'triangle', 0.12, 1200),
};

// ---------- Überraschungen aus dem Geschenkpaket ----------
const EFFEKTE = [
  { id: 'turbo', name: 'Turbo-Band!', farbe: '#ff5a36', dauer: 7 },
  { id: 'langsam', name: 'Gemütliches Band', farbe: '#2f8fe8', dauer: 8 },
  { id: 'zeitlupe', name: 'Zeitlupe', farbe: '#8a5cf6', dauer: 6 },
  { id: 'magnet', name: 'Münz-Magnet', farbe: '#e23b6b', dauer: 10 },
  { id: 'schild', name: 'Schutzschild', farbe: '#14b8a6', dauer: 15 },
  { id: 'doppelt', name: 'Doppelte Punkte', farbe: '#f59e0b', dauer: 10 },
  { id: 'riesen', name: 'Riesensprung', farbe: '#4caf50', dauer: 10 },
  { id: 'regen', name: 'Münzregen!', farbe: '#eab308', dauer: 4 },
  { id: 'herz', name: 'Extra-Herz', farbe: '#ff4f7b', dauer: 0 },
];

// ---------- Spielzustand ----------
// zustand: menue | bereit | countdown | spiel | pause | ende
let zustand = 'menue', kamera = false, s, uhr = 0;
const bew = new Bewegung();
bew.setEmpfindlichkeit(einst.empf);
bew.onSprung = () => springen();

function neueRunde() {
  s = {
    t: 0, tempo: START_TEMPO[einst.tempo], v: 0, weg: 0, punkte: 0, muenzen: 0, herzen: 3,
    dinge: [], partikel: [], texte: [], effekte: {}, naechstes: 1.5, countdown: 0,
    spieler: { y: 0, vy: 0, amBoden: true, unverwundbar: 0, lauf: 0, puffer: 0 },
    haendeZeit: 0, wegZeit: 0, neuerRekord: false,
  };
}
neueRunde();

const zufall = (a, b) => a + Math.random() * (b - a);

// ---------- Steuerung ----------
function springen() {
  if (zustand !== 'spiel') return;
  const p = s.spieler;
  if (p.amBoden) {
    p.vy = s.effekte.riesen ? RIESEN_KRAFT : SPRUNG_KRAFT;
    p.amBoden = false;
    sfx.sprung();
  } else {
    p.puffer = 0.15; // kurz vor der Landung gesprungen? Dann direkt wieder hoch
  }
}

function weiter() { // "Start"-Aktion: Taste, Tippen oder Hände hoch
  if (zustand === 'bereit' || zustand === 'ende') { neueRunde(); starteCountdown(); }
  else if (zustand === 'pause') starteCountdown();
}

function starteCountdown() { zustand = 'countdown'; s.countdown = 3; s.letzteZahl = 4; s.manuellePause = false; }

addEventListener('keydown', e => {
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'Enter') {
    e.preventDefault();
    zustand === 'spiel' ? springen() : weiter();
  } else if (e.code === 'KeyP' || e.code === 'Escape') {
    if (zustand === 'spiel') { zustand = 'pause'; s.manuellePause = true; }
    else if (zustand === 'pause') starteCountdown();
  }
});
cv.addEventListener('pointerdown', () => { zustand === 'spiel' ? springen() : weiter(); });

// ---------- Menü ----------
const menue = $('menue'), status = $('status'), menueKnopf = $('menueKnopf');
$('empf').value = einst.empf; $('empfWert').textContent = einst.empf;
$('tempo').value = einst.tempo; $('ton').checked = einst.ton; $('vorschau').checked = einst.vorschau;
$('durchsichtig').checked = einst.durchsichtig; $('hilfe').checked = einst.hilfe;
$('grafik').value = einst.grafik; $('erkennung').value = einst.erkennung; $('leistung').checked = einst.leistung;
$('grafik').addEventListener('change', e => { einst.grafik = e.target.value; speichern(); welt.setQualitaet(einst.grafik === 'auto' ? 'normal' : einst.grafik); });
$('erkennung').addEventListener('change', e => { einst.erkennung = e.target.value; speichern(); if (kamera) zeigeStatus('Wird beim nächsten Laden der Seite übernommen.'); });
$('leistung').addEventListener('change', e => { einst.leistung = e.target.checked; speichern(); });
$('durchsichtig').addEventListener('change', e => { einst.durchsichtig = e.target.checked; speichern(); });
$('hilfe').addEventListener('change', e => { einst.hilfe = e.target.checked; speichern(); });
$('empf').addEventListener('input', e => {
  einst.empf = +e.target.value; $('empfWert').textContent = einst.empf;
  bew.setEmpfindlichkeit(einst.empf); speichern();
});
$('tempo').addEventListener('change', e => { einst.tempo = e.target.value; speichern(); });
$('ton').addEventListener('change', e => { einst.ton = e.target.checked; speichern(); });
$('vorschau').addEventListener('change', e => { einst.vorschau = e.target.checked; speichern(); });

function zeigeStatus(text, fehler = false) { status.textContent = text; status.classList.toggle('fehler', fehler); }

async function vollbild() {
  try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); } catch { /* egal */ }
  try { await screen.orientation?.lock?.('landscape'); } catch { /* egal */ }
  try { await navigator.wakeLock?.request('screen'); } catch { /* egal */ }
}

$('mitKamera').addEventListener('click', async () => {
  ton(1, 0.01, 'sine', 0.001); // Audio freischalten
  if (kamera) {
    menue.hidden = true; menueKnopf.hidden = false;
    document.activeElement?.blur();
    if (zustand === 'pause') starteCountdown(); else { neueRunde(); zustand = 'bereit'; }
    return;
  }
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    zeigeStatus('Die Kamera geht nur über https:// oder localhost. Siehe Anleitung.', true); return;
  }
  $('mitKamera').disabled = true;
  try {
    await bew.starten($('video'), zeigeStatus, einst.erkennung);
    kamera = true;
    zeigeStatus('');
    await vollbild();
    menue.hidden = true; menueKnopf.hidden = false;
    document.activeElement?.blur();
    neueRunde(); zustand = 'bereit';
  } catch (err) {
    console.error(err);
    zeigeStatus(err?.name === 'NotAllowedError'
      ? 'Kamera wurde nicht erlaubt. Bitte im Browser die Kamera-Erlaubnis geben.'
      : 'Kamera oder Körpererkennung konnte nicht starten: ' + (err?.message || err), true);
  } finally {
    $('mitKamera').disabled = false;
  }
});

$('ohneKamera').addEventListener('click', async () => {
  ton(1, 0.01, 'sine', 0.001);
  kamera = false;
  await vollbild();
  menue.hidden = true; menueKnopf.hidden = false;
  document.activeElement?.blur();
  neueRunde(); zustand = 'bereit';
});

menueKnopf.addEventListener('click', e => {
  e.stopPropagation();
  if (zustand === 'spiel' || zustand === 'countdown') { zustand = 'pause'; s.manuellePause = true; }
  menue.hidden = false; menueKnopf.hidden = true;
  $('mitKamera').textContent = kamera ? 'Weiterspielen' : 'Mit Kamera spielen';
  if (zustand !== 'pause') zustand = 'menue';
});

// ---------- Perspektive (3D-Kamera hinter der Figur) ----------
// z = Entfernung vor der Figur (0 = Figur), h = Höhe über dem Band, 100 Einheiten = 1 Meter
const Z_START = 1600;
const proj = (z, h = 0, x = 0) => welt.proj(z, h, x, W, H);

// ---------- Hindernisse, Münzen, Geschenke erzeugen ----------
// t = Tiefe (für Zusammenstoß), hoehe = wie hoch man springen muss
const MASSE = { kaktus: { t: 40, hoehe: 92 }, pfuetze: { t: 150, hoehe: 14 }, fass: { t: 70, hoehe: 72 } };
function hindernis(z) {
  const art = ['kaktus', 'pfuetze', 'fass'][Math.floor(Math.random() * 3)];
  s.dinge.push({ art, z, ...MASSE[art], dreh: 0 });
}
const muenze = (z, h, faellt = false) => s.dinge.push({ art: 'muenze', z, h, faellt, vh: 0 });
const geschenk = (z, h) => s.dinge.push({ art: 'geschenk', z, h, farbe: ['#ff4f7b', '#2f8fe8', '#8a5cf6', '#14b8a6'][Math.floor(Math.random() * 4)] });

function erzeugen() {
  const z = Z_START, e = s.effekte;
  if (e.regen) { // Münzregen: Münzen fallen vom Himmel
    for (let i = 0; i < 4; i++) muenze(z + i * 90 + zufall(-20, 20), zufall(500, 800), true);
    s.naechstes = 0.45;
    return;
  }
  const r = Math.random();
  if (s.t < 3) { for (let i = 0; i < 5; i++) muenze(z + i * 70, 40); }
  else if (r < 0.5) {
    hindernis(z);
    if (Math.random() < 0.6) [-90, 0, 90].forEach((d, i) => muenze(z + d, i === 1 ? 235 : 195));
  } else if (r < 0.72) {
    const hoch = Math.random() < 0.35;
    for (let i = 0; i < 5; i++) muenze(z + i * 70, hoch ? 120 + Math.sin(i / 4 * Math.PI) * 110 : 40);
  } else if (r < 0.84) {
    geschenk(z, Math.random() < 0.5 ? 45 : 215);
  } else if (r < 0.92) {
    hindernis(z); geschenk(z, 235);
  } else {
    hindernis(z); for (let i = 1; i <= 3; i++) muenze(z + 140 + i * 70, 40);
  }
  const fortschritt = Math.min(1, s.t / 120);
  s.naechstes = zufall(1.55, 2.4) - fortschritt * 0.35;
}

// ---------- Effekte ----------
function geschenkOeffnen(d) {
  const moeglich = EFFEKTE.filter(f => !(f.id === 'herz' && s.herzen >= 5));
  const f = moeglich[Math.floor(Math.random() * moeglich.length)];
  sfx.geschenk();
  const p = proj(d.z, d.h);
  konfetti(p.x, p.y, 28);
  s.texte.push({ text: f.name, farbe: f.farbe, zeit: 2.2 });
  if (f.id === 'herz') { s.herzen++; return; }
  if (f.id === 'turbo') delete s.effekte.langsam;
  if (f.id === 'langsam') delete s.effekte.turbo;
  s.effekte[f.id] = f.dauer;
}

function konfetti(x, y, n, farben = ['#ff4f7b', '#ffd23f', '#2f8fe8', '#4caf50', '#8a5cf6']) {
  for (let i = 0; i < n; i++) s.partikel.push({
    x, y, vx: zufall(-320, 320), vy: zufall(-560, -140), leben: zufall(0.6, 1.2),
    farbe: farben[i % farben.length], g: 900, gr: zufall(6, 12),
  });
}
function staub() {
  const p = proj(0);
  for (let i = 0; i < 10; i++) s.partikel.push({
    x: p.x + zufall(-40, 40), y: p.y - 4, vx: zufall(-160, 160), vy: zufall(-140, -40),
    leben: zufall(0.3, 0.5), farbe: 'rgba(255,255,255,.8)', g: 200, gr: zufall(5, 10),
  });
}

// ---------- Spiel-Ablauf pro Bild ----------
function update(dt) {
  // Kamera-Gesten
  if (kamera) {
    s.haendeZeit = bew.haendeHoch ? s.haendeZeit + dt : 0;
    if ((zustand === 'bereit' || zustand === 'ende' || (zustand === 'pause' && s.manuellePause && menue.hidden)) && s.haendeZeit > 1) { s.haendeZeit = 0; weiter(); }
    if (zustand === 'spiel') {
      s.wegZeit = bew.sichtbar ? 0 : s.wegZeit + dt;
      if (s.wegZeit > 1.5) zustand = 'pause';
    }
    if (zustand === 'pause' && menue.hidden) {
      s.wegZeit = bew.sichtbar ? s.wegZeit + dt : 0; // hier: wie lange schon wieder sichtbar
      if (s.wegZeit > 1.2 && !s.manuellePause) { s.wegZeit = 0; starteCountdown(); }
    }
  }

  if (zustand === 'countdown') {
    s.countdown -= dt;
    const z = Math.ceil(s.countdown);
    if (z !== s.letzteZahl) { s.letzteZahl = z; z > 0 ? sfx.zaehlen() : sfx.los(); }
    if (s.countdown <= 0) zustand = 'spiel';
  }

  partikelUpdate(dt);
  if (zustand !== 'spiel') { s.anzeigeWeg = (s.anzeigeWeg || 0) + dt * 60; return; }

  const e = s.effekte;
  for (const k in e) { e[k] -= dt; if (e[k] <= 0) delete e[k]; }
  dt *= e.zeitlupe ? 0.55 : 1;
  s.t += dt;

  s.tempo = Math.min(START_TEMPO[einst.tempo] * 1.9, s.tempo + 5 * dt);
  const v = s.v = s.tempo * (e.turbo ? 1.4 : 1) * (e.langsam ? 0.65 : 1);
  s.weg += v * dt;
  s.punkte += v * dt / 100 * (e.doppelt ? 2 : 1);

  s.naechstes -= dt;
  if (s.naechstes <= 0) erzeugen();

  // Spieler
  const p = s.spieler;
  p.lauf += v * dt;
  p.unverwundbar = Math.max(0, p.unverwundbar - dt);
  p.puffer = Math.max(0, p.puffer - dt);
  if (!p.amBoden) {
    p.y += p.vy * dt - SCHWERKRAFT * dt * dt / 2; // exakte Wurfparabel, unabhängig von der Bildrate
    p.vy -= SCHWERKRAFT * dt;
    if (p.y <= 0) {
      p.y = 0; p.vy = 0; p.amBoden = true; staub();
      if (p.puffer > 0) { p.puffer = 0; springen(); }
    }
  }

  // Gegenstände kommen auf die Figur zu
  for (const d of s.dinge) {
    d.z -= v * dt;
    if (d.art === 'fass') d.dreh += v * dt / 36;
    if (d.art === 'muenze') {
      if (d.faellt) { d.vh -= 900 * dt; d.h = Math.max(40, d.h + d.vh * dt); if (d.h === 40) d.faellt = false; }
      if (e.magnet && d.z < 450 && d.z > -20) {
        const k = Math.min(1, dt * 6);
        d.z -= d.z * k; d.h += ((p.y + 70) - d.h) * k;
      }
    }
    zusammenstoss(d, p);
  }
  s.dinge = s.dinge.filter(d => !d.weg && d.z > -70);
}

function zusammenstoss(d, p) {
  if (d.art === 'muenze' || d.art === 'geschenk') {
    const r = d.art === 'muenze' ? 24 : 32;
    if (Math.abs(d.z) < 30 && d.h > p.y - r && d.h < p.y + 135 + r) {
      d.weg = true;
      const q = proj(d.z, d.h);
      if (d.art === 'muenze') {
        s.muenzen++; s.punkte += 10 * (s.effekte.doppelt ? 2 : 1);
        sfx.muenze(); konfetti(q.x, q.y, 6, ['#ffd23f', '#fff3b0']);
      } else geschenkOeffnen(d);
    }
    return;
  }
  // Hindernis: nur wenn die Füße zu tief sind – etwas großzügig für Kinder
  const ueberlappt = Math.abs(d.z) < d.t / 2 + 18;
  if (!ueberlappt || p.y > d.hoehe - 10 || d.getroffen || p.unverwundbar > 0) return;
  d.getroffen = true;
  const q = proj(0, 60);
  if (s.effekte.schild) {
    delete s.effekte.schild; d.weg = true; sfx.schild();
    konfetti(q.x, q.y, 18, ['#14b8a6', '#a7f3d0', '#fff']);
    s.texte.push({ text: 'Schild hat dich gerettet!', farbe: '#14b8a6', zeit: 1.6 });
    return;
  }
  s.herzen--; p.unverwundbar = 1.6; sfx.treffer();
  konfetti(q.x, q.y, 12, ['#ff4f7b', '#ffffff']);
  if (s.herzen <= 0) rundeEnde();
}

function rundeEnde() {
  zustand = 'ende';
  const punkte = Math.floor(s.punkte);
  if (punkte > einst.rekord) { einst.rekord = punkte; s.neuerRekord = true; speichern(); }
}

function partikelUpdate(dt) {
  for (const t of s.partikel) { t.leben -= dt; t.vy += t.g * dt; t.x += t.vx * dt; t.y += t.vy * dt; }
  s.partikel = s.partikel.filter(t => t.leben > 0);
  for (const t of s.texte) t.zeit -= dt;
  s.texte = s.texte.filter(t => t.zeit > 0);
}

// ---------- Zeichnen ----------
function rrect(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function kreis(x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); }
const mod = (a, b) => ((a % b) + b) % b;
// Sprungzone: wo muss das nächste Hindernis sein, damit ein Sprung jetzt passt?
function sprungZone() {
  const p = s.spieler;
  const d = s.dinge.filter(o => MASSE[o.art] && !o.getroffen && o.z > -o.t / 2).sort((a, b) => a.z - b.z)[0];
  if (!d || zustand !== 'spiel') return null;
  const kraft = s.effekte.riesen ? RIESEN_KRAFT : SPRUNG_KRAFT, g = SCHWERKRAFT;
  const ziel = Math.max(1, d.hoehe - 10), wurzel = Math.sqrt(Math.max(0, kraft * kraft - 2 * g * ziel));
  const ta = (kraft - wurzel) / g, tb = (kraft + wurzel) / g, R = d.t / 2 + 18;
  const latenz = kamera ? 0.12 : 0; // Kamera-Erkennung braucht einen Moment
  const rand = (tb - ta) * 0.08; // Sicherheitsabstand
  const nah = s.v * (ta + rand + latenz) + R, fern = Math.max(nah + 20, s.v * (tb - rand + latenz) - R);
  if (d.z > fern * 2.5) return null;
  return { nah, fern, aktiv: d.z >= nah && d.z <= fern && p.amBoden };
}

function herz(x, y, r, farbe) {
  ctx.fillStyle = farbe; ctx.beginPath();
  ctx.moveTo(x, y + r * 0.9);
  ctx.bezierCurveTo(x - r * 1.6, y - r * 0.2, x - r * 0.7, y - r * 1.3, x, y - r * 0.4);
  ctx.bezierCurveTo(x + r * 0.7, y - r * 1.3, x + r * 1.6, y - r * 0.2, x, y + r * 0.9);
  ctx.fill();
}

function text(t, x, y, groesse, farbe = '#fff', ausrichtung = 'center', rand = '#16233a') {
  ctx.font = `700 ${groesse}px Fredoka, Nunito, sans-serif`;
  ctx.textAlign = ausrichtung; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round'; ctx.lineWidth = groesse / 6; ctx.strokeStyle = rand;
  ctx.strokeText(t, x, y); ctx.fillStyle = farbe; ctx.fillText(t, x, y);
}

function zeichneAnzeige() {
  for (let i = 0; i < Math.max(3, s.herzen); i++) herz(44 + i * 50, 46, 20, i < s.herzen ? '#ff4f7b' : 'rgba(255,255,255,.55)');
  // Münzen & Punkte
  ctx.fillStyle = '#ffd23f'; kreis(W - 200, 46, 18); ctx.fill();
  ctx.strokeStyle = '#e0a800'; ctx.lineWidth = 4; ctx.stroke();
  text(String(s.muenzen), W - 172, 47, 34, '#fff', 'left');
  text(`${Math.floor(s.punkte)} Punkte`, W - 30, 96, 26, '#fff', 'right');
  // aktive Effekte
  let y = 140;
  for (const id in s.effekte) {
    const f = EFFEKTE.find(e => e.id === id); if (!f || !f.dauer) continue;
    const rest = Math.max(0, s.effekte[id] / f.dauer);
    ctx.fillStyle = 'rgba(255,255,255,.88)'; rrect(W - 250, y, 220, 38, 19); ctx.fill();
    ctx.fillStyle = f.farbe; rrect(W - 250, y, 220 * rest, 38, 19); ctx.globalAlpha = 0.3; ctx.fill(); ctx.globalAlpha = 1;
    ctx.font = '700 19px Fredoka, sans-serif'; ctx.fillStyle = f.farbe; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(f.name, W - 236, y + 20);
    y += 46;
  }
  // eingeblendete Texte
  s.texte.forEach((t, i) => {
    const a = Math.min(1, t.zeit * 2);
    ctx.globalAlpha = a;
    text(t.text, W / 2, 210 - i * 60 - (1 - Math.min(1, t.zeit)) * 30, 48, '#fff', 'center', t.farbe);
    ctx.globalAlpha = 1;
  });
}

// Kamerabild mit Skelett und Sprung-Linie
function zeichneVorschau(bx, by, bw, bh) {
  const v = $('video');
  if (!v.videoWidth) return;
  const f = Math.min(bw / v.videoWidth, bh / v.videoHeight);
  const w = v.videoWidth * f, h = v.videoHeight * f, x = bx + (bw - w) / 2, y = by + (bh - h) / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(22,35,58,.85)'; rrect(bx - 6, by - 6, bw + 12, bh + 12, 18); ctx.fill();
  ctx.translate(x + w, y); ctx.scale(-1, 1); ctx.drawImage(v, 0, 0, w, h); ctx.restore();
  const P = pkt => [x + (1 - pkt.x) * w, y + pkt.y * h];
  const lm = bew.lm;
  if (lm) {
    ctx.strokeStyle = bew.sichtbar ? '#7CFC9A' : '#ffb84d'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    for (const [a, b] of SKELETT) {
      if ((lm[a].visibility ?? 1) < 0.4 || (lm[b].visibility ?? 1) < 0.4) continue;
      const [x1, y1] = P(lm[a]), [x2, y2] = P(lm[b]);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
  }
  if (bew.sichtbar && bew.basis != null) {
    const yb = y + bew.basis * h, ys = y + (bew.basis - bew.schwelle * bew.rumpf) * h;
    ctx.setLineDash([8, 6]); ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.beginPath(); ctx.moveTo(x, yb); ctx.lineTo(x + w, yb); ctx.stroke();
    ctx.strokeStyle = '#ffd23f'; ctx.beginPath(); ctx.moveTo(x, ys); ctx.lineTo(x + w, ys); ctx.stroke();
    ctx.setLineDash([]);
    const hx = x + (1 - (lm[23].x + lm[24].x) / 2) * w, hy = y + (lm[23].y + lm[24].y) / 2 * h;
    ctx.fillStyle = bew.imSprung ? '#ffd23f' : '#fff'; kreis(hx, hy, 8); ctx.fill();
  }
}

function overlay() { ctx.fillStyle = 'rgba(22,35,58,.45)'; ctx.fillRect(0, 0, W, H); }

function fortschrittsRing(x, y, r, anteil) {
  ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(255,255,255,.3)'; kreis(x, y, r); ctx.stroke();
  ctx.strokeStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + anteil * Math.PI * 2); ctx.stroke();
}

function zeichne() {
  const weg = zustand === 'spiel' || zustand === 'pause' || zustand === 'ende' ? s.weg : (s.anzeigeWeg || 0);
  const zone = einst.hilfe ? sprungZone() : null;
  welt.render(s, { weg, uhr, zustand, zone, figurAlpha: einst.durchsichtig ? 0.5 : 1 });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.setTransform(S, 0, 0, S, 0, 0);
  if (zone?.aktiv) text('HÜPF!', W / 2, H * 0.3, 64 + Math.sin(uhr * 18) * 4, '#ffd23f');
  for (const t of s.partikel) { ctx.globalAlpha = Math.min(1, t.leben * 2); ctx.fillStyle = t.farbe; ctx.fillRect(t.x, t.y, t.gr, t.gr); }
  ctx.globalAlpha = 1;
  if (zustand === 'menue') return;
  zeichneAnzeige();

  const mitte = W / 2, start = kamera ? 'Hände hoch zum Starten!' : 'Tippen oder Leertaste zum Starten';
  if (zustand === 'bereit') {
    overlay();
    if (kamera) {
      const bw = Math.min(480, W * 0.5), bh = bw * 0.75;
      zeichneVorschau(mitte - bw / 2, 150, bw, bh);
      text(bew.sichtbar ? start : 'Stell dich 2–3 m vor die Kamera', mitte, 80, 46);
      text(bew.sichtbar ? 'Das grüne Skelett zeigt: Du bist gut zu sehen.' : 'Der ganze Körper muss im Bild sein.', mitte, 150 + bh + 50, 26);
      if (s.haendeZeit > 0) fortschrittsRing(mitte, 150 + bh / 2, 60, Math.min(1, s.haendeZeit));
    } else {
      text('Bereit?', mitte, 260, 72);
      text(start, mitte, 350, 36);
      text('Springen: Tippen, Leertaste oder Pfeil hoch', mitte, 410, 26);
    }
  } else if (zustand === 'countdown') {
    const z = Math.ceil(s.countdown);
    text(z > 0 ? String(z) : 'Los!', mitte, 300, 150, '#ffd23f');
  } else if (zustand === 'pause') {
    overlay();
    text('Pause', mitte, 250, 80);
    text(!kamera ? 'Tippen oder Leertaste zum Weiterspielen' : s.manuellePause ? 'Hände hoch zum Weiterspielen' : 'Stell dich wieder vor die Kamera, dann geht es weiter.', mitte, 340, 30);
  } else if (zustand === 'ende') {
    overlay();
    text('Super gespielt!', mitte, 160, 72, '#ffd23f');
    text(`${Math.floor(s.punkte)} Punkte · ${s.muenzen} Münzen`, mitte, 260, 44);
    text(s.neuerRekord ? 'Neuer Rekord!' : `Rekord: ${einst.rekord} Punkte`, mitte, 330, 34, s.neuerRekord ? '#7CFC9A' : '#fff');
    text(kamera ? 'Hände hoch für die nächste Runde!' : 'Tippen für die nächste Runde', mitte, 430, 36);
    if (kamera && s.haendeZeit > 0) fortschrittsRing(mitte, 520, 46, Math.min(1, s.haendeZeit));
  }

  if (kamera && einst.vorschau && (zustand === 'spiel' || zustand === 'countdown' || zustand === 'pause')) {
    const bw = Math.min(220, W * 0.22);
    zeichneVorschau(W - bw - 20, H - bw * 0.75 - 20, bw, bw * 0.75);
  }
  if (einst.leistung) {
    const zeile = `Spiel: ${leistung.fps} Bilder/s · Grafik: ${welt.qualitaet}` +
      (kamera ? ` · Erkennung: ${bew.fps} Bilder/s, ${bew.dauer} ms (${bew.modus})` : '');
    ctx.font = '600 16px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.fillRect(8, H - 34, ctx.measureText(zeile).width + 16, 28);
    ctx.fillStyle = '#16233a'; ctx.fillText(zeile, 16, H - 14);
  }
}

// ---------- Hauptschleife ----------
let letzte = performance.now();
let pausiert = false; // nur für Tests
function schleife(jetzt) {
  // Spielzeit folgt der echten Zeit, auch wenn mal ein Bild länger dauert.
  // Große Schritte werden in kleine zerlegt, damit Sprünge und Treffer genau bleiben.
  const dt = pausiert ? 0 : Math.min(0.1, (jetzt - letzte) / 1000);
  letzte = jetzt; uhr += dt;
  leistungMessen(dt);
  for (let rest = dt; rest > 1e-6; rest -= 1 / 60) update(Math.min(rest, 1 / 60));
  zeichne();
  requestAnimationFrame(schleife);
}
requestAnimationFrame(schleife);

// Nur für automatische Tests (?test in der Adresse): Spielzeit vorspulen
if (location.search.includes('test')) window.spielTest = { welt: () => welt, halt: () => { pausiert = true; }, springen: () => springen(), zone: () => sprungZone(), vorspulen: (sek) => { for (let i = 0; i < sek * 30; i++) { uhr += 1 / 30; update(1 / 30); } }, zustand: () => zustand, s: () => s };
