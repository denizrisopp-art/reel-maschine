// v31: Echte Bildschirmaufnahme der offiziellen Tool-Website.
// Läuft in GitHub Actions vor dem Render (Chrome ist dort vorinstalliert, playwright-core wird
// ohne Lockfile-Änderung nachgeladen). Bilder kommen scharf über die Chrome-Bildschirmübertragung
// (CDP-Screencast, JPEG), die Remotion-eigene ffmpeg-Datei macht daraus ein MP4 mit 30 fps.
// Headless zeigt keinen Mauszeiger: Der Mausweg wird gespeichert, die Vorlage zeichnet ihn nach.
// Schlägt etwas fehl (fremde Domain, Login- oder Prüfseite, leere Seite, Zeitlimit), kommt null
// zurück und das Reel nimmt wie bisher Screenshot bzw. Schritt-Karten. Es wird nie geklickt.
// v58: Hat die Seite ein freies Eingabefeld (Chat-Feld, Textfeld) im Hauptbereich, tippt die Aufnahme
// am Ende den Anfang des Prompts mit unregelmäßigem Tempo hinein. Enter wird nie gedrückt, nichts
// abgeschickt, kein Konto. Geht dabei etwas schief (Fenster, andere Adresse, Feld bleibt leer), wird
// die Aufnahme vor dem Tippen abgeschnitten.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const BREITE = 1120;
const HOEHE = 780;
// Cookie-Hinweis: zuerst ablehnen bzw. nur Notwendiges, sonst schließen, sonst ausblenden
const ABLEHNEN =
  /^(alle\s+)?(ablehnen|alle ablehnen|nur (notwendige|erforderliche|essenzielle)( cookies)?( (akzeptieren|zulassen|erlauben))?|notwendige cookies|optionale cookies ablehnen|reject|reject all|decline|decline all|necessary only|only necessary|use necessary cookies only|reject optional cookies)$/i;
const SCHLIESSEN = /^(schließen|close|×|✕|x|dismiss|später|not now|nein danke|no thanks)$/i;
const SPERRE =
  /captcha|verify you are human|are you a robot|access denied|attention required|just a moment|checking your browser|unusual traffic|bestätigen sie, dass sie ein mensch|zugriff verweigert|enable javascript and cookies/i;
// v76: Sperr- und Bot-Prüfseiten (z. B. Cloudflare-Seite von canva.com am 07.12.: „Du kannst bald
// wieder designen“, Ray ID, Prüfkästchen im iframe). Nie anklicken, sondern verwerfen.
const SPERRE_V76 =
  /ray id|cloudflare|performing security verification|security (check|verification)|sicherheitsüberprüfung|verifying you are human|bot (protection|detection)|request (was )?blocked|zugriff (wurde )?blockiert|you have been blocked|sorry, you have been blocked|du kannst bald wieder|too many requests|zu viele anfragen|please wait while we verify|ddos protection/i;
const PRUEF_FRAME = /challenges\.cloudflare\.com|turnstile|hcaptcha\.com|recaptcha|geo\.captcha-delivery\.com|arkoselabs|perimeterx|px-captcha/i;
const LOGIN_PFAD = /\/(login|log-in|signin|sign-in|sign_in|auth|anmelden|account\/login|sso)(\/|$|\?)/i;
const LOGIN_WORT = /(anmelden|einloggen|log in|login|sign in|registrieren|sign up|konto erstellen|create account|weiter mit google|continue with google)/i;
const COOKIE_CSS = `#onetrust-banner-sdk,#onetrust-consent-sdk,#CybotCookiebotDialog,#usercentrics-root,#usercentrics-cmp-ui,#cookiebanner,#cookie-banner,#cookie-consent,.cc-window,.cookie-banner,.cookie-consent,.cky-consent-container,#didomi-host,#truste-consent-track,.osano-cm-window,[id^="sp_message_container"],[class*="CookieBanner"],[class*="cookie-banner"],[class*="cookieBanner"],[aria-label*="cookie" i][role="dialog"],[aria-label*="cookie" i][role="region"],[aria-label*="cookie" i][role="alertdialog"]{display:none!important}`;

const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const wurzel = (h) => h.replace(/^www\./, '').split('.').slice(-2).join('.');

const ffmpegPfad = () => {
  for (const p of [
    'node_modules/@remotion/compositor-linux-x64-gnu/ffmpeg',
    'node_modules/@remotion/compositor-linux-x64-musl/ffmpeg',
  ]) {
    if (fs.existsSync(p)) return { bin: path.resolve(p), lib: path.resolve(path.dirname(p)) };
  }
  return { bin: 'ffmpeg', lib: '' };
};

// v58: Anfang des Prompts zum Tippen (höchstens rund 64 Zeichen, an Satz- oder Wortgrenze)
export const tippTextVon = (prompt) => {
  const s = String(prompt || '').replace(/\s+/g, ' ').trim();
  if (s.length <= 64) return s;
  const cut = s.slice(0, 64);
  const satz = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  if (satz >= 30) return cut.slice(0, satz + 1);
  return cut.slice(0, Math.max(0, cut.lastIndexOf(' '))).replace(/[,;:\s]+$/, '');
};

