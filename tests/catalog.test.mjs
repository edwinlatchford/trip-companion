import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { randomBytes, createDecipheriv } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  haversineMeters,
  walkMinutes,
  matchPlace,
  nearestPlace,
  findPlaces,
  showPlaces,
  recapFrom,
  tripSettings,
  isFarAnswer,
} from "../src/catalog.js";

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
const places = fixture("places.json");
const MAN_MO = { lat: 22.2840, lng: 114.1503 };
const sydPlaces = fixture("sydney-places.json");
const sydPlan = fixture("sydney-plan.json");
const QUAY = { lat: -33.8615, lng: 151.211 };

test("walk minutes", () => {
  assert.equal(walkMinutes(75), 2);
  assert.equal(walkMinutes(750), 13);
  assert.ok(Math.abs(haversineMeters({ lat: 22.28, lng: 114.15 }, { lat: 22.29, lng: 114.15 }) - 1112) < 5);
});

test("matchPlace by id, name, aka and contains", () => {
  assert.equal(matchPlace(places, "pmq").id, "pmq");
  assert.equal(matchPlace(places, "Man Mo Temple").id, "man-mo-temple");
  assert.equal(matchPlace(places, "temple street").id, "temple-street-market");
  assert.equal(matchPlace(places, "the star ferry pier please").id, "star-ferry-central");
  assert.equal(matchPlace(places, "TAI-KWUN").id, "tai-kwun");
  assert.equal(matchPlace(places, "nowhere at all"), null);
});

test("nearestPlace", () => {
  assert.equal(nearestPlace(places, MAN_MO).place.id, "man-mo-temple");
});

test("findPlaces near a place excludes it and flags the other side", async () => {
  const r = JSON.parse(await findPlaces(places, { near: "man-mo-temple", limit: 10 }));
  assert.equal(r.from, "Man Mo Temple");
  assert.ok(!r.places.some((p) => p.id === "man-mo-temple"));
  assert.equal(r.places[0].id, "pmq");
  assert.ok(typeof r.places[0].walk_minutes === "number");
  const kowloon = r.places.filter((p) => p.where === "other side of the harbour").map((p) => p.id);
  assert.deepEqual(new Set(kowloon), new Set(["tst-promenade", "temple-street-market", "chi-lin-nunnery"]));
  const firstOther = r.places.findIndex((p) => p.where);
  assert.ok(r.places.slice(firstOther).every((p) => p.where));
});

test("findPlaces near me uses the position and filters", async () => {
  const r = JSON.parse(await findPlaces(places, { near: "me", kind: "shopping" }, async () => MAN_MO));
  assert.ok(r.from.includes("Man Mo Temple"));
  assert.deepEqual(r.places.map((p) => p.id), ["pmq", "temple-street-market"]);
  const t = JSON.parse(await findPlaces(places, { near: "me", tag: "Cash only" }, async () => MAN_MO));
  assert.deepEqual(t.places.map((p) => p.id), ["star-ferry-central", "temple-street-market"]);
});

test("findPlaces failures are plain instructions", async () => {
  assert.equal(
    await findPlaces(places, { near: "me" }, async () => { throw new Error("denied"); }),
    "Location unavailable. Ask where they are, then call find_places again with that place.",
  );
  assert.equal(await findPlaces(places, { near: "Narnia" }), "Unknown place: Narnia. Ask where they are.");
});

test("showPlaces", () => {
  const r = showPlaces(places, "pmq, tai-kwun,  bogus-id, Temple Street");
  assert.deepEqual(r.found.map((p) => p.id), ["pmq", "tai-kwun", "temple-street-market"]);
  assert.equal(r.text, "shown: PMQ, Tai Kwun, Temple Street Night Market; not found: bogus-id");
});

test("recapFrom stays short", () => {
  assert.equal(recapFrom([]), "nothing yet");
  const long = "x".repeat(300);
  const entries = [];
  for (let i = 0; i < 6; i++) entries.push({ role: "user", text: `q${i} ${long}` }, { role: "agent", text: `a${i} ${long}` });
  const r = recapFrom(entries);
  assert.ok(r.length < 400, String(r.length));
  assert.ok(r.includes("q5"));
});

test("far from every place: find_places asks where they are", async () => {
  const { findPlaces } = await import("../src/catalog.js");
  const places = JSON.parse((await import("node:fs")).readFileSync(new URL("./fixtures/places.json", import.meta.url), "utf8"));
  const amsterdam = { lat: 52.3546, lng: 4.8924 };
  const out = await findPlaces(places, { near: "me" }, async () => amsterdam);
  assert.match(out, /not in Hong Kong right now/);
});

