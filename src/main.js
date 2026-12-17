import { Conversation } from "@elevenlabs/client";
import {
  findPlaces,
  showPlaces,
  matchPlace,
  nearestPlace,
  walkMinutes,
  localMatches,
  normalise,
  describeDistance,
  FAR_METERS,
  LONG_WALK_MINUTES,
  haversineMeters,
  recapFrom,
  placeHasTag,
  searchPhrase,
  tripSettings,
  isFarAnswer,
} from "./catalog.js";
import { takeKey, loadBundle, saveKeyFrom } from "./crypto.js";
import {
  PRESETS,
  loadSettings,
  saveSettings,
  hasKey,
  settingsProblem,
  fillPrompt,
  hkTimeText,
  runTurn,
  testSettings,
  unlockSpeech,
  speak,
  stopSpeaking,
} from "./fallback.js";

// ---------------------------------------------------------------- state

const LOG_STORE = "tc.log";
const VIEW_STORE = "tc.view";
// The trip id this phone last opened; nothing stored = the first trip.
const TRIP_STORE = "tc.trip";
const LOG_CAP = 80;
const VOICE_IDLE_MS = 45000;
const TEXT_IDLE_MS = 90000;
const FIX_MAX_AGE_MS = 120000;

const QUERY = new URLSearchParams(window.location.search);
const DEBUG = QUERY.has("debug");
// Local test harness only: lets a mock agent on localhost stand in.
const DEBUG_ORIGIN =
  DEBUG && /^ws:\/\/(localhost|127\.0\.0\.1):\d+$/.test(QUERY.get("origin") || "") ? QUERY.get("origin") : null;

let bundle = null;
let places = [];
let placeById = new Map();
let tz = "Asia/Hong_Kong";
let trip = tripSettings(null);

let log = loadLog();
let conv = null;
let convKind = null; // "voice" | "text"
let convToken = 0;
let starting = false;
let muted = false;
let mode = "listening";
let lastActivity = 0;
let idleTimer = null;
let connectedAt = 0;
let lastTypedText = "";
let lastTypedAt = 0;
let lastFix = null; // { lat, lng, acc, t }
let fixPromise = null;
let currentView = "talk";
let planDay = null;
let clearArmed = false;
let geoGranted = false;
let region = null; // last reachability check: { ok: true | false | null, t }
let placesMode = "type"; // "type" | "near"
let nearKind = "";
let nearTag = "";
let nearFrom = "me";
let nearToken = 0;
let altsOpen = false;
let nowSig = "";

const REGION_LINE =
  "The talking companion doesn't work on this connection. On Wi-Fi, try mobile data instead. Now, Plan and Places work either way.";
const REGION_LINE_BRAIN =
  "The talking companion doesn't work on this connection. Type or dictate below and the backup brain answers.";

// Backup brain (src/fallback.js): settings live on the phone, history only
// in memory.
let fb = loadSettings(window.localStorage);
let fbHistory = [];
const VIEWS = ["now", "talk", "plan", "places"];

const $ = (sel) => document.querySelector(sel);
const el = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? "" : String(v));
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    node.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return node;
};

// ---------------------------------------------------------------- labels

const STATUS_LABEL = { plan: "In the plan", swap: "Swap", option: "Option" };
const TAG_LABEL = {
  michelin: "Michelin",
  bourdain: "Bourdain",
  cash_only: "Cash only",
  rain_ok: "Rain OK",
  view: "View",
  book_ahead: "Book ahead",
  booked: "Booked",
};
const KIND_LABEL = {
  eat: "Eat",
  cafe: "Cafés and sweets",
  drink: "Drinks",
  sight: "Sights",
  museum: "Museums",
  shop: "Shops and markets",
  transport: "Getting around",
  hotel: "Hotel",
};
const KIND_ORDER = ["eat", "cafe", "drink", "sight", "museum", "shop", "transport", "hotel"];
const KIND_ONE = {
  eat: "Food",
  cafe: "Café",
  drink: "Drinks",
  sight: "Sight",
  museum: "Museum",
  shop: "Shop",
  transport: "Transport",
  hotel: "Hotel",
};

function tagLabel(tag) {
  if (TAG_LABEL[tag]) return TAG_LABEL[tag];
  const t = String(tag).replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function kindLabel(kind) {
  if (KIND_LABEL[kind]) return KIND_LABEL[kind];
  const t = String(kind || "Other").replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// ---------------------------------------------------------------- time

function fmt(opts) {
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone: tz, ...opts });
  } catch {
    return new Intl.DateTimeFormat("en-GB", opts);
  }
}

