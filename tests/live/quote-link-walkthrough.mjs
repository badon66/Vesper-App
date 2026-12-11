// Live walk-through of the customer quote link (Keenan, 2026-11-02; the
// rework, 2026-11-04; round 9, 2026-11-10: Keenan's options replace Start
// smaller and Your lights), against the real database, phone size first.
//
// It stages a throwaway setter, a TEST LEAD with a quote (four runs, two of
// them upper, one an upper gable; extra work marked only with upper runs; a
// neighbour discount; the two upper access amounts; a rush colour fee; a
// minimum job total) and three options (Full wrap, Main floor and Front
// only, the last under the minimum), a mockup and a live link made by the
// throwaway setter, so any notice goes to that account and never to
// Keenan's phone. Then, as a customer with no session, at phone size (390
// and 430): the page's headers and look, the sections in order, Your
// options (one house diagram and a radio row per option, biggest first,
// fitting one screen with the diagram), What's in the option on screen,
// line by line, with "$X a foot", the one colour rule ("made to order this
// season"), What happens next's four steps, a row tapped and the house and
// total following, down to the minimum and Keenan's two lines, the page
// opening on the biggest, then on the meeting's choice once there is one
// (tagged "Your choice at the meeting"), then on what they booked; reduce
// motion, Tap to open, the mockup viewer, Book my install (booked_offer
// recorded, the total recomputed on the server) and the thank-you, the
// visit and the choice in the database, and nothing internal on the page.
// As Keenan, through his one-time view-only session (owner-session.mjs):
// the lead's Quote card, the Send quote link sheet (the link already
// exists, so nothing is written), the timeline, and his Preview, which
// counts nothing and books nothing. As the setter: no Quote card. Then the
// price hold passes and the page still works, Book my install included;
// then the service role marks the quote accepted (standing in for Keenan)
// and the page shows only what was agreed; then the link is turned off and
// closes; and on the quote domain only quote pages answer. Everything
// staged is removed at the end, and nothing of Keenan's changes. Round 11: a
// second lead quoted by area (a custom rate, a flat shed, upper access typed
// over, a gable in or out) on its own link, at 390; the first quote stays
// as the old-quote case and prices exactly as before.
import http from "node:http";
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import sharp from "sharp";
import { closeOpenedDays, openFreeDays } from "./install-days.mjs";
import { deckLine, expectedBanner, fillLine } from "./deck-order.mjs";
import { openOwnerSession } from "./owner-session.mjs";

