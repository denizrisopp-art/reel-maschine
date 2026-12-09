import test from 'node:test';
import assert from 'node:assert/strict';
import beispiel from '../beispiel.json';
import {
  aktivesWortIndex,
  cleanDomain,
  cursorBei,
  glatteSpalte,
  gruppiere,
  istPov,
  kameraPx,
  musikLautstaerke,
  nahMitte,
  plane,
  planeSfx,
  povZeile,
  promptForm,
  reelDuration,
  serienMarke,
  tippKurve,
  toolMarken,
  verteileAufnahme,
} from './planner';
import { REEL_FPS, ReelProps } from './types';

const sample = beispiel as ReelProps;

test('reelDuration scales with fps and enforces minimum 1 second', () => {
  assert.equal(reelDuration(sample, 60), Math.ceil(sample.dauer * 60));
  assert.equal(reelDuration({ ...sample, dauer: 0.2 }, 60), 60);
});

test('cleanDomain strips protocol, www, and trailing slash', () => {
  assert.equal(cleanDomain('https://www.meta.ai/'), 'meta.ai');
  assert.equal(cleanDomain('http://claude.ai/chat/'), 'claude.ai/chat');
});

test('toolMarken detects multi-word tool names and German inflections', () => {
  const tokens = ['Öffne', 'dafür', 'Meta', 'AI', 'direkt', 'im', 'Chat'];
  assert.deepEqual(toolMarken(tokens, 'Meta AI'), [false, false, true, true, false, false, false]);
  const inflected = ['Mit', 'Perplexitys', 'Suche'];
  assert.deepEqual(toolMarken(inflected, 'Perplexity'), [false, true, false]);
});

test('gruppiere preserves per-word timestamps and aktivesWortIndex tracks speech accurately', () => {
  const gruppen = gruppiere(sample.woerter, sample.tool);
  assert.ok(gruppen.length > 0);
  const totalWords = gruppen.reduce((acc, g) => acc + g.woerter.length, 0);
  assert.equal(totalWords, sample.woerter.length);

  const first = gruppen[0];
  assert.ok(first.woerter.length >= 2);
  assert.equal(aktivesWortIndex(first, first.woerter[0].start), 0);
  assert.equal(aktivesWortIndex(first, first.woerter[1].start + 0.01), 1);
});

test('plane produces a gapless, non-overlapping timeline from 0 to gesamt', () => {
  const gesamt = reelDuration(sample, REEL_FPS);
  const { takte, pIdx, senden } = plane(sample, REEL_FPS, gesamt, false);
  assert.ok(takte.length >= 6);
  assert.equal(pIdx, 2);
  assert.equal(takte[0].von, 0);
  assert.equal(takte[takte.length - 1].bis, gesamt);

  for (let i = 0; i < takte.length; i++) {
    assert.ok(takte[i].bis > takte[i].von, `takt ${i} has positive duration`);
    if (i > 0) {
      assert.equal(takte[i].von, takte[i - 1].bis, `no gap between takt ${i - 1} and ${i}`);
    }
  }
  assert.ok(takte.some((t) => t.inhalt === 'prompt' && t.kopiertAb !== undefined));
  // v54: keine Papierflieger-Karte mehr, das Ende zeigt echten Inhalt plus „Senden“-Knopf
  assert.ok(!takte.some((t) => t.inhalt === 'teilen'));
  assert.ok(senden && senden.bis > senden.von);
  assert.equal(takte[takte.length - 1].loop, true);
});

test('plane handles single-scene reels gracefully without crashing', () => {
  const oneScene: ReelProps = {
    ...sample,
    szenen: [sample.szenen[0]],
    dauer: 6,
  };
  const gesamt = reelDuration(oneScene, REEL_FPS);
  const { takte } = plane(oneScene, REEL_FPS, gesamt, true);
  assert.ok(takte.length >= 1);
  assert.equal(takte[0].von, 0);
  assert.equal(takte[takte.length - 1].bis, gesamt);
});

test('kameraPx strictly clamps transform within screenshot boundaries even with drift', () => {
  const W = 868;
  const H = 1400;
  const Wv = 868;
  const Hv = 620;
  const res = kameraPx({ z: 1.5, x: 0.99, y: 0.99, dz: 0.05, dy: 0.1 }, W, H, Wv, Hv, 1);
  assert.ok(res.tx <= 0 && res.tx >= Wv - W * res.z);
  assert.ok(res.ty <= 0 && res.ty >= Hv - H * res.z);
});

test('planeSfx generates bounded cues including typing and copy confirmation', () => {
  const gesamt = reelDuration(sample, REEL_FPS);
  const { takte, senden } = plane(sample, REEL_FPS, gesamt, false);
  const pf = promptForm(sample.promptText || '');
  const kurve = tippKurve(pf.text, 42);
  const cues = planeSfx(takte, pf.text, kurve, REEL_FPS, gesamt, [], senden);

  assert.ok(cues.length >= 5);
  assert.ok(cues.some((c) => c.art === 'copy'));
  assert.ok(cues.some((c) => c.art === 'key1' || c.art === 'key2'));
  assert.ok(cues.some((c) => c.art === 'send'));
  for (const cue of cues) {
    assert.ok(cue.frame >= 0 && cue.frame < gesamt, `cue frame ${cue.frame} within bounds`);
  }
});

