const { test, expect } = require("@playwright/test");
const { mockPrinter, parsePackets, waitForPrintDone, fillLabel, clickPrint } = require("./helpers");

test.beforeEach(async ({ page }) => {
  await mockPrinter(page);
  await page.goto("/index.html");
  await fillLabel(page);
});

test("sends a valid Cat-Printer job: packet format, checksums, one row packet per image row", async ({ page }) => {
  // Der simulierte Drucker hat beide Dienste (AE30 und FF00): die Automatik würde Phomemo wählen. Hier wird das Cat-Protokoll geprüft.
  await page.evaluate(() => { const type = document.getElementById("printerType"); type.value = "cat"; type.dispatchEvent(new Event("change", { bubbles: true })); });
  await clickPrint(page);
  await waitForPrintDone(page);
  const packets = parsePackets(await page.evaluate(() => window.__sent));
  const rows = packets.filter(p => p.cmd === 0xA2);
  const height = await page.evaluate(() => printSource.height);
  expect(packets[0].cmd).toBe(0xA3);          // Gerätestatus zuerst
  expect(rows).toHaveLength(height);          // eine Zeile je Bildzeile
  for (const row of rows) expect(row.data).toHaveLength(48);   // 384 Punkte = 48 Bytes
  expect(rows.some(row => row.data.some(byte => byte !== 0))).toBe(true);   // es wird etwas gedruckt
  await expect(page.locator("#status")).toHaveText(/Printed|Gedruckt/);
});

test("the print image is pure black and white and 384 dots wide", async ({ page }) => {
  const result = await page.evaluate(() => {
    const { data } = printSource.getContext("2d").getImageData(0, 0, printSource.width, printSource.height);
    let grey = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] !== 0 && data[i] !== 255) grey++;
    return { width: printSource.width, grey };
  });
  expect(result).toEqual({ width: 384, grey: 0 });
});

test("reports a clear error when Web Bluetooth is not available", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await page.addInitScript(() => Object.defineProperty(navigator, "bluetooth", { value: undefined }));
  await page.goto("/index.html");
  await page.click("#print");
  await expect(page.locator("#status")).toContainText("Web Bluetooth");
});

test("shows an error instead of crashing when no printer is chosen", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await page.addInitScript(() => { navigator.bluetooth = { requestDevice: async () => { throw new DOMException("cancelled", "NotFoundError"); } }; });
  await page.goto("/index.html");
  await page.click("#print");
  await expect(page.locator("#status")).toHaveText(/No printer selected|Kein Drucker/);
  await expect(page.locator("#print")).toBeEnabled();
});
