const { test, expect } = require("@playwright/test");
const { fillLabel } = require("./helpers");

const printHeight = page => page.evaluate(() => printSource.height);
const previewImage = page => page.evaluate(() => canvas.toDataURL());

/** Zählt die Textbänder (Zeilen) im Etikett; mit leerem Titel/Namen bleiben nur die Hashtags übrig. */
const countTextBands = page => page.evaluate(() => {
  const { data, width, height } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
  const dark = y => { for (let x = 0; x < width; x++) if (data[(y * width + x) * 4] < 100) return true; return false; };
  let bands = 0, blank = 99;
  for (let y = 0; y < height; y++) {
    if (dark(y)) { if (blank >= 6) bands++; blank = 0; } else blank++;   // ab 6 leeren Pixelzeilen beginnt ein neues Band
  }
  return bands;
});

test.beforeEach(async ({ page }) => { await page.goto("/index.html"); });

test("an empty label still renders a minimal preview", async ({ page }) => {
  const { w, h } = await page.evaluate(() => ({ w: canvas.width, h: canvas.height }));
  expect(h).toBeGreaterThan(0);
  expect(w).toBeGreaterThan(h / 3);
});

test("every line of the hashtag field stays its own line on the label", async ({ page }) => {
  await page.fill("#tags", "java kotlin cloud");
  expect(await countTextBands(page)).toBe(1);
  await page.fill("#tags", "java\nkotlin\ncloud");
  expect(await countTextBands(page)).toBe(3);
  await page.fill("#tags", "java\n\n\nkotlin");   // Leerzeilen werden ignoriert
  expect(await countTextBands(page)).toBe(2);
});

test("a missing # is added to hashtags", async ({ page }) => {
  await page.fill("#tags", "java");
  const without = await previewImage(page);
  await page.fill("#tags", "#java");
  expect(await previewImage(page)).toBe(without);
});

test("the first-name button switches between first name and full name", async ({ page }) => {
  await page.fill("#name", "Anna Maria Schmidt");
  const first = await previewImage(page);
  await page.click("#firstOnly");
  await expect(page.locator("#firstOnly")).toHaveAttribute("aria-pressed", "false");
  expect(await previewImage(page)).not.toBe(first);
});

test("titles like Dr. are skipped and 'Last, First' is understood", async ({ page }) => {
  await page.fill("#name", "Anna");
  const anna = await previewImage(page);
  for (const name of ["Dr. Anna Schmidt", "Schmidt, Anna", "Prof. Anna Maria Schmidt"]) {
    await page.fill("#name", name);
    expect(await previewImage(page), name).toBe(anna);
  }
});

test("zoom prints the same label with smaller text: width stays 48 mm, only the length gets shorter", async ({ page }) => {
  await fillLabel(page);
  const full = await printHeight(page);
  await page.click('#zoom [data-zoom="0.75"]');
  const h75 = await printHeight(page);   // die Seitenränder bleiben gedruckt gleich groß, deshalb schrumpft die Länge nicht ganz proportional
  expect(h75).toBeLessThan(full); expect(h75).toBeGreaterThan(full * 0.6);
  await page.click('#zoom [data-zoom="0.5"]');
  const h50 = await printHeight(page);
  expect(h50).toBeLessThan(h75); expect(h50).toBeGreaterThan(full * 0.4);
  expect(await page.evaluate(() => printSource.width)).toBe(384);   // die Papierbreite bleibt gleich
  // der Text sitzt mittig auf der festen Breite: links und rechts bleibt Papier frei
  const [left, right] = await page.evaluate(() => {
    const { data, width, height } = printSource.getContext("2d").getImageData(0, 0, printSource.width, printSource.height);
    let min = width, max = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4] === 0) { min = Math.min(min, x); max = Math.max(max, x); }
    return [min, width - 1 - max];
  });
  expect(left).toBeGreaterThan(40);
  expect(Math.abs(left - right)).toBeLessThan(40);
  await expect(page.locator("#sizeInfo")).toContainText("× 57 mm");   // Rollenbreite
});

