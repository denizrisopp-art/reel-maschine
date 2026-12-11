import React from 'react';
import { AbsoluteFill, Freeze, Img, OffthreadVideo, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { monoFontFamily } from '../../fonts';
import { cleanDomain, cursorBei, glatteSpalte, glatterCursor, kameraPx, klemme, lerp, nahMitte, shotGeometrie } from '../planner';
import { Aufnahme, BAR, BildMasse, BUEHNE, C, Kamera } from '../types';
import { Gefaerbt, Nummer } from './ObenText';

/** Authentic macOS-inspired crisp vector pointer with subtle drop shadow */
const Zeiger: React.FC<{ x: number; y: number; opacity: number; press: number }> = ({
  x,
  y,
  opacity,
  press,
}) => {
  if (opacity <= 0.01) return null;
  const s = 1 - press * 0.14;
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        pointerEvents: 'none',
        opacity,
        transform: `scale(${s})`,
        transformOrigin: '4px 4px',
        filter: 'drop-shadow(0 6px 12px rgba(0,0,0,0.55))',
        zIndex: 10,
      }}
    >
      <svg width="42" height="46" viewBox="0 0 28 32" fill="none">
        <path
          d="M3.5 2.5L23.5 16.5L14.2 18.2L18.4 27.6L14.6 29.3L10.4 19.9L4.2 25.4L3.5 2.5Z"
          fill="#FFFFFF"
          stroke="#0B0B0D"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
};

const KlickRing: React.FC<{ x: number; y: number; progress: number }> = ({ x, y, progress }) => {
  if (progress <= 0.01 || progress >= 0.99) return null;
  const radius = 14 + progress * 34;
  return (
    <div
      style={{
        position: 'absolute',
        left: x - radius,
        top: y - radius,
        width: radius * 2,
        height: radius * 2,
        borderRadius: '50%',
        border: `2.5px solid ${C.accent}`,
        opacity: (1 - progress) * 0.85,
        pointerEvents: 'none',
        zIndex: 9,
      }}
    />
  );
};

const Adressleiste: React.FC<{ url: string }> = ({ url }) => (
  <div
    style={{
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: BAR,
      display: 'flex',
      alignItems: 'center',
      gap: 9,
      padding: '0 22px',
      background: C.bar,
      borderBottom: `1px solid ${C.line}`,
      zIndex: 3,
    }}
  >
    {[0, 1, 2].map((i) => (
      <div
        key={i}
        style={{
          width: 11,
          height: 11,
          borderRadius: 6,
          background: 'rgba(255,255,255,0.16)',
        }}
      />
    ))}
    <div
      style={{
        marginLeft: 14,
        flex: 1,
        height: 34,
        borderRadius: 10,
        background: 'rgba(0,0,0,0.34)',
        border: `1px solid rgba(255,255,255,0.06)`,
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '0 16px',
        fontFamily: monoFontFamily,
        fontWeight: 500,
        fontSize: 21,
        color: C.inkSoft,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
      }}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" style={{ flex: 'none', opacity: 0.65 }}>
        <rect x="5" y="11" width="14" height="10" rx="2" stroke="currentColor" strokeWidth="2.2" />
        <path d="M8 11V7a4 4 0 018 0v4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
      <span>{url}</span>
    </div>
  </div>
);

type BrowserRahmenProps = {
  shot: string;
  masse: BildMasse;
  toolUrl: string;
  kam: Kamera;
  vorKam?: Kamera;
  fahrt: number;
  driftProgress: number;
  seit: number;
  // v77: 1 = Zeiger sichtbar, 0 = aus (z. B. während der Senden-Knopf seinen eigenen Zeiger zeigt)
  zeigerSicht?: number;
};

