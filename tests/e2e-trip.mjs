// A second trip in headless Chrome at phone size: its bundle renders in its
// own words, and a phone that switches trip drops the old trip's chat,
// My updates, saved view and "every typed question" (keeping the key).
//
// node tests/e2e-trip.mjs [--places <places.json> --plan <plan.json>]
//   [--expect-days fri,sat,sun] [--expect-tz Australia/Sydney] [--screens <dir>]
//
// The trip defaults to tests/fixtures/sydney-*.json; the first trip is the
// Hong Kong fixture without a trip object. Bundles and key are throwaway, made
// in a temp folder: no private link needed, and nothing is written to the repo.
import { chromium } from "playwright-core";
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "./serve.mjs";
import { tripSettings, nearestPlace, haversineMeters, findPlaces } from "../src/catalog.js";

const argv = process.argv.slice(2);
const opt = (name, fallback) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback);
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const placesFile = opt("places", here("./fixtures/sydney-places.json"));
const planFile = opt("plan", here("./fixtures/sydney-plan.json"));
const screens = opt("screens", join(tmpdir(), "tc-e2e-trip"));
mkdirSync(screens, { recursive: true });

// ---------------------------------------------------------------- bundles

const work = mkdtempSync(join(tmpdir(), "tc-trip-"));
process.on("exit", () => rmSync(work, { recursive: true, force: true }));
const key = randomBytes(32).toString("base64url");
const file = (name, text) => (writeFileSync(join(work, name), text), join(work, name));
const linkFile = file("link.txt", `https://example.invalid/#k=${key}\n`);
// A made-up backup brain, so its panel and the "every typed question" switch show.
const tool = (name, props) => ({ type: "function", function: { name, description: name, parameters: { type: "object", properties: props } } });
const brain = [
  "--knowledge", file("knowledge.md", "Made-up test knowledge."),
  "--fb-prompt", file("prompt.txt", "Time: {{hk_time}}. Here: {{here}}. Recap: {{recap}}. Updates: {{updates}}. {{knowledge}}"),
  "--fb-tools", file("tools.json", JSON.stringify([
    tool("find_places", { near: { type: "string" }, to: { type: "string" }, kind: { type: "string" } }),
    tool("show_places", { ids: { type: "string" }, headline: { type: "string" } }),
    tool("show_map_search", { query: { type: "string" } }),
  ])),
];
function bundle(name, places, plan) {
  const out = join(work, `${name}.enc`);
  const run = spawnSync(
    process.execPath,
    [here("../scripts/make-bundle.mjs"), "--places", places, "--plan", plan, "--link-file", linkFile,
      "--agent-id", "agent_test", "--share-url", "https://example.invalid/talk", ...brain, "--out", out],
    { encoding: "utf8" },
  );
  if (run.status !== 0) throw new Error(`make-bundle failed for ${name}:\n${run.stderr}`);
  console.log(run.stdout.trim().replace(out, `<tmp>/${name}.enc`));
  return readFileSync(out);
}
const firstTrip = {
  name: "first trip",
  bytes: bundle("first", here("./fixtures/places.json"), here("./fixtures/plan.json")),
  places: JSON.parse(readFileSync(here("./fixtures/places.json"), "utf8")),
  plan: JSON.parse(readFileSync(here("./fixtures/plan.json"), "utf8")),
};
const nextTrip = {
  name: "next trip",
  bytes: bundle("next", placesFile, planFile),
  places: JSON.parse(readFileSync(placesFile, "utf8")),
  plan: JSON.parse(readFileSync(planFile, "utf8")),
};
for (const t of [firstTrip, nextTrip]) {
  t.trip = tripSettings(t.plan.trip);
  // A point in the middle of things: beside the place with most others within 1.5 km.
  const busiest = t.places
    .map((p) => ({ p, n: t.places.filter((q) => haversineMeters(p, q) < 1500).length }))
    .sort((a, b) => b.n - a.n)[0].p;
  t.city = { lat: busiest.lat + 0.0003, lng: busiest.lng };
  t.far = { lat: t.city.lat + 0.9, lng: t.city.lng }; // about 100 km north
}
nextTrip.expectDays = (opt("expect-days") || nextTrip.plan.days.map((d) => d.key).join(",")).split(",");
nextTrip.expectTz = opt("expect-tz") || nextTrip.plan.tz;
firstTrip.expectDays = firstTrip.plan.days.map((d) => d.key);
firstTrip.expectTz = firstTrip.plan.tz;

