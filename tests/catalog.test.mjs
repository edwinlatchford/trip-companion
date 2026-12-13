import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { haversineMeters, walkMinutes, matchPlace, nearestPlace, findPlaces, showPlaces, recapFrom } from "../src/catalog.js";

const places = JSON.parse(readFileSync(new URL("./fixtures/places.json", import.meta.url), "utf8"));
const MAN_MO = { lat: 22.2840, lng: 114.1503 };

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