export const BrowserRahmen: React.FC<BrowserRahmenProps> = ({
  shot,
  masse,
  toolUrl,
  kam,
  vorKam,
  fahrt,
  driftProgress,
  seit,
  zeigerSicht = 1,
}) => {
  const { fps } = useVideoConfig();
  // v45: kam/vorKam sind schon ausgerichtet (richteTakteAus in Reel.tsx)
  const { W, H, Wv, hv } = shotGeometrie(masse);
  const k = kam;
  const vk = vorKam;
  const ziel = kameraPx(k, W, H, Wv, hv, driftProgress);
  const alt = vk && fahrt < 1 ? kameraPx(vk, W, H, Wv, hv, 1) : ziel;
  const c = {
    z: lerp(alt.z, ziel.z, fahrt),
    tx: lerp(alt.tx, ziel.tx, fahrt),
    ty: lerp(alt.ty, ziel.ty, fahrt),
  };

  // Optional smooth editorial pointer glide & tactile click on zoomed focus beats
  const cursorGlide = k.cursor
    ? spring({ frame: Math.max(0, seit - Math.round(0.22 * fps)), fps, config: { damping: 24, stiffness: 120, mass: 0.9 } })
    : 0;
  const clickStart = Math.round(0.65 * fps);
  const clickProgress = k.cursor?.klick
    ? klemme((seit - clickStart) / Math.round(0.35 * fps), 0, 1)
    : 0;
  const press =
    k.cursor?.klick && seit >= clickStart && seit < clickStart + Math.round(0.16 * fps)
      ? Math.sin(((seit - clickStart) / Math.round(0.16 * fps)) * Math.PI)
      : 0;

  const cx = k.cursor ? lerp(Wv * 0.84, Wv * k.cursor.x, cursorGlide) : 0;
  const cy = k.cursor ? lerp(hv * 0.88, hv * k.cursor.y, cursorGlide) : 0;

  return (
    <div
      style={{
        position: 'relative',
        width: BUEHNE.b,
        height: hv + BAR + 2,
        boxSizing: 'border-box',
        borderRadius: 24,
        overflow: 'hidden',
        background: C.panel,
        border: `1px solid ${C.lineStrong}`,
        boxShadow: '0 28px 72px rgba(0,0,0,0.58), inset 0 1px 0 rgba(255,255,255,0.12)',
      }}
    >
      <Adressleiste url={cleanDomain(toolUrl)} />
      <div
        style={{
          position: 'absolute',
          top: BAR,
          left: 0,
          width: Wv,
          height: hv,
          overflow: 'hidden',
          background: '#FFFFFF',
        }}
      >
        <Img
          src={shot}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: W,
            height: H,
            transformOrigin: '0 0',
            transform: `translate(${c.tx}px, ${c.ty}px) scale(${c.z})`,
          }}
        />
        {/* Subtle edge depth vignette inside browser viewport */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            boxShadow: 'inset 0 0 36px rgba(0,0,0,0.12)',
          }}
        />
        {k.cursor && (
          <>
            {zeigerSicht > 0.5 && <KlickRing x={cx} y={cy} progress={clickProgress} />}
            <Zeiger x={cx} y={cy} opacity={klemme(cursorGlide * 2.2, 0, 1) * zeigerSicht} press={press} />
          </>
        )}
      </div>
    </div>
  );
};

type AufnahmeRahmenProps = {
  aufn: Aufnahme;
  src: string;
  toolUrl: string;
  kam: Kamera;
  vorKam?: Kamera;
  fahrt: number;
  driftProgress: number;
  seit: number;
  /** Aufnahmezeit (s) am Anfang dieses Takts */
  t0: number;
  /** v58: Aufnahmezeit (s), über die dieser Takt nicht hinausläuft (danach steht das Bild) */
  t1?: number;
  /** v77: Sichtbarkeit des Aufnahme-Zeigers (0 bis 1) */
  zeigerSicht?: number;
};

/**
 * v31: Echte Bildschirmaufnahme der offiziellen Website im Browserfenster. Die Aufnahme läuft in
 * echter Zeit, der Zeiger folgt dem aufgezeichneten Mausweg; in Nah-Takten zieht die Kamera dem
 * Zeiger weich hinterher. Nach dem Ende der Aufnahme bleibt ihr letztes Bild stehen.
 */
