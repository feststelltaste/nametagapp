const { test, expect } = require("@playwright/test");
const { fillLabel, clickPrint } = require("./helpers");

test.describe("language", () => {
  test.use({ locale: "de-DE" });   // selbst mit deutschem Browser ist der Einstieg Englisch
  test("starts in English, switches to German and remembers the choice", async ({ page }) => {
    await page.goto("/index.html");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("#print")).toHaveText("Print");
    await expect(page.locator("#lang")).toHaveText("DE");
    await page.click("#lang");
    await expect(page.locator("#print")).toHaveText("Drucken");
    await expect(page.locator("label[for=title]")).toHaveText("Titeltext");
    await page.reload();
    await expect(page.locator("#print")).toHaveText("Drucken");
    await page.click("#lang");
    await expect(page.locator("#print")).toHaveText("Print");
  });
});

test("the static page is English even without JavaScript", async ({ browser }) => {
  const page = await (await browser.newContext({ javaScriptEnabled: false, locale: "de-DE" })).newPage();
  await page.goto("/index.html");
  const text = await page.locator("body").innerText();
  for (const word of ["Title text", "Print", "Attendee list", "Settings", "Main color"]) expect(text).toContain(word);
  for (const word of ["Titeltext", "Drucken", "Teilnehmerliste", "Einstellungen", "Hauptfarbe"]) expect(text).not.toContain(word);
});

test("the title placeholder is a generic event title", async ({ page }) => {
  await page.goto("/index.html");
  await expect(page.locator("#title")).toHaveAttribute("placeholder", "Your event title");
  await expect(page.locator("#title")).toHaveValue("");
});

test("the footer names the author, the license and the repository", async ({ page }) => {
  await page.goto("/index.html");
  const footer = page.locator(".foot");
  await expect(footer).toContainText("Markus Harrer");
  await expect(footer.locator("a", { hasText: "MIT License" })).toHaveAttribute("href", /LICENSE$/);
  await expect(footer.locator("a", { hasText: "feststelltaste/nametagapp" })).toHaveAttribute("href", "https://github.com/feststelltaste/nametagapp");
});

test("fields start empty and are remembered after a reload; reset empties them, a locked title and a locked intro line stay", async ({ page }) => {
  await page.goto("/index.html");
  for (const id of ["title", "greeting", "name", "tags"]) await expect(page.locator("#" + id)).toHaveValue("");
  await fillLabel(page, { title: "Autumn Meetup", greeting: "Hello", name: "Anna Schmidt", tags: "a\nb" });
  await page.reload();
  await expect(page.locator("#title")).toHaveValue("Autumn Meetup");
  await expect(page.locator("#tags")).toHaveValue("a\nb");
  await page.click("#titleLock");   // Titel schützen: er bleibt beim Zurücksetzen
  await page.click("#greetingLock");   // Zwischenzeile schützen
  await page.click("#clear");
  await expect(page.locator("#name")).toHaveValue("");
  await expect(page.locator("#tags")).toHaveValue("");
  await expect(page.locator("#title")).toHaveValue("Autumn Meetup");   // geschützt: bleibt
  await expect(page.locator("#greeting")).toHaveValue("Hello");        // geschützt: bleibt
  await page.reload();   // die Schlösser werden gemerkt
  await expect(page.locator("#titleLock")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#greetingLock")).toHaveAttribute("aria-pressed", "true");
  await page.click("#titleLock"); await page.click("#greetingLock");   // ohne Schloss leert Zurücksetzen alles
  await page.click("#clear");
  await expect(page.locator("#title")).toHaveValue("");
  await expect(page.locator("#greeting")).toHaveValue("");
  await page.click("#greetingBack");
  await expect(page.locator("#greeting")).toHaveValue("Hello");        // die Zwischenzeile lässt sich zurückholen
});

test("dark mode can be switched and is remembered", async ({ page }) => {
  await page.goto("/index.html");
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await background();
  await page.click("#theme");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await background()).not.toBe(light);
  await page.reload();
  expect(await background()).not.toBe(light);
});

