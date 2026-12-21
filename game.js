// =====================================================
//  SPACE ESCAPE 2  -  Projektarbeit
//  Steuerung: WASD / Pfeiltasten = fliegen
//             Leertaste = schießen, Shift = Dash
//             E = Mega-Laser, R = Schild, ESC = Pause, M = Ton
// =====================================================

const canvas = document.getElementById("spiel");
const ctx = canvas.getContext("2d");

// am Handy (Hochformat) wird das Spielfeld höher gemacht, damit es den ganzen Bildschirm füllt
if (window.innerWidth < 700 && window.innerHeight > window.innerWidth * 1.45) {
  canvas.height = Math.min(1200, Math.round(540 * window.innerHeight / window.innerWidth));
  let rahmen = document.getElementById("spiel-rahmen");
  rahmen.style.width = "100vw";
  rahmen.style.aspectRatio = "540 / " + canvas.height;
}

// ältere Browser (z.B. alte iPhones) kennen roundRect nicht, dann normales Rechteck
if (!CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h) { this.rect(x, y, w, h); };
}

const BREITE = canvas.width;
const HOEHE = canvas.height;

// ---------- kleine Hilfsfunktionen ----------

function zufall(min, max) {
  return min + Math.random() * (max - min);
}

function begrenzen(wert, min, max) {
  return Math.max(min, Math.min(max, wert));
}

function zufallsElement(liste) {
  return liste[Math.floor(Math.random() * liste.length)];
}

function abstand(x1, y1, x2, y2) {
  let dx = x1 - x2;
  let dy = y1 - y2;
  return Math.sqrt(dx * dx + dy * dy);
}

// prüft ob sich zwei Rechtecke überschneiden (x und y sind die Mitte)
function ueberschneiden(a, b) {
  return Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2;
}

function $(id) {
  return document.getElementById(id);
}

// ---------- Bilder laden ----------
// Die Bilder stehen in assets.js als Text drin, damit das Spiel auch ohne Server funktioniert.

let bilder = {};
let anzahlGeladen = 0;
const BILD_NAMEN = { roteFlamme: "i1", meteor: "i2", boss: "i3", rakete: "i4", blaueFlamme: "i5", ufo: "i6" };

for (let name in BILD_NAMEN) {
  let bild = new Image();
  bild.onload = function () {
    bilder[name] = randAbschneiden(bild);
    anzahlGeladen++;
    if (anzahlGeladen === 6) {
      neuesSpiel(); // damit die Listen (Partikel usw.) schon fürs Menü da sind
      zumMenue();
      requestAnimationFrame(spielSchleife);
    }
  };
  bild.src = IMG_DATA[BILD_NAMEN[name]];
}

// schneidet den leeren (durchsichtigen) Rand vom Bild ab
function randAbschneiden(bild) {
  let c = document.createElement("canvas");
  c.width = bild.width;
  c.height = bild.height;
  let g = c.getContext("2d");
  g.drawImage(bild, 0, 0);
  let pixel = g.getImageData(0, 0, c.width, c.height).data;

  let links = c.width, rechts = -1, oben = c.height, unten = -1;
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      let alpha = pixel[(y * c.width + x) * 4 + 3];
      if (alpha > 20) {
        if (x < links) links = x;
        if (x > rechts) rechts = x;
        if (y < oben) oben = y;
        if (y > unten) unten = y;
      }
    }
  }
  if (rechts < 0) return c; // Bild ist komplett leer, dann einfach so lassen

  let neu = document.createElement("canvas");
  neu.width = rechts - links + 1;
  neu.height = unten - oben + 1;
  neu.getContext("2d").drawImage(c, links, oben, neu.width, neu.height, 0, 0, neu.width, neu.height);
  return neu;
}

function bildBreite(bild, hoehe) {
  return hoehe * bild.width / bild.height;
}

// zeichnet ein Bild mit der Höhe "hoehe". ankerY 0.5 = Mitte, 1 = unten
function zeichneBild(bild, x, y, hoehe, drehung = 0, streckX = 1, streckY = 1, ankerY = 0.5, alpha = 1, leuchten = 0, leuchtFarbe = "white") {
  let breite = bildBreite(bild, hoehe);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(drehung);
  ctx.scale(streckX, streckY);
  ctx.globalAlpha = alpha;
  if (leuchten > 0) {
    ctx.shadowColor = leuchtFarbe;
    ctx.shadowBlur = leuchten;
  }
  ctx.drawImage(bild, -breite / 2, -hoehe * ankerY, breite, hoehe);
  ctx.restore();
}

// Flammen-Animation: die Flamme flackert (wird schmaler/breiter, höher/kleiner) und glüht
function zeichneFlamme(bild, x, y, hoehe, zeit, drehung, farbe) {
  let streckX = 1 + Math.sin(zeit * 17) * 0.06 + Math.sin(zeit * 29) * 0.03;
  let streckY = 1 + Math.sin(zeit * 11 + 1) * 0.1 + Math.sin(zeit * 23) * 0.04;
  // Fußpunkt der Flamme ausrechnen, damit die Flamme nur oben flackert
  let fussX = x - Math.sin(drehung) * hoehe * 0.35;
  let fussY = y + Math.cos(drehung) * hoehe * 0.35;
  zeichneBild(bild, fussX, fussY, hoehe, drehung, streckX, streckY, 0.85, 1, 18, farbe);
  // nochmal heller drüber malen = Glühen
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  zeichneBild(bild, fussX, fussY, hoehe * 1.08, drehung, streckX * 1.1, streckY, 0.85, 0.18 + Math.random() * 0.12);
  ctx.restore();
}

// ---------- Töne ----------
// Die Töne werden mit WebAudio erzeugt, dafür braucht man keine Sounddateien

let audio = null;
let tonAus = false;

// verzoegerung = wie viele Sekunden später der Ton kommt (braucht die Musik)
function piep(startFrequenz, endFrequenz, dauer, art = "square", lautstaerke = 0.04, verzoegerung = 0) {
  if (tonAus) return;
  try {
    if (audio === null) audio = new AudioContext();
    let oszillator = audio.createOscillator();
    let lautstaerkeRegler = audio.createGain();
    let jetzt = audio.currentTime + verzoegerung;
    oszillator.type = art;
    oszillator.frequency.setValueAtTime(startFrequenz, jetzt);
    oszillator.frequency.exponentialRampToValueAtTime(endFrequenz, jetzt + dauer);
    lautstaerkeRegler.gain.setValueAtTime(lautstaerke, jetzt);
    lautstaerkeRegler.gain.exponentialRampToValueAtTime(0.0001, jetzt + dauer);
    oszillator.connect(lautstaerkeRegler);
    lautstaerkeRegler.connect(audio.destination);
    oszillator.start(jetzt);
    oszillator.stop(jetzt + dauer);
  } catch (fehler) {}
}

// Explosion = Rauschen, das leiser wird
function explosionsSound(gross) {
  if (tonAus) return;
  try {
    if (audio === null) audio = new AudioContext();
    let dauer = gross ? 0.9 : 0.35;
    let anzahl = audio.sampleRate * dauer;
    let puffer = audio.createBuffer(1, anzahl, audio.sampleRate);
    let daten = puffer.getChannelData(0);
    for (let i = 0; i < anzahl; i++) {
      daten[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / anzahl, 2);
    }
    let quelle = audio.createBufferSource();
    let filter = audio.createBiquadFilter();
    let regler = audio.createGain();
    filter.type = "lowpass";
    filter.frequency.value = gross ? 600 : 1200;
    regler.gain.value = gross ? 0.5 : 0.22;
    quelle.buffer = puffer;
    quelle.connect(filter);
    filter.connect(regler);
    regler.connect(audio.destination);
    quelle.start();
  } catch (fehler) {}
}

const schildSound = new Audio("shield.mp3");
schildSound.volume = 0.6;

// ---------- Hintergrundmusik ----------
// 4 Takte mit je 16 Schritten: Bass + Arpeggio (die Töne vom Akkord nacheinander)
// Akkorde: Am - F - C - G
const MUSIK_AKKORDE = [
  [110, 130.8, 164.8],
  [87.3, 110, 130.8],
  [130.8, 164.8, 196],
  [98, 123.5, 146.8],
];
const BASS_SCHRITTE = [0, 3, 6, 8, 11, 14];
let musik = { schritt: 0, naechste: 0 };

function musikUpdate() {
  if (tonAus || audio === null || zustand !== "spielen" || pausiert) {
    if (audio !== null) musik.naechste = audio.currentTime + 0.05;
    return;
  }
  let schrittDauer = boss ? 0.105 : 0.135; // beim Boss wird die Musik schneller
  // Töne immer ein kleines Stück im Voraus planen, damit es nicht ruckelt
  while (musik.naechste < audio.currentTime + 0.12) {
    let verzoegerung = Math.max(0, musik.naechste - audio.currentTime);
    let takt = Math.floor(musik.schritt / 16) % 4;
    let imTakt = musik.schritt % 16;
    let akkord = MUSIK_AKKORDE[takt];

    if (BASS_SCHRITTE.includes(imTakt)) {
      piep(akkord[0], akkord[0] * 0.98, schrittDauer * 2.2, "triangle", 0.09, verzoegerung);
    }
    if (imTakt % 2 === 0) {
      let ton = akkord[(imTakt / 2) % 3] * 4;
      piep(ton, ton, schrittDauer * 1.4, "square", boss ? 0.012 : 0.008, verzoegerung);
    }
    // ab Welle 3 kommt noch ein Schlag dazu
    if (welle >= 3 && imTakt % 4 === 0) {
      piep(160, 40, 0.12, "sine", 0.12, verzoegerung);
    }

    musik.schritt++;
    musik.naechste += schrittDauer;
  }
}

// ---------- Sektoren ----------
// alle 4 Wellen (nach jedem Boss) fliegt man in einen neuen Sektor mit eigenen Farben und eigenem Boss

const SEKTOREN = [
  { name: "ORION-NEBEL",    grund: "#05060f", nebel: ["rgba(120,40,200,0.13)", "rgba(0,160,200,0.10)", "rgba(220,30,80,0.08)"],  boss: "SCHLANGENDRACHE", bossFilter: "none",                farbe: "#18ffff" },
  { name: "ROTER RIESE",    grund: "#0f0506", nebel: ["rgba(230,60,20,0.16)",  "rgba(255,150,0,0.09)", "rgba(180,0,60,0.12)"],  boss: "FEUERDRACHE",     bossFilter: "hue-rotate(170deg) saturate(1.6)", farbe: "#ff6d00" },
  { name: "SMARAGD-WOLKE",  grund: "#030c08", nebel: ["rgba(0,200,120,0.13)",  "rgba(120,255,0,0.07)", "rgba(0,120,160,0.10)"],  boss: "GIFTDRACHE",      bossFilter: "hue-rotate(-60deg) saturate(1.5)", farbe: "#69f0ae" },
  { name: "SCHWARZES LOCH", grund: "#010103", nebel: ["rgba(90,0,160,0.18)",   "rgba(255,255,255,0.04)", "rgba(60,0,90,0.14)"], boss: "SCHATTENDRACHE",  bossFilter: "grayscale(0.6) brightness(0.8) hue-rotate(80deg)", farbe: "#b388ff" },
];

function sektorNummer() {
  return Math.floor((welle - 1) / 4);
}

function aktuellerSektor() {
  return SEKTOREN[sektorNummer() % SEKTOREN.length];
}

// ---------- Einstellungen ----------

const SCHWIERIGKEITEN = {
  easy:   { name: "LEICHT", spawn: 1.3,  tempo: 0.8,  schaden: 0.7, schilde: 3, feuer: 0.6,  bossLeben: 0.75, staubBonus: 1 },
  medium: { name: "MITTEL", spawn: 1.0,  tempo: 1.0,  schaden: 1.0, schilde: 2, feuer: 1.0,  bossLeben: 1.0,  staubBonus: 1.25 },
  hard:   { name: "SCHWER", spawn: 0.72, tempo: 1.25, schaden: 1.3, schilde: 1, feuer: 1.45, bossLeben: 1.4,  staubBonus: 1.6 },
};

const WELLEN_DAUER = 25;   // Sekunden pro Welle
const UFO_TELLER = 0.34;   // der obere Teil vom UFO-Bild ist die Untertasse, der Rest ist der Strahl

const FARBEN = {
  rot: ["#ff1744", "#ff5252", "#ff9100", "#b0003a"],
  blau: ["#00e5ff", "#18ffff", "#ffea00", "#2979ff"],
  meteor: ["#ff6d00", "#ffab00", "#ff3d00", "#ffd180"],
  abgas: ["#64ffda", "#1de9b6", "#ffffff", "#00bfa5"],
  boss: ["#18ffff", "#00e5ff", "#ffffff", "#84ffff"],
  panzer: ["#90a4ae", "#cfd8dc", "#607d8b", "#ffffff"],
  staub: ["#ffea00", "#fff59d", "#ffffff"],
};

const POWERUPS = {
  dauerfeuer: { symbol: "🔥", farbe: "#ff9100", dauer: 8,  name: "DAUERFEUER" },
  raketen:    { symbol: "🎯", farbe: "#ff4081", dauer: 9,  name: "ZIELSUCH-RAKETEN" },
  zeitlupe:   { symbol: "⏳", farbe: "#b388ff", dauer: 6,  name: "ZEITLUPE" },
  drohne:     { symbol: "🛸", farbe: "#69f0ae", dauer: 14, name: "KAMPFDROHNE" },
  bombe:      { symbol: "💣", farbe: "#ffea00", dauer: 0,  name: "BOMBE" },
};

// ---------- Shop ----------

const UPGRADES = [
  { id: "panzer",    name: "🛡️ Panzerung",       text: "+15 maximale Lebenspunkte",        max: 5, preis: 60 },
  { id: "feuerrate", name: "🔫 Feuerrate",        text: "Schießt 8 % schneller",            max: 5, preis: 70 },
  { id: "kuehlung",  name: "❄️ Kühlung",          text: "Waffe wird langsamer heiß",        max: 4, preis: 60 },
  { id: "schild",    name: "🔮 Schildgenerator",  text: "Schild hält 1,5 Sekunden länger",  max: 4, preis: 80 },
  { id: "magnet",    name: "🧲 Magnet",           text: "Zieht Items von weiter weg an",    max: 3, preis: 50 },
  { id: "energie",   name: "⚡ Energiekern",      text: "Mega-Laser lädt 25 % schneller",   max: 3, preis: 90 },
];

const SKINS = [
  { id: "standard",   name: "Standard",   preis: 0,   filter: "none" },
  { id: "gold",       name: "Gold",       preis: 150, filter: "sepia(1) saturate(3) hue-rotate(-10deg) brightness(1.1)" },
  { id: "neon",       name: "Neon",       preis: 250, filter: "hue-rotate(160deg) saturate(2)" },
  { id: "schatten",   name: "Schatten",   preis: 400, filter: "grayscale(1) brightness(0.6) contrast(1.5)" },
  { id: "regenbogen", name: "Regenbogen", preis: 800, filter: "regenbogen" },
];

// ---------- Missionen ----------
// "einmalig" heißt: muss in EINER Runde geschafft werden