export async function aufnehmen({ url, woerter = [], tool = '', ziel, limitMs = 52000, prompt = '' }) {
  const tippText = tippTextVon(prompt);
  let pw;
  try {
    pw = await import('playwright-core');
  } catch {
    console.log('Bildschirmaufnahme übersprungen: playwright-core fehlt');
    return null;
  }
  const start = Date.now();
  const opts = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
  let browser;
  try {
    browser = await pw.chromium.launch({ headless: true, args: ['--hide-scrollbars'], ...opts });
  } catch (e) {
    console.log('Bildschirmaufnahme übersprungen: Chrome startet nicht:', e.message.split('\n')[0]);
    return null;
  }
  const tmp = fs.mkdtempSync(path.join(ziel, '.aufnahme-'));
  let ergebnis = null;
  let abgebrochen = false;
  const notbremse = setTimeout(() => {
    abgebrochen = true;
    browser.close().catch(() => {});
  }, limitMs);
  try {
    const context = await browser.newContext({
      viewport: { width: BREITE, height: HOEHE },
      deviceScaleFactor: 1,
      locale: 'de-DE',
      timezoneId: 'Europe/Berlin',
      extraHTTPHeaders: { 'Accept-Language': 'de-DE,de;q=0.9,en;q=0.6' },
    });
    const page = await context.newPage();
    const antwort = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    // v76: Sperr-Antwort des Servers (403/429/503 mit Bot-Schutz) gleich merken
    const httpStatus = antwort ? antwort.status() : 0;
    const httpKopf = antwort ? await antwort.allHeaders().catch(() => ({})) : {};
    const botSchutz = !!(httpKopf['cf-ray'] || httpKopf['cf-mitigated'] || /cloudflare|akamai|ddos-guard/i.test(httpKopf.server || ''));
    await page.waitForLoadState('load', { timeout: 8000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
    await warte(800);

    // v72: Startstelle merken (oben, außer die Adresse zeigt mit #anker auf einen Abschnitt)
    const anker = await page.evaluate(() => (location.hash ? Math.round(scrollY) : 0)).catch(() => 0);

    // Cookie-Hinweis: ablehnen oder schließen (auch in iframes), danach alles Übrige ausblenden.
    // v72: nur Knöpfe, die schon im Bild liegen und zu einem Hinweis-Fenster gehören. Ein Klick auf
    // einen Knopf außerhalb des Bildes scrollt die Seite dorthin (so landete die Aufnahme am 02.12.
    // in der Fußzeile von elevenlabs.io).
    let cookie = '-';
    for (const muster of [ABLEHNEN, SCHLIESSEN]) {
      if (cookie !== '-') break;
      for (const frame of page.frames()) {
        const alle = frame.getByRole('button', { name: muster });
        const anzahl = Math.min(4, await alle.count().catch(() => 0));
        for (let i = 0; i < anzahl && cookie === '-'; i++) {
          const knopf = alle.nth(i);
          if (!(await knopf.isVisible({ timeout: 300 }).catch(() => false))) continue;
          if (!(await imBild(knopf)) || !(await inHinweis(knopf, frame !== page.mainFrame()))) continue;
          await knopf.click({ timeout: 1500, noWaitAfter: true }).catch(() => {});
          cookie = muster === ABLEHNEN ? 'abgelehnt' : 'geschlossen';
        }
        if (cookie !== '-') break;
      }
    }
    await page.addStyleTag({ content: COOKIE_CSS }).catch(() => {});
    await warte(600);
    // v72: neu geöffnete Fenster schließen, die Aufnahme bleibt auf der Ausgangsseite
    for (const p of context.pages()) if (p !== page) await p.close().catch(() => {});

    // Nur die offizielle Website, keine Login-, Prüf- oder leere Seite
    const pruefe = async () => {
      const host = new URL(page.url()).hostname;
      const sollHost = new URL(url).hostname;
      const info = await page
        .evaluate(() => {
          const sichtbar = (el) => {
            const r = el.getBoundingClientRect();
            const s = getComputedStyle(el);
            return r.width > 2 && r.height > 2 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05;
          };
          const pw = [...document.querySelectorAll('input[type="password"]')].some(sichtbar);
          // großes Fenster (Dialog) über der Seite?
          let dialog = '';
          for (const el of document.querySelectorAll('[role="dialog"],[aria-modal="true"],dialog[open]')) {
            if (!sichtbar(el)) continue;
            const r = el.getBoundingClientRect();
            if (r.width * r.height > 0.22 * innerWidth * innerHeight) dialog += ' ' + (el.innerText || '').slice(0, 400);
          }
          // sichtbare Bausteine im ersten Bildschirm (Chat-Oberflächen haben wenig Text, aber viele Elemente)
          let elemente = 0;
          for (const el of document.querySelectorAll('body *')) {
            const r = el.getBoundingClientRect();
            if (r.width < 8 || r.height < 8 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
            if (sichtbar(el)) elemente++;
            if (elemente > 400) break;
          }
          // v76: freie Eingabe sichtbar? (Chat-Tools haben wenig Text, sind aber keine Sperrseite)
          const eingabe = [...document.querySelectorAll('textarea,[contenteditable="true"],input[type="text"],input:not([type])')].some(sichtbar);
          return { text: document.body?.innerText || '', pw, dialog, elemente, eingabe };
        })
        .catch(() => ({ text: '', pw: false, dialog: '', elemente: 0, eingabe: false }));
      if (wurzel(host) !== wurzel(sollHost)) return `fremde Domain ${host}`;
      if (LOGIN_PFAD.test(new URL(page.url()).pathname)) return 'Login-Seite';
      if (info.pw) return 'Passwortfeld sichtbar';
      if (info.dialog && LOGIN_WORT.test(info.dialog)) return 'Login-Fenster';
      if (info.dialog) return 'Fenster über der Seite';
      if (SPERRE.test(info.text.slice(0, 3000))) return 'Prüfseite';
      // v76: Sperrseite erkennen (Text, Prüf-iframe, Server-Antwort), Seite wird nie angeklickt
      // Sperrseiten sind kurz; lange Seiten (z. B. mit unsichtbarem reCAPTCHA im Formular) bleiben
      const kurz = info.text.trim().length < 3000;
      if (kurz && SPERRE_V76.test(info.text)) return 'Sperrseite (Text)';
      if (kurz && !info.eingabe && page.frames().some((fr) => PRUEF_FRAME.test(fr.url())))
        return 'Sperrseite (Prüf-Fenster)';
      if ([401, 403, 429, 503].includes(httpStatus) && (botSchutz || info.text.trim().length < 1500))
        return `Sperrseite (HTTP ${httpStatus})`;
      const zeichen = info.text.trim().length;
      if (zeichen < 30 || (zeichen < 150 && info.elemente < 10))
        return `leere Seite (${zeichen} Zeichen, ${info.elemente} Elemente)`;
      return '';
    };
    let grund = await pruefe();
    if (grund && /Fenster/.test(grund)) {
      // ein Hinweisfenster einmal mit Escape schließen, dann erneut prüfen
      await page.keyboard.press('Escape').catch(() => {});
      await warte(600);
      grund = await pruefe();
    }
    if (grund) {
      // v76: im Actions-Log eindeutig: „abgebrochen: Sperrseite“
      console.log(/^(Sperrseite|Prüfseite)/.test(grund) ? `Bildschirmaufnahme abgebrochen: ${grund}` : `Bildschirmaufnahme verworfen: ${grund}`);
      await context.close();
      return null;
    }

    // v72: Aufnahme beginnt immer an der Startstelle (oben bzw. am #anker), nie in der Fußzeile.
    // Ein Fokus (z. B. Newsletter-Feld unten) wird gelöst, sonst springt die Seite wieder hin.
    let masse = await seitenMasse(page);
    const startY = Math.min(anker, masse.grenze);
    await page
      .evaluate((y) => {
        document.activeElement?.blur?.();
        window.scrollTo({ top: y, left: 0, behavior: 'instant' });
      }, startY)
      .catch(() => {});
    await warte(350);
    masse = await seitenMasse(page);
    // v58: freies Eingabefeld für den Prompt merken (nur im Bild, nie Suche, E-Mail, Newsletter, Login)
    const feld = tippText ? await findeEingabe(page, masse.fussTop) : null;

    // Standbild der sauberen Seite (Ersatz, falls n8n keinen Screenshot liefert)
    const bild = 'aufnahme-bild.png';
    await page.screenshot({ path: path.join(ziel, bild), type: 'png' }).catch(() => {});
    await page.mouse.move(BREITE * 0.62, HOEHE * 0.58);
    await warte(250);

    // Ab hier wird aufgenommen
    const cdp = await context.newCDPSession(page);
    const bilder = [];
    cdp.on('Page.screencastFrame', (e) => {
      bilder.push({ data: e.data, ts: e.metadata?.timestamp ?? Date.now() / 1000 });
      cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {});
    });
    const t0 = Date.now() / 1000;
    await cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 92,
      maxWidth: BREITE,
      maxHeight: HOEHE,
      everyNthFrame: 1,
    });

    const cursor = [];
    let mx = BREITE * 0.62;
    let my = HOEHE * 0.58;
    const jetzt = () => Date.now() / 1000 - t0;
    const merke = () =>
      cursor.push({ t: +jetzt().toFixed(3), x: +(mx / BREITE).toFixed(4), y: +(my / HOEHE).toFixed(4) });
    merke();
    // Textspalte rund um den Zeiger (links/rechts als Anteil der Breite): Die Vorlage legt den
    // Nah-Ausschnitt so, dass er keine Überschrift oder Zeile mittendurch schneidet
    const spalten = [];
    const merkeSpalte = async () => {
      const t = +jetzt().toFixed(3);
      const sp = await textSpalte(page, my, HOEHE * 0.3);
      if (sp) spalten.push({ t, l: +(sp.l / BREITE).toFixed(4), r: +(sp.r / BREITE).toFixed(4) });
    };
    await merkeSpalte();
    // Maus wie von Hand: leicht gebogene Bahn, weich beschleunigt, kurzes Zögern am Ziel
    const fahre = async (zx, zy, ms) => {
      const sx = mx;
      const sy = my;
      const schritte = Math.max(10, Math.round(ms / 33));
      const bogen = (Math.random() < 0.5 ? -1 : 1) * Math.min(110, Math.hypot(zx - sx, zy - sy) * 0.16);
      const nx = -(zy - sy);
      const ny = zx - sx;
      const l = Math.hypot(nx, ny) || 1;
      for (let i = 1; i <= schritte; i++) {
        const t = i / schritte;
        const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        mx = sx + (zx - sx) * e + (nx / l) * bogen * Math.sin(Math.PI * t);
        my = sy + (zy - sy) * e + (ny / l) * bogen * Math.sin(Math.PI * t);
        await page.mouse.move(mx, my);
        merke();
        await warte(ms / schritte);
      }
      await warte(260 + Math.random() * 220);
      merke();
    };
    const scrolle = async (dy, ms) => {
      const schritte = Math.max(8, Math.round(ms / 33));
      for (let i = 0; i < schritte; i++) {
        // weich anfahren und abbremsen wie mit dem Mausrad
        const g = Math.sin((Math.PI * (i + 0.5)) / schritte) * (Math.PI / 2);
        await page.mouse.wheel(0, (dy / schritte) * g);
        await warte(ms / schritte);
        if (i === Math.floor(schritte / 2)) await merkeSpalte();
      }
      merke();
      await merkeSpalte();
    };

    // v72: Scrollen nur im Hauptbereich, nie bis in die Fußzeile. Liegt weiter unten eine echte
    // Oberfläche (Eingabefeld, Demo-Video, großes Bild der App), fährt die Seite genau dorthin.
    // Ist kein Platz mehr, bleibt die Seite stehen und nur die Maus bewegt sich (die Vorlage zoomt mit).
    const gescrollt = [];
    const scrolleKlug = async (standard, ms) => {
      masse = await seitenMasse(page);
      const y0 = await page.evaluate(() => scrollY).catch(() => 0);
      let dy = standard;
      let wohin = 'weiter';
      if (masse.innen) {
        // Seite scrollt in einem inneren Bereich (Chat-Apps): wie bisher, ohne Fußzeilen-Messung
        await scrolle(dy, ms);
        gescrollt.push(`${dy} innen`);
        return true;
      }
      const ob = await findeOberflaeche(page, masse.fussTop);
      if (ob) {
        dy = Math.round(ob.mitte - HOEHE * 0.45);
        wohin = ob.art;
      }
      dy = Math.round(Math.min(dy, masse.grenze - y0, 700));
      if (dy < 60) {
        gescrollt.push('0');
        return false;
      }
      await scrolle(dy, ms);
      gescrollt.push(`${dy} ${wohin}`);
      return true;
    };

    await warte(650);
    merke();
    const ziel1 = await findeZiel(page, woerter, undefined, tool, masse.fussTop);
    if (ziel1) await fahre(ziel1.x, ziel1.y, 950);
    else await fahre(BREITE * 0.38, HOEHE * 0.42, 950);
    await merkeSpalte();
    await warte(650);
    merke();
    const s1 = await scrolleKlug(340, 1500);
    await warte(s1 ? 800 : 300);
    merke();
    const ziel2 = await findeZiel(page, woerter, ziel1?.text, tool, masse.fussTop);
    if (ziel2) await fahre(ziel2.x, ziel2.y, 850);
    else await fahre(BREITE * 0.56, HOEHE * 0.5, 850);
    await merkeSpalte();
    await warte(550);
    merke();
    const s2 = await scrolleKlug(300, 1300);
    // ohne Scrollen eine kurze, ruhige Bewegung in der Nähe, damit das Bild nicht steht
    if (!s2) await fahre(Math.min(BREITE * 0.8, Math.max(BREITE * 0.2, mx + (Math.random() < 0.5 ? -1 : 1) * 90)), Math.min(HOEHE * 0.75, my + 45), 1000);
    await warte(900);
    merke();

    // v58: zum Schluss den Anfang des Prompts ins echte Feld tippen (wie ein Mensch, nie abschicken)
    let tippen = null;
    let tippVon = null;
    let tippInfo = feld ? '' : tippText ? 'kein freies Feld' : 'kein Prompt';
    if (feld) {
      try {
        const urlVorher = page.url().split('#')[0];
        let fr = await feldRahmen(page);
        if (fr && (fr.top < 50 || fr.bottom > HOEHE - 30)) {
          // Feld liegt nach dem Scrollen außerhalb: ruhig zurückscrollen (Mausrad wirkt auch in
          // Seiten, die nur innen scrollen, z. B. meta.ai)
          await scrolle(Math.round(fr.top + fr.height / 2 - HOEHE * 0.45), 900);
          await warte(300);
          fr = await feldRahmen(page);
        }
        if (fr && (fr.top < 24 || fr.bottom > HOEHE - 6)) {
          // Mausrad hat nicht gereicht (anderer Scrollbereich unter der Maus): weich ins Bild holen
          await page
            .evaluate(() => document.querySelector('[data-reel-feld]')?.scrollIntoView({ block: 'center', behavior: 'smooth' }))
            .catch(() => {});
          await warte(900);
          merke();
          fr = await feldRahmen(page);
        }
        if (!fr || fr.top < 24 || fr.bottom > HOEHE - 6) throw new Error('Feld nicht im Bild');
        tippVon = +jetzt().toFixed(3);
        const kx = fr.left + Math.min(fr.width * 0.22, 170);
        const ky = fr.top + Math.min(fr.height / 2, 24);
        await fahre(kx, ky, 760);
        const fokus = await page
          .evaluate(() => {
            const el = document.querySelector('[data-reel-feld]');
            if (!el) return false;
            // keine roten Rechtschreib-Wellen unter dem Prompt (Headless-Chrome prüft englisch)
            el.setAttribute('spellcheck', 'false');
            el.focus({ preventScroll: true });
            return document.activeElement === el || el.contains(document.activeElement);
          })
          .catch(() => false);
        if (!fokus) throw new Error('Feld nimmt keinen Fokus');
        await warte(200 + Math.random() * 120);
        // Maus ein Stück aus der Zeile, damit sie den Text nicht verdeckt
        await fahre(Math.min(BREITE - 20, kx + 50 + Math.random() * 50), Math.min(HOEHE - 10, fr.bottom + 20), 360);
        const caret = [];
        const start = +jetzt().toFixed(3);
        const zufallsWarte = (vor) => {
          let ms = 34 + Math.random() * 54;
          if (vor === ' ') ms *= 1.3;
          if (/[,;:]/.test(vor)) ms *= 2.1;
          if (/[.!?]/.test(vor)) ms *= 2.8;
          if (Math.random() < 0.05) ms += 160 + Math.random() * 220; // kurzes Zögern
          return ms;
        };
        for (let i = 0; i < tippText.length; i++) {
          const ch = tippText[i];
          // Zeichen, die in Chat-Feldern Menüs öffnen (/, @, #), nur als Text einfügen; Enter kommt nie vor
          if (/[\/@#\\]/.test(ch)) await page.keyboard.insertText(ch);
          else await page.keyboard.type(ch);
          const c = await caretLage(page);
          caret.push({
            t: +jetzt().toFixed(3),
            x: +((c ? c.x : fr.left + fr.width * 0.5) / BREITE).toFixed(4),
            y: +((c ? c.y : fr.top + fr.height / 2) / HOEHE).toFixed(4),
          });
          await warte(zufallsWarte(ch));
          if (abgebrochen) throw new Error('Zeitlimit');
        }
        const ende = +jetzt().toFixed(3);
        await warte(450);
        // Prüfen: gleiche Adresse, kein Fenster, Text steht wirklich im Feld
        const drin = await page
          .evaluate(() => {
            const el = document.querySelector('[data-reel-feld]');
            if (!el) return '';
            return String(/^(TEXTAREA|INPUT)$/.test(el.tagName) ? el.value : el.innerText || '');
          })
          .catch(() => '');
        const probe = tippText.slice(0, 12).replace(/\s+/g, ' ');
        if (page.url().split('#')[0] !== urlVorher) throw new Error('Adresse hat sich geändert');
        if (!drin.replace(/\s+/g, ' ').includes(probe)) throw new Error('Text steht nicht im Feld');
        const grundDanach = await pruefe();
        if (grundDanach) throw new Error(grundDanach);
        await fahre(Math.min(BREITE - 30, mx + 60 + Math.random() * 40), Math.min(HOEHE - 20, my + 26), 650);
        await warte(800);
        merke();
        tippen = {
          von: tippVon,
          start,
          ende,
          feld: {
            x: +(fr.left / BREITE).toFixed(4),
            y: +(fr.top / HOEHE).toFixed(4),
            b: +(fr.width / BREITE).toFixed(4),
            h: +(fr.height / HOEHE).toFixed(4),
          },
          caret,
          text: tippText,
        };
        tippInfo = `${tippText.length} Zeichen in ${feld.art} „${feld.text}“ (${(ende - start).toFixed(1)} s)`;
      } catch (e) {
        tippInfo = `abgebrochen: ${String(e.message || e).split('\n')[0]}`;
        tippen = null;
      }
    }
    // Ohne gültiges Tippen endet die Aufnahme vor dem Weg zum Feld (nichts Halbes im Reel)
    const dauer = +(tippen || tippVon === null ? jetzt() : tippVon).toFixed(3);
    await cdp.send('Page.stopScreencast').catch(() => {});
    await warte(150);
    await context.close();
    if (abgebrochen) throw new Error('Zeitlimit');

    if (bilder.length < 4) {
      console.log('Bildschirmaufnahme verworfen: zu wenige Bilder', bilder.length);
      return null;
    }
    // Einzelbilder zu einem gleichmäßigen 30-fps-Video: je Videobild das zuletzt übertragene Bild
    bilder.sort((a, b) => a.ts - b.ts);
    const quellen = bilder.map((b, i) => {
      const datei = path.join(tmp, `q${String(i).padStart(4, '0')}.jpg`);
      fs.writeFileSync(datei, Buffer.from(b.data, 'base64'));
      return { datei, t: i === 0 ? 0 : b.ts - t0 };
    });
    const anzahl = Math.max(2, Math.floor(dauer * 30));
    let qi = 0;
    for (let k = 0; k < anzahl; k++) {
      while (qi + 1 < quellen.length && quellen[qi + 1].t <= k / 30 + 1e-4) qi++;
      fs.linkSync(quellen[qi].datei, path.join(tmp, `v${String(k).padStart(5, '0')}.jpg`));
    }
    const ff = ffmpegPfad();
    execFileSync(
      ff.bin,
      [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-framerate', '30', '-i', path.join(tmp, 'v%05d.jpg'),
        '-vf', `scale=${BREITE}:${HOEHE}:flags=lanczos:in_range=full:out_range=limited,format=yuv420p`,
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-g', '15', '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart',
        path.join(ziel, 'aufnahme.mp4'),
      ],
      { stdio: 'inherit', env: { ...process.env, LD_LIBRARY_PATH: [ff.lib, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':') } },
    );
    const dauerVideo = +(anzahl / 30).toFixed(3);
    ergebnis = {
      datei: 'aufnahme.mp4',
      bild: fs.existsSync(path.join(ziel, bild)) ? bild : undefined,
      breite: BREITE,
      hoehe: HOEHE,
      dauer: dauerVideo,
      cursor: cursor.filter((c) => c.t <= dauerVideo + 0.05),
      spalten: spalten.filter((c) => c.t <= dauerVideo + 0.05),
      // v58: Abschnitt, in dem der Prompt ins echte Feld getippt wird (Zeiten in s der Aufnahme)
      tippen: tippen && tippen.ende <= dauerVideo + 0.05 ? tippen : undefined,
    };
    console.log(
      `Bildschirmaufnahme: ${dauerVideo.toFixed(1)} s, ${bilder.length} Bilder, Cookie ${cookie}, Start ${startY}, Grenze ${masse.innen ? 'innen' : masse.grenze}, Scroll ${gescrollt.join(' / ')}, Ziele: ${ziel1?.text || '-'} / ${ziel2?.text || '-'}, Tippen: ${tippInfo}, Spalten ${spalten.map((x) => `${x.l.toFixed(2)}-${x.r.toFixed(2)}`).join(' ')} (${Date.now() - start} ms)`,
    );
  } catch (e) {
    console.log('Bildschirmaufnahme fehlgeschlagen:', String(e.message || e).split('\n')[0]);
    ergebnis = null;
  } finally {
    clearTimeout(notbremse);
    await browser.close().catch(() => {});
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return ergebnis;
}

// Allerweltswörter, Tool-Name und Login-Knöpfe taugen nicht als Ziel für die Maus
const STOPP = new Set(
  ('öffnen öffne klicken klicke tippe tippen wähle wählen gehe gehen dann dein deine deinen deinem deiner hier jetzt ' +
    'mehr alle über unter für mit ohne auch oben unten links rechts schick schicke reel diese dieser dieses einen eine ' +
    'einem neue neuen neues direkt einfach danach sofort button knopf menü seite kannst wird werden schon noch nicht ' +
    'damit dafür davon was wie wer wann warum')
    .split(' '),
);
const NIE = /newsletter|e-?mail|anmelden|einloggen|log ?in|sign ?in|sign ?up|registrieren|konto|account|cookie|herunterladen|download|install|kaufen|buy|preise|pricing|abonn|subscribe|datenschutz|privacy|impressum/i;

// v72: Bereiche, in denen die Maus nie ein Ziel sucht (Fußzeile, Menüs, Navigation)
const AUSSEN = 'footer, [role="contentinfo"], nav, [role="navigation"], [role="menu"], [role="menubar"]';

// v72: Knopf liegt vollständig im sichtbaren Bild (Klick scrollt dann nicht)
async function imBild(knopf) {
  const b = await knopf.boundingBox().catch(() => null);
  return !!b && b.width > 4 && b.height > 4 && b.y >= -2 && b.y + b.height <= HOEHE + 2 && b.x >= -2 && b.x + b.width <= BREITE + 2;
}

// v72: Knopf gehört zu einem Hinweis-Fenster (fest stehend, Dialog oder als Cookie-Hinweis benannt)
async function inHinweis(knopf, imIframe) {
  if (imIframe) return true;
  return knopf
    .evaluate((el) => {
      for (let e = el; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
        const s = getComputedStyle(e);
        if (s.position === 'fixed' || s.position === 'sticky') return true;
        if (e.tagName === 'DIALOG' || /dialog/.test(e.getAttribute('role') || '') || e.getAttribute('aria-modal') === 'true') return true;
        const name = `${e.id || ''} ${typeof e.className === 'string' ? e.className : ''} ${e.getAttribute('aria-label') || ''}`;
        if (/cookie|consent|gdpr|cmp|privacy|datenschutz|onetrust|usercentrics|didomi|banner/i.test(name)) return true;
      }
      return false;
    })
    .catch(() => false);
}

// v72: Seitenmaße. fussTop = Anfang der Fußzeile (Seitenkoordinate), grenze = weitester Scrollstand,
// bei dem noch keine Fußzeile im Bild ist. innen = die Seite selbst scrollt nicht (Chat-Apps).
async function seitenMasse(page) {
  return page
    .evaluate(() => {
      const vh = innerHeight;
      const H = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0);
      let fuss = H;
      for (const el of document.querySelectorAll('footer, [role="contentinfo"]')) {
        if (el.closest('article, [role="article"], dialog, [role="dialog"]')) continue;
        const r = el.getBoundingClientRect();
        if (r.height < 80 || r.width < innerWidth * 0.5) continue;
        const top = r.top + scrollY;
        if (top < H * 0.35) continue; // kleine Fußzeilen weiter oben (z. B. in Karten) zählen nicht
        fuss = Math.min(fuss, top);
      }
      // ohne erkennbare Fußzeile auf langen Seiten das letzte Viertel meiden
      if (fuss >= H && H > vh * 3) fuss = H * 0.75;
      return {
        H: Math.round(H),
        fussTop: Math.round(fuss),
        grenze: Math.round(Math.max(0, Math.min(H - vh, fuss - vh))),
        innen: H - vh < 40,
      };
    })
    .catch(() => ({ H: 0, fussTop: 1e9, grenze: 0, innen: true }));
}

// v72: nächste echte Oberfläche unterhalb der Bildmitte im Hauptbereich (Eingabefeld, Video,
// Canvas, großes Bild der App). mitte = Höhe ihrer Mitte relativ zum sichtbaren Bild.
async function findeOberflaeche(page, fussTop) {
  return page
    .evaluate(
      ({ fussTop, aussen }) => {
        let best = null;
        for (const el of document.querySelectorAll('textarea, [contenteditable="true"], input[type="text"], input[type="search"], video, canvas, img')) {
          if (el.closest(aussen)) continue;
          const s = getComputedStyle(el);
          if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity < 0.1) continue;
          const r = el.getBoundingClientRect();
          const eingabe = /^(TEXTAREA|INPUT)$/.test(el.tagName) || el.isContentEditable;
          const gross = eingabe ? r.width >= 300 && r.height >= 36 : r.width >= 360 && r.height >= 200 && r.width < innerWidth * 0.95;
          if (!gross) continue;
          if (r.top + scrollY + r.height > fussTop) continue;
          const mitte = r.top + r.height / 2;
          if (mitte < innerHeight * 0.6) continue; // schon im Bild oder schon vorbei
          const punkte = (eingabe ? 3 : el.tagName === 'VIDEO' ? 2.5 : 2) - (mitte / innerHeight) * 0.5;
          if (!best || punkte > best.punkte) best = { mitte, punkte, art: eingabe ? 'Eingabe' : el.tagName.toLowerCase() };
        }
        return best;
      },
      { fussTop, aussen: AUSSEN },
    )
    .catch(() => null);
}

// Ziel für die Maus: zuerst ein Knopf oder Link mit einem Wort aus Szenen-Titeln oder Schritten,
// sonst das Eingabefeld (Chat-Tools) oder ein großes Bild der Oberfläche, sonst ein Knopf nahe der
// Bildmitte. Bevorzugt mittig gelegene Ziele. v72: nie in Fußzeile, Navigation oder Menüleiste.
async function findeZiel(page, woerter, ausser, tool = '', fussTop = 1e9) {
  const toolWoerter = String(tool).toLowerCase().split(/\s+/);
  const begriffe = [
    ...new Set(
      woerter
        .flatMap((w) => String(w).split(/[\s,.:;!?„“"()/]+/))
        .map((w) => w.toLowerCase())
        .filter((w) => w.length >= 4 && !STOPP.has(w) && !toolWoerter.includes(w)),
    ),
  ];
  return page
    .evaluate(
      ({ begriffe, ausser, nie, aussen, fussTop }) => {
        const NIE_RE = new RegExp(nie, 'i');
        const kandidaten = [
          ...document.querySelectorAll(
            'a, button, [role="button"], [role="tab"], textarea, input[type="text"], input[type="search"], input:not([type]), [contenteditable="true"], video, canvas, img',
          ),
        ];
        let best = null;
        for (const el of kandidaten) {
          // v72: Fußzeile, Navigation, Menüs und schmale Kopfleisten sind kein Ziel
          if (el.closest(aussen)) continue;
          const kopf = el.closest('header, [role="banner"]');
          if (kopf && kopf.getBoundingClientRect().height < 200) continue;
          const r = el.getBoundingClientRect();
          if (r.top + scrollY > fussTop - 8) continue;
          const s = getComputedStyle(el);
          if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity < 0.1) continue;
          // v72: großes Bild oder Video der Oberfläche (darf teilweise außerhalb liegen)
          if (/^(VIDEO|CANVAS|IMG)$/.test(el.tagName)) {
            const o = Math.max(r.top, 40);
            const u = Math.min(r.bottom, innerHeight - 40);
            if (r.width < 360 || r.width >= innerWidth * 0.95 || u - o < 160 || r.left < -20 || r.right > innerWidth + 20) continue;
            const bx = r.left + r.width * 0.45;
            const by = o + (u - o) * 0.45;
            const mitteB = 1 - Math.min(1, Math.hypot((bx - innerWidth / 2) / (innerWidth / 2), (by - innerHeight / 2) / (innerHeight / 2)));
            const punkteB = 2.2 + mitteB * 1.5;
            const textB = `Oberfläche ${el.tagName.toLowerCase()} ${Math.round(r.width)}x${Math.round(r.height)}`;
            if (textB !== ausser && (!best || punkteB > best.punkte)) best = { x: bx, y: by, text: textB, punkte: punkteB };
            continue;
          }
          if (r.width < 24 || r.height < 14 || r.top < 40 || r.bottom > innerHeight - 40 || r.left < 0 || r.right > innerWidth)
            continue;
          const eingabe = /^(TEXTAREA|INPUT)$/.test(el.tagName) || el.isContentEditable;
          const t = (
            eingabe
              ? el.getAttribute('placeholder') || el.getAttribute('aria-label') || 'Eingabe'
              : el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || ''
          ).trim();
          if (!t || t.length > 48 || t === ausser || NIE_RE.test(t)) continue;
          // v58: Seitensuche ist kein Ziel (sieht aus, als suche man auf der Website statt das Tool zu nutzen)
          if (eingabe && (el.getAttribute('type') === 'search' || /such|search/i.test(t) || el.closest('[role="search"]'))) continue;
          const tl = t.toLowerCase();
          const treffer = begriffe.filter((b) => tl.includes(b)).length;
          // Mitte des Ziels liegt besser in der Bildmitte als am Rand (Kamera schneidet sonst Inhalt ab)
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          const mitte = 1 - Math.min(1, Math.hypot((cx - innerWidth / 2) / (innerWidth / 2), (cy - innerHeight / 2) / (innerHeight / 2)));
          const punkte = treffer * 3 + (eingabe ? 2.5 : 0) + mitte * 1.5 + (r.width * r.height > 2500 ? 0.3 : 0);
          if (!treffer && !eingabe && mitte < 0.45) continue;
          if (!best || punkte > best.punkte) {
            // bei Eingabefeldern nicht auf die Mitte, sondern ins linke Drittel (wo man hineinklicken würde)
            const zx = eingabe ? r.left + Math.min(r.width * 0.3, 220) : cx;
            best = { x: zx, y: cy, text: t, punkte };
          }
        }
        return best;
      },
      { begriffe, ausser, nie: NIE.source, aussen: AUSSEN, fussTop },
    )
    .catch(() => null);
}

// Waagerechte Ausdehnung des sichtbaren Texts (und der Eingabefelder) in einem Band um die Höhe y.
// Ränder als 5- und 95-%-Wert, damit ein einzelnes Symbol am Rand die Spalte nicht aufbläht.
async function textSpalte(page, y, halb) {
  return page
    .evaluate(
      ({ y0, y1 }) => {
        const links = [];
        const rechts = [];
        const nimm = (r) => {
          if (r.width < 4 || r.height < 6 || r.bottom < y0 || r.top > y1 || r.right < 0 || r.left > innerWidth) return;
          if (r.width > innerWidth * 0.96) return;
          links.push(Math.max(0, r.left));
          rechts.push(Math.min(innerWidth, r.right));
        };
        const sichtbar = (el) => {
          const s = el && getComputedStyle(el);
          return s && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05;
        };
        const gang = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const bereich = document.createRange();
        let n = 0;
        while (gang.nextNode() && n < 2500) {
          const knoten = gang.currentNode;
          if ((knoten.textContent || '').trim().length < 2 || !sichtbar(knoten.parentElement)) continue;
          n++;
          bereich.selectNodeContents(knoten);
          for (const r of bereich.getClientRects()) nimm(r);
        }
        for (const el of document.querySelectorAll('textarea, input[type="text"], input[type="search"], input:not([type]), [contenteditable="true"]')) {
          if (sichtbar(el)) nimm(el.getBoundingClientRect());
        }
        if (links.length < 2) return null;
        links.sort((a, b) => a - b);
        rechts.sort((a, b) => a - b);
        const q = (a, p) => a[Math.min(a.length - 1, Math.max(0, Math.round(p * (a.length - 1))))];
        return { l: q(links, 0.05), r: q(rechts, 0.95) };
      },
      { y0: y - halb, y1: y + halb },
    )
    .catch(() => null);
}

// v58: freies Eingabefeld für den Prompt im sichtbaren Hauptbereich. Nie Suche, E-Mail, Newsletter,
// Name, Passwort, Gutschein; einzeilige Felder nur mit Prompt-artiger Beschriftung („Frag alles“,
// „Nachricht an …“). Bereits gefüllte Felder bleiben unberührt. Das Feld wird markiert (data-reel-feld).
async function findeEingabe(page, fussTop) {
  return page
    .evaluate(
      ({ fussTop, aussen }) => {
        const NEIN =
          /e-?mail|newsletter|passw|kennwort|\bname\b|vorname|nachname|telefon|phone|\btel\b|\bplz\b|\bzip\b|postleitzahl|\bsuche|\bsuchen|search|coupon|gutschein|rabatt|firma|company|\burl\b|\bdomain\b|stadt|city|adresse|address|login|anmeld/i;
        const JA =
          /frag|ask|nachricht|message|prompt|beschreib|describe|schreib|write|tipp|type|eingeb|enter|text|was |what|idee|idea|chat|hilf|help|stell|erstell|create|übersetz|translat|frage|question|anything|alles/i;
        let best = null;
        for (const el of document.querySelectorAll(
          'textarea, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"], [role="textbox"], input[type="text"], input:not([type])',
        )) {
          if (el.closest(aussen)) continue;
          if (el.closest('[role="search"], [role="searchbox"], form[action*="search"], form[action*="such"]')) continue;
          if (el.disabled || el.readOnly || el.getAttribute('aria-disabled') === 'true' || el.getAttribute('aria-readonly') === 'true') continue;
          if (el.parentElement && el.parentElement.closest('[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]')) continue;
          const s = getComputedStyle(el);
          if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity < 0.1) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 240 || r.height < 22) continue;
          if (r.top < 30 || r.bottom > innerHeight - 8 || r.left < 0 || r.right > innerWidth) continue;
          if (r.top + scrollY > fussTop - 8) continue;
          const kennung = [
            el.getAttribute('placeholder'),
            el.getAttribute('aria-label'),
            el.getAttribute('data-placeholder'),
            el.getAttribute('name'),
            el.id,
            el.getAttribute('autocomplete'),
            el.querySelector?.('[data-placeholder]')?.getAttribute('data-placeholder'),
          ]
            .filter(Boolean)
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
          if (NEIN.test(kennung)) continue;
          // name="q" bzw. "s" sind fast immer Seitensuchen
          if (/^(q|s|query|keyword|keywords)$/i.test(el.getAttribute('name') || '')) continue;
          const einzeilig = el.tagName === 'INPUT';
          if (einzeilig && !JA.test(kennung)) continue;
          const inhalt = /^(TEXTAREA|INPUT)$/.test(el.tagName) ? el.value : el.innerText;
          if ((inhalt || '').trim().length > 0) continue;
          const mitte = 1 - Math.min(1, Math.abs(r.left + r.width / 2 - innerWidth / 2) / (innerWidth / 2));
          const punkte = (einzeilig ? 1 : 2) + (JA.test(kennung) ? 1.5 : 0) + Math.min(1, r.width / 700) + mitte * 0.5;
          if (!best || punkte > best.punkte) best = { el, punkte, kennung, art: el.tagName === 'TEXTAREA' ? 'Textfeld' : einzeilig ? 'Eingabezeile' : 'Eingabefeld' };
        }
        if (!best) return null;
        document.querySelectorAll('[data-reel-feld]').forEach((e) => e.removeAttribute('data-reel-feld'));
        best.el.setAttribute('data-reel-feld', '1');
        return { art: best.art, text: (best.kennung || best.art).slice(0, 40) };
      },
      { fussTop, aussen: AUSSEN },
    )
    .catch(() => null);
}

// v58: aktueller Rahmen des markierten Feldes (Pixel im sichtbaren Bild)
async function feldRahmen(page) {
  return page
    .evaluate(() => {
      const el = document.querySelector('[data-reel-feld]');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height, bottom: r.bottom };
    })
    .catch(() => null);
}

