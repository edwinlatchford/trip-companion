// Exercises the voice and text start paths against an agent id that can't
// connect, with a fake microphone. Checks the fallback and plain errors.
// node tests/e2e-voice.mjs <link-file> <fake-bundle> <screens-dir>
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { serve } from "./serve.mjs";

const [linkFile, fakeBundle, screens = "tests/out"] = process.argv.slice(2);
const key = readFileSync(linkFile, "utf8").match(/#k=([A-Za-z0-9_-]+)/)[1];
const server = await serve(8124);
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
});
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  permissions: ["microphone", "geolocation"],
  geolocation: { latitude: 22.284, longitude: 114.1503 },
});
const page = await ctx.newPage();
const hosts = new Set();
const errors = [];
page.on("request", (r) => {
  const u = new URL(r.url());
  if (u.hostname !== "localhost") hosts.add(`${u.protocol}//${u.hostname}${u.pathname.split("/").slice(0, 4).join("/")}`);
});
page.on("websocket", (ws) => hosts.add(ws.url().split("?")[0]));
page.on("pageerror", (e) => errors.push(String(e)));
await page.route("**/data.enc", (route) => route.fulfill({ body: readFileSync(fakeBundle), contentType: "application/octet-stream" }));
await page.goto(`http://localhost:8124/?debug=1#k=${key}`);
await page.waitForFunction(() => window.__companion && window.__companion.bundle);
const other = await page.textContent("#other");
console.log(`other way in: ${other}`);
await page.click("#talk");
const t0 = Date.now();
await page.waitForFunction(() => /Couldn't connect|Microphone blocked|Listening/.test(document.querySelector("#status").textContent), null, { timeout: 60000 }).catch(() => {});
const status = await page.textContent("#status");
const talkLabel = await page.textContent("#talk");
console.log(`voice: "${status}" after ${Date.now() - t0} ms; button "${talkLabel}"`);
await page.screenshot({ path: `${screens}/09-voice-fail.png` });
await page.fill("#text", "Is it far?");
await page.click("#ask button");
await page.waitForFunction(() => /Couldn't send|Connected/.test(document.querySelector("#status").textContent), null, { timeout: 60000 }).catch(() => {});
console.log(`text: "${await page.textContent("#status")}"`);
console.log(`hosts contacted: ${[...hosts].join(" , ")}`);
console.log(`page errors: ${errors.length ? errors.join(" | ") : "none"}`);
await browser.close();
server.close();
