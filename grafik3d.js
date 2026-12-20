// 3D-Darstellung mit three.js: Laufband, Landschaft, Gegenstände und Spielfigur.
// Spiel-Einheiten: 100 = 1 Meter. z = Entfernung vor der Figur, h = Höhe über dem Band.
import * as THREE from './vendor/three/three.module.js';
import { RoomEnvironment } from './vendor/three/RoomEnvironment.js';

const M = 0.01;
const mod = (a, b) => ((a % b) + b) % b;
const BAND_HALB = 1.7, BAND_LAENGE = 46, BODEN_Y = -0.6, DEKO_TIEFE = 30;

function textur(w, h, malen, wdh) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  malen(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (wdh) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(wdh[0], wdh[1]); }
  return t;
}
const rnd = (a, b) => a + Math.random() * (b - a);

// ---------- Texturen (werden im Browser gemalt, keine Bilddateien nötig) ----------
const TEX = {
  gras: () => textur(256, 256, (g, w, h) => {
    g.fillStyle = '#5b9a3c'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 5000; i++) {
      g.strokeStyle = `hsl(${rnd(85, 110)},${rnd(35, 55)}%,${rnd(28, 48)}%)`;
      g.lineWidth = rnd(1, 2);
      const x = rnd(0, w), y = rnd(0, h);
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd(-2, 2), y - rnd(3, 8)); g.stroke();
    }
  }, [60, 60]),
  band: () => textur(256, 256, (g, w, h) => {
    g.fillStyle = '#2a2d33'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(255,255,255,${rnd(0.01, 0.05)})`; g.fillRect(rnd(0, w), rnd(0, h), 2, 2); }
    for (let y = 0; y < h; y += 32) {
      g.fillStyle = '#3c4049'; g.fillRect(0, y, w, 6);
      g.fillStyle = '#1b1d22'; g.fillRect(0, y + 6, w, 4);
    }
  }, [1, BAND_LAENGE / 1.2]),
  holz: () => textur(256, 128, (g, w, h) => {
    for (let x = 0; x < w; x += 32) {
      g.fillStyle = `hsl(28,${rnd(45, 55)}%,${rnd(32, 40)}%)`; g.fillRect(x, 0, 32, h);
      g.strokeStyle = 'rgba(40,20,5,.35)';
      for (let k = 0; k < 6; k++) { g.lineWidth = rnd(0.5, 1.5); const gx = x + rnd(3, 29); g.beginPath(); g.moveTo(gx, 0); g.bezierCurveTo(gx + rnd(-4, 4), h / 3, gx + rnd(-4, 4), h * 2 / 3, gx, h); g.stroke(); }
      g.fillStyle = 'rgba(30,15,5,.6)'; g.fillRect(x, 0, 2, h);
    }
  }),
  himmel: () => textur(4, 512, (g, w, h) => {
    const v = g.createLinearGradient(0, 0, 0, h);
    v.addColorStop(0, '#3f97de'); v.addColorStop(0.55, '#9ad2f3'); v.addColorStop(1, '#e3f3fb');
    g.fillStyle = v; g.fillRect(0, 0, w, h);
  }),
  wolke: () => textur(256, 128, (g) => {
    for (let i = 0; i < 14; i++) {
      const x = rnd(50, 206), y = rnd(50, 86), r = rnd(22, 44);
      const v = g.createRadialGradient(x, y, 0, x, y, r);
      v.addColorStop(0, 'rgba(255,255,255,.9)'); v.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = v; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  }),
  leuchten: () => textur(128, 128, (g) => {
    const v = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    v.addColorStop(0, 'rgba(255,240,180,.9)'); v.addColorStop(1, 'rgba(255,240,180,0)');
    g.fillStyle = v; g.fillRect(0, 0, 128, 128);
  }),
};

const std = (farbe, rau = 0.7, metall = 0, extra = {}) => new THREE.MeshStandardMaterial({ color: farbe, roughness: rau, metalness: metall, ...extra });

// Mehrere Teile (gleiches Material, eigene Farbe) zu einem Körper verschmelzen: spart Zeichenaufrufe
function verschmelzen(teile) {
  const pos = [], nor = [], farb = [], c = new THREE.Color();
  for (const { geo, matrix, farbe } of teile) {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(matrix);
    pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
    c.setHex(farbe);
    for (let i = 0; i < g.attributes.position.count; i++) farb.push(c.r, c.g, c.b);
  }
  const erg = new THREE.BufferGeometry();
  erg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  erg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  erg.setAttribute('color', new THREE.Float32BufferAttribute(farb, 3));
  return erg;
}
const matrix = (x, y, z, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz));

function schatten(obj, werfen = true, empfangen = false) {
  obj.traverse(o => { if (o.isMesh) { o.castShadow = werfen; o.receiveShadow = empfangen; } });
  return obj;
}

export class Grafik3D {
  constructor(canvas, qualitaet = 'normal') {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: qualitaet !== 'schnell', powerPreference: 'high-performance' });
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;

    const sz = this.szene = new THREE.Scene();
    sz.background = TEX.himmel();
    sz.fog = new THREE.Fog(0xdcefF8, 14, 60);
    const pmrem = new THREE.PMREMGenerator(r);
    sz.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    sz.environmentIntensity = 0.55;

    this.kamera = new THREE.PerspectiveCamera(52, 16 / 9, 0.1, 120);
    // leicht seitlich über die Schulter: so sieht man am Kopf der Figur vorbei auf das Band
    this.kamera.position.set(1.1, 4.4, 3.8);
    this.kamera.lookAt(-0.1, 0, -4.5);

    sz.add(new THREE.HemisphereLight(0xcfeaff, 0x4a7a2e, 1.1));
    const sonne = new THREE.DirectionalLight(0xfff0d6, 2.6);
    sonne.position.set(4, 10, 3);
    sonne.target.position.set(0, 0, -4);
    sonne.castShadow = true;
    sonne.shadow.mapSize.set(1024, 1024);
    Object.assign(sonne.shadow.camera, { left: -6, right: 6, top: 10, bottom: -10, near: 1, far: 30 });
    sonne.shadow.bias = -0.0005; sonne.shadow.normalBias = 0.03;
    sz.add(sonne, sonne.target);
    this.sonne = sonne;

    this.baueLandschaft();
    this.baueBand();
    this.baueDeko();
    this.figur = this.baueFigur();
    sz.add(this.figur.gruppe);
    this.objekte = new Map();
    this.vorlagen = {};
    this.vek = new THREE.Vector3();
    this.breite = innerWidth; this.hoehe = innerHeight;
    this.setQualitaet(qualitaet);
  }

  // hoch: volle Schärfe und feine Schatten · normal: Standard · schnell: für schwächere Geräte
  setQualitaet(q) {
    this.qualitaet = q;
    const dpr = devicePixelRatio || 1;
    this.renderer.setPixelRatio({ hoch: Math.min(dpr, 1.5), normal: 1, schnell: 0.75 }[q] || 1);
    this.sonne.castShadow = q !== 'schnell';
    const karte = q === 'hoch' ? 1024 : 512;
    if (this.sonne.shadow.mapSize.x !== karte) {
      this.sonne.shadow.mapSize.set(karte, karte);
      this.sonne.shadow.map?.dispose(); this.sonne.shadow.map = null;
    }
    this.deko.forEach((g, i) => { g.visible = q !== 'schnell' || i % 2 === 0; });
    this.groesse(this.breite, this.hoehe);
  }

  groesse(w, h) {
    this.breite = w; this.hoehe = h;
    this.renderer.setSize(w, h, false);
    this.kamera.aspect = w / h;
    // Hochformat: etwas weiter weg, damit das Band ins Bild passt
    this.kamera.fov = w / h < 1 ? 75 : 52;
    this.kamera.updateProjectionMatrix();
  }

  // Spielkoordinate -> Bildschirm (in den virtuellen Einheiten der Anzeige)
  proj(z, h = 0, x = 0, W, H) {
    const v = this.vek.set(x * M, h * M, -z * M).project(this.kamera);
    return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H };
  }

  // ---------- Aufbau ----------
  baueLandschaft() {
    const sz = this.szene;
    this.grasTex = TEX.gras();
    const boden = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), std(0xffffff, 0.95, 0, { map: this.grasTex }));
    boden.rotation.x = -Math.PI / 2; boden.position.set(0, BODEN_Y, -40); boden.receiveShadow = true;
    sz.add(boden);
    // Hügel und Berge im Dunst
    const huegelMat = std(0x6fae4f, 1, 0, { flatShading: true }), bergMat = std(0x7f9fb3, 1, 0, { flatShading: true });
    [[-16, -30, 9, 3], [14, -34, 11, 3.5], [-4, -40, 13, 4], [26, -28, 8, 2.5], [-30, -36, 12, 4]].forEach(([x, z, r, hh]) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 8), huegelMat);
      m.scale.y = hh / r; m.position.set(x, BODEN_Y, z); sz.add(m);
    });
    [[-26, -70, 18, 9], [4, -78, 24, 12], [34, -68, 16, 8], [-52, -72, 20, 9]].forEach(([x, z, r, hh]) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), bergMat);
      m.scale.y = hh / r; m.position.set(x, BODEN_Y, z); sz.add(m);
    });
    // Wolken
    const wolkeMat = new THREE.SpriteMaterial({ map: TEX.wolke(), fog: false, transparent: true, depthWrite: false });
    this.wolken = [];
    for (let i = 0; i < 7; i++) {
      const w = new THREE.Sprite(wolkeMat);
      w.scale.set(rnd(14, 22), rnd(6, 9), 1);
      w.position.set(rnd(-40, 40), rnd(12, 20), rnd(-70, -55));
      sz.add(w); this.wolken.push(w);
    }
  }

  baueBand() {
    const sz = this.szene, mitteZ = 3 - BAND_LAENGE / 2;
    this.bandTex = TEX.band();
    const oben = new THREE.Mesh(new THREE.PlaneGeometry(BAND_HALB * 2, BAND_LAENGE), std(0xffffff, 0.85, 0, { map: this.bandTex }));
    oben.rotation.x = -Math.PI / 2; oben.position.set(0, 0, mitteZ); oben.receiveShadow = true;
    const koerper = new THREE.Mesh(new THREE.BoxGeometry(BAND_HALB * 2 + 0.1, 0.32, BAND_LAENGE), std(0x1d2026, 0.8));
    koerper.position.set(0, -0.17, mitteZ);
    sz.add(oben, koerper);
    const metall = std(0xb9c2cf, 0.35, 0.8), gelb = std(0xffc928, 0.5, 0, { emissive: 0x332200 });
    for (const s of [-1, 1]) {
      const schiene = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, BAND_LAENGE), metall);
      schiene.position.set(s * (BAND_HALB + 0.12), -0.03, mitteZ); schiene.receiveShadow = true; schiene.castShadow = true;
      const streifen = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, BAND_LAENGE), gelb);
      streifen.position.set(s * (BAND_HALB + 0.05), 0.145, mitteZ);
      sz.add(schiene, streifen);
      const zs = []; for (let z = 2; z > -BAND_LAENGE + 3; z -= 3) zs.push(z);
      const beine = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.5, 0.12), metall, zs.length);
      zs.forEach((z, i) => beine.setMatrixAt(i, matrix(s * (BAND_HALB + 0.12), -0.42, z)));
      sz.add(beine);
    }
    // Sprungzone: leuchtender Bereich auf dem Band + Lichtleisten an den Schienen
    this.zone = new THREE.Mesh(new THREE.PlaneGeometry(BAND_HALB * 2, 1),
      new THREE.MeshBasicMaterial({ color: 0x7CFC9A, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.zone.rotation.x = -Math.PI / 2; this.zone.position.y = 0.006;
    this.zoneLeisten = [-1, 1].map(s => {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 1), new THREE.MeshBasicMaterial({ color: 0x7CFC9A, transparent: true, opacity: 0, fog: false }));
      l.position.set(s * (BAND_HALB + 0.12), 0.16, 0); sz.add(l); return l;
    });
    // Sprung-Tor: zwei Pfosten und ein Balken, gut sichtbar über dem Kopf der Figur
    const torMat = new THREE.MeshBasicMaterial({ color: 0x7CFC9A, transparent: true, opacity: 0, fog: false, depthWrite: false });
    this.tor = new THREE.Group();
    for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.3, 0.1), torMat); p.position.set(s * (BAND_HALB + 0.2), 1.15, 0); this.tor.add(p); }
    const balken = new THREE.Mesh(new THREE.BoxGeometry(BAND_HALB * 2 + 0.5, 0.12, 0.1), torMat); balken.position.y = 2.3; this.tor.add(balken);
    this.torMat = torMat;
    sz.add(this.zone, this.tor);
  }

  baueDeko() {
    const stamm = std(0x6b4423, 0.9), blaetter = [std(0x2f7d3a, 0.85, 0, { flatShading: true })];
    const laub = std(0xffffff, 0.85, 0, { flatShading: true, vertexColors: true }), gruen = [0x2f7d3a, 0x3f9446, 0x5aa83f];
    const krone = new THREE.IcosahedronGeometry(1, 1);
    this.deko = [];
    for (let i = 0; i < 24; i++) {
      const g = new THREE.Group(), art = i % 5;
      if (art < 3) { // Baum
        const hoehe = 1.4 + (i * 0.37) % 1.2;
        const s = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.2, hoehe, 7), stamm);
        s.position.y = hoehe / 2; g.add(s);
        g.add(new THREE.Mesh(verschmelzen([0, 1, 2].map(k => {
          const r = 0.7 + ((i + k) * 0.29) % 0.4;
          return { geo: krone, farbe: gruen[(i + k) % 3], matrix: matrix((k - 1) * 0.45, hoehe + 0.4 + (k % 2) * 0.45, ((k * 7) % 3 - 1) * 0.25, r, r * 0.9, r) };
        })), laub));
      } else if (art === 3) { // Busch
        g.add(new THREE.Mesh(verschmelzen([0, 1, 2].map(k => ({ geo: krone, farbe: gruen[(i + k) % 3], matrix: matrix((k - 1) * 0.5, 0.4, 0, 0.5 + k * 0.08) }))), laub));
      } else { // Blumen
        // als Instanzen: 6 Blumen in nur 2 Zeichenaufrufen
        const farben = [0xff6fae, 0xffd23f, 0xffffff, 0xb07cff];
        const stiele = new THREE.InstancedMesh(this.stielGeo ||= new THREE.CylinderGeometry(0.015, 0.015, 0.35), blaetter[0], 6);
        const blueten = new THREE.InstancedMesh(this.bluetenGeo ||= new THREE.SphereGeometry(0.07, 8, 6), std(0xffffff, 0.6), 6);
        const m = new THREE.Matrix4(), farbe = new THREE.Color();
        for (let k = 0; k < 6; k++) {
          const x = (k % 3 - 1) * 0.25, z = (Math.floor(k / 3) - 0.5) * 0.3;
          stiele.setMatrixAt(k, m.makeTranslation(x, 0.17, z));
          blueten.setMatrixAt(k, m.makeTranslation(x, 0.36, z));
          blueten.setColorAt(k, farbe.setHex(farben[k % 4]));
        }
        g.add(stiele, blueten);
      }
      schatten(g, art < 4);
      const seite = i % 2 ? 1 : -1;
      g.userData = { i, x: seite * (BAND_HALB + (art === 4 ? 1.2 : 2.8) + ((i * 1.37) % 6)) };
      g.rotation.y = i;
      this.szene.add(g); this.deko.push(g);
    }
  }

  baueFigur() {
    const haut = std(0xf1c09a, 0.6), shirt = std(0xff6b3d, 0.75), hose = std(0x2f4d8f, 0.8),
      schuh = std(0xf5f5f5, 0.5), haare = std(0x5a3418, 0.9), stern = std(0xffd23f, 0.5, 0, { side: THREE.DoubleSide });
    const mats = [haut, shirt, hose, schuh, haare, stern];
    mats.forEach(m => { m.transparent = true; });
    const gruppe = new THREE.Group(), koerper = new THREE.Group();
    gruppe.add(koerper);
    const teil = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };

    const beine = [-1, 1].map(s => {
      const g = new THREE.Group(); g.position.set(s * 0.11, 0.52, 0);
      g.add(teil(new THREE.CapsuleGeometry(0.075, 0.3, 4, 10), hose, 0, -0.22, 0));
      const sch = teil(new THREE.BoxGeometry(0.14, 0.08, 0.24), schuh, 0, -0.47, -0.04);
      g.add(sch); koerper.add(g); return g;
    });
    const rumpf = teil(new THREE.CapsuleGeometry(0.2, 0.3, 6, 14), shirt, 0, 0.8, 0);
    rumpf.scale.z = 0.72; koerper.add(rumpf);
    // Stern auf dem Rücken
    const form = new THREE.Shape();
    for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.045 : 0.1, a = Math.PI / 2 + i * Math.PI / 5; i ? form.lineTo(Math.cos(a) * r, Math.sin(a) * r) : form.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
    koerper.add(teil(new THREE.ShapeGeometry(form), stern, 0, 0.84, 0.148));
    const arme = [-1, 1].map(s => {
      const g = new THREE.Group(); g.position.set(s * 0.25, 0.98, 0);
      g.add(teil(new THREE.CapsuleGeometry(0.075, 0.1, 4, 10), shirt, 0, -0.05, 0));
      g.add(teil(new THREE.CapsuleGeometry(0.055, 0.26, 4, 10), haut, 0, -0.22, 0));
      g.rotation.z = s * 0.12; koerper.add(g); return g;
    });
    koerper.add(teil(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 10), haut, 0, 1.08, 0));
    koerper.add(teil(new THREE.SphereGeometry(0.2, 24, 18), haut, 0, 1.27, 0));
    for (const s of [-1, 1]) koerper.add(teil(new THREE.SphereGeometry(0.045, 10, 8), haut, s * 0.2, 1.26, 0.01));
    koerper.add(teil(new THREE.SphereGeometry(0.215, 24, 18, 0, Math.PI * 2, 0, 1.45), haare, 0, 1.28, 0));
    koerper.add(teil(new THREE.SphereGeometry(0.212, 24, 18, Math.PI * 0.15, Math.PI * 0.7, 0, 2.3), haare, 0, 1.28, 0));
    schatten(gruppe);

    const schild = new THREE.Mesh(new THREE.SphereGeometry(0.95, 32, 20),
      new THREE.MeshStandardMaterial({ color: 0x14b8a6, transparent: true, opacity: 0.22, roughness: 0.1, depthWrite: false }));
    schild.position.y = 0.75;
    const magnet = new THREE.Mesh(new THREE.TorusGeometry(1, 0.03, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0xe23b6b, transparent: true, opacity: 0.5 }));
    magnet.rotation.x = Math.PI / 2; magnet.position.y = 0.1;
    gruppe.add(schild, magnet);
    return { gruppe, koerper, beine, arme, mats, schild, magnet };
  }

  // ---------- Gegenstände ----------
  vorlage(art) {
    if (this.vorlagen[art]) return this.vorlagen[art];
    let g = new THREE.Group();
    if (art === 'kaktus') {
      const mat = std(0x3d9b4c, 0.55, 0, { flatShading: true });
      const stamm = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.58, 6, 12), mat); stamm.position.y = 0.46; g.add(stamm);
      for (const [s, hy, lang] of [[-1, 0.42, 0.22], [1, 0.55, 0.18]]) {
        const quer = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.14, 4, 10), mat);
        quer.rotation.z = Math.PI / 2; quer.position.set(s * 0.22, hy, 0);
        const hoch = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, lang, 4, 10), mat);
        hoch.position.set(s * 0.3, hy + lang / 2 + 0.02, 0);
        g.add(quer, hoch);
      }
      const bl = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8), std(0xff6fae, 0.5)); bl.position.y = 0.93; g.add(bl);
      // Stacheln
      const stacheln = new THREE.InstancedMesh(new THREE.ConeGeometry(0.012, 0.07, 4), std(0xf2f0d0, 0.6), 26);
      const hilf = new THREE.Object3D();
      for (let i = 0; i < 26; i++) {
        const a = i * 2.4, y = 0.15 + (i / 26) * 0.65;
        hilf.position.set(Math.cos(a) * 0.18, y, Math.sin(a) * 0.18);
        hilf.lookAt(Math.cos(a) * 2, y, Math.sin(a) * 2); hilf.rotateX(Math.PI / 2); hilf.updateMatrix();
        stacheln.setMatrixAt(i, hilf.matrix);
      }
      g.add(stacheln);
    } else if (art === 'fass') {
      const punkte = [];
      for (let i = 0; i <= 12; i++) { const y = -0.5 + i / 12; punkte.push(new THREE.Vector2(0.3 + 0.06 * Math.cos(y * Math.PI), y)); }
      const innen = new THREE.Group();
      innen.add(new THREE.Mesh(new THREE.LatheGeometry(punkte, 28), std(0xffffff, 0.75, 0, { map: TEX.holz() })));
      const reifen = std(0x50555e, 0.35, 0.85);
      for (const y of [-0.38, 0.38]) {
        const t = new THREE.Mesh(new THREE.TorusGeometry(0.335, 0.022, 8, 32), reifen);
        t.rotation.x = Math.PI / 2; t.position.y = y; innen.add(t);
      }
      for (const y of [-0.5, 0.5]) {
        const d = new THREE.Mesh(new THREE.CircleGeometry(0.3, 24), std(0x7a4a22, 0.85));
        d.rotation.x = y > 0 ? -Math.PI / 2 : Math.PI / 2; d.position.y = y; innen.add(d);
      }
      innen.rotation.z = Math.PI / 2; // liegt quer auf dem Band
      const roll = new THREE.Group(); roll.add(innen); roll.position.y = 0.36;
      g.add(roll); g.userData.roll = roll;
    } else if (art === 'pfuetze') {
      const rand = new THREE.Mesh(new THREE.CircleGeometry(1, 40), std(0x6e4a2c, 0.95));
      const wasser = new THREE.Mesh(new THREE.CircleGeometry(0.82, 40), std(0x4a3a2a, 0.05, 0.3));
      for (const [m, y] of [[rand, 0.004], [wasser, 0.007]]) { m.rotation.x = -Math.PI / 2; m.position.y = y; m.scale.set(1.1, 0.75, 1); g.add(m); }
      const welle = new THREE.Mesh(new THREE.RingGeometry(0.15, 0.18, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }));
      welle.rotation.x = -Math.PI / 2; welle.position.set(0.3, 0.009, 0.1); g.add(welle); g.userData.welle = welle;
      g.traverse(o => { if (o.isMesh) o.receiveShadow = true; });
      this.vorlagen[art] = g; return g;
    } else if (art === 'muenze') {
      const gold = std(0xffc53d, 0.3, 0.55, { emissive: 0x6a4200 });
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 32), gold); m.rotation.x = Math.PI / 2;
      const rand = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 8, 32), gold);
      const dreh = new THREE.Group(); dreh.add(m, rand); g.add(dreh); g.userData.dreh = dreh;
    } else if (art === 'geschenk') {
      const dreh = new THREE.Group();
      dreh.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.44, 0.5), std(0xff4f7b, 0.5)));
      const deckel = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.1, 0.55), std(0xff4f7b, 0.5)); deckel.position.y = 0.25; dreh.add(deckel);
      const band = std(0xffd23f, 0.35, 0.3);
      for (const [w, d] of [[0.1, 0.57], [0.57, 0.1]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, 0.56, d), band); b.position.y = 0.03; dreh.add(b); }
      for (const s of [-1, 1]) { const sch = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.028, 8, 16), band); sch.position.set(s * 0.08, 0.36, 0); sch.rotation.y = s * 0.5; dreh.add(sch); }
      const glanz = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.leuchten(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      glanz.scale.set(1.4, 1.4, 1);
      g.add(glanz, dreh); g.userData.dreh = dreh;
    }
    schatten(g);
    this.vorlagen[art] = g;
    return g;
  }

  neuesObjekt(d) {
    const v = this.vorlage(d.art), g = v.clone(true);
    // Verweise auf bewegliche Teile im Klon wiederfinden
    const finde = teil => { if (!teil) return undefined; let pfad = [], o = teil; while (o !== v) { pfad.unshift(o.parent.children.indexOf(o)); o = o.parent; } return pfad.reduce((a, i) => a.children[i], g); };
    g.userData = { roll: finde(v.userData.roll), dreh: finde(v.userData.dreh), welle: finde(v.userData.welle) };
    if (d.art === 'geschenk') { // eigene Farbe je Paket
      const mat = std(new THREE.Color(d.farbe), 0.5);
      g.userData.dreh.children.slice(0, 2).forEach(m => { m.material = mat; });
    }
    this.szene.add(g);
    return g;
  }

  // ---------- Pro Bild ----------
  render(s, info) {
    const { weg, uhr, zone, figurAlpha } = info;
    this.bandTex.offset.y = mod(weg * M / 1.2, 1);
    this.grasTex.offset.y = mod(weg * M / 2, 1);
    for (const w of this.wolken) w.position.x = mod(w.position.x + 40 + 0.003, 80) - 40;
    for (const g of this.deko) {
      const z = mod(g.userData.i * 1.77 - weg * M, DEKO_TIEFE) - 4;
      g.position.set(g.userData.x, BODEN_Y, -z);
    }

    // Gegenstände abgleichen
    const gesehen = new Set();
    for (const d of s.dinge) {
      let g = this.objekte.get(d);
      if (!g) { g = this.neuesObjekt(d); this.objekte.set(d, g); }
      gesehen.add(d);
      const h = d.art === 'muenze' || d.art === 'geschenk' ? d.h * M - (d.art === 'geschenk' ? 0.25 : 0) : 0;
      g.position.set(0, h, -d.z * M);
      const u = g.userData;
      if (u.roll) u.roll.rotation.x = -d.dreh;
      if (d.art === 'muenze') u.dreh.rotation.y = uhr * 3 + d.z * 0.01;
      if (d.art === 'geschenk') { u.dreh.rotation.y = uhr * 1.5; u.dreh.position.y = Math.sin(uhr * 4 + d.z) * 0.06; }
      if (u.welle) { const t = mod(uhr * 0.8 + d.z * 0.01, 1); u.welle.scale.setScalar(1 + t * 2.5); u.welle.material.opacity = 0.5 * (1 - t); }
    }
    for (const [d, g] of this.objekte) if (!gesehen.has(d)) { this.szene.remove(g); this.objekte.delete(d); }

    // Sprungzone
    const sichtbar = zone ? (zone.aktiv ? 0.42 + Math.sin(uhr * 18) * 0.12 : 0.16) : 0;
    const farbe = zone?.aktiv ? 0xffd23f : 0x7CFC9A;
    this.zone.material.opacity = sichtbar;
    this.zone.material.color.setHex(farbe);
    if (zone) {
      const tiefe = Math.max(0.1, (zone.fern - zone.nah) * M), mitte = -(zone.nah + zone.fern) / 2 * M;
      this.zone.scale.y = tiefe; this.zone.position.z = mitte;
      for (const l of this.zoneLeisten) { l.scale.z = tiefe; l.position.z = mitte; }
    }
    for (const l of this.zoneLeisten) { l.material.opacity = zone ? Math.min(1, sichtbar * 2.2) : 0; l.material.color.setHex(farbe); }
    this.torMat.opacity = zone ? (zone.aktiv ? 0.95 : 0.55) : 0;
    this.torMat.color.setHex(farbe);
    if (zone) this.tor.position.z = -(zone.nah + zone.fern) / 2 * M;

    this.figurAnimieren(s, info, uhr, figurAlpha);
    this.renderer.render(this.szene, this.kamera);
  }

  figurAnimieren(s, info, uhr, alpha) {
    const f = this.figur, p = s.spieler;
    f.mats.forEach(m => { m.opacity = alpha; m.depthWrite = alpha > 0.95; });
    f.gruppe.position.y = p.y * M;
    f.gruppe.visible = !(p.unverwundbar > 0 && Math.floor(p.unverwundbar * 10) % 2 === 0);
    const laeuft = p.amBoden && info.zustand === 'spiel';
    const ph = laeuft ? Math.sin(p.lauf / 30) : 0;
    f.koerper.position.y = laeuft ? Math.abs(Math.cos(p.lauf / 30)) * 0.04 : 0;
    if (p.amBoden) {
      f.beine[0].rotation.x = ph * 0.75; f.beine[1].rotation.x = -ph * 0.75;
      f.arme[0].rotation.x = -ph * 0.8; f.arme[1].rotation.x = ph * 0.8;
      f.arme[0].rotation.z = -0.12; f.arme[1].rotation.z = 0.12;
    } else {
      f.beine[0].rotation.x = 0.6; f.beine[1].rotation.x = -0.25;
      f.arme[0].rotation.x = Math.PI * 0.85; f.arme[1].rotation.x = Math.PI * 0.85;
      f.arme[0].rotation.z = -0.35; f.arme[1].rotation.z = 0.35;
    }
    f.schild.visible = !!s.effekte.schild;
    f.schild.scale.setScalar(1 + Math.sin(uhr * 6) * 0.03);
    f.magnet.visible = !!s.effekte.magnet;
    f.magnet.scale.setScalar(1 + mod(uhr, 1) * 0.6);
    f.magnet.material.opacity = 0.6 * (1 - mod(uhr, 1));
  }
}
