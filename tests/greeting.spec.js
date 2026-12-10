const { test, expect } = require("@playwright/test");

const greeting = page => page.inputValue("#greeting");
const words = text => text.split(/,|&/).map(w => w.replace(/\(r\)/, "").replace(/^(the|der\/die|der|die)\s+/i, "").trim().toLowerCase());

test.beforeEach(async ({ page }) => { await page.goto("/index.html"); });

test("one, two and three dice roll one, two and three different adjectives", async ({ page }) => {
  for (const [dice, count] of [["#dice", 1], ["#dice2", 2], ["#dice3", 3]]) {
    for (let i = 0; i < 25; i++) {
      await page.click(dice);
      const list = words(await greeting(page));
      expect(list, await greeting(page)).toHaveLength(count);
      expect(new Set(list).size).toBe(count);   // keine Wiederholung im selben Text
    }
  }
});

test("only the first adjective is capitalised in a list", async ({ page }) => {
  await page.click("#dice3");
  const parts = (await greeting(page)).split(/,|&/).map(w => w.trim());
  expect(parts[0][0]).toBe(parts[0][0].toUpperCase());
  for (const part of parts.slice(1)) expect(part[0]).toBe(part[0].toLowerCase());
});

test("a new roll never repeats the previous text", async ({ page }) => {
  let previous = "";
  for (let i = 0; i < 30; i++) {
    await page.click("#dice");
    const now = await greeting(page);
    expect(now).not.toBe(previous);
    previous = now;
  }
});

test("the back button restores the previous lines, also after clearing, up to 10 steps", async ({ page }) => {
  await expect(page.locator("#greetingBack")).toBeDisabled();
  const seen = [];
  for (let i = 0; i < 12; i++) { await page.click("#dice2"); seen.push(await greeting(page)); }
  for (let i = 1; i <= 10; i++) {
    await page.click("#greetingBack");
    expect(await greeting(page)).toBe(seen[seen.length - 1 - i]);
  }
  await expect(page.locator("#greetingBack")).toBeDisabled();   // mehr als 10 Schritte gibt es nicht
});

test("English has no male/female buttons", async ({ page }) => {
  await expect(page.locator("#genderM")).toBeHidden();
  await expect(page.locator("#genderF")).toBeHidden();
});

test.describe("German", () => {
  test.beforeEach(async ({ page }) => { await page.click("#lang"); });

  test("male and female buttons convert the text without rolling again", async ({ page }) => {
    await page.click("#dice3");
    const neutral = await greeting(page);
    expect(neutral).toMatch(/\(r\)/);
    await page.click("#genderM");
    const male = await greeting(page);
    expect(male).not.toMatch(/\(r\)/);
    for (const word of words(male)) expect(word.endsWith("r"), male).toBe(true);
    await page.click("#genderF");
    const female = await greeting(page);
    for (const word of words(female)) expect(word.endsWith("e"), female).toBe(true);
    expect(words(female)).toEqual(words(male).map(w => w.slice(0, -1)));   // dieselben Wörter, nur andere Endung
    await page.click("#genderF");   // zweiter Klick: wieder neutral
    expect(await greeting(page)).toBe(neutral);
  });

  test("articles keep the base form of the adjective", async ({ page }) => {
    await page.fill("#greeting", "Der/Die Kluge");
    await page.click("#genderM");
    expect(await greeting(page)).toBe("Der kluge");
    await page.click("#genderF");
    expect(await greeting(page)).toBe("Die kluge");
  });

  test("typed text is converted and unknown words stay untouched", async ({ page }) => {
    await page.fill("#greeting", "Hallo, ich bin Großartige(r)");
    await page.click("#genderM");
    expect(await greeting(page)).toBe("Hallo, ich bin Großartiger");
  });

  test("a gender chosen on an empty field applies to the next roll", async ({ page }) => {
    await page.click("#genderF");
    expect(await greeting(page)).toBe("");
    await page.click("#dice");
    expect(await greeting(page)).not.toMatch(/\(r\)/);
  });
});