// v58: Lage der Schreibmarke (Pixel im sichtbaren Bild), damit die Kamera dem Text folgen kann.
// In contenteditable über die Auswahl, in textarea/input über die gemessene Textbreite.
async function caretLage(page) {
  return page
    .evaluate(() => {
      const el = document.querySelector('[data-reel-feld]');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (/^(TEXTAREA|INPUT)$/.test(el.tagName)) {
        const s = getComputedStyle(el);
        const cv = (window.__reelCv ||= document.createElement('canvas'));
        const ctx = cv.getContext('2d');
        ctx.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
        const pl = parseFloat(s.paddingLeft) || 0;
        const pr = parseFloat(s.paddingRight) || 0;
        const pt = parseFloat(s.paddingTop) || 0;
        const zeile = Math.max(40, el.clientWidth - pl - pr);
        const lh = parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.3;
        const w = ctx.measureText(el.value).width;
        const n = el.tagName === 'INPUT' ? 0 : Math.floor(w / zeile);
        const x = el.tagName === 'INPUT' ? Math.min(w, zeile) : w - n * zeile;
        return { x: r.left + pl + x, y: r.top + pt + (n + 0.5) * lh - el.scrollTop };
      }
      const sel = getSelection();
      if (sel && sel.rangeCount) {
        const rs = sel.getRangeAt(0).getClientRects();
        if (rs.length) {
          const q = rs[rs.length - 1];
          return { x: q.right, y: q.top + q.height / 2 };
        }
      }
      const rg = document.createRange();
      rg.selectNodeContents(el);
      const rs = rg.getClientRects();
      if (rs.length) {
        const q = rs[rs.length - 1];
        return { x: q.right, y: q.top + q.height / 2 };
      }
      return { x: r.left + 12, y: r.top + r.height / 2 };
    })
    .catch(() => null);
}
