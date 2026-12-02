// v33 + v46: natürlichere Stimme ohne Leerlauf.
// 1) Sprechtext: Abkürzungen, Zahlen und englische Tool-Namen so schreiben, wie die Stimme sie sagen soll
//    (src/aussprache.json). Die Untertitel behalten den Originaltext; jedes Originalwort bekommt die Zeit seiner Sprechform.
// 2) Stimme: eleven_v4 mit Stabilität 0,4 und Ähnlichkeit 0,75, ohne Nachbeschleunigung (wie bei @kopfsatz seit 27.11.);
//    schlägt das fehl, die bisherige Einstellung (eleven_multilingual_v2) als Rückfall.
// 3) Pausen: Lücken über 0,34 s zwischen zwei Wörtern werden auf rund 0,26 s gekürzt, Stille am Anfang auf 0,08 s.
//    Geschnitten wird nur, wo die Tonspur wirklich still ist; alle Wort- und Szenenzeiten rücken mit.
// Fehlt etwas (ffmpeg, Zeitstempel), läuft alles wie bisher weiter.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const BUCHSTABE = /[\p{L}\p{N}]/u;

// ---------- Zahlen als Wort ----------
const EINER = ['null', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf',
  'dreizehn', 'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn'];
const ZEHNER = ['', '', 'zwanzig', 'dreißig', 'vierzig', 'fünfzig', 'sechzig', 'siebzig', 'achtzig', 'neunzig'];
export function zahlwort(n) {
  n = Math.floor(Number(n));
  if (!Number.isFinite(n) || n < 0 || n > 9999) return String(n);
  if (n < 20) return EINER[n];
  if (n < 100) {
    const e = n % 10;
    const z = ZEHNER[Math.floor(n / 10)];
    return e === 0 ? z : (e === 1 ? 'ein' : EINER[e]) + 'und' + z;
  }
  if (n < 1000) {
    const h = Math.floor(n / 100);
    const r = n % 100;
    return (h === 1 ? 'hundert' : EINER[h] + 'hundert') + (r ? zahlwort(r) : '');
  }
  const t = Math.floor(n / 1000);
  const r = n % 1000;
  return (t === 1 ? 'tausend' : EINER[t] + 'tausend') + (r ? zahlwort(r) : '');
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const grenze = (key) => new RegExp(`(?<![\\p{L}\\p{N}])${esc(key)}(?![\\p{L}\\p{N}])`, 'gu');

export function ladeAussprache(datei = path.resolve('src/aussprache.json')) {
  try {
    const roh = JSON.parse(fs.readFileSync(datei, 'utf8'));
    return { namen: roh.namen || {}, abkuerzungen: roh.abkuerzungen || {}, stumm: roh.stumm || [] };
  } catch (e) {
    console.log('Aussprache-Liste nicht geladen:', e.message);
    return { namen: {}, abkuerzungen: {}, stumm: [] };
  }
}

// Ein Wort (ohne Leerzeichen) in seine Sprechform bringen
export function sprechWort(wort, regeln) {
  let s = wort;
  // Abkürzungen und Namen ohne Leerzeichen (längste zuerst, damit „PDFs“ vor „PDF“ greift)
  const einzeln = [...Object.entries(regeln.abkuerzungen), ...Object.entries(regeln.namen)]
    .filter(([k]) => !k.includes(' '))
    .sort((a, b) => b[0].length - a[0].length);
  for (const [k, v] of einzeln) s = s.replace(grenze(k), v);
  // Uhrzeit 16:30 -> sechzehn Uhr dreißig
  s = s.replace(/(?<![\p{N}])(\d{1,2}):(\d{2})(?![\p{N}])/gu, (_, h, m) =>
    `${zahlwort(h)} Uhr${Number(m) ? ' ' + zahlwort(m) : ''}`);
  // Dezimalzahl 1,5 -> eins Komma fünf
  s = s.replace(/(?<![\p{N}])(\d{1,4}),(\d{1,2})(?![\p{N}])/gu, (_, a, b) =>
    `${zahlwort(a)} Komma ${[...b].map((z) => zahlwort(z)).join(' ')}`);
  // #14 -> Nummer vierzehn
  s = s.replace(/#(\d{1,4})(?![\p{N}])/gu, (_, a) => `Nummer ${zahlwort(a)}`);
  // 50% / 5€
  s = s.replace(/(\d{1,4})\s?%/gu, (_, a) => `${zahlwort(a)} Prozent`);
  s = s.replace(/(\d{1,4})\s?€/gu, (_, a) => `${zahlwort(a)} Euro`);
  if (s === '%') s = 'Prozent';
  if (s === '€') s = 'Euro';
  if (s === '&') s = 'und';
  // Ganze Zahlen ab 2 als Wort. Die 1 bleibt (ein/eine/einen hängt vom Nomen ab), ebenso Zahlen mit Punkt
  // dahinter (Ordinalzahl oder Satzende ist nicht eindeutig) und Zahl-Buchstaben-Folgen wie „3x“.
  s = s.replace(/(?<![\p{L}\p{N}.,:#])(\d{1,4})(?![\p{L}\p{N}]|[.,:]\p{N}|\.)/gu, (m, a) =>
    Number(a) >= 2 ? zahlwort(a) : m);
  return s;
}

// Szenentexte -> Sprechtext und Gruppen (Originalwörter <-> Sprechform mit Zeichenbereich im Sprechtext)
export function baueSprechtext(teile, regeln) {
  const mehr = [...Object.entries(regeln.abkuerzungen), ...Object.entries(regeln.namen)]
    .filter(([k]) => k.includes(' '))
    .map(([k, v]) => [k.split(' '), v])
    .sort((a, b) => b[0].length - a[0].length);
  const gruppen = [];
  const szenenText = [];
  let text = '';
  teile.forEach((t, szene) => {
    const tok = String(t).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    const stuecke = [];
    let i = 0;
    while (i < tok.length) {
      let treffer = null;
      for (const [kt, v] of mehr) {
        const k = kt.length;
        if (i + k > tok.length) continue;
        let ok = true;
        for (let j = 0; j < k - 1; j++) if (tok[i + j] !== kt[j]) ok = false;
        const letztes = tok[i + k - 1];
        if (ok && letztes.startsWith(kt[k - 1]) && !BUCHSTABE.test(letztes.slice(kt[k - 1].length))) {
          treffer = { orig: tok.slice(i, i + k), sprech: v + letztes.slice(kt[k - 1].length) };
          break;
        }
      }
      if (!treffer) {
        const stumm = i === 0 && regeln.stumm.includes(tok[i]);
        treffer = { orig: [tok[i]], sprech: stumm ? '' : sprechWort(tok[i], regeln) };
      }
      stuecke.push(treffer);
      i += treffer.orig.length;
    }
    const st = stuecke.map((g) => g.sprech).filter(Boolean).join(' ');
    szenenText.push(st);
    for (const g of stuecke) {
      if (!g.sprech) {
        gruppen.push({ ...g, szene, von: -1, bis: -1 });
        continue;
      }
      if (text.length) text += ' ';
      const von = text.length;
      text += g.sprech;
      gruppen.push({ ...g, szene, von, bis: text.length });
    }
  });
  return { text, gruppen, szenenText };
}

// Zeitstempel der Stimme auf die Originalwörter legen
export function zeitenZuordnen(gruppen, alignment, sprechText) {
  const zeichen = alignment.characters;
  const zS = alignment.character_start_times_seconds;
  const zE = alignment.character_end_times_seconds;
  const n = zeichen.length;
  const gleich = n === sprechText.length;
  const idx = (k) => (gleich ? k : Math.min(n - 1, Math.round((k * n) / Math.max(1, sprechText.length))));
  const woerter = [];
  const szenenStart = [];
  let zuletzt = 0;
  const offen = []; // stumme Wörter: ihre Szene beginnt mit dem nächsten gesprochenen Wort
  for (const g of gruppen) {
    let start;
    let ende;
    if (g.von < 0) {
      offen.push(g);
      continue;
    }
    for (let k = g.von; k < g.bis; k++) {
      const q = idx(k);
      if (!BUCHSTABE.test(sprechText[k] || '') && gleich) continue;
      if (start === undefined) start = zS[q];
      ende = zE[q];
    }
    if (start === undefined) {
      start = zuletzt;
      ende = zuletzt;
    }
    start = Math.max(start, zuletzt);
    ende = Math.max(ende, start);
    // Stumme Wörter (z. B. „POV:“ am Szenenanfang; steht schon groß im Bild) kommen nicht in die Untertitel,
    // die Szene beginnt mit dem ersten gesprochenen Wort
    for (const o of offen.splice(0)) if (szenenStart[o.szene] === undefined) szenenStart[o.szene] = start;
    if (szenenStart[g.szene] === undefined) szenenStart[g.szene] = start;
    const laengen = g.orig.map((w) => Math.max(1, w.length));
    const summe = laengen.reduce((a, b) => a + b, 0);
    let t = start;
    g.orig.forEach((w, j) => {
      const d = ((ende - start) * laengen[j]) / summe;
      woerter.push({ text: w, start: t, end: t + d, szene: g.szene });
      t += d;
    });
    zuletzt = ende;
  }
  for (const o of offen) if (szenenStart[o.szene] === undefined) szenenStart[o.szene] = zuletzt;
  return { woerter, szenenStart };
}

// ---------- Tonspur ----------
const ffmpeg = (args) =>
  execFileSync('npx', ['remotion', 'ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });

export function leseWav(datei) {
  const b = fs.readFileSync(datei);
  let p = 12;
  let rate = 44100;
  let kanaele = 1;
  while (p + 8 <= b.length) {
    const id = b.toString('ascii', p, p + 4);
    const len = b.readUInt32LE(p + 4);
    if (id === 'fmt ') {
      kanaele = b.readUInt16LE(p + 10);
      rate = b.readUInt32LE(p + 12);
    }
    if (id === 'data') {
      const ende = Math.min(b.length, p + 8 + len);
      const roh = b.subarray(p + 8, ende);
      const proben = new Int16Array(Math.floor(roh.length / 2 / kanaele));
      for (let i = 0; i < proben.length; i++) proben[i] = roh.readInt16LE(i * 2 * kanaele);
      return { proben, rate };
    }
    p += 8 + len + (len % 2);
  }
  throw new Error('WAV ohne data');
}

export function schreibeWav(datei, proben, rate) {
  const b = Buffer.alloc(44 + proben.length * 2);
  b.write('RIFF', 0, 'ascii');
  b.writeUInt32LE(36 + proben.length * 2, 4);
  b.write('WAVEfmt ', 8, 'ascii');
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36, 'ascii');
  b.writeUInt32LE(proben.length * 2, 40);
  for (let i = 0; i < proben.length; i++) b.writeInt16LE(proben[i], 44 + i * 2);
  fs.writeFileSync(datei, b);
}

// Pegel je 10 ms in dBFS
export function pegel(proben, rate) {
  const f = Math.round(rate / 100);
  const out = [];
  for (let i = 0; i < proben.length; i += f) {
    let s = 0;
    const e = Math.min(proben.length, i + f);
    for (let k = i; k < e; k++) s += (proben[k] / 32768) ** 2;
    out.push(10 * Math.log10(s / Math.max(1, e - i) + 1e-12));
  }
  return out;
}

export const PAUSE = { schwelle: 0.34, nach: 0.12, vor: 0.14, anfang: 0.08, still: -42, mindest: 0.05 };

// Schnittliste aus Zeitstempeln, nur in wirklich stillen Bereichen
export function pausenPlan(alignment, db, cfg = PAUSE) {
  const zeichen = alignment.characters;
  const zS = alignment.character_start_times_seconds;
  const zE = alignment.character_end_times_seconds;
  const L = [];
  zeichen.forEach((c, k) => BUCHSTABE.test(c) && L.push(k));
  if (!L.length) return [];
  const kandidaten = [];
  const erster = zS[L[0]];
  if (erster > cfg.anfang + cfg.mindest) kandidaten.push([0.0, erster - cfg.anfang]);
  for (let j = 1; j < L.length; j++) {
    const a = zE[L[j - 1]];
    const b = zS[L[j]];
    if (b - a > cfg.schwelle) kandidaten.push([a + cfg.nach, b - cfg.vor]);
  }
  const schnitte = [];
  for (const [a, b] of kandidaten) {
    if (b - a < cfg.mindest) continue;
    if (!db) {
      schnitte.push([a, b]);
      continue;
    }
    // längste stille Strecke innerhalb [a, b]
    let best = null;
    let lauf = null;
    for (let f = Math.floor(a * 100); f <= Math.ceil(b * 100) - 1; f++) {
      const t0 = Math.max(a, f / 100);
      const t1 = Math.min(b, (f + 1) / 100);
      const still = f < db.length && db[f] < cfg.still;
      if (still) {
        lauf = lauf ? [lauf[0], t1] : [t0, t1];
        if (!best || lauf[1] - lauf[0] > best[1] - best[0]) best = [...lauf];
      } else lauf = null;
    }
    if (best && best[1] - best[0] >= cfg.mindest) schnitte.push(best);
  }
  return schnitte;
}

export function zeitAbbilden(t, schnitte) {
  let minus = 0;
  for (const [a, b] of schnitte) {
    if (t >= b) minus += b - a;
    else if (t > a) minus += t - a;
  }
  return Math.max(0, t - minus);
}

export function schneide(proben, rate, schnitte) {
  if (!schnitte.length) return proben;
  const teile = [];
  let p = 0;
  for (const [a, b] of schnitte) {
    const ia = Math.round(a * rate);
    const ib = Math.round(b * rate);
    teile.push(proben.subarray(p, ia));
    p = ib;
  }
  teile.push(proben.subarray(p));
  const fade = Math.round(rate * 0.006);
  const out = new Int16Array(teile.reduce((s, x) => s + x.length, 0));
  let o = 0;
  teile.forEach((t, i) => {
    const kopie = Int16Array.from(t);
    if (i > 0) for (let k = 0; k < Math.min(fade, kopie.length); k++) kopie[k] = Math.round((kopie[k] * k) / fade);
    if (i < teile.length - 1)
      for (let k = 0; k < Math.min(fade, kopie.length); k++) {
        const q = kopie.length - 1 - k;
        kopie[q] = Math.round((kopie[q] * k) / fade);
      }
    out.set(kopie, o);
    o += kopie.length;
  });
  return out;
}

// Rohe Stimme (mp3) -> gekürzte WAV; liefert Schnittliste (leer = nichts geschnitten)
export function pausenKuerzen(rohMp3, zielWav, alignment) {
  const tmp = zielWav.replace(/\.wav$/, '-roh.wav');
  ffmpeg(['-i', rohMp3, '-ac', '1', '-ar', '44100', '-c:a', 'pcm_s16le', tmp]);
  const { proben, rate } = leseWav(tmp);
  fs.rmSync(tmp, { force: true });
  const schnitte = pausenPlan(alignment, pegel(proben, rate));
  schreibeWav(zielWav, schneide(proben, rate, schnitte), rate);
  return schnitte;
}

// ---------- ElevenLabs ----------
export const STIMM_VERSUCHE = [
  // wie @kopfsatz seit 27.11. (Gesprächston, keine Nachbeschleunigung)
  { model_id: 'eleven_v4', language_code: 'de', voice_settings: { stability: 0.4, similarity_boost: 0.75 } },
  // Rückfall: bisherige Einstellung, aber ohne Nachbeschleunigung
  {
    model_id: 'eleven_multilingual_v2',
    language_code: 'de',
    voice_settings: { stability: 0.4, similarity_boost: 0.75, style: 0.2, use_speaker_boost: true, speed: 1.0 },
  },
];

export async function stimmeHolen({ text, voiceId, key }) {
  if (process.env.STIMME_ATTRAPPE) {
    // nur für Tests ohne Schlüssel (Cloud): Antwort im ElevenLabs-Format aus einer Datei
    const a = JSON.parse(fs.readFileSync(process.env.STIMME_ATTRAPPE, 'utf8'));
    return { ...a, modell: 'attrappe' };
  }
  const wunsch = process.env.STIMME_MODELL;
  const versuche = wunsch ? STIMM_VERSUCHE.filter((v) => v.model_id === wunsch) : STIMM_VERSUCHE;
  let letzter = '';
  for (const v of versuche) {
    try {
      const r = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/with-timestamps?output_format=mp3_44100_128`,
        {
          method: 'POST',
          headers: { 'xi-api-key': key, 'content-type': 'application/json' },
          body: JSON.stringify({ text, ...v }),
        },
      );
      const j = await r.json().catch(() => ({}));
      if (j.audio_base64 && j.alignment) return { ...j, modell: v.model_id };
      letzter = `${v.model_id}: ${r.status} ${JSON.stringify(j).slice(0, 200)}`;
      console.log('Stimme mit', v.model_id, 'nicht geklappt:', letzter);
    } catch (e) {
      letzter = `${v.model_id}: ${e.message}`;
      console.log('Stimme mit', v.model_id, 'nicht geklappt:', e.message);
    }
  }
  throw new Error('ElevenLabs: ' + letzter);
}
