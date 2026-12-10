// Aushang als Etikett: ein kleines Etikett mit dem QR-Code zur Gäste-Seite (guest.html), gedruckt über die unveränderte App (index.html) im Rahmen.
// Es wird nur das Druckbild der App ersetzt (printSource) und ihr eigener Druckweg benutzt (printCanvas): so gilt automatisch, was dort eingestellt ist,
// Cat-Drucker oder Phomemo, Endlospapier oder fertige Etiketten mit Lücken (Breite x Länge aus den Einstellungen der App).
"use strict";

const QrLabel = (() => {
  const DOTS_PER_MM = 8, CONTINUOUS_WIDTH = 384;   // 48 mm bedruckbar bei Endlospapier
  const TEXT = { title: "Namensschild gestalten", hint: "Code scannen, Namen eintippen, neuen Code zeigen" };

  function wrap(ctx, text, maxWidth) {
    const lines = []; let line = "";
    for (const word of text.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > maxWidth) { lines.push(line); line = word; } else line = next;
    }
    return line ? [...lines, line] : lines;
  }

  /** Zeichnet das Etikett (schwarz auf weiß): Überschrift, QR-Code mit ganzzahliger Modulgröße (scharf, gut lesbar), kleiner Hinweis. */
  async function render({ url, width, height }) {
    await Promise.all([document.fonts.load("700 30px Roboto"), document.fonts.load("400 20px Roboto")]);
    const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#000"; ctx.textAlign = "center"; ctx.textBaseline = "top";
    const pad = Math.round(width * 0.04), inner = width - 2 * pad;
    const fit = (value, weight, maxFont, maxLines) => {
      let font = maxFont, lines;
      for (; font >= 12; font -= 2) { ctx.font = `${weight} ${font}px Roboto`; lines = wrap(ctx, value, inner); if (lines.length <= maxLines) break; }
      return { font, lines, height: Math.round(lines.length * font * 1.15) };
    };
    const title = fit(TEXT.title, 700, Math.round(width / 9), 2), hint = fit(TEXT.hint, 400, Math.round(width / 18), 3);
    const qr = qrcode(0, "M"); qr.addData(url); qr.make();
    const modules = qr.getModuleCount() + 4;   // zwei Module Ruhezone ringsum: das Papier ist weiß, mehr braucht der Scanner nicht
    const room = height - 2 * pad - title.height - hint.height - 2 * Math.round(pad / 2);
    const size = Math.floor(Math.min(inner, room) / modules);
    if (size < 3) throw new Error("label too small for the QR code");
    let y = pad;
    ctx.font = `700 ${title.font}px Roboto`; for (const line of title.lines) { ctx.fillText(line, width / 2, y); y += Math.round(title.font * 1.15); }
    const side = size * modules, x0 = Math.round((width - side) / 2), y0 = y + Math.round(pad / 2) + Math.max(0, Math.floor((room - side) / 2));
    for (let r = 0; r < modules - 4; r++) for (let c = 0; c < modules - 4; c++) if (qr.isDark(r, c)) ctx.fillRect(x0 + (c + 2) * size, y0 + (r + 2) * size, size, size);
    ctx.font = `400 ${hint.font}px Roboto`; y = height - pad - hint.height;
    for (const line of hint.lines) { ctx.fillText(line, width / 2, y); y += Math.round(hint.font * 1.15); }
    return canvas;
  }

  /**
   * Druckt das Etikett über die App im Rahmen (win = deren window, gleiche Herkunft). Der Drucker muss dort schon verbunden sein.
   * Endlospapier: 48 mm breit, lengthMm lang. Fertige Etiketten: Breite und Länge, wie in den Einstellungen der App.
   */
  async function print(win, { url, lengthMm = 70 }) {
    const ev = code => win.eval(code);   // die App hält ihren Zustand in Konstanten und let-Variablen: nur so erreichbar
    if (!ev("Boolean(txChar && device && device.gatt.connected)")) throw Object.assign(new Error("no printer connected"), { code: "no-printer" });
    const gap = ev("gapMode()");
    const full = gap ? ev("Label.MAX_WIDTH || 576") : CONTINUOUS_WIDTH;   // Breite des Druckbilds
    const width = gap ? Math.round(ev('labelNum("labelW", 50)') * DOTS_PER_MM) : CONTINUOUS_WIDTH;
    const height = Math.round((gap ? ev('labelNum("labelL", 80)') : lengthMm) * DOTS_PER_MM);
    const art = await render({ url, width, height });
    const source = ev("printSource");   // von hier liest die App beim Drucken
    source.width = full; source.height = height;
    const ctx = source.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, full, height);
    ctx.drawImage(art, Math.round((full - width) / 2), 0);   // schmalere Etiketten mittig, wie in der App
    win.toOneBit(ctx);
    try { return await win.printCanvas(); } finally { win.render(); }   // danach zeigt die App wieder ihr eigenes Etikett
  }

  return { render, print };
})();
