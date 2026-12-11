const { test, expect } = require("@playwright/test");
const { mockPrinter, parsePackets } = require("./helpers");

// Der simulierte Drucker lebt im Rahmen der App, nicht in der Station-Seite
const openSettings = async page => { if (await page.locator("#side").isHidden()) await page.click("#sideToggle"); };   // das linke Panel ist standardmäßig zu
const scan = async (page, code) => { await openSettings(page); await page.fill("#hand", code); await page.press("#hand", "Enter"); };
const sentBytes = page => page.evaluate(() => document.getElementById("app").contentWindow.__sent.length);

// Gast-Code erzeugen wie guest.html und in die Station "scannen" (Handscanner-Feld = Tastatureingabe + Enter)
async function guestCode(page, data) {
  await page.goto("/guest.html");
  await page.fill("#name", data.name);
  if (data.tags) await page.fill("#tags", data.tags);
  return page.evaluate(d => TagCode.encode({ n: d.name, g: d.greeting || "", t: d.tags || "", f: false }), data);   // die Gäste-Seite schickt den Namen, wie er eingegeben wurde
}

test("TagCode round trip keeps umlauts and rejects foreign codes", async ({ page }) => {
  await page.goto("/guest.html");
  const result = await page.evaluate(() => ({
    ok: TagCode.decode(TagCode.encode({ n: "Jörg Müller-Ünal", g: "Hallo", t: "#java\n#kotlin" })),
    ascii: /^[\x20-\x7e]+$/.test(TagCode.encode({ n: "Jörg", t: "ä\nö" })),
    foreign: TagCode.decode("https://example.com"),
    noName: TagCode.decode(TagCode.encode({ n: "  " })),
  }));
  expect(result.ok).toMatchObject({ n: "Jörg Müller-Ünal", g: "Hallo", t: "#java #kotlin", f: true });   // Hashtags stehen normalisiert in einer Zeile
  expect(result.ascii).toBe(true);
  expect(result.foreign).toBeNull();
  expect(result.noName).toBeNull();
});

test("guest page shows a QR code and sends nothing", async ({ page }) => {
  const requests = [];
  page.on("request", r => requests.push(r.url()));
  await page.goto("/guest.html");
  await page.fill("#name", "Anna Schmidt");
  await page.click("#show");
  await expect(page.locator("#qr svg")).toBeVisible();
  expect(requests.filter(u => !u.startsWith("http://localhost") && !u.startsWith("http://127.0.0.1"))).toEqual([]);
});

test("station, confirmation mode: fills the app, prints only after the click", async ({ page }) => {
  await mockPrinter(page);
  const code = await guestCode(page, { name: "Anna Schmidt", tags: "#java" });
  await page.goto("/station.html");
  await page.evaluate(() => localStorage.setItem("meetupapp.stationMode", "confirm"));
  await page.reload();
  await scan(page, code);
  await expect(page.locator("#cardName")).toHaveText("Anna Schmidt");
  const app = page.frameLocator("#app");
  await expect(app.locator("#name")).toHaveValue("Anna Schmidt");
  expect(await sentBytes(page)).toBe(0);   // noch nichts gedruckt
  await app.locator("#print").click();   // Drucker verbinden (wie ein Mensch)
  await page.click("#cardPrint");
  await expect(page.locator("#log li").first()).toContainText("Anna Schmidt", { timeout: 30000 });   // ein längeres Etikett braucht länger
  expect(await sentBytes(page)).toBeGreaterThan(0);
});