test.describe("main color", () => {
  const accent = page => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim());

  test("can be picked, typed as any CSS color code, reset and is remembered", async ({ page }) => {
    await page.goto("/index.html");
    expect(await accent(page)).toBe("#c8102e");
    await page.evaluate(() => { const i = document.getElementById("accent"); i.value = "#2563eb"; i.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(await accent(page)).toBe("#2563eb");
    await expect(page.locator("#accentText")).toHaveValue("#2563eb");
    for (const [input, hex] of [["#16a34a", "#16a34a"], ["rgb(255 0 0)", "#ff0000"], ["hsl(240 100% 50%)", "#0000ff"], ["rebeccapurple", "#663399"]]) {
      await page.fill("#accentText", input);
      expect(await accent(page), input).toBe(hex);
      await expect(page.locator("#accentText")).not.toHaveClass(/bad/);
    }
    await page.reload();
    expect(await accent(page)).toBe("#663399");
    await page.click("#accentReset");
    expect(await accent(page)).toBe("#c8102e");
  });

  test("an invalid code is marked and not applied", async ({ page }) => {
    await page.goto("/index.html");
    await page.fill("#accentText", "not-a-color");
    await expect(page.locator("#accentText")).toHaveClass(/bad/);
    expect(await accent(page)).toBe("#c8102e");
    await page.locator("#accentText").blur();
    await expect(page.locator("#accentText")).toHaveValue("#c8102e");   // beim Verlassen zurück auf die gültige Farbe
  });

  test("text on the button stays readable on light and dark colors", async ({ page }) => {
    await page.goto("/index.html");
    const onAccent = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--on-accent").trim());
    await page.fill("#accentText", "#facc15");
    expect(await onAccent()).toBe("#1c1917");   // dunkle Schrift auf Gelb
    await page.fill("#accentText", "#1e3a8a");
    expect(await onAccent()).toBe("#ffffff");   // helle Schrift auf Dunkelblau
  });
});

test("clicking the title shows a QR code to the Pages site without looking like a link", async ({ page }) => {
  await page.goto("/index.html");
  const style = await page.locator("#logo").evaluate(el => { const s = getComputedStyle(el); return { cursor: s.cursor, deco: s.textDecorationLine }; });
  expect(style).toEqual({ cursor: "default", deco: "none" });
  await expect(page.locator("#qrbox")).toBeHidden();
  await page.click("#logo");
  await expect(page.locator("#qrbox")).toBeVisible();
  await expect(page.locator("#qrbox .url")).toHaveText("feststelltaste.github.io/nametagapp");
  await page.keyboard.press("Escape");
  await expect(page.locator("#qrbox")).toBeHidden();
});

test("the first-name button switches itself back on after printing and clearing", async ({ page }) => {
  const { mockPrinter, waitForPrintDone } = require("./helpers");
  await mockPrinter(page);
  await page.goto("/index.html");
  await fillLabel(page);
  await page.click("#firstOnly");
  await expect(page.locator("#firstOnly")).toHaveAttribute("aria-pressed", "false");
  await clickPrint(page); await waitForPrintDone(page);
  await expect(page.locator("#firstOnly")).toHaveAttribute("aria-pressed", "true");
  await page.click("#firstOnly");
  await page.click("#clear");
  await expect(page.locator("#firstOnly")).toHaveAttribute("aria-pressed", "true");
});

test("the lock next to the title protects it from Clear (off at first start); the title stays editable", async ({ page }) => {
  await page.goto("/index.html");
  await expect(page.locator("#titleLock")).toHaveAttribute("aria-pressed", "false");   // beim ersten Start aus
  await page.fill("#title", "Autumn Meetup");
  await page.fill("#name", "Anna");
  await page.click("#clear");
  await expect(page.locator("#title")).toHaveValue("");   // ohne Schloss leert Clear auch den Titel
  await page.fill("#title", "Autumn Meetup");
  await page.click("#titleLock");
  await expect(page.locator("#titleLock")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#title")).toBeEditable();    // auch mit Schloss änderbar
  await page.fill("#name", "Anna");
  await page.click("#clear");
  await expect(page.locator("#title")).toHaveValue("Autumn Meetup");   // mit Schloss bleibt der Titel
  await page.fill("#title", "Winter Meetup");
  await page.reload();
  await expect(page.locator("#titleLock")).toHaveAttribute("aria-pressed", "true");   // das Schloss bleibt nach dem Neuladen
  await expect(page.locator("#title")).toHaveValue("Winter Meetup");
});