test('musikLautstaerke ducks during speech and fades cleanly at edges', () => {
  const speakingVol = musikLautstaerke(0.7, sample.woerter, sample.dauer, 0.08);
  const gapVol = musikLautstaerke(20.9, sample.woerter, sample.dauer, 0.08);
  const startVol = musikLautstaerke(0, sample.woerter, sample.dauer, 0.08);
  const endVol = musikLautstaerke(sample.dauer, sample.woerter, sample.dauer, 0.08);

  assert.equal(startVol, 0);
  assert.equal(endVol, 0);
  assert.ok(speakingVol < 0.08 * 0.7);
  assert.ok(gapVol > 0);
});

test('verteileAufnahme (v31): Aufnahme läuft in den Website-Takten weiter, danach Screenshot', () => {
  const gesamt = reelDuration(sample, REEL_FPS);
  const { takte } = plane(sample, REEL_FPS, gesamt, true);
  const aufn = { datei: 'aufnahme.mp4', breite: 1120, hoehe: 780, dauer: 4, cursor: [] };
  const neu = verteileAufnahme(takte, aufn, REEL_FPS, true, 7);
  const clips = neu.filter((t) => t.clip && !t.loop);
  assert.ok(clips.length >= 2, 'mindestens zwei Takte mit Aufnahme');
  let erwartet = 0;
  for (const t of clips) {
    assert.ok(Math.abs(t.clip!.t0 - erwartet) < 0.01, 'Aufnahme läuft ohne Sprung weiter');
    erwartet += (t.bis - t.von) / REEL_FPS;
  }
  assert.ok(clips[0].kam.z === 1, 'erster Aufnahme-Takt zeigt das ganze Fenster');
  assert.ok(clips.some((t) => t.kam.folgen), 'Nah-Takte folgen dem Zeiger');
  assert.ok(neu.some((t) => t.inhalt === 'shot' && !t.clip), 'nach der Aufnahme kommt wieder der Screenshot');
  assert.equal(verteileAufnahme(takte, undefined, REEL_FPS, true, 7), takte, 'ohne Aufnahme unverändert');
});

test('cursorBei (v31) rechnet zwischen gespeicherten Mauspunkten', () => {
  const c = [
    { t: 0, x: 0.2, y: 0.2 },
    { t: 1, x: 0.6, y: 0.4 },
  ];
  assert.deepEqual(cursorBei(c, 0.5), { x: 0.4, y: 0.30000000000000004 });
  assert.deepEqual(cursorBei(c, 5), { x: 0.6, y: 0.4 });
  assert.equal(cursorBei([], 1), null);
});

test('v60: Serie und Büro-POV nur mit passenden Feldern', () => {
  assert.equal(serienMarke(sample), null, 'ohne serieNr keine Marke');
  assert.equal(serienMarke({ serieNr: 14 }), 'Abkürzung #14');
  assert.equal(serienMarke({ serieNr: 0 }), null);
  assert.equal(istPov(sample), false, 'Beispiel ist zeigen');
  const pov = { ...sample, szenen: sample.szenen.map((s, i) => (i ? s : { ...s, titel: 'POV: Chef will die Folien um vier.' })) };
  assert.equal(istPov(pov), true, 'Hook mit POV: gilt ohne format als Büro-POV');
  assert.equal(istPov({ ...pov, format: 'zeigen' }), false, 'format geht vor');
  assert.equal(istPov({ ...sample, format: 'buero_pov' }), true);
  assert.equal(povZeile(pov), 'Chef will die Folien um vier.');
  assert.equal(povZeile({ ...pov, situation: 'Meeting hätte eine Mail sein können.' }), 'Meeting hätte eine Mail sein können.');
});

test('v60: Büro-POV beginnt mit der POV-Eröffnung, ohne Ablauf-Liste, höchstens zwei Schritte', () => {
  const gesamt = reelDuration(sample, REEL_FPS);
  const p = { ...sample, format: 'buero_pov', situation: 'Chef will den Plan bis vier.' };
  for (const hatShot of [false, true]) {
    const { takte } = plane(p, REEL_FPS, gesamt, hatShot);
    assert.equal(takte[0].inhalt, 'pov', 'Bild 0 ist die POV-Eröffnung');
    assert.ok(takte[0].bis >= Math.round(1.3 * REEL_FPS), 'Eröffnung steht bis über das Titelbild bei 1 s');
    assert.ok(!takte.some((t) => t.inhalt === 'liste'), 'keine Ablauf-Liste');
    assert.ok(takte.every((t) => t.inhalt !== 'schritt' || (t.aktiv ?? 0) <= 1), 'höchstens zwei Schritt-Karten');
    assert.equal(takte[takte.length - 1].inhalt, 'pov', 'Loop führt zurück zur Eröffnung');
    assert.ok(takte.every((t) => t.inhalt === 'prompt' || t.bis - t.von <= 2.0 * REEL_FPS), 'kein Takt länger als 2 s (Tippen läuft durch)');
  }
  const ohne = plane(sample, REEL_FPS, gesamt, false).takte;
  assert.ok(!ohne.some((t) => t.inhalt === 'pov'), 'zeigen bleibt wie bisher');
});

