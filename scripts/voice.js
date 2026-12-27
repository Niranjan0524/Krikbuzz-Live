// No real microphone is accessed. Use a synthetic WAV for a live transcription.
import { chromium } from "playwright";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { createApp } from "../server/app.js";

const [origin, wav] = process.argv.slice(2);
if (origin && !wav)
  throw Error('Provide a synthetic WAV clip asking "Who is the top scorer?"');
const request = async (url, { body }) => {
  if (url.endsWith("/audio/transcriptions")) {
    assert.ok(body.get("file").size >= 512);
    return Response.json({ text: "Who is the top scorer?" });
  }
  const payload = JSON.parse(body);
  const value =
    payload.response_format.json_schema.schema.properties.value.type === "array"
      ? ["{bowler} to {batter} — four."]
      : "top";
  return Response.json({
    choices: [{ message: { content: JSON.stringify({ value }) } }],
  });
};
const app = origin
  ? null
  : await createApp({
      env: { GROQ_API_KEY: "test", GROQ_ENABLED: "true" },
      request,
      dir: "memory://",
      interval: 0,
    });
if (app) {
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  await app.tick(4);
}
const base = origin || "http://127.0.0.1:" + app.server.address().port;
const browser = await chromium.launch({
  channel: "chrome",
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    ...(wav
      ? ["--use-file-for-fake-audio-capture=" + resolve(wav) + "%noloop"]
      : []),
  ],
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let uploads = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/voice")) uploads++;
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto(base);
  await button("Ask the match").click();
  await button("Ask by voice").click();
  await button("Send voice question").waitFor();
  await page.waitForTimeout(wav ? 3000 : 1100);
  assert.equal(uploads, 0);
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390);
  await button("Send voice question").click();
  await page.locator("dialog .answer,dialog .voice-error").waitFor();
  const text = await page.locator("dialog .ask").innerText();
  console.log(text);
  assert.equal(await page.locator("dialog .voice-error").count(), 0);
  assert.equal(uploads, 1);
  const transcript = await page.locator("dialog .asked").innerText();
  console.log("Transcript:", transcript);
  assert.match(transcript, /top scor/i);
  assert.match(await page.locator("dialog .answer").innerText(), /top scorer/i);
  await button("Ask by voice").click();
  await button("Send voice question").waitFor();
  await button("Cancel voice").click();
  await button("Ask by voice").waitFor();
  assert.equal(uploads, 1);
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("denied", "NotAllowedError");
    };
  });
  await button("Ask by voice").click();
  await page.getByText(/Microphone access is blocked/).waitFor();
  assert.equal(uploads, 1);
  const input = page.getByRole("textbox", { name: "Question" });
  await input.fill("Top scorer?");
  await button("Ask").click();
  assert.equal(await input.inputValue(), "");
  await page.locator("dialog .answer").waitFor();
  assert.equal(await page.locator("dialog .asked").innerText(), "Top scorer?");
  assert.equal(await input.inputValue(), "");
  if (!origin) {
    await page.route("**/demo/ask", (route) => route.abort());
    await input.fill("How many runs?");
    await input.press("Enter");
    await page.locator("dialog .answer").waitFor();
    assert.equal(await input.inputValue(), "How many runs?");
  }
  assert.deepEqual(errors, []);
  console.log(
    "Recording, explicit send, transcript, answer, cancellation and denied permission passed.",
  );
} finally {
  await browser.close();
  await app?.close();
}