const MISSIONS_VORLAGEN = [
  { art: "abschuesse", text: "Zerstöre ZIEL Gegner",               ziele: [50, 150, 400],      belohnung: [40, 100, 250] },
  { art: "boss",       text: "Besiege ZIEL Boss(e)",               ziele: [1, 3, 6],           belohnung: [60, 150, 300] },
  { art: "blau",       text: "Sammle ZIEL blaue Flammen",          ziele: [8, 25, 60],         belohnung: [40, 90, 200] },
  { art: "knapp",      text: "Weiche ZIEL mal knapp aus",          ziele: [10, 35, 90],        belohnung: [50, 110, 240] },
  { art: "welle",      text: "Erreiche Welle ZIEL",                ziele: [4, 8, 12],          belohnung: [50, 120, 300], einmalig: true },
  { art: "punkte",     text: "Schaffe ZIEL Punkte in einer Runde", ziele: [3000, 10000, 25000], belohnung: [50, 120, 300], einmalig: true },
  { art: "powerup",    text: "Sammle ZIEL Power-Ups",              ziele: [5, 15, 40],         belohnung: [40, 100, 220] },
  { art: "dash",       text: "Benutze ZIEL mal den Dash",          ziele: [20, 60, 150],       belohnung: [30, 80, 180] },
];

// ---------- Speicherstand ----------

let speicher = {
  sternenstaub: 0,
  upgrades: { panzer: 0, feuerrate: 0, kuehlung: 0, schild: 0, magnet: 0, energie: 0 },
  skins: ["standard"],
  skin: "standard",
  missionen: [],
  missionenGeschafft: 0,
  highscore: { easy: 0, medium: 0, hard: 0 },
  tutorialFertig: false,
  tonAus: false,
  statistik: { runden: 0, abschuesse: 0, bosse: 0, sekunden: 0 },
};

function speicherLaden() {
  let text = null;
  try { text = localStorage.getItem("spaceEscape2_speicher"); } catch (fehler) {} // manche Browser verbieten Speichern
  if (!text) return;
  try {
    let alt = JSON.parse(text);
    // so bleiben neue Sachen erhalten, falls im alten Speicherstand etwas fehlt
    speicher.sternenstaub = Math.round(alt.sternenstaub || 0);
    speicher.upgrades = Object.assign(speicher.upgrades, alt.upgrades);
    speicher.skins = alt.skins || ["standard"];
    speicher.skin = alt.skin || "standard";
    speicher.missionen = alt.missionen || [];
    speicher.missionenGeschafft = alt.missionenGeschafft || 0;
    speicher.highscore = Object.assign(speicher.highscore, alt.highscore);
    speicher.tutorialFertig = alt.tutorialFertig === true;
    speicher.tonAus = alt.tonAus === true;
    speicher.statistik = Object.assign(speicher.statistik, alt.statistik);
    tonAus = speicher.tonAus;
  } catch (fehler) {
    console.log("Speicherstand kaputt, fange neu an");
  }
}

function speichern() {
  try { localStorage.setItem("spaceEscape2_speicher", JSON.stringify(speicher)); } catch (fehler) {}
}

speicherLaden();
missionenAuffuellen();

function tonUmschalten() {
  tonAus = !tonAus;
  speicher.tonAus = tonAus;
  speichern();
  tonKnoepfeAnzeigen();
  if (!tonAus) piep(600, 900, 0.1, "sine", 0.05);
}

function tonKnoepfeAnzeigen() {
  for (let knopf of document.querySelectorAll(".ton-knopf")) {
    knopf.textContent = tonAus ? "🔇 Ton aus" : "🔊 Ton an";
  }
}
for (let knopf of document.querySelectorAll(".ton-knopf")) {
  knopf.addEventListener("click", tonUmschalten);
}
tonKnoepfeAnzeigen();

// ---------- Tastatur ----------

let tasten = {};

window.addEventListener("keydown", function (e) {
  let taste = e.key.toLowerCase();
  if (taste === " " || taste.startsWith("arrow")) e.preventDefault();
  tasten[taste] = true;
  if (e.repeat) return; // gedrückt halten soll nicht dauernd Pause an/aus machen

  if (taste === "escape" || taste === "p") pauseUmschalten();
  if (taste === "r") schildAktivieren();
  if (taste === "e") megaLaser();
  if (taste === "shift") dash();
  if (taste === "m") tonUmschalten();
});

// wenn das Fenster den Fokus verliert, kommt kein "keyup" mehr -> sonst fliegt die Rakete alleine weiter
window.addEventListener("blur", function () {
  tasten = {};
});

window.addEventListener("keyup", function (e) {
  tasten[e.key.toLowerCase()] = false;
});

// wenn man den Tab wechselt, pausiert das Spiel automatisch
document.addEventListener("visibilitychange", function () {
  if (document.hidden && zustand === "spielen" && !pausiert) pauseUmschalten();
});

// ---------- Controller ----------
// Linker Stick / Steuerkreuz = fliegen, A oder RT = schießen, B oder LB = Dash,
// X = Schild, Y = Mega-Laser, Start = Pause

let pad = { x: 0, y: 0, schuss: false, vorher: [] };

function controllerLesen() {
  pad.x = 0;
  pad.y = 0;
  pad.schuss = false;
  if (!navigator.getGamepads) return;
  let gp = null;
  for (let g of navigator.getGamepads()) {
    if (g) { gp = g; break; }
  }
  if (!gp) return;

  let gedrueckt = function (nr) { return gp.buttons[nr] && gp.buttons[nr].pressed; };
  let stickX = gp.axes[0] || 0, stickY = gp.axes[1] || 0;
  if (Math.abs(stickX) > 0.25) pad.x = stickX;
  if (Math.abs(stickY) > 0.25) pad.y = stickY;
  if (gedrueckt(14)) pad.x = -1;
  if (gedrueckt(15)) pad.x = 1;
  if (gedrueckt(12)) pad.y = -1;
  if (gedrueckt(13)) pad.y = 1;
  pad.schuss = gedrueckt(0) || gedrueckt(7);

  // nur beim Runterdrücken auslösen, nicht dauernd
  let neu = function (nr) { return gedrueckt(nr) && !pad.vorher[nr]; };
  if (neu(1) || neu(4)) dash();
  if (neu(2)) schildAktivieren();
  if (neu(3)) megaLaser();
  if (neu(9)) pauseUmschalten();
  if (neu(0) && pausiert) pauseUmschalten();
  pad.vorher = gp.buttons.map(function (b) { return b.pressed; });
}

function schiesstGerade() {
  return tasten[" "] || pad.schuss;
}

// ---------- Handy-Steuerung ----------
// Finger irgendwo hinlegen und ziehen = Rakete fliegt mit, solange der Finger drauf ist wird geschossen

let finger = { aktiv: false, id: null, x: 0, y: 0, startX: 0, startY: 0, raketeX: 0, raketeY: 0 };

// rechnet die Bildschirm-Position vom Finger in Spielfeld-Pixel um (das Canvas ist ja skaliert)
function fingerPosition(beruehrung) {
  let rahmen = canvas.getBoundingClientRect();
  return {
    x: (beruehrung.clientX - rahmen.left) / rahmen.width * BREITE,
    y: (beruehrung.clientY - rahmen.top) / rahmen.height * HOEHE,
  };
}

function fingerFestmachen() {
  finger.startX = finger.x;
  finger.startY = finger.y;
  finger.raketeX = spieler.x;
  finger.raketeY = spieler.y;
}

canvas.addEventListener("touchstart", function (e) {
  e.preventDefault();
  document.body.classList.add("handy");
  if (zustand !== "spielen" || pausiert || finger.aktiv) return;
  let beruehrung = e.changedTouches[0];
  let pos = fingerPosition(beruehrung);
  finger.aktiv = true;
  finger.id = beruehrung.identifier;
  finger.x = pos.x;
  finger.y = pos.y;
  fingerFestmachen();
  tasten[" "] = true; // automatisch schießen
  if (audio) audio.resume();
}, { passive: false });

canvas.addEventListener("touchmove", function (e) {
  e.preventDefault();
  for (let beruehrung of e.changedTouches) {
    if (beruehrung.identifier !== finger.id) continue;
    let pos = fingerPosition(beruehrung);
    finger.x = pos.x;
    finger.y = pos.y;
    // wenn man über den Rand hinaus zieht, Bezug nachziehen, damit man nicht erst zurück muss
    let zielX = finger.raketeX + (finger.x - finger.startX) * 1.4;
    let zielY = finger.raketeY + (finger.y - finger.startY) * 1.4;
    if (zielX < 0 || zielX > BREITE || zielY < HOEHE * 0.3 || zielY > HOEHE) {
      finger.raketeX = begrenzen(zielX, 0, BREITE) - (finger.x - finger.startX) * 1.4;
      finger.raketeY = begrenzen(zielY, HOEHE * 0.3, HOEHE) - (finger.y - finger.startY) * 1.4;
    }
  }
}, { passive: false });

function fingerLos(e) {
  for (let beruehrung of e.changedTouches) {
    if (beruehrung.identifier === finger.id) {
      finger.aktiv = false;
      finger.id = null;
      tasten[" "] = false;
    }
  }
}
canvas.addEventListener("touchend", fingerLos);
canvas.addEventListener("touchcancel", fingerLos);

// Knöpfe auf dem Bildschirm (nur am Handy sichtbar)
function knopfVerbinden(id, funktion) {
  $(id).addEventListener("touchstart", function (e) {
    e.preventDefault();
    e.stopPropagation();
    funktion();
  }, { passive: false });
  $(id).addEventListener("click", funktion); // falls doch jemand mit der Maus klickt
}
knopfVerbinden("knopf-dash", dash);
knopfVerbinden("knopf-schild", schildAktivieren);
knopfVerbinden("knopf-laser", megaLaser);
knopfVerbinden("knopf-pause", function () {
  finger.aktiv = false;
  tasten[" "] = false;
  pauseUmschalten();
});

// Handy erkennen
if ("ontouchstart" in window || navigator.maxTouchPoints > 0) {
  document.body.classList.add("handy");
}

// ---------- Spielzustand ----------

let zustand = "menue";   // menue, spielen, explodiert, gameover
let pausiert = false;
let schwierigkeit = "medium";
let s = SCHWIERIGKEITEN.medium;

let spieler, gegner, schuesse, feuerbaelle, items, partikel, texte, zielraketen, nachbilder;
let punkte, combo, comboZeit, abschuesse, welle, wellenZeit, spawnZeit, itemZeit;
let wackeln, blitz, mega, banner, boss, bossAnzahl, todesZeit, staubRunde;
let powerups, drohne, ringe, rekordGezeigt;
let rundenZeit = 0;  // wie lange die Runde schon läuft (für die Statistik)
let herzZeit = 0;    // Herzschlag-Ton bei wenig Leben
let zeit = 0;
let zeitEffekt = 0; // kurze Zeitlupe bei großen Explosionen
let tutorial = false; // läuft gerade das Tutorial?
let tut = null;       // Stand vom Tutorial
let warp = 0;       // Hyperraum-Sprung: die Sterne werden zu langen Streifen
let kinoBalken = 0; // schwarze Balken oben und unten, wenn der Boss kommt
let truemmer = [];  // Teile von der Rakete, wenn sie explodiert

function neuesSpiel() {
  let maxLeben = 100 + speicher.upgrades.panzer * 15;
  spieler = {
    x: BREITE / 2, y: HOEHE - 140, vx: 0, vy: 0, hoehe: 96,
    leben: maxLeben, maxLeben: maxLeben,
    hitze: 0, ueberhitzt: 0, schussZeit: 0, energie: 0,
    schild: 0, schildLeben: 0, schildLadungen: s.schilde,
    unverwundbar: 0, dashZeit: 0, dashCooldown: 0,
  };
  gegner = [];
  schuesse = [];
  feuerbaelle = [];
  items = [];
  partikel = [];
  texte = [];
  zielraketen = [];
  nachbilder = [];
  ringe = [];
  rekordGezeigt = false;
  rundenZeit = 0;
  herzZeit = 0;
  punkte = 0;
  combo = 0;
  comboZeit = 0;
  abschuesse = 0;
  welle = 1;
  wellenZeit = 0;
  spawnZeit = 1.2;
  itemZeit = 6;
  wackeln = 0;
  blitz = 0;
  mega = null;
  boss = null;
  bossAnzahl = 0;
  todesZeit = 0;
  staubRunde = 0;
  powerups = { dauerfeuer: 0, raketen: 0, zeitlupe: 0, drohne: 0 };
  drohne = { winkel: 0, schussZeit: 0 };
  banner = { text: "WELLE 1", zeit: 2.2 };
}

function zeigen(id, sichtbar) {
  if (sichtbar) $(id).classList.remove("versteckt");
  else $(id).classList.add("versteckt");
}

function spielStarten(welche) {
  tutorial = false;
  schwierigkeit = welche;
  s = SCHWIERIGKEITEN[welche];
  neuesSpiel();
  zustand = "spielen";
  pausiert = false;
  zeigen("startmenue", false);
  zeigen("pausemenue", false);
  zeigen("gameover", false);
  zeigen("shop", false);
  try {
    if (audio === null) audio = new AudioContext();
    audio.resume();
  } catch (fehler) {}
  musik.schritt = 0;

  // Intro: die Rakete fliegt mit Hyperraum-Sprung von unten rein
  spieler.y = HOEHE + 80;
  spieler.intro = 1.3;
  warp = 1.3;
  truemmer = [];
  piep(150, 900, 1.1, "sawtooth", 0.04);
}

function zumMenue() {
  // wenn man mitten im Spiel aufhört, bekommt man trotzdem den gesammelten Staub
  if (zustand === "spielen" && !tutorial) rundeAuswerten();
  tutorial = false;
  zustand = "menue";
  pausiert = false;
  zeigen("pausemenue", false);
  zeigen("gameover", false);
  zeigen("shop", false);
  zeigen("startmenue", true);
  let besterScore = Math.max(speicher.highscore.easy, speicher.highscore.medium, speicher.highscore.hard);
  $("menue-highscore").textContent = besterScore;
  staubAnzeigen();
  $("menue-missionen").innerHTML = missionenHTML();
  zeigen("tutorial-neu", !speicher.tutorialFertig);
  let st = speicher.statistik;
  $("menue-statistik").textContent = st.runden > 0
    ? "📊 " + st.runden + " Runden · " + st.abschuesse + " Abschüsse · " + st.bosse + " Bosse · " + Math.floor(st.sekunden / 60) + " Min. gespielt"
    : "";
}

function pauseUmschalten() {
  if (zustand !== "spielen") return;
  pausiert = !pausiert;
  zeigen("pausemenue", pausiert);
}

// wird am Ende jeder Runde aufgerufen: Staub gutschreiben, Highscore, Missionen
function rundeAuswerten() {
  missionZaehlen("punkte", Math.floor(punkte));
  missionZaehlen("welle", welle);
  staubRunde = Math.round(staubRunde);
  speicher.sternenstaub += staubRunde;
  speicher.statistik.runden++;
  speicher.statistik.abschuesse += abschuesse;
  speicher.statistik.bosse += bossAnzahl;
  speicher.statistik.sekunden += Math.round(rundenZeit);
  let neuerRekord = false;
  if (Math.floor(punkte) > speicher.highscore[schwierigkeit]) {
    speicher.highscore[schwierigkeit] = Math.floor(punkte);
    neuerRekord = true;
  }
  speichern();
  return neuerRekord;
}

