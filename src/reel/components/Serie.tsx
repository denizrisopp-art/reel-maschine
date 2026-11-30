import React from 'react';
import { AbsoluteFill, Img, spring, useVideoConfig } from 'remotion';
import { klemme } from '../planner';
import { C, SERIE, SPALTE } from '../types';

/**
 * v60: Seriennummer „Abkürzung #n“ – in jedem Bild an derselben Stelle (oben links, knapp unter
 * Instagrams freiem Bereich), Markengelb, klein. Steht immer still: Wiedererkennung statt Effekt.
 */
export const SerienMarke: React.FC<{ text: string }> = ({ text }) => (
  <div
    style={{
      position: 'absolute',
      left: SERIE.x,
      top: SERIE.y,
      fontWeight: 800,
      fontSize: 28,
      lineHeight: 1,
      letterSpacing: -0.2,
      color: C.accent,
      fontVariantNumeric: 'tabular-nums',
      textShadow: '0 2px 10px rgba(0,0,0,0.55)',
      whiteSpace: 'nowrap',
      zIndex: 20,
    }}
  >
    {text}
  </div>
);

type PovProps = {
  zeile: string;
  /** echtes Bild der Tool-Website (Screenshot oder Standbild aus der Aufnahme), unscharf dahinter */
  shot?: string;
  /** Bilder seit Beginn dieser Ansicht; Infinity = Bild 0, dann ohne jede Einblendung */
  seit: number;
  /** 0..1 über die Dauer der Eröffnung: langsamer Ranzoom des Hintergrunds */
  drift: number;
  deckkraft?: number;
};

/**
 * v60: Büro-POV-Eröffnung. Ab Bild 0 voll da: „POV:“ und die Situation groß und mittig (liegt im
 * 3:4-Ausschnitt des Profilrasters), dahinter unscharf die echte Website des Tools. Sieht in jeder
 * Folge gleich aus (Serien-Look), die Situation wechselt.
 */
export const PovEroeffnung: React.FC<PovProps> = ({ zeile, shot, seit, drift, deckkraft = 1 }) => {
  const { fps } = useVideoConfig();
  const s =
    seit === Infinity ? 1 : spring({ frame: seit, fps, config: { damping: 22, stiffness: 210, mass: 0.7 } });
  // Beim Wechsel ins Tool hebt sich die Zeile nach oben (dorthin, wo sie oben stehen bleibt) und ist
  // weg, bevor die neue Ansicht da ist: kein Doppelbild aus zwei Texten
  const weg = 1 - klemme(deckkraft, 0, 1);
  const textDeck = klemme((deckkraft - 0.78) / 0.22, 0, 1);
  const L = zeile.length;
  const fs = L <= 22 ? 100 : L <= 34 ? 92 : L <= 48 ? 82 : L <= 64 ? 72 : 64;
  if (deckkraft <= 0.001) return null;
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      {shot ? (
        <div style={{ position: 'absolute', inset: 0, opacity: deckkraft }}>
          <Img
            src={shot}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: '50% 0%',
              filter: 'blur(16px) saturate(0.9)',
              transform: `scale(${1.12 + 0.05 * klemme(drift, 0, 1)})`,
            }}
          />
          <AbsoluteFill style={{ background: 'rgba(14,14,16,0.73)' }} />
        </div>
      ) : null}
      <div
        style={{
          position: 'absolute',
          left: SPALTE.links,
          width: SPALTE.rechts - SPALTE.links,
          top: 470,
          height: 760,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'center',
          textAlign: 'center',
          gap: 22,
          color: C.ink,
          textShadow: '0 4px 22px rgba(0,0,0,0.5)',
          transform: `translateY(${(1 - s) * 26 - weg * 260}px) scale(${1 - weg * 0.14})`,
          opacity: klemme(s * 1.8, 0, 1) * textDeck,
        }}
      >
        <div
          style={{
            fontWeight: 800,
            fontSize: Math.round(fs * 0.7),
            lineHeight: 1,
            letterSpacing: -1.4,
            color: C.inkSoft,
          }}
        >
          POV:
        </div>
        <div
          style={{
            fontWeight: 800,
            fontSize: fs,
            lineHeight: 1.06,
            letterSpacing: -2.6,
            wordSpacing: '0.12em',
            textWrap: 'balance',
          }}
        >
          {zeile}
        </div>
      </div>
    </AbsoluteFill>
  );
};