// ---------------------------------------------------------------- browser

const PORT = 8127;
const base = `http://localhost:${PORT}/`;
const server = await serve(PORT);
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const results = [];
const check = (name, ok, detail = "") => {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${String(detail).replace(/\s+/g, " ").slice(0, 200)}` : ""}`);
};
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "POST, OPTIONS" };

// One phone: a browser context whose data.enc is whichever bundle is current.
async function phone(at) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
    geolocation: { latitude: at.lat, longitude: at.lng },
    permissions: ["geolocation"],
  });
  const page = await ctx.newPage();
  const st = { ctx, page, errors: [], brainBodies: [], current: null };
  page.on("pageerror", (e) => st.errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && st.errors.push(m.text()));
  await page.route("**/data.enc", (r) => r.fulfill({ status: 200, body: st.current.bytes, headers: { "content-type": "application/octet-stream" } }));
  await page.route("https://api.elevenlabs.io/**", (r) => r.abort());
  // The backup brain: calls find_places first, then answers and repeats the
  // shown cards with show_places, as a model might.
  await page.route("https://openrouter.ai/**", async (r) => {
    const req = r.request();
    if (req.method() === "OPTIONS") return r.fulfill({ status: 204, headers: CORS });
    const body = req.postDataJSON();
    st.brainBodies.push(body);
    const last = body.messages[body.messages.length - 1];
    const message =
      last.role === "tool"
        ? { content: "Test answer.", tool_calls: [{ id: "s1", type: "function", function: { name: "show_places", arguments: JSON.stringify({ ids: (JSON.parse(last.content).shown || []).join(",") }) } }] }
        : /sights/i.test(last.content)
          ? { content: null, tool_calls: [{ id: "f1", type: "function", function: { name: "find_places", arguments: '{"near":"me","kind":"sight"}' } }] }
          : { content: "Plain test answer." };
    r.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ model: "test/model", choices: [{ message }] }) });
  });
  return st;
}

async function open(st, trip, { reload = false } = {}) {
  st.current = trip;
  if (reload) await st.page.reload();
  else await st.page.goto(`${base}?debug=1#k=${key}`);
  await st.page.waitForFunction(() => window.__companion?.bundle && !document.body.classList.contains("locked"));
  await st.page.waitForTimeout(300);
}

const stored = (page) =>
  page.evaluate(() => Object.fromEntries(["tc.trip", "tc.log", "tc.updates", "tc.view", "tc.fb", "tc.key"].map((k) => [k, localStorage.getItem(k)])));

// What the phone has set aside for other trips: every "tc.<name>@<trip id>" key.
const aside = (page) =>
  page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter((k) => k.includes("@")).sort().map((k) => [k, localStorage.getItem(k)])));

async function brainOn(page, keyText) {
  await page.click("#tab-talk");
  await page.click("#fb-open");
  await page.fill("#fb-panel input[type=password]", keyText);
  await page.locator("#fb-panel input[type=password]").dispatchEvent("change");
  const box = page.locator("#fb-panel label.fbcheck", { hasText: "every typed question" }).locator("input");
  if (!(await box.isChecked())) await box.click();
  await page.click("#fb-panel button:has-text('Done')");
}

async function ask(page, text) {
  await page.click("#tab-talk");
  await page.fill("#text", text);
  await page.click("#ask button[type=submit]");
  await page.waitForFunction(() => !document.querySelector("#status")?.textContent.includes("…"), null, { timeout: 30000 });
  await page.waitForTimeout(300);
}

