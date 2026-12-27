import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
mkdirSync("artifacts", { recursive: true });
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "chrome",
});
try {
  const context = await browser.newContext({
    viewport: { width: 1360, height: 940 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto(process.argv[2] || "http://127.0.0.1:3000/");
  await page.getByText("Live", { exact: true }).last().waitFor();
  await page.locator(".ball").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: "artifacts/desktop.png" });
  await button("Top scorer?").click();
  await page.locator(".answer").waitFor();
  for (const width of [1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.screenshot({ path: "artifacts/phone-" + width + ".png" });
    assert.equal(await page.evaluate(() => document.body.scrollWidth), width);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await button("Sign up").click();
  await page.getByLabel("Name", { exact: true }).fill("Test fan");
  await page.getByLabel("Email").fill("ui" + Date.now() + "@example.com");
  await page.getByLabel("Password").fill("example-password");
  await button("Create account").click();
  await page.locator(".profile").waitFor();
  await button("Fan chat").click();
  await page.getByLabel("Chat message").fill("Fantastic innings!");
  await button("Send message").click();
  await page.getByText("Fantastic innings!").last().waitFor();
  await button("Predict").click();
  await page.locator("dialog .ranges button").first().click();
  await button("Lock prediction").click();
  await button("Prediction locked").waitFor();
  await button("Close").click();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await context.setOffline(true);
  await page.reload();
  await button("Scorecard").click();
  await page.locator("table").first().waitFor();
  await page.screenshot({ path: "artifacts/offline.png" });
  await context.setOffline(false);
  await page.locator(".live:not(.off)").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Desktop, mobile, ask, signup, chat, prediction, offline reload and reconnect passed.",
  );
} finally {
  await browser.close();
}
