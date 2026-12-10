const path = require("node:path");
const fs = require("node:fs");
const { test, expect } = require("@playwright/test");
const { mockPrinter, waitForPrintDone, fillLabel, clickPrint } = require("./helpers");

const MEETUP = path.join(__dirname, "fixtures", "meetup.csv");
const SPLIT = path.join(__dirname, "fixtures", "split.csv");
const names = page => page.$$eval("#list li", items => items.map(li => li.textContent.trim() + (li.classList.contains("done") ? " ✓" : "")));

test.beforeEach(async ({ page }) => {
  await mockPrinter(page);
  await page.goto("/index.html");
});

test("imports the Meetup format: column \"Name\" is found automatically", async ({ page }) => {
  await page.setInputFiles("#file", MEETUP);
  await expect.poll(() => names(page)).toEqual(["Anna", "Erika", "Hans", "Max"]);   // die Liste zeigt nur Vornamen
  await expect(page.locator("#people option")).toHaveCount(4);                     // das Namensfeld schlägt volle Namen vor
  expect(await page.$$eval("#people option", o => o.map(x => x.value))).toContain("Hans Beispiel");
});

test("the name column can be chosen by title or by column number", async ({ page }) => {
  await page.setInputFiles("#file", MEETUP);
  await expect(page.locator("#colConfig")).toBeVisible();
  await expect(page.locator("#nameCol option")).toHaveText(["Automatic (Meetup format: column “Name”)", "1: Name", "2: Member ID", "3: Title", "4: RSVP", "5: Guests", "6: Date RSVPed"]);
  await page.selectOption("#nameCol", { label: "3: Title" });
  await expect.poll(() => names(page)).toEqual(["Dev", "CTO", "Arch", "PO"]);
  await expect(page.locator("#nameColNum")).toHaveValue("3");
  await page.fill("#nameColNum", "1");   // Nummer eintippen wählt dieselbe Spalte
  await expect(page.locator("#nameCol")).toHaveValue("col:0");
  await expect.poll(() => names(page)).toEqual(["Anna", "Erika", "Hans", "Max"]);
  await page.fill("#nameColNum", "99");  // außerhalb der Spalten: wird ignoriert
  await expect(page.locator("#nameCol")).toHaveValue("col:0");
});

test("the chosen column is remembered for the next file with the same title", async ({ page }) => {
  await page.setInputFiles("#file", MEETUP);
  await page.selectOption("#nameCol", { label: "3: Title" });
  await page.reload();
  await page.setInputFiles("#file", MEETUP);
  await expect(page.locator("#nameCol")).toHaveValue("col:2");
});

test("first name + last name in two columns can be combined", async ({ page }) => {
  await page.setInputFiles("#file", SPLIT);
  await expect.poll(() => names(page)).toEqual(["Anna", "Max"]);   // automatisch erkannt
  expect(await page.$$eval("#list label", l => l.map(x => x.title))).toEqual(["Anna Schmidt", "Max Müller"]);
  await page.selectOption("#nameCol", "split");
  expect(await page.$$eval("#list label", l => l.map(x => x.title))).toEqual(["Anna Schmidt", "Max Müller"]);
});

test("a file without a title row: switch the header off, names are in the first column", async ({ page }, testInfo) => {
  const file = testInfo.outputPath("plain.csv");
  fs.writeFileSync(file, "Anna Schmidt;ACME\nMax Müller;Foo\nErika Mustermann;Bar\n");
  await page.setInputFiles("#file", file);
  await expect(page.locator("#hasHeader")).not.toBeChecked();   // erkannt: sieht nach Daten aus
  await expect.poll(() => names(page)).toEqual(["Anna", "Max", "Erika"]);
  await expect(page.locator("#nameCol option").nth(1)).toHaveText("1: Column 1");
  await page.selectOption("#nameCol", { label: "2: Column 2" });
  await expect.poll(() => names(page)).toEqual(["ACME", "Foo", "Bar"]);
  await page.check("#hasHeader");   // erste Zeile als Titel behandeln: "Anna Schmidt" ist dann kein Name mehr
  await page.selectOption("#nameCol", { label: "1: Anna Schmidt" });
  await expect.poll(() => names(page)).toEqual(["Max", "Erika"]);
});

test("a plain list with one name per line works", async ({ page }, testInfo) => {
  const file = testInfo.outputPath("list.txt");
  fs.writeFileSync(file, "Anna Schmidt\nMax Müller\n");
  await page.setInputFiles("#file", file);
  await expect.poll(() => names(page)).toEqual(["Anna", "Max"]);
});