export const AufnahmeRahmen: React.FC<AufnahmeRahmenProps> = ({
  aufn,
  src,
  toolUrl,
  kam,
  vorKam,
  fahrt,
  driftProgress,
  seit,
  t0,
  t1,
  zeigerSicht = 1,
}) => {
  const { fps } = useVideoConfig();
  const Wv = BUEHNE.b - 2;
  const W = Wv;
  const H = (W * aufn.hoehe) / Math.max(1, aufn.breite);
  const hv = Math.min(BUEHNE.h - BAR - 2, H);
  const letzte = Math.max(0, Math.floor(Math.min(aufn.dauer, t1 ?? Infinity) * fps) - 1);
  const lokal = Math.min(letzte, Math.max(0, Math.round(t0 * fps) + seit));
  const tRec = lokal / fps;
  // Nah-Takte: die Kamera zieht dem Zeiger weich nach; waagerecht zeigt sie die ganze Textspalte um
  // den Zeiger (v31b), damit weder mittige Überschriften noch linksbündiger Text angeschnitten werden
  const mitMaus = (k: Kamera): Kamera => {
    // v58: am Eingabefeld folgt die Kamera der Schreibmarke; links nie vor dem Feldanfang
    if (k.feld && aufn.tippen) {
      const fd = aufn.tippen.feld;
      const sicht = Wv / (W * k.z);
      const mitte = { x: fd.x + Math.min(fd.b, sicht) * 0.5, y: fd.y + fd.h / 2 };
      const g = aufn.tippen.caret?.length && tRec >= aufn.tippen.start ? glatterCursor(aufn.tippen.caret, tRec) : mitte;
      // Schreibmarke darf bis rund 80 % nach rechts wandern, erst dann rückt der Ausschnitt nach
      const x = Math.max(fd.x - 0.03 + sicht / 2, g.x - sicht * 0.3);
      const y = lerp(g.y, fd.y + fd.h / 2, 0.45);
      return { ...k, x, y };
    }
    if (!k.folgen) return k;
    const g = glatterCursor(aufn.cursor, tRec);
    const x = nahMitte(g.x, Wv / (W * k.z), glatteSpalte(aufn.spalten, tRec));
    return { ...k, x, y: lerp(g.y, 0.45, 0.2) };
  };
  const ziel = kameraPx(mitMaus(kam), W, H, Wv, hv, driftProgress);
  const alt = vorKam && fahrt < 1 ? kameraPx(mitMaus(vorKam), W, H, Wv, hv, 1) : ziel;
  const c = {
    z: lerp(alt.z, ziel.z, fahrt),
    tx: lerp(alt.tx, ziel.tx, fahrt),
    ty: lerp(alt.ty, ziel.ty, fahrt),
  };
  const m = cursorBei(aufn.cursor, tRec);
  const cx = m ? c.tx + m.x * W * c.z : 0;
  const cy = m ? c.ty + m.y * H * c.z : 0;

  return (
    <div
      style={{
        position: 'relative',
        width: BUEHNE.b,
        height: hv + BAR + 2,
        boxSizing: 'border-box',
        borderRadius: 24,
        overflow: 'hidden',
        background: C.panel,
        border: `1px solid ${C.lineStrong}`,
        boxShadow: '0 28px 72px rgba(0,0,0,0.58), inset 0 1px 0 rgba(255,255,255,0.12)',
      }}
    >
      <Adressleiste url={cleanDomain(toolUrl)} />
      <div
        style={{
          position: 'absolute',
          top: BAR,
          left: 0,
          width: Wv,
          height: hv,
          overflow: 'hidden',
          background: '#FFFFFF',
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: W,
            height: H,
            transformOrigin: '0 0',
            transform: `translate(${c.tx}px, ${c.ty}px) scale(${c.z})`,
          }}
        >
          <Freeze frame={lokal}>
            <OffthreadVideo src={src} muted style={{ position: 'absolute', left: 0, top: 0, width: W, height: H }} />
          </Freeze>
        </div>
        {m && zeigerSicht > 0 && cx > -20 && cy > -20 && cx < Wv + 20 && cy < hv + 20 && (
          <Zeiger x={cx - 5} y={cy - 4} opacity={zeigerSicht} press={0} />
        )}
      </div>
    </div>
  );
};

type PromptKarteProps = {
  text: string;
  gekuerzt: boolean;
  groesse: number;
  n: number;
  tippt: boolean;
  auswahl: number;
  kopiertAb?: number;
  driftScale: number;
};

