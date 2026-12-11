import { z } from "zod";
import { POINT_ICONS, type PointIcon } from "@/lib/quote-link/view";
import type { Database } from "@/types/database";

// Settings form: validation, conversion between what the inputs hold and
// what the database stores, and the defaults shown when the form opens.
// Percentages are typed as percentages and stored as fractions. Money is
// rounded to the cent.

export type SettingsRow = Database["public"]["Tables"]["settings"]["Row"];
export type SettingsUpdate = Database["public"]["Tables"]["settings"]["Update"];

export const DAY_OPTIONS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 0, label: "Sun" },
] as const;

const blankToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const money = z.preprocess(
  blankToUndefined,
  z.coerce
    .number({ error: "must be a number" })
    .min(0, { error: "cannot be negative" })
    .max(99_999_999, { error: "is too large" })
    .transform((n) => Math.round(n * 100) / 100),
);

const percent = z.preprocess(
  blankToUndefined,
  z.coerce
    .number({ error: "must be a number" })
    .min(0, { error: "cannot be negative" })
    .max(99.99, { error: "must be under 100" })
    .transform((p) => Math.round(p * 100) / 10_000),
);

// A money field that may be left empty on purpose: empty means not set
// (null), and the app hides that line instead of showing a blank (M5).
const moneyOrUnset = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? null : value),
  z.union([
    z.null(),
    z.coerce
      .number({ error: "must be a number" })
      .min(0, { error: "cannot be negative" })
      .max(99_999_999, { error: "is too large" })
      .transform((n) => Math.round(n * 100) / 100),
  ]),
);

// A date field that may be left empty: empty means not set (null).
const dayOrUnset = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? null : value),
  z.union([z.null(), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "must be a date" })]),
);

// One line of the Christmas banner's words: spaces tidied, up to 300
// characters; left empty, that line is left off the banner.
const bannerLine = z
  .string()
  .transform((text) => text.replace(/\s+/g, " ").trim())
  .pipe(z.string().max(300, { error: "keep it under 300 characters" }));

const wholeNumber = (min: number, max: number) =>
  z.preprocess(
    blankToUndefined,
    z.coerce
      .number({ error: "must be a number" })
      .int({ error: "must be a whole number" })
      .min(min, { error: `must be at least ${min}` })
      .max(max, { error: `must be at most ${max}` }),
  );

const timeHHMM = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: "must be a time like 18:00" });

const lines = z
  .string()
  .transform((text) =>
    Array.from(
      new Set(
        text
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean),
      ),
    ),
  );

// Black Friday (Keenan, 2026-11-10): no deal, a percent off (more than 0,
// at most 90) or a dollar amount off (more than 0). The amount is only read
// with a deal; with none, both columns are cleared. Pure, so the form's
// check and the save use the same reading.
export const BLACK_FRIDAY_KINDS = ["none", "percent", "amount"] as const;
export type BlackFridayKindInput = (typeof BLACK_FRIDAY_KINDS)[number];

export function blackFridayFromForm(
  kind: BlackFridayKindInput,
  value: string,
): { ok: true; kind: "percent" | "amount" | null; value: number | null } | { ok: false; error: string } {
  if (kind === "none") return { ok: true, kind: null, value: null };
  const text = value.trim();
  if (text === "") return { ok: false, error: kind === "percent" ? "type the percent off" : "type the dollar amount off" };
  const number = Number(text);
  if (!Number.isFinite(number)) return { ok: false, error: "must be a number" };
  if (number <= 0) return { ok: false, error: "must be more than 0" };
  if (kind === "percent") {
    if (number > 90) return { ok: false, error: "can be at most 90%" };
    return { ok: true, kind, value: Math.round(number * 100) / 100 };
  }
  if (number > 99_999_999) return { ok: false, error: "is too large" };
  return { ok: true, kind, value: Math.round(number * 100) / 100 };
}