test("station, automatic mode: prints right after reading; the same code twice prints once", async ({ page }) => {
  await mockPrinter(page);
  const code = await guestCode(page, { name: "Bernd Beispiel" });
  await page.goto("/station.html");
  await page.evaluate(() => localStorage.setItem("meetupapp.stationMode", "auto"));
  await page.reload();
  await page.frameLocator("#app").locator("#print").click();   // einmal Drucker verbinden
  await page.waitForFunction(() => document.getElementById("app").contentDocument.getElementById("print").dataset.connected === "true");
  await scan(page, code);
  await expect(page.locator("#log li")).toHaveCount(1, { timeout: 30000 });
  const sent = await sentBytes(page);
  expect(sent).toBeGreaterThan(0);
  await scan(page, code);   // dasselbe Handy noch einmal
  await page.waitForTimeout(800);
  await expect(page.locator("#log li")).toHaveCount(1);
  expect(await sentBytes(page)).toBe(sent);
});

test("station, automatic mode without a connected printer asks to connect instead of failing", async ({ page }) => {
  await mockPrinter(page);
  const code = await guestCode(page, { name: "Clara" });
  await page.goto("/station.html");
  await page.evaluate(() => localStorage.setItem("meetupapp.stationMode", "auto"));
  await page.reload();
  await scan(page, code);
  await expect(page.locator("#msg")).toHaveClass(/err/);
  await expect(page.locator("#cardName")).toHaveText("Clara");
});

test("the poster draws a QR code for the address that is entered", async ({ page }) => {
  await page.goto("/poster.html");
  await expect(page.locator("#qr svg")).toBeVisible();
  await page.fill("#url", "https://example.org/meetup/guest.html");
  await expect(page.locator("#shown")).toHaveText("example.org/meetup/guest.html");
});

test("guest page: dice roll adjectives in the form of the chosen gender, like the app", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("meetupapp.lang", "de"));   // der Test-Browser meldet Englisch
  await page.goto("/guest.html");
  await page.click("#dice");
  await expect(page.locator("#greeting")).toHaveValue(/\(r\)$|^Der\/Die [a-zäöüß]+$/);   // neutral: "Großartige(r)" oder "Der/Die großartige"
  await page.click("#genderF");
  expect(await page.inputValue("#greeting")).not.toContain("(r)");
  await page.click("#genderM");
  expect(await page.inputValue("#greeting")).not.toContain("(r)");
  await page.click("#dice3");
  const three = await page.inputValue("#greeting");
  expect(three.match(/, /g)).toHaveLength(1);   // "A, b & c"
  expect(three).toContain(" & ");
});

test("guest page: hashtag ideas are added to the field when tapped", async ({ page }) => {
  await page.goto("/guest.html");
  await expect(page.locator("#ideas button")).toHaveCount(6);
  const first = await page.locator("#ideas button").first().textContent();
  await page.locator("#ideas button").first().click();
  await expect(page.locator("#tags")).toHaveValue(first);
  await expect(page.locator("#ideas button")).toHaveCount(5);
  await page.click("#moreIdeas");
  await expect(page.locator("#ideas button")).toHaveCount(6);
});

// ---- Aushang und QR-Code für die Gäste ----
const appSet = (page, id, value) => page.frameLocator("#app").locator("#" + id).evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); }, value);
const appSent = page => page.evaluate(() => document.getElementById("app").contentWindow.__sent);
async function connectApp(page) {
  await page.frameLocator("#app").locator("#print").click();
  await page.waitForFunction(() => document.getElementById("app").contentDocument.getElementById("print").dataset.connected === "true");
}

test("poster: on localhost the QR code points to the public guest page, and the address can be changed", async ({ page }) => {
  await page.goto("/poster.html");
  await expect(page.locator("#shown")).toHaveText("feststelltaste.github.io/nametagapp/guest.html");
  await page.fill("#url", "https://example.org/meetup/guest.html");
  await expect(page.locator("#shown")).toHaveText("example.org/meetup/guest.html");
  await page.reload();
  await expect(page.locator("#url")).toHaveValue("https://example.org/meetup/guest.html");   // bleibt gemerkt
});

test("poster has no English text", async ({ page }) => {
  await page.goto("/poster.html");
  await expect(page.locator("body")).not.toContainText(/Design your|Scan the code|Nothing is sent/);
});