test("printing checks the person off, with the full name or just the first name; unknown names are added", async ({ page }) => {
  await page.setInputFiles("#file", MEETUP);
  await fillLabel(page, { name: "Hans Beispiel" });
  await clickPrint(page); await waitForPrintDone(page);
  expect(await names(page)).toEqual(["Anna", "Erika", "Hans ✓", "Max"]);
  await page.fill("#name", "max");   // nur der Vorname, Groß-/Kleinschreibung egal
  await clickPrint(page); await waitForPrintDone(page);
  expect(await names(page)).toEqual(["Anna", "Erika", "Hans ✓", "Max ✓"]);
  await page.fill("#name", "Unbekannt Person");   // nicht in der Liste: wird beim Drucken aufgenommen und abgehakt
  await clickPrint(page); await waitForPrintDone(page);
  expect(await names(page)).toEqual(["Anna", "Erika", "Hans ✓", "Max ✓", "Unbekannt ✓"]);
});

test("the check button next to the name field checks off without printing, and toggles", async ({ page }) => {
  await expect(page.locator("#checkOff")).toBeDisabled();   // ohne Liste nichts zu tun
  await page.setInputFiles("#file", MEETUP);
  await page.fill("#name", "Erika Mustermann");
  await page.click("#checkOff");
  expect(await names(page)).toEqual(["Anna", "Erika ✓", "Hans", "Max"]);
  await expect(page.locator("#checkOff")).toHaveAttribute("aria-pressed", "true");
  await page.click("#checkOff");
  expect(await names(page)).toEqual(["Anna", "Erika", "Hans", "Max"]);
});

test("the check marks can be downloaded and come back when the file is uploaded again", async ({ page }, testInfo) => {
  await page.setInputFiles("#file", MEETUP);
  await page.fill("#name", "Anna Schmidt");
  await page.click("#checkOff");
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
  const saved = testInfo.outputPath("export.csv");
  await download.saveAs(saved);
  expect(fs.readFileSync(saved, "utf8")).toContain("Name;Real name;Printed");
  expect(fs.readFileSync(saved, "utf8")).toContain('"Anna Schmidt";"";Yes');
  await page.click("#reset");
  expect(await names(page)).toEqual(["Anna", "Erika", "Hans", "Max"]);
  await page.setInputFiles("#file", saved);
  await expect.poll(() => names(page)).toEqual(["Anna ✓", "Erika", "Hans", "Max"]);
});

test("the list and its check marks survive a reload", async ({ page }) => {
  await page.setInputFiles("#file", MEETUP);
  await page.fill("#name", "Max Müller");
  await page.click("#checkOff");
  await page.reload();
  expect(await names(page)).toEqual(["Anna", "Erika", "Hans", "Max ✓"]);
});

test("the loaded list can be removed again; checkmarks are only lost after confirming", async ({ page }) => {
  await page.setInputFiles("#file", MEETUP);
  await expect.poll(() => names(page)).toHaveLength(4);
  await page.fill("#name", "Anna Schmidt");
  await page.click("#checkOff");
  // abbrechen: die Liste bleibt (die Rückfrage ist ein Dialog der Seite und nennt die Zahl der Haken)
  await page.click("#removeList");
  await expect(page.locator("#clearListBox")).toBeVisible();
  await expect(page.locator("#clearListBody")).toContainText("1");
  await page.click("#clearListCancel");
  await expect(page.locator("#clearListBox")).toBeHidden();
  expect(await names(page)).toEqual(["Anna ✓", "Erika", "Hans", "Max"]);
  // bestätigen: Liste, Auswahlfeld und Vorschläge sind weg
  await page.click("#removeList");
  await page.click("#clearListYes");
  await expect(page.locator("#checklist")).toBeHidden();
  await expect(page.locator("#colConfig")).toBeHidden();
  await expect(page.locator("#people option")).toHaveCount(0);
  await expect(page.locator("#listInfo")).toContainText("Upload a CSV export");
  await page.fill("#name", "");   // mit einem Namen darin legt der Haken eine neue Liste an; ohne Namen ist er aus
  await expect(page.locator("#checkOff")).toBeDisabled();
  await page.reload();
  await expect(page.locator("#checklist")).toBeHidden();   // auch nach dem Neuladen weg
  // dieselbe Datei lässt sich wieder laden
  await page.setInputFiles("#file", MEETUP);
  await expect.poll(() => names(page)).toEqual(["Anna", "Erika", "Hans", "Max"]);
});

test("removing a list always asks first, also without checkmarks", async ({ page }) => {
  await page.setInputFiles("#file", MEETUP);
  await expect.poll(() => names(page)).toHaveLength(4);
  await page.click("#removeList");
  await expect(page.locator("#clearListBox")).toBeVisible();
  await page.keyboard.press("Escape");   // Esc schließt den Dialog, die Liste bleibt
  await expect(page.locator("#clearListBox")).toBeHidden();
  await expect(page.locator("#checklist")).toBeVisible();
  await page.click("#removeList");
  await page.click("#clearListYes");
  await expect(page.locator("#checklist")).toBeHidden();
});