export const settingsFormSchema = z.object({
  price_per_ft: money,
  box_price: money,
  neighbour_discount: money,
  referral_credit: money,
  gst_enabled: z.boolean(),
  gst_rate_percent: percent,
  gst_number: z.string().trim().max(30, { error: "is too long" }),
  booking_pay: money,
  commission_rate_percent: percent,
  warranty_text: z.string().trim().min(1, { error: "cannot be empty" }),
  meeting_days: z
    .array(z.coerce.number().int().min(0).max(6))
    .min(1, { error: "pick at least one day" })
    .transform((days) => Array.from(new Set(days)).sort((a, b) => a - b)),
  meeting_start: timeHHMM,
  meeting_slot_minutes: wholeNumber(15, 180),
  meeting_slot_count: wholeNumber(1, 12),
  booking_cutoff_minutes: wholeNumber(0, 240),
  hold_minutes: wholeNumber(1, 30),
  booking_window_days: wholeNumber(1, 60),
  distance_warning_km: z.preprocess(
    blankToUndefined,
    z.coerce
      .number({ error: "must be a number" })
      .min(0, { error: "cannot be negative" })
      .max(9999, { error: "is too large" })
      .transform((n) => Math.round(n * 10) / 10),
  ),
  lost_reasons: lines.pipe(
    z.array(z.string()).min(1, { error: "add at least one reason" }),
  ),
  not_qualified_reasons: lines.pipe(
    z.array(z.string().max(200, { error: "keep each reason under 200 characters" })).min(1, { error: "add at least one reason" }),
  ),
  // The booking sheet's step notes (M3.5); the old door_guide column stays,
  // unused, and is no longer edited here.
  step_note_at_door: z
    .string()
    .transform((text) => text.replace(/\r\n?/g, "\n").trim())
    .pipe(
      z
        .string()
        .min(1, { error: "cannot be empty" })
        .max(2000, { error: "must be under 2,000 characters" }),
    ),
  step_note_after_door: z
    .string()
    .transform((text) => text.replace(/\r\n?/g, "\n").trim())
    .pipe(
      z
        .string()
        .min(1, { error: "cannot be empty" })
        .max(2000, { error: "must be under 2,000 characters" }),
    ),
  step_note_book: z
    .string()
    .transform((text) => text.replace(/\r\n?/g, "\n").trim())
    .pipe(
      z
        .string()
        .min(1, { error: "cannot be empty" })
        .max(2000, { error: "must be under 2,000 characters" }),
    ),
  // Round 7 (Keenan, 2026-11-08): the ready-made confirmation text.
  confirm_text: z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(
      z
        .string()
        .min(1, { error: "cannot be empty" })
        .max(400, { error: "must be under 400 characters" }),
    ),
  // Meeting mode (M5). Since 2026-11-04 the rush colour fee is a flat
  // amount a job (the per-foot column stays, unused), upper access has its
  // two amounts, and a quote's prices are held price_hold_days (the old
  // quote_valid_days column stays, unused).
  rush_colour_fee: moneyOrUnset,
  upper_access_fee: moneyOrUnset,
  upper_gable_access_fee: moneyOrUnset,
  // Track types (2026-11-11): Double and J track's price a foot. Blank: that
  // track can't be picked in the quote editor yet. Hat track is the price
  // per foot above.
  double_track_per_ft: moneyOrUnset,
  j_track_per_ft: moneyOrUnset,
  service_call_fee: moneyOrUnset,
  price_hold_days: wholeNumber(1, 365),
  // Round 23 (Keenan, 2026-11-17): installs a day unless a day has its own
  // number, and the earliest day a customer can pick, in days from today.
  install_jobs_per_day: wholeNumber(1, 20),
  install_lead_days_white: wholeNumber(0, 60),
  install_lead_days_colour: wholeNumber(0, 60),
  // Round 24 (Keenan, 2026-12-10): Payments, for the wrap-up page and the
  // invoice: where an e-Transfer goes, who a cheque is payable to, which ways
  // to pay are on, and the terms line.
  payment_etransfer_email: z
    .string()
    .trim()
    .pipe(z.union([z.literal(""), z.email({ error: "needs a real email address" })]))
    .pipe(z.string().max(120, { error: "must be under 120 characters" })),
  payment_cheque_payable_to: z.string().trim().max(80, { error: "must be under 80 characters" }),
  payment_etransfer_on: z.boolean(),
  payment_cheque_on: z.boolean(),
  payment_cash_on: z.boolean(),
  payment_terms: z.string().trim().min(1, { error: "is needed" }).max(80, { error: "must be under 80 characters" }),
  // The quote link (2026-11-02): the least a job can cost before GST.
  min_job_total: moneyOrUnset,
  faq_text: z
    .string()
    .transform((text) => text.replace(/\r\n?/g, "\n").trim())
    .pipe(z.string().max(8000, { error: "must be under 8,000 characters" })),
  presentation_pages: z
    .array(
      z.object({
        kind: z.enum(["what_vesper_is", "hidden_by_day", "whites_first", "install_day", "warranty", "gallery"]),
        title: z.string().trim().min(1, { error: "cannot be empty" }).max(80, { error: "is too long" }),
        body: z
          .string()
          .transform((text) => text.replace(/\r\n?/g, "\n").trim())
          .pipe(z.string().max(2000, { error: "must be under 2,000 characters" })),
      }),
    )
    .max(6),
  company_name: z.string().trim().min(1, { error: "cannot be empty" }),
  company_phone: z.string().trim().max(40, { error: "is too long" }),
  company_email: z.union([
    z.literal(""),
    z.email({ error: "must be an email address" }),
  ]),
  company_address: z.string().trim().max(200, { error: "is too long" }),
  // The customer quote page (2026-11-04): the Christmas banner and the six
  // product points under "What you're getting". Round 17 (2026-11-12): the
  // banner runs by three dates (Settings, Pricing) and its words are the
  // book-by line, a line for white track, one for a colour-matched track,
  // the note for no colour yet, and the line after the date.
  christmas_banner_on: z.boolean(),
  christmas_book_by_white: dayOrUnset,
  christmas_book_by_colour: dayOrUnset,
  christmas_season_end: dayOrUnset,
  christmas_banner_book_by: z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(
      z
        .string()
        .min(1, { error: "cannot be empty" })
        .max(120, { error: "keep it under 120 characters" })
        .refine((text) => text.includes("{date}"), { error: "needs {date} where the date goes" }),
    ),
  christmas_banner_white: bannerLine,
  christmas_banner_colour: bannerLine,
  christmas_banner_no_colour: bannerLine,
  christmas_banner_after: bannerLine,
  product_points: z
    .array(
      z.object({
        icon: z.enum(POINT_ICONS).catch("check"),
        text: z
          .string()
          .transform((text) => text.replace(/\s+/g, " ").trim())
          .pipe(z.string().max(160, { error: "keep each line under 160 characters" })),
      }),
    )
    // A blank line is left out.
    .transform((points) => points.filter((point) => point.text !== ""))
    .pipe(z.array(z.object({ icon: z.enum(POINT_ICONS), text: z.string() })).max(8)),
  black_friday_kind: z.enum(BLACK_FRIDAY_KINDS, { error: "pick None, Percent off or Dollars off" }),
  black_friday_value: z.string(),
}).superRefine((values, context) => {
  const deal = blackFridayFromForm(values.black_friday_kind, values.black_friday_value);
  if (!deal.ok) context.addIssue({ code: "custom", path: ["black_friday_value"], message: deal.error });
  // The banner needs the white date and the season's end to show; the
  // colour date falls back to the white one.
  if (values.christmas_banner_on) {
    if (values.christmas_book_by_white === null)
      context.addIssue({ code: "custom", path: ["christmas_book_by_white"], message: "needs a date while the Christmas banner is on" });
    if (values.christmas_season_end === null)
      context.addIssue({ code: "custom", path: ["christmas_season_end"], message: "needs a date while the Christmas banner is on" });
  }
  const end = values.christmas_season_end;
  for (const [field, day] of [
    ["christmas_book_by_white", values.christmas_book_by_white],
    ["christmas_book_by_colour", values.christmas_book_by_colour],
  ] as const) {
    if (end !== null && day !== null && day > end)
      context.addIssue({ code: "custom", path: [field], message: "must be on or before the end of the season" });
  }
});