function gameOver() {
  let neuerRekord = rundeAuswerten();
  $("go-punkte").textContent = Math.floor(punkte);
  $("go-welle").textContent = welle;
  $("go-abschuesse").textContent = abschuesse;
  $("go-staub").textContent = staubRunde;
  $("go-highscore").textContent = speicher.highscore[schwierigkeit];
  zeigen("neuer-rekord", neuerRekord);
  $("go-missionen").innerHTML = missionenHTML();
  missionenAuffuellen(); // geschaffte Missionen werden erst jetzt durch neue ersetzt
  zeigen("gameover", true);
  zustand = "gameover";
}

// Knöpfe
let schwierigkeitsKnoepfe = document.querySelectorAll("[data-schwierigkeit]");
for (let knopf of schwierigkeitsKnoepfe) {
  knopf.addEventListener("click", function () {
    spielStarten(knopf.dataset.schwierigkeit);
  });
}
$("nochmal-knopf").addEventListener("click", function () { spielStarten(schwierigkeit); });
$("weiter-knopf").addEventListener("click", pauseUmschalten);
$("shop-oeffnen").addEventListener("click", shopOeffnen);
$("tutorial-knopf").addEventListener("click", tutorialStarten);
$("go-shop").addEventListener("click", shopOeffnen);
$("shop-zurueck").addEventListener("click", zumMenue);
for (let knopf of document.querySelectorAll(".zum-menue")) {
  knopf.addEventListener("click", zumMenue);
}

// ---------- Missionen ----------

function missionenAuffuellen() {
  // fertige Missionen rausnehmen
  speicher.missionen = speicher.missionen.filter(function (m) { return !m.fertig; });

  while (speicher.missionen.length < 3) {
    let stufe = Math.min(2, Math.floor(speicher.missionenGeschafft / 4)); // wird mit der Zeit schwerer
    // nur Arten nehmen, die gerade nicht schon dran sind
    let moeglich = MISSIONS_VORLAGEN.filter(function (v) {
      return !speicher.missionen.some(function (m) { return m.art === v.art; });
    });
    let vorlage = zufallsElement(moeglich);
    speicher.missionen.push({
      art: vorlage.art,
      text: vorlage.text.replace("ZIEL", vorlage.ziele[stufe]),
      ziel: vorlage.ziele[stufe],
      belohnung: vorlage.belohnung[stufe],
      einmalig: vorlage.einmalig === true,
      fortschritt: 0,
      fertig: false,
    });
  }
  speichern();
}

function missionZaehlen(art, menge) {
  if (tutorial) return; // im Tutorial zählen Missionen nicht
  for (let m of speicher.missionen) {
    if (m.art !== art || m.fertig) continue;
    if (m.einmalig) m.fortschritt = Math.max(m.fortschritt, menge);
    else m.fortschritt += menge;

    if (m.fortschritt >= m.ziel) {
      m.fertig = true;
      speicher.sternenstaub += m.belohnung;
      speicher.missionenGeschafft++;
      if (zustand === "spielen") {
        banner = { text: "✅ MISSION GESCHAFFT! +" + m.belohnung + " 💫", zeit: 2.5, farbe: "#69f0ae", klein: true };
        piep(500, 1500, 0.4, "sine", 0.06);
      }
      speichern();
    }
  }
}

function missionenHTML() {
  let html = "";
  for (let m of speicher.missionen) {
    let zeichen = m.fertig ? "✅" : "🎯";
    let stand = Math.min(m.fortschritt, m.ziel);
    html += "<li>" + zeichen + " " + m.text + " (" + stand + "/" + m.ziel + ")";
    html += '<span class="belohnung">💫 ' + m.belohnung + "</span></li>";
  }
  return html;
}

// ---------- Shop ----------

function staubAnzeigen() {
  for (let feld of document.querySelectorAll(".staub-anzeige")) {
    feld.textContent = speicher.sternenstaub;
  }
}

function shopOeffnen() {
  zeigen("startmenue", false);
  zeigen("gameover", false);
  zeigen("shop", true);
  zustand = "menue";
  shopAnzeigen();
}

function shopAnzeigen() {
  staubAnzeigen();
  let html = "<h3>⬆️ Upgrades</h3>";

  for (let up of UPGRADES) {
    let stufe = speicher.upgrades[up.id];
    let kreise = "";
    for (let i = 0; i < up.max; i++) {
      if (i < stufe) kreise += "●";
      else kreise += "○";
    }
    let knopf;
    if (stufe >= up.max) {
      knopf = "<button disabled>MAX</button>";
    } else {
      let preis = up.preis * (stufe + 1);
      let zuTeuer = speicher.sternenstaub < preis ? "disabled" : "";
      knopf = '<button data-upgrade="' + up.id + '" ' + zuTeuer + ">💫 " + preis + "</button>";
    }
    html += '<div class="shop-eintrag"><div class="text"><b>' + up.name + '</b> <span class="stufen">' + kreise + "</span><br><small>" + up.text + "</small></div>" + knopf + "</div>";
  }

  html += "<h3>🎨 Raketen-Skins</h3>";
  let raketenBild = bilder.rakete.toDataURL();
  for (let skin of SKINS) {
    let bildStil;
    if (skin.filter === "regenbogen") bildStil = 'class="skin-bild regenbogen"';
    else bildStil = 'class="skin-bild" style="filter:' + skin.filter + '"';

    let knopf;
    if (speicher.skin === skin.id) knopf = "<button disabled>AUSGEWÄHLT</button>";
    else if (speicher.skins.includes(skin.id)) knopf = '<button data-skin="' + skin.id + '">WÄHLEN</button>';
    else {
      let zuTeuer = speicher.sternenstaub < skin.preis ? "disabled" : "";
      knopf = '<button data-skin="' + skin.id + '" ' + zuTeuer + ">💫 " + skin.preis + "</button>";
    }
    html += '<div class="shop-eintrag"><img src="' + raketenBild + '" ' + bildStil + '><div class="text"><b>' + skin.name + "</b></div>" + knopf + "</div>";
  }

  $("shop-liste").innerHTML = html;
}

$("shop-liste").addEventListener("click", function (e) {
  let knopf = e.target.closest("button");
  if (!knopf || knopf.disabled) return;

  if (knopf.dataset.upgrade) {
    let up = UPGRADES.find(function (u) { return u.id === knopf.dataset.upgrade; });
    let preis = up.preis * (speicher.upgrades[up.id] + 1);
    if (speicher.sternenstaub >= preis && speicher.upgrades[up.id] < up.max) {
      speicher.sternenstaub -= preis;
      speicher.upgrades[up.id]++;
      piep(600, 1200, 0.15, "sine", 0.06);
    }
  }

  if (knopf.dataset.skin) {
    let skin = SKINS.find(function (sk) { return sk.id === knopf.dataset.skin; });
    if (speicher.skins.includes(skin.id)) {
      speicher.skin = skin.id;
    } else if (speicher.sternenstaub >= skin.preis) {
      speicher.sternenstaub -= skin.preis;
      speicher.skins.push(skin.id);
      speicher.skin = skin.id;
      piep(600, 1200, 0.15, "sine", 0.06);
    }
  }

  speichern();
  shopAnzeigen();
});

function raketenFilter() {
  let skin = SKINS.find(function (sk) { return sk.id === speicher.skin; });
  if (!skin) return "none";
  if (skin.filter === "regenbogen") return "hue-rotate(" + Math.floor(zeit * 150) % 360 + "deg) saturate(2)";
  return skin.filter;
}

// ---------- Partikel und Texte ----------

// macht "anzahl" kleine Leuchtpunkte. richtung + streuung sind optional (sonst in alle Richtungen)
function partikelErzeugen(x, y, anzahl, farben, minTempo, maxTempo, minLeben, maxLeben, richtung, streuung, schwerkraft = 60, groesse = 4) {
  if (partikel.length > 1400) return; // sonst ruckelt es auf schwachen Handys
  for (let i = 0; i < anzahl; i++) {
    let winkel;
    if (richtung === undefined) winkel = zufall(0, Math.PI * 2);
    else winkel = richtung + zufall(-streuung, streuung);
    let tempo = zufall(minTempo, maxTempo);
    let leben = zufall(minLeben, maxLeben);
    partikel.push({
      x: x, y: y,
      vx: Math.cos(winkel) * tempo,
      vy: Math.sin(winkel) * tempo,
      leben: leben, maxLeben: leben,
      groesse: zufall(groesse * 0.5, groesse * 1.25),
      farbe: zufallsElement(farben),
      schwerkraft: schwerkraft,
    });
  }
}

// Druckwelle = Ring der schnell größer wird und verblasst
function ringErzeugen(x, y, groesse, farbe) {
  ringe.push({ x: x, y: y, groesse: groesse, farbe: farbe, zeit: 0 });
}

function textAnzeigen(x, y, text, farbe = "white") {
  texte.push({ x: x, y: y, text: text, farbe: farbe, zeit: 1 });
}

// ---------- Hitboxen ----------

function spielerBox() {
  return { x: spieler.x, y: spieler.y + 4, w: bildBreite(bilder.rakete, spieler.hoehe) * 0.5, h: spieler.hoehe * 0.72 };
}

function gegnerBox(g) {
  if (g.art === "boss") return { x: g.x, y: g.y - g.h * 0.2, w: g.w * 0.7, h: g.h * 0.42 };
  if (g.art === "ufo") return { x: g.x, y: g.y, w: g.w * 0.85, h: g.teller * 0.6 };
  if (g.art === "jaeger") return { x: g.x, y: g.y, w: g.w * 0.8, h: g.h * 0.8 };
  return { x: g.x, y: g.y, w: g.w * 0.62, h: g.h * 0.62 };
}

// ---------- Gegner erzeugen ----------

function gegnerErzeugen(art) {
  let tempo = s.tempo * (1 + Math.min(welle * 0.06, 0.6));
  let g;

  if (art === "meteor") {
    let groesse = zufall(42, 78);
    let gross = groesse > 62;
    let vonLinks = Math.random() < 0.5;
    g = {
      art: art, h: groesse, w: groesse, y: -groesse,
      x: vonLinks ? zufall(0, BREITE * 0.6) : zufall(BREITE * 0.4, BREITE),
      vx: (vonLinks ? 1 : -1) * zufall(40, 120) * tempo,
      vy: zufall(140, 210) * tempo,
      leben: (gross ? 4 : 2) + Math.floor(welle / 3), schaden: gross ? 26 : 16, punkte: gross ? 30 : 15, gross: gross,
    };
  }

  if (art === "roteFlamme") {
    let h = zufall(48, 60);
    g = { art: art, h: h, w: bildBreite(bilder.roteFlamme, h), x: zufall(30, BREITE - 30), y: -h, vx: 0, vy: zufall(210, 280) * tempo, leben: 1 + Math.floor(welle / 4), schaden: 14, punkte: 10 };
  }

  if (art === "ufo") {
    let w = 120;
    let h = w * bilder.ufo.height / bilder.ufo.width;
    g = {
      art: art, w: w, h: h, teller: h * UFO_TELLER,
      x: zufall(80, BREITE - 80), y: -40, zielY: zufall(90, 210), vx: 0, vy: 0,
      leben: 7 + Math.floor(welle / 2), maxLeben: 7 + Math.floor(welle / 2), schaden: 20, punkte: 70,
      strahl: 0, strahlZeit: zufall(1.5, 2.5), schussZeit: 1.5, lebensdauer: 16, phase: zufall(0, 6),
    };
  }

  if (art === "jaeger") {
    let w = 58;
    let h = w * bilder.ufo.height * UFO_TELLER / bilder.ufo.width;
    g = {
      art: art, w: w, h: h, x: zufall(50, BREITE - 50), y: -30, zielY: zufall(110, 230), vx: 0, vy: 0,
      leben: 3 + Math.floor(welle / 4), schaden: 18, punkte: 45, modus: "zielen", modusZeit: 1.6,
    };
    if (!spieler.jaegerHinweis) {
      spieler.jaegerHinweis = true;
      banner = { text: "NEU: JÄGER! DIE STÜRZEN SICH AUF DICH", zeit: 2.4, farbe: "#ff5252", klein: true };
    }
  }

  if (art === "boss") {
    let h = 240;
    let leben = Math.round(70 * s.bossLeben * (1 + bossAnzahl * 0.35));
    g = {
      art: art, w: bildBreite(bilder.boss, h), h: h, x: BREITE / 2, y: -h, zielY: 190, vx: 0, vy: 0,
      leben: leben, maxLeben: leben, schaden: 32, punkte: 600 + bossAnzahl * 300,
      angriffZeit: 2, angriff: 0,
    };
    boss = g;
    kinoBalken = 2.8;
    banner = { text: "⚠ BOSS: " + aktuellerSektor().boss + " ⚠", zeit: 2.6, farbe: aktuellerSektor().farbe, klein: true };
    piep(110, 55, 1.2, "sawtooth", 0.08);
  }

  g.zeit = zufall(0, 10);
  g.aufblitzen = 0;
  gegner.push(g);
  return g;
}

function kometStarten() {
  let g = gegnerErzeugen("meteor");
  let vonLinks = Math.random() < 0.5;
  g.komet = true;
  g.h = 46;
  g.w = 46;
  g.leben = 3;
  g.schaden = 22;
  g.punkte = 40;
  g.x = vonLinks ? -90 : BREITE + 90;
  g.y = begrenzen(spieler.y + zufall(-60, 60), HOEHE * 0.35, HOEHE - 60); // ungefähr auf Höhe vom Spieler
  g.zielTempo = (vonLinks ? 1 : -1) * 560 * s.tempo;
  g.vx = vonLinks ? 1 : -1; // steht erst still, damit man die Warnung sieht
  g.vy = 0;
  g.warnung = 1;
}

function feuerballSchiessen(x, y, winkel, tempo = 230) {
  feuerbaelle.push({ x: x, y: y, vx: Math.cos(winkel) * tempo * s.tempo, vy: Math.sin(winkel) * tempo * s.tempo, h: 26, zeit: zufall(0, 9) });
}

function winkelZumSpieler(x, y) {
  return Math.atan2(spieler.y - y, spieler.x - x);
}

function comboPlus() {
  combo++;
  comboZeit = 3;
  if (combo === 10 || combo === 25 || combo === 50 || combo === 100) {
    let texte = { 10: "DOPPEL-SCHUSS!", 25: "DREIFACH-SCHUSS!", 50: "COMBO 50! WAHNSINN!", 100: "COMBO 100!! LEGENDE!" };
    banner = { text: "🔥 " + texte[combo], zeit: 1.6, farbe: "#ffea00", klein: true };
    ringErzeugen(spieler.x, spieler.y, 160, "#ffea00");
    piep(700, 1400, 0.2, "square", 0.04);
    piep(1050, 2100, 0.2, "square", 0.035, 0.1);
  }
}

function multiplikator() {
  return Math.min(5, 1 + Math.floor(combo / 8));
}