export const PromptKarte: React.FC<PromptKarteProps> = ({
  text,
  gekuerzt,
  groesse,
  n,
  tippt,
  auswahl,
  kopiertAb,
  driftScale,
}) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const sichtbar = text.slice(0, n);
  const m = Math.min(sichtbar.length, Math.round(auswahl * sichtbar.length));

  // Cursor glides to the top-right "Kopieren" button right before kopiertAb, presses, and confirms
  const hatKopie = kopiertAb !== undefined;
  const glideStart = hatKopie ? kopiertAb - Math.round(0.45 * fps) : Infinity;
  const glide = hatKopie
    ? spring({ frame: Math.max(0, f - glideStart), fps, config: { damping: 24, stiffness: 135, mass: 0.85 } })
    : 0;
  const istKopiert = hatKopie && f >= kopiertAb;
  const kopiePop = istKopiert
    ? spring({ frame: f - kopiertAb, fps, config: { damping: 16, stiffness: 260, mass: 0.65 } })
    : 0;
  const pressFrames = Math.round(0.14 * fps);
  const press =
    hatKopie && f >= kopiertAb - Math.round(0.06 * fps) && f < kopiertAb + pressFrames
      ? Math.sin(((f - (kopiertAb - Math.round(0.06 * fps))) / (pressFrames + Math.round(0.06 * fps))) * Math.PI)
      : 0;
  const ringProgress = istKopiert ? klemme((f - kopiertAb) / Math.round(0.36 * fps), 0, 1) : 0;

  const exitStart = hatKopie ? kopiertAb + Math.round(0.24 * fps) : Infinity;
  const exitProgress = hatKopie
    ? klemme((f - exitStart) / Math.round(0.32 * fps), 0, 1)
    : 0;

  const btnX = BUEHNE.b - 118;
  const btnY = 46;
  const cursorX = lerp(BUEHNE.b - 220, btnX, glide) + exitProgress * 36;
  const cursorY = lerp(290, btnY, glide) + exitProgress * 44;
  const enterOpacity = hatKopie ? klemme((f - glideStart) / Math.round(0.14 * fps), 0, 1) : 0;
  const cursorOpacity = enterOpacity * (1 - exitProgress);

  // Smooth blink cadence independent of 30/60fps
  const caretOn = Math.floor(f / (fps * 0.34)) % 2 === 0;

  return (
    <div
      style={{
        position: 'relative',
        width: BUEHNE.b,
        boxSizing: 'border-box',
        maxHeight: BUEHNE.h,
        minHeight: 320,
        borderRadius: 24,
        border: `1.5px solid ${istKopiert ? C.successBorder : C.accentBorder}`,
        background: C.panel,
        boxShadow: '0 28px 72px rgba(0,0,0,0.56), inset 0 1px 0 rgba(255,255,255,0.10)',
        padding: '28px 36px 34px',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        transform: `scale(${driftScale})`,
      }}
    >
      {/* Header row: clean mono label + live tactile Copy button */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingBottom: 20,
          marginBottom: 22,
          borderBottom: `1px solid ${C.line}`,
        }}
      >
        <div
          style={{
            fontFamily: monoFontFamily,
            fontSize: 22,
            fontWeight: 600,
            letterSpacing: 1.4,
            color: C.accent,
          }}
        >
          PROMPT
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '10px 20px',
            borderRadius: 12,
            background: istKopiert ? C.successBg : 'rgba(255,255,255,0.06)',
            border: `1px solid ${istKopiert ? C.successBorder : C.lineStrong}`,
            color: istKopiert ? C.success : C.inkSoft,
            fontFamily: monoFontFamily,
            fontSize: 21,
            fontWeight: 600,
            transform: `scale(${1 - press * 0.06 + kopiePop * 0.02})`,
          }}
        >
          {istKopiert ? (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <path
                d="M5 13l4 4L19 7"
                stroke={C.success}
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : (
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none">
              <rect x="9" y="9" width="11" height="11" rx="2" stroke="currentColor" strokeWidth="2.1" />
              <path
                d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
              />
            </svg>
          )}
          <span>{istKopiert ? 'Kopiert' : 'Kopieren'}</span>
        </div>
      </div>

      {/* Prompt body */}
      <div
        style={{
          position: 'relative',
          fontWeight: 600,
          fontSize: groesse,
          lineHeight: 1.36,
          letterSpacing: -0.4,
          color: C.ink,
        }}
      >
        <div style={{ visibility: 'hidden' }}>{text}</div>
        <div style={{ position: 'absolute', inset: 0 }}>
          {m > 0 && (
            <span
              style={{
                background: C.auswahl,
                borderRadius: 6,
                padding: '2px 4px',
                boxDecorationBreak: 'clone',
                WebkitBoxDecorationBreak: 'clone',
              }}
            >
              {sichtbar.slice(0, m)}
            </span>
          )}
          {sichtbar.slice(m)}
          {tippt && (
            <span
              style={{
                display: 'inline-block',
                width: 4,
                height: '0.9em',
                marginLeft: 4,
                verticalAlign: '-0.08em',
                borderRadius: 2,
                background: C.accent,
                opacity: caretOn ? 1 : 0,
              }}
            />
          )}
        </div>
      </div>

      {gekuerzt && (
        <div
          style={{
            marginTop: 18,
            fontFamily: monoFontFamily,
            fontSize: 22,
            fontWeight: 500,
            color: C.muted,
          }}
        >
          Vollständig in der Beschreibung
        </div>
      )}

      {hatKopie && cursorOpacity > 0.01 && (
        <>
          <KlickRing x={btnX} y={btnY} progress={ringProgress} />
          <Zeiger x={cursorX} y={cursorY} opacity={cursorOpacity} press={press} />
        </>
      )}
    </div>
  );
};