// The number of product point rows the form offers.
export const POINT_ROWS = 6;

export type SettingsFormInput = z.input<typeof settingsFormSchema>;
export type SettingsFormValues = z.output<typeof settingsFormSchema>;
export type SettingsFormField = keyof SettingsFormInput;
export type SettingsFormErrors = Partial<Record<SettingsFormField, string>>;

export function parseSettingsForm(
  input: Record<string, unknown>,
):
  | { ok: true; values: SettingsFormValues }
  | { ok: false; errors: SettingsFormErrors } {
  const result = settingsFormSchema.safeParse(input);
  if (result.success) return { ok: true, values: result.data };
  const errors: SettingsFormErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0] as SettingsFormField | undefined;
    if (field && !errors[field]) errors[field] = issue.message;
  }
  return { ok: false, errors };
}

// FormData from the Settings form, as the schema expects it.
export function settingsFormDataToInput(
  formData: FormData,
): Record<string, unknown> {
  const text = (name: string) => String(formData.get(name) ?? "");
  return {
    price_per_ft: text("price_per_ft"),
    box_price: text("box_price"),
    neighbour_discount: text("neighbour_discount"),
    referral_credit: text("referral_credit"),
    gst_enabled: formData.get("gst_enabled") === "on",
    gst_rate_percent: text("gst_rate_percent"),
    gst_number: text("gst_number"),
    booking_pay: text("booking_pay"),
    commission_rate_percent: text("commission_rate_percent"),
    warranty_text: text("warranty_text"),
    meeting_days: formData.getAll("meeting_days").map(String),
    meeting_start: text("meeting_start"),
    meeting_slot_minutes: text("meeting_slot_minutes"),
    meeting_slot_count: text("meeting_slot_count"),
    booking_cutoff_minutes: text("booking_cutoff_minutes"),
    hold_minutes: text("hold_minutes"),
    booking_window_days: text("booking_window_days"),
    distance_warning_km: text("distance_warning_km"),
    lost_reasons: text("lost_reasons"),
    not_qualified_reasons: text("not_qualified_reasons"),
    step_note_at_door: text("step_note_at_door"),
    step_note_after_door: text("step_note_after_door"),
    step_note_book: text("step_note_book"),
    confirm_text: text("confirm_text"),
    company_name: text("company_name"),
    company_phone: text("company_phone"),
    company_email: text("company_email"),
    company_address: text("company_address"),
    christmas_banner_on: formData.get("christmas_banner_on") === "on",
    christmas_book_by_white: text("christmas_book_by_white"),
    christmas_book_by_colour: text("christmas_book_by_colour"),
    christmas_season_end: text("christmas_season_end"),
    christmas_banner_book_by: text("christmas_banner_book_by"),
    christmas_banner_white: text("christmas_banner_white"),
    christmas_banner_colour: text("christmas_banner_colour"),
    christmas_banner_no_colour: text("christmas_banner_no_colour"),
    christmas_banner_after: text("christmas_banner_after"),
    product_points: Array.from({ length: POINT_ROWS }, (_, at) => ({
      icon: text(`point_icon_${at}`),
      text: text(`point_text_${at}`),
    })),
    rush_colour_fee: text("rush_colour_fee"),
    upper_access_fee: text("upper_access_fee"),
    upper_gable_access_fee: text("upper_gable_access_fee"),
    double_track_per_ft: text("double_track_per_ft"),
    j_track_per_ft: text("j_track_per_ft"),
    service_call_fee: text("service_call_fee"),
    price_hold_days: text("price_hold_days"),
    install_jobs_per_day: text("install_jobs_per_day"),
    install_lead_days_white: text("install_lead_days_white"),
    install_lead_days_colour: text("install_lead_days_colour"),
    payment_etransfer_email: text("payment_etransfer_email"),
    payment_cheque_payable_to: text("payment_cheque_payable_to"),
    payment_etransfer_on: formData.get("payment_etransfer_on") === "on",
    payment_cheque_on: formData.get("payment_cheque_on") === "on",
    payment_cash_on: formData.get("payment_cash_on") === "on",
    payment_terms: text("payment_terms"),
    min_job_total: text("min_job_total"),
    black_friday_kind: text("black_friday_kind") || "none",
    black_friday_value: text("black_friday_value"),
    faq_text: text("faq_text"),
    presentation_pages: formData.getAll("presentation_kind").map((kind) => ({
      kind: String(kind),
      title: text(`presentation_title_${String(kind)}`),
      body: text(`presentation_body_${String(kind)}`),
    })),
  };
}