function gegnerZerstoeren(g, vomSpieler = true) {
  let index = gegner.indexOf(g);
  if (index === -1) return;
  gegner.splice(index, 1);

  let istBoss = g.art === "boss";
  let farben = FARBEN.meteor;
  if (istBoss) farben = FARBEN.boss;
  if (g.art === "roteFlamme" || g.art === "jaeger") farben = FARBEN.rot;
  partikelErzeugen(g.x, g.y, istBoss ? 140 : (g.art === "ufo" ? 50 : 24), farben, 40, istBoss ? 420 : 240, 0.3, istBoss ? 1.6 : 0.8);
  explosionsSound(istBoss || g.art === "ufo");
  wackeln = Math.max(wackeln, istBoss ? 0.6 : 0.12);
  if (istBoss) {
    ringErzeugen(g.x, g.y, 420, aktuellerSektor().farbe);
    ringErzeugen(g.x, g.y, 260, "white");
    zeitEffekt = 0.8;
  } else if (g.art === "ufo" || g.gross) {
    ringErzeugen(g.x, g.y, g.art === "ufo" ? 130 : 80, farben[0]);
  }
  if (!vomSpieler) return;

  comboPlus();
  abschuesse++;
  missionZaehlen("abschuesse", 1);
  tutEreignis("abschuss");

  let mal = multiplikator();
  let gewonnen = g.punkte * mal;
  punkte += gewonnen;
  spieler.energie = Math.min(100, spieler.energie + (istBoss ? 100 : 5) * (1 + speicher.upgrades.energie * 0.25));
  let text = "+" + gewonnen;
  if (mal > 1) text += " ×" + mal;
  textAnzeigen(g.x, g.y, text, mal > 1 ? "#ffea00" : "white");

  itemsFallenLassen(g);

  if (istBoss) {
    boss = null;
    bossAnzahl++;
    // die Welle lief während dem Boss weiter -> kurz warten, damit man "BESIEGT" lesen kann
    wellenZeit = Math.min(wellenZeit, WELLEN_DAUER - 3);
    blitz = 0.5;
    missionZaehlen("boss", 1);
    spieler.leben = Math.min(spieler.maxLeben, spieler.leben + 35);
    spieler.schildLadungen = Math.min(3, spieler.schildLadungen + 1);
    banner = { text: aktuellerSektor().boss + " BESIEGT! +" + gewonnen, zeit: 2.6, farbe: "#ffea00", klein: true };
  }
}

function gegnerTreffen(g, schaden) {
  if (g.gepanzert) {
    // Schuss prallt ab, nur Mega-Laser und Bombe schaffen den
    partikelErzeugen(g.x, g.y + g.h * 0.3, 5, FARBEN.panzer, 60, 180, 0.1, 0.3);
    piep(1800, 1200, 0.05, "triangle", 0.015);
    if (!spieler.panzerHinweis) {
      spieler.panzerHinweis = true;
      banner = { text: "GEPANZERT! AUSWEICHEN!", zeit: 2, farbe: "#cfd8dc", klein: true };
    }
    return;
  }
  g.leben -= schaden;
  g.aufblitzen = 0.08;
  if (g.leben <= 0) {
    gegnerZerstoeren(g);
    // große Meteore zerbrechen in 2 kleine Stücke
    if (g.art === "meteor" && g.gross && !g.komet) {
      for (let seite = -1; seite <= 1; seite += 2) {
        let stueck = gegnerErzeugen("meteor");
        stueck.x = g.x + seite * 14;
        stueck.y = g.y;
        stueck.h = 32;
        stueck.w = 32;
        stueck.gross = false;
        stueck.leben = 1;
        stueck.schaden = 10;
        stueck.punkte = 8;
        stueck.vx = seite * zufall(110, 170) * s.tempo;
        stueck.vy = Math.max(60, g.vy * 0.8);
      }
    }
  }
  else piep(300, 200, 0.04, "square", 0.015);
}

// ---------- Items (Sternenstaub, blaue Flammen, Power-Ups) ----------

function itemErzeugen(art, x, y, powerup) {
  let item = { art: art, x: x, y: y, vx: 0, vy: 80, zeit: zufall(0, 9), powerup: powerup };
  if (art === "staub") {
    // Staub fliegt erst ein bisschen auseinander
    let winkel = zufall(0, Math.PI * 2);
    item.vx = Math.cos(winkel) * zufall(60, 180);
    item.vy = Math.sin(winkel) * zufall(60, 180);
  }
  items.push(item);
}

function zufallsPowerup() {
  return zufallsElement(Object.keys(POWERUPS));
}

function itemsFallenLassen(g) {
  let staub = 1;
  let powerupChance = 0.04;
  let blauChance = 0;
  if (g.art === "meteor" && g.gross) { staub = 2; powerupChance = 0.08; blauChance = 0.25; }
  if (g.art === "ufo") { staub = 6; powerupChance = 0.5; blauChance = 0.6; }
  if (g.art === "jaeger") { staub = 3; powerupChance = 0.12; blauChance = 0.2; }
  if (g.art === "boss") { staub = 25; powerupChance = 1; blauChance = 1; }

  for (let i = 0; i < staub; i++) itemErzeugen("staub", g.x, g.y);
  if (Math.random() < blauChance) itemErzeugen("blau", g.x + zufall(-20, 20), g.y);
  if (Math.random() < powerupChance) itemErzeugen("powerup", g.x + zufall(-20, 20), g.y, zufallsPowerup());
  if (g.art === "boss") itemErzeugen("powerup", g.x + 40, g.y, zufallsPowerup());
}

function itemEinsammeln(item) {
  if (item.art === "staub") {
    let wert = Math.round(1 * s.staubBonus * 10) / 10;
    staubRunde = Math.round((staubRunde + wert) * 10) / 10;
    piep(1400, 1800, 0.05, "sine", 0.02);
  }

  if (item.art === "blau") {
    spieler.leben = Math.min(spieler.maxLeben, spieler.leben + 12);
    spieler.energie = Math.min(100, spieler.energie + 30);
    let text = "+12 ♥  +30 ⚡";
    if (Math.random() < 0.2 && spieler.schildLadungen < 3) {
      spieler.schildLadungen++;
      text += "  +🛡";
    }
    textAnzeigen(spieler.x, spieler.y - 60, text, "#18ffff");
    partikelErzeugen(spieler.x, spieler.y, 20, FARBEN.blau, 60, 200, 0.3, 0.6);
    piep(600, 1400, 0.18, "sine", 0.06);
    punkte += 20;
    missionZaehlen("blau", 1);
    tutEreignis("blau");
  }

  if (item.art === "powerup") {
    let pu = POWERUPS[item.powerup];
    missionZaehlen("powerup", 1);
    textAnzeigen(spieler.x, spieler.y - 70, pu.symbol + " " + pu.name + "!", pu.farbe);
    partikelErzeugen(spieler.x, spieler.y, 30, [pu.farbe, "white"], 80, 260, 0.3, 0.7);
    piep(400, 1600, 0.3, "triangle", 0.07);

    if (item.powerup === "bombe") {
      bombeZuenden();
    } else {
      powerups[item.powerup] = pu.dauer;
    }
  }
}

function bombeZuenden() {
  blitz = 0.4;
  ringErzeugen(spieler.x, spieler.y, 700, "#ffea00");
  wackeln = 0.5;
  explosionsSound(true);
  let liste = gegner.slice(); // Kopie, weil beim Zerstören aus der Liste gelöscht wird
  for (let g of liste) {
    if (g.art === "boss") gegnerTreffen(g, Math.ceil(g.maxLeben * 0.1));
    else gegnerZerstoeren(g);
  }
  feuerbaelle = [];
}

// ---------- Spieler-Aktionen ----------

function schildAktivieren() {
  if (zustand !== "spielen" || pausiert) return;
  if (spieler.schild > 0 || spieler.schildLadungen <= 0) return;
  spieler.schildLadungen--;
  spieler.schild = 6 + speicher.upgrades.schild * 1.5;
  spieler.schildLeben = 60;
  tutEreignis("schild");
  if (!tonAus) {
    schildSound.currentTime = 0;
    schildSound.play().catch(function () {});
  }
}

function megaLaser() {
  if (zustand !== "spielen" || pausiert || spieler.energie < 100) return;
  spieler.energie = 0;
  mega = { x: spieler.x, zeit: 0.6 };
  let getroffen = 0;
  wackeln = 0.35;
  piep(1200, 60, 0.7, "sawtooth", 0.07);

  let liste = gegner.slice();
  for (let g of liste) {
    let imStrahl = Math.abs(g.x - spieler.x) < 45 + g.w / 2 && g.y < spieler.y;
    if (!imStrahl) continue;
    getroffen++;
    if (g.art === "boss") gegnerTreffen(g, Math.ceil(g.maxLeben * 0.2));
    else gegnerZerstoeren(g);
  }
  if (tutorial && getroffen > 0) tutEreignis("laser");
  if (tutorial && getroffen === 0) {
    spieler.energie = 100;
    banner = { text: "DANEBEN! STELL DICH GENAU DRUNTER", zeit: 1.6, farbe: "#ffd180", klein: true };
  }
  feuerbaelle = feuerbaelle.filter(function (f) {
    return Math.abs(f.x - spieler.x) > 50 || f.y > spieler.y;
  });
}

function dash() {
  if (zustand !== "spielen" || pausiert || spieler.dashCooldown > 0) return;
  let rx = 0, ry = 0;
  if (tasten["arrowleft"] || tasten["a"]) rx = -1;
  if (tasten["arrowright"] || tasten["d"]) rx = 1;
  if (tasten["arrowup"] || tasten["w"]) ry = -1;
  if (tasten["arrowdown"] || tasten["s"]) ry = 1;
  if (pad.x !== 0 || pad.y !== 0) { rx = pad.x; ry = pad.y; }
  // am Handy gibt es keine Pfeiltasten, dann in die Richtung, in die man gerade fliegt
  if (rx === 0 && ry === 0 && Math.abs(spieler.vx) + Math.abs(spieler.vy) > 60) {
    rx = spieler.vx;
    ry = spieler.vy;
  }
  if (rx === 0 && ry === 0) ry = -1; // ohne Richtung nach vorne
  let laenge = Math.sqrt(rx * rx + ry * ry);
  spieler.vx = rx / laenge * 1300;
  spieler.vy = ry / laenge * 1300;
  spieler.dashZeit = 0.17;
  spieler.dashCooldown = 1.1;
  spieler.unverwundbar = Math.max(spieler.unverwundbar, 0.25);
  missionZaehlen("dash", 1);
  tutEreignis("dash");
  piep(300, 900, 0.15, "triangle", 0.05);
}

function schiessen() {
  let stufe = 1;
  if (combo >= 10) stufe = 2;
  if (combo >= 25) stufe = 3;
  let oben = spieler.y - spieler.hoehe * 0.45;

  if (stufe === 1) schuesse.push({ x: spieler.x, y: oben, vx: 0 });
  if (stufe >= 2) {
    schuesse.push({ x: spieler.x - 9, y: oben + 6, vx: 0 });
    schuesse.push({ x: spieler.x + 9, y: oben + 6, vx: 0 });
  }
  if (stufe === 3) {
    schuesse.push({ x: spieler.x - 12, y: oben + 10, vx: -120 });
    schuesse.push({ x: spieler.x + 12, y: oben + 10, vx: 120 });
  }

  // bei Dauerfeuer wird die Waffe nicht heiß
  if (powerups.dauerfeuer <= 0) {
    spieler.hitze += 4.2 * (1 - speicher.upgrades.kuehlung * 0.12);
    if (spieler.hitze >= 100) {
      spieler.hitze = 100;
      spieler.ueberhitzt = 1.8;
      piep(200, 80, 0.4, "sawtooth", 0.05);
    }
  }
  piep(900 + stufe * 120, 420, 0.07, "square", 0.022);
}

function schadenNehmen(schaden) {
  if (spieler.unverwundbar > 0 || zustand !== "spielen") return;

  if (spieler.schild > 0) {
    spieler.schildLeben -= schaden;
    partikelErzeugen(spieler.x, spieler.y, 14, ["#b388ff", "#7fe8ff", "white"], 60, 200, 0.2, 0.5);
    piep(500, 900, 0.1, "sine", 0.05);
    if (spieler.schildLeben <= 0) spieler.schild = 0;
    spieler.unverwundbar = 0.25;
    return;
  }

  spieler.leben -= schaden * s.schaden;
  if (tutorial && spieler.leben < 20) spieler.leben = 20; // im Tutorial kann man nicht sterben
  spieler.unverwundbar = 0.7;
  wackeln = 0.25;
  if (combo >= 5) textAnzeigen(spieler.x, spieler.y - 60, "COMBO WEG", "#ff5252");
  combo = 0;
  piep(220, 60, 0.25, "sawtooth", 0.06);

  if (spieler.leben <= 0) {
    spieler.leben = 0;
    zustand = "explodiert";
    todesZeit = 1.6;
    partikelErzeugen(spieler.x, spieler.y, 120, ["#ff5722", "#ff9800", "#ffeb3b", "white"].concat(FARBEN.abgas), 60, 380, 0.6, 1.5);
    explosionsSound(true);
    wackeln = 0.6;
    ringErzeugen(spieler.x, spieler.y, 300, "#ff9800");
    zeitEffekt = 1;

    // die Rakete zerbricht in 6 Teile (jedes Teil ist ein Streifen vom Bild)
    truemmer = [];
    for (let k = 0; k < 6; k++) {
      truemmer.push({
        x: spieler.x, y: spieler.y - spieler.hoehe / 2 + (k + 0.5) * spieler.hoehe / 6,
        vx: zufall(-220, 220), vy: zufall(-260, 60),
        drehung: 0, drehTempo: zufall(-8, 8), teil: k,
      });
    }
  }
}

// ---------- Tutorial ----------
// Man bekommt eine Aufgabe nach der anderen. Erst wenn eine geschafft ist, kommt die nächste.

const TUTORIAL_SCHRITTE = [
  { art: "fliegen",  titel: "FLIEGEN",      ziel: 900,
    pc: "Fliege mit WASD oder den Pfeiltasten herum",
    handy: "Leg den Finger aufs Spielfeld und zieh ihn herum" },
  { art: "abschuss", titel: "SCHIESSEN",    ziel: 3,
    pc: "Halte die LEERTASTE gedrückt und schieß 3 Meteore ab",
    handy: "Solange dein Finger drauf ist, schießt du. Schieß 3 Meteore ab!",
    tipp: "Achte auf die HITZE unten rechts, sonst macht die Waffe Pause!" },
  { art: "dash",     titel: "DASH",         ziel: 2, knopf: "knopf-dash", pfeil: "dash",
    pc: "Drück SHIFT, um blitzschnell auszuweichen (2 mal)",
    handy: "Tipp auf 💨, um blitzschnell auszuweichen (2 mal)" },
  { art: "schild",   titel: "SCHILD",       ziel: 1, knopf: "knopf-schild", pfeil: "schild",
    pc: "Achtung, Flammen! Drück R für dein Schild",
    handy: "Achtung, Flammen! Tipp auf 🛡️ für dein Schild" },
  { art: "blau",     titel: "BLAUE FLAMME", ziel: 1,
    pc: "Sammle die blaue Flamme ein. Sie gibt Leben und Energie",
    handy: "Sammle die blaue Flamme ein. Sie gibt Leben und Energie" },
  { art: "laser",    titel: "MEGA-LASER",   ziel: 1, knopf: "knopf-laser", pfeil: "laser",
    pc: "Dein Laser ist voll! Stell dich unter die Meteore und drück E",
    handy: "Dein Laser ist voll! Stell dich unter die Meteore und tipp auf ⚡" },
];