function localDateKey(d = new Date()) {
  const parts = fmt({ year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function tickClock() {
  const now = new Date();
  $("#time").textContent = fmt({ hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
  $("#date").textContent = fmt({ weekday: "short", day: "numeric", month: "short" }).format(now);
  updateNext(now);
  if (currentView === "now" && bundle) {
    const sig = nowSignature(now);
    if (sig !== nowSig) renderNow();
    else updateCountdown(now);
  }
}

// A strip pinned above the chat, so talking never pushes the plan out of
// sight: the next step and the next fixed point with its countdown. Tapping
// it opens Now.
function updateNext(now = new Date()) {
  const node = $("#next");
  if (!node) return;
  const nn = bundle ? nowAndNext(now) : null;
  const fx = bundle ? upcomingFixed(now)[0] : null;
  const lines = [];
  let step = nn && nn.state === "during" ? nn.next[0] : null;
  // The next step is often the fixed point itself: say it once.
  if (step && fx && step.at === timeOf(fx.time) && fx.mins < 24 * 60) step = null;
  if (step) lines.push({ text: `Next${step.shown ? ` ${step.shown}` : ""}: ${step.title || ""}`.trim() });
  // A long title gives way, so the countdown is always readable.
  if (fx) lines.push({ text: `${timeOf(fx.time)} ${fx.title || ""}`.trim(), when: ` · ${untilText(fx.mins)}` });
  // The sooner of the two comes first, e.g. the 18:00 taxi before the ~19:00 station.
  if (step?.at && fx) {
    const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    if (fx.mins < toMin(step.at) - toMin(hhmmNow(now))) lines.reverse();
  }
  const sig = JSON.stringify(lines);
  if (node.dataset.sig !== sig) {
    node.dataset.sig = sig;
    node.replaceChildren(
      ...lines.map((l) =>
        l.when
          ? el("span", { class: "fxline" }, el("span", { class: "fxtitle", text: l.text }), el("span", { class: "fxwhen", text: l.when }))
          : el("span", { text: l.text }),
      ),
    );
  }
  node.hidden = !lines.length;
}

// ---------------------------------------------------------------- now and next

function hhmmNow(d = new Date()) {
  return fmt({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
}

function timeOf(s) {
  const m = String(s || "").match(/(\d{1,2}):(\d{2})/);
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : "";
}

// Minutes on one clock for comparing trip-time dates and times.
function tripMinutes(date, hhmm) {
  const [y, mo, d] = String(date).split("-").map(Number);
  const [h, mi] = String(hhmm).split(":").map(Number);
  return Date.UTC(y, mo - 1, d, h, mi) / 60000;
}

function untilText(mins) {
  if (mins <= 0) return "now";
  if (mins < 60) return `in ${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h < 24) return m ? `in ${h} h ${m} min` : `in ${h} h`;
  const days = Math.round(h / 24);
  return days === 1 ? "tomorrow" : `in ${days} days`;
}

function dayLabel(key) {
  const d = (bundle?.plan?.days || []).find((x) => x.key === key);
  return d ? String(d.label || key).split(" ")[0] : key;
}

function upcomingFixed(now = new Date()) {
  const plan = bundle?.plan;
  if (!plan) return [];
  const dateOf = new Map((plan.days || []).map((d) => [d.key, d.date]));
  const nowM = tripMinutes(localDateKey(now), hhmmNow(now));
  return (plan.fixed || [])
    .map((f) => {
      const date = dateOf.get(f.day);
      const time = timeOf(f.time);
      return { f, at: date && time ? tripMinutes(date, time) : null };
    })
    .filter((x) => x.at != null && x.at >= nowM - 10)
    .sort((a, b) => a.at - b.at)
    .map((x) => ({ ...x.f, mins: x.at - nowM }));
}

function nowAndNext(now = new Date()) {
  const days = bundle?.plan?.days || [];
  if (!days.length) return null;
  const date = localDateKey(now);
  const hhmm = hhmmNow(now);
  let idx = days.findIndex((d) => d.date === date);
  let state = "during";
  if (idx < 0) {
    if (days[0].date && date < days[0].date) {
      idx = 0;
      state = "before";
    } else {
      idx = days.length - 1;
      state = "after";
    }
  }
  const day = days[idx];
  let last = "";
  const steps = (day.steps || []).map((s) => {
    const own = timeOf(s.time);
    const at = own || last;
    last = at;
    return { ...s, at, shown: shownTime(s.time) };
  });
  let current = null;
  let next = [];
  if (state === "during") {
    for (const s of steps) if (s.at && s.at <= hhmm) current = s;
    next = steps.filter((s) => !s.at || s.at > hhmm).filter((s) => s !== current).slice(0, 2);
  } else if (state === "before") {
    next = steps.slice(0, 2);
  } else {
    current = steps[steps.length - 1] || null;
  }
  return { day, state, current, next, tomorrow: state === "during" ? days[idx + 1] || null : null };
}

function nowSignature(now = new Date()) {
  const nn = nowAndNext(now);
  const fx = upcomingFixed(now)[0];
  return JSON.stringify([nn?.day?.key, nn?.state, nn?.current?.title, nn?.next?.map((s) => s.title), fx?.title, fx?.day]);
}

function updateCountdown(now = new Date()) {
  const node = $("#now-until");
  const fx = upcomingFixed(now)[0];
  if (node && fx) node.textContent = `Next fixed point · ${untilText(fx.mins)}`;
}

// The plan marks rough times with a tilde ("~17:15"): keep it when showing the time.
function shownTime(raw) {
  const own = timeOf(raw);
  return own ? `${/^\s*~/.test(String(raw)) ? "~" : ""}${own}` : "";
}

function stepBlock(label, s) {
  return el(
    "section",
    { class: "nowstep" },
    el("p", { class: "nowlabel", text: `${label}${s.shown ? ` · ${s.shown}` : ""}` }),
    el("h3", { text: s.title || "" }),
    s.text ? el("p", { class: "nowtext", text: s.text }) : null,
    placeCards(s.places, true, true),
  );
}

function renderNow() {
  const box = $("#view-now");
  const keepScroll = box.scrollTop;
  box.replaceChildren();
  const nn = nowAndNext();
  if (!nn) {
    box.append(el("p", { class: "empty", text: "No plan loaded yet." }));
    return;
  }
  nowSig = nowSignature();
  const heading =
    nn.state === "before"
      ? `Before the trip. Day one is ${nn.day.label || nn.day.key}.`
      : nn.state === "after"
        ? "The trip is over."
        : `${nn.day.label || nn.day.key}${nn.day.title ? `: ${nn.day.title}` : ""}`;
  box.append(el("h2", { class: "day-title", text: heading }));

  const fx = upcomingFixed()[0];
  if (fx) {
    box.append(
      el(
        "section",
        { class: "fixed" },
        el("h3", { id: "now-until", text: `Next fixed point · ${untilText(fx.mins)}` }),
        el("p", {}, el("strong", { text: `${dayLabel(fx.day)} ${fx.time} ` }), `${fx.title || ""}${fx.text ? `. ${fx.text}` : ""}`),
      ),
    );
  }

  if (nn.current) box.append(stepBlock(nn.state === "after" ? "Last" : "Now", nn.current));
  nn.next.forEach((s, i) => box.append(stepBlock(nn.state === "before" ? (i === 0 ? "First" : "Then") : i === 0 ? "Next" : "After that", s)));
  if (nn.state === "during" && !nn.next.length && nn.tomorrow?.steps?.length) {
    const s = nn.tomorrow.steps[0];
    box.append(stepBlock(`Tomorrow, ${nn.tomorrow.label || nn.tomorrow.key}`, { ...s, at: timeOf(s.time), shown: shownTime(s.time) }));
  }

  const alts = nn.day.alts || [];
  const altsBox = el(
    "div",
    { class: "now-alts", hidden: !altsOpen },
    alts.length
      ? alts.map((a) =>
          el("details", { class: "alt" }, el("summary", { text: a.title || "Option" }), a.text ? el("p", { text: a.text }) : null, placeCards(a.places, true)),
        )
      : el("p", { class: "note", text: "No swaps listed for this day." }),
  );
  box.append(
    el(
      "div",
      { class: "now-actions" },
      el(
        "button",
        {
          class: "btn",
          type: "button",
          "aria-expanded": altsOpen ? "true" : "false",
          onclick: (ev) => {
            altsOpen = !altsOpen;
            altsBox.hidden = !altsOpen;
            ev.currentTarget.setAttribute("aria-expanded", altsOpen ? "true" : "false");
            if (altsOpen) altsBox.scrollIntoView({ behavior: "smooth", block: "start" });
          },
        },
        "Swaps and rain plans",
      ),
      el(
        "button",
        {
          class: "btn",
          type: "button",
          onclick: () => {
            placesMode = "near";
            switchView("places");
          },
        },
        "Near me",
      ),
      el(
        "button",
        {
          class: "btn",
          type: "button",
          onclick: () => {
            planDay = nn.day.key;
            switchView("plan");
          },
        },
        "Whole day",
      ),
    ),
    altsBox,
  );
  box.scrollTop = keepScroll;
}

// ---------------------------------------------------------------- location

function fixIsFresh() {
  return lastFix && Date.now() - lastFix.t < FIX_MAX_AGE_MS;
}

function getPosition() {
  if (fixIsFresh()) return Promise.resolve({ lat: lastFix.lat, lng: lastFix.lng });
  if (!("geolocation" in navigator)) return Promise.reject(new Error("no geolocation"));
  if (fixPromise) return fixPromise;
  fixPromise = new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        lastFix = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          acc: pos.coords.accuracy,
          t: Date.now(),
        };
        updateNear();
        resolve({ lat: lastFix.lat, lng: lastFix.lng });
      },
      (err) => reject(err),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: FIX_MAX_AGE_MS },
    );
  }).finally(() => {
    fixPromise = null;
  });
  return fixPromise;
}

function nearInfo() {
  if (!fixIsFresh() || !places.length) return null;
  const { place, meters } = nearestPlace(places, lastFix);
  if (!place || !Number.isFinite(meters)) return null;
  return { place, meters, minutes: walkMinutes(meters) };
}

function updateNear() {
  const info = nearInfo();
  const node = $("#near");
  if (info && info.meters < 2500) {
    node.textContent = `Near ${info.place.name}`;
    node.hidden = false;
  } else {
    node.hidden = true;
  }
}

async function hereText(waitMs) {
  try {
    await Promise.race([
      getPosition(),
      new Promise((_, reject) => setTimeout(() => reject(new Error("slow")), waitMs)),
    ]);
  } catch {
    // no fix in time
  }
  const info = nearInfo();
  if (!info) return "unknown";
  if (info.meters > FAR_METERS) return `not in ${trip.place} right now`;
  const area = info.place.area ? ` in ${info.place.area}` : "";
  return `${describeDistance(info.meters)} from ${info.place.name}${area}`;
}

// ---------------------------------------------------------------- maps links

// Where a Maps search should centre: the phone's position when it has a
// recent fix in the trip's city. Otherwise Maps uses its own idea of where the
// phone is, which on a travel eSIM can be another country.
const SEARCH_FIX_MAX_AGE_MS = 600000;
function searchCentre() {
  if (!lastFix || Date.now() - lastFix.t > SEARCH_FIX_MAX_AGE_MS) return null;
  const np = nearestPlace(places, lastFix);
  if (!np.place || np.meters > FAR_METERS) return null;
  return { lat: Number(lastFix.lat.toFixed(5)), lng: Number(lastFix.lng.toFixed(5)) };
}

function mapsSearchUrl(query, at) {
  if (at && Number.isFinite(at.lat) && Number.isFinite(at.lng)) {
    return `https://www.google.com/maps/search/${encodeURIComponent(query)}/@${at.lat},${at.lng},16z`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function directionsUrl(place) {
  let travelmode = "transit";
  if (fixIsFresh() && Number.isFinite(Number(place.lat))) {
    const meters = haversineMeters(lastFix, { lat: Number(place.lat), lng: Number(place.lng) });
    const np = nearestPlace(places, lastFix);
    const sameSide = !np.place || !place.side || np.place.side === place.side;
    if (np.meters <= FAR_METERS && sameSide && walkMinutes(meters) <= 15) travelmode = "walking";
  }
  const dest = place.maps_query || place.name;
  return `https://www.google.com/maps/dir/?api=1&travelmode=${travelmode}&destination=${encodeURIComponent(dest)}`;
}

// ---------------------------------------------------------------- cards

// "Other side of the harbour", in the trip's own words.
function otherSideLabel() {
  return trip.other_side.charAt(0).toUpperCase() + trip.other_side.slice(1);
}

function card(place, opts = {}) {
  const meta = [];
  if (place.area) meta.push(place.area);
  if (STATUS_LABEL[place.status] && !opts.inPlan) meta.push(STATUS_LABEL[place.status]);
  if (place.slot && !opts.inPlan) meta.push(place.slot);
  if (typeof opts.distance === "string" && opts.distance) {
    meta.push(opts.distance);
  } else if (fixIsFresh() && Number.isFinite(Number(place.lat))) {
    const np = nearestPlace(places, lastFix);
    if (np.place && np.meters <= FAR_METERS) {
      const sameSide = !place.side || np.place.side === place.side;
      const m = haversineMeters(lastFix, { lat: Number(place.lat), lng: Number(place.lng) });
      meta.push(sameSide ? describeDistance(m).replace("about ", "") + (walkMinutes(m) > LONG_WALK_MINUTES ? " away" : "") : otherSideLabel());
    }
  }
  const facts = [place.hours, place.rating ? `Rated ${place.rating}` : ""].filter(Boolean);
  const tags = Array.isArray(place.tags) ? place.tags : [];
  return el(
    "article",
    { class: `card${opts.compact ? " compact" : ""}`, "data-id": place.id },
    el("div", { class: "card-head" }, el("h3", { text: place.name }), el("span", { class: "kind", text: KIND_ONE[place.kind] || kindLabel(place.kind) })),
    meta.length ? el("p", { class: "meta", text: meta.join(" · ") }) : null,
    place.line ? el("p", { class: "line", text: place.line }) : null,
    tags.length ? el("p", { class: "chips" }, tags.map((t) => el("span", { class: `chip chip-${t}`, text: tagLabel(t) }))) : null,
    facts.length ? el("p", { class: "facts", text: facts.join(" · ") }) : null,
    el(
      "div",
      { class: "actions" },
      el("a", { class: "btn", href: mapsSearchUrl(place.maps_query || place.name), target: "_blank", rel: "noopener" }, "Open in Maps"),
      el("a", { class: "btn", href: directionsUrl(place), target: "_blank", rel: "noopener" }, "Directions"),
    ),
  );
}

function searchCard(query, at) {
  return el(
    "article",
    { class: "card search" },
    el("div", { class: "card-head" }, el("h3", { text: query }), el("span", { class: "kind", text: "Maps search" })),
    el("p", { class: "line", text: "Not in your guide. Search nearby in Maps." }),
    el(
      "div",
      { class: "actions" },
      el("a", { class: "btn", href: mapsSearchUrl(query, at), target: "_blank", rel: "noopener" }, "Search in Maps"),
    ),
  );
}

// ---------------------------------------------------------------- log

function loadLog() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOG_STORE) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLog() {
  if (log.length > LOG_CAP) log = log.slice(-LOG_CAP);
  try {
    localStorage.setItem(LOG_STORE, JSON.stringify(log));
  } catch {
    // ignore
  }
}

function renderEntry(entry) {
  if (entry.type === "msg") {
    return el(
      "div",
      { class: `msg ${entry.role}${entry.via === "brain" ? " brain" : ""}` },
      el("p", { text: entry.text }),
      entry.via === "brain" ? el("span", { class: "via", text: "Backup brain" }) : null,
    );
  }
  if (entry.type === "cards") {
    const found = (entry.ids || []).map((id) => placeById.get(id)).filter(Boolean);
    if (!found.length) return null;
    return el(
      "div",
      { class: "cards" },
      entry.headline ? el("p", { class: "headline", text: entry.headline }) : null,
      found.map((p) => card(p)),
    );
  }
  if (entry.type === "search") {
    return el("div", { class: "cards" }, searchCard(entry.query, entry.at));
  }
  if (entry.type === "sys") {
    return el("p", { class: "sys", text: entry.text });
  }
  return null;
}

function nearBottom() {
  const scroller = $("#view-talk");
  return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 160;
}

function scrollToEnd() {
  const scroller = $("#view-talk");
  scroller.scrollTop = scroller.scrollHeight;
}

function renderLog() {
  const box = $("#log");
  box.replaceChildren();
  if (!log.length) {
    box.append(
      el(
        "div",
        { class: "empty" },
        el("p", { text: "Tap Talk and ask out loud, or type below." }),
        el("p", { class: "hint", text: "Try: What's next? Which is closer? Is there somewhere for coffee near here?" }),
      ),
    );
    return;
  }
  for (const entry of log) {
    const node = renderEntry(entry);
    if (node) box.append(node);
  }
  scrollToEnd();
}

function addEntry(entry) {
  const stick = nearBottom();
  entry.t = Date.now();
  log.push(entry);
  saveLog();
  const box = $("#log");
  box.querySelector(".empty")?.remove();
  const node = renderEntry(entry);
  if (node) box.append(node);
  if (stick || entry.role === "user") scrollToEnd();
  if (currentView !== "talk" && entry.type !== "sys") $("#tab-talk").classList.add("dot");
}

function addMessage(role, text) {
  const clean = String(text ?? "").trim();
  if (!clean) return;
  addEntry({ type: "msg", role, text: clean });
}

// ---------------------------------------------------------------- status

function setStatus(text, tone = "") {
  const node = $("#status");
  node.textContent = text || "";
  node.className = `status ${tone}`.trim();
}

function live() {
  return Boolean(conv && conv.isOpen && conv.isOpen());
}

function updateButtons() {
  const talk = $("#talk");
  const mute = $("#mute");
  const voiceLive = live() && convKind === "voice";
  talk.disabled = starting;
  talk.classList.toggle("live", voiceLive);
  talk.textContent = starting ? "Connecting…" : voiceLive ? "End" : "Talk";
  talk.setAttribute("aria-label", voiceLive ? "End the conversation" : "Start talking");
  mute.disabled = !voiceLive;
  mute.setAttribute("aria-pressed", muted && voiceLive ? "true" : "false");
  mute.textContent = muted && voiceLive ? "Unmute" : "Mute";
  document.body.classList.toggle("is-live", voiceLive);
}

// ---------------------------------------------------------------- tools

// The ids a find_places answer lists as shown. Its plain answers (far away,
// unknown place, no location) show nothing.
function shownIn(result) {
  try {
    const ids = JSON.parse(result)?.shown;
    return Array.isArray(ids) ? ids.filter((id) => placeById.has(id)) : [];
  } catch {
    return [];
  }
}

// A cards entry without the cards the entry just before it already shows, so
// show_places repeating find_places' cards adds nothing. null if none is left.
function cardsEntry(ids, headline, prev) {
  const before = new Set(prev?.type === "cards" ? prev.ids : []);
  const fresh = ids.filter((id) => !before.has(id));
  return fresh.length ? { type: "cards", ids: fresh, headline: String(headline || "").trim() } : null;
}

const clientTools = {
  // Puts its own cards on screen, so no show_places call is needed after it.
  find_places: async (params) => {
    bump();
    const result = await findPlaces(places, params || {}, () => getPosition(), trip);
    updateNear();
    const entry = cardsEntry(shownIn(result), "", log[log.length - 1]);
    if (entry) addEntry(entry);
    return result;
  },
  show_places: async (params) => {
    bump();
    const { found, text } = showPlaces(places, params?.ids ?? "");
    const entry = cardsEntry(found.map((p) => p.id), params?.headline, log[log.length - 1]);
    if (entry) addEntry(entry);
    return text;
  },
  show_map_search: async (params) => {
    bump();
    const query = String(params?.query || "").trim();
    if (!query) return "No search phrase given.";
    addEntry({ type: "search", query, at: searchCentre() });
    return "shown";
  },
};

// ---------------------------------------------------------------- backup brain

let brainBusy = false;

// On only when the bundle carries the brain's prompt and tools and this
// phone has a key. Otherwise the page behaves exactly as without it.
function brainOn() {
  return Boolean(bundle?.fb_prompt && Array.isArray(bundle?.fb_tools) && bundle.fb_tools.length && hasKey(fb));
}

async function askBrain(text) {
  brainBusy = true;
  setStatus("Asking the backup brain…");
  // Answers can take half a minute or more: say so, so nobody asks again.
  const slowNote = setTimeout(() => {
    if (brainBusy) setStatus("Still thinking… this can take up to a minute.");
  }, 10000);
  // Cards wait until the answer is on screen, so they sit under it.
  const pending = [];
  const handlers = {
    find_places: async (params) => {
      const result = await findPlaces(places, params || {}, () => getPosition(), trip);
      updateNear();
      const entry = cardsEntry(shownIn(result), "", pending[pending.length - 1]);
      if (entry) pending.push(entry);
      return result;
    },
    show_places: async (params) => {
      const { found, text: result } = showPlaces(places, params?.ids ?? "");
      const entry = cardsEntry(found.map((p) => p.id), params?.headline, pending[pending.length - 1]);
      if (entry) pending.push(entry);
      return result;
    },
    show_map_search: async (params) => {
      const query = String(params?.query || "").trim();
      if (!query) return "No search phrase given.";
      pending.push({ type: "search", query, at: searchCentre() });
      return "shown";
    },
  };
  try {
    const here = await hereText(1200);
    const past = log.filter((e) => e.type === "msg");
    if (past.length && past[past.length - 1].role === "user") past.pop();
    const system = fillPrompt(bundle.fb_prompt, {
      hk_time: hkTimeText(new Date(), tz),
      here: here || "unknown",
      recap: recapFrom(past),
      updates: updatesText(),
      knowledge: bundle.knowledge || "",
    });
    const out = await runTurn({ settings: fb, system, history: fbHistory, question: text, tools: bundle.fb_tools, handlers });
    if (out.text) addEntry({ type: "msg", role: "agent", text: out.text, via: "brain" });
    for (const entry of pending) addEntry(entry);
    if (!out.text && !pending.length) addEntry({ type: "sys", text: "The backup brain had no answer. Try asking another way." });
    if (out.text && fb.speak) speak(out.text);
    fbHistory = [...fbHistory, { role: "user", content: text }, { role: "assistant", content: out.text || "(showed it on screen)" }].slice(-6);
    setStatus("", "");
    return true;
  } catch (err) {
    for (const entry of pending) addEntry(entry);
    const msg = String(err?.message || "The backup brain couldn't answer.");
    setStatus(msg, "warn");
    addEntry({ type: "sys", text: `Backup brain: ${msg}` });
    localAnswer(text, "brain");
    return false;
  } finally {
    clearTimeout(slowNote);
    brainBusy = false;
  }
}

// ---------------------------------------------------------------- my updates
// Changes the travellers type during the trip (nobody can update the guide
// from Hong Kong). Kept on this phone; sent as {{updates}} to the companion at
// every start and to the backup brain with every question.

const UPDATES_KEY = "tc.updates";
const UPDATES_MAX = 1500;

function loadUpdates() {
  try {
    return String(window.localStorage.getItem(UPDATES_KEY) || "");
  } catch {
    return "";
  }
}

function saveUpdates(text) {
  try {
    if (String(text).trim()) window.localStorage.setItem(UPDATES_KEY, String(text).slice(0, UPDATES_MAX));
    else window.localStorage.removeItem(UPDATES_KEY);
  } catch {}
}

function updatesText() {
  return loadUpdates().trim().slice(0, UPDATES_MAX) || "none";
}

function updatesLine() {
  return `The travellers just changed their own updates, which are newer than the guide. Now: ${updatesText()}`;
}

// A conversation already running only saw the old text at its start.
function tellUpdates() {
  if (!live()) return false;
  try {
    conv.sendContextualUpdate(updatesLine());
    return true;
  } catch {
    return false;
  }
}

// The model follows a contextual update far better than the {{updates}}
// variable (agent thread's tests), so each new conversation also gets the
// updates this way, once, before anything else is said.
function sendStartUpdates(session) {
  if (updatesText() === "none") return;
  try {
    session.sendContextualUpdate(updatesLine());
  } catch {}
}

function renderUpdatesPanel() {
  const box = $("#up-panel");
  const area = el("textarea", {
    class: "uparea",
    rows: "5",
    maxlength: String(UPDATES_MAX),
    placeholder: "Changes since you left, e.g. Dinner booked Sat 20:00",
    "aria-label": "My updates",
  });
  area.value = loadUpdates();
  const count = el("span", { class: "upcount" });
  const showCount = () => {
    count.textContent = `${area.value.length} / ${UPDATES_MAX}`;
  };
  // Saved as they type, so nothing is lost if the phone drops the page.
  area.addEventListener("input", () => {
    saveUpdates(area.value);
    showCount();
  });
  const save = el("button", { type: "button", class: "fbbtn", text: "Save" });
  save.addEventListener("click", () => {
    saveUpdates(area.value);
    const told = tellUpdates();
    toggleUpdatesPanel(false);
    const has = updatesText() !== "none";
    addEntry({
      type: "sys",
      text: !has
        ? "Updates cleared."
        : told
          ? "Updates saved. The companion has them now."
          : "Updates saved. The companion and the backup brain read them from your next question.",
    });
  });
  box.replaceChildren(
    el("h2", { text: "My updates" }),
    el("p", {
      class: "note",
      text: "Bookings or plans that changed after you left. The companion reads this before it answers. It stays on this phone.",
    }),
    area,
    count,
    el("div", { class: "fbactions" }, save),
  );
  showCount();
}

function toggleUpdatesPanel(open) {
  const box = $("#up-panel");
  const show = open ?? box.hidden;
  if (show) {
    toggleBrainPanel(false);
    renderUpdatesPanel();
  }
  box.hidden = !show;
  if (show) $("#view-talk").scrollTop = 0;
}

function renderBrainPanel() {
  const box = $("#fb-panel");
  const save = () => saveSettings(window.localStorage, fb);
  const result = el("p", { class: "fbresult", role: "status" });
  const state = el("p", { class: "note" });
  const showState = () => {
    const problem = settingsProblem(fb);
    state.textContent = problem
      ? problem
      : fb.always
        ? "On: every typed question goes to the backup brain."
        : "Ready: it answers typed questions when the companion is blocked or can't connect.";
  };
  const check = (label, prop) => {
    const input = el("input", { type: "checkbox" });
    input.checked = Boolean(fb[prop]);
    input.addEventListener("change", () => {
      fb[prop] = input.checked;
      save();
      showState();
    });
    return el("label", { class: "fbcheck" }, input, el("span", { text: label }));
  };
  const field = (label, prop, attrs = {}) => {
    const input = el("input", { autocapitalize: "off", autocorrect: "off", spellcheck: "false", autocomplete: "off", ...attrs });
    input.value = fb[prop] || "";
    input.addEventListener("change", () => {
      fb[prop] = input.value.trim();
      save();
      showState();
      syncPreset();
    });
    return [el("label", { class: "fbfield" }, el("span", { text: label }), input), input];
  };
  const [keyRow] = field("Key", "key", { type: "password", placeholder: "Paste the key" });
  const [modelRow, modelInput] = field("Model", "model", { type: "text" });
  const [urlRow, urlInput] = field("Address", "url", { type: "url" });
  const preset = el(
    "select",
    { class: "fbselect" },
    PRESETS.map((p) => el("option", { value: p.id, text: p.label })),
    el("option", { value: "other", text: "Other" }),
  );
  const syncPreset = () => {
    preset.value = (PRESETS.find((p) => p.url === fb.url) || { id: "other" }).id;
  };
  syncPreset();
  preset.addEventListener("change", () => {
    const p = PRESETS.find((x) => x.id === preset.value);
    if (!p) return;
    fb.url = p.url;
    fb.model = p.model;
    urlInput.value = p.url;
    modelInput.value = p.model;
    save();
    showState();
  });
  const test = el("button", { type: "button", class: "fbbtn", text: "Test" });
  test.addEventListener("click", async () => {
    if (fb.speak) unlockSpeech();
    test.disabled = true;
    result.className = "fbresult";
    result.textContent = "Testing…";
    try {
      const r = await testSettings(fb);
      result.className = "fbresult ok";
      result.textContent = `Works: answered in ${(r.ms / 1000).toFixed(1)} s by ${r.model}${r.provider ? ` via ${r.provider}` : ""}.`;
    } catch (err) {
      result.className = "fbresult warn";
      result.textContent = String(err?.message || err);
    } finally {
      test.disabled = false;
    }
  });
  const done = el("button", { type: "button", class: "fbbtn", text: "Done" });
  done.addEventListener("click", () => toggleBrainPanel(false));
  box.replaceChildren(
    el("h2", { text: "Backup brain" }),
    el("p", {
      class: "note",
      text: "For when the talking companion can't connect: typed questions go to an open model with your guide instead. It switches itself on when the companion is blocked, once a key is saved.",
    }),
    keyRow,
    check("Use it for every typed question", "always"),
    check("Read answers aloud", "speak"),
    el("label", { class: "fbfield" }, el("span", { text: "Service" }), preset),
    modelRow,
    urlRow,
    check("Only providers that don't keep data (OpenRouter)", "privacy"),
    state,
    el("div", { class: "fbactions" }, test, done),
    result,
  );
  showState();
}

function toggleBrainPanel(open) {
  const box = $("#fb-panel");
  const show = open ?? box.hidden;
  if (show) {
    $("#up-panel").hidden = true;
    renderBrainPanel();
  }
  box.hidden = !show;
  if (show) $("#view-talk").scrollTop = 0;
}

// ---------------------------------------------------------------- session

function bump() {
  lastActivity = Date.now();
}

function startIdleWatch() {
  stopIdleWatch();
  bump();
  idleTimer = setInterval(() => {
    if (!live()) return;
    if (mode === "speaking") {
      bump();
      return;
    }
    const limit = convKind === "text" ? TEXT_IDLE_MS : VOICE_IDLE_MS;
    if (Date.now() - lastActivity > limit) {
      endSession("idle");
    }
  }, 3000);
}

function stopIdleWatch() {
  if (idleTimer) clearInterval(idleTimer);
  idleTimer = null;
}

function isMicError(err) {
  const name = err?.name || "";
  const msg = String(err?.message || err || "");
  return (
    name === "NotAllowedError" ||
    name === "SecurityError" ||
    name === "NotFoundError" ||
    /permission|not allowed|denied|microphone|audio input/i.test(msg)
  );
}

function looksLikeGreeting(text) {
  const first = String(bundle?.first_message || "").trim().toLowerCase();
  const t = String(text || "").trim().toLowerCase();
  if (first && t === first) return true;
  return /^(hi|hello|hey)\b.{0,40}\?$/.test(t);
}

function sessionOptions(kind, token, here, skipLastUser = false) {
  let history = log.filter((e) => e.type === "msg");
  if (skipLastUser && history.length && history[history.length - 1].role === "user") history = history.slice(0, -1);
  return {
    agentId: bundle.agent_id,
    ...(DEBUG_ORIGIN ? { origin: DEBUG_ORIGIN } : {}),
    dynamicVariables: { here: here || "unknown", recap: recapFrom(history), updates: updatesText() },
    libsampleratePath: "vendor/libsamplerate.worklet.js",
    clientTools,
    onConnect: () => {
      if (token !== convToken) return;
      connectedAt = Date.now();
      bump();
    },
    onMessage: ({ message, role, source }) => {
      if (token !== convToken) return;
      bump();
      const who = role || (source === "ai" ? "agent" : "user");
      if (who === "user") {
        // Typed questions are already on screen; skip a server echo of them.
        if (kind === "text" && message && message.trim() === lastTypedText && Date.now() - lastTypedAt < 20000) return;
        addMessage("user", message);
      } else {
        if (kind === "text" && Date.now() - connectedAt < 2500 && looksLikeGreeting(message)) return;
        addMessage("agent", message);
      }
    },
    onModeChange: ({ mode: m }) => {
      if (token !== convToken) return;
      mode = m;
      bump();
      if (convKind === "voice") setStatus(m === "speaking" ? "Speaking" : muted ? "Muted" : "Listening", "ok");
    },
    onVadScore: ({ vadScore }) => {
      if (token !== convToken) return;
      if (vadScore > 0.6) bump();
    },
    onStatusChange: ({ status }) => {
      if (token !== convToken) return;
      if (status === "connected" && kind === "voice") setStatus(muted ? "Muted" : "Listening", "ok");
      if (status === "connected" && kind === "text") setStatus("Connected. Type away.", "ok");
      updateButtons();
    },
    onError: (message) => {
      if (token !== convToken) return;
      if (DEBUG) console.warn("[companion] error", message);
    },
    onDisconnect: (details) => {
      if (token !== convToken) return;
      const wasKind = convKind;
      conv = null;
      convKind = null;
      muted = false;
      mode = "listening";
      stopIdleWatch();
      updateButtons();
      if (details?.reason === "error") {
        setStatus("The line dropped. Tap Talk to carry on, or type below.", "warn");
      } else if (details?.reason === "agent") {
        setStatus(wasKind === "voice" ? "Conversation ended. Tap Talk to carry on." : "", "");
      }
    },
  };
}

// Resolves like the promise, or rejects after ms. A session that connects
// after the deadline is closed straight away.
function withTimeout(promise, ms) {
  let timedOut = false;
  let timer;
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      reject(new Error("timed out"));
    }, ms);
  });
  promise.then(
    (session) => {
      if (timedOut) session?.endSession?.().catch(() => {});
    },
    () => {},
  );
  return Promise.race([promise, guard]).finally(() => clearTimeout(timer));
}

// ElevenLabs turns some networks away (Hong Kong addresses get a redirect).
// Ask the token URL without following redirects: an opaque redirect means
// this connection can't reach the companion. true / false / null (unknown).
async function checkReach() {
  if (!bundle?.agent_id || DEBUG_ORIGIN) return null;
  if (navigator.onLine === false) return null;
  if (region && region.ok === true && Date.now() - region.t < 300000) return true;
  if (region && region.ok === false && Date.now() - region.t < 30000) return false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/convai/conversation/token?agent_id=${encodeURIComponent(bundle.agent_id)}`,
      { redirect: "manual", cache: "no-store", credentials: "omit", signal: ctrl.signal },
    );
    const blocked = res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400);
    region = { ok: !blocked, t: Date.now() };
    // ElevenLabs' own page is blocked in the same places, so hide it then.
    if (bundle?.share_url) $("#other").hidden = blocked;
  } catch {
    region = { ok: null, t: Date.now() };
  } finally {
    clearTimeout(timer);
  }
  return region.ok;
}

async function micGranted() {
  try {
    const p = await navigator.permissions?.query({ name: "microphone" });
    return p?.state === "granted";
  } catch {
    return false;
  }
}

const LOCAL_LEAD = {
  region: "From your guide:",
  offline: "No connection. From your guide:",
  setup: "The companion isn't set up yet. From your guide:",
  failed: "Couldn't reach the companion. From your guide:",
  brain: "From your guide instead:",
};

const STOP = new Set(
  "about after again also back been before being does doing done down each from have here into just like make more most much need only open over said same should some such take than that them then there they this time today tomorrow very want were what when where which while will with would your".split(" "),
);

function fixedMatches(text) {
  const words = normalise(text)
    .split(" ")
    .filter((w) => w.length >= 4 && !STOP.has(w));
  if (!words.length) return [];
  return (bundle?.plan?.fixed || [])
    .map((f) => {
      const hay = ` ${normalise(`${f.title} ${f.text}`)} `;
      return { f, score: words.filter((w) => hay.includes(` ${w} `)).length };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((x) => x.f);
}

function rankIds(ids) {
  const ps = ids.map((id) => placeById.get(id)).filter(Boolean);
  const np = fixIsFresh() ? nearestPlace(places, lastFix) : null;
  if (np?.place && np.meters <= FAR_METERS) {
    return ps
      .map((p) => ({ p, m: haversineMeters(lastFix, { lat: Number(p.lat), lng: Number(p.lng) }) }))
      .sort((a, b) => a.m - b.m)
      .map((x) => x.p.id);
  }
  const rank = { plan: 0, swap: 1, option: 2 };
  return ps.sort((a, b) => (rank[a.status] ?? 3) - (rank[b.status] ?? 3)).map((p) => p.id);
}

// Typed questions when no session can be opened: answer from the bundle.
function localAnswer(text, why) {
  addEntry({ type: "sys", text: LOCAL_LEAD[why] || LOCAL_LEAD.failed });
  const m = localMatches(places, text);
  const shown = new Set();
  let any = false;

  if (m.next || m.rain) {
    const nn = nowAndNext();
    if (nn) {
      const steps = [nn.current, ...nn.next].filter(Boolean);
      const fx = upcomingFixed()[0];
      const parts = [];
      if (steps.length) parts.push(`Now and next: ${steps.map((s) => `${s.at ? `${s.at} ` : ""}${s.title}`).join(", then ")}.`);
      if (fx) parts.push(`Next fixed point: ${dayLabel(fx.day)} ${fx.time}, ${fx.title} (${untilText(fx.mins)}).`);
      const ids = [...new Set(steps.flatMap((s) => s.places || []))];
      if (parts.length) {
        addEntry({ type: "cards", ids, headline: parts.join(" ") });
        ids.forEach((id) => shown.add(id));
        any = true;
      }
      if (m.rain) {
        for (const a of (nn.day.alts || []).filter((x) => /rain|wet|cloud/i.test(`${x.title}`))) {
          addEntry({ type: "cards", ids: a.places || [], headline: `${a.title}. ${a.text || ""}`.trim() });
          (a.places || []).forEach((id) => shown.add(id));
          any = true;
        }
      }
    }
  }

  const fixedHits = fixedMatches(text);
  for (const f of fixedHits) {
    addEntry({ type: "cards", ids: f.places || [], headline: `${dayLabel(f.day)} ${f.time}: ${f.title}${f.text ? `. ${f.text}` : ""}` });
    (f.places || []).forEach((id) => shown.add(id));
    any = true;
  }

  let ids = m.ids.filter((id) => !shown.has(id));
  let headline = "";
  if (!m.ids.length && (m.kind || m.tag) && !(m.rain && any)) {
    ids = rankIds(
      places.filter((p) => (!m.kind || p.kind === m.kind) && placeHasTag(p, m.tag)).map((p) => p.id),
    ).filter((id) => !shown.has(id));
    const what = [m.tag ? tagLabel(m.tag) : "", m.kind ? kindLabel(m.kind).toLowerCase() : "places"].filter(Boolean).join(" ");
    const np = fixIsFresh() ? nearestPlace(places, lastFix) : null;
    headline = `${what.charAt(0).toUpperCase()}${what.slice(1)}${np?.place && np.meters <= FAR_METERS ? ", nearest first" : ""}`;
  }
  if (ids.length) {
    addEntry({ type: "cards", ids: ids.slice(0, 5), headline });
    any = true;
  }
  if (!any) {
    addEntry({ type: "sys", text: "Nothing in your guide matches that. A Maps search instead:" });
    addEntry({ type: "search", query: searchPhrase(text), at: searchCentre() });
  } else if (!m.ids.length && !fixedHits.length && !m.tag && !m.next) {
    // Matched only a kind of place ("buy", "coffee"): the guide may not have
    // what they want, so offer Maps too.
    addEntry({ type: "search", query: searchPhrase(text), at: searchCentre() });
  }
}

async function startVoice() {
  if (starting) return;
  if (!bundle?.agent_id) {
    setStatus("Voice isn't set up yet. The plan and places still work.", "warn");
    return;
  }
  if (!window.isSecureContext) {
    setStatus("Open the page over https to talk.", "warn");
    return;
  }
  if (conv) await endSession("switch");
  starting = true;
  muted = false;
  updateButtons();
  setStatus("Connecting…");
  switchView("talk");
  // Keep the tap and the session start close together (iOS audio), so only
  // wait briefly for a location when permission is already granted.
  const hadFix = fixIsFresh();
  const [here, reach, micOk] = await Promise.all([hereText(hadFix ? 0 : geoGranted ? 1200 : 0), checkReach(), micGranted()]);
  if (reach === false) {
    starting = false;
    updateButtons();
    setStatus(brainOn() ? REGION_LINE_BRAIN : REGION_LINE, "warn");
    if (!log.length && !brainOn()) switchView("now");
    return;
  }
  let session = null;
  let lastErr = null;
  let token = 0;
  for (const connectionType of ["webrtc", "websocket"]) {
    token = ++convToken;
    if (connectionType === "websocket") setStatus("Still connecting…");
    try {
      session = await withTimeout(
        Conversation.startSession({ ...sessionOptions("voice", token, here), connectionType }),
        // Fail fast, but leave time for a first microphone prompt.
        connectionType === "webrtc" ? (micOk ? 8000 : 20000) : 6000,
      );
      break;
    } catch (err) {
      session = null;
      lastErr = err;
      if (DEBUG) console.warn(`[companion] ${connectionType} failed`, err);
      if (isMicError(err)) break;
    }
  }
  starting = false;
  if (!session) {
    updateButtons();
    setStatus(
      isMicError(lastErr)
        ? "Microphone blocked. Allow it for this site in your browser settings, or type below."
        : navigator.onLine === false
          ? "No connection. Now, Plan and Places still work."
          : "Couldn't connect. Try again, or on Wi-Fi switch to mobile data. Typed questions still get answers from your guide.",
      "warn",
    );
    return;
  }
  if (token !== convToken) {
    session.endSession().catch(() => {});
    return;
  }
  conv = session;
  convKind = "voice";
  sendStartUpdates(session);
  mode = "listening";
  startIdleWatch();
  updateButtons();
  setStatus("Listening", "ok");
  if (here === "unknown") tellWhereWhenKnown(token);
}

// If the session started before a location fix, tell the agent once one
// arrives, without interrupting.
function tellWhereWhenKnown(token) {
  getPosition()
    .then(() => {
      if (token !== convToken || !live()) return;
      const info = nearInfo();
      if (!info || info.meters > FAR_METERS) return;
      const area = info.place.area ? ` in ${info.place.area}` : "";
      conv.sendContextualUpdate(`Where they are now: ${describeDistance(info.meters)} from ${info.place.name}${area}.`);
    })
    .catch(() => {});
}

async function startText(firstText) {
  if (brainOn() && fb.always) return askBrain(firstText);
  if (!bundle?.agent_id) {
    if (brainOn()) return askBrain(firstText);
    localAnswer(firstText, "setup");
    return false;
  }
  if (navigator.onLine === false) {
    localAnswer(firstText, "offline");
    return false;
  }
  starting = true;
  updateButtons();
  setStatus("Connecting…");
  const token = ++convToken;
  const [here, reach] = await Promise.all([hereText(1500), checkReach()]);
  if (reach === false) {
    starting = false;
    updateButtons();
    if (brainOn()) {
      setStatus(REGION_LINE_BRAIN, "warn");
      return askBrain(firstText);
    }
    setStatus(REGION_LINE, "warn");
    localAnswer(firstText, "region");
    return false;
  }
  try {
    const session = await withTimeout(
      Conversation.startSession({
        ...sessionOptions("text", token, here, true),
        textOnly: true,
      }),
      6000,
    );
    starting = false;
    if (token !== convToken) {
      session.endSession().catch(() => {});
      return false;
    }
    conv = session;
    convKind = "text";
    sendStartUpdates(session);
    startIdleWatch();
    updateButtons();
    setStatus("Connected. Type away.", "ok");
    conv.sendUserMessage(firstText);
    bump();
    return true;
  } catch (err) {
    starting = false;
    if (DEBUG) console.warn("[companion] text session failed", err);
    updateButtons();
    if (brainOn()) return askBrain(firstText);
    setStatus("", "");
    localAnswer(firstText, "failed");
    return false;
  }
}

async function endSession(reason) {
  const session = conv;
  convToken++;
  conv = null;
  const wasKind = convKind;
  convKind = null;
  muted = false;
  mode = "listening";
  stopIdleWatch();
  updateButtons();
  if (session) {
    try {
      await session.endSession();
    } catch {
      // ignore
    }
  }
  if (reason === "idle") {
    setStatus(wasKind === "voice" ? "Ended after a quiet spell. Tap Talk to carry on." : "", "");
  } else if (reason === "user") {
    setStatus("", "");
  }
}

async function onTalk() {
  if (starting) return;
  stopSpeaking();
  if (live() && convKind === "voice") {
    await endSession("user");
    return;
  }
  await startVoice();
}

function onMute() {
  if (!(live() && convKind === "voice")) return;
  muted = !muted;
  try {
    conv.setMicMuted(muted);
  } catch {
    // ignore
  }
  updateButtons();
  setStatus(muted ? "Muted" : mode === "speaking" ? "Speaking" : "Listening", "ok");
}

async function onAsk(ev) {
  ev.preventDefault();
  const input = $("#text");
  const text = input.value.trim();
  if (!text || starting || brainBusy) return;
  stopSpeaking();
  if (fb.speak && brainOn()) unlockSpeech();
  input.value = "";
  switchView("talk");
  lastTypedText = text;
  lastTypedAt = Date.now();
  addMessage("user", text);
  if (live()) {
    try {
      conv.sendUserMessage(text);
      bump();
      return;
    } catch {
      // fall through to a new text session
    }
  }
  await startText(text);
}

// ---------------------------------------------------------------- views

function switchView(view) {
  currentView = view;
  document.body.dataset.view = view;
  for (const v of VIEWS) {
    $(`#view-${v}`).hidden = v !== view;
    const tab = $(`#tab-${v}`);
    tab.classList.toggle("on", v === view);
    tab.setAttribute("aria-selected", v === view ? "true" : "false");
  }
  if (view === "talk") {
    $("#tab-talk").classList.remove("dot");
    scrollToEnd();
  }
  if (view === "now") renderNow();
  if (view === "plan") renderPlan();
  if (view === "places") renderPlaces();
  try {
    localStorage.setItem(VIEW_STORE, view);
  } catch {
    // ignore
  }
}

function defaultDay(days) {
  if (!days.length) return null;
  const today = localDateKey();
  const exact = days.find((d) => d.date === today);
  if (exact) return exact.key;
  if (days[0].date && today < days[0].date) return days[0].key;
  return days[days.length - 1].key;
}

function placeCards(ids, compact, inPlan = false) {
  return (ids || [])
    .map((id) => placeById.get(id) || matchPlace(places, id))
    .filter(Boolean)
    .map((p) => card(p, { compact, inPlan }));
}

function renderPlan() {
  const box = $("#view-plan");
  const plan = bundle?.plan;
  box.replaceChildren();
  if (!plan || !Array.isArray(plan.days) || !plan.days.length) {
    box.append(el("p", { class: "empty", text: "No plan loaded yet." }));
    return;
  }
  if (!planDay || !plan.days.some((d) => d.key === planDay)) planDay = defaultDay(plan.days);
  const today = localDateKey();
  const tabs = el(
    "div",
    { class: "daytabs", role: "tablist" },
    plan.days.map((d) =>
      el(
        "button",
        {
          class: `${d.key === planDay ? "on" : ""}${d.date === today ? " today" : ""}`.trim(),
          role: "tab",
          "aria-selected": d.key === planDay ? "true" : "false",
          onclick: () => {
            planDay = d.key;
            renderPlan();
            box.scrollTop = 0;
          },
        },
        d.label || d.key,
      ),
    ),
  );
  box.append(tabs);
  const day = plan.days.find((d) => d.key === planDay);
  if (!day) return;
  box.append(el("h2", { class: "day-title", text: day.title || day.label || "" }));
  if (day.summary) box.append(el("p", { class: "day-summary", text: day.summary }));

  const fixed = (plan.fixed || []).filter((f) => f.day === day.key);
  if (fixed.length) {
    box.append(
      el(
        "section",
        { class: "fixed" },
        el("h3", { text: "Fixed points" }),
        fixed.map((f) =>
          el("p", {}, el("strong", { text: `${f.time || ""} ` }), `${f.title || ""}${f.text ? `. ${f.text}` : ""}`),
        ),
      ),
    );
  }

  const steps = el("ol", { class: "steps" });
  for (const s of day.steps || []) {
    steps.append(
      el(
        "li",
        { class: "step" },
        el("div", { class: "step-time", text: s.time || "" }),
        el(
          "div",
          { class: "step-body" },
          el("h3", { text: s.title || "" }),
          s.text ? el("p", { text: s.text }) : null,
          placeCards(s.places, true, true),
        ),
      ),
    );
  }
  box.append(steps);

  if ((day.alts || []).length) {
    box.append(el("h3", { class: "alts-title", text: "Swaps and backup plans" }));
    for (const a of day.alts) {
      box.append(
        el(
          "details",
          { class: "alt" },
          el("summary", { text: a.title || "Option" }),
          a.text ? el("p", { text: a.text }) : null,
          placeCards(a.places, true),
        ),
      );
    }
  }

  if ((plan.notes || []).length) {
    box.append(
      el(
        "details",
        { class: "alt notes" },
        el("summary", { text: "Practicalities" }),
        plan.notes.map((n) => el("p", {}, el("strong", { text: `${n.title}. ` }), n.text || "")),
      ),
    );
  }
  if (bundle?.synced_at) {
    const when = new Date(bundle.synced_at);
    const label = Number.isNaN(when.getTime())
      ? bundle.synced_at
      : fmt({ day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(when);
    box.append(el("p", { class: "synced", text: `Guide synced ${label}` }));
  }
}

function chipRow(items, current, onPick) {
  return el(
    "div",
    { class: "chiprow" },
    items.map(([value, label]) =>
      el("button", { type: "button", class: `chipbtn${value === current ? " on" : ""}`, onclick: () => onPick(value === current ? "" : value) }, label),
    ),
  );
}

async function renderNearMe(box) {
  const kinds = KIND_ORDER.filter((k) => !["hotel", "transport"].includes(k) && places.some((p) => p.kind === k));
  const tags = ["bourdain", "cash_only", "rain_ok", "view", "michelin"].filter((tg) => places.some((p) => placeHasTag(p, tg)));
  box.append(chipRow([["", "All"], ...kinds.map((k) => [k, kindLabel(k)])], nearKind, (v) => ((nearKind = v), renderPlaces())));
  if (tags.length) box.append(chipRow(tags.map((tg) => [tg, tagLabel(tg)]), nearTag, (v) => ((nearTag = v), renderPlaces())));
  const select = el(
    "select",
    { class: "fromsel", "aria-label": "Measure from", onchange: (e) => ((nearFrom = e.target.value), renderPlaces()) },
    el("option", { value: "me", selected: nearFrom === "me" }, "My location"),
    [...places].sort((a, b) => a.name.localeCompare(b.name)).map((p) => el("option", { value: p.id, selected: nearFrom === p.id }, p.name)),
  );
  box.append(el("label", { class: "fromrow" }, el("span", { text: "From" }), select));
  const list = el("div", { class: "nearlist" }, el("p", { class: "note", text: nearFrom === "me" ? "Finding where you are…" : "" }));
  box.append(list);
  const token = ++nearToken;
  const raw = await findPlaces(places, { near: nearFrom, kind: nearKind, tag: nearTag, limit: 12 }, () => getPosition(), trip);
  if (token !== nearToken || currentView !== "places" || placesMode !== "near") return;
  list.replaceChildren();
  let data = null;
  try {
    data = JSON.parse(raw);
  } catch {
    data = null;
  }
  if (!data) {
    const msg = isFarAnswer(raw)
      ? `You're not in ${trip.place} right now. Pick a place to measure from.`
      : /Location unavailable/.test(raw)
        ? "Location is off or unavailable. Allow it for this site, or pick a place to measure from."
        : "Pick a place to measure from.";
    list.append(el("p", { class: "note", text: msg }));
    return;
  }
  updateNear();
  if (nearFrom === "me") {
    const info = nearInfo();
    if (info) list.append(el("p", { class: "note", text: `You're ${describeDistance(info.meters)} from ${info.place.name}.` }));
  } else {
    const from = placeById.get(nearFrom);
    if (from) list.append(el("p", { class: "note", text: `Measured from ${from.name}.` }));
  }
  if (!data.places.length) {
    list.append(el("p", { class: "note", text: "Nothing in your guide matches those filters." }));
    return;
  }
  for (const it of data.places) {
    const p = placeById.get(it.id);
    if (!p) continue;
    const dist = it.where
      ? otherSideLabel()
      : it.note
        ? it.note.replace(/^about /, "")
        : `${it.walk_minutes} min walk`;
    list.append(card(p, { compact: true, distance: dist }));
  }
}

function renderPlaces() {
  const box = $("#view-places");
  const filterText = box.querySelector("input.filter")?.value || "";
  box.replaceChildren();
  box.append(
    el(
      "div",
      { class: "seg", role: "tablist" },
      el("button", { type: "button", class: placesMode === "type" ? "on" : "", onclick: () => ((placesMode = "type"), renderPlaces()) }, "By type"),
      el("button", { type: "button", class: placesMode === "near" ? "on" : "", onclick: () => ((placesMode = "near"), renderPlaces()) }, "Near me"),
    ),
  );
  if (placesMode === "near") {
    renderNearMe(box);
    return;
  }
  const input = el("input", {
    type: "search",
    class: "filter",
    placeholder: "Filter by name, area or tag",
    value: filterText,
    "aria-label": "Filter places",
  });
  const list = el("div", { class: "groups" });
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    list.replaceChildren();
    const match = (p) =>
      !q ||
      [p.name, p.area, p.kind, kindLabel(p.kind), ...(p.aka || []), ...(p.tags || []).map(tagLabel), STATUS_LABEL[p.status]]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    const kinds = [...new Set(places.map((p) => p.kind || "other"))].sort(
      (a, b) => (KIND_ORDER.indexOf(a) + 1 || 99) - (KIND_ORDER.indexOf(b) + 1 || 99),
    );
    const rank = { plan: 0, swap: 1, option: 2 };
    let count = 0;
    for (const k of kinds) {
      const group = places
        .filter((p) => (p.kind || "other") === k && match(p))
        .sort((a, b) => (rank[a.status] ?? 3) - (rank[b.status] ?? 3) || a.name.localeCompare(b.name));
      if (!group.length) continue;
      count += group.length;
      list.append(
        el(
          "section",
          { class: "group" },
          el("h2", { text: `${kindLabel(k)} (${group.length})` }),
          group.map((p) => card(p, { compact: true })),
        ),
      );
    }
    if (!count) list.append(el("p", { class: "empty", text: "Nothing matches." }));
  };
  input.addEventListener("input", draw);
  box.append(input, list);
  draw();
}

// ---------------------------------------------------------------- start-up

// A bundle for another trip than this phone last opened: the old trip's chat,
// My updates and saved view are set aside under that trip's id ("tc.log@<id>"
// and so on), and whatever this phone had set aside for the new trip comes
// back. Nothing is deleted, so a phone that goes back to a trip finds it as it
// was left. "Every typed question" goes off (the key and the other backup
// brain settings stay). Runs before anything is shown or sent. The same trip
// again changes nothing.
function startTrip(id) {
  let last;
  try {
    last = localStorage.getItem(TRIP_STORE) || "legacy";
  } catch {
    return;
  }
  if (last === id) return;
  for (const store of [LOG_STORE, UPDATES_KEY, VIEW_STORE]) {
    let theirs = null;
    let mine = null;
    try {
      theirs = localStorage.getItem(store);
      mine = localStorage.getItem(`${store}@${id}`);
    } catch {
      // ignore
    }
    try {
      if (theirs != null) localStorage.setItem(`${store}@${last}`, theirs);
    } catch {
      // No room to keep it. The new trip still starts clean.
    }
    try {
      if (mine != null) localStorage.setItem(store, mine);
      else localStorage.removeItem(store);
      localStorage.removeItem(`${store}@${id}`);
    } catch {
      // ignore
    }
  }
  log = loadLog();
  fbHistory = [];
  if (fb.always) {
    fb.always = false;
    saveSettings(window.localStorage, fb);
  }
  try {
    localStorage.setItem(TRIP_STORE, id);
  } catch {
    // ignore
  }
}

function showLock(text, askLink = false) {
  $("#lock-text").textContent = text;
  $("#lock-form").hidden = !askLink;
  $("#lock").hidden = false;
  document.body.classList.add("locked");
}

function wire() {
  $("#next").addEventListener("click", () => switchView("now"));
  $("#fb-open").addEventListener("click", () => toggleBrainPanel());
  $("#up-open").addEventListener("click", () => toggleUpdatesPanel());
  $("#lock-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (saveKeyFrom($("#lock-link").value)) {
      window.location.replace(window.location.pathname + window.location.search);
      return;
    }
    $("#lock-text").textContent = "That isn't the private link. Copy the whole link and paste it here.";
  });
  $("#talk").addEventListener("click", onTalk);
  $("#mute").addEventListener("click", onMute);
  $("#ask").addEventListener("submit", onAsk);
  $("#text").addEventListener("input", () => {
    if (live()) {
      try {
        conv.sendUserActivity();
      } catch {
        // ignore
      }
      bump();
    }
  });
  for (const v of VIEWS) $(`#tab-${v}`).addEventListener("click", () => switchView(v));
  $("#clear").addEventListener("click", () => {
    if (!clearArmed) {
      clearArmed = true;
      $("#clear").textContent = "Tap again to clear";
      setTimeout(() => {
        clearArmed = false;
        $("#clear").textContent = "Clear chat";
      }, 3000);
      return;
    }
    clearArmed = false;
    $("#clear").textContent = "Clear chat";
    fbHistory = [];
    stopSpeaking();
    log = [];
    saveLog();
    renderLog();
  });
}

