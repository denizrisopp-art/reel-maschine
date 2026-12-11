import React, { useEffect, useMemo, useState } from 'react';
import {
  AbsoluteFill,
  Audio,
  continueRender,
  delayRender,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { fontFamily } from './fonts';
import {
  gruppiere,
  gueltigeAufnahme,
  hash,
  klemme,
  plane,
  planeSfx,
  povZeile,
  promptForm,
  reelDuration,
  richteTakteAus,
  rollen,
  sendenKlick,
  serienMarke,
  tintenKarte,
  tippKurve,
  verteileAufnahme,
} from './reel/planner';
import { BildMasse, BUEHNE, OBEN, OBEN_MIT_SERIE, ReelProps, Szene, Tinte, Wort } from './reel/types';
import { AudioSpur } from './reel/components/AudioSpur';
import {
  AufnahmeRahmen,
  BrowserRahmen,
  FokusKarte,
  PromptKarte,
  SchritteListe,
  SendenKnopf,
} from './reel/components/BuehneKarten';
import { Fortschritt } from './reel/components/Fortschritt';
import { Hintergrund } from './reel/components/Hintergrund';
import { ObenText } from './reel/components/ObenText';
import { SafeZoneOverlay } from './reel/components/SafeZoneOverlay';
import { PovEroeffnung, SerienMarke } from './reel/components/Serie';
import { Untertitel } from './reel/components/Untertitel';

export type { ReelProps, Szene, Wort };
export { reelDuration };

const quelle = (s?: string) => (!s ? undefined : /^https?:/.test(s) ? s : staticFile(s));

// v45: verkleinerte Kantenkarte des Screenshots, damit Zooms nicht durch Wörter schneiden
const tinteVon = (img: HTMLImageElement): Tinte | undefined => {
  try {
    const gw = 320;
    const gh = Math.max(1, Math.min(2400, Math.round((gw * img.naturalHeight) / img.naturalWidth)));
    const cv = document.createElement('canvas');
    cv.width = gw;
    cv.height = gh;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    if (!ctx) return undefined;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, gw, gh);
    return tintenKarte(ctx.getImageData(0, 0, gw, gh).data, gw, gh);
  } catch {
    return undefined;
  }
};

const useBildMasse = (src?: string) => {
  const [masse, setMasse] = useState<BildMasse | null>(null);
  const [handle] = useState(() => (src ? delayRender('Screenshot-Größe') : null));
  useEffect(() => {
    if (!src || handle === null) return;
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0) {
        setMasse({ b: img.naturalWidth, h: img.naturalHeight, tinte: tinteVon(img) });
      }
      continueRender(handle);
    };
    img.onerror = () => continueRender(handle);
    img.src = src;
  }, [src, handle]);
  return masse;
};

const BuehnenFlaeche: React.FC<{ voll: boolean; obenTop: number; children: React.ReactNode }> = ({
  voll,
  obenTop,
  children,
}) => (
  <div
    style={{
      position: 'absolute',
      left: BUEHNE.x,
      top: voll ? obenTop + 8 : BUEHNE.y,
      width: BUEHNE.b,
      height: voll ? BUEHNE.y + BUEHNE.h - obenTop - 8 : BUEHNE.h,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    }}
  >
    {children}
  </div>
);