function tutAktuell() {
  return TUTORIAL_SCHRITTE[tut.schritt];
}

function tutorialStarten() {
  spielStarten("easy");
  tutorial = true;
  tut = { schritt: 0, wert: 0, zeit: 0, geschafft: 0, spawnZeit: 1, ende: 0 };
  spieler.schildLadungen = 3;
  banner = { text: "🎓 TUTORIAL", zeit: 2, farbe: "#64ffda" };
}

// wird aufgerufen, wenn der Spieler etwas macht (Dash, Schild, Abschuss ...)
function tutEreignis(art) {
  if (!tutorial || tut.geschafft > 0 || tut.ende > 0) return;
  if (tutAktuell().art === art) tut.wert++;
}

// bereitet den nächsten Schritt vor (Gegner oder Items hinstellen)
function schrittVorbereiten() {
  let schritt = tutAktuell();
  if (schritt.art === "schild") {
    // falls man vorher schon alle Schilde verbraucht hat oder das Schild noch an ist
    spieler.schildLadungen = Math.max(1, spieler.schildLadungen);
    spieler.schild = 0;
  }
  if (schritt.art === "blau") {
    itemErzeugen("blau", begrenzen(spieler.x, 60, BREITE - 60), 60);
  }
  if (schritt.art === "laser") {
    spieler.energie = 100;
    for (let k = 0; k < 3; k++) {
      let m = gegnerErzeugen("meteor");
      m.x = BREITE / 2;
      m.y = 250 + k * 60; // unter dem Aufgaben-Kasten, damit man sie sieht
      m.vx = 0;
      m.vy = 15;
      m.gross = false;
      m.leben = 99; // mit normalen Schüssen dauert das ewig, also lieber den Laser nehmen
    }
  }
}

function schrittGeschafft() {
  tut.geschafft = 1.4;
  textAnzeigen(spieler.x, spieler.y - 70, "✓ GESCHAFFT!", "#69f0ae");
  partikelErzeugen(spieler.x, spieler.y, 40, ["#69f0ae", "#b9f6ca", "white"], 80, 280, 0.4, 0.9);
  ringErzeugen(spieler.x, spieler.y, 120, "#69f0ae");
  piep(600, 900, 0.12, "sine", 0.06);
  piep(900, 1350, 0.18, "sine", 0.06, 0.12);
}

function tutorialFertig() {
  tut.ende = 3.5;
  let text = "🎉 TUTORIAL GESCHAFFT!";
  if (!speicher.tutorialFertig) {
    speicher.tutorialFertig = true;
    speicher.sternenstaub += 50;
    speichern();
    text += " +50 💫";
  }
  banner = { text: text, zeit: 3.3, farbe: "#69f0ae", klein: true };
  blitz = 0.3;
  ringErzeugen(spieler.x, spieler.y, 500, "#69f0ae");
  partikelErzeugen(spieler.x, spieler.y, 100, ["#69f0ae", "#ffea00", "#18ffff", "white"], 100, 420, 0.6, 1.4);
  // kleine Siegesmelodie
  let toene = [523, 659, 784, 1047];
  for (let k = 0; k < toene.length; k++) {
    piep(toene[k], toene[k], 0.22, "square", 0.04, k * 0.13);
  }
}

function tutorialUpdate(dt) {
  if (spieler.intro > 0) return; // erst wenn die Rakete reingeflogen ist

  if (tut.ende > 0) {
    tut.ende -= dt;
    if (tut.ende <= 0) zumMenue();
    return;
  }

  // nach "GESCHAFFT" kurz warten, dann kommt der nächste Schritt
  if (tut.geschafft > 0) {
    tut.geschafft -= dt;
    if (tut.geschafft <= 0) {
      tut.schritt++;
      tut.wert = 0;
      tut.zeit = 0;
      tut.spawnZeit = 0.5;
      if (tut.schritt >= TUTORIAL_SCHRITTE.length) tutorialFertig();
      else schrittVorbereiten();
    }
    return;
  }

  tut.zeit += dt;
  let schritt = tutAktuell();

  if (schritt.art === "fliegen") {
    tut.wert += (Math.abs(spieler.vx) + Math.abs(spieler.vy)) * dt;
  }

  tut.spawnZeit -= dt;
  if (schritt.art === "abschuss" && tut.spawnZeit <= 0 && gegner.length < 2) {
    let m = gegnerErzeugen("meteor");
    m.x = zufall(80, BREITE - 80);
    m.vx = 0;
    m.vy = 75;
    m.gross = false;
    m.leben = 3;
    tut.spawnZeit = 1.2;
  }
  if (schritt.art === "schild" && tut.spawnZeit <= 0) {
    let f = gegnerErzeugen("roteFlamme");
    f.x = begrenzen(spieler.x + zufall(-50, 50), 30, BREITE - 30);
    tut.spawnZeit = 0.6;
  }
  // blaue Flamme verpasst? Dann kommt eine neue
  if (schritt.art === "blau" && !items.some(function (i) { return i.art === "blau"; })) {
    itemErzeugen("blau", begrenzen(spieler.x, 60, BREITE - 60), 60);
  }

  if (tut.wert >= schritt.ziel) schrittGeschafft();
}

// teilt einen langen Text in mehrere Zeilen auf
function textUmbrechen(text, maxBreite) {
  let woerter = text.split(" ");
  let zeilen = [];
  let zeile = "";
  for (let wort of woerter) {
    let probe = zeile === "" ? wort : zeile + " " + wort;
    if (ctx.measureText(probe).width > maxBreite && zeile !== "") {
      zeilen.push(zeile);
      zeile = wort;
    } else {
      zeile = probe;
    }
  }
  zeilen.push(zeile);
  return zeilen;
}

// Pfeil der hin und her hüpft. richtung -1 = zeigt nach links, 1 = nach rechts
function pfeilZeichnen(x, y, richtung) {
  let hupf = Math.sin(zeit * 8) * 6;
  ctx.save();
  ctx.translate(x - richtung * hupf, y);
  ctx.scale(richtung, 1);
  ctx.fillStyle = "#ffea00";
  ctx.shadowColor = "#ffea00";
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.moveTo(14, 0);
  ctx.lineTo(-4, -11);
  ctx.lineTo(-4, -4);
  ctx.lineTo(-18, -4);
  ctx.lineTo(-18, 4);
  ctx.lineTo(-4, 4);
  ctx.lineTo(-4, 11);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function tutorialZeichnen() {
  if (!tutorial || zustand !== "spielen" || spieler.intro > 0 || tut.ende > 0) return;
  let schritt = tutAktuell();
  let handy = document.body.classList.contains("handy");
  let geschafft = tut.geschafft > 0;

  // die Box rutscht von oben rein
  let reinRutschen = geschafft ? 0 : Math.max(0, 1 - tut.zeit * 4);
  let x = 30, y = 122 - reinRutschen * 40, breite = BREITE - 60, hoehe = 104;

  ctx.save();
  ctx.globalAlpha = 1 - reinRutschen;
  ctx.fillStyle = "rgba(8, 12, 32, 0.85)";
  ctx.strokeStyle = geschafft ? "#69f0ae" : "#64ffda";
  ctx.shadowColor = ctx.strokeStyle;
  ctx.shadowBlur = geschafft ? 24 : 12;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, breite, hoehe, 12);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = "800 12px Segoe UI, sans-serif";
  ctx.fillStyle = "#64ffda";
  ctx.fillText("SCHRITT " + (tut.schritt + 1) + " / " + TUTORIAL_SCHRITTE.length + " · " + schritt.titel, BREITE / 2, y + 22);

  if (geschafft) {
    ctx.font = "900 26px Segoe UI, sans-serif";
    ctx.fillStyle = "#69f0ae";
    ctx.fillText("✓ GESCHAFFT!", BREITE / 2, y + 64);
  } else {
    ctx.font = "800 17px Segoe UI, sans-serif";
    ctx.fillStyle = "white";
    let zeilen = textUmbrechen(handy ? schritt.handy : schritt.pc, breite - 40);
    for (let k = 0; k < zeilen.length; k++) {
      ctx.fillText(zeilen[k], BREITE / 2, y + 48 + k * 22);
    }
  }

  // Fortschritt
  let anteil = begrenzen(tut.wert / schritt.ziel, 0, 1);
  if (geschafft) anteil = 1;
  ctx.fillStyle = "rgba(255,255,255,0.12)";
  ctx.fillRect(x + 20, y + hoehe - 16, breite - 40, 6);
  ctx.fillStyle = "#69f0ae";
  ctx.fillRect(x + 20, y + hoehe - 16, (breite - 40) * anteil, 6);

  if (schritt.tipp && !geschafft) {
    ctx.font = "700 13px Segoe UI, sans-serif";
    ctx.fillStyle = "#ffd180";
    ctx.fillText("💡 " + schritt.tipp, BREITE / 2, y + hoehe + 22);
  }
  ctx.restore();

  // am PC zeigt ein Pfeil auf die passende Leiste (am Handy hüpft der Knopf)
  if (!handy && !geschafft) {
    let unten = HOEHE - 22;
    if (schritt.pfeil === "dash") pfeilZeichnen(16 + 150 + 30, unten - 28, -1);
    if (schritt.pfeil === "schild") pfeilZeichnen(16 + 150 + 30, unten + 5, -1);
    if (schritt.pfeil === "laser") pfeilZeichnen(BREITE - 166 - 30, unten + 5, 1);
  }
}

// ---------- Hintergrund ----------

let sterne = [];
for (let ebene = 0; ebene < 3; ebene++) {
  for (let i = 0; i < 70 - ebene * 15; i++) {
    sterne.push({ x: zufall(0, BREITE), y: zufall(0, HOEHE), ebene: ebene, r: zufall(0.4, 1) + ebene * 0.6, phase: zufall(0, 6) });
  }
}

// die Farbe vom Nebel kommt vom Sektor
let nebel = [
  { x: 120, y: 100, r: 260, tempo: 9 },
  { x: 430, y: 500, r: 300, tempo: 6 },
  { x: 300, y: 900, r: 220, tempo: 12 },
];

// ---------- Update (wird jeden Frame aufgerufen) ----------

function update(dt) {
  zeit += dt;

  // Hintergrund bewegen
  let flugTempo = 0.6;
  if (zustand === "spielen") flugTempo = 1 + Math.min(welle * 0.08, 0.8);
  warp = Math.max(0, warp - dt);
  kinoBalken = Math.max(0, kinoBalken - dt);
  for (let stern of sterne) {
    stern.y += (15 + stern.ebene * 45) * flugTempo * (1 + warp * 30) * dt;
    if (stern.y > HOEHE) {
      stern.y = 0;
      stern.x = zufall(0, BREITE);
    }
  }
  for (let n of nebel) {
    n.y += n.tempo * flugTempo * dt;
    if (n.y - n.r > HOEHE) {
      n.y = -n.r;
      n.x = zufall(0, BREITE);
    }
  }

  partikelBewegen(dt);
  blitz = Math.max(0, blitz - dt);

  for (let t of truemmer) {
    t.x += t.vx * dt;
    t.y += t.vy * dt;
    t.vy += 300 * dt;
    t.drehung += t.drehTempo * dt;
    if (Math.random() < 0.6) partikelErzeugen(t.x, t.y, 1, ["#ff9800", "#ffeb3b", "#616161"], 10, 40, 0.3, 0.6, undefined, 0, -30, 4);
  }

  if (zustand === "explodiert") {
    todesZeit -= dt;
    wackeln = Math.max(0, wackeln - dt);
    if (todesZeit <= 0) gameOver();
    return;
  }
  if (zustand !== "spielen") return;

  // bei Zeitlupe bewegen sich die Gegner langsamer
  let gegnerDt = dt;
  if (powerups.zeitlupe > 0) gegnerDt = dt * 0.4;

  if (tutorial) tutorialUpdate(dt);
  else wellenUpdate(dt);
  spielerUpdate(dt);
  waffenUpdate(dt);
  if (!tutorial) spawnUpdate(dt);
  schuesseUpdate(dt);
  gegnerUpdate(gegnerDt);
  feuerbaelleUpdate(gegnerDt);
  itemsUpdate(dt);

  for (let name in powerups) {
    if (powerups[name] > 0) powerups[name] = Math.max(0, powerups[name] - dt);
  }
  if (mega) {
    mega.zeit -= dt;
    if (mega.zeit <= 0) mega = null;
  }
  if (banner) {
    banner.zeit -= dt;
    if (banner.zeit <= 0) banner = null;
  }
  wackeln = Math.max(0, wackeln - dt);
  punkte += dt * 5;
  rundenZeit += dt;

  // Herzschlag, wenn die Rakete fast kaputt ist
  if (spieler.leben / spieler.maxLeben < 0.25) {
    herzZeit -= dt;
    if (herzZeit <= 0) {
      piep(70, 40, 0.14, "sine", 0.16);
      piep(65, 38, 0.14, "sine", 0.12, 0.18);
      herzZeit = 0.85;
    }
  }

  // neuer Rekord schon während der Runde anzeigen
  let alterRekord = speicher.highscore[schwierigkeit];
  if (!tutorial && !rekordGezeigt && alterRekord > 0 && punkte > alterRekord) {
    rekordGezeigt = true;
    banner = { text: "🏆 NEUER REKORD!", zeit: 2.2, farbe: "#ffea00", klein: true };
    piep(800, 1600, 0.3, "sine", 0.06);
    piep(1200, 2400, 0.3, "sine", 0.05, 0.15);
  }
}

function wellenUpdate(dt) {
  wellenZeit += dt;
  if (wellenZeit >= WELLEN_DAUER && !boss) {
    wellenZeit = 0;
    welle++;
    missionZaehlen("welle", welle);
    missionZaehlen("punkte", Math.floor(punkte));
    if (welle % 4 === 0) gegnerErzeugen("boss");
    else if (welle % 4 === 1) {
      let sektor = aktuellerSektor();
      banner = { text: "SEKTOR " + (sektorNummer() + 1) + ": " + sektor.name, zeit: 3, farbe: sektor.farbe };
      blitz = 0.3;
      warp = 1.8;
      piep(200, 800, 0.8, "sine", 0.07);
    }
    else banner = { text: "WELLE " + welle, zeit: 2 };
  }
}

