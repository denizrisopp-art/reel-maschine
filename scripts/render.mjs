// Baut ein Reel aus den Daten von n8n: Assets -> Stimme (ElevenLabs, v33/v46 in stimme.mjs) -> Timing -> Bildschirmaufnahme (v31) -> Remotion 30fps -> MP4
import fs from 'node:fs';
import path from 'node:path';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';
import { prepareAssets } from './prepare-assets.mjs';
import { baueSprechtext, ladeAussprache, pausenKuerzen, stimmeHolen, zeitAbbilden, zeitenZuordnen } from './stimme.mjs';

prepareAssets();

const daten = JSON.parse(process.env.DATEN || fs.readFileSync('daten.json', 'utf8'));
const key = process.env.ELEVENLABS_API_KEY;
if (!key && !process.env.STIMME_ATTRAPPE) throw new Error('ELEVENLABS_API_KEY fehlt (GitHub-Secret)');
const pub = path.resolve('public');
fs.mkdirSync(pub, { recursive: true });
fs.mkdirSync(path.resolve('out'), { recursive: true });

// 1) Stimme mit Zeitstempeln je Buchstabe (v33: Sprechtext mit Aussprache-Liste, eleven_v4 ohne Nachbeschleunigung)
const teile = daten.szenen.map((s) => String(s.text).replace(/\s+/g, ' ').trim());
const sprech = baueSprechtext(teile, ladeAussprache());
if (sprech.text !== teile.join(' ')) console.log('Sprechtext für die Stimme:', sprech.text);
const tts = await stimmeHolen({ text: sprech.text, voiceId: daten.voiceId, key });
console.log('Stimme:', tts.modell);
fs.writeFileSync(path.join(pub, 'stimme.mp3'), Buffer.from(tts.audio_base64, 'base64'));
const al = tts.alignment;
const zuordnung = zeitenZuordnen(sprech.gruppen, al, sprech.text);

// v46: Sprechpausen über 0,34 s auf rund 0,26 s kürzen (nur in stillen Bereichen), Zeiten rücken mit
let audioDatei = 'stimme.mp3';
let schnitte = [];
try {
  schnitte = pausenKuerzen(path.join(pub, 'stimme.mp3'), path.join(pub, 'stimme.wav'), al);
  audioDatei = 'stimme.wav';
  const weg = schnitte.reduce((s, [a, b]) => s + b - a, 0);
  console.log('Pausen gekürzt:', schnitte.length, 'Stellen,', weg.toFixed(2), 's');
} catch (e) {
  schnitte = [];
  console.log('Pausen nicht gekürzt:', e.message);
}
const zeit = (t) => +zeitAbbilden(t, schnitte).toFixed(3);
const zE = al.character_end_times_seconds;
const dauer = +(zeit(zE[zE.length - 1]) + 0.5).toFixed(2);

// Szenengrenzen + Wörter mit Zeit (Untertitel im Originalwortlaut)
const starts = teile.map((_, i) => (i === 0 ? 0 : zeit(zuordnung.szenenStart[i] ?? 0)));
for (let i = 1; i < starts.length; i++) starts[i] = Math.max(starts[i], starts[i - 1]);
const szenen = daten.szenen.map((s, i) => ({
  titel: s.titel,
  text: teile[i],
  start: +starts[i].toFixed(2),
  ende: +(i + 1 < teile.length ? starts[i + 1] : dauer).toFixed(2),
}));
const woerter = zuordnung.woerter.map((w) => ({ text: w.text, start: zeit(w.start), end: zeit(w.end) }));

// 2) Screenshot der Tool-Website (optional)
let screenshot;
if (daten.screenshotUrl) {
  try {
    const r = await fetch(daten.screenshotUrl);
    const b = Buffer.from(await r.arrayBuffer());
    const png = b[0] === 0x89;
    const jpg = b[0] === 0xff;
    if (r.ok && (png || jpg)) {
      const n = png ? 'screenshot.png' : 'screenshot.jpg';
      fs.writeFileSync(path.join(pub, n), b);
      screenshot = n;
    }
  } catch (e) {
    console.log('Screenshot nicht geladen:', e.message);
  }
}

// 2b) v31: echte Bildschirmaufnahme der offiziellen Website (optional, sonst bleibt alles wie bisher)
let aufnahme;
if (daten.toolUrl && process.env.AUFNAHME !== 'aus') {
  try {
    const { aufnehmen } = await import('./aufnahme.mjs');
    const begriffe = [
      ...daten.szenen.map((s) => s.titel),
      ...(Array.isArray(daten.schritte) ? daten.schritte : []),
    ];
    // v58: Anfang des Prompts wird ins echte Eingabefeld der Website getippt (nie abgeschickt)
    aufnahme =
      (await aufnehmen({ url: daten.toolUrl, woerter: begriffe, tool: daten.tool, ziel: pub, prompt: daten.promptText || '' })) ||
      undefined;
  } catch (e) {
    console.log('Bildschirmaufnahme übersprungen:', e.message);
  }
}
// Kein Screenshot von n8n (z. B. Microlink-Kontingent leer): Standbild aus der Aufnahme nehmen
if (!screenshot && aufnahme?.bild) {
  screenshot = aufnahme.bild;
  console.log('Screenshot aus der Bildschirmaufnahme übernommen');
}

// Schritte im Wortlaut der Website & optionale Fokus-Koordinaten (aus n8n)
const schritte = Array.isArray(daten.schritte)
  ? daten.schritte.map((s) => String(s).trim()).filter(Boolean).slice(0, 5)
  : undefined;
const fokus = Array.isArray(daten.fokus) ? daten.fokus : undefined;

const props = {
  tool: daten.tool,
  toolUrl: daten.toolUrl,
  promptText: daten.promptText || '',
  schritte,
  fokus,
  screenshot,
  aufnahme,
  audio: audioDatei,
  szenen,
  woerter,
  dauer,
  sfx: daten.sfx !== false,
  musik: daten.musik !== false,
  // v60: Serie „Abkürzung #n“ und Büro-POV (fehlen die Felder, sieht alles aus wie bisher)
  format: daten.format ? String(daten.format) : undefined,
  situation: daten.situation ? String(daten.situation) : undefined,
  serieNr: Number(daten.serie_nr ?? daten.serieNr) || undefined,
};
fs.writeFileSync('props.json', JSON.stringify(props, null, 1));

// 3) Rendern (Instagram-optimiertes 30fps H.264 High Profile yuv420p)
const serveUrl = await bundle({ entryPoint: path.resolve('src/index.ts') });
const composition = await selectComposition({ serveUrl, id: 'Reel', inputProps: props });
await renderMedia({
  composition,
  serveUrl,
  codec: 'h264',
  pixelFormat: 'yuv420p',
  outputLocation: 'out/reel.mp4',
  inputProps: props,
  crf: 17,
  scale: Number(process.env.RENDER_SKALA || 1), // nur für schnelle Tests in der Cloud
  audioBitrate: '192k',
});
console.log('Fertig:', dauer, 's @', composition.fps, 'fps');