test("poster on a label printer, continuous paper: prints a 48 mm wide label of the chosen length", async ({ page }) => {
  await mockPrinter(page);
  await page.goto("/poster.html");
  await page.click("#printer summary");
  await page.fill("#lengthMm", "70");
  await page.waitForFunction(() => document.getElementById("app").contentDocument?.getElementById("print"));
  await appSet(page, "printerType", "cat");   // der simulierte Drucker hat beide Dienste: die Automatik würde Phomemo wählen
  await page.click("#labelPrint");
  await expect(page.locator("#labelMsg")).toHaveClass(/err/);   // noch nicht verbunden: freundlicher Hinweis statt Fehler im Drucker
  await page.waitForFunction(() => document.getElementById("app").contentDocument?.getElementById("print"));
  await connectApp(page);
  await page.click("#labelPrint");
  await expect(page.locator("#labelMsg")).toHaveText("✓ gedruckt", { timeout: 30000 });
  const rows = parsePackets(await appSent(page)).filter(p => p.cmd === 0xA2);
  expect(rows).toHaveLength(70 * 8);
  for (const row of rows) expect(row.data).toHaveLength(48);
  expect(rows.some(row => row.data.some(byte => byte !== 0))).toBe(true);   // der QR-Code ist drauf
});

test("poster on a label printer, pre-cut labels (Phomemo): prints exactly the label size from the app's settings", async ({ page }) => {
  await mockPrinter(page);
  await page.goto("/poster.html");
  await page.click("#printer summary");
  await page.waitForFunction(() => document.getElementById("app").contentDocument?.getElementById("print"));
  await appSet(page, "printerType", "phomemo");
  await appSet(page, "paperType", "gap");
  await appSet(page, "labelW", "50");
  await appSet(page, "labelL", "80");
  await connectApp(page);
  await page.click("#labelPrint");
  await expect(page.locator("#labelMsg")).toHaveText("✓ gedruckt", { timeout: 40000 });
  const sent = await appSent(page);
  const at = sent.findIndex((b, i) => b === 0x1d && sent[i + 1] === 0x76 && sent[i + 2] === 0x30);   // GS v 0: Rasterbild
  const bytesPerRow = sent[at + 4] | (sent[at + 5] << 8), rows = sent[at + 6] | (sent[at + 7] << 8);
  expect(bytesPerRow).toBe(72);   // 72 mm Druckkopf
  expect(rows).toBe(80 * 8);      // genau die Etikettenlänge
  expect(sent.slice(at + 8).some(byte => byte !== 0)).toBe(true);
});

test("station: lean view shows only the preview and the QR code next to it, the editor can be shown for setup", async ({ page }) => {
  await page.goto("/station.html");
  const app = page.frameLocator("#app");
  await expect(app.locator("#canvas")).toBeVisible();       // Vorschau
  await expect(app.locator("#print")).toBeVisible();        // Druckknopf
  for (const hidden of ["#form", ".people", ".settings", "#openViewTop", "#roomBtn"]) await expect(app.locator(hidden)).toBeHidden();
  await expect(page.locator("#qrBig svg")).toBeVisible();   // QR-Code zur Gäste-Seite
  await expect(page.locator("#side")).toBeHidden();   // linkes Panel standardmäßig weg
  await expect(page.locator("#strip")).toBeVisible(); // Status und Bestätigung bleiben sichtbar
  const cam = await page.locator("#camBox").boundingBox(), shown = await page.locator("#app").boundingBox();
  expect(cam.y + cam.height).toBeLessThanOrEqual(shown.y + 1);   // Kamerabild oben, über der Vorschau
  expect(cam.width).toBeLessThan(1280 * 0.13);   // klein: etwa ein Zehntel der Bildschirmbreite
  const preview = await page.locator("#app").boundingBox(), qr = await page.locator("#qrPanel").boundingBox();
  expect(qr.x).toBeGreaterThanOrEqual(preview.x + preview.width - 1);   // rechts neben der Vorschau
  await openSettings(page);
  await page.click("#editorToggle");
  await expect(app.locator("#form")).toBeVisible();
  await expect(app.locator(".settings")).toBeVisible();
  await page.click("#editorToggle");
  await expect(app.locator("#form")).toBeHidden();
});