function spielerUpdate(dt) {
  if (spieler.intro > 0) {
    spieler.intro -= dt;
    spieler.y += (HOEHE - 140 - spieler.y) * Math.min(1, dt * 4);
    spieler.vx = 0;
    spieler.vy = 0;
    partikelErzeugen(spieler.x + zufall(-6, 6), spieler.y + spieler.hoehe * 0.42, 5, FARBEN.abgas, 150, 320, 0.2, 0.5, Math.PI / 2, 0.25, 0, 4);
    return;
  }
  let richtungX = 0, richtungY = 0;
  if (tasten["arrowleft"] || tasten["a"]) richtungX -= 1;
  if (tasten["arrowright"] || tasten["d"]) richtungX += 1;
  if (tasten["arrowup"] || tasten["w"]) richtungY -= 1;
  if (tasten["arrowdown"] || tasten["s"]) richtungY += 1;
  richtungX = begrenzen(richtungX + pad.x, -1, 1);
  richtungY = begrenzen(richtungY + pad.y, -1, 1);

  if (spieler.dashZeit > 0) {
    // während dem Dash fliegt die Rakete einfach weiter und hinterlässt Nachbilder
    spieler.dashZeit -= dt;
    nachbilder.push({ x: spieler.x, y: spieler.y, zeit: 0.3 });
    // Finger neu "festmachen", sonst fliegt die Rakete nach dem Dash wieder zurück
    if (finger.aktiv) fingerFestmachen();
  } else if (finger.aktiv) {
    // Handy: die Rakete wird so verschoben, wie der Finger sich bewegt (etwas verstärkt)
    let zielX = finger.raketeX + (finger.x - finger.startX) * 1.4;
    let zielY = finger.raketeY + (finger.y - finger.startY) * 1.4;
    spieler.vx = begrenzen((zielX - spieler.x) * 12, -900, 900);
    spieler.vy = begrenzen((zielY - spieler.y) * 12, -900, 900);
  } else {
    if (richtungX !== 0) spieler.vx = begrenzen(spieler.vx + richtungX * 2600 * dt, -430, 430);
    else spieler.vx = spieler.vx * Math.pow(0.0005, dt); // abbremsen
    if (richtungY !== 0) spieler.vy = begrenzen(spieler.vy + richtungY * 2200 * dt, -330, 330);
    else spieler.vy = spieler.vy * Math.pow(0.0005, dt);
  }

  let halbeBreite = bildBreite(bilder.rakete, spieler.hoehe) / 2;
  spieler.x = begrenzen(spieler.x + spieler.vx * dt, halbeBreite, BREITE - halbeBreite);
  spieler.y = begrenzen(spieler.y + spieler.vy * dt, HOEHE * 0.3, HOEHE - spieler.hoehe / 2 - 8);

  spieler.unverwundbar = Math.max(0, spieler.unverwundbar - dt);
  spieler.dashCooldown = Math.max(0, spieler.dashCooldown - dt);
  if (spieler.schild > 0) spieler.schild = Math.max(0, spieler.schild - dt);

  for (let i = nachbilder.length - 1; i >= 0; i--) {
    nachbilder[i].zeit -= dt;
    if (nachbilder[i].zeit <= 0) nachbilder.splice(i, 1);
  }

  // Combo geht langsam verloren, wenn man nichts trifft
  if (comboZeit > 0) {
    comboZeit -= dt;
    if (comboZeit <= 0 && combo > 0) {
      combo = Math.max(0, combo - 5);
      if (combo > 0) comboZeit = 1.5;
    }
  }

  // bei wenig Leben qualmt die Rakete
  if (spieler.leben / spieler.maxLeben < 0.35 && Math.random() < 0.5) {
    partikelErzeugen(spieler.x + zufall(-12, 12), spieler.y + zufall(-10, 20), 1, ["#5d4037", "#616161", "#ff6d00"], 10, 40, 0.5, 1.1, -Math.PI / 2, 0.6, -50, 6);
  }

  // Abgasflamme (passt zur türkisen Flamme vom Raketenbild)
  partikelErzeugen(spieler.x + zufall(-4, 4), spieler.y + spieler.hoehe * 0.42, 2, FARBEN.abgas, 80, 160, 0.15, 0.35, Math.PI / 2, 0.3, 0, 3);
}

function waffenUpdate(dt) {
  if (spieler.intro > 0) return; // beim Reinfliegen wird noch nicht geschossen
  // normale Schüsse
  spieler.schussZeit -= dt;
  let schussAbstand = 0.13 * (1 - speicher.upgrades.feuerrate * 0.08);
  if (powerups.dauerfeuer > 0) schussAbstand = schussAbstand * 0.6;

  if (spieler.ueberhitzt > 0) {
    spieler.ueberhitzt -= dt;
    spieler.hitze = Math.max(0, spieler.hitze - 55 * dt);
  } else if (schiesstGerade() && spieler.schussZeit <= 0) {
    schiessen();
    spieler.schussZeit = schussAbstand;
  } else if (!schiesstGerade()) {
    spieler.hitze = Math.max(0, spieler.hitze - 40 * dt);
  }

  // Power-Up: Zielsuch-Raketen
  if (powerups.raketen > 0) {
    spieler.raketenZeit = (spieler.raketenZeit || 0) - dt;
    if (spieler.raketenZeit <= 0) {
      zielraketen.push({ x: spieler.x - 14, y: spieler.y, vx: -180, vy: -250, leben: 3 });
      zielraketen.push({ x: spieler.x + 14, y: spieler.y, vx: 180, vy: -250, leben: 3 });
      spieler.raketenZeit = 0.5;
      piep(700, 300, 0.1, "triangle", 0.025);
    }
  }

  for (let i = zielraketen.length - 1; i >= 0; i--) {
    let r = zielraketen[i];
    r.leben -= dt;

    // nächsten Gegner suchen
    let ziel = null;
    let kleinsterAbstand = 99999;
    for (let g of gegner) {
      if (g.gepanzert) continue; // gepanzerte bringen eh nichts
      let a = abstand(r.x, r.y, g.x, g.y);
      if (a < kleinsterAbstand) {
        kleinsterAbstand = a;
        ziel = g;
      }
    }
    if (ziel) {
      r.vx += (ziel.x - r.x) / kleinsterAbstand * 1500 * dt;
      r.vy += (ziel.y - r.y) / kleinsterAbstand * 1500 * dt;
    } else {
      r.vy -= 800 * dt;
    }
    // immer gleich schnell fliegen
    let tempo = Math.sqrt(r.vx * r.vx + r.vy * r.vy);
    r.vx = r.vx / tempo * 520;
    r.vy = r.vy / tempo * 520;
    r.x += r.vx * dt;
    r.y += r.vy * dt;
    partikelErzeugen(r.x, r.y, 1, ["#ff4081", "#ff80ab", "white"], 10, 40, 0.15, 0.3, undefined, 0, 0, 3);

    let getroffen = false;
    for (let g of gegner) {
      if (ueberschneiden({ x: r.x, y: r.y, w: 8, h: 8 }, gegnerBox(g))) {
        partikelErzeugen(r.x, r.y, 10, ["#ff4081", "white"], 40, 160, 0.2, 0.4);
        gegnerTreffen(g, 2);
        getroffen = true;
        break;
      }
    }
    if (getroffen || r.leben <= 0 || r.y < -40 || r.y > HOEHE + 40) zielraketen.splice(i, 1);
  }

  // Power-Up: Kampfdrohne kreist um die Rakete und schießt mit
  if (powerups.drohne > 0) {
    drohne.winkel += dt * 3;
    drohne.x = spieler.x + Math.cos(drohne.winkel) * 62;
    drohne.y = spieler.y - 10 + Math.sin(drohne.winkel) * 30;
    drohne.schussZeit -= dt;
    if (drohne.schussZeit <= 0 && gegner.length > 0) {
      schuesse.push({ x: drohne.x, y: drohne.y - 10, vx: 0, drohne: true });
      drohne.schussZeit = 0.25;
    }
  }
}

function spawnUpdate(dt) {
  spawnZeit -= dt;
  if (spawnZeit <= 0) {
    let anzahlUfos = gegner.filter(function (g) { return g.art === "ufo"; }).length;
    let maxUfos = Math.min(3, 1 + Math.floor(welle / 3));
    let wurf = Math.random() * 100;

    let anzahlJaeger = gegner.filter(function (g) { return g.art === "jaeger"; }).length;
    if (welle >= 2 && anzahlUfos < maxUfos && wurf < 10 + welle * 1.5) gegnerErzeugen("ufo");
    else if (welle >= 5 && anzahlJaeger < 2 && wurf > 86) gegnerErzeugen("jaeger");
    else if (wurf < 55) {
      let m = gegnerErzeugen("meteor");
      // ab Welle 2 gibt es gepanzerte Meteore, die kann man nicht abschießen
      if (welle >= 2 && Math.random() < Math.min(0.35, 0.12 + welle * 0.025)) {
        m.gepanzert = true;
        m.leben = 9999;
        m.punkte = 50;
      }
    }
    else gegnerErzeugen("roteFlamme");

    spawnZeit = Math.max(0.32, 1.05 - welle * 0.07) * s.spawn * zufall(0.8, 1.2);
    if (boss) spawnZeit = spawnZeit * 2.2; // beim Boss weniger andere Gegner
  }

  // ab Welle 3 kommen Kometen von der Seite (mit Warnung vorher)
  if (welle >= 3) {
    spieler.kometZeit = (spieler.kometZeit || 4) - dt;
    if (spieler.kometZeit <= 0) {
      kometStarten();
      spieler.kometZeit = zufall(2.5, 5.5) * s.spawn;
    }
  }

  // ab und zu fällt einfach so eine blaue Flamme runter
  itemZeit -= dt;
  if (itemZeit <= 0) {
    itemErzeugen("blau", zufall(40, BREITE - 40), -30);
    itemZeit = zufall(8, 13);
  }
}

function schuesseUpdate(dt) {
  for (let i = schuesse.length - 1; i >= 0; i--) {
    let schuss = schuesse[i];
    schuss.x += schuss.vx * dt;
    schuss.y -= 760 * dt;
    if (schuss.y < -20) {
      schuesse.splice(i, 1);
      continue;
    }
    for (let g of gegner) {
      if (ueberschneiden({ x: schuss.x, y: schuss.y, w: 6, h: 16 }, gegnerBox(g))) {
        partikelErzeugen(schuss.x, schuss.y, 4, ["#7fe8ff", "white"], 40, 120, 0.1, 0.25);
        gegnerTreffen(g, 1);
        schuesse.splice(i, 1);
        break;
      }
    }
  }
}

function gegnerUpdate(dt) {
  let sBox = spielerBox();

  for (let i = gegner.length - 1; i >= 0; i--) {
    let g = gegner[i];
    if (!g) continue; // kann passieren, wenn vorher mehrere zerstört wurden
    g.zeit += dt;
    g.aufblitzen = Math.max(0, g.aufblitzen - dt);

    if (g.art === "meteor") {
      if (g.warnung > 0) {
        g.warnung -= dt;
        if (g.warnung > 0) continue;
        g.vx = g.zielTempo;
        piep(400, 150, 0.4, "sawtooth", 0.04);
      }
      g.x += g.vx * dt;
      g.y += g.vy * dt;
      // Feuerschweif hinter dem Meteor
      let hinten = Math.atan2(g.vy, g.vx) + Math.PI;
      if (Math.random() < 0.8) {
        partikelErzeugen(g.x + Math.cos(hinten) * g.w * 0.3, g.y + Math.sin(hinten) * g.h * 0.3, 1, g.gepanzert ? FARBEN.panzer : FARBEN.meteor, 30, 80, 0.25, 0.5, hinten, 0.4, 0);
      }
    }

    if (g.art === "roteFlamme") {
      // fliegt ein bisschen in Richtung Spieler
      if (spieler.x > g.x) g.vx += 80 * dt;
      else g.vx -= 80 * dt;
      g.vx = begrenzen(g.vx, -90 * s.tempo, 90 * s.tempo);
      g.x += g.vx * dt;
      g.y += g.vy * dt;
      if (Math.random() < 0.7) {
        partikelErzeugen(g.x + zufall(-5, 5), g.y - g.h * 0.25, 1, FARBEN.rot, 20, 60, 0.2, 0.45, -Math.PI / 2, 0.5, -40);
      }
    }

    if (g.art === "ufo") {
      ufoUpdate(g, dt);
      if (g.lebensdauer < 0 && g.y < -60) {
        gegner.splice(i, 1);
        continue;
      }
    }

    if (g.art === "boss") bossUpdate(g, dt);
    if (g.art === "jaeger") jaegerUpdate(g, dt);

    // aus dem Bild raus = weg
    if (g.art === "meteor" || g.art === "roteFlamme" || g.art === "jaeger") {
      if (g.y - g.h > HOEHE || g.x < -100 || g.x > BREITE + 100) {
        gegner.splice(i, 1);
        continue;
      }
    }

    let gBox = gegnerBox(g);

    // Zusammenstoß mit dem Spieler
    if (ueberschneiden(sBox, gBox)) {
      schadenNehmen(g.schaden);
      if (g.art === "meteor" || g.art === "roteFlamme" || g.art === "jaeger") gegnerZerstoeren(g, false);
      continue;
    }

    // knapp ausgewichen? Gibt Bonuspunkte
    if ((g.art === "meteor" || g.art === "roteFlamme") && !g.knappGezaehlt) {
      let nahX = Math.abs(gBox.x - sBox.x) < (gBox.w + sBox.w) / 2 + 26;
      let nahY = Math.abs(gBox.y - sBox.y) < (gBox.h + sBox.h) / 2 + 26;
      if (nahX && nahY) g.warNah = true;
      if (g.warNah && gBox.y - gBox.h / 2 > sBox.y + sBox.h / 2) {
        g.knappGezaehlt = true;
        comboPlus();
        let bonus = 25 * multiplikator();
        punkte += bonus;
        textAnzeigen(spieler.x + 40, spieler.y - 30, "KNAPP! +" + bonus, "#ff80ab");
        piep(1000, 1600, 0.08, "sine", 0.03);
        missionZaehlen("knapp", 1);
      }
    }
  }
}

function ufoUpdate(g, dt) {
  g.lebensdauer -= dt;
  let zielY = g.zielY;
  if (g.lebensdauer <= 0) zielY = -200; // nach einer Weile fliegt das UFO wieder weg
  g.y += (zielY - g.y) * Math.min(1, dt * 1.5);
  g.x = begrenzen(g.x + Math.sin(g.zeit * 0.9 + g.phase) * 90 * dt, 60, BREITE - 60);

  // Strahl: 0 = aus, 1 = Warnung (flackert), 2 = an
  g.strahlZeit -= dt;
  if (g.strahlZeit <= 0) {
    g.strahl = (g.strahl + 1) % 3;
    if (g.strahl === 0) g.strahlZeit = zufall(2, 3.2);
    if (g.strahl === 1) g.strahlZeit = 0.7;
    if (g.strahl === 2) {
      g.strahlZeit = 1.7;
      piep(140, 90, 1.5, "triangle", 0.04);
    }
  }

  if (g.strahl === 2 && g.lebensdauer > 0) {
    let strahlOben = g.y + g.teller / 2;
    let strahlHoehe = g.h - g.teller;
    let wieWeitUnten = (spieler.y - strahlOben) / strahlHoehe; // 0 = oben am UFO, 1 = unten
    if (wieWeitUnten > 0 && wieWeitUnten < 1.15) {
      let halbeStrahlBreite = g.w * (0.1 + 0.34 * Math.min(wieWeitUnten, 1)); // der Strahl wird nach unten breiter
      if (Math.abs(spieler.x - g.x) < halbeStrahlBreite) {
        // Traktorstrahl zieht die Rakete in die Mitte
        spieler.x += (g.x - spieler.x) * Math.min(1, dt * 2.2);
        spieler.vx = spieler.vx * 0.9;
        schadenNehmen(9);
      }
    }
  } else if (g.lebensdauer > 0) {
    g.schussZeit -= dt;
    if (g.schussZeit <= 0) {
      feuerballSchiessen(g.x, g.y + g.teller / 2, winkelZumSpieler(g.x, g.y));
      g.schussZeit = zufall(1.6, 2.6) / s.feuer;
    }
  }
}

