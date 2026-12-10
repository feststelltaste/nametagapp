// Gemeinsame Hilfen: simulierter Bluetooth-Drucker und Decoder für die gesendeten Cat-Printer-Pakete.

/** Ersetzt navigator.bluetooth durch einen Drucker, der alle geschriebenen Bytes mitschneidet (window.__sent). */
async function mockPrinter(page) {
  await page.addInitScript(() => {
    window.__sent = [];
    const characteristic = { writeValueWithoutResponse: async value => { window.__sent.push(...value); } };
    navigator.bluetooth = {
      requestDevice: async () => ({
        addEventListener() {},
        gatt: { connected: true, connect: async () => ({ getPrimaryService: async () => ({ getCharacteristic: async () => characteristic }) }) },
      }),
    };
  });
}

function crc8(data) {
  let crc = 0;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = crc & 0x80 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
  }
  return crc;
}

/** Zerlegt den Bytestrom in Pakete (51 78 cmd 00 len16 data crc ff) und prüft dabei Aufbau und Prüfsumme. */
function parsePackets(bytes) {
  const packets = [];
  let i = 0;
  while (i < bytes.length) {
    if (bytes[i] !== 0x51 || bytes[i + 1] !== 0x78) throw new Error(`Paketkopf fehlt bei Byte ${i}`);
    const cmd = bytes[i + 2], length = bytes[i + 4] | (bytes[i + 5] << 8);
    const data = bytes.slice(i + 6, i + 6 + length);
    if (bytes[i + 6 + length] !== crc8(data)) throw new Error(`falsche Prüfsumme bei Paket ${packets.length}`);
    if (bytes[i + 7 + length] !== 0xff) throw new Error(`Paketende fehlt bei Paket ${packets.length}`);
    packets.push({ cmd, data });
    i += 8 + length;
  }
  return packets;
}

/** Wartet, bis der Druck abgeschlossen oder fehlgeschlagen gemeldet wird. */
async function waitForPrintDone(page) {
  await page.waitForFunction(() => /Gedruckt|Printed|Fehler|Error/.test(document.getElementById("status").textContent), null, { timeout: 30_000 });
}

/** Füllt das Etikett mit Beispieldaten. */
async function fillLabel(page, { title = "Software Architecture Meetup Nürnberg", name = "Anna Schmidt", tags = "java kotlin", greeting } = {}) {
  await page.fill("#title", title);
  await page.fill("#name", name);
  await page.fill("#tags", tags);
  if (greeting !== undefined) await page.fill("#greeting", greeting);
}

/** Druckknopf wie ein Mensch: der erste Klick verbindet den Drucker (falls noch nicht verbunden), der nächste druckt. */
async function clickPrint(page) {
  if ((await page.getAttribute("#print", "data-connected")) !== "true") {
    await page.click("#print");
    await page.waitForSelector('#print[data-connected="true"]:not([disabled])');
  }
  await page.click("#print");
}

module.exports = { clickPrint, mockPrinter, parsePackets, crc8, waitForPrintDone, fillLabel };