type SchritteListeProps = {
  items: string[];
  aktiv: number;
  tool: string;
  markiert: number;
  driftScale: number;
};

export const SchritteListe: React.FC<SchritteListeProps> = ({
  items,
  aktiv,
  tool,
  markiert,
  driftScale,
}) => {
  // v51: aktiv -1 = Überblick (kein Schritt hervorgehoben); die Karte füllt die Bühne in der Höhe
  const ueberblick = aktiv < 0;
  const safeAktiv = klemme(aktiv, 0, Math.max(0, items.length - 1));
  const schrift = items.length <= 2 ? 56 : items.length === 3 ? 48 : items.length === 4 ? 42 : 38;
  return (
    <div
      style={{
        width: BUEHNE.b,
        height: BUEHNE.h - 16,
        boxSizing: 'border-box',
        borderRadius: 24,
        background: C.panel,
        border: `1px solid ${C.lineStrong}`,
        boxShadow: '0 28px 72px rgba(0,0,0,0.56), inset 0 1px 0 rgba(255,255,255,0.10)',
        padding: '32px 34px 36px',
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
        transform: `scale(${driftScale})`,
      }}
    >
      {/* Editorial header: clean text + tabular counter */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingBottom: 16,
          marginBottom: 4,
          borderBottom: `1px solid ${C.line}`,
          fontFamily: monoFontFamily,
          fontSize: 22,
          fontWeight: 600,
          letterSpacing: 1.2,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        <span style={{ color: C.muted }}>{ueberblick ? "SO GEHT'S" : 'ABLAUF'}</span>
        <span style={{ color: C.leise }}>
          {ueberblick
            ? `${String(items.length).padStart(2, '0')} ${items.length === 1 ? 'SCHRITT' : 'SCHRITTE'}`
            : `${String(safeAktiv + 1).padStart(2, '0')} / ${String(items.length).padStart(2, '0')}`}
        </span>
      </div>

      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-evenly',
          gap: 12,
        }}
      >
      {items.map((t, i) => {
        const istAktiv = !ueberblick && i === safeAktiv;
        const erledigt = !ueberblick && i < safeAktiv;
        const fokus = istAktiv ? Math.max(0.6, markiert) : 0;

        return (
          <div
            key={i}
            style={{
              position: 'relative',
              display: 'flex',
              gap: 24,
              alignItems: 'center',
              padding: items.length <= 3 ? '24px 24px' : '16px 22px',
              borderRadius: 16,
              background: istAktiv ? C.panelElevated : 'transparent',
              border: istAktiv
                ? `1.5px solid rgba(255,255,255,${(0.14 + 0.14 * fokus).toFixed(2)})`
                : '1.5px solid transparent',
              boxShadow: istAktiv ? 'inset 0 1px 0 rgba(255,255,255,0.08)' : 'none',
              opacity: ueberblick || istAktiv ? 1 : erledigt ? 0.68 : 0.36,
              transform: istAktiv ? `scale(${1 + 0.012 * fokus})` : 'scale(1)',
            }}
          >
            <Nummer n={i + 1} erledigt={erledigt} aktiv={istAktiv} />
            <div
              style={{
                fontSize: schrift,
                fontWeight: istAktiv ? 700 : 600,
                lineHeight: 1.18,
                letterSpacing: -0.6,
                color: C.ink,
              }}
            >
              <Gefaerbt text={t} tool={tool} />
            </div>
          </div>
        );
      })}
      </div>
    </div>
  );
};