function jaegerUpdate(g, dt) {
  if (g.modus === "zielen") {
    // runterfliegen und dem Spieler seitlich folgen
    g.y += (g.zielY - g.y) * Math.min(1, dt * 2.5);
    g.x += (spieler.x - g.x) * Math.min(1, dt * 1.2);
    g.modusZeit -= dt;
    if (g.modusZeit <= 0) {
      // Sturzflug direkt auf den Spieler
      let winkel = winkelZumSpieler(g.x, g.y);
      let tempo = 470 * s.tempo;
      g.vx = Math.cos(winkel) * tempo;
      g.vy = Math.sin(winkel) * tempo;
      g.modus = "sturz";
      piep(900, 200, 0.35, "sawtooth", 0.035);
    }
  } else {
    g.x += g.vx * dt;
    g.y += g.vy * dt;
    partikelErzeugen(g.x, g.y, 2, FARBEN.rot, 30, 90, 0.2, 0.45, Math.atan2(-g.vy, -g.vx), 0.4, 0, 4);
  }
}

function bossUpdate(g, dt) {
  g.y += (g.zielY - g.y) * Math.min(1, dt * 0.8);
  g.x = BREITE / 2 + Math.sin(g.zeit * 0.55) * 150;
  if (Math.random() < 0.6) {
    partikelErzeugen(g.x + zufall(-g.w * 0.3, g.w * 0.3), g.y - g.h * 0.25, 1, FARBEN.boss, 20, 60, 0.3, 0.8, undefined, 0, -20);
  }
  if (g.y < 60) return;

  g.angriffZeit -= dt;
  if (g.angriffZeit > 0) return;

  let wenigLeben = g.leben / g.maxLeben < 0.5; // unter 50% wird der Boss wütend
  let mundX = g.x;
  let mundY = g.y - g.h * 0.05;
  g.angriff = (g.angriff + 1) % (wenigLeben ? 4 : 3); // wütend: neuer 4. Angriff

  if (g.angriff === 0) {
    // Fächer aus Feuerbällen
    let anzahl = wenigLeben ? 9 : 7;
    for (let k = 0; k < anzahl; k++) {
      feuerballSchiessen(mundX, mundY, Math.PI / 2 + (k - (anzahl - 1) / 2) * 0.22, 200);
    }
  } else if (g.angriff === 1) {
    // 3 Feuerbälle direkt auf den Spieler
    for (let k = -1; k <= 1; k++) {
      feuerballSchiessen(mundX, mundY, winkelZumSpieler(mundX, mundY) + k * 0.12, 280);
    }
  } else if (g.angriff === 3) {
    // Feuer-Ring in alle Richtungen (mit Lücke, durch die man fliegen kann)
    let luecke = Math.floor(zufall(0, 16));
    for (let k = 0; k < 16; k++) {
      if (k === luecke || k === (luecke + 1) % 16) continue;
      feuerballSchiessen(mundX, mundY, k * Math.PI * 2 / 16, 170);
    }
  } else {
    // ruft 2 rote Flammen
    let f1 = gegnerErzeugen("roteFlamme");
    f1.x = mundX - 60;
    f1.y = mundY;
    let f2 = gegnerErzeugen("roteFlamme");
    f2.x = mundX + 60;
    f2.y = mundY;
  }

  g.angriffZeit = (wenigLeben ? 1.15 : 1.6) / s.feuer;
  piep(260, 120, 0.2, "sawtooth", 0.03);
}

function feuerbaelleUpdate(dt) {
  let sBox = spielerBox();
  for (let i = feuerbaelle.length - 1; i >= 0; i--) {
    let f = feuerbaelle[i];
    f.zeit += dt;
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    if (f.y > HOEHE + 30 || f.y < -40 || f.x < -30 || f.x > BREITE + 30) {
      feuerbaelle.splice(i, 1);
      continue;
    }
    if (ueberschneiden(sBox, { x: f.x, y: f.y, w: 12, h: 14 })) {
      schadenNehmen(11);
      partikelErzeugen(f.x, f.y, 10, FARBEN.rot, 40, 140, 0.2, 0.4);
      feuerbaelle.splice(i, 1);
    }
  }
}

function itemsUpdate(dt) {
  let magnet = 110 + speicher.upgrades.magnet * 40;

  for (let i = items.length - 1; i >= 0; i--) {
    let item = items[i];
    item.zeit += dt;

    if (item.art === "staub") {
      item.vx = item.vx * 0.95;
      item.vy += (70 - item.vy) * dt * 2; // wird langsam zum Runterfallen
    } else {
      item.vy = 80;
      item.vx = Math.sin(item.zeit * 2) * 30; // schwankt hin und her
    }
    item.x += item.vx * dt;
    item.y += item.vy * dt;

    let a = abstand(item.x, item.y, spieler.x, spieler.y);
    let reichweite = magnet;
    if (item.art === "staub") reichweite = magnet + 50;
    if (a < reichweite) {
      item.x += (spieler.x - item.x) * dt * 4;
      item.y += (spieler.y - item.y) * dt * 4;
    }

    if (item.art === "blau" && Math.random() < 0.5) {
      partikelErzeugen(item.x + zufall(-4, 4), item.y - 10, 1, FARBEN.blau, 15, 50, 0.2, 0.5, -Math.PI / 2, 0.5, -30);
    }

    if (a < 40) {
      items.splice(i, 1);
      itemEinsammeln(item);
    } else if (item.y > HOEHE + 40) {
      items.splice(i, 1);
    }
  }
}