test("station: the QR code follows the address, which is shared with the poster", async ({ page }) => {
  await page.goto("/station.html");
  await expect(page.locator("#qrUrlShown")).toHaveText("feststelltaste.github.io/nametagapp/guest.html");   // auf localhost: die öffentliche Seite
  const before = await page.locator("#qrBig").innerHTML();
  await openSettings(page); await page.fill("#qrUrl", "https://example.org/x/guest.html");
  await expect(page.locator("#qrUrlShown")).toHaveText("example.org/x/guest.html");
  expect(await page.locator("#qrBig").innerHTML()).not.toBe(before);
  await page.goto("/poster.html");
  await expect(page.locator("#url")).toHaveValue("https://example.org/x/guest.html");
});

test("station: a scanned guest code still fills the (hidden) editor and prints", async ({ page }) => {
  await mockPrinter(page);
  const code = await guestCode(page, { name: "Gerda" });
  await page.goto("/station.html");
  await page.evaluate(() => localStorage.setItem("meetupapp.stationMode", "auto"));
  await page.reload();
  await connectApp(page);
  await scan(page, code);
  await expect(page.locator("#log li")).toHaveCount(1, { timeout: 30000 });
  expect(await sentBytes(page)).toBeGreaterThan(0);
});

test("station: the guest QR code can be printed as a label through the app", async ({ page }) => {
  await mockPrinter(page);
  await page.goto("/station.html");
  await openSettings(page);
  await appSet(page, "printerType", "cat");   // der simulierte Drucker hat beide Dienste: die Automatik würde Phomemo wählen
  await page.click("#printQr");
  await expect(page.locator("#msg")).toHaveClass(/err/);   // Drucker noch nicht verbunden
  await connectApp(page);
  await page.click("#printQr");
  await expect(page.locator("#log li").first()).toContainText("✓", { timeout: 30000 });
  expect(parsePackets(await appSent(page)).filter(p => p.cmd === 0xA2).length).toBeGreaterThan(0);
});

test("station: shows the printer state and reconnects by itself after the connection is lost", async ({ page }) => {
  await mockPrinter(page);
  await page.goto("/station.html");
  await expect(page.locator("#printerState")).toHaveClass(/off/);   // noch nie verbunden: Hinweis auf „Connect printer“
  await connectApp(page);
  await expect(page.locator("#printerState")).toHaveClass(/ok/, { timeout: 10000 });
  // Verbindung abreißen lassen (Drucker aus, außer Reichweite); das Wiederverbinden gelingt wieder
  await page.frameLocator("#app").locator("#print").evaluate(() => {
    const win = document.defaultView, g = win.eval("device.gatt"), connect = g.connect.bind(g);
    g.connect = async () => { g.connected = true; win.__reconnects = (win.__reconnects || 0) + 1; return connect(); };
    g.connected = false; win.eval("txChar = null; updatePrinterUi()");
  });
  await expect.poll(() => page.evaluate(() => document.getElementById("app").contentWindow.__reconnects || 0), { timeout: 15000 }).toBeGreaterThan(0);   // die Station hat von selbst neu verbunden
  await expect(page.locator("#printerState")).toHaveClass(/ok/);
});

test("station, automatic mode: a code scanned while the connection is lost is printed after reconnecting", async ({ page }) => {
  await mockPrinter(page);
  const code = await guestCode(page, { name: "Ida" });
  await page.goto("/station.html");
  await page.evaluate(() => localStorage.setItem("meetupapp.stationMode", "auto"));
  await page.reload();
  await connectApp(page);
  await page.frameLocator("#app").locator("#print").evaluate(() => {
    const win = document.defaultView, g = win.eval("device.gatt"), connect = g.connect.bind(g);
    g.connect = async () => { g.connected = true; return connect(); };
    g.connected = false; win.eval("txChar = null; updatePrinterUi()");
  });
  await scan(page, code);
  await expect(page.locator("#log li")).toHaveCount(1, { timeout: 20000 });
});