test('v31b: Nah-Ausschnitt zeigt die ganze Textspalte oder beginnt an ihrem linken Rand', () => {
  const breite = 1 / 1.5;
  // schmale, mittige Spalte (Überschrift, Eingabefeld): ganz im Bild
  const m1 = nahMitte(0.4, breite, { l: 0.25, r: 0.75 });
  assert.ok(m1 - breite / 2 <= 0.25 && m1 + breite / 2 >= 0.75, 'mittige Spalte ganz sichtbar');
  // breite, linksbündige Spalte: Ausschnitt beginnt kurz vor dem Textanfang
  const m2 = nahMitte(0.5, breite, { l: 0.04, r: 0.96 });
  assert.ok(m2 - breite / 2 <= 0.04 + 1e-9, 'Textanfang links sichtbar');
  // Zeiger weit rechts: Ausschnitt rückt nach, Zeiger bleibt im Bild
  const m3 = nahMitte(0.9, breite, { l: 0.04, r: 0.96 });
  assert.ok(m3 + breite / 2 >= 0.9 + 0.04, 'Zeiger sichtbar');
  // nie über den Seitenrand hinaus, ohne Spalte wie bisher dem Zeiger nach
  for (const x of [0, 0.2, 0.5, 0.8, 1]) {
    const m = nahMitte(x, breite, { l: 0.3, r: 0.6 });
    assert.ok(m >= breite / 2 - 1e-9 && m <= 1 - breite / 2 + 1e-9);
  }
  assert.ok(Math.abs(nahMitte(0.4, breite, null) - (0.4 + (0.5 - 0.4) * 0.35)) < 1e-9);
  // Spalte wechselt weich statt zu springen
  const sp = [{ t: 0, l: 0.3, r: 0.7 }, { t: 2, l: 0.05, r: 0.95 }];
  const a = glatteSpalte(sp, 2.0)!;
  const b = glatteSpalte(sp, 2.3)!;
  const c = glatteSpalte(sp, 2.7)!;
  assert.ok(a.l > b.l && b.l > c.l && Math.abs(c.l - 0.05) < 1e-9, 'Übergang über rund 0,6 s');
  assert.equal(glatteSpalte(undefined, 1), null);
});

test('verteileAufnahme (v58): Prompt-Szene zeigt zuerst das Tippen im echten Feld, dann die Karte', () => {
  const gesamt = reelDuration(sample, REEL_FPS);
  const { takte } = plane(sample, REEL_FPS, gesamt, true);
  const caret = Array.from({ length: 40 }, (_, i) => ({ t: 12 + i * 0.1, x: 0.35 + i * 0.008, y: 0.52 }));
  const aufn = {
    datei: 'aufnahme.mp4',
    breite: 1120,
    hoehe: 780,
    dauer: 18,
    cursor: [],
    tippen: { von: 10, start: 12, ende: 16, feld: { x: 0.33, y: 0.5, b: 0.57, h: 0.07 }, caret },
  };
  const neu = verteileAufnahme(takte, aufn, REEL_FPS, true, 7);
  const feld = neu.filter((t) => t.kam.feld);
  assert.ok(feld.length >= 1, 'mindestens ein Takt am Eingabefeld');
  assert.ok(Math.abs(feld[0].clip!.t0 - 11.55) < 0.01, 'beginnt kurz vor dem ersten Anschlag');
  const karte = neu.filter((t) => t.inhalt === 'prompt' && t.szenenIdx === feld[0].szenenIdx);
  assert.ok(karte.length >= 1 && karte[0].von >= feld[feld.length - 1].bis, 'Karte folgt nach dem Tippen');
  assert.ok(karte.every((t) => t.tippVon === undefined), 'Karte tippt nicht ein zweites Mal');
  const vorher = neu.filter((t) => t.clip && !t.kam.feld && !t.loop && t.von < feld[0].von);
  assert.ok(vorher.every((t) => (t.clip!.t1 ?? 99) <= 10 + 1e-6), 'frühere Takte zeigen nie das Tippen');
  const cues = planeSfx(neu, '', [], REEL_FPS, gesamt, caret.map((c) => c.t));
  assert.ok(cues.filter((c) => c.art.startsWith('key')).length >= 10, 'Tasten-Geräusche zum Tippen');
  const ohne = verteileAufnahme(takte, { ...aufn, tippen: undefined }, REEL_FPS, true, 7);
  assert.ok(!ohne.some((t) => t.kam.feld), 'ohne Tippen alles wie bisher');
});