const base = process.env.BASE ?? "http://localhost:3300";
const out = process.env.OUT ?? "test-results/live";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) {
  console.error("The quote link walk-through needs NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(2);
}

const TEST_LEAD = "TEST LEAD (automated)";
const INTERNAL = "INTERNAL NOTE (automated) never on the customer's page";
const BUCKET = "lead-photos";
const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, serviceKey, noSession);
const results = [];
const check = (name, ok, extra = "") => results.push(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` [${extra}]` : ""}`);
const stamp = Date.now().toString(36);
const digits = String(Date.now() % 10000).padStart(4, "0");
const setter = { email: `ql-live-a-${stamp}@example.com`, password: `harbor-cedar-lantern-${digits}`, name: "QL Test Setter", id: null };
const street = `${stamp} Quotewalk Street SW`;
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };
const ipad = { viewport: { width: 1194, height: 834 }, deviceScaleFactor: 1, hasTouch: true };

const calgaryToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Etc/GMT+6", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const addDays = (day, n) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const longDay = (day) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" }).format(new Date(`${day}T12:00:00Z`));
const fullDate = (day) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }).format(new Date(`${day}T12:00:00Z`));
// Page text as the checks compare it: spaces collapsed, and the page's curly
// apostrophes (2026-11-04) read as straight ones.
const flat = (t) => (t ?? "").replace(/\s+/g, " ").replace(/[\u2018\u2019]/g, "'");
// A total as the page shows it (round 9: it changes at once, it never counts).
const totalOf = async (page, testId) => flat(await page.getByTestId(testId).first().innerText().catch(() => "")).trim();
const lineShown = async (page, label) =>
  (await page.locator(`[data-testid="quote-lines"] [data-line="${label}"]`).getAttribute("data-shown").catch(() => null)) === "true";
// Round 10: the option's picture (its own mockup, else the Main): "true" when its own.
const pictureOwn = async (page) => page.getByTestId("option-picture").getAttribute("data-own").catch(() => null);
const pictureSrc = async (page) => page.getByTestId("option-mockup").getAttribute("src").catch(() => null);
// The option rows, top to bottom: id, whether selected, the total and the feet line (round 16).
const optionRows = (page) =>
  page.getByTestId("option-row").evaluateAll((rows) =>
    rows.map((row) => ({
      offer: row.getAttribute("data-offer"),
      selected: row.getAttribute("data-selected") === "true",
      total: (row.querySelector('[data-testid="option-total"]')?.textContent ?? "").replace(/\s+/g, " ").trim(),
      feet: (row.querySelector('[data-testid="option-feet"]')?.textContent ?? "").replace(/\s+/g, " ").trim(),
      coverageShown: Boolean(row.querySelector('[data-testid="option-coverage"]')),
      tagged: Boolean(row.querySelector('[data-testid="option-meeting-tag"]')),
    })),
  );
const pickOption = async (page, offer) => {
  // The card's name and price (round 17: See the breakdown sits under them).
  await page.locator(`[data-testid="option-row"][data-offer="${offer}"] label`).click();
  await page.waitForTimeout(500);
};
// Round 17: the breakdown sits behind See the breakdown on the picked card;
// once open it follows the card they pick.
// Round 18: the lights are one line per track; a tap drops down its areas.
// Each area as the customer reads it ("Front lower 64 ft $1,536"), by its
// exact name, from the option on screen; null when the option hasn't it.
const openTracks = async (page) => {
  const closed = page.locator('[data-testid="quote-lines"] .quote-row[data-shown="true"] [data-testid="track-line-toggle"][aria-expanded="false"]');
  for (let left = await closed.count(); left > 0; left -= 1) {
    await closed.first().click();
    await page.waitForTimeout(150);
  }
};
const trackAreas = async (page) => {
  await openTracks(page);
  return page
    .locator('[data-testid="quote-lines"] .quote-row[data-shown="true"] [data-testid="track-area"]')
    .evaluateAll((items) => items.map((item) => ({ label: (item.querySelector("span > span")?.textContent ?? "").trim(), text: item.innerText.replace(/\s+/g, " ").trim() })));
};
const trackArea = async (page, label) => (await trackAreas(page)).find((area) => area.label === label)?.text ?? null;
// A track's own line, open or closed: its name, total, feet and rate.
const trackRow = async (page, label) =>
  page
    .locator(`[data-testid="quote-lines"] .quote-row[data-shown="true"] [data-track="${label}"]`)
    .evaluate((el) => [...el.children].filter((child) => child.tagName !== "DD").map((child) => child.innerText).join(" ").replace(/\s+/g, " ").trim())
    .catch(() => null);
const openLines = async (page) => {
  if ((await page.getByTestId("quote-lines").count()) > 0) return;
  const picked = page.locator('[data-testid="option-row"][data-selected="true"] [data-testid="option-breakdown-toggle"]');
  await ((await picked.count()) > 0 ? picked : page.getByTestId("option-breakdown-toggle").first()).click();
  await page.getByTestId("quote-lines").waitFor({ timeout: 5000 });
  await page.waitForTimeout(300);
};
// Where you're at (round 17): each step's key and state, the open step's
// words and the line under them.
const trackerOf = (page) =>
  page.evaluate(() => ({
    steps: [...document.querySelectorAll('[data-testid="tracker-step"]')].map((e) => `${e.getAttribute("data-step")}:${e.getAttribute("data-state")}`).join(" "),
    lights: [...document.querySelectorAll('[data-testid="tracker-light"]')].map((e) => e.getAttribute("data-state")).join(" "),
    labels: [...document.querySelectorAll('[data-testid="tracker-step"]')].map((e) => e.innerText.replace(/\s+/g, " ").trim()),
    detail: (document.querySelector('[data-testid="tracker-detail"]')?.innerText ?? "").replace(/\s+/g, " ").trim(),
    open: document.querySelector('[data-testid="tracker-detail"]')?.getAttribute("data-step") ?? null,
    pay: (document.querySelector('[data-testid="tracker-pay"]')?.innerText ?? "").trim(),
    dates: [...document.querySelectorAll('[data-testid="tracker-date"]')].map((e) => e.innerText.trim()),
  }));

async function settle(page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(150);
  await page.locator("[data-loading-screen]").first().waitFor({ state: "detached", timeout: 20000 }).catch(() => {});
}

async function signIn(page, person) {
  await page.goto(`${base}/login`);
  await settle(page);
  await page.fill("#email", person.email);
  await page.fill("#password", person.password);
  await page.click("button[type=submit]");
  await page.waitForURL("**/app", { timeout: 30000 });
  await settle(page);
}

async function ownerFootprint(ownerId) {
  const [profile, leads, events, settings, quotes, devices, links] = await Promise.all([
    admin.from("profiles").select("*").eq("id", ownerId).single(),
    admin.from("leads").select("id, updated_at").eq("created_by", ownerId).order("id"),
    admin.from("lead_events").select("id").eq("actor_id", ownerId).order("id"),
    admin.from("settings").select("*").eq("id", 1).single(),
    admin.from("quotes").select("id, updated_at").eq("created_by", ownerId).order("id"),
    admin.from("push_subscriptions").select("id, removed_at").eq("profile_id", ownerId).order("id"),
    admin.from("quote_links").select("id, updated_at").eq("created_by", ownerId).order("id"),
  ]);
  return JSON.stringify({ profile: profile.data, leads: leads.data, events: events.data, settings: settings.data, quotes: quotes.data, devices: devices.data, links: links.data });
}

async function accountEmails() {
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  return (data?.users ?? []).map((u) => u.email ?? "");
}

// A request to the local server as if it came to another host name.
function getAs(host, path) {
  const target = new URL(base);
  return new Promise((resolve) => {
    const req = http.request(
      { hostname: target.hostname, port: target.port, path, method: "GET", headers: { Host: host } },
      (res) => {
        res.resume();
        resolve({ status: res.statusCode, robots: res.headers["x-robots-tag"] ?? "" });
      },
    );
    req.on("error", () => resolve({ status: 0, robots: "" }));
    req.end();
  });
}

await mkdir(out, { recursive: true });
const browser = await chromium.launch();
let ownerSession = null;
let page = null;
let leadId = null;
let mockupPath = null;
let frontMockupPath = null;
// Round 13: a phone scene (a look on the link) and the hidden offer's picture.
let sceneMockupPath = null;
let pocketMockupPath = null;
// Round 23: install days must be open days, so the run opens its own.
let installDays = [];

try {
  // ---------------------------------------------------------------- setup
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: setter.email,
    password: setter.password,
    email_confirm: true,
    user_metadata: { full_name: setter.name },
    app_metadata: { role: "sales" },
  });
  if (createError) throw new Error(`createUser: ${createError.message}`);
  setter.id = created.user.id;
  // The first sign-in welcome has its own walk-through; this one starts after it.
  await admin.from("profiles").update({ welcome_done_at: new Date().toISOString() }).eq("id", setter.id);
  const { data: ownerRow } = await admin.from("profiles").select("id").eq("role", "owner").single();
  const ownerId = ownerRow.id;
  const { data: settingsRow } = await admin
    .from("settings")
    .select(
      "warranty_text, company, service_call_fee, christmas_banner_on, christmas_book_by_white, christmas_book_by_colour, christmas_season_end, christmas_banner_book_by, christmas_banner_white, christmas_banner_colour, christmas_banner_no_colour, christmas_banner_after, product_points, presentation, deck",
    )
    .eq("id", 1)
    .single();

  const lead = await admin
    .from("leads")
    .insert({ first_name: TEST_LEAD, last_name: "Quote link", address_line: street, created_by: setter.id })
    .select("id")
    .single();
  if (lead.error) throw new Error(`lead: ${lead.error.message}`);
  leadId = lead.data.id;

  // Prices are held 120 days (2026-11-04).
  const validUntil = addDays(calgaryToday(), 120);
  const runs = [
    { name: "Front", feet: 64, level: "lower", part: "eave" },
    { name: "Front upper", feet: 52, level: "upper", part: "eave" },
    { name: "Garage", feet: 28, level: "lower", part: "garage" },
    { name: "Left gable", feet: 22, level: "upper", part: "gable" },
  ];
  const quote = await admin
    .from("quotes")
    .insert({
      lead_id: leadId,
      created_by: setter.id,
      price_per_ft: 24,
      box_price: 500,
      box_count: 1,
      runs,
      total_feet: 166,
      adders: [{ label: "Extra height", amount: 150, upper_only: true }, { label: "Garage corner", amount: 75 }],
      discounts: [{ label: "Neighbour discount", amount: 150 }],
      gst_rate: 0.05,
      gst_enabled: false,
      min_job_total: 2500,
      // 166 ft x $24 + $500 + $400 upper access (an upper gable is in) +
      // $150 + $75 - $150.
      subtotal: 4959,
      total: 4959,
      colour_timing: "stock",
      rush_fee: 350,
      upper_access_fee: 200,
      upper_gable_access_fee: 400,
      track_colour_name: "White",
      financing_offered: true,
      // Keenan's three options (round 9), in the order he made them; the
      // page shows them biggest first. Full wrap $4,959; Main floor (Front
      // and Garage, no upper run, so no upper access or Extra height)
      // $2,633; Front only $1,961 before the $2,500 minimum.
      offers: [
        { id: "front", name: "Front only", runs: [0] },
        { id: "full", name: "Full wrap", runs: [0, 1, 2, 3] },
        { id: "main", name: "Main floor", runs: [0, 2] },
        // Round 13: an offer Keenan hides. It must show nowhere on the page.
        { id: "pocket", name: "Pocket offer", runs: [2], hidden: true },
      ],
      notes: INTERNAL,
      valid_until: validUntil,
    })
    .select("id")
    .single();
  if (quote.error) throw new Error(`quote: ${quote.error.message}`);

  // A house at dusk with its roofline lit: navy sky, dark house, a row of
  // warm lights along the eaves.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000">
    <rect width="1600" height="1000" fill="#132e3f"/>
    <polygon points="300,520 800,260 1300,520" fill="#0b1720"/>
    <rect x="360" y="520" width="880" height="380" fill="#0f1e29"/>
    ${Array.from({ length: 40 }, (_, i) => `<circle cx="${300 + i * 12.5}" cy="${520 - i * 6.5}" r="5" fill="#f4e3b5"/>`).join("")}
    ${Array.from({ length: 40 }, (_, i) => `<circle cx="${800 + i * 12.5}" cy="${260 + i * 6.5}" r="5" fill="#f4e3b5"/>`).join("")}
  </svg>`;
  const jpeg = await sharp(Buffer.from(svg)).jpeg({ quality: 82 }).toBuffer();
  mockupPath = `${setter.id}/${crypto.randomUUID()}.jpg`;
  const uploaded = await admin.storage.from(BUCKET).upload(mockupPath, jpeg, { contentType: "image/jpeg" });
  if (uploaded.error) throw new Error(`mockup: ${uploaded.error.message}`);
  // Round 10: mockups per house. The Main, and a picture marked for the
  // Front only option (the same image at its own path, for the test).
  frontMockupPath = `${setter.id}/${crypto.randomUUID()}.jpg`;
  const uploadedFront = await admin.storage.from(BUCKET).upload(frontMockupPath, jpeg, { contentType: "image/jpeg" });
  if (uploadedFront.error) throw new Error(`front mockup: ${uploadedFront.error.message}`);
  // Round 13: a phone scene, which the link shows as a look by its name,
  // and a picture for the hidden offer, which the link never gets.
  sceneMockupPath = `${setter.id}/${crypto.randomUUID()}.jpg`;
  const scene = await sharp(Buffer.from(svg.replaceAll("#f4e3b5", "#d83a3a"))).jpeg({ quality: 82 }).toBuffer();
  const uploadedScene = await admin.storage.from(BUCKET).upload(sceneMockupPath, scene, { contentType: "image/jpeg" });
  if (uploadedScene.error) throw new Error(`scene mockup: ${uploadedScene.error.message}`);
  pocketMockupPath = `${setter.id}/${crypto.randomUUID()}.jpg`;
  const uploadedPocket = await admin.storage.from(BUCKET).upload(pocketMockupPath, jpeg, { contentType: "image/jpeg" });
  if (uploadedPocket.error) throw new Error(`pocket mockup: ${uploadedPocket.error.message}`);
  const mockupRows = await admin.from("lead_mockups").insert([
    { lead_id: leadId, storage_path: mockupPath, name: "Main", is_main: true, position: 0, created_by: setter.id },
    { lead_id: leadId, storage_path: frontMockupPath, name: "Front only", offer_ids: ["front"], position: 1, created_by: setter.id },
    { lead_id: leadId, storage_path: sceneMockupPath, name: "Christmas", is_scene: true, position: 2, created_by: setter.id },
    { lead_id: leadId, storage_path: pocketMockupPath, name: "Pocket picture", offer_ids: ["pocket"], position: 3, created_by: setter.id },
  ], { defaultToNull: false });
  if (mockupRows.error) throw new Error(`mockup rows: ${mockupRows.error.message}`);

  // The link, made by the throwaway setter: its notices go nowhere near Keenan.
  const token = randomBytes(18).toString("base64url");
  const link = await admin.from("quote_links").insert({ lead_id: leadId, token, created_by: setter.id }).select("id").single();
  if (link.error) throw new Error(`link: ${link.error.message}`);
  const quoteUrl = `${base}/q/${token}`;

  // ---------------------------------------------------------------- round 11: a second lead, quoted by area
  // The quote above is an old-style quote (no area keys on its runs) and
  // must price exactly as it always has. This one uses areas: the front
  // lower at the quote's $24, a front gable, the front upper at Keenan's own
  // $28 a foot, and a shed at a flat $600. Three options: Full wrap (upper
  // access $200, automatic: an upper run and no upper gable), Front lower
  // only (upper access typed 0, and under the $2,500 minimum) and Front, no
  // gable (upper access typed $150). Hand-worked:
  //   Full wrap         64 x 24 + 12 x 24 + 38 x 28 + 600 + 500 + 200 = 4,188
  //   Front, no gable   64 x 24 + 38 x 28 + 600 + 500 + 150 = 3,850
  //   Front lower only  64 x 24 + 12 x 24 + 500 = 2,324, lifted to 2,500
  const areaStreet = `${stamp} Quotewalk Areas Street SW`;
  const areaLead = await admin
    .from("leads")
    .insert({ first_name: TEST_LEAD, last_name: "Quote link areas", address_line: areaStreet, created_by: setter.id })
    .select("id")
    .single();
  if (areaLead.error) throw new Error(`areas lead: ${areaLead.error.message}`);
  const areaRuns = [
    { name: "Front", feet: 64, level: "lower", part: "eave", area: "front", gable: false },
    { name: "Front gable", feet: 12, level: "lower", part: "gable", area: "front", gable: true },
    { name: "Front", feet: 38, level: "upper", part: "eave", area: "front", gable: false, rate: 28 },
    { name: "Shed", feet: 20, level: "lower", part: "other", area: "other", gable: false, flat: 600 },
  ];
  const AREA_FULL = 4188;
  const areaQuote = await admin
    .from("quotes")
    .insert({
      lead_id: areaLead.data.id,
      created_by: setter.id,
      price_per_ft: 24,
      box_price: 500,
      box_count: 1,
      runs: areaRuns,
      total_feet: 134,
      adders: [],
      discounts: [],
      gst_rate: 0.05,
      gst_enabled: false,
      min_job_total: 2500,
      subtotal: AREA_FULL,
      total: AREA_FULL,
      colour_timing: "stock",
      rush_fee: 350,
      upper_access_fee: 200,
      upper_gable_access_fee: 400,
      track_colour_name: "White",
      financing_offered: true,
      offers: [
        { id: "full", name: "Full wrap", runs: [0, 1, 2, 3] },
        { id: "front_lower", name: "Front lower only", runs: [0, 1], upper_access: 0 },
        { id: "nogable", name: "Front, no gable", runs: [0, 2, 3], upper_access: 150 },
      ],
      notes: INTERNAL,
      valid_until: validUntil,
    })
    .select("id")
    .single();
  if (areaQuote.error) throw new Error(`areas quote: ${areaQuote.error.message}`);
  const areaToken = randomBytes(18).toString("base64url");
  const areaLink = await admin.from("quote_links").insert({ lead_id: areaLead.data.id, token: areaToken, created_by: setter.id }).select("id").single();
  if (areaLink.error) throw new Error(`areas link: ${areaLink.error.message}`);
  const areaUrl = `${base}/q/${areaToken}`;
  const before = await ownerFootprint(ownerId);

  // ---------------------------------------------------------------- the customer, at phone size
  const customer = await browser.newContext(phone);
  page = await customer.newPage();
  const response = await page.goto(quoteUrl);
  await settle(page);
  const headers = response?.headers() ?? {};
  check(
    "the quote page answers with no login, not indexed, no referrer and never cached",
    response?.status() === 200 &&
      /noindex/.test(headers["x-robots-tag"] ?? "") &&
      headers["referrer-policy"] === "no-referrer" &&
      /no-store/.test(headers["cache-control"] ?? ""),
    JSON.stringify({ status: response?.status(), robots: headers["x-robots-tag"], referrer: headers["referrer-policy"], cache: headers["cache-control"] }),
  );
  const meta = await page.evaluate(() => ({
    robots: document.querySelector('meta[name="robots"]')?.getAttribute("content") ?? "",
    referrer: document.querySelector('meta[name="referrer"]')?.getAttribute("content") ?? "",
    title: document.title,
  }));
  check("the page itself says noindex and no-referrer", /noindex/.test(meta.robots) && meta.referrer === "no-referrer", JSON.stringify(meta));
  await page.waitForTimeout(1500);
  const worker = await page.evaluate(async () => Boolean(await navigator.serviceWorker?.getRegistration?.()));
  check("no app service worker on a customer's page", worker === false);
  const look = await page.evaluate(() => ({
    body: getComputedStyle(document.body).backgroundColor,
    main: getComputedStyle(document.querySelector('[data-testid="quote-live"]')).color,
    width: document.documentElement.scrollWidth,
  }));
  check("white like a document, whatever the theme, and no sideways scroll", look.body === "rgb(255, 255, 255)" && look.width <= 390, JSON.stringify(look));

  const words = (key) => deckLine(settingsRow.deck, key);
  const text = flat(await page.locator("body").innerText());
  // 1. Their house and the price of the option on screen: the biggest first.
  check(
    "their greeting first, then the biggest option's name over its total, and price held until",
    text.includes(`${TEST_LEAD}, here's your quote`) &&
      (await totalOf(page, "hero-option")) === "Full wrap" &&
      (await totalOf(page, "hero-total")) === "$4,959" &&
      (await page.getByTestId("quote-price-hold").innerText()).trim() === `Price held until ${fullDate(validUntil)}.`,
    `${await totalOf(page, "hero-option")} ${await totalOf(page, "hero-total")} | ${(await page.getByTestId("quote-price-hold").innerText().catch(() => "")).trim()}`,
  );
  // Round 17: with See it on your house, the house shows once, there, right
  // under the price, not again across the top.
  const mockup = await page.getByTestId("option-mockup").evaluate((img) => img.complete && img.naturalWidth > 0).catch(() => false);
  const houseOnce = await page.evaluate(() => {
    const price = document.querySelector('[data-testid="quote-promises"]').getBoundingClientRect().bottom + window.scrollY;
    const seeIt = document.querySelector('[data-testid="see-it"]').getBoundingClientRect().top + window.scrollY;
    const points = document.querySelector('[data-testid="quote-points"]').getBoundingClientRect().top + window.scrollY;
    return { hero: document.querySelectorAll('[data-testid="quote-mockup"]').length, price: Math.round(price), seeIt: Math.round(seeIt), points: Math.round(points) };
  });
  check(
    "round 17: their house shows once, in See it on your house right under the price (before What you're getting), loaded through a short-lived signed link",
    mockup && houseOnce.hero === 0 && houseOnce.seeIt > houseOnce.price && houseOnce.seeIt < houseOnce.points,
    JSON.stringify(houseOnce),
  );
  check("the full wrap covers every run, so the picture needs no caption", (await page.getByTestId("option-mockup-caption").count()) === 0);
  const promises = flat(await page.getByTestId("quote-promises").innerText());
  const justAsk = await page.getByRole("link", { name: "Just ask." }).getAttribute("href").catch(() => "");
  check(
    "no payment until install, and financing with Just ask. opening a text",
    promises.includes("No payment until your install is complete.") && promises.includes("Financing is available. Just ask.") && (justAsk ?? "").startsWith("sms:+14038959915?&body=Hi%20Keenan"),
    `${promises} ${justAsk}`,
  );
  // 2. Christmas (round 17): by Keenan's dates in Settings, the date for this
  // customer's own track (White), at the very top.
  const bannerDue = expectedBanner(settingsRow, calgaryToday(), "white");
  const banner = flat(await page.getByTestId("quote-christmas").innerText().catch(() => ""));
  const bannerTop = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="quote-christmas"]');
    const main = document.querySelector('[data-testid="quote-live"]');
    return el && main ? Math.round(el.getBoundingClientRect().bottom) <= Math.round(main.getBoundingClientRect().top) + 1 : null;
  });
  check(
    bannerDue
      ? bannerDue.state === "before"
        ? "the Christmas banner at the very top: the book-by date for White track, its line and the days left, in Keenan's words"
        : "after the White book-by date: Keenan's line that promises nothing"
      : "no Christmas banner while it's off or after the season",
    bannerDue
      ? bannerTop === true &&
          (bannerDue.state === "before"
            ? banner.includes(flat(bannerDue.headline)) && banner.includes(flat(bannerDue.line ?? "")) && banner.includes(bannerDue.countdown) && !banner.includes("about a week more")
            : banner === flat(bannerDue.text))
      : banner === "",
    banner,
  );
  // Where you're at (round 17): under the banner, above their price.
  const tracker = await trackerOf(page);
  const trackerAbove = await page.evaluate(
    () => document.querySelector('[data-testid="tracker"]').getBoundingClientRect().top < document.getElementById("quote-for").getBoundingClientRect().top,
  );
  check(
    "Where you're at, above their price: Meeting lit, Choose your option glowing (its words a tap away until they choose), Site visit and Install day still to come, in Keenan's words, with his line under them",
    trackerAbove &&
      tracker.steps === "meeting:done choose:current visit:later install:later" &&
      tracker.lights === "done current later later" &&
      flat(tracker.labels.join(" | ")) === [words("tracker_meeting_label"), words("tracker_choose_label"), words("tracker_visit_label"), words("tracker_install_label")].join(" | ") &&
      tracker.open === null &&
      tracker.detail === "" &&
      !(await page.getByTestId("tracker-detail").isVisible()) &&
      flat(tracker.pay) === words("tracker_pay") &&
      flat(await page.getByTestId("tracker").locator("h2").innerText()) === words("tracker_title"),
    JSON.stringify(tracker),
  );
  await page.locator('[data-testid="tracker-step"][data-step="visit"]').click();
  await page.waitForTimeout(200);
  const visitRead = await trackerOf(page);
  check(
    "a tap on a step reads it: Site visit in Keenan's words",
    visitRead.open === "visit" && flat(visitRead.detail).includes(words("tracker_visit")),
    visitRead.detail,
  );
  await page.locator('[data-testid="tracker-step"][data-step="choose"]').click();
  await page.waitForTimeout(200);
  const chooseRead = await trackerOf(page);
  check("and Choose your option reads in Keenan's words", chooseRead.open === "choose" && flat(chooseRead.detail).includes(words("tracker_choose")), chooseRead.detail);
  // 3. What you're getting.
  const pointTexts = (Array.isArray(settingsRow?.product_points) ? settingsRow.product_points : []).map((p) => (p?.text ?? "").trim()).filter(Boolean);
  const pointItems = await page.getByTestId("quote-points").locator("li").allInnerTexts().catch(() => []);
  check(
    "the product points from Settings, one line each with a line icon",
    pointItems.length === pointTexts.length && pointTexts.every((t, at) => pointItems[at]?.trim() === t) && (await page.getByTestId("quote-points").locator("svg").count()) === pointTexts.length,
    `${pointItems.length} of ${pointTexts.length}`,
  );
  check(
    "round 9's track point: tucked under the roof edge, never \"colour matched to your soffit\"",
    !pointTexts.some((t) => /colour matched to your soffit/i.test(t)),
    pointTexts.find((t) => /track/i.test(t)) ?? "",
  );
  // 4. Your options: one house, a row per option, biggest first.
  check("Your options replaces Your lights and Start smaller", flat(await page.locator("#your-options").innerText()) === "Your options" && (await page.getByTestId("start-smaller").count()) === 0 && (await page.getByTestId("quote-runs").count()) === 0 && !/Start smaller|Switch all back on|At least one part stays in/.test(text));
  let rows = await optionRows(page);
  check(
    "the options as radio rows, biggest first, each with its name, its feet and its total (no list of areas, round 16); the biggest selected",
    JSON.stringify(rows.map((row) => [row.offer, row.total, row.feet, row.selected])) ===
      JSON.stringify([
        ["full", "$4,959", "166 ft of lights", true],
        ["main", "$2,633", "92 ft of lights", false],
        ["front", "$2,500", "64 ft of lights", false],
      ]) && rows.every((row) => !row.tagged && !row.coverageShown) && !/upper and lower|, lower: /.test(text),
    JSON.stringify(rows),
  );
  check(
    "round 10: no house drawing anywhere on the page, the explainer included",
    (await page.locator('[data-testid="quote-house"], [data-segment]').count()) === 0,
  );
  const mainSrc = await pictureSrc(page);
  check(
    "the Full wrap has no picture of its own, so the Main shows beside the options, loaded, with no caption (it covers every run)",
    (await pictureOwn(page)) === "false" &&
      (await page.getByTestId("option-mockup").evaluate((img) => img.complete && img.naturalWidth > 0).catch(() => false)) &&
      (await page.getByTestId("option-mockup-caption").count()) === 0,
  );
  // Round 13: the picture sits in See it on your house, with its Looks and
  // Options right under it, so those are what must share a screen with it.
  const fit = await page.evaluate(() => {
    const figure = document.querySelector('[data-testid="option-picture"]').getBoundingClientRect();
    const section = document.querySelector('[data-testid="see-it"]').getBoundingClientRect();
    const rows = [...document.querySelectorAll('[data-testid="option-row"]')].map((row) => row.getBoundingClientRect());
    const chips = [...document.querySelectorAll('[data-testid="see-it-look"], [data-testid="see-it-option"]')].map((chip) => Math.round(chip.getBoundingClientRect().height));
    const bar = document.querySelector('[data-testid="quote-bar"]').getBoundingClientRect();
    return { span: Math.round(section.bottom - figure.top), room: Math.round(window.innerHeight - bar.height), heights: rows.map((r) => Math.round(r.height)), chips };
  });
  check(
    "the picture, its Looks and its Options fit on one screen at 390, above the bar, so a tap and the house changing are in view together; buttons 48 px; offer cards 44 to 160 px (round 17: name, price, feet and See the breakdown)",
    fit.span <= fit.room && fit.heights.every((h) => h >= 44 && h <= 160) && fit.chips.length === 4 && fit.chips.every((h) => h >= 48),
    JSON.stringify(fit),
  );
  const explainer = page.getByTestId("quote-explainer");
  const explainerClosed = (await explainer.getAttribute("open")) === null;
  await explainer.locator("summary").click();
  await page.waitForTimeout(400);
  const explained = flat(await page.getByTestId("parts-explained").innerText().catch(() => ""));
  check(
    "What do these mean? opens plain words for an eave, a gable, a garage line, the sides and a porch, with no drawings (round 10)",
    explainerClosed &&
      ["Eave:", "Gable:", "Garage line:", "Sides:", "Porch:", "Upper is the second storey. Lower is the main floor."].every((t) => explained.includes(t)) &&
      (await page.getByTestId("parts-explained").locator("svg").count()) === 0,
    explained.slice(0, 160),
  );
  await explainer.locator("summary").click();
  await page.waitForTimeout(300);
  // 5. What's in the option on screen (round 17: behind See the breakdown on
  // its card), every area on its own line, ending on one Total.
  const cardsClosed = (await page.getByTestId("quote-lines").count()) === 0;
  await openLines(page);
  const lines = flat(await page.getByTestId("quote-lines").innerText());
  const trackClosed = (await page.locator('[data-testid="quote-lines"] [data-testid="track-area"]').count()) === 0;
  const fullAreas = (await trackAreas(page)).map((area) => area.text);
  check(
    "round 18: See the breakdown on the Full wrap card shows Standard track with its feet, rate and total, closed; a tap lists every area with its feet and price",
    trackClosed &&
      lines.includes("Standard track $3,984 166 ft at $24 a foot") &&
      // Round 19: each line by the editor's own name; an old "Front" is the front lower.
      JSON.stringify(fullAreas) === JSON.stringify(["Front lower 64 ft $1,536", "Front upper 52 ft $1,248", "Garage 28 ft $672", "Left gable 22 ft $528"]) &&
      !lines.includes("Double track") &&
      !lines.includes("L track"),
    `${lines} | ${JSON.stringify(fullAreas)}`,
  );
  check(
    "then the smart controller and power supply in Keenan's words, upper access with its reason, extra work and the discount",
    cardsClosed &&
      flat(await page.getByTestId("whats-in").innerText()) === fillLine(words("whats_in"), { name: "Full wrap" }) &&
      lines.includes(`${words("controller_label")} ${words("controller_detail")} $500`) &&
      !lines.includes("Control box") &&
      lines.includes("Upper roof access For work up high: $200, or $400 with an upper gable $400") &&
      lines.includes("Extra height") &&
      lines.includes("Garage corner") &&
      lines.includes("−$150") &&
      !(await lineShown(page, "Rush fee")) &&
      (await totalOf(page, "line-total")) === "Total $4,959",
    lines,
  );
  check("one Total, with no mention of GST while GST is off", (await page.getByTestId("line-total").count()) === 1 && !/GST/.test(text));
  check(
    "under the rows: what every option includes, and something different is a call or a text",
    flat(await page.getByTestId("quote-includes").innerText()) === words("price_includes") &&
      flat(await page.getByTestId("quote-something-else").innerText()) === words("link_something_else"),
  );
  // 6. Track colour: one colour rule, the same as the iPad. Round 17: White is
  // in stock, and the rush fee is never named for a stock colour.
  check(
    "track colour: their colour, White in stock and included, every other colour made to order (no cost claim), and no rush fee anywhere",
    (await totalOf(page, "quote-colour")) === "Your colour: White." &&
      (await totalOf(page, "quote-colour-stock")) === words("colour_stock") &&
      (await totalOf(page, "quote-colour-other")) === "Any other colour is made to order." &&
      !/powder|colour matching|rush/i.test(flat(await page.locator("body").innerText())),
    `${await totalOf(page, "quote-colour-stock")} | ${await totalOf(page, "quote-colour-other")}`,
  );
  // 7. Round 17: Where you're at replaces the old four steps lower down, and
  // What we'll need moves into More about your install.
  check(
    "the old four steps are gone from lower on the link, and What we'll need sits in More about your install",
    (await page.getByTestId("quote-next-steps").count()) === 0 &&
      (await page.locator('[data-testid^="next-step-"]').count()) === 0 &&
      (await page.getByTestId("quote-install-day").count()) === 0 &&
      (await page.getByTestId("quote-more").getByTestId("quote-what-we-need").count()) === 1,
  );
  // 8. Tap to open, closed until tapped.
  const warrantyFirst = (settingsRow?.warranty_text ?? "").split(/\n+/)[0]?.trim() ?? "";
  const warranty = page.getByTestId("quote-warranty");
  const warrantyClosed = (await warranty.getAttribute("open")) === null && !(await warranty.getByText(warrantyFirst).isVisible().catch(() => false));
  await warranty.locator("summary").click();
  await page.waitForTimeout(400);
  const warrantyText = (await warranty.innerText()).replace(/\s+/g, " ");
  const fee = Number(settingsRow?.service_call_fee ?? 0);
  check(
    "Warranty opens on a tap, in Keenan's exact words, with the service call fee",
    warrantyClosed && warrantyFirst.length > 0 && warrantyText.includes(warrantyFirst) && (fee > 0 ? warrantyText.includes(`Service call fee for years 6 to 10: $${fee.toLocaleString("en-CA")}`) : true),
    warrantyText.slice(0, 200),
  );
  await warranty.locator("summary").click();
  const galleryCount = (Array.isArray(settingsRow?.presentation) ? settingsRow.presentation : []).find((p) => p?.kind === "gallery")?.image_paths?.filter(Boolean)?.length ?? 0;
  check(
    "See our work hidden until there are photos",
    galleryCount === 0 ? (await page.getByTestId("quote-gallery").count()) === 0 : true,
    `${galleryCount} gallery photos`,
  );
  const order = await page.evaluate(() =>
    ["quote-christmas", "tracker", "hero-total", "see-it", "option-picture", "see-it-looks", "see-it-options", "quote-points", "quote-options", "option-rows", "quote-lines", "quote-includes", "quote-colour", "quote-more", "quote-footer"]
      .map((id) => [id, document.querySelector(`[data-testid="${id}"]`)])
      .filter(([, el]) => el)
      .map(([id, el]) => [id, Math.round(el.getBoundingClientRect().top + window.scrollY)]),
  );
  check("the sections in order, top to bottom", order.every(([, top], at) => at === 0 || top > order[at - 1][1]), order.map(([id, top]) => `${id} ${top}`).join(", "));
  // Round 20: About your track only helps with Double or L track; this quote is Standard track only.
  check("round 20: a Standard-track-only quote has no About your track section", (await page.getByTestId("about-track").count()) === 0);
  const hrefs = await page.locator("a").evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? ""));
  check(
    "call, text and email Vesper; Text opens with a line about their quote",
    hrefs.includes("tel:+14038959915") &&
      hrefs.some((h) => h.startsWith("sms:+14038959915?&body=Hi%20Keenan%2C%20a%20question%20about%20the%20quote%20for%20")) &&
      hrefs.some((h) => h.startsWith("mailto:info@vesperlighting.ca")),
    hrefs.filter((h) => /^(tel|sms|mailto):/.test(h)).join(" "),
  );
  check(
    "nothing internal: no note, setter, status or other customer",
    !text.includes("INTERNAL") && !text.includes(setter.name) && !text.includes(setter.email) && !/\bdraft\b/i.test(text),
  );
  check(
    "no badges or deals: no Recommended, Most popular, Best value, struck-through price or countdown",
    !/Recommended|Most popular|Best value|tonight only|ends in/i.test(text) && (await page.locator("s, del").count()) === 0,
  );
  const bar = (await page.getByTestId("quote-bar").innerText()).replace(/\s+/g, " ").trim();
  check(
    "a bar fixed to the bottom with Call, Text and Book my install, and no price in it",
    (await page.getByRole("button", { name: "Book my install" }).isVisible()) && bar === "Call Text Book my install" && (await page.getByTestId("quote-bar").evaluate((el) => getComputedStyle(el).position)) === "fixed",
    bar,
  );
  check(
    "gold is Book my install's alone: the selected row is navy",
    await page.evaluate(() => {
      const gold = (el) => {
        const style = getComputedStyle(el);
        return /185, 146, 87/.test(style.backgroundColor) || (parseFloat(style.borderTopWidth) > 0 && /185, 146, 87/.test(style.borderTopColor));
      };
      const golden = [...document.querySelectorAll("main *")].filter((el) => el.getBoundingClientRect().width > 0 && gold(el) && !el.closest("[data-testid=quote-christmas]"));
      return golden.length === 0;
    }),
  );
  const targets = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="quote-bar"] a, [data-testid="quote-bar"] button, [data-testid="option-row"], summary, [data-testid="quote-footer"] a')].map((el) => Math.round(el.getBoundingClientRect().height)),
  );
  check("every tap target is at least 44 px tall", targets.every((h) => h >= 44), targets.join(","));
  await page.screenshot({ path: `${out}/ql-phone-top.png` });
  await page.screenshot({ path: `${out}/ql-phone-full.png`, fullPage: true });

  await page.waitForTimeout(800);
  const { data: visited } = await admin.from("quote_links").select("view_count, first_viewed_at").eq("id", link.data.id).single();
  const { data: opened } = await admin.from("lead_events").select("actor_id").eq("lead_id", leadId).eq("type", "quote_link_opened");
  check("the visit is counted, nothing about the visitor stored, and goes on the timeline once", visited?.view_count === 1 && opened?.length === 1 && opened[0].actor_id === null, JSON.stringify(visited));

  // A row tapped: Main floor leaves both upper runs out, so the house darks
  // them, upper access and the extra work marked only with upper runs drop
  // off, and the mockup says it shows every run.
  await pickOption(page, "main");
  check(
    "tapping Main floor selects it, dashes the upper runs it leaves out, and the hero follows",
    (await totalOf(page, "hero-option")) === "Main floor" &&
      (await totalOf(page, "hero-total")) === "$2,633" &&
      (await pictureOwn(page)) === "false" &&
      (await optionRows(page)).find((row) => row.selected)?.offer === "main",
    `${await totalOf(page, "hero-option")} ${await totalOf(page, "hero-total")}`,
  );
  const mainAreas = (await trackAreas(page)).map((area) => area.label);
  check(
    "with no upper run, no upper access and no extra work marked only with upper runs; the rest stays (round 18: Front and Garage under Standard track, the upper areas gone)",
    !(await lineShown(page, "Upper roof access")) &&
      !(await lineShown(page, "Extra height")) &&
      (await lineShown(page, "Garage corner")) &&
      (await lineShown(page, "Standard track")) &&
      JSON.stringify(mainAreas) === JSON.stringify(["Front lower", "Garage"]) &&
      (await totalOf(page, "line-total")) === "Total $2,633" &&
      flat(await page.getByTestId("whats-in").innerText()) === fillLine(words("whats_in"), { name: "Main floor" }),
  );
  check(
    "an option that leaves runs out puts a caption under the Main in See it on your house",
    flat(await page.getByTestId("option-mockup-caption").innerText().catch(() => "")) === words("link_mockup_caption"),
  );
  await page.screenshot({ path: `${out}/ql-phone-main-floor.png`, fullPage: true });
  await pickOption(page, "front");
  const minLines = flat(await page.getByTestId("quote-lines").innerText());
  const note = flat(await page.getByTestId("minimum-note").innerText()).trim();
  check(
    "below the minimum, the total comes to it, with the lines' own sum, a line saying so and Keenan's two sentences",
    minLines.includes("Before the minimum $1,961 To reach our $2,500 minimum $539") &&
      (await totalOf(page, "line-total")) === "Total $2,500" &&
      (await totalOf(page, "hero-total")) === "$2,500" &&
      note === "That's under our $2,500 minimum, so this option comes to $2,500. Need a repair or something smaller? Call or text us and we'll see what we can do." &&
      true,
    `${minLines} | ${note}`,
  );
  check(
    "Front only shows its own mockup beside the options, with no caption",
    (await pictureOwn(page)) === "true" && (await pictureSrc(page)) !== mainSrc && (await page.getByTestId("option-mockup-caption").count()) === 0,
  );
  check("prices, footage and discounts can't be changed: the rows are the only choice", (await page.locator("input:not([type=radio]), textarea, select").count()) === 0);

  // Round 13: See it on your house, and the offer Keenan hides.
  {
    const seeIt = page.getByTestId("see-it");
    const looks = await seeIt.getByTestId("see-it-look").allInnerTexts();
    const chips = await seeIt.getByTestId("see-it-option").evaluateAll((els) => els.map((el) => [el.getAttribute("data-offer"), el.getAttribute("aria-pressed")]));
    check(
      "See it on your house: one picture, the house's scenes by name as Looks, and the shown offers as Options, biggest first, the one on screen pressed",
      flat(await seeIt.locator("h2").innerText()) === "See it on your house" &&
        looks.join() === "Christmas" &&
        chips.map(([id]) => id).join() === "full,main,front" &&
        chips.filter(([, on]) => on === "true").map(([id]) => id).join() === "front",
      JSON.stringify({ looks, chips }),
    );
    const html = await page.content();
    check(
      "the offer Keenan hides shows nowhere on the page: not in the rows, not under the picture, not by name, and neither does its picture",
      (await page.getByTestId("option-row").count()) === 3 && !html.includes("Pocket") && !html.includes("pocket") && !html.includes(pocketMockupPath.split("/").pop()),
    );
    await seeIt.getByTestId("see-it-look").first().click();
    // The look is a new picture: give it a moment to arrive.
    for (let i = 0; i < 40; i += 1) {
      if (await page.getByTestId("option-mockup").evaluate((img) => img.complete && img.naturalWidth > 0).catch(() => false)) break;
      await page.waitForTimeout(250);
    }
    const lookSrc = await pictureSrc(page);
    check(
      "tapping a look shows the house in that look, loaded, and the price below stays on their option",
      (await page.getByTestId("option-picture").getAttribute("data-kind")) === "look" &&
        lookSrc !== mainSrc &&
        (await page.getByTestId("option-mockup").evaluate((img) => img.complete && img.naturalWidth > 0).catch(() => false)) &&
        (await seeIt.getByTestId("see-it-look").first().getAttribute("aria-pressed")) === "true" &&
        (await optionRows(page)).find((row) => row.selected)?.offer === "front" &&
        (await totalOf(page, "hero-total")) === "$2,500",
      `kind ${await page.getByTestId("option-picture").getAttribute("data-kind")}`,
    );
    await page.screenshot({ path: `${out}/ql-phone-see-it-look.png`, fullPage: true });
    await seeIt.locator('[data-testid="see-it-option"][data-offer="full"]').click();
    await page.waitForTimeout(500);
    check(
      "tapping an option under the picture shows that option's picture (the Main for Full wrap) and picks it in the price below",
      (await page.getByTestId("option-picture").getAttribute("data-kind")) === "main" &&
        (await pictureSrc(page)) === mainSrc &&
        (await optionRows(page)).find((row) => row.selected)?.offer === "full" &&
        (await totalOf(page, "hero-total")) === "$4,959" &&
        (await seeIt.getByTestId("see-it-look").first().getAttribute("aria-pressed")) === "false",
    );
    await pickOption(page, "front");
    check(
      "picking an option in the price swaps the picture to that option's own, and presses its button under the picture",
      (await page.getByTestId("option-picture").getAttribute("data-kind")) === "own" &&
        (await seeIt.locator('[data-testid="see-it-option"][data-offer="front"]').getAttribute("aria-pressed")) === "true",
    );
    await page.screenshot({ path: `${out}/ql-phone-see-it.png`, fullPage: true });
  }
  await page.screenshot({ path: `${out}/ql-phone-front-only.png`, fullPage: true });
  await page.waitForTimeout(2000);
  const { data: chosen } = await admin.from("quote_links").select("selection, selection_offer").eq("id", link.data.id).single();
  check("the option they settle on is saved on their own link, by its id", chosen?.selection_offer === "front" && JSON.stringify(chosen?.selection) === "[0]", JSON.stringify(chosen));

  // The meeting's choice: the page opens on it (the service role stands in
  // for Keenan's iPad saving it), tagged, until they book something else.
  await admin.from("quotes").update({ meeting_offer: "main" }).eq("id", quote.data.id);
  await page.reload();
  await settle(page);
  rows = await optionRows(page);
  check(
    "with a choice made at the meeting and nothing booked, the page opens on it, tagged \"Your choice at the meeting\"",
    (await totalOf(page, "hero-option")) === "Main floor" &&
      rows.find((row) => row.selected)?.offer === "main" &&
      rows.filter((row) => row.tagged).map((row) => row.offer).join() === "main" &&
      flat(await page.getByTestId("option-meeting-tag").innerText()) === words("link_meeting_tag"),
    JSON.stringify(rows),
  );
  const tagFit = await page.evaluate(() => {
    const tag = document.querySelector('[data-testid="option-meeting-tag"]').getBoundingClientRect();
    const row = document.querySelector('[data-testid="option-meeting-tag"]').closest('[data-testid="option-row"]').getBoundingClientRect();
    const heights = [...document.querySelectorAll('[data-testid="option-row"]')].map((r) => Math.round(r.getBoundingClientRect().height));
    return { tagTop: Math.round(tag.top - row.top), tagBottom: Math.round(tag.bottom - row.top), heights };
  });
  check(
    "the meeting's tag sits on its card's top edge, so it adds no height: every card closed is still 160 px or less",
    tagFit.tagTop < 0 && tagFit.tagBottom > 0 && tagFit.heights.filter((h, at, all) => at !== all.indexOf(Math.max(...all))).every((h) => h <= 160),
    JSON.stringify(tagFit),
  );
  await page.screenshot({ path: `${out}/ql-phone-meeting-choice.png` });

  // The picture, full screen (round 17: with the looks along the bottom).
  await page.getByTestId("option-mockup").scrollIntoViewIfNeeded();
  await page.getByTestId("option-mockup").tap();
  const viewer = page.getByTestId("option-mockup-viewer");
  await viewer.waitFor({ timeout: 5000 }).catch(() => {});
  const viewerOpen = await viewer.isVisible().catch(() => false);
  const viewerLooks = await viewer.getByTestId("viewer-look").evaluateAll((els) => els.map((el) => `${el.textContent}${el.getAttribute("aria-pressed") === "true" ? "*" : ""}`)).catch(() => []);
  const viewerCaption = flat(await viewer.getByTestId("viewer-caption").innerText().catch(() => ""));
  await viewer.locator('[data-testid="viewer-look"][data-look="Christmas"]').tap().catch(() => {});
  await page.waitForTimeout(500);
  const stillOpen = await viewer.isVisible().catch(() => false);
  const pageLook = await page.getByTestId("option-picture").getAttribute("data-look").catch(() => null);
  await page.screenshot({ path: `${out}/ql-phone-mockup.png` });
  await viewer.getByRole("button", { name: "Close" }).click().catch(() => {});
  check(
    "a tap opens the picture full screen to zoom, with the picture on screen and each look along the bottom (Main floor leaves runs out, so the Main reads Your house, with the page's caption); a look tapped there swaps the picture without closing, the page follows, and Close brings them back",
    viewerOpen &&
      viewerLooks.join() === "Your house*,Christmas" &&
      viewerCaption === words("link_mockup_caption") &&
      stillOpen &&
      pageLook === "Christmas" &&
      !(await viewer.isVisible().catch(() => false)),
    JSON.stringify({ viewerLooks, viewerCaption, stillOpen, pageLook }),
  );

  // Book my install on Front only: it asks once, restating the choice,
  // before it books. A quick second tap lands where Yes appears; it must not book.
  await pickOption(page, "front");
  await page.getByRole("button", { name: "Book my install" }).click();
  const confirm = page.getByTestId("book-confirm");
  await confirm.getByRole("button", { name: "Yes, book my install" }).click({ timeout: 2000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const { data: afterDoubleTap } = await admin.from("quote_links").select("booked_at").eq("id", link.data.id).single();
  check(
    "a quick second tap on Book my install doesn't book: the confirm step is still open",
    afterDoubleTap?.booked_at === null && (await confirm.getByRole("button", { name: "Yes, book my install" }).isVisible()),
  );
  const confirmText = flat(await confirm.innerText().catch(() => ""));
  check(
    "Book my install asks first: Your choice, the total and nothing to sign or pay; with no day planned, Keenan sets the install date",
    (await page.getByTestId("confirm-option").innerText()).trim() === "Front only" &&
      (await page.getByTestId("confirm-total").innerText()).trim() === "$2,500" &&
      confirmText.includes("Your choice Front only") &&
      confirmText.includes("There's nothing to sign or pay today.") &&
      confirmText.includes("Keenan will be in touch to set your install date and go through the agreement.") &&
      (await confirm.getByRole("button", { name: "Back" }).count()) === 1,
    confirmText.slice(0, 200),
  );
  await page.screenshot({ path: `${out}/ql-phone-confirm.png` });
  const { data: notYet } = await admin.from("quote_links").select("booked_at").eq("id", link.data.id).single();
  check("nothing is booked until they say yes", notYet?.booked_at === null);
  await page.waitForTimeout(600);
  await confirm.getByRole("button", { name: "Yes, book my install" }).click();
  await page.getByTestId("quote-thanks").waitFor({ timeout: 20000 }).catch(() => {});
  const thanks = flat(await page.getByTestId("quote-thanks").innerText().catch(() => ""));
  check(
    "Book my install shows the thank-you: Keenan in touch within one business day, nothing to sign or pay, Your choice and its total",
    thanks.includes("Keenan will be in touch within one business day to set your install date and go through the agreement.") &&
      thanks.includes("There's nothing to sign or pay today.") &&
      (await page.getByTestId("thanks-option").innerText()).trim() === "Front only" &&
      (await page.getByTestId("thanks-total").innerText()).trim() === "$2,500",
    thanks.slice(0, 240),
  );
  await page.screenshot({ path: `${out}/ql-phone-thanks.png`, fullPage: true });
  const { data: booked } = await admin.from("quote_links").select("booked_at, booked_option, booked_offer, booked_selection").eq("id", link.data.id).single();
  const { data: requested } = await admin.from("lead_events").select("payload, actor_id").eq("lead_id", leadId).eq("type", "install_requested");
  const { data: quoteAfter } = await admin.from("quotes").select("status, accepted_at").eq("id", quote.data.id).single();
  const { data: earnings } = await admin.from("earnings").select("id").eq("lead_id", leadId);
  check(
    "Book my install records the option by its id (booked_offer) with its name and runs, on the timeline without a price, and the quote is not accepted",
    booked?.booked_offer === "front" &&
      booked?.booked_option === "Front only" &&
      JSON.stringify(booked?.booked_selection) === "[0]" &&
      requested?.length === 1 &&
      requested[0].payload?.option === "Front only" &&
      JSON.stringify(requested[0].payload?.runs) === JSON.stringify(["Front"]) &&
      // Round 19: and the lines' positions, so the lead page can name them.
      JSON.stringify(requested[0].payload?.positions) === "[0]" &&
      Object.keys(requested[0].payload ?? {}).length === 3 &&
      quoteAfter?.status === "draft" &&
      quoteAfter?.accepted_at === null &&
      (earnings ?? []).length === 0,
    JSON.stringify({ booked, requested, quoteAfter }),
  );
  // The server prices the booking from the stored quote and the offer id,
  // never from the browser: a made-up offer id books nothing.
  const anon = createClient(url, anonKey, noSession);
  const madeUp = await anon.rpc("quote_link_book_offer", { p_token: token, p_offer: "not-an-offer" });
  const { data: stillBooked } = await admin.from("quote_links").select("booked_offer").eq("id", link.data.id).single();
  check(
    "an offer that isn't on the quote books nothing",
    madeUp.data?.ok === false && madeUp.data?.state === "no_offer" && stillBooked?.booked_offer === "front",
    JSON.stringify(madeUp.data ?? madeUp.error?.message),
  );
  await page.reload();
  await settle(page);
  rows = await optionRows(page);
  check(
    "coming back, the page opens on what they booked (ahead of the meeting's choice, still tagged), says they asked to book, and the bar no longer offers it again",
    (await page.getByTestId("quote-booked-before").innerText().catch(() => "")).includes("you asked us to book your install: Front only.") &&
      rows.find((row) => row.selected)?.offer === "front" &&
      rows.find((row) => row.tagged)?.offer === "main" &&
      (await page.getByTestId("bar-requested").innerText()).includes("Install requested") &&
      (await page.getByRole("button", { name: "Book my install" }).count()) === 0,
    JSON.stringify(rows),
  );
  check(
    "round 19: once they've booked, the Christmas banner leaves the link (the tracker shows they're in)",
    (await page.getByTestId("quote-christmas").count()) === 0 && (await page.getByTestId("tracker").count()) === 1,
    bannerDue ? `the banner showed before booking (${bannerDue.state})` : "no banner was due before booking either",
  );
  await page.screenshot({ path: `${out}/ql-phone-return.png` });
  // Where you're at after booking (round 17): Choose your option is lit and
  // the site visit glows next. The service role stands in for Keenan's taps
  // on the lead's Outcome card (owner only): first a day, then Done.
  const afterBooking = await trackerOf(page);
  check(
    "after Book my install, Choose your option is lit and Site visit glows next",
    afterBooking.steps === "meeting:done choose:done visit:current install:later" && afterBooking.open === "visit",
    afterBooking.steps,
  );
  const visitDay = addDays(calgaryToday(), 4);
  const visitSet = await admin.from("lead_site_visits").upsert({ lead_id: leadId, visit_on: visitDay }, { onConflict: "lead_id" });
  if (visitSet.error) throw new Error(`site visit: ${visitSet.error.message}`);
  await page.reload();
  await settle(page);
  const visitPlanned = await trackerOf(page);
  const shortVisit = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(new Date(`${visitDay}T12:00:00Z`));
  check(
    "with a site visit day set on the lead, the link shows it under Site visit and in its words",
    visitPlanned.steps === "meeting:done choose:done visit:current install:later" &&
      visitPlanned.dates.includes(shortVisit) &&
      flat(visitPlanned.detail).includes(longDay(visitDay)),
    JSON.stringify({ dates: visitPlanned.dates, detail: visitPlanned.detail.slice(0, 80) }),
  );
  await admin.from("lead_site_visits").update({ done_at: new Date().toISOString() }).eq("lead_id", leadId);
  await page.reload();
  await settle(page);
  const visitDone = await trackerOf(page);
  check(
    "once Keenan marks the site visit Done, it is lit (its date no longer shown) and Install day glows next",
    visitDone.steps === "meeting:done choose:done visit:done install:current" && !visitDone.dates.includes(shortVisit) && visitDone.open === "install",
    visitDone.steps,
  );
  await page.screenshot({ path: `${out}/ql-phone-tracker-visit-done.png` });
  await customer.close();

  // ---------------------------------------------------------------- the customer at 430 (Keenan's own iPhone width)
  {
    const wide = await browser.newContext({ ...phone, viewport: { width: 430, height: 932 } });
    const widePage = await wide.newPage();
    await widePage.goto(quoteUrl);
    await settle(widePage);
    const wideFit = await widePage.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      rows: [...document.querySelectorAll('[data-testid="option-row"]')].map((row) => Math.round(row.getBoundingClientRect().height)),
    }));
    check(
      "at 430 wide: no sideways scroll, the same three cards, each 160 px or less",
      wideFit.width <= 430 && wideFit.rows.length === 3 && wideFit.rows.every((h) => h <= 160),
      JSON.stringify(wideFit),
    );
    await widePage.screenshot({ path: `${out}/ql-phone-430.png`, fullPage: true });
    await wide.close();
  }

  // ---------------------------------------------------------------- the areas quote (round 11), at 390
  {
    const areas = await browser.newContext(phone);
    const ap = await areas.newPage();
    page = ap;
    await ap.goto(areaUrl);
    await settle(ap);
    await ap.waitForTimeout(800);
    // A breakdown row as the page shows it, "label detail amount", while it
    // is on; null while it is off or not there at all (no waiting).
    const row = async (label) => {
      const el = ap.locator(`[data-testid="quote-lines"] [data-line="${label}"]`);
      return (await el.count()) === 1 && (await el.getAttribute("data-shown")) === "true" ? flat(await el.innerText()).trim() : null;
    };
    const areaRows = await optionRows(ap);
    await openLines(ap);
    check(
      "round 11: the areas quote opens on Full wrap, with the options biggest first and their totals: $4,188, $3,850 and $2,500 at the minimum",
      (await totalOf(ap, "hero-option")) === "Full wrap" &&
        (await totalOf(ap, "hero-total")) === "$4,188" &&
        JSON.stringify(areaRows.map((r) => [r.offer, r.total, r.selected])) ===
          JSON.stringify([
            ["full", "$4,188", true],
            ["nogable", "$3,850", false],
            ["front_lower", "$2,500", false],
          ]) &&
        (await ap.evaluate(() => document.documentElement.scrollWidth)) <= 390,
      JSON.stringify(areaRows),
    );
    check(
      "What's in Full wrap: Standard track with its feet (no one rate), each area named as the editor names it at its own rate (Front upper at Keenan's $28), the Shed at its flat price, the controller, and the automatic $200 upper roof access",
      (await trackRow(ap, "Standard track")) === "Standard track $3,488 134 ft" &&
        (await trackArea(ap, "Front lower")) === "Front lower 64 ft at $24 a foot $1,536" &&
        (await trackArea(ap, "Front lower gable")) === "Front lower gable 12 ft at $24 a foot $288" &&
        (await trackArea(ap, "Front upper")) === "Front upper 38 ft at $28 a foot $1,064" &&
        (await trackArea(ap, "Shed")) === "Shed 20 ft, flat price $600" &&
        (await row(words("controller_label"))) === `${words("controller_label")} ${words("controller_detail")} $500` &&
        (await row("Upper roof access")) === "Upper roof access For work up high: $200, or $400 with an upper gable $200" &&
        !(await lineShown(ap, "To reach our $2,500 minimum")) &&
        (await totalOf(ap, "line-total")) === "Total $4,188",
      `${await trackRow(ap, "Standard track")} | ${JSON.stringify(await trackAreas(ap))} | ${await row("Upper roof access")} | ${await totalOf(ap, "line-total")}`,
    );
    await ap.screenshot({ path: `${out}/ql-phone-areas-full-wrap.png`, fullPage: true });
    await pickOption(ap, "front_lower");
    check(
      "Front lower only: its two areas, no Shed, upper access typed 0 so no line at all, and $2,324 lifted to the $2,500 minimum",
      (await trackRow(ap, "Standard track")) === "Standard track $1,824 76 ft at $24 a foot" &&
        (await trackArea(ap, "Front lower")) === "Front lower 64 ft $1,536" &&
        (await trackArea(ap, "Front lower gable")) === "Front lower gable 12 ft $288" &&
        (await trackArea(ap, "Front upper")) === null &&
        (await trackArea(ap, "Shed")) === null &&
        !(await lineShown(ap, "Upper roof access")) &&
        flat(await ap.getByTestId("quote-lines").innerText()).includes("Before the minimum $2,324 To reach our $2,500 minimum $176") &&
        (await totalOf(ap, "line-total")) === "Total $2,500" &&
        (await totalOf(ap, "hero-total")) === "$2,500",
      `${await trackRow(ap, "Standard track")} | ${JSON.stringify(await trackAreas(ap))} | ${await totalOf(ap, "line-total")}`,
    );
    await ap.screenshot({ path: `${out}/ql-phone-areas-front-lower.png`, fullPage: true });
    await pickOption(ap, "nogable");
    check(
      "Front, no gable: Front lower and Front upper, the Shed back, and Upper roof access at the typed $150 with no detail; $3,850",
      (await trackArea(ap, "Front lower")) === "Front lower 64 ft at $24 a foot $1,536" &&
        (await trackArea(ap, "Front upper")) === "Front upper 38 ft at $28 a foot $1,064" &&
        (await trackArea(ap, "Front lower gable")) === null &&
        (await trackArea(ap, "Shed")) === "Shed 20 ft, flat price $600" &&
        (await row("Upper roof access")) === "Upper roof access $150" &&
        (await totalOf(ap, "line-total")) === "Total $3,850" &&
        (await totalOf(ap, "hero-total")) === "$3,850",
      `${JSON.stringify(await trackAreas(ap))} | ${await row("Upper roof access")} | ${await totalOf(ap, "line-total")}`,
    );
    await ap.screenshot({ path: `${out}/ql-phone-areas-no-gable.png`, fullPage: true });
    check("nothing internal on the areas page either", !flat(await ap.locator("body").innerText()).includes("INTERNAL"));
    await areas.close();
  }

  // ---------------------------------------------------------------- Keenan
  const { data: viewsBefore } = await admin.from("quote_links").select("view_count").eq("id", link.data.id).single();
  const views = viewsBefore?.view_count ?? 0;
  const ownerContext = await browser.newContext(ipad);
  ownerSession = await openOwnerSession({ url, anonKey, admin, base, context: ownerContext });
  const owner = await ownerContext.newPage();
  await owner.goto(`${base}/app/leads/${leadId}`);
  await settle(owner);
  const card = owner.getByTestId("quote-card");
  const cardText = (await card.innerText().catch(() => "")).replace(/\s+/g, " ");
  check(
    "the lead's Customer's link card leads with the booking (the option by name, priced from the stored quote), then opens, last visit and the price-held date in the Quote card's style; no single quoted total",
    cardText.trim().startsWith("Customer's link") &&
      (await card.getByTestId("quote-card-booked").innerText().catch(() => "")).includes(`${TEST_LEAD} asked to book Front only, $2,500.`) &&
      !cardText.includes("Quoted total") &&
      cardText.includes(`Price held until ${fullDate(validUntil)}.`) &&
      cardText.includes(`Opened ${views} times, last`) &&
      !cardText.includes(".."),
    cardText.slice(0, 300),
  );
  check(
    "Keenan's quote editor card sums up every option a customer sees, biggest first, counts the one he hides (round 13) without a price, and the price-held date",
    flat(await owner.getByTestId("quote-summary-line").innerText().catch(() => "")) ===
      `Full wrap $4,959, Main floor $2,633, Front only $2,500. 1 hidden from the customer. Price held until ${fullDate(validUntil)}.`,
    flat(await owner.getByTestId("quote-summary-line").innerText().catch(() => "no summary")),
  );
  const previewHref = await card.getByRole("link", { name: "Preview" }).getAttribute("href").catch(() => "");
  check("Preview opens the app's own copy of the link", previewHref === quoteUrl, previewHref ?? "");
  await card.getByRole("button", { name: "Send quote link" }).click();
  const sheet = owner.getByTestId("send-quote-link");
  await sheet.getByRole("textbox").waitFor({ timeout: 15000 }).catch(() => {});
  const message = await sheet.getByRole("textbox").inputValue().catch(() => "");
  check(
    "Send quote link: the same link and an editable text, nothing sent",
    message.includes(`Hi ${TEST_LEAD}, here's your Vesper quote:`) && message.includes(`/q/${token}`) && message.includes(`Your price is held until ${longDay(validUntil)}.`) && !message.includes("—"),
    message.replace(/\s+/g, " ").slice(0, 200),
  );
  await owner.screenshot({ path: `${out}/ql-ipad-send-sheet.png` });
  await sheet.getByRole("button", { name: "Done" }).click();
  const timeline = (await owner.getByRole("list", { name: "Timeline" }).innerText()).replace(/\s+/g, " ");
  check(
    "the timeline: opened and Book my install, by the customer, never with a price",
    timeline.includes("Opened the quote link.") && timeline.includes("Tapped Book my install: Front only.") && !/\$\d/.test(timeline),
    timeline.slice(0, 300),
  );
  await owner.screenshot({ path: `${out}/ql-ipad-lead.png`, fullPage: true });

  // Keenan's own preview counts nothing and books nothing.
  const preview = await ownerContext.newPage();
  await preview.goto(quoteUrl);
  await settle(preview);
  await preview.waitForTimeout(1000);
  // It opens at the booked choice; another option offers an update.
  const previewOpened = (await optionRows(preview)).find((row) => row.selected)?.offer;
  await pickOption(preview, "main");
  await preview.getByRole("button", { name: "Update my choice" }).click();
  await preview.waitForTimeout(600);
  await preview.getByTestId("book-confirm").getByRole("button", { name: "Yes, update it" }).click();
  await preview.getByTestId("thanks-preview").waitFor({ timeout: 20000 }).catch(() => {});
  const previewNote = await preview.getByTestId("thanks-preview").isVisible().catch(() => false);
  await preview.waitForTimeout(1500);
  const { data: afterPreview } = await admin.from("quote_links").select("view_count, booked_option, booked_offer, selection_offer").eq("id", link.data.id).single();
  check(
    "Keenan's signed-in visit isn't counted, opens on what they booked, and his Book my install and his tap on a row are a preview",
    previewNote &&
      previewOpened === "front" &&
      afterPreview?.view_count === views &&
      afterPreview?.booked_option === "Front only" &&
      afterPreview?.booked_offer === "front" &&
      afterPreview?.selection_offer === "front",
    JSON.stringify({ previewOpened, ...afterPreview }),
  );
  await preview.close();
  await ownerSession.close();
  ownerSession = null;
  await ownerContext.close();
  check("nothing of Keenan's changed", before === (await ownerFootprint(ownerId)));

  // ---------------------------------------------------------------- the setter
  const setterContext = await browser.newContext(phone);
  const setterPage = await setterContext.newPage();
  await signIn(setterPage, setter);
  await setterPage.goto(`${base}/app/leads/${leadId}`);
  await settle(setterPage);
  const setterHtml = await setterPage.content();
  check("a setter never sees the Quote card or the link", (await setterPage.getByTestId("quote-card").count()) === 0 && !setterHtml.includes(token));
  await setterContext.close();

  // ---------------------------------------------------------------- reduce motion
  const calm = await browser.newContext({ ...phone, reducedMotion: "reduce" });
  const calmPage = await calm.newPage();
  await calmPage.goto(quoteUrl);
  await settle(calmPage);
  await pickOption(calmPage, "full");
  await openLines(calmPage);
  const calmMotion = await calmPage.evaluate(() => ({
    row: getComputedStyle(document.querySelector('[data-testid="quote-lines"] .quote-row')).transitionProperty,
  }));
  check(
    "with reduce motion on, the total is the new option's at once and no line slides",
    (await totalOf(calmPage, "hero-total")) === "$4,959" && !/grid-template-rows/.test(calmMotion.row),
    JSON.stringify(calmMotion),
  );
  await calm.close();

  // ---------------------------------------------------------------- after the price hold
  // With an install day picked at the meeting too: What happens next shows
  // it, so the confirm step and the thank-you say Keenan confirms that day.
  // Round 23: a planned day is the lead's own install day, on a day Keenan
  // opened; the run opens two of its own.
  installDays = await openFreeDays(admin, calgaryToday(), { from: 10, to: 45, count: 2 });
  await admin.from("quotes").update({ valid_until: addDays(calgaryToday(), -1), meeting_install_on: installDays[0] }).eq("id", quote.data.id);
  const planned = await admin.from("leads").update({ install_on: installDays[0] }).eq("id", leadId);
  if (planned.error) throw new Error(`planned day: ${planned.error.message}`);
  const later = await browser.newContext(phone);
  const laterPage = await later.newPage();
  await laterPage.goto(quoteUrl);
  await settle(laterPage);
  const held = flat(await laterPage.getByTestId("quote-price-hold").innerText().catch(() => "")).trim();
  await pickOption(laterPage, "main");
  await laterPage.getByRole("button", { name: "Update my choice" }).click();
  const laterConfirm = flat(await laterPage.getByTestId("book-confirm").innerText().catch(() => ""));
  await laterPage.waitForTimeout(600);
  await laterPage.getByTestId("book-confirm").getByRole("button", { name: "Yes, update it" }).click();
  await laterPage.getByTestId("quote-thanks").waitFor({ timeout: 20000 }).catch(() => {});
  const laterThanks = flat(await laterPage.getByTestId("quote-thanks").innerText().catch(() => ""));
  check(
    "with an install day planned, the confirm step and the thank-you say Keenan will be in touch to confirm it, not to set one",
    laterConfirm.includes("Keenan will be in touch to confirm your install day and go through the agreement.") &&
      laterThanks.includes("Keenan will be in touch within one business day to confirm your install day and go through the agreement.") &&
      !`${laterConfirm} ${laterThanks}`.includes("set your install date"),
    `${laterConfirm.slice(0, 200)} | ${laterThanks.slice(0, 200)}`,
  );
  const { data: rebooked } = await admin.from("quote_links").select("booked_option, booked_offer").eq("id", link.data.id).single();
  const passed = `Prices may have changed since ${fullDate(addDays(calgaryToday(), -1))}. We'll confirm before booking.`;
  check(
    "after the price-held-until date the link still works, says prices may have changed, and Book my install still goes through, by option",
    held === passed && laterConfirm.includes(passed) && rebooked?.booked_option === "Main floor" && rebooked?.booked_offer === "main",
    `${held} | ${JSON.stringify(rebooked)}`,
  );
  await laterPage.screenshot({ path: `${out}/ql-phone-held.png` });
  await later.close();

  // ---------------------------------------------------------------- accepted: only what was agreed
  // The service role stands in for Keenan's Accepted sheet (owner-only):
  // Main floor, with a planned install day.
  const { data: colourRow } = await admin.from("track_colours").select("id, name").eq("active", true).ilike("name", "white").limit(1).maybeSingle();
  const { data: anyColour } = await admin.from("track_colours").select("id, name").eq("active", true).order("sort_order").limit(1).single();
  const agreedColour = colourRow ?? anyColour;
  await admin.from("leads").update({ track_colour_id: agreedColour.id }).eq("id", leadId);
  const agreedDay = installDays[1];
  const accepted = await admin.rpc("quote_accept_offer", { p_quote: quote.data.id, p_offer: "main", p_install_on: agreedDay });
  if (accepted.error) throw new Error(`accept: ${accepted.error.message}`);
  const agreedContext = await browser.newContext(phone);
  const agreedPage = await agreedContext.newPage();
  await agreedPage.goto(quoteUrl);
  await settle(agreedPage);
  const agreedText = flat(await agreedPage.locator("body").innerText());
  // Round 23: the install day is the Your install day section (with Change
  // your day) rather than a line in the summary.
  const agreedDayShown =
    (await totalOf(agreedPage, "agreed-day")) === `Your install day: ${longDay(agreedDay)}` ||
    ((await agreedPage.getByTestId("agreed-day").count()) === 0 && (await totalOf(agreedPage, "install-day-yours")) === longDay(agreedDay));
  check(
    "after Keenan marks it accepted, the page shows only what was agreed: Your choice and its total, the colour, the install day and no payment until the install",
    (await agreedPage.getByTestId("quote-agreed").count()) === 1 &&
      (await totalOf(agreedPage, "agreed-choice")).includes("Main floor") &&
      (await totalOf(agreedPage, "agreed-total")) === "$2,633" &&
      (await totalOf(agreedPage, "agreed-colour")) === `Your track colour: ${agreedColour.name}` &&
      agreedDayShown &&
      agreedText.includes("No payment until your install is complete."),
    agreedText.slice(0, 300),
  );
  check(
    "no other option's price, no Your options, no Book my install and no status word; Call and Text stay",
    (await agreedPage.getByTestId("option-rows").count()) === 0 &&
      (await agreedPage.getByTestId("quote-options").count()) === 0 &&
      (await agreedPage.getByRole("button", { name: /Book my install|Update my choice/ }).count()) === 0 &&
      !agreedText.includes("$4,959") &&
      !/\b(accepted|sold|status)\b/i.test(agreedText) &&
      (await agreedPage.getByTestId("bar-call").count()) === 1 &&
      (await agreedPage.getByTestId("bar-text").count()) === 1,
  );
  const agreedTracker = await trackerOf(agreedPage);
  const shortAgreed = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(new Date(`${agreedDay}T12:00:00Z`));
  check(
    "round 17: the accepted page keeps Where you're at (the site visit done, Install day next with its date, no banner) and the house's Looks",
    agreedTracker.steps === "meeting:done choose:done visit:done install:current" &&
      agreedTracker.dates.includes(shortAgreed) &&
      (await agreedPage.getByTestId("quote-christmas").count()) === 0 &&
      (await agreedPage.getByTestId("see-it-look").allInnerTexts()).join() === "Christmas" &&
      (await agreedPage.getByTestId("see-it-options").count()) === 0,
    JSON.stringify(agreedTracker),
  );
  await agreedPage.screenshot({ path: `${out}/ql-phone-agreed.png`, fullPage: true });
  await agreedContext.close();

  // ---------------------------------------------------------------- round 24: the wrap-up page
  // Keenan marks the job Installed (the service role stands in for his
  // Outcome card): the same link becomes their wrap-up page, with the
  // invoice, how to pay, and Add more.
  const installedOn = calgaryToday();
  const installed = await admin.rpc("lead_mark_installed", { p_lead: leadId, p_on: installedOn });
  if (installed.error) throw new Error(`mark installed: ${installed.error.message}`);
  const { data: invoiceRow } = await admin.from("invoices").select("number, issued_on, paid_on").eq("lead_id", leadId).single();
  check(
    "marking the job Installed issues the next invoice number, dated the install day, once",
    /^VL-1\d{3,}$/.test(invoiceRow?.number ?? "") && invoiceRow?.number !== "VL-1001" && invoiceRow?.issued_on === installedOn && invoiceRow?.paid_on === null,
    JSON.stringify(invoiceRow),
  );
  const wrapContext = await browser.newContext(phone);
  const wrapPage = await wrapContext.newPage();
  await wrapPage.goto(quoteUrl);
  await settle(wrapPage);
  await wrapPage.getByTestId("quote-wrapup").waitFor({ timeout: 30000 });
  const wrapText = flat(await wrapPage.locator("body").innerText());
  const wrapTracker = await trackerOf(wrapPage);
  const wrapLong = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }).format(new Date(`${installedOn}T12:00:00Z`));
  check(
    "the wrap-up opens on Your install: two tabs, no Christmas banner, the tracker's four steps done, a thank-you with their name and their package",
    (await wrapPage.getByTestId("wrapup-tabs").count()) === 1 &&
      (await wrapPage.getByTestId("wrapup-tab-install").getAttribute("aria-selected")) === "true" &&
      (await wrapPage.getByTestId("quote-christmas").count()) === 0 &&
      wrapTracker.steps === "meeting:done choose:done visit:done install:done" &&
      wrapText.includes(`Thank you, ${TEST_LEAD}`) &&
      (await totalOf(wrapPage, "wrapup-package")).includes("Main floor") &&
      (await wrapPage.getByTestId("quote-agreed").count()) === 0 &&
      (await wrapPage.getByRole("button", { name: /Book my install/ }).count()) === 0,
    `${JSON.stringify(wrapTracker)} | ${wrapText.slice(0, 240)}`,
  );
  const wrapLines = await openLines(wrapPage).catch(() => null);
  check(
    "What was installed is the quote's breakdown and its total equals the accepted total; Amount due is the same, with the terms, the invoice number and its date",
    (await totalOf(wrapPage, "line-total")).endsWith("$2,633") &&
      (await totalOf(wrapPage, "wrapup-amount-due")) === "$2,633" &&
      (await wrapPage.getByTestId("wrapup-due").getAttribute("data-paid")) === "false" &&
      (await totalOf(wrapPage, "wrapup-terms")) === "Due on receipt" &&
      (await totalOf(wrapPage, "wrapup-invoice-number")) === `Invoice ${invoiceRow?.number}, ${wrapLong}` &&
      (await wrapPage.getByTestId("quote-lines").locator(".quote-row").count()) >= 2,
    `${await totalOf(wrapPage, "line-total")} | ${await totalOf(wrapPage, "wrapup-amount-due")} | ${await totalOf(wrapPage, "wrapup-invoice-number")} | ${wrapLines}`,
  );
  const payWays = await wrapPage.getByTestId("wrapup-pay-way").evaluateAll((items) => items.map((item) => `${item.getAttribute("data-way")}: ${item.innerText.replace(/\s+/g, " ").trim()}`));
  check(
    "How to pay lists e-Transfer with the invoice number, cheque and cash, and the warranty line names the install date",
    payWays.length === 3 &&
      payWays[0].startsWith("etransfer:") &&
      payWays[0].includes(`(${invoiceRow?.number})`) &&
      payWays[1].startsWith("cheque: Cheque Payable to") &&
      payWays[2].includes("Hand it to Keenan") &&
      (await totalOf(wrapPage, "wrapup-warranty-start")) === `Your 10-year warranty started on ${wrapLong}.`,
    JSON.stringify(payWays),
  );
  // The invoice PDF, fetched with the page's own cookies-free request.
  const downloadHref = await wrapPage.getByTestId("wrapup-download").getAttribute("href");
  const pdfResponse = await wrapPage.request.get(`${base}${downloadHref}`);
  const pdfBytes = await pdfResponse.body();
  check(
    "Download invoice is a PDF, one page, served privately",
    pdfResponse.status() === 200 &&
      (pdfResponse.headers()["content-type"] ?? "").startsWith("application/pdf") &&
      pdfBytes.subarray(0, 4).toString() === "%PDF" &&
      (pdfBytes.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length === 1 &&
      (pdfResponse.headers()["cache-control"] ?? "").includes("no-store") &&
      (pdfResponse.headers()["x-robots-tag"] ?? "").includes("noindex"),
    `${pdfResponse.status()} ${pdfResponse.headers()["content-type"]} ${pdfBytes.length} bytes`,
  );
  await writeFile(`${out}/ql-invoice.pdf`, pdfBytes);
  const wrapWidth = await wrapPage.evaluate(() => document.documentElement.scrollWidth);
  check("Your install never scrolls sideways on a phone", wrapWidth <= 390, `${wrapWidth}px`);
  await wrapPage.screenshot({ path: `${out}/ql-phone-wrapup.png`, fullPage: true });

  // Add more: the lines they didn't get (Main floor left out Front upper
  // and Garage), at today's price, ticked into a total, then asked about.
  await wrapPage.getByTestId("wrapup-tab-add").click();
  await wrapPage.getByTestId("add-on-lines").waitFor({ timeout: 10000 });
  const addOnNames = await wrapPage.getByTestId("add-on-name").allInnerTexts();
  const addOnPrices = await wrapPage.getByTestId("add-on-price").allInnerTexts();
  const { data: todays } = await admin.from("settings").select("price_per_ft").eq("id", 1).single();
  const perFt = Number(todays?.price_per_ft ?? 24);
  // Main floor covers Front and Garage; Front upper (52 ft) and Left gable (22 ft) are left.
  const expectedPrices = { "Front upper": `52 ft, $${(52 * perFt).toLocaleString("en-CA")}`, "Left gable": `22 ft, $${(22 * perFt).toLocaleString("en-CA")}` };
  check(
    "Add more lists each measured line they didn't get by its own name, with its feet and today's price, and nothing they bought",
    addOnNames.length === 2 &&
      addOnNames.every((name) => name in expectedPrices) &&
      addOnPrices.map((p) => p.replace(/\s+/g, " ").trim()).join("|") === addOnNames.map((name) => expectedPrices[name]).join("|") &&
      !addOnNames.includes("Front") &&
      (await wrapPage.getByTestId("add-on-ask").isDisabled()),
    `${JSON.stringify(addOnNames)} ${JSON.stringify(addOnPrices)}`,
  );
  await wrapPage.getByTestId("add-on-line").filter({ hasText: "Front upper" }).click();
  await wrapPage.waitForTimeout(200);
  const addOnTotalText = await totalOf(wrapPage, "add-on-total");
  const upperAccessShown = flat(await wrapPage.getByTestId("add-on-total-box").innerText()).includes("Upper roof access");
  const { data: fees } = await admin.from("settings").select("upper_access_fee").eq("id", 1).single();
  const expectedAddOn = 52 * perFt + Number(fees?.upper_access_fee ?? 0);
  check(
    "ticking an upper line shows the add-on total with upper access and no second controller",
    addOnTotalText.startsWith(`$${expectedAddOn.toLocaleString("en-CA")}`) &&
      upperAccessShown &&
      !flat(await wrapPage.getByTestId("add-on-total-box").innerText()).includes("controller") &&
      (await totalOf(wrapPage, "add-on-confirmed")) === "Prices are confirmed by Keenan before any work.",
    `${addOnTotalText} upper:${upperAccessShown}`,
  );
  await wrapPage.screenshot({ path: `${out}/ql-phone-add-more.png`, fullPage: true });
  await wrapPage.getByTestId("add-on-ask").click();
  await wrapPage.getByTestId("add-on-sent").waitFor({ timeout: 20000 });
  const { data: askedRows } = await admin.from("lead_events").select("payload, actor_id").eq("lead_id", leadId).eq("type", "add_on_asked");
  const { data: billAfter } = await admin.from("invoices").select("paid_on").eq("lead_id", leadId).single();
  const { data: quoteAfterAsk } = await admin.from("quotes").select("accepted_offer, status").eq("id", quote.data.id).single();
  check(
    "Ask Keenan about adding this records what they ticked on the timeline, with no actor, and changes neither the bill nor the quote",
    (await totalOf(wrapPage, "add-on-sent")) === "Sent. Keenan will be in touch." &&
      askedRows?.length === 1 &&
      askedRows[0].actor_id === null &&
      JSON.stringify(askedRows[0].payload?.positions) === "[1]" &&
      billAfter?.paid_on === null &&
      quoteAfterAsk?.status === "accepted" &&
      quoteAfterAsk?.accepted_offer === "main",
    JSON.stringify(askedRows),
  );
  const addWidth = await wrapPage.evaluate(() => document.documentElement.scrollWidth);
  check("Add more never scrolls sideways on a phone", addWidth <= 390, `${addWidth}px`);

  // Keenan marks it paid: the page and the PDF say so in place of the amount due and how to pay.
  const paid = await admin.rpc("invoice_mark_paid", { p_lead: leadId, p_on: installedOn, p_method: "etransfer", p_note: `Private ${stamp}` });
  if (paid.error || paid.data?.ok !== true) throw new Error(`mark paid: ${paid.error?.message ?? JSON.stringify(paid.data)}`);
  await wrapPage.reload();
  await settle(wrapPage);
  await wrapPage.getByTestId("quote-wrapup").waitFor({ timeout: 30000 });
  const paidText = flat(await wrapPage.locator("body").innerText());
  const paidPdf = await (await wrapPage.request.get(`${base}${downloadHref}`)).body();
  check(
    "once paid, the page says Paid in full on the date with no amount due, no how to pay and no note, and the PDF is still served",
    (await totalOf(wrapPage, "wrapup-paid")) === `Paid in full on ${wrapLong}. Thank you.` &&
      (await wrapPage.getByTestId("wrapup-amount-due").count()) === 0 &&
      (await wrapPage.getByTestId("wrapup-how-to-pay").count()) === 0 &&
      !paidText.includes(`Private ${stamp}`) &&
      paidPdf.subarray(0, 4).toString() === "%PDF",
    paidText.slice(0, 200),
  );
  await wrapContext.close();

  // ---------------------------------------------------------------- turned off, and the quote domain
  const turnedOff = await admin.rpc("revoke_quote_link", { p_lead_id: leadId });
  const after = await browser.newContext(phone);
  const closed = await after.newPage();
  await closed.goto(quoteUrl);
  await settle(closed);
  const closedText = flat(await closed.locator("body").innerText()).replace(/\u2011/g, "-");
  const closedHrefs = await closed.locator("a").evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? ""));
  check(
    "a link turned off is closed, with call and text, no name and no prices",
    turnedOff.data === true &&
      closedText.includes("This quote link is closed.") &&
      closedText.includes("Call or text Keenan for an up-to-date quote.") &&
      closedHrefs.includes("tel:+14038959915") &&
      closedHrefs.includes("sms:+14038959915") &&
      !closedText.includes(TEST_LEAD) &&
      !/\$\d/.test(closedText),
    closedText.slice(0, 160),
  );
  await closed.screenshot({ path: `${out}/ql-phone-closed.png` });
  await closed.goto(`${base}/q/${randomBytes(18).toString("base64url")}`);
  check("a made-up link shows the same closed screen", (await closed.locator("body").innerText()).includes("This quote link is closed."));
  await after.close();

  if (new URL(base).hostname === "localhost") {
    const appOnQuoteHost = await getAs("quote.vesperlighting.ca", "/login");
    const quoteOnQuoteHost = await getAs("quote.vesperlighting.ca", `/q/${token}`);
    const rootOnQuoteHost = await getAs("quote.vesperlighting.ca", "/");
    check(
      "on quote.vesperlighting.ca only quote pages answer",
      appOnQuoteHost.status === 404 && rootOnQuoteHost.status === 404 && quoteOnQuoteHost.status === 200,
      JSON.stringify({ appOnQuoteHost, rootOnQuoteHost, quoteOnQuoteHost }),
    );
  }
} catch (error) {
  results.push(`SCRIPT ERROR ${error?.message ?? String(error)}${page ? ` at ${page.url()}` : ""}`);
  if (page) await page.screenshot({ path: `${out}/ql-failure.png`, fullPage: true }).catch(() => {});
} finally {
  if (ownerSession) await ownerSession.close().catch(() => {});
  await closeOpenedDays(admin, installDays).catch(() => {});
  const stored = [mockupPath, frontMockupPath, sceneMockupPath, pocketMockupPath].filter(Boolean);
  if (stored.length > 0) await admin.storage.from(BUCKET).remove(stored).catch(() => {});
  if (setter.id) {
    const { data: owned } = await admin.from("leads").select("id").eq("created_by", setter.id);
    const ids = (owned ?? []).map((row) => row.id);
    if (ids.length > 0) {
      await admin.from("earnings").delete().in("lead_id", ids);
      await admin.from("invoices").delete().in("lead_id", ids);
      await admin.from("lead_site_visits").delete().in("lead_id", ids);
      await admin.from("lead_mockups").delete().in("lead_id", ids);
      await admin.from("quote_links").delete().in("lead_id", ids);
      await admin.from("quotes").delete().in("lead_id", ids);
    }
    await admin.from("earnings").delete().eq("profile_id", setter.id);
    await admin.from("push_subscriptions").delete().eq("profile_id", setter.id);
    await admin.from("leads").delete().eq("created_by", setter.id);
    await admin.auth.admin.deleteUser(setter.id);
    const { data: strays } = await admin.from("leads").select("id").eq("first_name", TEST_LEAD).like("address_line", `%${stamp}%`);
    const accounts = (await accountEmails()).filter((email) => email.startsWith("ql-live-"));
    check("the throwaway setter, the test lead, its quote, link and mockup are gone", accounts.length === 0 && (strays ?? []).length === 0, `${accounts.length} accounts, ${(strays ?? []).length} strays`);
  }
  await browser.close();
  console.log(results.join("\n"));
  console.log(`accounts remaining: ${JSON.stringify((await accountEmails()).filter((email) => !email.endsWith("@example.com")))}`);
  process.exit(results.some((line) => line.startsWith("FAIL") || line.startsWith("SCRIPT ERROR")) ? 1 : 0);
}