// Validated form values, as the columns to write.
export function settingsUpdateFromValues(v: SettingsFormValues): SettingsUpdate {
  return {
    price_per_ft: v.price_per_ft,
    box_price: v.box_price,
    neighbour_discount: v.neighbour_discount,
    referral_credit: v.referral_credit,
    gst_enabled: v.gst_enabled,
    gst_rate: v.gst_rate_percent,
    gst_number: v.gst_number || null,
    booking_pay: v.booking_pay,
    commission_rate: v.commission_rate_percent,
    warranty_text: v.warranty_text,
    meeting_days: v.meeting_days,
    meeting_start: v.meeting_start,
    meeting_slot_minutes: v.meeting_slot_minutes,
    meeting_slot_count: v.meeting_slot_count,
    booking_cutoff_minutes: v.booking_cutoff_minutes,
    hold_minutes: v.hold_minutes,
    booking_window_days: v.booking_window_days,
    distance_warning_km: v.distance_warning_km,
    lost_reasons: v.lost_reasons,
    not_qualified_reasons: v.not_qualified_reasons,
    step_note_at_door: v.step_note_at_door,
    step_note_after_door: v.step_note_after_door,
    step_note_book: v.step_note_book,
    confirm_text: v.confirm_text,
    company: {
      name: v.company_name,
      phone: v.company_phone,
      email: v.company_email,
      address: v.company_address,
    },
    christmas_banner_on: v.christmas_banner_on,
    christmas_book_by_white: v.christmas_book_by_white,
    christmas_book_by_colour: v.christmas_book_by_colour,
    christmas_season_end: v.christmas_season_end,
    christmas_banner_book_by: v.christmas_banner_book_by,
    christmas_banner_white: v.christmas_banner_white,
    christmas_banner_colour: v.christmas_banner_colour,
    christmas_banner_no_colour: v.christmas_banner_no_colour,
    christmas_banner_after: v.christmas_banner_after,
    product_points: v.product_points,
    rush_colour_fee: v.rush_colour_fee,
    upper_access_fee: v.upper_access_fee,
    upper_gable_access_fee: v.upper_gable_access_fee,
    double_track_per_ft: v.double_track_per_ft,
    j_track_per_ft: v.j_track_per_ft,
    service_call_fee: v.service_call_fee,
    price_hold_days: v.price_hold_days,
    install_jobs_per_day: v.install_jobs_per_day,
    install_lead_days_white: v.install_lead_days_white,
    install_lead_days_colour: v.install_lead_days_colour,
    payment_etransfer_email: v.payment_etransfer_email,
    payment_cheque_payable_to: v.payment_cheque_payable_to,
    // e-Transfer needs an address and a cheque needs a name: without one,
    // that way to pay is off whatever the switch says.
    payment_etransfer_on: v.payment_etransfer_on && v.payment_etransfer_email !== "",
    payment_cheque_on: v.payment_cheque_on && v.payment_cheque_payable_to !== "",
    payment_cash_on: v.payment_cash_on,
    payment_terms: v.payment_terms,
    min_job_total: v.min_job_total,
    ...blackFridayColumns(v.black_friday_kind, v.black_friday_value),
    faq_text: v.faq_text,
    // presentation titles and bodies merge over the stored image paths in
    // the action, which is the one place that reads the current jsonb.
  };
}