test("long same-side walk gets an MTR or taxi note", async () => {
  const { findPlaces, describeDistance } = await import("../src/catalog.js");
  const places = [
    { id: "a", name: "A", side: "island", lat: 22.2840, lng: 114.1503 },
    { id: "b", name: "B", side: "island", lat: 22.2870, lng: 114.2100 },
  ];
  const out = JSON.parse(await findPlaces(places, { near: "a" }, null));
  assert.equal(out.places[0].id, "b");
  assert.ok(out.places[0].walk_minutes > 30);
  assert.match(out.places[0].note, /MTR or taxi/);
  assert.equal(describeDistance(500), "9 min walk");
});

test("localMatches finds named places, kinds and tags", async () => {
  const { localMatches } = await import("../src/catalog.js");
  const ps = [
    { id: "kams-roast-goose", name: "Kam's Roast Goose", aka: ["Kam's"], kind: "eat", tags: ["michelin"] },
    { id: "joy-hing", name: "Joy Hing Roasted Meat", aka: ["Joy Hing"], kind: "eat", tags: ["bourdain"] },
    { id: "hing-kee", name: "Hing Kee", aka: [], kind: "eat", tags: ["cash_only"] },
  ];
  let m = localMatches(ps, "Kam's or Joy Hing?");
  assert.deepEqual(m.ids, ["kams-roast-goose", "joy-hing"]);
  m = localMatches(ps, "Does Hing Kee take cards?");
  assert.deepEqual(m.ids, ["hing-kee"]);
  assert.equal(m.tag, "cash_only");
  m = localMatches(ps, "Any Bourdain place near me?");
  assert.equal(m.tag, "bourdain");
  assert.equal(m.near, true);
  m = localMatches(ps, "It's raining, what now?");
  assert.equal(m.rain, true);
  assert.equal(m.next, true);
  m = localMatches(ps, "Where can I get coffee");
  assert.equal(m.kind, "cafe");
});

test("michelin covers Bib Gourmand, in find_places and typed words", async () => {
  const { placeHasTag, findPlaces, localMatches } = await import("../src/catalog.js");
  const bib = { id: "b", name: "Bib Place", kind: "eat", tags: ["bib_gourmand"], lat: 22.284, lng: 114.15 };
  const star = { id: "s", name: "Star Place", kind: "eat", tags: ["michelin"], lat: 22.285, lng: 114.151 };
  const plain = { id: "p", name: "Plain Place", kind: "eat", tags: [], lat: 22.286, lng: 114.152 };
  assert.equal(placeHasTag(bib, "michelin"), true);
  assert.equal(placeHasTag(bib, "Michelin"), true);
  assert.equal(placeHasTag(star, "bib_gourmand"), false);
  assert.equal(placeHasTag(plain, ""), true);
  const res = JSON.parse(await findPlaces([bib, star, plain], { near: "Plain Place", tag: "michelin" }));
  assert.deepEqual(res.places.map((p) => p.id).sort(), ["b", "s"]);
  assert.equal(localMatches([bib], "any bib gourmand near here").tag, "michelin");
});

test("typed questions become short Maps searches", async () => {
  const { searchPhrase } = await import("../src/catalog.js");
  assert.equal(searchPhrase("Where can I buy a phone charger?"), "phone charger");
  assert.equal(searchPhrase("Any pharmacy near me?"), "pharmacy");
  assert.equal(searchPhrase("where's the nearest 7-Eleven"), "7-eleven");
  assert.equal(searchPhrase("Is there an ATM nearby?"), "atm");
  assert.equal(searchPhrase("ramen"), "ramen");
  assert.equal(searchPhrase("?"), "?");
});

// ---------------------------------------------------------------- trips

test("no trip in the bundle: the Hong Kong wording, exactly as before", async () => {
  const legacy = {
    id: "legacy",
    place: "Hong Kong",
    bbox: [22.13, 113.82, 22.57, 114.45],
    far_hop: "MTR or taxi",
    other_side: "other side of the harbour",
  };
  for (const t of [undefined, null, {}, { id: " ", place: "", bbox: [1, 2, 3] }]) assert.deepEqual(tripSettings(t), legacy);
  const amsterdam = { lat: 52.3546, lng: 4.8924 };
  const km = Math.round(nearestPlace(places, amsterdam).meters / 1000);
  const old = `They are not in Hong Kong right now: the nearest place in the guide is about ${km} km away. Ask which place to measure from, then call find_places again with that place.`;
  for (const trip of [undefined, null, {}]) {
    assert.equal(await findPlaces(places, { near: "me" }, async () => amsterdam, trip), old);
    const r = JSON.parse(await findPlaces(places, { near: "man-mo-temple", limit: 10 }, null, trip));
    assert.deepEqual([...new Set(r.places.filter((p) => p.where).map((p) => p.where))], ["other side of the harbour"]);
    const long = JSON.parse(await findPlaces(places, { near: "tst-promenade", tag: "rain_ok" }, null, trip));
    assert.equal(long.places[0].note, "about 6.1 km, MTR or taxi");
  }
  assert.equal(isFarAnswer(old), true);
  assert.equal(isFarAnswer("Unknown place: Narnia. Ask where they are."), false);
  assert.equal(isFarAnswer("Location unavailable. Ask where they are, then call find_places again with that place."), false);
  assert.equal(isFarAnswer(await findPlaces(places, { near: "pmq" })), false);
});