export const Reel: React.FC<ReelProps> = (p) => {
  const f = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const shot = quelle(p.screenshot);
  const masse = useBildMasse(shot);
  // v31: echte Bildschirmaufnahme der Website (falls render.mjs sie aufnehmen konnte)
  const aufn = gueltigeAufnahme(p.aufnahme);
  const aufnSrc = aufn ? quelle(aufn.datei) : undefined;

  const { takte: planTakte, szenenGrenzen, senden } = useMemo(
    () => plane(p, fps, durationInFrames, !!masse || !!aufn),
    [p, fps, durationInFrames, masse, aufn],
  );
  // v31: Website-Takte zeigen zuerst die laufende Aufnahme, danach den Screenshot
  const rohTakte = useMemo(
    () => verteileAufnahme(planTakte, aufn, fps, !!masse, hash(`${p.tool}|${p.toolUrl}|aufnahme`)),
    [planTakte, aufn, fps, masse, p.tool, p.toolUrl],
  );
  // v45: Zoom-Ausschnitte an Text- und Seitenkanten ausrichten statt mitten durch Wörter
  const takte = useMemo(
    () => (masse ? richteTakteAus(rohTakte, masse) : rohTakte),
    [rohTakte, masse],
  );
  const gruppen = useMemo(() => gruppiere(p.woerter || [], p.tool), [p.woerter, p.tool]);
  const pf = useMemo(() => promptForm(p.promptText || ''), [p.promptText]);
  const kurve = useMemo(() => tippKurve(pf.text, hash(pf.text)), [pf.text]);
  const { listeTexte } = useMemo(() => rollen(p), [p]);
  // v60: Serie „Abkürzung #n“ (nur mit Nummer) und Büro-POV-Zeile
  const marke = serienMarke(p);
  const obenTop = marke ? OBEN_MIT_SERIE : OBEN.top;
  const zeile = useMemo(() => povZeile(p), [p]);
  // v51: Ausrichtung der großen Schritt-Karte wechselt je Reel (links oder mittig)
  const kartenMittig = hash(`${p.tool}|${p.toolUrl}|mittig`) % 2 === 1;
  // v58: Tasten-Geräusche auch für das Tippen im echten Eingabefeld (Zeiten aus der Aufnahme)
  const tasten = useMemo(() => (aufn?.tippen?.caret || []).map((c) => c.t), [aufn]);
  const sfxCues = useMemo(
    () => planeSfx(takte, pf.text, kurve, fps, durationInFrames, tasten, senden),
    [takte, pf.text, kurve, fps, durationInFrames, tasten, senden],
  );

  let ti = takte.findIndex((t) => f >= t.von && f < t.bis);
  if (ti < 0) ti = takte.length - 1;
  const takt = takte[ti];
  const vor = ti > 0 ? takte[ti - 1] : undefined;

  // v51: In Schritt-Szenen ohne Screenshot füllt die große Schritt-Karte den Platz der Überschrift
  const vollKarte = (t: { inhalt: string; szenenIdx: number }) =>
    t.inhalt === 'schritt' && t.szenenIdx > 0;
  const istVoll = vollKarte(takt);

  // Keep headline anchored while its text & role remain unchanged
  let oi = ti;
  while (
    oi > 0 &&
    !takte[oi].loop &&
    !vollKarte(takte[oi - 1]) &&
    takte[oi - 1].inhalt !== 'pov' &&
    takte[oi - 1].oben.text === takt.oben.text &&
    takte[oi - 1].oben.art === takt.oben.art
  ) {
    oi--;
  }
  const obenSeit = oi === 0 ? Infinity : f - takte[oi].von;

  // Stage transition & living micro-drift so no beat ever freezes dead
  // v51: auch ein Wechsel der großen Schritt-Karte auf einen anderen Schritt bekommt einen Übergang
  const neu =
    ti > 0 &&
    (!vor ||
      vor.inhalt !== takt.inhalt ||
      !!takt.loop ||
      (takt.inhalt === 'schritt' && vor.aktiv !== takt.aktiv) ||
      (takt.inhalt === 'shot' && !!vor.clip !== !!takt.clip) ||
      // v58: Schnitt aufs Eingabefeld (Aufnahme springt zum Tippen) ist eine neue Ansicht
      (takt.inhalt === 'shot' && !!vor.kam.feld !== !!takt.kam.feld));
  const kartenWechsel =
    neu && !!vor && !takt.loop && /^(liste|schritt)$/.test(vor.inhalt) && /^(liste|schritt)$/.test(takt.inhalt);
  const seit = f - takt.von;
  const taktDauer = Math.max(1, takt.bis - takt.von);
  const driftProgress = klemme(seit / taktDauer, 0, 1);
  const driftScale = 1 + (takt.kam.dz ?? 0.014) * driftProgress;

  const rein =
    ti === 0 || !neu
      ? 1
      : spring({
          frame: seit,
          fps,
          config: takt.loop
            ? { damping: 24, stiffness: 300, mass: 0.65 }
            : { damping: 20, stiffness: 185, mass: 0.72 },
        });
  const fahrt =
    ti === 0 || neu || !vor
      ? 1
      : spring({ frame: seit, fps, config: { damping: 24, stiffness: 78, mass: 1 } });

  // v77: Ab dem Senden-Knopf gibt es nur noch dessen Zeiger; der Aufnahme-Zeiger blendet in 4 Bildern aus
  const zeigerSicht = senden && f >= senden.von ? klemme(1 - (f - senden.von) / 4, 0, 1) : 1;

  // v54: Inhalt einer Ansicht als Funktion, damit beim Wechsel die alte Ansicht darunter ausblenden kann
  const zeige = (
    takt: (typeof takte)[number],
    vor: (typeof takte)[number] | undefined,
    seit: number,
    fahrt: number,
    driftProgress: number,
    driftScale: number,
  ): React.ReactNode => {
    let inhalt: React.ReactNode = null;
    const voll = vollKarte(takt);
    if (takt.inhalt === 'shot' && takt.clip && aufn && aufnSrc) {
      inhalt = (
        <AufnahmeRahmen
          aufn={aufn}
          src={aufnSrc}
          toolUrl={p.toolUrl}
          kam={takt.kam}
          vorKam={vor?.clip ? vor.kam : undefined}
          fahrt={fahrt}
          driftProgress={driftProgress}
          seit={seit}
          t0={takt.clip.t0}
          t1={takt.clip.t1}
          zeigerSicht={zeigerSicht}
        />
      );
    } else if (takt.inhalt === 'shot' && shot && masse) {
      inhalt = (
        <BrowserRahmen
          shot={shot}
          masse={masse}
          toolUrl={p.toolUrl}
          kam={takt.kam}
          vorKam={vor?.kam}
          fahrt={fahrt}
          driftProgress={driftProgress}
          seit={seit}
          zeigerSicht={zeigerSicht}
        />
      );
    } else if (takt.inhalt === 'prompt') {
      let nZeichen = pf.text.length;
      let tippt = false;
      if (takt.tippVon !== undefined) {
        const tipp = Math.round(klemme(pf.text.length / 58, 0.85, 2.2) * fps);
        const q = klemme((f - takt.tippVon) / tipp, 0, 1);
        nZeichen = q >= 1 ? pf.text.length : kurve.filter((x) => x <= q).length;
        tippt = q < 1;
      }
      const auswahl = takt.markieren
        ? spring({ frame: seit, fps, config: { damping: 26, stiffness: 130 } })
        : 0;
      inhalt = (
        <PromptKarte
          text={pf.text}
          gekuerzt={pf.gekuerzt}
          groesse={pf.groesse}
          n={nZeichen}
          tippt={tippt}
          auswahl={auswahl}
          kopiertAb={takt.kopiertAb}
          driftScale={driftScale}
        />
      );
    } else if (takt.inhalt === 'liste' || takt.inhalt === 'shot') {
      const markiert =
        takt.kam.z > 1
          ? spring({ frame: Math.max(0, seit - Math.round(0.05 * fps)), fps, config: { damping: 20, stiffness: 170 } })
          : 0.65;
      inhalt = (
        <SchritteListe
          items={listeTexte}
          aktiv={takt.aktiv ?? 0}
          tool={p.tool}
          markiert={markiert}
          driftScale={driftScale}
        />
      );
    } else if (takt.inhalt === 'schritt') {
      // v60: Büro-POV ohne Website: leichter Ranzoom im Wechsel, damit die Karte nicht still steht
      const punch = takt.kam.z > 1.01 ? (voll ? 1 + (takt.kam.z - 1) * 0.6 : takt.kam.z) : 1;
      inhalt = (
        <FokusKarte
          items={listeTexte}
          aktiv={takt.aktiv ?? 0}
          tool={p.tool}
          toolUrl={p.toolUrl}
          mittig={kartenMittig}
          seit={seit}
          driftScale={driftScale * punch}
          hoehe={voll ? BUEHNE.y + BUEHNE.h - obenTop - 16 : undefined}
        />
      );
    }
    return inhalt;
  };

  const inhalt = zeige(takt, vor, seit, fahrt, driftProgress, driftScale);
  // v54: Kreuzblende statt Einblenden aus dem Leeren (auch beim Loop zurück auf Bild 0)
  const vorVor = ti > 1 ? takte[ti - 2] : undefined;
  const kreuz =
    neu && !!vor && vor.inhalt !== 'pov' && !kartenWechsel && rein < 0.995
      ? zeige(vor, vorVor, f - vor.von, 1, 1, 1 + (vor.kam.dz ?? 0.014))
      : null;
  const altDeck = kreuz ? klemme(1 - rein * 1.5, 0, 1) : 0;

  return (
    <AbsoluteFill style={{ fontFamily }}>
      <Hintergrund />

      {p.audio && <Audio src={quelle(p.audio)!} />}
      <AudioSpur
        cues={sfxCues}
        woerter={p.woerter || []}
        dauer={p.dauer || durationInFrames / fps}
        sfx={p.sfx}
        musik={p.musik}
      />

      {/* v60: POV-Eröffnung ab Bild 0; beim Wechsel ins Tool blendet sie mit Federung aus (kein leeres Bild) */}
      {takt.inhalt === 'pov' && (
        <PovEroeffnung
          zeile={zeile}
          shot={shot}
          seit={ti === 0 ? Infinity : seit}
          drift={driftProgress}
        />
      )}
      {takt.inhalt !== 'pov' && vor?.inhalt === 'pov' && !takt.loop && rein < 0.995 && (
        <PovEroeffnung zeile={zeile} shot={shot} seit={Infinity} drift={1} deckkraft={1 - rein} />
      )}

      <Fortschritt frame={f} gesamt={durationInFrames} szenenGrenzen={szenenGrenzen} />

      {!istVoll && takt.inhalt !== 'pov' && (
        <ObenText o={takt.oben} tool={p.tool} toolUrl={p.toolUrl} seit={obenSeit} top={obenTop} />
      )}

      {/* v54: alte Ansicht blendet unter der neuen aus, die Bühne ist nie leer */}
      {kreuz && altDeck > 0.01 && (
        <BuehnenFlaeche voll={!!vor && vollKarte(vor)} obenTop={obenTop}>
          <div style={{ opacity: altDeck }}>{kreuz}</div>
        </BuehnenFlaeche>
      )}
      <BuehnenFlaeche voll={istVoll} obenTop={obenTop}>
        <div
          style={{
            transform: `translateY(${(1 - rein) * 48}px) scale(${0.968 + 0.032 * rein})`,
            // v51: Kartenwechsel ohne Screenshot blenden nicht über eine leere Bühne
            opacity: kartenWechsel ? klemme(0.45 + rein * 1.2, 0, 1) : klemme(rein * 1.75, 0, 1),
          }}
        >
          {inhalt}
        </div>
      </BuehnenFlaeche>

      {/* v54: kleiner „Senden“-Knopf auf dem echten Inhalt, der Zeiger tippt ihn an */}
      {senden && f >= senden.von && f < senden.bis && (
        <SendenKnopf
          seit={f - senden.von}
          klick={sendenKlick(senden, fps) - senden.von}
          dauer={senden.bis - senden.von}
          rechts={senden.rechts}
        />
      )}

      <Untertitel gruppen={gruppen} />

      {marke && <SerienMarke text={marke} />}

      {p.safeZone && <SafeZoneOverlay />}
    </AbsoluteFill>
  );
};