async function main() {
  wire();
  tickClock();
  setInterval(tickClock, 15000);
  updateButtons();

  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  const key = takeKey();
  if (!key) {
    showLock("Open the private link to use this page, or paste it here.", true);
    return;
  }
  const result = await loadBundle(key);
  if (result.error === "mismatch") {
    showLock("This link doesn't match the latest data. Paste the newest private link.", true);
    return;
  }
  if (result.error) {
    showLock("Couldn't load the page's data. Check the connection and reload.");
    return;
  }
  bundle = result.bundle;
  trip = tripSettings(bundle.trip || bundle.plan?.trip);
  startTrip(trip.id);
  tz = bundle.tz || tz;
  updateNext();
  places = Array.isArray(bundle.places) ? bundle.places : [];
  placeById = new Map(places.map((p) => [p.id, p]));
  tickClock();
  document.body.classList.remove("locked");
  $("#lock").hidden = true;

  $("#fb-open").hidden = !bundle.fb_prompt;
  $("#up-open").hidden = !(bundle.agent_id || bundle.fb_prompt);
  if (bundle.share_url) {
    const other = $("#other");
    other.replaceChildren(
      "Backup: ",
      el("a", { href: bundle.share_url, target: "_blank", rel: "noopener" }, "ElevenLabs' voice-only page"),
      ", no cards. Where the companion is blocked, this is too.",
    );
    other.hidden = false;
  }
  if (result.source === "cache" || navigator.onLine === false)
    setStatus("Offline copy. Plan and places work; talking needs data.", "warn");
  if (!bundle.agent_id) setStatus("Voice isn't set up yet. The plan and places still work.", "warn");

  renderLog();
  let start = "now";
  try {
    start = localStorage.getItem(VIEW_STORE) || "now";
  } catch {
    // ignore
  }
  switchView(VIEWS.includes(start) ? start : "now");

  // A location fix in the background if permission is already granted, so
  // the header can say where they are without prompting on load.
  try {
    const perm = await navigator.permissions?.query({ name: "geolocation" });
    geoGranted = perm?.state === "granted";
    if (perm) perm.onchange = () => (geoGranted = perm.state === "granted");
    if (geoGranted) getPosition().catch(() => {});
  } catch {
    // ignore
  }

  if (DEBUG) {
    window.__companion = {
      tools: clientTools,
      get bundle() {
        return bundle;
      },
      get log() {
        return log;
      },
      setFix(lat, lng) {
        lastFix = { lat, lng, acc: 10, t: Date.now() };
        updateNear();
      },
      switchView,
      renderLog,
    };
  }
}

main();
