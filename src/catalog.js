// Place catalogue helpers. Pure functions, no DOM: the page and the
// Node text-run harness both import this file.

const EARTH_RADIUS_M = 6371000;

const ME_WORDS = new Set([
  "me",
  "here",
  "us",
  "my location",
  "current location",
  "where i am",
  "where we are",
  "near me",
  "around me",
  "around here",
]);

const KIND_SYNONYMS = {
  eat: "eat",
  food: "eat",
  restaurant: "eat",
  restaurants: "eat",
  lunch: "eat",
  dinner: "eat",
  breakfast: "eat",
  meal: "eat",
  cafe: "cafe",
  cafes: "cafe",
  coffee: "cafe",
  bakery: "cafe",
  dessert: "cafe",
  sweets: "cafe",
  drink: "drink",
  drinks: "drink",
  bar: "drink",
  bars: "drink",
  shop: "shop",
  shops: "shop",
  shopping: "shop",
  market: "shop",
  markets: "shop",
  sight: "sight",
  sights: "sight",
  see: "sight",
  attraction: "sight",
  attractions: "sight",
  museum: "museum",
  museums: "museum",
  gallery: "museum",
  transport: "transport",
  station: "transport",
  pier: "transport",
  hotel: "hotel",
};

export function haversineMeters(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function walkMinutes(meters) {
  return Math.ceil((meters * 1.3) / 75);
}

// Further than this from every guide place = not in the trip's city (for
// Hong Kong: Amsterdam, Guangzhou).
export const FAR_METERS = 15000;
// Past this, a walking time is no use: say the distance instead.
export const LONG_WALK_MINUTES = 30;
// find_places puts at most this many of its results on screen as cards.
export const SHOWN_MAX = 3;

// ---------------------------------------------------------------- trip
// The bundle's optional trip object (plan.json "trip") words the answers for
// the trip's own city. Anything missing keeps the first trip's Hong Kong
// values, so an older bundle reads exactly as before.

export const TRIP_DEFAULTS = Object.freeze({
  id: "legacy",
  place: "Hong Kong",
  bbox: Object.freeze([22.13, 113.82, 22.57, 114.45]), // minLat, minLng, maxLat, maxLng
  far_hop: "MTR or taxi",
  other_side: "other side of the harbour",
});

export function isBbox(box) {
  return (
    Array.isArray(box) &&
    box.length === 4 &&
    box.every((n) => typeof n === "number" && Number.isFinite(n)) &&
    box[0] < box[2] &&
    box[1] < box[3]
  );
}

export function insideBbox(box, lat, lng) {
  return lat > box[0] && lat < box[2] && lng > box[1] && lng < box[3];
}

// trip may be null, undefined or partial.
export function tripSettings(trip) {
  const t = trip && typeof trip === "object" ? trip : {};
  const text = (v, fallback) => (v == null ? "" : String(v).trim()) || fallback;
  return {
    id: text(t.id, TRIP_DEFAULTS.id),
    place: text(t.place, TRIP_DEFAULTS.place),
    bbox: isBbox(t.bbox) ? [...t.bbox] : [...TRIP_DEFAULTS.bbox],
    far_hop: text(t.far_hop, TRIP_DEFAULTS.far_hop),
    other_side: text(t.other_side, TRIP_DEFAULTS.other_side),
  };
}

// The answer for a phone far from every guide place, worded for the trip's
// city. isFarAnswer spots it without knowing the city's name.
const FAR_MARK = " right now: the nearest place in the guide is about ";

function farAnswer(place, km) {
  return `They are not in ${place}${FAR_MARK}${km} km away. Ask which place to measure from, then call find_places again with that place.`;
}

export function isFarAnswer(text) {
  return typeof text === "string" && text.startsWith("They are not in ") && text.includes(FAR_MARK);
}

export function describeDistance(meters) {
  const minutes = walkMinutes(meters);
  return minutes > LONG_WALK_MINUTES ? `about ${(meters / 1000).toFixed(1)} km` : `${minutes} min walk`;
}

export function normalise(text) {
  return String(text ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’'`]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9一-鿿]+/g, " ")
    .replace(/^the\s+/, "")
    .trim();
}

function hasCoords(place) {
  return (
    place &&
    Number.isFinite(Number(place.lat)) &&
    Number.isFinite(Number(place.lng))
  );
}

function namesOf(place) {
  const list = [place.name, ...(Array.isArray(place.aka) ? place.aka : [])];
  return list.map(normalise).filter(Boolean);
}

export function matchPlace(places, query) {
  if (!Array.isArray(places) || query == null) return null;
  const raw = String(query).trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();

  const byId = places.find((p) => String(p.id).toLowerCase() === lower);
  if (byId) return byId;

  const q = normalise(raw);
  if (!q) return null;

  const byIdWords = places.find((p) => normalise(String(p.id).replace(/-/g, " ")) === q);
  if (byIdWords) return byIdWords;

  const exact = places.find((p) => namesOf(p).includes(q));
  if (exact) return exact;

  // Contains, either way round. Prefer the longest name that matches, so
  // "kams roast goose wan chai" picks Kam's Roast Goose over a shorter hit.
  let best = null;
  let bestLen = 0;
  for (const p of places) {
    for (const n of namesOf(p)) {
      if (n.length < 3) continue;
      const hit = (q.length >= 3 && n.includes(q)) || q.includes(n);
      if (hit && n.length > bestLen) {
        best = p;
        bestLen = n.length;
      }
    }
  }
  return best;
}

export function nearestPlace(places, pos) {
  let best = null;
  let bestM = Infinity;
  if (!pos || !Number.isFinite(Number(pos.lat)) || !Number.isFinite(Number(pos.lng))) {
    return { place: null, meters: Infinity };
  }
  for (const p of places || []) {
    if (!hasCoords(p)) continue;
    const m = haversineMeters(pos, { lat: Number(p.lat), lng: Number(p.lng) });
    if (m < bestM) {
      best = p;
      bestM = m;
    }
  }
  return { place: best, meters: bestM };
}

function isMe(near) {
  return ME_WORDS.has(normalise(near));
}

function normaliseKind(kind) {
  const k = normalise(kind);
  if (!k) return "";
  return KIND_SYNONYMS[k] || KIND_SYNONYMS[k.replace(/s$/, "")] || k;
}

function normaliseTag(tag) {
  return normalise(tag).replace(/\s+/g, "_");
}

// A tag also covers its narrower tags: "michelin" includes Bib Gourmand.
const TAG_FAMILY = { michelin: ["michelin", "bib_gourmand"] };

export function placeHasTag(place, tag) {
  const t = tag ? normaliseTag(tag) : "";
  if (!t) return true;
  const want = TAG_FAMILY[t] || [t];
  return Array.isArray(place?.tags) && place.tags.some((x) => want.includes(normaliseTag(x)));
}

// The places a find_places answer puts on screen: up to SHOWN_MAX the user
// can walk to, in the order found. If none is in walking range (all on the
// other side, or a long way), just the first.
function shownIds(items) {
  const walkable = items.filter((it) => Number.isFinite(it.walk_minutes) && it.walk_minutes <= LONG_WALK_MINUTES);
  return (walkable.length ? walkable.slice(0, SHOWN_MAX) : items.slice(0, 1)).map((it) => it.id);
}

// args: near (me, a place id or name), kind, tag, limit, and to (a place id
// or name: that place alone, measured from near; kind, tag and limit don't
// apply). trip: the bundle's trip object, or null for the defaults.
export async function findPlaces(places, args = {}, getPosition, trip) {
  const t = tripSettings(trip);
  const near = String(args?.near ?? "").trim() || "me";
  const to = String(args?.to ?? "").trim();
  const kind = args?.kind ? normaliseKind(args.kind) : "";
  const tag = args?.tag ? normaliseTag(args.tag) : "";
  let limit = Number.parseInt(args?.limit, 10);
  if (!Number.isFinite(limit) || limit < 1) limit = 5;
  limit = Math.min(limit, 10);

  let target = null;
  if (to) {
    target = matchPlace(places, to);
    if (!target || !hasCoords(target)) return `Unknown place: ${to}. Ask which place they mean.`;
  }

  let origin = null;
  let originPlace = null;
  let from = "";

  if (isMe(near)) {
    try {
      origin = typeof getPosition === "function" ? await getPosition() : null;
    } catch {
      origin = null;
    }
    if (!origin || !Number.isFinite(Number(origin.lat)) || !Number.isFinite(Number(origin.lng))) {
      return "Location unavailable. Ask where they are, then call find_places again with that place.";
    }
    origin = { lat: Number(origin.lat), lng: Number(origin.lng) };
    const np = nearestPlace(places, origin);
    if (np.place && np.meters > FAR_METERS) return farAnswer(t.place, Math.round(np.meters / 1000));
    from = np.place
      ? `their location, ${describeDistance(np.meters)} from ${np.place.name}`
      : "their location";
  } else {
    originPlace = matchPlace(places, near);
    if (!originPlace || !hasCoords(originPlace)) {
      return `Unknown place: ${near}. Ask where they are.`;
    }
    origin = { lat: Number(originPlace.lat), lng: Number(originPlace.lng) };
    from = originPlace.name;
  }

  const userSide = originPlace ? originPlace.side : nearestPlace(places, origin).place?.side;
  const measure = (p) => ({
    p,
    meters: haversineMeters(origin, { lat: Number(p.lat), lng: Number(p.lng) }),
    sameSide: !userSide || !p.side || p.side === userSide,
  });

  let rows = [];
  if (target) rows = [measure(target)];
  else {
    for (const p of places || []) {
      if (!hasCoords(p)) continue;
      if (originPlace && p.id === originPlace.id) continue;
      if (kind && normaliseKind(p.kind) !== kind) continue;
      if (tag && !placeHasTag(p, tag)) continue;
      rows.push(measure(p));
    }
    rows.sort((a, b) => {
      if (a.sameSide !== b.sameSide) return a.sameSide ? -1 : 1;
      return a.meters - b.meters;
    });
    rows = rows.slice(0, limit);
  }

  const out = rows.map(({ p, meters, sameSide }) => {
    const item = {
      id: p.id,
      name: p.name,
      area: p.area || "",
      kind: p.kind || "",
      status: p.status || "",
      slot: p.slot || "",
      tags: Array.isArray(p.tags) ? p.tags : [],
    };
    if (sameSide) {
      item.walk_minutes = walkMinutes(meters);
      if (item.walk_minutes > LONG_WALK_MINUTES) item.note = `about ${(meters / 1000).toFixed(1)} km, ${t.far_hop}`;
    } else item.where = t.other_side;
    return item;
  });

  // shown: the ids the page puts on screen as cards with this answer.
  const result = { from, places: out, shown: shownIds(out) };
  if (!out.length) result.note = "No guide places match that search.";
  return JSON.stringify(result);
}

export function showPlaces(places, idsString) {
  const tokens = (Array.isArray(idsString) ? idsString : String(idsString ?? "").split(/[,;\n]+/))
    .map((t) => String(t).trim())
    .filter(Boolean);
  const found = [];
  const missing = [];
  const seen = new Set();
  for (const t of tokens) {
    const p = matchPlace(places, t);
    if (!p) {
      missing.push(t);
      continue;
    }
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    found.push(p);
  }
  let text = found.length ? `shown: ${found.map((p) => p.name).join(", ")}` : "shown: nothing";
  if (missing.length) text += `; not found: ${missing.join(", ")}`;
  return { found, missing, text };
}

function clip(text, max) {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

// entries: transcript entries such as { role: "user" | "agent", text }.
// Returns the last three exchanges in under 400 characters.
export function recapFrom(entries) {
  const msgs = (entries || []).filter(
    (e) => e && (e.role === "user" || e.role === "agent") && String(e.text ?? "").trim(),
  );
  if (!msgs.length) return "nothing yet";

  // Group into exchanges: a user message and the agent replies after it.
  const exchanges = [];
  let current = null;
  for (const m of msgs) {
    if (m.role === "user") {
      current = { q: m.text, a: "" };
      exchanges.push(current);
    } else if (current) {
      current.a = current.a ? `${current.a} ${m.text}` : m.text;
    }
  }
  if (!exchanges.length) return "nothing yet";

  const last = exchanges.slice(-3);
  let budget = 390;
  let parts = last.map((x) => `Asked: ${clip(x.q, 90)} Answer: ${clip(x.a || "none", 110)}`);
  let text = parts.join(" | ");
  while (text.length > budget && parts.length > 1) {
    parts = parts.slice(1);
    text = parts.join(" | ");
  }
  return clip(text, budget);
}

// ---------------------------------------------------------------- offline answers
// Typed questions when the companion can't be reached: find guide places by
// name, kind and tag words in the text. Pure, so the Node tests cover it.

const KIND_WORDS = {
  eat: ["eat", "food", "lunch", "dinner", "breakfast", "hungry", "restaurant", "restaurants", "noodle", "noodles", "dim sum", "goose", "wonton", "wontons", "claypot", "meal", "snack", "supper"],
  cafe: ["coffee", "cafe", "cafes", "tea", "egg tart", "egg tarts", "dessert", "sweet", "sweets", "bakery", "milk tea"],
  drink: ["drink", "drinks", "bar", "bars", "cocktail", "cocktails", "beer", "wine", "nightcap"],
  sight: ["sight", "sights", "see", "visit", "temple", "temples", "photo", "photos", "lookout"],
  museum: ["museum", "museums", "gallery", "galleries", "art"],
  shop: ["shop", "shops", "shopping", "market", "markets", "buy", "souvenir", "souvenirs", "gift", "gifts"],
  transport: ["ferry", "tram", "train", "station", "pier"],
};

const TAG_WORDS = {
  bourdain: ["bourdain", "anthony", "tony"],
  cash_only: ["cash", "card", "cards"],
  rain_ok: ["rain", "raining", "rainy", "wet", "indoors", "indoor", "umbrella"],
  view: ["view", "views", "skyline", "sunset"],
  michelin: ["michelin", "starred", "bib gourmand", "bib"],
  booked: ["booked", "booking", "bookings", "reservation", "reservations", "reserved"],
};

const NEXT_WORDS = ["next", "now", "today", "plan", "schedule", "whats on", "what now", "where to"];
const NEAR_WORDS = ["near", "nearby", "nearest", "close", "closest", "around here", "walking distance"];

function hasPhrase(q, phrase) {
  return ` ${q} `.includes(` ${phrase} `);
}

// A typed question cut down to what to search Maps for:
// "Where can I buy a phone charger?" → "phone charger".
export function searchPhrase(text) {
  const raw = String(text || "").trim();
  let q = raw.toLowerCase().replace(/[?!.\s]+$/, "").trim();
  q = q
    .replace(/^(where|how)( can| do| could| should| would)? (i|we) (buy|get|find|grab|pick up|see)\s+/, "")
    .replace(/^(where('s| is| are)( the)?( nearest| closest)?|is there|are there|any|find( me)?|i need|we need|i want|we want|looking for)\s+/, "")
    .replace(/^(a|an|some|any|the)\s+/, "")
    .replace(/\s+(near me|nearby|near here|around here|close by|close to here)$/, "")
    .trim();
  return q || raw;
}

// → { ids, kind, tag, rain, next, near }
export function localMatches(places, text) {
  const q = normalise(text);
  const out = { ids: [], kind: "", tag: "", rain: false, next: false, near: false };
  if (!q) return out;

  // Places named in the text, longest names first so "Star Ferry Central"
  // beats "Star Ferry", and each place once.
  const named = [];
  for (const p of places || []) {
    let best = 0;
    for (const n of namesOf(p)) {
      if (n.length >= 3 && hasPhrase(q, n) && n.length > best) best = n.length;
    }
    if (best) named.push({ p, len: best, at: q.indexOf(namesOf(p).find((n) => hasPhrase(q, n)) || "") });
  }
  named.sort((a, b) => a.at - b.at || b.len - a.len);
  out.ids = named.map((x) => x.p.id);

  for (const [tag, words] of Object.entries(TAG_WORDS)) {
    if (words.some((w) => hasPhrase(q, w))) {
      out.tag = tag;
      break;
    }
  }
  out.rain = out.tag === "rain_ok";
  for (const [kind, words] of Object.entries(KIND_WORDS)) {
    if (words.some((w) => hasPhrase(q, w))) {
      out.kind = kind;
      break;
    }
  }
  out.next = NEXT_WORDS.some((w) => hasPhrase(q, w));
  out.near = NEAR_WORDS.some((w) => hasPhrase(q, w));
  return out;
}