function partikelBewegen(dt) {
  for (let i = partikel.length - 1; i >= 0; i--) {
    let p = partikel[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += p.schwerkraft * dt;
    p.vx = p.vx * 0.99;
    p.leben -= dt;
    if (p.leben <= 0) partikel.splice(i, 1);
  }
  for (let i = ringe.length - 1; i >= 0; i--) {
    ringe[i].zeit += dt;
    if (ringe[i].zeit >= 0.5) ringe.splice(i, 1);
  }
  for (let i = texte.length - 1; i >= 0; i--) {
    texte[i].y -= 40 * dt;
    texte[i].zeit -= dt;
    if (texte[i].zeit <= 0) texte.splice(i, 1);
  }
}

// ---------- Zeichnen ----------

function hintergrundZeichnen() {
  let sektor = aktuellerSektor();
  ctx.fillStyle = sektor.grund;
  ctx.fillRect(0, 0, BREITE, HOEHE);

  for (let k = 0; k < nebel.length; k++) {
    let n = nebel[k];
    let verlauf = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, n.r);
    verlauf.addColorStop(0, sektor.nebel[k]);
    verlauf.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = verlauf;
    ctx.fillRect(n.x - n.r, n.y - n.r, n.r * 2, n.r * 2);
  }

  for (let stern of sterne) {
    ctx.globalAlpha = 0.35 + 0.25 * stern.ebene + 0.2 * Math.sin(zeit * 2 + stern.phase);
    if (stern.ebene === 2) ctx.fillStyle = "white";
    else ctx.fillStyle = "#cfe0ff";

    if (warp > 0) {
      // Hyperraum: alle Sterne werden zu langen Streifen
      let laenge = warp * (80 + stern.ebene * 90);
      ctx.fillRect(stern.x, stern.y - laenge, 1 + stern.ebene * 0.6, laenge);
    } else if (stern.ebene === 2 && zustand === "spielen") {
      ctx.fillRect(stern.x, stern.y, 1.4, 6 + welle); // Geschwindigkeits-Streifen
    } else {
      ctx.beginPath();
      ctx.arc(stern.x, stern.y, stern.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function gegnerZeichnen(g) {
  if (g.art === "meteor" && g.warnung > 0) {
    // Warnung am Rand: blinkendes Ausrufezeichen, da kommt gleich ein Komet
    if (Math.sin(g.zeit * 25) > 0) {
      let wx = g.x < 0 ? 26 : BREITE - 26;
      ctx.save();
      ctx.fillStyle = "#ff1744";
      ctx.shadowColor = "#ff1744";
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.moveTo(wx, g.y - 18);
      ctx.lineTo(wx + 17, g.y + 13);
      ctx.lineTo(wx - 17, g.y + 13);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "white";
      ctx.font = "900 18px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("!", wx, g.y + 3);
      ctx.restore();
    }
    return;
  }
  if (g.art === "meteor" && g.gepanzert) {
    // gepanzerter Meteor = grau und metallisch
    let drehung = Math.atan2(g.vy, g.vx) - Math.atan2(1, -1);
    ctx.save();
    ctx.filter = "grayscale(1) brightness(0.7) contrast(1.5)";
    zeichneBild(bilder.meteor, g.x, g.y, g.h * 1.15, drehung, 1, 1, 0.5, 1, 18, "#90a4ae");
    ctx.restore();
  } else if (g.art === "meteor") {
    // das Meteor-Bild fliegt nach unten-links, für andere Richtungen wird es gedreht
    let drehung = Math.atan2(g.vy, g.vx) - Math.atan2(1, -1);
    let pulsieren = 1 + Math.sin(g.zeit * 15) * 0.04;
    zeichneBild(bilder.meteor, g.x, g.y, g.h * 1.15, drehung, pulsieren, pulsieren, 0.5, 1, 20, "#ff6d00");
  }

  if (g.art === "roteFlamme") {
    zeichneFlamme(bilder.roteFlamme, g.x, g.y, g.h, g.zeit, Math.atan2(g.vy, g.vx) - Math.PI / 2, "#ff1744");
  }

  if (g.art === "ufo") {
    let bild = bilder.ufo;
    let oben = g.y - g.teller / 2;

    // Strahl
    if (g.strahl > 0) {
      let alpha;
      if (g.strahl === 1) alpha = Math.sin(g.zeit * 40) > 0 ? 0.35 : 0.08;
      else alpha = 0.75 + Math.sin(g.zeit * 12) * 0.15;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = "lighter";
      ctx.drawImage(bild, 0, bild.height * UFO_TELLER, bild.width, bild.height * (1 - UFO_TELLER), g.x - g.w / 2, oben + g.teller, g.w, g.h - g.teller);
      ctx.restore();
    }

    // Untertasse
    ctx.save();
    ctx.shadowColor = "#00e5ff";
    ctx.shadowBlur = 16;
    ctx.drawImage(bild, 0, 0, bild.width, bild.height * UFO_TELLER, g.x - g.w / 2, oben + Math.sin(g.zeit * 3) * 3, g.w, g.teller);
    ctx.restore();

    // blinkende Lichter
    for (let k = -1; k <= 1; k++) {
      if (Math.sin(g.zeit * 8 + k * 2) > 0) ctx.fillStyle = "rgba(255,255,120,0.9)";
      else ctx.fillStyle = "rgba(255,255,120,0.15)";
      ctx.beginPath();
      ctx.arc(g.x + k * g.w * 0.12, oben + g.teller * 0.32, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    kleineLeiste(g.x, oben - 8, 50, g.leben / g.maxLeben, "#00e5ff");
  }

  if (g.art === "jaeger") {
    let bild = bilder.ufo;
    // kurz bevor er losstürzt, blinkt er hell (Warnung)
    let warnt = g.modus === "zielen" && g.modusZeit < 0.5 && Math.sin(g.zeit * 40) > 0;
    let drehung = g.modus === "sturz" ? Math.atan2(g.vy, g.vx) - Math.PI / 2 : Math.sin(g.zeit * 6) * 0.15;
    ctx.save();
    ctx.translate(g.x, g.y);
    ctx.rotate(drehung);
    ctx.filter = warnt ? "hue-rotate(150deg) brightness(2)" : "hue-rotate(150deg) saturate(1.8)";
    ctx.shadowColor = "#ff1744";
    ctx.shadowBlur = warnt ? 30 : 14;
    ctx.drawImage(bild, 0, 0, bild.width, bild.height * UFO_TELLER, -g.w / 2, -g.h / 2, g.w, g.h);
    ctx.restore();
    // Ziellinie zum Spieler, bevor er losstürzt
    if (g.modus === "zielen" && g.modusZeit < 0.9) {
      ctx.save();
      ctx.strokeStyle = "rgba(255,23,68," + (0.15 + 0.25 * Math.sin(g.zeit * 30)) + ")";
      ctx.setLineDash([6, 8]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(g.x, g.y);
      ctx.lineTo(spieler.x, spieler.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  if (g.art === "boss") {
    let leuchten = 20 + Math.sin(g.zeit * 4) * 12;
    let sektor = aktuellerSektor();
    ctx.save();
    ctx.filter = sektor.bossFilter;
    zeichneBild(bilder.boss, g.x, g.y, g.h, Math.sin(g.zeit * 1.3) * 0.08, 1 + Math.sin(g.zeit * 2.6) * 0.03, 1, 0.5, 1, leuchten, sektor.farbe);
    ctx.restore();
  }

  // kurz weiß aufblitzen wenn getroffen
  if (g.aufblitzen > 0) {
    let box = gegnerBox(g);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = "rgba(255,255,255,0.25)";
    ctx.beginPath();
    ctx.ellipse(box.x, box.y, box.w / 2, box.h / 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function truemmerZeichnen() {
  if (zustand !== "explodiert") return;
  let bild = bilder.rakete;
  let breite = bildBreite(bild, spieler.hoehe);
  let streifen = bild.height / 6;
  for (let t of truemmer) {
    ctx.save();
    ctx.filter = raketenFilter();
    ctx.globalAlpha = Math.max(0, todesZeit / 1.6);
    ctx.translate(t.x, t.y);
    ctx.rotate(t.drehung);
    ctx.drawImage(bild, 0, t.teil * streifen, bild.width, streifen, -breite / 2, -spieler.hoehe / 12, breite, spieler.hoehe / 6);
    ctx.restore();
  }
}

function raketeZeichnen(x, y, hoehe, drehung, alpha = 1) {
  ctx.save();
  ctx.filter = raketenFilter();
  zeichneBild(bilder.rakete, x, y, hoehe, drehung, 1, 1, 0.5, alpha);
  ctx.restore();
}

function spielerZeichnen() {
  if (zustand !== "spielen") return;

  // Dash-Nachbilder
  for (let n of nachbilder) {
    raketeZeichnen(n.x, n.y, spieler.hoehe, 0, n.zeit);
  }

  // nach einem Treffer blinkt die Rakete
  let blinkt = spieler.unverwundbar > 0 && spieler.dashZeit <= 0 && spieler.schild <= 0;
  if (blinkt && Math.floor(spieler.unverwundbar * 20) % 2 === 1) return;

  // Leuchten am Antrieb
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  let antriebY = spieler.y + spieler.hoehe * 0.42;
  let verlauf = ctx.createRadialGradient(spieler.x, antriebY, 0, spieler.x, antriebY, 26 + Math.random() * 6);
  verlauf.addColorStop(0, "rgba(100,255,218,0.6)");
  verlauf.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = verlauf;
  ctx.fillRect(spieler.x - 40, antriebY - 40, 80, 80);
  ctx.restore();

  let neigung = spieler.vx / 430 * 0.22; // Rakete neigt sich in die Kurve
  raketeZeichnen(spieler.x, spieler.y, spieler.hoehe, neigung);

  // Schild
  if (spieler.schild > 0) {
    let alpha = 0.75;
    if (spieler.schild < 1.5 && Math.sin(zeit * 25) < 0) alpha = 0.2; // blinkt kurz bevor es weg ist
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = "#b388ff";
    ctx.shadowColor = "#b388ff";
    ctx.shadowBlur = 20;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(spieler.x, spieler.y, spieler.hoehe * 0.42, spieler.hoehe * 0.6, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = alpha * 0.15;
    ctx.fillStyle = "#b388ff";
    ctx.fill();
    ctx.restore();
  }

  // Drohne
  if (powerups.drohne > 0 && drohne.x !== undefined) {
    let bild = bilder.ufo;
    ctx.save();
    ctx.shadowColor = "#69f0ae";
    ctx.shadowBlur = 14;
    ctx.filter = "hue-rotate(-50deg)";
    ctx.drawImage(bild, 0, 0, bild.width, bild.height * UFO_TELLER, drohne.x - 20, drohne.y - 7, 40, 14);
    ctx.restore();
  }
}

function schuesseZeichnen() {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.shadowColor = "#3ce8ff";
  ctx.shadowBlur = 12;
  for (let schuss of schuesse) {
    if (schuss.drohne) ctx.fillStyle = "#69f0ae";
    else ctx.fillStyle = "#7fe8ff";
    ctx.fillRect(schuss.x - 2.5, schuss.y - 9, 5, 18);
    ctx.fillStyle = "white";
    ctx.fillRect(schuss.x - 1, schuss.y - 7, 2, 14);
  }
  // Zielsuch-Raketen
  ctx.shadowColor = "#ff4081";
  ctx.fillStyle = "#ff80ab";
  for (let r of zielraketen) {
    ctx.beginPath();
    ctx.arc(r.x, r.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  for (let f of feuerbaelle) {
    zeichneFlamme(bilder.roteFlamme, f.x, f.y, f.h, f.zeit, Math.atan2(f.vy, f.vx) - Math.PI / 2, "#ff1744");
  }

  // Mega-Laser
  if (mega) {
    let a = mega.zeit / 0.6;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.globalCompositeOperation = "lighter";
    ctx.shadowColor = "#3ce8ff";
    ctx.shadowBlur = 30;
    ctx.fillStyle = "#3ce8ff";
    ctx.fillRect(mega.x - 40 * a, 0, 80 * a, spieler.y - spieler.hoehe * 0.4);
    ctx.fillStyle = "white";
    ctx.fillRect(mega.x - 14 * a, 0, 28 * a, spieler.y - spieler.hoehe * 0.4);
    ctx.restore();
  }
}

function itemsZeichnen() {
  for (let item of items) {
    if (item.art === "blau") {
      zeichneFlamme(bilder.blaueFlamme, item.x, item.y, 44, item.zeit, Math.sin(item.zeit * 2) * 0.15, "#00e5ff");
    }

    if (item.art === "staub") {
      // kleiner drehender Stern
      ctx.save();
      ctx.translate(item.x, item.y);
      ctx.rotate(item.zeit * 4);
      ctx.fillStyle = "#ffea00";
      ctx.shadowColor = "#ffea00";
      ctx.shadowBlur = 10;
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        let r = k % 2 === 0 ? 7 : 2.5;
        let w = k * Math.PI / 4;
        ctx.lineTo(Math.cos(w) * r, Math.sin(w) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    if (item.art === "powerup") {
      let pu = POWERUPS[item.powerup];
      let pulsieren = 1 + Math.sin(item.zeit * 6) * 0.1;
      ctx.save();
      ctx.translate(item.x, item.y);
      ctx.scale(pulsieren, pulsieren);
      ctx.fillStyle = "rgba(10,12,30,0.8)";
      ctx.strokeStyle = pu.farbe;
      ctx.shadowColor = pu.farbe;
      ctx.shadowBlur = 20;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.font = "20px Segoe UI Emoji, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(pu.symbol, 0, 1);
      ctx.restore();
    }
  }
}

function partikelZeichnen() {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let p of partikel) {
    ctx.globalAlpha = Math.max(0, p.leben / p.maxLeben);
    ctx.fillStyle = p.farbe;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.groesse * (0.5 + 0.5 * p.leben / p.maxLeben), 0, Math.PI * 2);
    ctx.fill();
  }
  // Druckwellen
  for (let r of ringe) {
    let anteil = r.zeit / 0.5;
    ctx.globalAlpha = 1 - anteil;
    ctx.strokeStyle = r.farbe;
    ctx.lineWidth = 10 * (1 - anteil) + 1;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.groesse * (1 - Math.pow(1 - anteil, 3)), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.textAlign = "center";
  ctx.font = "800 16px Segoe UI, sans-serif";
  ctx.shadowColor = "black";
  ctx.shadowBlur = 4;
  for (let t of texte) {
    // am Anfang ist der Text groß und springt dann auf normale Größe
    let groesse = 1;
    if (t.zeit > 0.85) groesse = 1 + (t.zeit - 0.85) * 5;
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.scale(groesse, groesse);
    ctx.globalAlpha = Math.min(1, t.zeit * 2);
    ctx.fillStyle = t.farbe;
    ctx.fillText(t.text, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

function kleineLeiste(x, y, breite, anteil, farbe) {
  ctx.fillStyle = "rgba(10,12,30,0.8)";
  ctx.fillRect(x - breite / 2, y, breite, 4);
  ctx.fillStyle = farbe;
  ctx.fillRect(x - breite / 2, y, breite * begrenzen(anteil, 0, 1), 4);
}

function leiste(x, y, breite, hoehe, anteil, farbe1, farbe2, text, textFarbe = "#e8ecff", rechts = false) {
  ctx.fillStyle = "rgba(10,12,30,0.75)";
  ctx.fillRect(x, y, breite, hoehe);
  let verlauf = ctx.createLinearGradient(x, y, x + breite, y);
  verlauf.addColorStop(0, farbe1);
  verlauf.addColorStop(1, farbe2);
  ctx.fillStyle = verlauf;
  ctx.fillRect(x, y, breite * begrenzen(anteil, 0, 1), hoehe);
  ctx.strokeStyle = "rgba(200,220,255,0.4)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x, y, breite, hoehe);
  ctx.font = "800 11px Segoe UI, sans-serif";
  ctx.fillStyle = textFarbe;
  if (rechts) {
    ctx.textAlign = "right";
    ctx.fillText(text, x + breite, y - 5);
  } else {
    ctx.textAlign = "left";
    ctx.fillText(text, x, y - 5);
  }
}

function anzeigeZeichnen() {
  if (zustand !== "spielen") return;
  ctx.textBaseline = "alphabetic";

  // Lebensleiste
  let anteil = spieler.leben / spieler.maxLeben;
  let f1 = "#e53935", f2 = "#ff8a80";
  if (anteil > 0.3) { f1 = "#ffb300"; f2 = "#ffe082"; }
  if (anteil > 0.6) { f1 = "#43a047"; f2 = "#7be495"; }
  leiste(16, 28, BREITE - 32, 16, anteil, f1, f2, "🚀 RAKETE " + Math.ceil(spieler.leben) + " / " + spieler.maxLeben);

  // Punkte, Welle, Sternenstaub
  ctx.shadowColor = "rgba(80,160,255,0.8)";
  ctx.shadowBlur = 8;
  ctx.fillStyle = "#e8ecff";
  ctx.textAlign = "left";
  ctx.font = "900 24px Segoe UI, sans-serif";
  ctx.fillText(Math.floor(punkte), 16, 74);
  ctx.textAlign = "right";
  ctx.font = "800 15px Segoe UI, sans-serif";
  if (tutorial) ctx.fillText("🎓 TUTORIAL", BREITE - 16, 70);
  else ctx.fillText("SEKTOR " + (sektorNummer() + 1) + " · WELLE " + welle + " · " + s.name, BREITE - 16, 70);
  ctx.fillStyle = "#ffea00";
  ctx.fillText("💫 " + Math.floor(staubRunde), BREITE - 16, 90);
  ctx.shadowBlur = 0;

  // Combo
  if (combo > 1) {
    let mal = multiplikator();
    let text = "COMBO " + combo;
    if (mal > 1) text += "  ×" + mal;
    if (combo >= 25) text += "  · DREIFACH-SCHUSS";
    else if (combo >= 10) text += "  · DOPPEL-SCHUSS";
    ctx.textAlign = "center";
    ctx.font = "900 " + (16 + Math.min(combo, 30) * 0.3) + "px Segoe UI, sans-serif";
    ctx.fillStyle = mal > 1 ? "#ffea00" : "white";
    ctx.fillText(text, BREITE / 2, 112);
  }

  // aktive Power-Ups links unter den Punkten
  let py = 100;
  for (let name in powerups) {
    if (powerups[name] <= 0) continue;
    let pu = POWERUPS[name];
    ctx.font = "16px Segoe UI Emoji, sans-serif";
    ctx.textAlign = "left";
    ctx.fillStyle = "white";
    ctx.fillText(pu.symbol, 16, py + 6);
    kleineLeiste(78, py, 70, powerups[name] / pu.dauer, pu.farbe);
    py += 22;
  }

  if (boss) {
    let sektor = aktuellerSektor();
    leiste(60, 140, BREITE - 120, 12, boss.leben / boss.maxLeben, "#20202a", sektor.farbe, sektor.boss, sektor.farbe);
  }

  // unten links: Schild und Dash
  let unten = HOEHE - 22;
  let schildText = "SCHILD (R) · " + spieler.schildLadungen + "×";
  let schildAnteil = spieler.schildLadungen / 3;
  if (spieler.schild > 0) {
    schildText = "SCHILD AKTIV " + spieler.schild.toFixed(1) + "s";
    schildAnteil = Math.max(0, spieler.schildLeben / 60);
  }
  leiste(16, unten, 150, 10, schildAnteil, "#6a3ca8", "#b388ff", schildText, "#d1b3ff");
  let dashBereit = spieler.dashCooldown <= 0;
  leiste(16, unten - 32, 150, 8, 1 - spieler.dashCooldown / 1.1, "#00897b", "#64ffda", dashBereit ? "DASH (SHIFT) BEREIT" : "DASH", "#a7ffeb");

  // unten rechts: Hitze und Mega-Laser
  let heiss = spieler.ueberhitzt > 0;
  if (powerups.dauerfeuer > 0) {
    leiste(BREITE - 166, unten - 32, 150, 8, 1, "#ff6f00", "#ffea00", "🔥 DAUERFEUER", "#ffd180", true);
  } else {
    leiste(BREITE - 166, unten - 32, 150, 8, spieler.hitze / 100, heiss ? "#b71c1c" : "#ff6f00", heiss ? "#ff1744" : "#ffd180", heiss ? "ÜBERHITZT!" : "HITZE", heiss ? "#ff5252" : "#ffcc80", true);
  }
  let voll = spieler.energie >= 100;
  let laserText = "MEGA-LASER " + Math.floor(spieler.energie) + "%";
  if (voll) laserText = "⚡ MEGA-LASER BEREIT (E)";
  leiste(BREITE - 166, unten, 150, 10, spieler.energie / 100, "#0d8aa8", voll ? "white" : "#3ce8ff", laserText, voll && Math.sin(zeit * 10) > 0 ? "white" : "#7fe8ff", true);

  // Rand leuchtet lila bei Zeitlupe
  if (powerups.zeitlupe > 0) {
    ctx.save();
    ctx.strokeStyle = "rgba(179,136,255," + (0.4 + Math.sin(zeit * 6) * 0.2) + ")";
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, BREITE - 8, HOEHE - 8);
    ctx.restore();
  }

  // Rand wird rot bei wenig Leben
  if (anteil < 0.25) {
    ctx.save();
    ctx.strokeStyle = "rgba(255,23,68," + (0.3 + Math.sin(zeit * 8) * 0.2) + ")";
    ctx.lineWidth = 14;
    ctx.strokeRect(0, 0, BREITE, HOEHE);
    ctx.restore();
  }
}

function bannerZeichnen() {
  if (!banner) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, banner.zeit * 1.5);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = banner.klein ? "900 22px Segoe UI, sans-serif" : "900 34px Segoe UI, sans-serif";
  ctx.fillStyle = banner.farbe || "#e8ecff";
  ctx.shadowColor = banner.farbe || "#5aaaff";
  ctx.shadowBlur = 24;
  let y = HOEHE * 0.38 - (1 - Math.min(1, banner.zeit)) * 20;
  if (banner.klein) y = HOEHE * 0.25;
  ctx.fillText(banner.text, BREITE / 2, y);
  ctx.restore();
}

function zeichnen() {
  ctx.save();
  if (wackeln > 0) ctx.translate(zufall(-1, 1) * wackeln * 22, zufall(-1, 1) * wackeln * 22);

  hintergrundZeichnen();
  if (zustand === "menue") {
    // im Menü schwebt die Rakete unten
    let y = HOEHE * 0.86 + Math.sin(zeit * 2) * 8;
    raketeZeichnen(BREITE / 2, y, 90, 0);
    partikelErzeugen(BREITE / 2 + zufall(-4, 4), y + 40, 2, FARBEN.abgas, 80, 160, 0.2, 0.4, Math.PI / 2, 0.3, 0);
  } else {
    for (let g of gegner) gegnerZeichnen(g);
    itemsZeichnen();
    schuesseZeichnen();
    spielerZeichnen();
    truemmerZeichnen();
  }
  partikelZeichnen();
  ctx.restore();

  anzeigeZeichnen();

  // Kino-Balken fahren rein und wieder raus
  if (kinoBalken > 0) {
    let anteil = Math.min(1, (2.8 - kinoBalken) * 3, kinoBalken * 2);
    ctx.fillStyle = "black";
    ctx.fillRect(0, 0, BREITE, 70 * anteil);
    ctx.fillRect(0, HOEHE - 70 * anteil, BREITE, 70 * anteil);
  }
  if (zustand !== "menue") bannerZeichnen();
  tutorialZeichnen();

  // weißer Blitz bei Bombe / Boss besiegt
  if (blitz > 0) {
    ctx.fillStyle = "rgba(255,255,255," + blitz + ")";
    ctx.fillRect(0, 0, BREITE, HOEHE);
  }
}

// ---------- Spielschleife ----------

let letzteZeit = performance.now();

function spielSchleife(jetzt) {
  let dt = (jetzt - letzteZeit) / 1000;
  if (dt > 0.05) dt = 0.05; // damit nichts springt, wenn der Tab kurz weg war
  letzteZeit = jetzt;

  if (zeitEffekt > 0 && !pausiert) {
    zeitEffekt -= dt;
    dt = dt * 0.3;
  }
  controllerLesen();
  if (!pausiert) update(dt);
  musikUpdate();
  zeichnen();

  // Handy-Knöpfe nur beim Spielen zeigen, Laser-Knopf leuchtet wenn er bereit ist
  document.body.classList.toggle("spielt", zustand === "spielen" && !pausiert);
  if (zustand === "spielen") {
    $("knopf-laser").classList.toggle("bereit", spieler.energie >= 100);
    $("knopf-schild").classList.toggle("leer", spieler.schildLadungen <= 0 && spieler.schild <= 0);
    $("knopf-dash").classList.toggle("leer", spieler.dashCooldown > 0);
  }
  // im Tutorial hüpft der Knopf, den man gerade drücken soll
  for (let id of ["knopf-dash", "knopf-schild", "knopf-laser"]) {
    let zeigenJa = tutorial && tut.ende <= 0 && tut.schritt < TUTORIAL_SCHRITTE.length && tutAktuell().knopf === id;
    $(id).classList.toggle("zeigen", zeigenJa);
  }
  requestAnimationFrame(spielSchleife);
}
