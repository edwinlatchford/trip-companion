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

// Further than this from every guide place = not in Hong Kong (Amsterdam, Guangzhou).
export const FAR_METERS = 15000;
// Past this, a walking time is no use: say the distance instead.
export const LONG_WALK_MINUTES = 30;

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

export async function findPlaces(places, args = {}, getPosition) {
  const near = String(args?.near ?? "").trim() || "me";
  const kind = args?.kind ? normaliseKind(args.kind) : "";
  const tag = args?.tag ? normaliseTag(args.tag) : "";
  let limit = Number.parseInt(args?.limit, 10);
  if (!Number.isFinite(limit) || limit < 1) limit = 5;
  limit = Math.min(limit, 10);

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
    if (np.place && np.meters > FAR_METERS) {
      return `They are not in Hong Kong right now: the nearest place in the guide is about ${Math.round(np.meters / 1000)} km away. Ask which place to measure from, then call find_places again with that place.`;
    }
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

  const rows = [];
  for (const p of places || []) {
    if (!hasCoords(p)) continue;
    if (originPlace && p.id === originPlace.id) continue;
    if (kind && normaliseKind(p.kind) !== kind) continue;
    if (tag && !(Array.isArray(p.tags) && p.tags.map(normaliseTag).includes(tag))) continue;
    const meters = haversineMeters(origin, { lat: Number(p.lat), lng: Number(p.lng) });
    const sameSide = !userSide || !p.side || p.side === userSide;
    rows.push({ p, meters, sameSide });
  }

  rows.sort((a, b) => {
    if (a.sameSide !== b.sameSide) return a.sameSide ? -1 : 1;
    return a.meters - b.meters;
  });

  const out = rows.slice(0, limit).map(({ p, meters, sameSide }) => {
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
      if (item.walk_minutes > LONG_WALK_MINUTES) item.note = `about ${(meters / 1000).toFixed(1)} km, MTR or taxi`;
    } else item.where = "other side of the harbour";
    return item;
  });

  const result = { from, places: out };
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