type FokusKarteProps = {
  items: string[];
  aktiv: number;
  tool: string;
  toolUrl: string;
  mittig: boolean;
  seit: number;
  driftScale: number;
  /** v51: volle Höhe (Schritt-Szenen ohne Überschrift darüber) */
  hoehe?: number;
};

/**
 * v51: ohne Screenshot ein Schritt groß und allein (Nummer, Text, Fortschritt), füllt die Bühne.
 * Nur Texte aus szenen/schritte, nichts Erfundenes. Nummer und Text kommen leicht versetzt
 * mit Federung herein, wie von Hand gesetzt.
 */
export const FokusKarte: React.FC<FokusKarteProps> = ({
  items,
  aktiv,
  tool,
  toolUrl,
  mittig,
  seit,
  driftScale,
  hoehe = BUEHNE.h - 16,
}) => {
  const { fps } = useVideoConfig();
  const i = klemme(aktiv, 0, Math.max(0, items.length - 1));
  const text = items[i] || '';
  const L = text.length;
  const voll = hoehe > BUEHNE.h + 100;
  const fs = voll
    ? L <= 22 ? 90 : L <= 36 ? 80 : L <= 52 ? 70 : 60
    : L <= 22 ? 76 : L <= 36 ? 68 : L <= 52 ? 60 : 52;
  const feder = (verzug: number) =>
    spring({
      frame: Math.max(0, seit - Math.round(verzug * fps)),
      fps,
      config: { damping: 18, stiffness: 150, mass: 0.8 },
    });
  const nummerRein = feder(0.02);
  const textRein = feder(0.07);
  const ausrichtung = mittig ? 'center' : 'flex-start';
  return (
    <div
      style={{
        width: BUEHNE.b,
        height: hoehe,
        boxSizing: 'border-box',
        borderRadius: 24,
        background: C.panel,
        border: `1px solid ${C.lineStrong}`,
        boxShadow: '0 28px 72px rgba(0,0,0,0.56), inset 0 1px 0 rgba(255,255,255,0.10)',
        padding: voll ? '36px 48px 48px' : '32px 44px 40px',
        display: 'flex',
        flexDirection: 'column',
        transform: `scale(${driftScale})`,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingBottom: 16,
          borderBottom: `1px solid ${C.line}`,
          fontFamily: monoFontFamily,
          fontSize: 22,
          fontWeight: 600,
          letterSpacing: 1.2,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        <span style={{ color: C.muted }}>
          SCHRITT {String(i + 1).padStart(2, '0')} / {String(items.length).padStart(2, '0')}
        </span>
        <span style={{ color: C.leise, letterSpacing: 0.2 }}>{cleanDomain(toolUrl)}</span>
      </div>

      <div
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: ausrichtung,
          textAlign: mittig ? 'center' : 'left',
          gap: voll ? 40 : 26,
        }}
      >
        <div
          style={{
            fontFamily: monoFontFamily,
            fontWeight: 700,
            fontSize: voll ? 250 : 168,
            lineHeight: 0.9,
            letterSpacing: -6,
            color: C.ink,
            fontVariantNumeric: 'tabular-nums',
            opacity: klemme(0.4 + nummerRein * 1.2, 0, 1),
            transform: `translateY(${(1 - nummerRein) * 26}px)`,
          }}
        >
          {String(i + 1).padStart(2, '0')}
        </div>
        <div
          style={{
            fontWeight: 800,
            fontSize: fs,
            lineHeight: 1.08,
            letterSpacing: -1.6,
            wordSpacing: '0.14em',
            textWrap: 'balance',
            color: C.ink,
            maxWidth: BUEHNE.b - 88,
            opacity: klemme(0.3 + textRein * 1.3, 0, 1),
            transform: `translateY(${(1 - textRein) * 22}px)`,
          }}
        >
          <Gefaerbt text={text} tool={tool} />
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10 }}>
        {items.map((_, k) => (
          <div
            key={k}
            style={{
              flex: 1,
              height: 8,
              borderRadius: 4,
              background:
                k < i ? 'rgba(247,247,248,0.55)' : k === i ? C.ink : 'rgba(255,255,255,0.12)',
            }}
          />
        ))}
      </div>
    </div>
  );
};