test("the preview shows the zoom at once: same label width, shorter length, smaller text", async ({ page }) => {
  await fillLabel(page);
  const shown = () => page.evaluate(() => {
    const box = canvas.getBoundingClientRect();
    const { data, width, height } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
    let top = height, bottom = 0;   // Tintenhöhe: je kleiner die Schrift, desto weniger Höhe belegt der Text
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x += 3) if (data[(y * width + x) * 4 + 3] > 0 && data[(y * width + x) * 4] < 100) { top = Math.min(top, y); bottom = Math.max(bottom, y); break; }
    return { cssWidth: box.width, cssHeight: box.height, ink: (bottom - top) / height };
  });
  const one = await shown();
  await page.click('#zoom [data-zoom="0.5"]');
  const half = await shown();
  expect(Math.abs(half.cssHeight - one.cssHeight)).toBeLessThanOrEqual(2);       // Etikettenbreite bleibt gleich
  expect(half.cssWidth).toBeLessThan(one.cssWidth * 0.7);                        // nur die Länge wird kürzer (feste Ränder und Papier-Enden bleiben)
  expect(half.ink).toBeLessThan(one.ink * 0.6);                                  // Schrift deutlich kleiner
  await page.click('#zoom [data-zoom="1"]');
  const back = await shown();
  expect(Math.abs(back.cssWidth - one.cssWidth)).toBeLessThanOrEqual(2);
});

test("the label length is calculated automatically but never longer than 100 mm", async ({ page }) => {
  await fillLabel(page, { name: "Maximilian-Alexander-Christopher", tags: "microservices architecture kubernetes observability" });
  expect(await printHeight(page)).toBeLessThanOrEqual(800);   // 100 mm * 8 Punkte
  await expect(page.locator("#length")).toBeDisabled();
});

test("a manual length can be set when automatic length is off", async ({ page }) => {
  await fillLabel(page);
  await page.uncheck("#autoLength");
  await page.fill("#length", "60");
  expect(await printHeight(page)).toBe(480);
});

test("reversing the direction rotates the print image by 180°", async ({ page }) => {
  await fillLabel(page);
  const normal = await page.evaluate(() => printSource.toDataURL());
  await page.check("#flip");
  expect(await page.evaluate(() => printSource.toDataURL())).not.toBe(normal);
});

// Seitenränder gibt es links und rechts getrennt (0, 0.5, 0.8, 1, 1.5 cm); beide Seiten auf denselben Wert setzen
const setMargins = async (page, cm) => { for (const side of ["Left", "Right"]) await page.click(`#margins${side} [data-cm="${cm}"]`); };

test("side margins: 0 cm by default on both sides, constant on paper whatever the zoom", async ({ page }) => {
  await fillLabel(page);
  for (const side of ["Left", "Right"]) await expect(page.locator(`#margins${side} [data-cm="0"]`)).toHaveAttribute("aria-pressed", "true");   // Standard
  const length = async cm => { await setMargins(page, cm); return printHeight(page); };
  const [zero, half, one] = [await length("0"), await length("0.5"), await length("1")];
  expect(Math.abs((half - zero) - 80)).toBeLessThanOrEqual(2);   // 2 x 0,5 cm = 80 Punkte mehr Länge
  expect(Math.abs((one - zero) - 160)).toBeLessThanOrEqual(2);   // 2 x 1 cm = 160 Punkte
  // der Rand bleibt auch bei kleinerer Schrift gleich groß (gedruckt), nur der Text wird kleiner
  await page.click('#zoom [data-zoom="0.5"]');
  const smallOne = await printHeight(page);
  await setMargins(page, "0");
  const smallZero = await printHeight(page);
  expect(Math.abs((smallOne - smallZero) - 160)).toBeLessThanOrEqual(3);
  // gewählter Rand bleibt nach dem Neuladen
  await setMargins(page, "1");
  await page.reload();
  for (const side of ["Left", "Right"]) await expect(page.locator(`#margins${side} [data-cm="1"]`)).toHaveAttribute("aria-pressed", "true");
});

test("with 0 cm side margins the text reaches the label ends", async ({ page }) => {
  await fillLabel(page, { title: "Software Architecture Meetup Nürnberg" });
  const gap = async cm => {
    await setMargins(page, cm);
    return page.evaluate(() => {
      const { data, width, height } = printSource.getContext("2d").getImageData(0, 0, printSource.width, printSource.height);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4] === 0) return y;   // erste schwarze Zeile entlang des Papiers
      return -1;
    });
  };
  expect(await gap("0")).toBeLessThan(await gap("1"));
});