test("another trip: its place, far_hop and other_side word the answers", async () => {
  const trip = sydPlan.trip;
  const far = await findPlaces(sydPlaces, { near: "me" }, async () => ({ lat: -33.8615, lng: 150.13 }), trip);
  assert.equal(
    far,
    "They are not in Sydney right now: the nearest place in the guide is about 100 km away. Ask which place to measure from, then call find_places again with that place.",
  );
  assert.equal(isFarAnswer(far), true);
  const r = JSON.parse(await findPlaces(sydPlaces, { near: "me", limit: 10 }, async () => QUAY, trip));
  assert.equal(r.from, "their location, 1 min walk from Circular Quay ferry wharves");
  assert.equal(r.places.find((p) => p.id === "bondi-beach").note, "about 6.9 km, train, bus or taxi");
  assert.deepEqual(r.places.filter((p) => p.where).map((p) => [p.id, p.where]), [
    ["luna-park", "other side of the harbour"],
    ["taronga-zoo", "other side of the harbour"],
  ]);
  assert.doesNotMatch(far + JSON.stringify(r), /Hong Kong|MTR/);
  // Each field is the trip's own; a missing one keeps its default.
  const own = { place: "Testville", far_hop: "tram", other_side: "other bank" };
  const t = JSON.parse(await findPlaces(sydPlaces, { near: "circular-quay", limit: 10 }, null, own));
  assert.equal(t.places.find((p) => p.id === "bondi-beach").note, "about 7.0 km, tram");
  assert.deepEqual([...new Set(t.places.filter((p) => p.where).map((p) => p.where))], ["other bank"]);
  assert.match(await findPlaces(sydPlaces, { near: "me" }, async () => ({ lat: 0, lng: 0 }), own), /^They are not in Testville right now: /);
  assert.deepEqual(tripSettings({ place: "Testville" }), { ...tripSettings(null), place: "Testville" });
  assert.deepEqual(tripSettings(trip), { ...trip });
});

