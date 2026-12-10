const { test, expect } = require("@playwright/test");
const { fillLabel } = require("./helpers");

const imageWidth = page => page.evaluate(() => document.getElementById("tag").naturalWidth);

test("the live view in a second window follows the editor", async ({ context }) => {
  const editor = await context.newPage();
  await editor.goto("/index.html");
  await fillLabel(editor);
  const view = await context.newPage();
  await view.goto("/view.html");
  await expect.poll(() => imageWidth(view)).toBeGreaterThan(0);   // zeigt beim Öffnen sofort das aktuelle Etikett
  const before = await imageWidth(view);
  await fillLabel(editor, { name: "Maximilian Alexander", tags: "java kotlin cloud testing devops" });
  await expect.poll(() => imageWidth(view)).not.toBe(before);
});

test("the live view keeps showing the last label when the editor is closed", async ({ context }) => {
  const editor = await context.newPage();
  await editor.goto("/index.html");
  await fillLabel(editor);
  await editor.close();
  const view = await context.newPage();
  await view.goto("/view.html");
  await expect.poll(() => imageWidth(view)).toBeGreaterThan(0);
});

test("the live view never rotates the label, whatever the window shape", async ({ context }) => {
  const editor = await context.newPage();
  await editor.goto("/index.html");
  await fillLabel(editor);
  const view = await context.newPage();
  await view.goto("/view.html");
  await expect.poll(() => imageWidth(view)).toBeGreaterThan(0);
  for (const size of [{ width: 1000, height: 700 }, { width: 420, height: 800 }, { width: 300, height: 300 }]) {
    await view.setViewportSize(size);
    const box = await view.locator("#tag").boundingBox();
    expect(box.width, JSON.stringify(size)).toBeGreaterThan(box.height);   // bleibt liegend
  }
});

test("the editor button opens the live view in a popup", async ({ page, context }) => {
  await page.goto("/index.html");
  const [popup] = await Promise.all([context.waitForEvent("page"), page.click("#openView")]);
  await expect(popup).toHaveURL(/view\.html/);
});