test("station: the camera picture itself is never shown, only the detected code", async ({ page }) => {
  await page.goto("/station.html");
  expect(await page.locator("#video").boundingBox().then(box => box.width * box.height)).toBeLessThanOrEqual(1);   // das Kamerabild ist unsichtbar
  await expect(page.locator("#seen")).toBeHidden();
  // erkannter Code: nur dieser Ausschnitt erscheint, nicht das ganze Bild
  await page.evaluate(() => {
    const frame = document.createElement("canvas"); frame.width = 800; frame.height = 600;
    const g = frame.getContext("2d"); g.fillStyle = "#c33"; g.fillRect(0, 0, 800, 600);   // der Rest des Bildes (z. B. Gesichter) ist rot
    g.fillStyle = "#000"; g.fillRect(300, 200, 100, 100);                                 // der Code
    showSeen({ topLeftCorner: { x: 300, y: 200 }, topRightCorner: { x: 400, y: 200 }, bottomRightCorner: { x: 400, y: 300 }, bottomLeftCorner: { x: 300, y: 300 } }, frame);
  });
  await expect(page.locator("#seen")).toBeVisible();
  const crop = await page.evaluate(() => { const c = document.getElementById("seen"); return { w: c.width, h: c.height }; });
  expect(crop.w).toBeLessThanOrEqual(240);   // ein kleiner Ausschnitt, nicht 800 x 600
  await expect(page.locator("#seen")).toBeHidden({ timeout: 6000 });   // verschwindet nach kurzer Zeit wieder
});

test("station: does not start a second connection while the first one is still in progress", async ({ page }) => {
  await mockPrinter(page);
  await page.addInitScript(() => {   // die erste Verbindung dauert 6 s, länger als das Prüfintervall der Station (4 s)
    const request = navigator.bluetooth.requestDevice;
    navigator.bluetooth.requestDevice = async options => {
      const device = await request(options), connect = device.gatt.connect;
      device.gatt.connected = false;
      device.gatt.connect = async () => { window.__connects = (window.__connects || 0) + 1; await new Promise(r => setTimeout(r, 6000)); device.gatt.connected = true; return connect(); };
      return device;
    };
  });
  await page.goto("/station.html");
  await page.frameLocator("#app").locator("#print").click();   // „Connect printer“
  await page.waitForTimeout(9000);                              // mehr als ein Prüfintervall der Station
  expect(await page.evaluate(() => document.getElementById("app").contentWindow.__connects)).toBe(1);   // genau ein Verbindungsversuch
  await expect(page.locator("#printerState")).toHaveClass(/ok/, { timeout: 10000 });
  await expect(page.frameLocator("#app").locator("#status")).not.toHaveClass(/err/);
});

for (const [width, height] of [[1920, 1080], [1536, 740], [1280, 600]]) {
  test(`station: everything fits on one page without scrolling at ${width} x ${height} (16:9)`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/station.html");
    await expect(page.locator("#qrBig svg")).toBeVisible();
    await page.waitForTimeout(500);
    const fit = await page.evaluate(() => {
      const d = document.getElementById("app").contentDocument, panel = document.getElementById("qrPanel");
      return { page: document.documentElement.scrollHeight - innerHeight, app: d.documentElement.scrollHeight - document.getElementById("app").clientHeight, qr: panel.scrollHeight - panel.clientHeight };
    });
    expect(fit.page).toBeLessThanOrEqual(0);   // die Seite scrollt nicht
    expect(fit.app).toBeLessThanOrEqual(1);    // die App im Rahmen auch nicht (Vorschau und Druckknopf ganz sichtbar)
    expect(fit.qr).toBeLessThanOrEqual(0);     // der QR-Code ist ganz zu sehen
    const qr = await page.locator("#qrBig svg").boundingBox();
    expect(qr.width).toBeLessThanOrEqual(height * 0.37);   // der QR-Code bleibt klein
  });
}

