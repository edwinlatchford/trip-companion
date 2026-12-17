// End-to-end check in headless Chrome at phone size.
// node tests/e2e.mjs <link-file> <screens-dir>
import { chromium } from "playwright-core";
import { readFileSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { serve } from "./serve.mjs";

const linkFile = process.argv[2];
const screens = process.argv[3] || "tests/out";
mkdirSync(screens, { recursive: true });
const key = readFileSync(linkFile, "utf8").match(/#k=([A-Za-z0-9_-]+)/)[1];
const PORT = 8123;
const base = `http://localhost:${PORT}/`;
const server = await serve(PORT);
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};
const ctxOpts = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  geolocation: { latitude: 22.284, longitude: 114.1503 },
  permissions: ["geolocation"],
};

try {
  // 1. No key: lock screen.
  let ctx = await browser.newContext(ctxOpts);
  let page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(base);
  await page.waitForSelector("#lock:not([hidden])");
  const lockText = await page.textContent("#lock-text");
  check("lock screen without key", lockText === "Open the private link to use this page, or paste it here.", lockText);
  await page.screenshot({ path: `${screens}/01-lock.png` });
  await ctx.close();

  // 2. Wrong key: mismatch message.
  ctx = await browser.newContext(ctxOpts);
  page = await ctx.newPage();
  await page.goto(`${base}#k=${randomBytes(32).toString("base64url")}`);
  await page.waitForSelector("#lock:not([hidden])");
  const wrong = await page.textContent("#lock-text");
  check("wrong key message", wrong.startsWith("This link doesn't match"), wrong);
  await ctx.close();

  // 3. Private link unlocks and strips the key.
  ctx = await browser.newContext(ctxOpts);
  page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(`${base}?debug=1#k=${key}`);
  await page.waitForFunction(() => window.__companion && window.__companion.bundle);
  const url = page.url();
  check("key stripped from the address bar", !url.includes("#k=") && !url.includes(key), url);
  const stored = await page.evaluate(() => localStorage.getItem("tc.key"));
  check("key kept on the phone", stored === key);
  await page.screenshot({ path: `${screens}/02-talk-empty.png` });

  // 4. Plan view.
  await page.click("#tab-plan");
  await page.waitForSelector(".daytabs button");
  const dayTabs = await page.$$eval(".daytabs button", (b) => b.map((x) => x.textContent));
  check("plan view day tabs", dayTabs.length === 4, dayTabs.join(", "));
  await page.click(".daytabs button:nth-child(2)");
  const steps = await page.$$eval(".step", (s) => s.length);
  const planCards = await page.$$eval("#view-plan .card", (c) => c.length);
  check("plan steps and cards", steps === 3 && planCards >= 4, `${steps} steps, ${planCards} cards`);
  const fixed = await page.$$eval(".fixed p", (p) => p.map((x) => x.textContent));
  check("fixed points shown", fixed.length === 1, fixed.join(" | "));
  await page.screenshot({ path: `${screens}/03-plan.png` });
  await page.click("#view-plan details.alt summary");
  await page.screenshot({ path: `${screens}/04-plan-alts.png`, fullPage: false });

  // 5. Places view.
  await page.click("#tab-places");
  await page.waitForSelector("#view-places .card");
  const allCards = await page.$$eval("#view-places .card", (c) => c.length);
  check("places view lists every place", allCards === 8, String(allCards));
  await page.fill("#view-places .filter", "cash");
  const cashCards = await page.$$eval("#view-places .card h3", (c) => c.map((x) => x.textContent));
  check("places filter", cashCards.length === 2, cashCards.join(", "));
  await page.screenshot({ path: `${screens}/05-places.png` });
  await page.fill("#view-places .filter", "");

  // 6. Client tools via the debug hook, with location at Man Mo Temple.
  await page.click("#tab-talk");
  const found = await page.evaluate(() => window.__companion.tools.find_places({ near: "me", limit: 4 }));
  const parsed = JSON.parse(found);
  check(
    "find_places near me",
    parsed.places[0].id === "man-mo-temple" && typeof parsed.places[1].walk_minutes === "number",
    found.slice(0, 160),
  );
  const nearText = await page.textContent("#near");
  check("header shows near place", nearText.includes("Man Mo Temple"), nearText);
  const auto = await page.$$eval("#log .card", (c) => c.map((x) => x.dataset.id));
  check(
    "find_places puts its shown places on screen",
    auto.join(",") === "man-mo-temple,pmq,tai-kwun" && parsed.shown.join(",") === auto.join(","),
    `${auto.join(",")} / shown ${parsed.shown}`,
  );
  // The same cards again right after: nothing new on screen.
  const shown = await page.evaluate(() =>
    window.__companion.tools.show_places({ ids: "pmq,tai-kwun,nope", headline: "Close by" }),
  );
  check("show_places result text", shown === "shown: PMQ, Tai Kwun; not found: nope", shown);
  check("show_places repeating them adds no card", (await page.$$eval("#log .card", (c) => c.length)) === 3);
  const search = await page.evaluate(() => window.__companion.tools.show_map_search({ query: "pharmacy near me" }));
  check("show_map_search result", search === "shown");
  const logCards = await page.$$eval("#log .card", (c) => c.length);
  check("cards rendered in the transcript", logCards === 4, String(logCards));
  const hrefs = await page.$$eval('#log .card[data-id="pmq"] .btn, #log .card.search .btn', (a) => a.map((x) => x.href));
  const mapsOk = hrefs[0].startsWith("https://www.google.com/maps/search/?api=1&query=PMQ%2C%2035%20Aberdeen%20Street");
  const dirOk = hrefs[1].startsWith("https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=PMQ");
  // With a fix in the city, the search centres on the phone.
  const searchOk = hrefs[hrefs.length - 1] === "https://www.google.com/maps/search/pharmacy%20near%20me/@22.284,114.1503,16z";
  check("card button URLs", mapsOk && dirOk && searchOk, `${hrefs.slice(0, 2).join(" | ")} | ${hrefs[hrefs.length - 1]}`);
  const targets = await page.$$eval("#log .card .btn", (a) => a.every((x) => x.target === "_blank"));
  check("card buttons open a new tab", targets);
  await page.screenshot({ path: `${screens}/06-talk-cards.png` });

  // 7. Talk with no agent id gives a plain message.
  await page.click("#talk");
  await page.waitForTimeout(300);
  const status = await page.textContent("#status");
  check("talk without agent shows plain error", status.startsWith("Voice isn't set up yet"), status);
  await page.fill("#text", "What's next?");
  await page.click("#ask button");
  await page.waitForTimeout(300);
  const status2 = await page.textContent("#status");
  const userBubble = await page.$$eval(".msg.user p", (p) => p.map((x) => x.textContent));
  check("typed question shown and plain error", userBubble.includes("What's next?") && status2.includes("isn't set up yet"), status2);
  await page.screenshot({ path: `${screens}/07-not-set-up.png` });

  // 8. Reload without the hash: still unlocked and the transcript carries over.
  await page.goto(`${base}?debug=1`);
  await page.waitForFunction(() => window.__companion && window.__companion.bundle);
  const kept = await page.$$eval("#log .card", (c) => c.length);
  check("reload keeps key and transcript", kept === 4, String(kept));

  // 9. Offline: cached data still opens the plan.
  await ctx.setOffline(true);
  await page.reload().catch(() => {});
  await page.waitForTimeout(1500);
  const offlineUnlocked = await page.evaluate(() => !document.body.classList.contains("locked")).catch(() => false);
  check("offline reload opens from cache", offlineUnlocked);
  await page.screenshot({ path: `${screens}/08-offline.png` });
  await ctx.setOffline(false);

  check("no page errors", errors.length === 0, errors.join(" | ").slice(0, 300));
  await ctx.close();
} finally {
  await browser.close();
  server.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
