// Namensschild-Code: Gast-Handy -> Druckstation, ganz ohne Netzwerk. Der Gast tippt seine Daten auf guest.html ein, die Seite zeigt sie als QR-Code,
// die Station liest den Code mit Kamera oder Handscanner. Der Text ist reines ASCII ("NT1:" + base64url von UTF-8-JSON), damit auch Handscanner
// mit fremdem Tastaturlayout ihn fehlerfrei "tippen" (keine Umlaute, keine Zeilenumbrüche).
"use strict";

const TagCode = (() => {
  const PREFIX = "NT1:";
  const LIMITS = { n: 60, g: 80, t: 200 };   // Name, Zwischenzeile, Hashtags: so passt alles in einen kleinen, gut lesbaren QR-Code

  const toB64 = text => btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const fromB64 = b64 => new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(b64.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0)));
  const clean = (value, max) => String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, max);

  /**
   * Hashtags aus beliebiger Eingabe: mit Komma, Semikolon, Leerzeichen oder Zeilenumbruch getrennt, mit oder ohne "#" (auch "##").
   * Groß- und Kleinschreibung bleibt, Satzzeichen am Rand fallen weg ("C#" und "C++" bleiben), doppelte (ohne Rücksicht auf Groß-/Kleinschreibung)
   * kommen nur einmal vor. Ergebnis: "#java #Kotlin #Docs-as-Code", so viele ganze Hashtags, wie in das Längenlimit passen.
   */
  function normalizeTags(text) {
    const seen = new Set(), tags = [];
    for (let token of String(text ?? "").split(/[\s,;]+/)) {
      token = token.replace(/^#+/, "").replace(/^[^\p{L}\p{N}]+/u, "").replace(/[^\p{L}\p{N}+#]+$/u, "");
      if (!token || seen.has(token.toLowerCase())) continue;
      seen.add(token.toLowerCase()); tags.push("#" + token);
    }
    let result = "";
    for (const tag of tags) { const next = result ? `${result} ${tag}` : tag; if (next.length > LIMITS.t) break; result = next; }
    return result;
  }

  /** job: { n: Name, g: Zwischenzeile, t: Hashtags, f: nur Vorname (true/false), i: Kennung }. Gibt den Text für den QR-Code zurück. */
  function encode({ n, g = "", t = "", f = true, i = Math.random().toString(36).slice(2, 10) }) {
    return PREFIX + toB64(JSON.stringify({ i, n: clean(n, LIMITS.n), g: clean(g, LIMITS.g), t: normalizeTags(t), f: Boolean(f) }));
  }

  /** Liest den Text eines gescannten Codes. Gibt das geprüfte Objekt oder null zurück (fremder Code, kaputt, ohne Namen). */
  function decode(text) {
    const at = String(text || "").indexOf(PREFIX);
    if (at < 0) return null;
    try {
      const raw = JSON.parse(fromB64(text.slice(at + PREFIX.length).trim().replace(/[^A-Za-z0-9_-]+.*$/s, "")));
      const job = { i: clean(raw.i, 32), n: clean(raw.n, LIMITS.n), g: clean(raw.g, LIMITS.g), t: normalizeTags(raw.t), f: raw.f !== false };
      return job.n && job.i ? job : null;
    } catch { return null; }
  }

  // Adresse der Gäste-Seite für den Aushang und die Einblendung an der Station. Von localhost oder file:// kann ein Handy die Seite nicht öffnen:
  // dann gilt die öffentliche Adresse. Änderungen bleiben im Browser (localStorage) und gelten für Aushang und Station.
  const GUEST_KEY = "meetupapp.guestUrl", PUBLIC_GUEST = "https://feststelltaste.github.io/nametagapp/guest.html";
  const isLocal = () => location.protocol === "file:" || ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const guestUrl = () => { try { const saved = localStorage.getItem(GUEST_KEY); if (saved) return saved; } catch {} return isLocal() ? PUBLIC_GUEST : new URL("guest.html", location.href).href; };
  const setGuestUrl = value => { try { value ? localStorage.setItem(GUEST_KEY, value) : localStorage.removeItem(GUEST_KEY); } catch {} };

  /** QR-Code als SVG (Bibliothek vendor/qrcode.js). */
  function qrSvg(text) {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
  }

  return { encode, decode, normalizeTags, qrSvg, guestUrl, setGuestUrl };
})();