test("station: the camera field sits exactly in the middle at the top and points up to the camera", async ({ page }) => {
  for (const [width, height] of [[1920, 1080], [1536, 740]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/station.html");
    const cam = await page.locator("#camBox").boundingBox();
    expect(Math.abs(cam.x + cam.width / 2 - width / 2)).toBeLessThanOrEqual(1);   // genau in der Bildschirmmitte, nicht nur in der Mitte der linken Spalte
    expect(cam.y).toBeLessThanOrEqual(10);                                          // ganz oben, bei der Webcam
  }
  await page.evaluate(() => document.getElementById("camBox").classList.add("on"));   // so sieht es mit laufender Kamera aus
  await expect(page.locator("#camHint")).toBeVisible();
  expect(await page.evaluate(() => getComputedStyle(document.getElementById("camHint"), "::before").content)).toContain("▲");   // Pfeil nach oben
});

test("station: the camera picture can be switched on and off, is off by default and is remembered", async ({ page }) => {
  await page.goto("/station.html");
  const videoSize = () => page.locator("#video").boundingBox().then(box => box.width * box.height);
  expect(await videoSize()).toBeLessThanOrEqual(1);                       // aus: nur der erkannte Code, kein Bild
  await page.evaluate(() => document.getElementById("camBox").classList.add("on"));   // Kamera läuft
  await page.locator("#camView").click();                                // 👁 am Kamerafeld
  expect(await videoSize()).toBeGreaterThan(1000);                        // an: das Kamerabild füllt das Feld
  await expect(page.locator("#camHint")).toBeHidden();                    // und überlagert nichts
  await page.reload();
  expect(await videoSize()).toBeGreaterThan(1000);                        // gemerkt
  await openSettings(page);
  await expect(page.locator("#showVideo")).toBeChecked();
  await page.uncheck("#showVideo");                                       // auch in den Einstellungen abschaltbar
  expect(await videoSize()).toBeLessThanOrEqual(1);
});

test("hashtags come out right however they are typed, and the case is kept", async ({ page }) => {
  await page.goto("/guest.html");
  const norm = await page.evaluate(() => Object.fromEntries([
    "java kotlin cloud", "java, kotlin, cloud", "#java #kotlin #cloud", "java,kotlin;cloud", "#java, kotlin  #cloud", "java\nkotlin\n\ncloud", "##java ,, #kotlin, cloud.",
    "Java Kotlin DevOps", "#Docs-as-Code, ArcHitecture", "C# C++ .NET", "java JAVA Java", "", "  ,, ## ", "#Ärger, Überfluss",
  ].map(text => [text, TagCode.normalizeTags(text)])));
  for (const text of ["java kotlin cloud", "java, kotlin, cloud", "#java #kotlin #cloud", "java,kotlin;cloud", "#java, kotlin  #cloud", "java\nkotlin\n\ncloud", "##java ,, #kotlin, cloud."]) expect(norm[text], text).toBe("#java #kotlin #cloud");
  expect(norm["Java Kotlin DevOps"]).toBe("#Java #Kotlin #DevOps");              // Groß-/Kleinschreibung bleibt
  expect(norm["#Docs-as-Code, ArcHitecture"]).toBe("#Docs-as-Code #ArcHitecture");
  expect(norm["C# C++ .NET"]).toBe("#C# #C++ #NET");                              // "C#" und "C++" bleiben, der Punkt am Rand fällt weg
  expect(norm["java JAVA Java"]).toBe("#java");                                    // doppelte nur einmal (das erste bleibt)
  expect(norm[""]).toBe(""); expect(norm["  ,, ## "]).toBe("");
  expect(norm["#Ärger, Überfluss"]).toBe("#Ärger #Überfluss");                     // Umlaute
  // das Längenlimit schneidet nur zwischen ganzen Hashtags
  const long = await page.evaluate(() => TagCode.normalizeTags(Array.from({ length: 60 }, (_, i) => "thema" + i).join(" ")));
  expect(long.length).toBeLessThanOrEqual(200);
  expect(long.split(" ").every(tag => /^#thema\d+$/.test(tag))).toBe(true);
});

test("guest page: the hashtags are tidied when leaving the field and shown on the QR page", async ({ page }) => {
  await page.goto("/guest.html");
  await page.fill("#name", "Gustav");
  await page.fill("#tags", "java, Kotlin #Cloud");
  await page.locator("#name").focus();   // Feld verlassen
  await expect(page.locator("#tags")).toHaveValue("#java #Kotlin #Cloud");
  await page.fill("#tags", "docs-as-code,  ArcHitecture");
  await page.click("#show");
  await expect(page.locator("#previewResult")).toHaveAttribute("aria-label", /#docs-as-code #ArcHitecture/);   // die Vorschau zeigt die aufgeräumten Hashtags
  const code = await page.evaluate(() => TagCode.encode({ n: "Gustav", t: document.getElementById("tags").value }));
  expect(await page.evaluate(c => TagCode.decode(c).t, code)).toBe("#docs-as-code #ArcHitecture");
});

test("guest page: a real label preview follows the typing and is shown with the QR code", async ({ page }) => {
  await page.goto("/guest.html");
  const ink = id => page.evaluate(id => { const c = document.getElementById(id), { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height); let n = 0; for (let i = 0; i < data.length; i += 4) if (data[i] < 100) n++; return { w: c.width, h: c.height, n }; }, id);
  await expect(page.locator("#previewForm")).toBeVisible();
  const empty = await ink("previewForm");
  await page.fill("#name", "Anna Schmidt");
  await expect.poll(async () => (await ink("previewForm")).n).toBeGreaterThan(empty.n + 500);   // der Name erscheint in der Vorschau
  const named = await ink("previewForm"), withName = named.n;
  expect(named.h).toBe(empty.h);                                  // die Papierbreite (48 mm) bleibt gleich, nur die Länge richtet sich nach dem Inhalt
  await page.fill("#tags", "java, Kotlin");
  await expect.poll(async () => (await ink("previewForm")).n).toBeGreaterThan(withName);        // Hashtags kommen dazu
  await page.click("#show");
  await expect(page.locator("#previewResult")).toBeVisible();
  expect((await ink("previewResult")).n).toBeGreaterThan(empty.n + 500);   // auch neben dem QR-Code
});

test("guest page: grey example texts in the fields are placeholders only and never end up on the tag", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("meetupapp.lang", "de"));
  await page.goto("/guest.html");
  for (const id of ["name", "greeting", "tags"]) {
    expect((await page.getAttribute("#" + id, "placeholder")).trim().length, id).toBeGreaterThan(2);   // ein Beispiel steht grau im Feld
    expect(await page.inputValue("#" + id), id).toBe("");                                              // aber es ist kein Inhalt
  }
  expect(await page.getAttribute("#name", "placeholder")).toMatch(/^\S+$/);                                // als Beispiel nur ein Vorname
  expect(await page.getAttribute("#tags", "placeholder")).toMatch(/^#\S+( #\S+)+$/);                    // Hashtags als Beispiel
  const color = await page.$eval("#name", el => getComputedStyle(el, "::placeholder").color);
  expect(color).toBe("rgb(168, 162, 158)");                                                              // grau
  // die Vorschau und der Code ignorieren die Beispiele
  const ink = () => page.evaluate(() => { const c = document.getElementById("previewForm"), { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height); let n = 0; for (let i = 0; i < data.length; i += 4) if (data[i] < 100) n++; return n; });
  expect(await ink()).toBe(0);                                                                           // das leere Etikett bleibt leer
  await page.fill("#name", "Anna");
  await page.click("#show");
  const code = await page.evaluate(() => TagCode.encode({ n: document.getElementById("name").value, g: document.getElementById("greeting").value, t: document.getElementById("tags").value }));
  expect(await page.evaluate(c => { const j = TagCode.decode(c); return [j.g, j.t]; }, code)).toEqual(["", ""]);
  // „Andere Hashtags" mischt nur die Hashtags neu (Chips und graues Beispiel), nicht das Namensbeispiel
  await page.click("#edit");
  const name = await page.getAttribute("#name", "placeholder"), seen = new Set();
  for (let i = 0; i < 12; i++) { await page.click("#moreIdeas"); seen.add(await page.getAttribute("#tags", "placeholder")); }
  expect(seen.size).toBeGreaterThan(3);
  expect(await page.getAttribute("#name", "placeholder")).toBe(name);
});

for (const [width, height] of [[412, 915], [915, 412], [1920, 1080]]) {
  test(`station: the camera buttons sit beside the camera field and never cover it (${width} x ${height})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/station.html");
    await page.evaluate(() => document.getElementById("camBox").classList.add("on"));   // so sieht es mit laufender Kamera aus
    const box = await page.locator("#camBox").boundingBox();
    for (const id of ["cam", "camView"]) {
      const button = await page.locator("#" + id).boundingBox();
      expect(button.x, id).toBeGreaterThanOrEqual(box.x + box.width);   // rechts neben dem Feld, nicht darauf
      expect(button.x + button.width, id).toBeLessThanOrEqual(width);   // und ganz im Bild
    }
    expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThanOrEqual(1);   // das Feld bleibt exakt in der Mitte
  });
}

test("what the guest enters is printed: no first-name checkbox, the full name goes through to the station", async ({ page }) => {
  await page.goto("/guest.html");
  await expect(page.locator("#first")).toHaveCount(0);   // der Haken „Nur Vorname drucken“ ist weg
  await page.evaluate(() => { const encode = TagCode.encode; TagCode.encode = o => (window.__code = encode(o)); });
  await page.fill("#name", "Anna Maria Schmidt");
  await page.click("#show");
  const code = await page.evaluate(() => window.__code);
  expect(await page.evaluate(c => TagCode.decode(c).f, code)).toBe(false);
  await page.goto("/station.html");
  await scan(page, code);
  const app = page.frameLocator("#app");
  await expect(app.locator("#name")).toHaveValue("Anna Maria Schmidt");
  await expect(app.locator("#firstOnly")).toHaveAttribute("aria-pressed", "false");   // die App druckt den ganzen Namen
});

test("guest page: the adjective line is only rolled, never typed, and can be removed again", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("meetupapp.lang", "de"));
  await page.goto("/guest.html");
  await expect(page.locator("#lGreeting")).toHaveText("Ich bin …");
  await expect(page.locator("#greeting")).toHaveAttribute("readonly", "");
  await expect(page.locator("#greeting")).toHaveAttribute("placeholder", "Tippe auf einen Würfel");
  await page.locator("#greeting").click({ force: true });
  await page.keyboard.type("selbst getippt");
  expect(await page.inputValue("#greeting")).toBe("");                       // tippen ändert nichts
  await page.click("#dice");
  expect((await page.inputValue("#greeting")).length).toBeGreaterThan(3);   // gewürfelt
  const ink = () => page.evaluate(() => { const c = document.getElementById("previewForm"), { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height); let n = 0; for (let i = 0; i < data.length; i += 4) if (data[i] < 100) n++; return n; });
  await expect.poll(ink).toBeGreaterThan(300);                               // das Adjektiv erscheint in der Vorschau
  await page.click("#greetingClear");
  expect(await page.inputValue("#greeting")).toBe("");                       // wieder ohne
  await expect.poll(ink).toBe(0);
});