/**
 * v54: Ende ohne Symbol-Schablone. Statt der großen Papierflieger-Karte liegt auf dem echten Inhalt
 * ein kleiner „Senden“-Knopf (unten in der Bühne, Seite je Reel), den der Zeiger auf leicht gebogener
 * Bahn ansteuert, kurz zögert und antippt. Bleibt im sicheren Bereich (rechts höchstens x 920).
 */
export const SendenKnopf: React.FC<{ seit: number; klick: number; dauer: number; rechts: boolean }> = ({
  seit,
  klick,
  dauer,
  rechts,
}) => {
  const { fps } = useVideoConfig();
  const ein = spring({ frame: seit, fps, config: { damping: 18, stiffness: 170, mass: 0.7 } });
  const B = 268;
  const H = 88;
  const left = rechts ? 920 - B : BUEHNE.x + 28;
  const top = BUEHNE.y + BUEHNE.h - H - 26;
  // Zeiger: Anflug auf gebogener Bahn, kurzes Zögern vor dem Klick, danach weg
  const zoegern = Math.round(0.17 * fps);
  const a0 = Math.max(0, klick - zoegern - Math.round(0.42 * fps));
  const a1 = Math.max(a0 + 1, klick - zoegern);
  const u = klemme((seit - a0) / (a1 - a0), 0, 1);
  const e = 1 - Math.pow(1 - u, 3);
  const zx = left + 62;
  const zy = top + H / 2 + 4;
  const sx = rechts ? zx - 300 : zx + 330;
  const sy = zy - 250;
  const kx = rechts ? zx - 40 : zx + 70; // Kontrollpunkt: Bahn biegt sich wie von Hand
  const ky = zy - 210;
  const bx = (1 - e) * (1 - e) * sx + 2 * (1 - e) * e * kx + e * e * zx;
  const by = (1 - e) * (1 - e) * sy + 2 * (1 - e) * e * ky + e * e * zy;
  // Zögern: winziges Nachjustieren statt Stillstand
  const nach = seit >= a1 && seit < klick ? Math.sin(((seit - a1) / zoegern) * Math.PI) : 0;
  const weg = klemme((seit - klick - Math.round(0.28 * fps)) / Math.round(0.3 * fps), 0, 1);
  const cx = bx + nach * (rechts ? -5 : 4) + weg * 34;
  const cy = by + nach * 3 + weg * 42;
  const zeigerDeck = klemme((seit - a0) / 4, 0, 1) * (1 - weg);
  const pressFrames = Math.round(0.16 * fps);
  const press =
    seit >= klick - 2 && seit < klick + pressFrames ? Math.sin(((seit - klick + 2) / (pressFrames + 2)) * Math.PI) : 0;
  const gesendet = seit >= klick ? spring({ frame: seit - klick, fps, config: { damping: 18, stiffness: 220 } }) : 0;
  const aus = klemme((dauer - seit) / 4, 0, 1);

  return (
    <AbsoluteFill style={{ pointerEvents: 'none', zIndex: 15 }}>
      <div
        style={{
          position: 'absolute',
          left,
          top,
          width: B,
          height: H,
          boxSizing: 'border-box',
          borderRadius: H / 2,
          background: 'rgba(24,24,30,0.94)',
          border: `2px solid ${gesendet > 0.5 ? 'rgba(247,247,248,0.82)' : C.lineStrong}`,
          boxShadow: '0 14px 34px rgba(0,0,0,0.5)',
          display: 'flex',
          alignItems: 'center',
          gap: 18,
          paddingLeft: 30,
          opacity: klemme(ein * 1.6, 0, 1) * aus,
          transform: `translateY(${(1 - ein) * 34}px) scale(${1 - press * 0.05})`,
        }}
      >
        <svg
          width="40"
          height="40"
          viewBox="0 0 24 24"
          fill="none"
          style={{ transform: `translate(${gesendet * 5}px, ${-gesendet * 5}px)` }}
        >
          <path
            d="M21.5 2.5 L2.8 10.2 L10.2 13.6 L13.6 21.2 Z M21.5 2.5 L10.2 13.6"
            stroke={C.ink}
            strokeWidth="1.9"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
        <div style={{ fontWeight: 700, fontSize: 36, letterSpacing: -0.6, color: C.ink }}>Senden</div>
      </div>
      <Zeiger x={cx} y={cy} opacity={zeigerDeck * aus} press={press} />
    </AbsoluteFill>
  );
};