async function saveUpdates(page, text) {
  await page.click("#tab-talk");
  await page.click("#up-open");
  await page.fill("#up-panel textarea", text);
  await page.click("#up-panel button:has-text('Save')");
}

// "12:00 on the trip's second day" as an instant, in the trip's time zone.
function noonOnDay2(plan) {
  const day = plan.days[Math.min(1, plan.days.length - 1)].date;
  const guess = Date.parse(`${day}T12:00:00Z`);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: plan.tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(new Date(guess))
      .map((p) => [p.type, p.value]),
  );
  const shown = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return new Date(guess - (shown - guess));
}

// ---------------------------------------------------------------- 1. render

async function render(trip) {
  const T = trip.name;
  const st = await phone(trip.city);
  const { page } = st;
  await page.clock.setFixedTime(noonOnDay2(trip.plan));
  await open(st, trip);
  const legacy = trip.trip.id === "legacy";
  const texts = [];
  const grab = async (where) => {
    await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
    const t = await page.evaluate(() => {
      const attrs = [...document.querySelectorAll("[placeholder],[aria-label],[title],option")].map(
        (n) => `${n.getAttribute("placeholder") || ""} ${n.getAttribute("aria-label") || ""} ${n.getAttribute("title") || ""} ${n.tagName === "OPTION" ? n.textContent : ""}`,
      );
      return `${document.body.innerText}\n${attrs.join("\n")}`;
    });
    texts.push({ where, t });
  };

  const meta = await page.evaluate(() => ({ tz: window.__companion.bundle.tz, days: window.__companion.bundle.plan.days.map((d) => d.key), trip: window.__companion.bundle.trip || null }));
  check(`${T}: opens, day keys ${trip.expectDays.join("/")}`, meta.days.join(",") === trip.expectDays.join(","), meta.days.join(","));
  check(`${T}: time zone ${trip.expectTz}`, meta.tz === trip.expectTz, meta.tz);
  check(`${T}: bundle carries the trip at the top`, legacy ? meta.trip === null : meta.trip?.id === trip.trip.id, JSON.stringify(meta.trip)?.slice(0, 80));
  const clock = await page.textContent("#time");
  const day2 = trip.plan.days[Math.min(1, trip.plan.days.length - 1)];
  const nowHead = await page.textContent("#view-now h2.day-title");
  check(`${T}: Now is the second day at 12:00 trip time`, clock === "12:00" && nowHead.startsWith(day2.label || day2.key), `${clock} | ${nowHead}`);
  await page.screenshot({ path: `${screens}/${legacy ? "first" : "next"}-1-now.png` });
  await page.click("button:has-text('Swaps and rain plans')");
  await grab("Now");

  await page.click("#tab-plan");
  const tabs = await page.$$eval(".daytabs button", (b) => b.length);
  let rendered = 0;
  for (let i = 1; i <= tabs; i++) {
    await page.click(`.daytabs button:nth-child(${i})`);
    if ((await page.textContent("#view-plan h2.day-title")).trim()) rendered++;
    await grab(`Plan day ${i}`);
  }
  check(`${T}: Plan renders every day`, tabs === trip.plan.days.length && rendered === tabs, `${rendered}/${tabs}`);

  await page.click("#tab-places");
  const all = await page.$$eval("#view-places .card", (c) => c.length);
  check(`${T}: Places lists every place`, all === trip.places.length, `${all}/${trip.places.length}`);
  // With a fix in the city, a card across the water says so.
  const side = nearestPlace(trip.places, trip.city).place?.side;
  const otherSide = trip.trip.other_side.charAt(0).toUpperCase() + trip.trip.other_side.slice(1);
  if (trip.places.some((p) => side && p.side && p.side !== side)) {
    const metas = await page.$$eval("#view-places .card .meta", (m) => m.map((x) => x.textContent));
    check(`${T}: other side reads "${otherSide}"`, metas.some((m) => m.endsWith(` · ${otherSide}`)), metas.find((m) => m.endsWith(otherSide)));
  }
  await grab("Places by type");

  await page.click("#view-places .seg button:has-text('Near me')");
  await page.waitForFunction(() => document.querySelector(".nearlist .card"), null, { timeout: 10000 }).catch(() => {});
  const near = await page.$$eval(".nearlist .card .meta", (m) => m.map((x) => x.textContent));
  const note = await page.textContent(".nearlist .note");
  check(`${T}: Near me from the city gives distances`, /^You're \d+ min walk from .+\.$/.test(note) && near.some((m) => /\d+ min walk/.test(m)), `${note} | ${near.length} cards`);
  await page.screenshot({ path: `${screens}/${legacy ? "first" : "next"}-2-near.png` });
  await grab("Places near me");
  // A long walk on the same side, from a place whose 12 nearest (as the
  // page lists them) include one.
  let from = null;
  for (const p of trip.places) {
    const r = JSON.parse(await findPlaces(trip.places, { near: p.id, limit: 12 }, null, trip.plan.trip));
    if (r.places.some((it) => it.note)) {
      from = p;
      break;
    }
  }
  if (from) {
    await page.selectOption(".fromsel", from.id);
    await page.waitForFunction(() => /^Measured from/.test(document.querySelector(".nearlist .note")?.textContent || ""), null, { timeout: 10000 }).catch(() => {});
    const long = (await page.$$eval(".nearlist .card .meta", (m) => m.map((x) => x.textContent))).filter((m) => / km, /.test(m));
    check(`${T}: a long walk names "${trip.trip.far_hop}"`, long.length > 0 && long.every((m) => m.endsWith(`km, ${trip.trip.far_hop}`)), long[0]);
    await grab("Places from a place");
    await page.selectOption(".fromsel", "me");
  }

  // 100 km away.
  await page.evaluate(([lat, lng]) => window.__companion.setFix(lat, lng), [trip.far.lat, trip.far.lng]);
  await page.click("#view-places .seg button:has-text('By type')");
  await page.click("#view-places .seg button:has-text('Near me')");
  await page.waitForFunction(() => /right now|unavailable|Pick a place/.test(document.querySelector(".nearlist .note")?.textContent || ""), null, { timeout: 10000 }).catch(() => {});
  const farNote = await page.textContent(".nearlist .note");
  check(`${T}: 100 km away: "not in ${trip.trip.place}"`, farNote === `You're not in ${trip.trip.place} right now. Pick a place to measure from.`, farNote);
  await page.screenshot({ path: `${screens}/${legacy ? "first" : "next"}-3-far.png` });
  await grab("Places far away");
  const cardsBefore = await page.$$eval("#log .card", (c) => c.length);
  const farTool = await page.evaluate(() => window.__companion.tools.find_places({ near: "me" }));
  check(
    `${T}: find_places far away says so, no cards`,
    farTool.startsWith(`They are not in ${trip.trip.place} right now: the nearest place in the guide is about `) && (await page.$$eval("#log .card", (c) => c.length)) === cardsBefore,
    farTool.slice(0, 90),
  );
  // The backup brain hears {{here}} in the trip's words.
  await brainOn(page, "sk-dummy-test");
  await ask(page, "Where am I?");
  const prompt = st.brainBodies.at(-1)?.messages?.[0]?.content || "";
  check(`${T}: {{here}} far away is "not in ${trip.trip.place} right now"`, prompt.includes(`Here: not in ${trip.trip.place} right now.`), (prompt.match(/Here: [^.]*/) || [""])[0]);
  check(`${T}: {{hk_time}} is trip time and names no place`, /^Time: \w+day \d+ \w+ \d{4}, 12:00\. /.test(prompt) && !/Hong Kong|Sydney/.test(prompt.split(". Here:")[0]), prompt.split(". Here:")[0]);

  // Talk with both panels open.
  await page.click("#tab-talk");
  await grab("Talk");
  await page.click("#up-open");
  await grab("My updates");
  await page.click("#fb-open");
  await grab("Backup brain");
  await page.screenshot({ path: `${screens}/${legacy ? "first" : "next"}-4-talk.png` });

  const all_text = texts.map((x) => x.t).join("\n");
  if (legacy) {
    check(`${T}: the old wording stays`, /Other side of the harbour/.test(all_text) && /km, MTR or taxi/.test(all_text));
  } else {
    // The trip's own text may name somewhere (a customs note, say): count
    // only what the page itself adds.
    const dataHits = await page.evaluate(() => {
      const out = [];
      const walk = (v, path) => {
        if (typeof v === "string") {
          if (/Hong Kong|\bMTR\b/.test(v)) out.push([path, v]);
        } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
        else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
      };
      walk(window.__companion.bundle.places, "places");
      walk(window.__companion.bundle.plan, "plan");
      return out;
    });
    const pageHits = [];
    for (const { where, t } of texts) {
      let rest = t;
      for (const [, s] of dataHits) rest = rest.split(s).join(" ");
      for (const m of rest.matchAll(/.{0,40}(Hong Kong|\bMTR\b).{0,40}/g)) pageHits.push(`${where}: ${m[0]}`);
    }
    check(`${T}: no "Hong Kong" or "MTR" from the page anywhere`, !pageHits.length, pageHits.join(" | "));
    if (dataHits.length) console.log(`  note: the trip's own data names Hong Kong or MTR in ${dataHits.map(([p]) => p).join(", ")}`);
    const other = await page.textContent("#other");
    check(`${T}: backup link line is neutral`, other === "Backup: ElevenLabs' voice-only page, no cards. Where the companion is blocked, this is too.", other);
  }
  check(`${T}: no page errors`, !st.errors.length, st.errors.join(" | "));
  await st.ctx.close();
}

// ---------------------------------------------------------------- 2. switch

async function switchTrips() {
  const st = await phone(firstTrip.city);
  const { page } = st;
  const S = "switch";
  // The first trip, on a phone that has never stored a trip id.
  await open(st, firstTrip);
  await brainOn(page, "sk-dummy-test");
  await saveUpdates(page, "First trip note");
  await ask(page, "Any sights near me?");
  const groups = await page.$$eval("#log > *", (n) => n.map((x) => (x.matches(".cards") ? `cards:${[...x.querySelectorAll(".card")].map((c) => c.dataset.id)}` : x.className)));
  const tool = st.brainBodies.at(-1)?.messages?.find((m) => m.role === "tool")?.content || "";
  const shown = JSON.parse(tool || "{}").shown || [];
  check(
    `${S}: backup brain's find_places cards sit under its answer, once`,
    shown.length > 0 && groups.slice(-2).join(" ; ") === `msg agent brain ; cards:${shown}`,
    groups.slice(-3).join(" ; "),
  );
  await page.click("#tab-plan");
  const before = await stored(page);
  await open(st, firstTrip, { reload: true });
  const same = await stored(page);
  check(`${S}: first trip, nothing stored: a reload clears nothing`, same["tc.trip"] === null && JSON.stringify(same) === JSON.stringify(before), `tc.trip ${same["tc.trip"]}, view ${same["tc.view"]}`);
  check(`${S}: before the switch: chat, updates, switch on`, JSON.parse(before["tc.log"]).length >= 4 && before["tc.updates"] === "First trip note" && JSON.parse(before["tc.fb"]).always === true);

  // The next trip. `from` is what the phone held for the trip it leaves
  // (`fromTrip`); `back` is what it held for `to` when it last left it, or null
  // when this phone has never opened `to`.
  await st.ctx.setGeolocation({ latitude: nextTrip.city.lat, longitude: nextTrip.city.lng });
  const switched = async (from, fromTrip, to, label, back = null) => {
    await open(st, to, { reload: true });
    const s = await stored(page);
    const kept = await aside(page);
    const fbBefore = JSON.parse(from["tc.fb"]);
    const fbAfter = JSON.parse(s["tc.fb"]);
    const view = await page.evaluate(() => document.body.dataset.view);
    const logText = await page.textContent("#log");
    if (back) {
      check(`${S} ${label}: its chat is back`, s["tc.log"] === back["tc.log"] && !/Tap Talk and ask out loud/.test(logText), `${(s["tc.log"] || "").length} chars | ${logText.slice(0, 40)}`);
      check(`${S} ${label}: its My updates are back`, s["tc.updates"] === back["tc.updates"], s["tc.updates"]);
      check(`${S} ${label}: opens where it was left`, view === back["tc.view"] && s["tc.view"] === back["tc.view"], `${view} / ${s["tc.view"]}`);
    } else {
      check(`${S} ${label}: chat gone from view`, (s["tc.log"] === null || s["tc.log"] === "[]") && /Tap Talk and ask out loud/.test(logText), `${s["tc.log"]} | ${logText.slice(0, 40)}`);
      check(`${S} ${label}: My updates gone from view`, s["tc.updates"] === null);
      check(`${S} ${label}: opens on Now`, view === "now" && s["tc.view"] === "now", `${view} / ${s["tc.view"]}`);
    }
    const expected = Object.fromEntries(
      ["tc.log", "tc.updates", "tc.view"].filter((k) => from[k] != null).map((k) => [`${k}@${fromTrip.trip.id}`, from[k]]),
    );
    check(
      `${S} ${label}: the trip it left is set aside whole under "${fromTrip.trip.id}", and nothing else is`,
      Object.keys(expected).length === 3 && JSON.stringify(kept) === JSON.stringify(expected),
      Object.keys(kept).join(", "),
    );
    check(
      `${S} ${label}: "every typed question" off, key and other settings kept`,
      fbAfter.always === false && fbAfter.key === "sk-dummy-test" && JSON.stringify({ ...fbAfter, always: true }) === JSON.stringify(fbBefore),
      s["tc.fb"],
    );
    check(`${S} ${label}: tc.trip is ${to.trip.id}, data key untouched`, s["tc.trip"] === to.trip.id && s["tc.key"] === from["tc.key"], s["tc.trip"]);
    await page.click("#tab-talk");
    await page.click("#up-open");
    const box = await page.inputValue("#up-panel textarea");
    check(`${S} ${label}: My updates box ${back ? "holds its own note again" : "is empty"}`, box === (back ? back["tc.updates"] : ""), box);
    await page.click("#fb-open");
    check(`${S} ${label}: the panel shows the switch off`, !(await page.locator("#fb-panel label.fbcheck", { hasText: "every typed question" }).locator("input").isChecked()));
    await page.click("#fb-panel button:has-text('Done')");
  };
  await switched(before, firstTrip, nextTrip, "to the next trip");
  await page.screenshot({ path: `${screens}/switch-1-next.png` });

  // Same trip again: nothing more goes.
  await brainOn(page, "sk-dummy-test");
  await saveUpdates(page, "Next trip note");
  await ask(page, "Any sights near me?");
  await page.click("#tab-places");
  const kept = await stored(page);
  await open(st, nextTrip, { reload: true });
  const again = await stored(page);
  check(
    `${S}: same trip again: nothing cleared`,
    JSON.stringify(again) === JSON.stringify(kept) && JSON.parse(again["tc.log"]).length >= 4 && again["tc.updates"] === "Next trip note" && JSON.parse(again["tc.fb"]).always === true && again["tc.view"] === "places",
    `log ${JSON.parse(again["tc.log"] || "[]").length}, view ${again["tc.view"]}, trip ${again["tc.trip"]}`,
  );

  // And back to the first trip once: it comes back as it was left, and the
  // next trip is set aside in its turn.
  await st.ctx.setGeolocation({ latitude: firstTrip.city.lat, longitude: firstTrip.city.lng });
  await switched(again, nextTrip, firstTrip, "back to the first trip", before);
  check(`${S}: no page errors`, !st.errors.length, st.errors.join(" | "));
  await st.ctx.close();
}

try {
  await render(firstTrip);
  await render(nextTrip);
  await switchTrips();
} finally {
  await browser.close();
  server.close();
}
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed (screens in ${screens})`);
process.exit(failed ? 1 : 0);