// The deal as its two columns; a value the schema already checked.
function blackFridayColumns(kind: BlackFridayKindInput, value: string): Pick<SettingsUpdate, "black_friday_kind" | "black_friday_value"> {
  const deal = blackFridayFromForm(kind, value);
  return deal.ok ? { black_friday_kind: deal.kind, black_friday_value: deal.value } : { black_friday_kind: null, black_friday_value: null };
}

export function fractionToPercentString(fraction: number): string {
  return String(Math.round(fraction * 10_000) / 100);
}

export type SettingsFormDefaults = {
  price_per_ft: string;
  box_price: string;
  neighbour_discount: string;
  referral_credit: string;
  gst_enabled: boolean;
  gst_rate_percent: string;
  gst_number: string;
  booking_pay: string;
  commission_rate_percent: string;
  warranty_text: string;
  meeting_days: number[];
  meeting_start: string;
  meeting_slot_minutes: string;
  meeting_slot_count: string;
  booking_cutoff_minutes: string;
  hold_minutes: string;
  booking_window_days: string;
  distance_warning_km: string;
  lost_reasons: string;
  not_qualified_reasons: string;
  step_note_at_door: string;
  step_note_after_door: string;
  step_note_book: string;
  confirm_text: string;
  company_name: string;
  company_phone: string;
  company_email: string;
  company_address: string;
  christmas_banner_on: boolean;
  christmas_book_by_white: string;
  christmas_book_by_colour: string;
  christmas_season_end: string;
  christmas_banner_book_by: string;
  christmas_banner_white: string;
  christmas_banner_colour: string;
  christmas_banner_no_colour: string;
  christmas_banner_after: string;
  // Always POINT_ROWS rows, blank ones included, for the form.
  product_points: { icon: PointIcon; text: string }[];
  rush_colour_fee: string;
  upper_access_fee: string;
  upper_gable_access_fee: string;
  double_track_per_ft: string;
  j_track_per_ft: string;
  service_call_fee: string;
  price_hold_days: string;
  install_jobs_per_day: string;
  install_lead_days_white: string;
  install_lead_days_colour: string;
  payment_etransfer_email: string;
  payment_cheque_payable_to: string;
  payment_etransfer_on: boolean;
  payment_cheque_on: boolean;
  payment_cash_on: boolean;
  payment_terms: string;
  min_job_total: string;
  black_friday_kind: BlackFridayKindInput;
  black_friday_value: string;
  faq_text: string;
};