// Runs scripts/make-bundle.mjs in a throwaway folder with a throwaway key and
// returns its exit status, output and the decrypted bundle.
function makeBundle(placeList, plan) {
  const dir = mkdtempSync(join(tmpdir(), "tc-bundle-"));
  try {
    const key = randomBytes(32);
    const file = (name, text) => (writeFileSync(join(dir, name), text), join(dir, name));
    const run = spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("../scripts/make-bundle.mjs", import.meta.url)),
        "--places", file("places.json", JSON.stringify(placeList)),
        "--plan", file("plan.json", JSON.stringify(plan)),
        "--link-file", file("link.txt", `https://example.invalid/#k=${key.toString("base64url")}\n`),
        "--agent-id", "",
        "--out", join(dir, "data.enc"),
      ],
      { encoding: "utf8" },
    );
    let bundle = null;
    if (run.status === 0) {
      const bytes = readFileSync(join(dir, "data.enc"));
      const d = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
      d.setAuthTag(bytes.subarray(bytes.length - 16));
      bundle = JSON.parse(Buffer.concat([d.update(bytes.subarray(12, bytes.length - 16)), d.final()]).toString("utf8"));
    }
    return { status: run.status, stdout: run.stdout, stderr: run.stderr, bundle };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("make-bundle checks places against the trip's area and copies the trip to the top", () => {
  const ok = makeBundle(sydPlaces, sydPlan);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /\(trip sydney-fixture, 9 places, 3 days,/);
  assert.deepEqual(ok.bundle.trip, sydPlan.trip);
  assert.deepEqual(ok.bundle.plan.trip, sydPlan.trip);
  assert.equal(ok.bundle.tz, "Australia/Sydney");

  const moved = sydPlaces.map((p) => (p.id === "bondi-beach" ? { ...p, lat: 22.284, lng: 114.1503 } : p));
  const outside = makeBundle(moved, sydPlan);
  assert.equal(outside.status, 1);
  assert.match(outside.stderr, /- bondi-beach: coordinates outside the trip's area\n/);
  assert.equal(outside.stderr.match(/outside the trip's area/g).length, 1);

  // No trip: the Hong Kong box, and no trip in the bundle.
  const legacy = makeBundle(places, fixture("plan.json"));
  assert.equal(legacy.status, 0, legacy.stderr);
  assert.match(legacy.stdout, /\(trip legacy, 8 places, 4 days,/);
  assert.equal("trip" in legacy.bundle, false);
  assert.equal("trip" in legacy.bundle.plan, false);
  const { trip, ...noTrip } = sydPlan;
  const sydneyAsLegacy = makeBundle(sydPlaces, noTrip);
  assert.equal(sydneyAsLegacy.status, 1);
  assert.equal(sydneyAsLegacy.stderr.match(/coordinates outside the trip's area/g).length, sydPlaces.length);

  const badBox = makeBundle(sydPlaces, { ...sydPlan, trip: { ...trip, bbox: [-33.7, 150.9, -34.1, 151.4] } });
  assert.equal(badBox.status, 1);
  assert.match(badBox.stderr, /trip\.bbox must be \[minLat, minLng, maxLat, maxLng\]/);
  const badId = makeBundle(sydPlaces, { ...sydPlan, trip: { ...trip, id: "Sydney Trip" } });
  assert.equal(badId.status, 1);
  assert.match(badId.stderr, /bad trip\.id: "Sydney Trip"/);
});

test("find_places to: one place measured from near, whatever the kind, tag and limit", async () => {
  const pmq = JSON.parse(await findPlaces(places, { near: "man-mo-temple", to: "PMQ", kind: "drink", tag: "michelin", limit: 7 }));
  assert.equal(pmq.from, "Man Mo Temple");
  assert.deepEqual(Object.keys(pmq.places[0]), ["id", "name", "area", "kind", "status", "slot", "tags", "walk_minutes"]);
  assert.deepEqual(pmq.places.map((p) => [p.id, p.walk_minutes]), [["pmq", 4]]);
  const across = JSON.parse(await findPlaces(places, { near: "man-mo-temple", to: "Temple Street" }));
  assert.deepEqual(across.places.map((p) => [p.id, p.walk_minutes, p.where]), [["temple-street-market", undefined, "other side of the harbour"]]);
  const fromMe = JSON.parse(await findPlaces(places, { near: "me", to: "tai-kwun" }, async () => MAN_MO));
  assert.equal(fromMe.from, "their location, 1 min walk from Man Mo Temple");
  assert.deepEqual(fromMe.places.map((p) => [p.id, p.walk_minutes]), [["tai-kwun", 9]]);
  const long = JSON.parse(await findPlaces(sydPlaces, { near: "circular-quay", to: "Bondi" }, null, sydPlan.trip));
  assert.deepEqual(long.places.map((p) => [p.id, p.note]), [["bondi-beach", "about 7.0 km, train, bus or taxi"]]);
  // An unknown place doesn't ask the phone where it is.
  let asked = 0;
  const unknown = await findPlaces(places, { near: "me", to: "Narnia" }, async () => (asked++, MAN_MO));
  assert.equal(unknown, "Unknown place: Narnia. Ask which place they mean.");
  assert.equal(asked, 0);
});

test("shown: up to three walkable places in order, else just the first", async () => {
  const all = JSON.parse(await findPlaces(places, { near: "man-mo-temple", limit: 10 }));
  assert.deepEqual(all.places.slice(0, 4).map((p) => p.id), ["pmq", "tai-kwun", "star-ferry-central", "peak-tram-lower"]);
  assert.deepEqual(all.shown, ["pmq", "tai-kwun", "star-ferry-central"]);
  // The market across the harbour isn't shown next to a walkable shop.
  const shops = JSON.parse(await findPlaces(places, { near: "man-mo-temple", kind: "shop" }));
  assert.deepEqual(shops.places.map((p) => p.id), ["pmq", "temple-street-market"]);
  assert.deepEqual(shops.shown, ["pmq"]);
  // Nothing walkable (a long walk, then the other side): only the first.
  const kowloon = JSON.parse(await findPlaces(places, { near: "tst-promenade", tag: "rain_ok" }));
  assert.ok(kowloon.places[0].walk_minutes > 30 && kowloon.places.slice(1).every((p) => p.where));
  assert.deepEqual(kowloon.shown, ["chi-lin-nunnery"]);
  assert.deepEqual(JSON.parse(await findPlaces(places, { near: "man-mo-temple", to: "Temple Street" })).shown, ["temple-street-market"]);
  assert.deepEqual(JSON.parse(await findPlaces(places, { near: "man-mo-temple", to: "pmq" })).shown, ["pmq"]);
  const sydney = JSON.parse(await findPlaces(sydPlaces, { near: "me", limit: 10 }, async () => QUAY, sydPlan.trip));
  assert.deepEqual(sydney.shown, ["circular-quay", "museum-of-contemporary-art", "the-rocks-markets"]);
  const none = JSON.parse(await findPlaces(places, { near: "man-mo-temple", kind: "hotel" }));
  assert.deepEqual(none.shown, []);
  assert.equal(none.note, "No guide places match that search.");
});