// The stored row, as the strings the inputs start with.
export function settingsRowToFormDefaults(row: SettingsRow): SettingsFormDefaults {
  const company =
    row.company && typeof row.company === "object" && !Array.isArray(row.company)
      ? (row.company as Record<string, unknown>)
      : {};
  const companyField = (key: string) =>
    typeof company[key] === "string" ? (company[key] as string) : "";
  return {
    price_per_ft: row.price_per_ft.toFixed(2),
    box_price: row.box_price.toFixed(2),
    neighbour_discount: row.neighbour_discount.toFixed(2),
    referral_credit: row.referral_credit.toFixed(2),
    gst_enabled: row.gst_enabled,
    gst_rate_percent: fractionToPercentString(row.gst_rate),
    gst_number: row.gst_number ?? "",
    booking_pay: row.booking_pay.toFixed(2),
    commission_rate_percent: fractionToPercentString(row.commission_rate),
    warranty_text: row.warranty_text,
    meeting_days: row.meeting_days,
    meeting_start: row.meeting_start.slice(0, 5),
    meeting_slot_minutes: String(row.meeting_slot_minutes),
    meeting_slot_count: String(row.meeting_slot_count),
    booking_cutoff_minutes: String(row.booking_cutoff_minutes),
    hold_minutes: String(row.hold_minutes),
    booking_window_days: String(row.booking_window_days),
    distance_warning_km: String(row.distance_warning_km),
    lost_reasons: row.lost_reasons.join("\n"),
    not_qualified_reasons: row.not_qualified_reasons.join("\n"),
    step_note_at_door: row.step_note_at_door,
    step_note_after_door: row.step_note_after_door,
    step_note_book: row.step_note_book,
    confirm_text: row.confirm_text,
    company_name: companyField("name"),
    company_phone: companyField("phone"),
    company_email: companyField("email"),
    company_address: companyField("address"),
    christmas_banner_on: row.christmas_banner_on,
    christmas_book_by_white: row.christmas_book_by_white ?? "",
    christmas_book_by_colour: row.christmas_book_by_colour ?? "",
    christmas_season_end: row.christmas_season_end ?? "",
    christmas_banner_book_by: row.christmas_banner_book_by,
    christmas_banner_white: row.christmas_banner_white,
    christmas_banner_colour: row.christmas_banner_colour,
    christmas_banner_no_colour: row.christmas_banner_no_colour,
    christmas_banner_after: row.christmas_banner_after,
    product_points: pointRows(row.product_points),
    rush_colour_fee: row.rush_colour_fee === null ? "" : row.rush_colour_fee.toFixed(2),
    upper_access_fee: row.upper_access_fee === null ? "" : row.upper_access_fee.toFixed(2),
    upper_gable_access_fee: row.upper_gable_access_fee === null ? "" : row.upper_gable_access_fee.toFixed(2),
    double_track_per_ft: row.double_track_per_ft === null ? "" : row.double_track_per_ft.toFixed(2),
    j_track_per_ft: row.j_track_per_ft === null ? "" : row.j_track_per_ft.toFixed(2),
    service_call_fee: row.service_call_fee === null ? "" : row.service_call_fee.toFixed(2),
    price_hold_days: String(row.price_hold_days),
    install_jobs_per_day: String(row.install_jobs_per_day),
    install_lead_days_white: String(row.install_lead_days_white),
    install_lead_days_colour: String(row.install_lead_days_colour),
    payment_etransfer_email: row.payment_etransfer_email,
    payment_cheque_payable_to: row.payment_cheque_payable_to,
    payment_etransfer_on: row.payment_etransfer_on,
    payment_cheque_on: row.payment_cheque_on,
    payment_cash_on: row.payment_cash_on,
    payment_terms: row.payment_terms,
    min_job_total: row.min_job_total === null ? "" : row.min_job_total.toFixed(2),
    black_friday_kind: row.black_friday_kind === "percent" || row.black_friday_kind === "amount" ? row.black_friday_kind : "none",
    black_friday_value:
      row.black_friday_value === null || !(row.black_friday_kind === "percent" || row.black_friday_kind === "amount")
        ? ""
        : row.black_friday_kind === "amount"
          ? Number(row.black_friday_value).toFixed(2)
          : String(Number(row.black_friday_value)),
    faq_text: row.faq_text,
  };
}

// The stored product points as the form's rows: anything unreadable is
// skipped, an unknown icon becomes a tick, and blank rows fill up to
// POINT_ROWS.
function pointRows(value: unknown): { icon: PointIcon; text: string }[] {
  const rows = (Array.isArray(value) ? value : []).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const { icon, text } = item as { icon?: unknown; text?: unknown };
    if (typeof text !== "string" || text.trim() === "") return [];
    const known = (POINT_ICONS as readonly string[]).includes(String(icon)) ? (icon as PointIcon) : "check";
    return [{ icon: known, text: text.trim() }];
  });
  while (rows.length < POINT_ROWS) rows.push({ icon: "check", text: "" });
  return rows.slice(0, Math.max(POINT_ROWS, rows.length));
}
