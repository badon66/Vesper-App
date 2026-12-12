# Data model

Postgres on Supabase. Every table has RLS enabled. `id` columns are `uuid default gen_random_uuid()`. Every table has `created_at timestamptz default now()` and, where rows change, `updated_at` kept current by a trigger. Money is `numeric(10,2)`. Feet are integers. Times are `timestamptz` and the app displays them in Calgary time. Alberta has stayed on UTC-6 all year since November 1, 2026 ("Alberta Time", time zone data 2026c); the database's `America/Edmonton` already knows, and the app pins UTC-6 from that moment so phones with older time zone data show the same times.

## Enums

```
role:            owner | sales | crew          -- Postgres type is named user_role; the UI says Admin, Sales associate, Crew
lead_status:     new | follow_up | meeting_booked | met | quoted | sold | installed | lost
lead_source:     door | referral | neighbour_card | website | other | phone_call   -- phone_call added in round 6 (2026-11-07), for leads Keenan adds from a call
house_type:      bungalow | bi_level | two_storey | other
soffit_colour:   white | off_white | black | brown | other | not_sure    -- off_white and not_sure added 2026-11-01; black and brown stay but are unused (the app offers White, Off-white or cream, Other, Not sure)
photo_slot:      front | left_corner | right_corner | soffit | mockup | soffit_book | soffit_book_2   -- mockup added in M5: the customer's mockup image, one per lead, owner-uploaded; soffit_book and soffit_book_2 added 2026-11-09: the RAL colour book held up to the soffit (to its second colour when split)
christmas_lights_now: hires | diy | none | hires_and_diy   -- hires_and_diy added in round 6: both answers given together
roofline_areas:  front | front_and_sides | full_wrap | not_sure   -- no longer asked from round 6; kept with its saved answers
install_timing:  before_christmas | new_year | no_rush   -- no longer asked from round 6; kept with its saved answers
looked_into_before: got_quotes | thought_about_it | new_to_them | quotes_and_thought   -- added in M3.5; quotes_and_thought (both together) in round 6
meeting_status:  booked | confirmed | qualified | not_qualified | no_show | cancelled | moved   -- qualified and not_qualified both mean the meeting was held; moved means it was replaced by a meeting at another time; confirmed is unused for now
map_position_source: picked | device               -- picked from the address suggestions, or the phone's own position at the door
quote_status:    draft | presented | accepted | declined | expired | cancelled   -- take 1 writes drafts only; round 8 (2026-11-09) adds cancelled (a yes taken back later) and writes accepted, declined and cancelled through the outcome functions only
event_type:      created | note | status_change | call | text | meeting_booked | meeting_outcome | quote_created | quote_presented | quote_accepted | quote_declined | photo_added | edited | meeting_moved | meeting_cancelled | colour_confirmed | quote_link_created | quote_link_opened | quote_link_revoked | install_requested | quote_cancelled | quote_acceptance_undone | install_day_picked | install_day_changed | install_day_cleared   -- round 23 adds the three install_day events (payload: the day, the day before and who: customer, meeting, keenan or system; never a price); meeting_moved and meeting_cancelled added in M3; colour_confirmed added in M5 (the customer initialled the track colour; payload holds the initials and the colour by name, never a price); the four quote link events added 2026-11-02 (payloads hold the link id, or the option they picked in words and the run names, never a price); round 8 (2026-11-09) adds quote_cancelled and quote_acceptance_undone and writes quote_accepted and quote_declined (see `lead_events`)
run_level:       lower | upper
earning_type:    booking | commission
earning_status:  pending | paid | void
setter_read:     hot | warm | just_curious                              -- round 3 (2026-11-05): the setter's read, optional
hot_button:      no_ladders | up_for_christmas | curb_appeal | safety_security | not_sure   -- round 3: what would make them say yes, optional
confirm_by:      call | text                                            -- round 3: how to confirm the meeting, optional; no longer asked from round 6 (Keenan confirms)
```

## Tables

### profiles
One row per user, keyed to `auth.users.id`. Created by a trigger when Supabase Auth creates the user. The trigger gives `owner` to info@vesperlighting.ca and `sales` to everyone else. A partial unique index allows at most one owner row, and a trigger refuses to demote or deactivate it. The People screen can never assign the owner role.
```
id uuid pk references auth.users
email text not null                             -- copied from auth.users by the trigger, kept in step on change
full_name text not null
phone text
role role not null default 'sales'
active boolean not null default true
hosts_meetings boolean not null default false   -- may run meetings; Keenan for now (M3). Set by the database, never from the app yet
created_at, updated_at
unique index on (true) where role = 'owner'     -- exactly one owner
```
A new login is created by the admin, who also sets every non-owner password: the app generates it (three common words and four digits), shows it once, and the admin texts it. Reset password from People generates a new one and ends that person's open sessions through `end_user_sessions(uuid)`, a SECURITY DEFINER function callable only by the service role that deletes the user's rows from `auth.sessions` and `auth.refresh_tokens`. Non-owners have no self-service password change or reset. The trigger reads the role from the auth user's `app_metadata` (only the service role can write it; users can edit their own `user_metadata`). The Auth server writes `app_metadata` in an update right after the insert, so the profile is created by the first of the insert or that update that carries a usable role. The owner is still decided by email. An account created with no role or an unknown role gets no profile row and therefore no access: no policy matches it, both public views return nothing to it, and the app signs it out with "not set up yet". A new role appears in People by adding it to the assignable list in code.

### profiles: the welcome (2026-11-03)
```
welcome_done_at timestamptz                       -- when the setter finished or skipped the first sign-in welcome; null shows it on Home
```
`finish_welcome()` stamps the caller's own row; `reset_welcome(profile_id)` (owner only) clears it, from People. Neither touches anything else on the profile.

### settings
Single row (id = 1). Owner only. Everything the business tunes without a deploy.
```
id int pk
price_per_ft numeric(10,2) not null default 23.00
box_price numeric(10,2) not null default 500.00
neighbour_discount numeric(10,2) not null default 150.00
referral_credit numeric(10,2) not null default 150.00
gst_rate numeric(5,4) not null default 0.0500
gst_enabled boolean not null default false
gst_number text                      -- printed on formal documents when GST is on
warranty_text text not null
presentation jsonb not null          -- M5: six pages in order, [{kind, title, body, image_paths[]}]; take 1 only, not read from round 7
deck jsonb not null                  -- round 7: the deck's words, {version, pages: {page: {headline, words, more_label, more_text}}, warranty_lines_up_front}
                                     -- round 9 added lines (the built pages' words, lib/deck.ts DECK_LINE_DEFAULTS). Round 17 (2026-11-12) added tracker_title, tracker_meeting_label, tracker_meeting,
                                     -- tracker_choose_label, tracker_choose_sign_label, tracker_choose, tracker_visit_label, tracker_visit, tracker_install_label, tracker_install and tracker_pay
                                     -- (Where you're at, on the link and the meeting's What happens next) and colour_season_included; it retired step_colour_label, step_colour_done,
                                     -- step_colour_todo, step_on_day_label, step_on_day, step_pay_label and link_colour_done: kept as stored, no longer in Settings, never checked on a save
light_looks jsonb not null           -- round 7: the light picker's looks in order, [{key, name, words, colours: [{hex, name}], block, active}], at most 6 active
                                     -- kinds: what_vesper_is | hidden_by_day | whites_first | install_day | warranty | gallery
                                     -- hidden_by_day image_paths = [day, night]; gallery holds many; other pages are text
                                     -- paths point into the 'presentation' bucket; a page with no content is skipped on the iPad
booking_pay numeric(10,2) not null default 20.00      -- flat pay per qualified booking
commission_rate numeric(5,4) not null default 0.0500  -- share of the lights and control boxes after discounts on the accepted quote (round 8, 2026-11-09)
rush_colour_fee_per_ft numeric(10,2)             -- M5: per foot; unused since 2026-11-04 (rush_colour_fee replaced it), kept per the additive rule
rush_colour_fee numeric(10,2)                    -- 2026-11-04: one flat amount a job ($350) for a non-stock colour powder coated this season; null = not set, the choice and its line are hidden. Copied onto each quote
                                                 -- round 17 (2026-11-12): no longer copied onto every quote; it fills in a quote's rush_fee only when Keenan switches Charge a rush fee on (null: the switch starts with an empty amount), and the this-season choice always shows
upper_access_fee numeric(10,2)                   -- 2026-11-04: added to a quote with upper runs and no upper gable ($200); null = no line. Copied onto each quote
upper_gable_access_fee numeric(10,2)             -- 2026-11-04: added instead when an upper gable is in the quote ($400); null = no line. Copied onto each quote
service_call_fee numeric(10,2)                   -- M5: warranty years 6 to 10 ($200 since 2026-11-04); null = not set, no amount shows
quote_valid_days int not null default 14         -- M5: unused since 2026-11-04 (price_hold_days replaced it); set to 90, and its 1..90 check was dropped on 2026-11-05 (Keenan approved)
price_hold_days int not null default 120         -- 2026-11-04: a new quote holds its prices until this many days out (1..365), shown to the customer as "Price held until"
christmas_banner_on boolean not null default true  -- 2026-11-04: the customer quote page's Christmas banner; it showed only from September 1 to November 30 (Calgary) while on (2026-11-05; it was to December 24); from round 17 it runs by the three dates below
christmas_banner_title text not null             -- its bold first line, "Want them up for Christmas?" (1..80 characters); retired in round 17: no longer edited or shown, still returned from September to November for a page from before
christmas_banner_text text not null              -- its words, "We install every day the weather allows. Book now to get on the schedule." (up to 300); retired in round 17, like the title
christmas_book_by_white date                     -- round 17 (Keenan, 2026-11-12), Settings, Pricing: book by this day to be lit up for Christmas, for white track (2026-12-15); needed while the banner is on
christmas_book_by_colour date                    -- round 17: the same for a colour-matched track, any colour but white (2026-12-08); empty reads the white date
christmas_season_end date                        -- round 17: the season's end (2026-12-24); needed while the banner is on; both book-by dates on or before it; from the day after, no banner
christmas_banner_book_by text not null           -- round 17, Settings, Customer quote page: "Book by {date} to be lit up for Christmas." (1..120 characters; Settings also requires {date})
christmas_banner_white text not null             -- round 17: the line under it for white track (up to 300; an empty line is left off the banner)
christmas_banner_colour text not null            -- round 17: the line under it for a colour-matched track (up to 300)
christmas_banner_no_colour text not null         -- round 17: the note added while the lead has no track colour yet, which reads the white date (up to 300)
christmas_banner_after text not null             -- round 17: after their date, until the season ends; promises nothing (up to 300)
product_points jsonb not null                    -- 2026-11-04: [{icon, text}], up to 8 (the form offers 6), under "What you're getting" on the quote page; icon is one of lightbulb, house, zap, smartphone, plug, shield-check, paintbrush, sun, snowflake, wrench, clock, check
min_job_total numeric(10,2)                      -- quote link (2026-11-02): the least a job can cost before GST; null = no minimum. Copied onto each quote when it is saved
black_friday_kind text                           -- round 10 (2026-11-10): 'percent' or 'amount'; null = no deal, and meeting mode shows no Black Friday button
black_friday_value numeric(10,2)                 -- the deal: more than 0; a percent at most 90. Owner only (settings_public leaves both out)
faq_text text not null default ''                -- M5: the folder's FAQ (take 2); seeded as a draft
lost_reasons text[] not null default '{price, other company, not now, could not reach, other}'
door_guide text not null                        -- the M2.6 Door guide; unused since M3.5, kept per the additive rule
step_note_at_door text not null                 -- M3.5: the "?" note for the booking sheet's At the door step, owner edited; starts as in the product spec
step_note_after_door text not null              -- M3.5: the note for After the door
step_note_book text not null                    -- M3.5: the note for Book
confirm_text text not null default 'Hi {first_name}, it''s Keenan with Vesper Lighting. Just confirming {day} at {time}. See you then!'  -- round 7: the ready-made confirmation text on the prep list; 1 to 400 characters; {day} is tonight, tomorrow or the weekday; not in settings_public
not_qualified_reasons text[] not null default '{Not the homeowner, Decision maker missing, Didn''t want a price, Roofline we can''t do, Other}'   -- Other asks for text
meeting_days int[] not null default '{1,2,3,4,5,6}'   -- 0 = Sunday
meeting_start time not null default '18:00'
meeting_slot_minutes int not null default 45
meeting_slot_count int not null default 4
distance_warning_km numeric(5,1) not null default 10
booking_cutoff_minutes int not null default 30  -- setters can hold, book or move into a time until this long before it starts; the owner until it starts
hold_grace_minutes int not null default 2       -- unused since round 2 (2026-11-03); the hold timer below replaced the check-in grace period
hold_minutes int not null default 5             -- round 2: how long a hold lasts, and what Add 5 minutes adds; the timer is what frees a time
booking_window_days int not null default 14     -- bookings open tonight and this many evenings ahead
meeting_host_id uuid references profiles        -- who runs meetings booked from the app: Keenan; empty means the owner
company jsonb not null               -- name, phone, email, address for PDFs
updated_at
```

### install_days (round 23)

Keenan's install calendar (Keenan, 2026-11-17). A day with no row, or a row that isn't open, takes no installs.
```
day date primary key
open boolean not null default false
job_limit integer                               -- 1 to 20; null takes settings.install_jobs_per_day
updated_by uuid references profiles default auth.uid()
created_at, updated_at
```
Owner only: one policy each to read, add and change (round 22's pattern); nobody removes a row from the app. Settings adds `install_jobs_per_day` (1), `install_lead_days_white` (3) and `install_lead_days_colour` (7, also for a lead with no track colour yet).

Rules in the database:
- `leads_place_install_day` (before insert or update on `leads`, after `leads_guard` and `leads_owner_dates`, which decide who may set the day): a new or changed `install_on` must be an open day with room, checked under a lock per day (`pg_advisory_xact_lock`), so two people can never take a day's last spot; refused with hint `day_closed` or `day_full`. Lost or a deleted lead gives its day back (`install_on` cleared). While the quote outcome functions run (`vesper.quote_outcome` on), a day already picked stays when Accepted gives none and when Undo acceptance runs; going Lost (Declined, Cancelled) still gives it back.
- `install_days_guard`: an open day's own number can't go below what's booked on it (`below_booked`), under the same lock; closing a day never moves anyone.
- `leads_log_install_day` (after insert or update on `leads`) writes `install_day_picked` (`{day, by}`), `install_day_changed` (`{day, from, by}`) or `install_day_cleared` (`{by}`), with `by` one of customer, meeting, keenan or system; a day given back by Lost or a delete writes nothing of its own. The general `edited` entry no longer lists `install_on`.
- Helpers in the `private` schema (not served by the API): `install_day_limit(day)`, `install_day_taken(day, except lead)`, `install_track_kind(lead)` (white when the lead's listed colour's name starts with White; any other colour, a Custom code or none is colour) and `install_earliest(lead)`.
- `quote_link_install(token)`: anyone with a live link. `{state, ready, day, today, earliest, kind, change_until, can_change, days: [{day, full}]}`: ready once the link is booked (Book my install or a signing), the lead has a day, or the quote is accepted; the open days from the earliest for nine weeks; `full` leaves the lead's own day out of the count; `can_change` until 2 days before their day.
- `quote_link_pick_install_day(token, day)`: anyone with a live link, once ready; refuses `too_late` (inside 2 days of their day), `too_soon` (before the earliest), `day_closed`, `day_full`, `not_booked`; sets the lead's day as the customer and returns the name, lead id and the sealed push addresses of the person who made the link. Changes nothing else.
- `install_day_set(lead, day, by default 'keenan')`: Keenan only (or the service role for tests), as the caller (security invoker), so his own rights on `leads` apply; `by` 'meeting' or 'keenan' goes on the timeline. Null takes the day off.

### track_colours
Keenan's list of track colours, managed in Settings like the lost reasons. Rows are never deleted: a retired colour stays so old leads keep it, and only active colours can be chosen for a lead.
```
id uuid pk
name text not null                              -- unique among the list, case-insensitively
ral_code text references ral_classic_colours    -- optional
sort_order int not null                         -- the order Keenan sets
active boolean not null default true            -- false once retired
created_at, updated_at
```
Seeded with White, Off-white, Brown, Black and Grey, in that order.

### ral_classic_colours
The RAL Classic colours (the system in the RAL K7 colour book): code and English name, about 216 rows, seeded by a migration and read only. Used to check a Custom track colour and show its name.
```
code text pk                                    -- four digits, like 9010
name text not null                              -- like Pure white
```

### leads
```
id uuid pk
created_by uuid not null references profiles
assigned_to uuid references profiles          -- defaults to created_by
knock_session_id uuid references knock_sessions
status lead_status not null default 'new'
source lead_source not null default 'door'
first_name text not null
last_name text
phone text                                      -- E.164 normalized, Canada (+1) when no country code is typed, required before booking; read only through lead_contacts (contact privacy, 2026-11-04)
email text                                      -- read only through lead_contacts (contact privacy, 2026-11-04)
phone_saved boolean generated always as (phone is not null) stored  -- 2026-11-04: whether a number is saved, readable by anyone who reads the lead, so completeness and Before you book read right without the number
address_line text not null
city text not null default 'Calgary'
postal_code text
neighbourhood text                              -- from Places or typed
lat double precision
lng double precision
place_id text
position_source map_position_source             -- picked from the suggestions, or device: the phone's GPS at the door
position_accuracy_m numeric(6,1)                -- for device positions: how accurate the phone said it was, 50 m or better
house_type house_type
soffit_colour soffit_colour                     -- Find out: White, Off-white or cream, Other (with soffit_note), Not sure
soffit_note text
soffit_ral_code text references ral_classic_colours    -- 2026-11-09: the soffit's own RAL Classic code from the colour book (the first colour when split); optional
soffit_ral_code_2 text references ral_classic_colours  -- 2026-11-09: the split soffit's second colour's code; cleared by a trigger whenever soffit_colour_2 is empty
owns_home boolean                               -- Find out: Yes true, No false
wants_price boolean                             -- Find out: Yes true, Not yet false
christmas_lights_now christmas_lights_now       -- Find out: Hires someone, Does it themselves, None
areas_wanted roofline_areas                     -- Find out: Front only, Front and sides, Full wrap, Not sure
install_timing install_timing                   -- Find out: Before Christmas, New year, No rush
looked_into_before looked_into_before           -- Find out (M3.5): Got quotes, Thought about it, New to them
track_colour_initials text                       -- M5: the customer's initials confirming the track colour, owner-written only (same guard as the track colour)
track_colour_initialled_at timestamptz           -- M5: when they initialled it; every confirmation also writes a colour_confirmed event
track_colour_id uuid references track_colours   -- set by the owner only: one of the active colours
track_ral_code text references ral_classic_colours  -- set by the owner only: Custom, a RAL Classic code (needs powder coating)
est_feet int
notes text
both_decision_makers boolean                    -- round 2: the question "Everyone who decides will be there": Yes true, No false; booking copies it to meetings.everyone_deciding_present
not_collected text[] not null default '{}'      -- round 2: the questions marked Not collected (phone, owns_home, wants_price, both_decision_makers, christmas_lights_now, looked_into_before, areas_wanted, install_timing); an answered question is never in it (a trigger keeps them apart)
setter_read setter_read                         -- round 3 (2026-11-05): Hot, Warm or Just curious; optional, never counted; Keenan sees it on Meetings and Home; never in meeting mode or anything a customer sees
hot_buttons hot_button[] not null default '{}'  -- round 3: any that apply, or Not sure alone (checked: Not sure never beside another; at most four); optional, never counted; shown with the read
confirm_by confirm_by                           -- round 3: call or text to confirm the meeting; optional
name_to_come boolean not null default false     -- 2026-11-10: booked with no name; first_name holds 'Name to come' until it's filled in (cleared by leads_to_come_tidy the moment first_name holds anything else); read grant to signed-in people
address_to_come boolean not null default false  -- 2026-11-10: booked with no address; address_line holds 'Address to come', lat and lng empty, until it's filled in (cleared the same way)
save_key uuid                                   -- 2026-11-04: made on the phone once per new lead (booking sheet, New lead) and sent with every try of its first save, so a retry finds this lead instead of making a copy; unique; empty on leads saved before it or by other paths
consent_text boolean not null default false     -- CASL: agreed to texts and emails
lost_reason text
lost_at timestamptz
follow_up_on date                               -- the day to come back; required while status is follow_up, cleared when it leaves
sold_at timestamptz
installed_at timestamptz                        -- round 8: the day Keenan marks the job Installed, at noon Calgary time
install_on date                                 -- round 8 (2026-11-09): the planned install day, asked when the quote is accepted; read grant to signed-in people; owner only to set. Round 23: the one spot a job holds on Keenan's calendar (install_days), set with a yes at the meeting, by the customer on their link (through a token function) or by Keenan; guarded by leads_place_install_day
created_at, updated_at
```
Indexes: `(assigned_to, status)`, `(status, created_at)`, `(lat, lng)`, `place_id`, `knock_session_id`, `(created_by, created_at)`, `follow_up_on` where status is `follow_up`, and a unique index on `save_key` where it is set.

Rules enforced in the database:
- `created_by` is always the signed-in user, and `assigned_to` defaults to it. A lead can only link to a knock session of the person who created it.
- A setter may change status only when both the old and new status are `new`, `follow_up` or `lost`. Setters can never change `created_by` or `assigned_to`. M3's booking sets `meeting_booked` inside a database function the guard trusts; the owner can set any status.
- `lost` requires `lost_reason`: from `settings.lost_reasons` when set by hand, or written by a quote's outcome (round 8): the reason's words for a declined quote ("price") and "cancelled, <reason>" for a cancelled sale ("cancelled, timing"), never the note. `lost_at`, `sold_at` and `installed_at` are stamped automatically, and reopening a lost lead clears `lost_at` and `lost_reason`.
- Round 8 (Keenan, 2026-11-09):
  - Only the owner sets `install_on`, `sold_at` and `installed_at`: a trigger (`leads_owner_dates`) refuses a signed-in non-owner's change to any of them, compared after `leads_guard` has stamped its own dates, so a setter's own New, Follow up and Lost moves still work.
  - Sold and Installed come from the quote's outcome: `quote_accept` sets Sold, `lead_mark_installed` sets Installed. The app no longer offers either in the owner's status menu.
  - A safety net (`leads_commission_sync`, after a status change) keeps the commission in step whatever path changes the status: leaving Sold or Installed for anything else voids every pending, unpaid commission of the lead ("The lead left Sold", `quote_id` cleared); becoming Installed makes pending commission payable; going from Installed back to Sold makes it not payable again.
- `follow_up` requires `follow_up_on`. Leaving `follow_up` clears it. A signed-in person cannot set a follow-up date earlier than today in Calgary; moving the date on a lead that stays in `follow_up` is an edit. The status change into `follow_up` records the date in its event payload, and a date change alone logs an `edited` event naming the field.
- `lat` and `lng` are both set or both empty, and `position_source` is set exactly when they are. A typed address with no map position is allowed to save; booking requires one. For a brand-new street Google doesn't have yet, the phone's own position at the door counts, stored as `device` with its accuracy, which must be 50 m or better and inside the Calgary area. A position saved without a source is taken as picked.
- `phone` is stored in E.164 or not at all.
- Round 3 (2026-11-05): `setter_read`, `hot_buttons` and `confirm_by` have their own read grants, like every column but the phone and email, and edits to them are logged as `edited` events by field name. Writes follow the row policies, as for the other answers.
- Contact privacy (Keenan, 2026-11-04): signed-in people read `leads` column by column, every column except `phone` and `email`, so a query that names either one, or asks for `*`, is refused. Setters still write the phone and email of their own leads. The phone and email come from the view `lead_contacts` (`lead_id`, `phone`, `email`, `created_by`, `assigned_to`), which returns every lead's for Keenan and only their own leads' for a setter. Since round 22 the view runs as the person reading it (`security_invoker`, with a security barrier) and reads through `private.lead_contacts_visible()`, a function in a schema the API doesn't serve that holds the same rule, so its own filter applies before anything a caller adds; it also leaves out deleted leads for anyone but Keenan. A column added to `leads` later needs a read grant in its migration, or nobody but the service role can read it.
- At most one lead has a given `save_key` (the unique index), so two tries of the same first save can never both make a lead, even at the same instant. The app looks the key up before it inserts, and again when the insert hits the index; it hands a lead back only to the person who created it.
- The track colour is set by the owner only: a signed-in non-owner cannot set or change `track_colour_id` or `track_ral_code`. At most one of the two is set. A newly chosen `track_colour_id` must be an active colour; a lead keeps a colour that is later retired.
- Round 6 (Keenan, 2026-11-07):
  - `soffit_colour_2 soffit_colour` (nullable, read grant): a split soffit's second colour. A check allows it only beside a different first colour, never Not sure, and only with a `soffit_note` saying which is where.
  - `answer_notes jsonb not null default '{}'` (an object): a short note per required question, keyed `phone`, `owns_home`, `wants_price`, `both_decision_makers`, `christmas_lights_now`, `looked_into_before`, `soffit_colour`. No read grant: read only through `lead_notes`.
  - Notes are private to the lead's own setter and the owner. `notes` loses its read grant (migration `round6_notes_private`, applied once the app read notes only through the view). The view `lead_notes` (security barrier, read only) returns `lead_id, notes, answer_notes, created_by, assigned_to` for every lead to the owner and for their own leads (created or assigned) to a setter, like `lead_contacts`, and since round 22 reads the same way, through `private.lead_notes_visible()`, leaving out deleted leads for anyone but Keenan. The app applies the same rule again for View as (`lib/leads/notes.ts`).
  - `areas_wanted`, `install_timing` and `confirm_by` are no longer asked; the columns and their saved answers stay, and saves never write them. The questions counted for "N of 6 collected" are phone, owns home, wants a price, everyone who decides, Christmas lights now and looked into it before.
- Soffit colour code (Keenan, 2026-11-09; migration `soffit_colour_code`):
  - `soffit_ral_code` and `soffit_ral_code_2` (text, foreign keys to `ral_classic_colours(code)`, read grant to signed-in people): the soffit's own number from the RAL colour book, one per soffit colour. Optional everywhere: never needed to save or book, never in the six counted questions, never anything to do with pay. They follow the row policies like the other answers: the lead's own setter (created or assigned) and the owner write them, every signed-in member of the sales side reads them.
  - A trigger (`leads_soffit_code_tidy`, before insert or update of `soffit_colour_2` or `soffit_ral_code_2`) clears `soffit_ral_code_2` whenever `soffit_colour_2` is empty, so a second code only exists beside a second colour.
  - The `edited` event names `soffit_colour_2`, `soffit_ral_code` and `soffit_ral_code_2` when they change (field names only, never the code).
  - The photo of the colour book goes in the `soffit_book` slot (`soffit_book_2` for the second colour) under the existing lead photo rules: setters add them to their own leads from their own storage folder, the owner manages all, a new photo takes the slot and the old one stays as an extra, and `photo_added` records the slot.
  - Use for the track (owner only) is not a database feature: the app sets `track_colour_id` or `track_ral_code` through the existing owner-only track colour path, so the track colour guard is unchanged.
- Deleting a profile that still owns leads or knock sessions is refused; deactivate people instead.

### lead_mockups

Round 10 (Keenan, 2026-11-10). Keenan's mockups of a customer's house, as many as he likes, owner only (RLS select, insert and update for the owner; no setter, no View as; nothing anonymous). Files live in the `lead-photos` bucket under the owner's folder, like every photo.

```
id uuid primary key
lead_id uuid not null references leads   -- no cascade: a lead with mockups can't be removed until they are
storage_path text not null unique        -- same path rule as lead_photos
name text not null default ''            -- "Christmas", "Warm white", at most 40
is_main boolean                          -- lights on: Up once there all year, Your price's fallback, the link's hero
is_day boolean                           -- Hidden by day, with is_night
is_night boolean
is_scene boolean                         -- a button on the phone page; round 13: also a look on the customer's link, by its name
offer_ids text[]                         -- the quotes.offers ids this picture shows (Your price, the link's options); round 13: set only from the offer card's photo spot in the quote editor, one picture per offer
position integer
created_by uuid, created_at timestamptz
removed_at timestamptz                   -- taken off the lead page; rows are kept, never shown
```

One Main, one Day and one Night per lead among rows not removed (partial unique indexes). Each lead's old mockup (`lead_photos` slot `mockup`) was carried over as its Main; the old row stays and nothing reads it for the deck. The customer's link reads them through `quote_link_mockups(token)` (the Main and the offer pictures only, paths only), and `quote_mockup_signable` signs those paths for a live token.

Round 13 (Keenan, 2026-11-11): `quote_link_mockups(token)` returns `{path, main, scene, name, offers}` for the Main, the phone scenes (the only pictures whose name is sent) and the pictures of offers shown to the customer, with each picture's offers narrowed to the shown ones; `quote_mockup_signable` signs the same set for a live token. A hidden offer's picture, a Day or Night picture, a removed one and another house's are never listed or signed. `quote_for_customer`, `quote_link_select_offer` and `quote_link_book_offer` read `quote_offers_shown`; `quote_accept_offer` refuses a hidden offer (hint `hidden_offer`).

### lead_photos
```
id uuid pk
lead_id uuid not null references leads on delete cascade
storage_path text not null                      -- bucket 'lead-photos', private, signed URLs
slot photo_slot                                 -- Front, Left corner, Right corner or Soffit close-up; the mockup; the colour book (soffit_book, soffit_book_2); null for More photos; only the owner fills the mockup slot (guard `lead_photos_mockup_owner_only`, 2026-11-09)
caption text
created_by uuid references profiles
created_at
```

The Find out answers are null until answered, and none of them is required to save a lead. Changes to them are logged as `edited` events by field name, like other edits.

One photo per slot per lead (a partial unique index on `(lead_id, slot)`). A photo added to a slot that already has one takes the slot, and the earlier photo stays as an extra with its slot cleared, through a trigger, because only the owner deletes photos. The `photo_added` event records the slot in its payload.

### lead_events
Append only for everyone, the owner included: no updates, no deletes. The lead's timeline and the raw material for the dashboard. Database triggers write `created`, `status_change` (with from and to, plus the reason for `lost` or the date for `follow_up` in the payload), `edited` (with the names of the changed fields, never their values) and `photo_added`, with the signed-in user as actor. From M5 they also write `quote_created` when a quote is added (payload: the quote's id, never an amount) and `colour_confirmed` each time the customer's initials are recorded (payload: the initials and the colour by name at that moment). People write only `note` events by hand.

Round 8 (2026-11-09): the quote outcome functions write `quote_accepted` (`{quote_id, install_on}`), `quote_declined` (`{quote_id, reason}`), `quote_cancelled` (`{quote_id, reason, inside_window}`, whether the cancel came within 10 days of `accepted_at`) and `quote_acceptance_undone` (`{quote_id}`); Installed is logged by the `status_change` it makes. Every setter reads these, so a payload holds the quote id and fixed-list facts only: a reason from the five, inside the window or not, the planned install day. Never an amount, never a typed note. The timeline reads them as "Marked the quote accepted. Install planned for Fri, Nov 20.", "Marked the quote declined: price.", "Cancelled the sale: timing, inside the 10-day window." and "Undid the quote's acceptance." A change to the planned install day on its own is an `edited` event naming `install_on` ("Changed the planned install day."; review, 2026-11-10); a status change that sets or clears it in the same update doesn't add one.
```
id uuid pk
lead_id uuid not null references leads on delete cascade
actor_id uuid references profiles
type event_type not null
from_status lead_status
to_status lead_status
payload jsonb                                   -- note text, meeting id, quote id, etc.
-- Round 6: a `note` entry is read only by the owner and the lead's own setter (the select policy); every other entry by the whole sales side, as before.
created_at
```

### knock_sessions
```
id uuid pk
user_id uuid not null references profiles
neighbourhood text not null
started_at timestamptz not null default now()
ended_at timestamptz
doors_knocked int not null default 0
conversations int not null default 0
notes text
last_tap_at timestamptz                         -- round 4: the last counter tap
ended_automatically boolean not null default false   -- round 4: still open at midnight, ended itself
created_at, updated_at
```
One open session per person, enforced by a partial unique index. Counters change only through `bump_knock_session(session, doors, conversations)`, one atomic update that never goes below zero and records `last_tap_at`, so fast taps never lose counts. A session still open at midnight Calgary time ends itself (round 4, 2026-11-06): `ended_at` is its last tap, or its start with no taps, and `ended_automatically` is true. `end_open_knock_sessions()` (security definer; only the service role and the scheduled job can run it) does this for everyone, run by the `pg_cron` job `end-open-knock-sessions` every five minutes; `close_my_stale_knock_sessions()`, which Session and Start knocking run for the person, uses the same rule. Sessions open when this came in got `last_tap_at` from their last update. The neighbourhood keeps the spelling of the first session that used it: a trigger (`knock_sessions_neighbourhood_spelling`, security definer) tidies spaces and takes the earliest spelling that matches ignoring capitals, with an index on `lower(neighbourhood)`. Leads saved while a session is open link to it.

### day_schedules
One evening's own meeting times (M3.5), set by the owner from Schedule's pencil with "Just this day". An evening without one uses the template in `settings`. Changing or dropping one stamps the old row; rows are never erased.
```
id uuid pk
host_id uuid not null references profiles       -- whose evening it is: the meeting host
day date not null                               -- the Calgary date of the evening
meeting_start time not null
meeting_slot_minutes int not null               -- 15 to 120
meeting_slot_count int not null                 -- 1 to 12
created_by uuid not null references profiles
removed_at timestamptz                          -- set when the evening goes back to the usual times, gets new times, or "All days" replaces it
removed_by uuid references profiles
created_at
unique (host_id, day) where removed_at is null
```
- An evening's times are its own schedule's when it has one, otherwise the template's, and then only on `meeting_days`. A day schedule can open an evening that isn't a usual meeting day.
- A change never moves or cancels a meeting. A meeting that no longer starts at one of the evening's times keeps its time, and any time that overlaps it can't be held or booked.
- A hold on a time that is no longer one of the evening's times lets go at once, stamped `released`; the holder's screen sees the time is no longer on the board.
- Written only by `set_day_schedule` (below), under the evening lock.

### time_blocks
Times the owner blocks so nothing can be booked, for example a late install day. Removing a block stamps it; rows are never erased.
```
id uuid pk
host_id uuid not null references profiles       -- whose evenings it blocks
starts_at timestamptz not null
ends_at timestamptz not null                    -- after starts_at
reason text
created_by uuid not null references profiles
removed_at timestamptz                          -- set when the owner removes the block
removed_by uuid references profiles
created_at
```

### slot_holds
A time someone has started booking (Keenan, 2026-11-01: no double booking is a hard rule). Rows are never erased: a hold that ends is stamped.
```
id uuid pk
host_id uuid not null references profiles
starts_at timestamptz not null
holder_id uuid not null references profiles
lead_id uuid references leads                   -- the lead being booked, once known
meeting_id uuid references meetings             -- set when the hold is for moving this meeting
renewed_at timestamptz not null default now()   -- round 2: where the hold's timer counts from; it lasts settings.hold_minutes from here, and Add 5 minutes moves it on by that much
released_at timestamptz                         -- set when the hold ends
release_reason text                             -- booked, moved, released, switched or lapsed (M3.5: a hold whose time disappears in a day change is released)
created_at
unique (host_id, starts_at) where released_at is null
unique (holder_id) where released_at is null    -- one hold per person
```
A hold is active while `released_at` is empty and its timer hasn't run out: `renewed_at` plus `settings.hold_minutes` is still ahead (round 2, 2026-11-03; before, a hold lived while its screen checked in). One that has run out has lapsed: the next claim on that time stamps it `lapsed` and takes over. The holder can add `hold_minutes` to a live hold (`extend_hold`), or take a run-out hold back while the time is still free. Holds are written only by the booking functions below.

### meetings
Open times are computed from the evening's own schedule in `day_schedules` when it has one, otherwise the template in settings (days, start, slot length, count), minus anything that overlaps a live meeting, active holds and time blocks, within the booking window and before the cutoff. There is no slots table. After each slot the owner sets the outcome: `qualified`, `not_qualified`, `no_show` or `cancelled`. Sales users can read every meeting, so `outcome_note` must never contain a price.
```
id uuid pk
lead_id uuid not null references leads
host_id uuid not null references profiles        -- who runs the meeting: Keenan for now; not tied to the owner role
setter_id uuid not null references profiles      -- the lead's assigned setter when it was booked; earns the booking fee
booked_by uuid not null references profiles      -- who picked the time
starts_at timestamptz not null
ends_at timestamptz not null                     -- starts_at plus the evening's slot length when it was booked
status meeting_status not null default 'booked'
everyone_deciding_present boolean not null      -- retired (round 12): always true, its check forces it, and nothing reads it
everyone_deciding text default 'not_asked'      -- round 12: the lead's real answer to "everyone who decides will be there": 'yes', 'no' or 'not_asked'; set by a trigger from leads.both_decision_makers when the meeting is inserted (booked or moved), and kept in step by a trigger on leads for meetings that haven't started and aren't moved or cancelled
photos_skipped text                             -- 'homeowner_said_no' or 'other' when the Front, Left corner or Right corner photo is missing at booking; shown to the owner on Schedule
photos_skip_note text                           -- required when photos_skipped is 'other'
outcome_reason text                             -- required when not_qualified: from settings.not_qualified_reasons, or the text typed for Other
outcome_note text                               -- optional for no_show and cancelled, never a price
outcome_at timestamptz                          -- when the status left booked: an outcome, a cancel or a move
outcome_by uuid references profiles
rebooked_as uuid references meetings            -- on a no_show, cancelled or moved meeting: the meeting that replaced it
confirmed_at timestamptz                        -- round 7: when Keenan confirmed the time with them (text or call); set only through confirm_meeting, owner only; a moved meeting starts unconfirmed
created_at, updated_at
unique (host_id, starts_at) where status in ('booked','confirmed','qualified','not_qualified')
unique (lead_id) where status in ('booked','confirmed')   -- one live booking per lead
```
Rules, all enforced in the database:
- **No double booking** (a hard rule). Tapping an open time places a hold; booking takes the caller's own active hold or a free time, never a time someone else holds. Holds and bookings take the same transaction lock, one per host and Calgary evening, and the unique indexes are the last line.
- **Who may book.** The lead's setter or the owner, for a lead in New or Follow up that isn't ruled out (`booking_problems`: since 2026-11-10 only a No on owns the home, plus Other as a photo skip reason without its note), into a time on the template, inside the window and before the cutoff (setters: `booking_cutoff_minutes` before it starts; the owner: until it starts), not blocked.
- **Move and cancel.** A move creates a new meeting at the new time (held first, like a booking) and marks the old one `moved` with `rebooked_as` pointing to the new one. A cancel marks it `cancelled` and sends the lead to Follow up for the next Calgary day. Setters may do either on their own upcoming bookings until the time starts; the owner on any.
- **Confirmed** (round 7): `confirm_meeting(meeting, confirmed)` sets or clears `confirmed_at`, for the owner only (42501 for anyone else, the secret key included) and only on a meeting still `booked` or `confirmed`.
- **Outcomes** are the owner's: from the slot's start for Qualified, Not qualified and No-show, and any time for Cancelled. Qualified and Not qualified set the lead to Met; No-show and Cancelled set it to Follow up for the next day. An outcome can be corrected until the booking fee is paid.
- `lead_events` records `meeting_booked`, `meeting_moved`, `meeting_cancelled` and `meeting_outcome` with the meeting ids, times, outcome and reason, never an amount.

### Booking functions
Every write to `slot_holds`, `meetings` and `earnings` goes through these SECURITY DEFINER functions; no policy lets anyone write those tables directly. Each takes the evening lock (a move takes both evenings, in a fixed order). The server actions call them with the signed-in person's own session.
- `schedule_board(host, as_sales, viewer)`: every time in the window with its state (open, held, booked, blocked or closed), the holder's name and initials, and a booked time's neighbourhood and setter. Times come from each evening's own schedule or the template. Every live meeting shows at its own start and end, whether or not it still lines up, and template times that overlap any live meeting are left out (migration 20261102051654: before it, a meeting that still lined up could drop off the board after a longer meeting length). Read only; the screens poll it.
- `set_day_schedule(day, start, minutes, count, scope, host)`: the owner's. Scope `day` gives that evening its own times; `all` updates the template in settings and drops that evening's own times; `usual` drops them only. It takes the evening lock, lets go of holds on times that disappear (stamped `released`), never touches a meeting, and writes Settings only when a value changes. `day_schedule_preview(day, start, minutes, count, scope, host)` lists, read only, the meetings that wouldn't line up and the holds that would let go, for the pop-up's warning.
- `hold_slot(starts_at, lead, meeting, host)`, `release_hold()`; round 2: `extend_hold()` (holder only: adds `hold_minutes` to a live hold, or takes a run-out one back while it's still free) and `hold_status()` (the caller's own hold and when it runs out); `renew_hold()` now only reports, like `hold_status()`, and never extends.
- `book_meeting(lead, starts_at, everyone_deciding_present, photos_skipped, photos_skip_note, host)`. Round 12: the `everyone_deciding_present` parameter is kept for callers but decides nothing; the meeting's answer comes from the lead (`everyone_deciding_of(lead)`, owner-side only, no app grant).
- `move_meeting(meeting, new_starts_at)` and `cancel_meeting(meeting, note)`.
- `set_meeting_outcome(meeting, outcome, reason, note)` and `mark_earnings_paid(ids)`: the owner's (the service role may call them too, for the test suite).

### quotes
```
id uuid pk
lead_id uuid not null references leads
created_by uuid not null references profiles
status quote_status not null default 'draft'
price_per_ft numeric(10,2) not null              -- copied from settings at creation
box_price numeric(10,2) not null
box_count int not null default 1
runs jsonb not null default '[]'                 -- [{name, feet, level, part, area?, gable?, rate?, flat?}]; part (2026-11-04): eave | gable | garage | porch | sides | other, guessed from the name in the quote builder and changeable; a run saved before then has none and its name gives the guess. Round 11 (2026-11-11), quoting by area: each run is an area, area = front | back | sides | other (the view it is on), gable = true for a gable, rate = Keenan's own price a foot for it (> 0) or absent for the quote's, flat = a flat price for it (>= 0) instead of feet x rate; a run from before has none and prices as before
total_feet int not null default 0
adders jsonb not null default '[]'               -- [{label, amount, upper_only?}]; upper_only (2026-11-02): the line counts only while an upper run is selected
discounts jsonb not null default '[]'            -- [{label, amount}]
gst_rate numeric(5,4) not null                   -- copied from settings at creation
gst_number text                                  -- copied from settings at creation
subtotal numeric(10,2) not null default 0
gst numeric(10,2) not null default 0
total numeric(10,2) not null default 0
financing_offered boolean not null default false
colour_timing text                               -- M5: stock | factory_order | rush; how the colour is priced (see the spec). Round 17 (2026-11-12): 'rush' now means Install this season and
                                                 -- 'factory_order' Install in spring, both included; the value stays 'rush' because its check can't change additively
rush_fee_per_ft numeric(10,2)                    -- M5: unused since 2026-11-04 (no quote ever had one), kept per the additive rule
rush_fee numeric(10,2)                           -- 2026-11-04: this quote's flat rush colour fee; null on a quote made before. Round 17: set only while Keenan charges it (Charge a rush fee, this season),
                                                 -- charged only when colour_timing = 'rush' and it is more than 0; a spring quote's fee, kept whatever the timing until round 17, is never named and is cleared on its next save
upper_access_fee numeric(10,2)                   -- 2026-11-04: this quote's upper access amount without an upper gable; null on a quote made before, so no line
upper_gable_access_fee numeric(10,2)             -- 2026-11-04: this quote's amount with an upper gable; null on a quote made before
track_colour_name text                           -- copied from the lead's track colour when the quote is made ready (take 1 copies what is already set)
track_ral_code text                              -- the RAL code used, when there is one
track_custom boolean not null default false      -- a Custom RAL colour, which needs powder coating
notes text
pdf_path text                                    -- bucket 'quotes', private
valid_until date
min_job_total numeric(10,2)                      -- 2026-11-02: copied from settings when the quote is saved; null = no minimum
presented_at, accepted_at, declined_at timestamptz
accepted_runs int[]                              -- round 8: the accepted option, as 0-based positions into runs; null = every run (the full quote)
accepted_by uuid references profiles             -- round 8: who marked it accepted
lead_status_before lead_status                   -- round 8: the lead's status before Accepted (never sold, installed or lost, else met), where Undo puts it back
decline_reason text                              -- round 8: one of price | timing | partner said no | went with someone else | other
cancel_reason text                               -- round 8: the same five, for a yes taken back
cancelled_at timestamptz                         -- round 8
outcome_note text                                -- round 8: the note with Other, at most 300 characters; owner only like every quote column, never copied anywhere setters read
offers jsonb not null default '[]'               -- round 9 (2026-11-10): [{id, name, runs, boxes, upper_access}], runs = positions into runs, boxes 1..9 or null for box_count, upper_access (round 11) = the upper access amount typed over for this offer, 0 included, or null for the automatic amount; at most 4 in the app; empty = one "Full wrap" over every run (quote_offers_clean). Round 13: an offer may carry "hidden": true (Keenan's Show to customer switch, off; kept only when true); `quote_offers_shown` is the same list without the hidden ones, which is all the customer's link reads; check `quotes_offers_one_shown`: never every offer hidden
                                                 -- round 17 (2026-11-12): an offer may also carry "lead": true (Keenan's Lead with this one star; quote_offers_clean keeps it only on the first starred offer
                                                 -- that is neither hidden nor the customer's, and drops the rest) and "description" (spaces tidied to one paragraph, at most 400 characters, left out when empty);
                                                 -- quote_offers_shown passes both to the link
meeting_offer text                               -- round 9: the option chosen at the table (an offer id); prefills Accepted
meeting_install_on date                          -- round 9: the install day picked at the table; prefills Accepted. Round 23: saved with a yes (meeting_offer) it is also claimed as the lead's install_on, through install_day_set
accepted_offer text                              -- round 9: the option Accepted recorded (an offer id); cleared by Undo
accepted_boxes smallint                          -- round 9: that option's control box count; cleared by Undo
created_at, updated_at
```
A quote can't be marked ready until the lead's track colour is set; the quote stores the colour name and RAL code it used, prints them, and shows a Custom colour as needing powder coating. Totals are computed in one pure function in `lib/pricing.ts`, used by the UI and the server action, and covered by unit tests. The database stores the result so history is stable if prices change later. `subtotal` is the total before GST. It is not the commission base (round 8): the commission counts only the lights and control boxes after discounts (see `earnings`). Every price on a quote belongs to that quote: `price_per_ft`, `box_price`, each adder and discount amount, and custom lines in `adders` and `discounts`. Settings supplies the defaults when the quote is created; later changes to settings never alter an existing quote. Accepting a quote creates a `commission` earning (see `earnings`). Take 1 (M5) writes drafts only, one draft per lead reused; presented, the ready rule and the PDF arrive in take 2. Accepted, declined and cancelled arrive in round 8, on the lead page, through the outcome functions below. The rush line ("Rush colour fee", 2026-11-04) is the quote's flat `rush_fee` when `colour_timing` is 'rush' and the fee is more than 0 (round 17: Keenan's choice, off to start); a stocked colour and a factory order add nothing. Upper access ("Upper roof access") follows the runs that are on: nothing without an upper run with feet, `upper_gable_access_fee` when an upper run's part is a gable, otherwise `upper_access_fee`; on the customer's link it changes as they switch runs. Quotes made before 2026-11-04 have neither amount, so neither line. Commission is round 8's (see `earnings`).

Round 8 (Keenan, 2026-11-09): a quote's outcome.
- Only the database moves a quote to `accepted`, `declined` or `cancelled`. A guard (`quotes_outcome_guard`, before insert or update) refuses a row entering or leaving any of the three, or inserted with one, unless the outcome functions are running (hint `outcome_only`). While a quote stays accepted, its numbers are locked: any change outside its outcome fields, `notes`, `pdf_path`, `presented_at` and `updated_at` is refused (hint `quote_locked`). The guard compares the whole row as JSON, so it never names a column that only some databases have. It also refuses a new quote on a lead whose quote is accepted (hint `quote_locked`; review, 2026-11-10), so a later draft never stands in for the sale. To change an accepted quote, Keenan undoes the acceptance.
- The outcome functions are SECURITY DEFINER and owner only (`acts_as_owner()`, so the test suite's service role may call them too; anyone else gets `42501`, hint `not_allowed`); a refusal raises `P0001` with a stable hint the app turns into words (`lib/quotes/outcome.ts`; a quote that isn't found gets the same hint as one in the wrong status):
  - `quote_accept(quote, runs int[] default null, install_on date default null) returns jsonb`: from draft, presented, declined or cancelled (`not_open`); no other accepted quote on the lead (`already_accepted`); the lead needs a track colour (`track_colour_needed`); `runs` distinct, inside the quote's runs and not empty, null for every run (`bad_runs`). Sets the quote accepted with `accepted_at`, `accepted_by`, `accepted_runs`, `lead_status_before` and the lead's track colour copied on; the lead to Sold with `install_on`; creates the commission (see `earnings`); writes `quote_accepted`. Returns `{commission: {profile_id, amount} | null, reason: 'owner_lead' | 'already_paid' | null}` for Keenan's own screen.
  - `quote_decline(quote, reason, note default null)`: from draft or presented (`not_open`); never while another quote on the lead is accepted, since the sale stands on that one (`already_accepted`); a reason from the five (`bad_reason`); a note only with Other, trimmed, at most 300 characters (`bad_note`). The quote becomes declined with `declined_at`, the reason and the note; the lead goes to Lost with the reason's words and no planned install day; writes `quote_declined`; turns the lead's live link off (`revoke_quote_link`, which writes `quote_link_revoked`).
  - `quote_cancel(quote, reason, note default null)`: an accepted quote only (`not_accepted`). The quote becomes cancelled with `cancelled_at`, the reason and the note; pending unpaid commission on the lead is voided ("Cancelled: <reason>"); the lead goes to Lost with "cancelled, <reason>" and no planned install day; writes `quote_cancelled` with whether it came inside 10 days of `accepted_at`; turns the lead's live link off. Works on a Sold or Installed lead. The window is never stored.
  - `quote_undo_acceptance(quote)`: an accepted quote on a Sold lead (`not_undoable`), so never after Installed. Pending unpaid commission is voided ("Acceptance undone"); the quote goes back to `draft` with its accepted fields cleared, so meeting mode opens it again; the lead goes back to `lead_status_before` (or Met) with `install_on` cleared, and a lead going back to Follow up comes due tomorrow, as after a cancelled booking; a lead going back to Meeting booked with no booked or confirmed meeting left goes to Met instead; writes `quote_acceptance_undone`.
  - `lead_mark_installed(lead, on date)`: a Sold lead with an accepted quote (`not_sold`); the day set and not after today in Calgary (`bad_date`). The lead goes to Installed with `installed_at` at noon Calgary time on that day; the safety net makes the commission payable.
  - `lead_undo_installed(lead)` (review, 2026-11-10): Not installed yet, for a wrong tap or day. An Installed lead with an accepted quote (`not_installed`) goes back to Sold; `leads_guard` clears `installed_at` and the safety net makes an unpaid commission wait for the install again; a paid one stays paid. The status change logs itself.
  - `quote_commission_base(quote, runs int[])`: the commission base (see `earnings`), for the functions above only; nobody may call it directly.
  - Round 9 (2026-11-10): `quote_accept_offer(quote, offer text, install_on date default null) returns jsonb`: Accepted by option, what the app calls now. The same checks and results as `quote_accept`, plus `bad_offer` (not an option on the quote) and `bad_runs` (it covers no run). It records `accepted_offer`, `accepted_runs` (null when the option covers every run) and `accepted_boxes` (the option's own box count, else the quote's), and the commission base is `quote_commission_base_boxes(quote, runs, boxes)`: that option's lights and its own boxes, less the quote's discounts, never below zero. The `quote_accepted` event also names the option (`option`), never an amount. The app falls back to `quote_accept` for the full quote only when the quote's offers cover no run yet. `quote_undo_acceptance` also clears `accepted_offer` and `accepted_boxes`.
- Declining or cancelling a quote takes it out of `quote_link_current_quote` (draft, presented or accepted) and turns the live link off, so the customer's link shows the closed page with call and text even if an older open quote is on the lead, and the lead page's Quote card shows the next quote, if any. An accepted quote keeps the link working.

### quote_links
The customer quote link (2026-11-02). Owner only; anonymous callers and sales users read nothing here. The public page reaches it only through the token functions below.
```
id uuid pk
lead_id uuid not null references leads
token text not null unique                        -- 24 characters, base64url of 18 random bytes (144 bits), made in the database
created_by uuid not null references profiles      -- who made it; Book my install notifies this person
created_at
revoked_at timestamptz                            -- turned off; a revoked link shows the closed page and can't be turned back on
revoked_by uuid references profiles
view_count int not null default 0                 -- visits, no IP address or device details stored
first_viewed_at, last_viewed_at timestamptz
selection int[]                                   -- positions (0-based) of the runs they have switched on; null = the Recommended package
selection_runs text                               -- fingerprint of the quote's runs when the selection was made; a different fingerprint means the quote changed and the selection is ignored
selection_at timestamptz
booked_at timestamptz                             -- the latest Book my install
booked_option text                                -- "Recommended package" or "Start smaller: Front, Garage"; words only, never a price
booked_selection int[]
selection_offer text                             -- round 9: the offer id the customer last looked at
booked_offer text                                -- round 9: the offer id they booked with Book my install
notified_option text                              -- the option last pushed to the maker, so the same option twice notifies once
updated_at
unique (lead_id) where revoked_at is null         -- one live link per lead
```
The page shows the lead's latest quote, so updating the quote updates what the same link shows. A link is live while it is not revoked and the lead has a quote (2026-11-04: links don't expire). The quote's `valid_until` is the day its prices are held until; after it the page still works and says prices may have changed, and Book my install still works.

Functions (all `security definer`, `search_path = ''`):
- `issue_quote_link(lead_id)`: owner only. Returns the live link's token, making one (and a `quote_link_created` event) when there is none and the lead has a quote.
- `revoke_quote_link(lead_id)`: owner only. Stamps the live link revoked and writes `quote_link_revoked`.
- `quote_lights_cents(quote, runs)` (round 11): the lights of the runs counted, in cents, each run its flat price or its feet at its own rate or the quote's price a foot; what `quote_commission_base_boxes` and `quote_commission_base` now count as lights. Internal.
- `quote_for_customer(token)`: anyone. One call returns what the page shows: `{state: 'live', first_name, last_name, address, city, valid_until, today, quote: {runs (with parts), runs_fingerprint, price_per_ft, box_price, box_count, adders, discounts, colour_timing, rush_fee, upper_access_fee, upper_gable_access_fee, min_job_total, gst_enabled, gst_rate, track_colour_name, track_custom}, warranty, service_call_fee, christmas, product_points, install_day, gallery, company, mockup_path, selection, booked_at, booked_option}` for a live token. `today` is Calgary's date, so the page knows whether the price hold has passed without trusting the phone's clock; `christmas` was `{title, text}` only while Settings has it on and the date is September 1 to November 30, otherwise null (for round 17's shape, see below); `install_day` is the presentation's install day page; `gallery` is the presentation gallery's photo paths. For anything else (unknown or revoked) it returns `{state: 'closed', company: {name, phone, email}}` (2026-11-04; it was 'expired'): Vesper's public contact for the call and text buttons, with no customer name and no prices. No notes, costs, setter, status, timeline or other customer, ever.
- `quote_gallery_signable(name)`: storage's rule for the presentation bucket (2026-11-04): true only for a request carrying a live token in `x-quote-token` and an object that is one of the gallery's photos. Nothing else in that bucket can be signed or listed by an anonymous caller.
- `quote_link_visit(token)`: anyone. Adds one visit and stamps the time; the first visit writes `quote_link_opened`.
- `quote_link_select(token, positions int[])`: anyone. Saves which runs they have on.
- Round 9 (2026-11-10): `quote_link_select_offer(token, offer)` records the offer they're looking at (selection and `selection_offer`), nothing else; `quote_link_book_offer(token, offer)` is Book my install on an offer: it records `booked_offer`, the offer's name as `booked_option` and its runs as `booked_selection`, writes `install_requested` once per new offer (the name and run names, never a price), returns the maker's sealed push addresses, and never accepts the quote or creates an earning. `quote_for_customer` also returns `quote.offers` (id, name, runs, boxes, cleaned), `quote.meeting_offer`, `quote.financing_offered`, `quote.accepted` and `quote.accepted_offer`, `next_steps` (colour_confirmed, install_on: the lead's else the meeting's, what_we_need), `lines` (settings.deck.lines) and `selection_offer`, `booked_offer`; every field today's page reads is unchanged.
- `quote_link_book(token, positions int[])`: anyone. Saves Book my install with the option in words, writes `install_requested` (the option and run names, no price), and returns the maker's sealed push addresses when this option hasn't been pushed yet. Never accepts the quote and never creates an earning.

### Quote link take 3 (Keenan, 2026-11-11)
Track types live on the runs: a run in `quotes.runs` may carry `track` ("double" or "j"; none is Hat track) and `trackRate`, that track's price a foot from `settings.double_track_per_ft` / `settings.j_track_per_ft` when Keenan picked it. Precedence: flat, then `rate`, then `trackRate`, then the quote's price a foot (`lib/pricing.ts` and `quote_lights_cents`).

Build your own: one offer in `quotes.offers` may be the customer's: `{id: "customer", name: "Custom quote (from the customer)", runs, boxes, upper_access: null, from_customer: true}`, written only by `quote_link_book_custom(token, runs int[], from)` (anyone holding a live token; positions only; each must be measured and in a shown, non-customer offer, else `bad_runs`; never on an accepted quote), which replaces their last one and books it through `quote_link_book_offer`. It doesn't count toward Keenan's four.

```
link_documents                -- Keenan's standard documents (Settings, Documents); owner only
  id uuid pk, name text (1-80), storage_path text unique ('library/<uuid>.<ext>'),
  content_type text (pdf, jpeg, png, webp), size_bytes bigint, position int,
  retired_at timestamptz (Remove), created_at, created_by
lead_link_documents           -- what one lead's link shows; owner only
  id uuid pk, lead_id uuid, document_id uuid (a ticked standard one) or
  name + storage_path ('leads/<lead id>/<uuid>.<ext>') + content_type + size_bytes (their own),
  removed_at timestamptz (untick / Remove), created_at, created_by
  unique (lead_id, document_id) where document_id is not null
lead_link_options             -- owner only
  lead_id uuid pk, agreement_to_sign boolean, updated_at, updated_by
agreement_signatures          -- signed on the link; owner reads, only quote_link_sign_agreement writes
  id uuid pk, lead_id, link_id (one per link), quote_id, offer_id, offer_name,
  signer_name (2-120), signature_png (data URL, at most 400,000 characters),
  agreement_text, quote_snapshot jsonb (runs, shown offers, prices, lines' inputs, GST, company),
  lead_snapshot jsonb (name, address), signed_at
settings.agreement_text text  -- the agreement's words; empty keeps Agreement to sign off everywhere
settings.double_track_per_ft, settings.j_track_per_ft numeric(10,2)  -- null until set
```
Token functions (anyone with a live token, `security definer`): `quote_link_documents(token)` (the files to sign), `quote_document_signable(name)` (storage's rule for `link-documents`, by the `x-quote-token` header), `quote_link_agreement(token)` (null unless ticked and Settings has text; the text and this link's signing), `quote_link_sign_agreement(token, name, offer, signature)` (saves the signing with the snapshots, writes `agreement_signed` (option and signer, no price), books the option, returns the sealed push targets), `quote_link_signed_copy(token)` (this link's signing, for their PDF). No table here is ever written by an anonymous caller directly, and nothing is taken out of one: unticking and Remove set a time.

### Round 17: the link before the Christmas push (Keenan, 2026-11-12)
Six migrations, all additive: `r17_christmas_dates`, `r17_christmas_link`, `r17_offer_lead_description`, `r17_ai_polish_count`, `r17_site_visits` and `r17_progress_link`. The new `settings` columns, the new meaning of `quotes.colour_timing` and `rush_fee`, and the offers' `lead` and `description` are with their tables above.

`quote_for_customer(token)` also returns, for a live token:
- `christmas`: `{book_by_white, book_by_colour, season_end, words: {book_by, white, colour, no_colour, after}}` while the banner is on, the white date and the season's end are set, and Calgary's date is on or before the season's end. `book_by_colour` is the white date when Settings has none. From September to November, while the banner is on, it also carries the old `title` and `text`, so a page from before round 17 keeps working; in those months it is never null: when the dates aren't set or the season has ended it is only `{title, text}`, which today's page reads as no banner. Otherwise null. The page picks the date for the customer's own track colour (`lib/quote-link/christmas.ts`).
- `progress`: `{site_visit_on, site_visit_done, installed}`, the lead's site visit day, whether it is done, and whether the lead is Installed, for Where you're at.
- each shown offer's `lead` and `description`, through `quote_offers_shown`.

```
lead_site_visits              -- the site visit, step 3 of Where you're at on the link; one row per lead; owner only
  lead_id uuid pk references leads    -- no cascade: a lead with a row can't be removed until the row is
  visit_on date                       -- the day Keenan set; null = no day yet
  done_at timestamptz                 -- when he marked it Done; null = not done (Not done yet clears it)
  updated_by uuid references profiles default auth.uid()
  updated_at timestamptz not null default now()   -- set by the app on every change; there is no created_at
ai_polishes                   -- one row per AI polish of an offer's description: who and when, never the notes or the text; owner only
  id bigint generated always as identity pk
  created_at timestamptz not null default now()
  created_by uuid not null default auth.uid() references profiles
```
- `lead_site_visits`: RLS select, insert and update for the owner (`is_owner()`); no delete policy, and nothing for setters or anonymous callers. The app writes it only from the lead's Outcome card (`setSiteVisitDay` and `setSiteVisitDone` in `app/(app)/app/leads/quote-outcome-actions.ts`), refused under View as and on a Lost lead. Rows are never taken out: the day can be cleared and Done undone. It writes no `lead_events` row.
- `ai_polishes`: RLS select for the owner only; no insert, update or delete policy and nothing for anonymous callers, so rows come only through `ai_polish_take()`.
- `ai_polish_take() returns jsonb` (security definer, signed-in callers only): anyone but the owner gets `{ok: false, state: 'not_owner'}`. For the owner it takes a transaction lock, counts the rows since the start of Calgary's day, and returns `{ok: false, state: 'cap', used, cap}` once there are 100; otherwise it adds a row and returns `{ok: true, used, cap}`. The server calls it before each polish goes out, so two taps at once can't pass the cap, and a suggestion thrown out afterwards still counts.

### Round 18: measuring by side, the breakdown by track, fees per offer, changes after the yes (Keenan, 2026-11-12)
Four migrations, all additive: `r18_offer_fees`, `r18_offer_fees_carry` (data only), `r18_quote_revisions` and `r18_customer_revised`.

- `quotes.runs` (no schema change): `area` may also be `left` or `right` (the Left side and Right side views; `sides` stays for an old quote's one Sides line until Keenan splits it); `view` is Keenan's own name for the run's view on this quote (absent for the standard name, kept on every run of that view); `count` is how many gables a gable line holds (2 to 20; absent for one). A line's own name is the run's `name`, as before. Renaming changes the runs, so a customer's saved Build your own ticks reset the way they do after any runs change.
- `quotes.offers` (no schema change): each offer may carry `rush_fee` (its own Rush fee switch, on with an amount over 0 and at most 100,000, to the cent; absent when off) and `charges` (`[{label, amount}]`, its own extra charges, at most ten; a label with no dollar sign, up to 80 characters; an amount 0 to 1,000,000; a line with neither is dropped). `quote_offers_clean` keeps both and the link reads them through `quote_offers_shown`. `quote_link_book_custom` copies the starting option's `rush_fee` onto the customer's own option, never its charges. Commission never reads either.
- `quotes.rush_fee` is no longer written by the app (saved as null). `r18_offer_fees_carry` copied each this-season quote's fee onto every one of its offers (an empty list became one real Full wrap with it), so no total moved; the app reads an old quote the same way (`carryQuoteRushFee`).

```
quote_revisions               -- a change Keenan made to a quote after it was accepted; owner only
  id uuid pk default gen_random_uuid()
  quote_id uuid not null references quotes
  lead_id uuid not null references leads
  revised_by uuid references profiles
  revised_at timestamptz not null default now()
  total_before numeric(10,2) not null     -- the accepted option's total before the change, before GST
  total_after numeric(10,2) not null      -- and after it
  changes jsonb not null default '[]'     -- what changed, in the customer's words ("Added: Extra outlet, $150"), at most 12
```
- `quote_revisions`: RLS select for the owner only; no insert, update or delete for anyone through the API, and nothing for anonymous callers. Rows come only from `quote_revise`. Totals stay out of `lead_events`, which setters read; the lead page reads this table for Keenan's timeline.
- `quote_revise(quote uuid, fields jsonb, changes jsonb, total_before numeric, total_after numeric) returns jsonb` (security definer, the owner only, else `not_allowed`): for an accepted quote only (`not_accepted`), under the lead's and the quote's lock, it writes the numbers a draft's save writes (runs, offers, adders, discounts, box count and price, price a foot, total feet, colour timing, rush fee, the upper access amounts, the minimum, financing, valid until and the stored totals; never the status, the outcome, the track colour or the table's choice); the option they said yes to must still be on the quote and shown, with a measured area (`bad_offer`, and nothing is saved); `accepted_runs` and `accepted_boxes` follow that option; a pending commission is worked out again at its own rate on the new numbers; a paid one is left alone. It records the change when anything changed, and returns `{ok, updated_at, commission: {before, after} | null, paid}`.
- The guards: `quotes_outcome_guard` and `earnings_guard` let through exactly what `quote_revise` changes, only while it runs (`vesper.quote_revise`, set for its own transaction): an accepted quote's numbers, and a pending commission's amount and base. Everything else about both guards is as it was; a paid earning still never changes.
- `quote_for_customer(token)` also returns `revised`: `{at, changes}` for an accepted quote Keenan changed since the yes (the last change's time and every change since the yes, in order), else null.

### Round 19: one name per line, the site visit on the timeline (Keenan, 2026-11-13)
Four migrations, all additive: `r19_booking_positions`, `r19_site_visit_event`, `r19_site_visit_timeline` and `r19_smart_controller_words` (data only).

- `quote_link_book_offer`: the `install_requested` timeline entry's payload also has `positions` (the booked option's positions into the quote's runs; never a price), so the lead page names its lines the quote editor's way. Everything else as round 13 left it.
- `event_type` gains `site_visit`. `lead_site_visits_log()` (security definer, run only by its trigger after insert or update on `lead_site_visits`) adds a `lead_events` row for each change, `{change: set | cleared | done | not_done, visit_on}`, with the caller as the actor. Read on the timeline like any other entry: Keenan and the lead's own setter; `lead_site_visits` itself stays owner only.
- `settings.deck`: Keenan's saved words in five places (`lines.price_includes`, `pages.install_day.words`, `pages.install_day.more_text`, `pages.next_steps.more_text`, `pages.what_vesper_is.more_text`) say "smart controller" where they said "control box"; nothing else changed.

### Round 20: deleting a lead (Keenan, 2026-11-14)
Three migrations, all additive: `r20_lead_events_removed` (enum values), `r20_lead_removal` and `r20_lead_removal_stand_in` (the functions take the tests' secret key standing in for Keenan, through `acts_as_owner()`, like the other owner-only functions).

- `leads.deleted_at timestamptz` and `leads.deleted_by uuid references profiles`, with a partial index on `deleted_at`. No read grant on purpose: nobody reads them from the table; a deleted lead is seen only through the functions below.
- A restrictive select policy on `leads`, `"deleted leads are out of every list"` (`using (deleted_at is null)`), so every read of the table, Keenan's included, leaves a deleted lead out: Leads, Home, Meetings, Schedule, search and its page, and every embed of the lead from meetings or earnings (those screens already drop a meeting whose lead doesn't come back).
- `event_type` gains `lead_deleted` and `lead_restored` (empty payloads), on the timeline after a restore.
- `lead_delete_check(lead uuid) returns jsonb` (security definer, Keenan only): `{ok: false, state: not_found | accepted | pay, status}` or `{ok: true, meetings: [starts_at...]}`, the upcoming booked or confirmed meetings it would cancel. `accepted` is any accepted quote; `pay` is any earning that isn't void (booking pay or commission, owed or paid).
- `lead_soft_delete(lead uuid) returns jsonb` (security definer, Keenan only): takes the evenings' locks in booking's order, then the lead's; refuses with hint `accepted_quote`, `has_pay` or `not_found`; cancels each upcoming booked or confirmed meeting (outcome note "The lead was deleted.", a `meeting_cancelled` event each), which frees its time; a Meeting booked lead goes to Follow up for tomorrow, as cancelling does; then sets `deleted_at`, `deleted_by` and a `lead_deleted` event. Returns `{ok, cancelled: [meeting ids]}`; the app tells each meeting's setter by push, naming the street only.
- `lead_restore(lead uuid)` (Keenan only, hint `not_deleted`): clears `deleted_at` and `deleted_by` and adds `lead_restored`. A cancelled meeting stays cancelled.
- `deleted_leads() returns jsonb` (Keenan only): id, names, address, `deleted_at` and `gone_after` (30 days later), newest first.
- `quote_link_live(token)` returns null for a deleted lead's link, so the customer's page reads as closed and every token function refuses; restoring brings it back. `schedule_board` leaves out a deleted lead's meetings.
- Removal for good is not in the database: `lib/leads/purge.ts`, on Keenan's own visits (Admin > Deleted before it lists, and his Home after it is sent), removes each lead deleted more than 30 days ago with the secret key: its files in `lead-photos` (photos and mockups) and its own uploads in `link-documents` (never a standard document from Settings), then its earnings (only void ones can exist), quote revisions, signed agreements, link documents and options, site visit, holds, meetings, links, quotes, roofline trace and mockups, and the lead (photos and events go with it). It checks again first that the lead is still deleted past 30 days with no accepted quote and no pay. Keenan approved this removal (2026-11-14). It is the one owner-only path that uses the secret key on app tables (CLAUDE.md allows it where no non-owner can trigger it).

### Round 24: the wrap-up page and the invoice (Keenan, 2026-12-10)
Two migrations, both additive: `r24_wrapup_event_types` (enum values first) and `r24_wrapup`.

- `event_type` gains `invoice_issued` (`{number, day}`), `invoice_paid` (`{number, day, method}`), `invoice_paid_undone` (`{number}`) and `add_on_asked` (`{positions, names, feet}`, actor null: the customer). Never an amount, never Keenan's note.
- `settings` gains `payment_etransfer_email text` (info@vesperlighting.ca), `payment_cheque_payable_to text` (Vesper Lighting, Inc.), `payment_etransfer_on`, `payment_cheque_on`, `payment_cash_on boolean` (true) and `payment_terms text` ("Due on receipt").
- `invoice_number_seq`: made by the first round 24 migration and left unused since `r24_invoice_numbers_in_order`: a sequence skips a number for every test install removed afterwards, so the numbers come from the table instead (below).
- `invoices`: one row per lead (`lead_id unique`), `quote_id`, `number text unique` (`VL-` and at least four digits), `issued_on date` (null while reserved), `paid_on date`, `paid_method text` (etransfer, cheque, cash), `paid_note text` (at most 500), `paid_at`, `paid_by`, with `paid_on` and `paid_method` set together. RLS: the owner reads; nobody inserts, updates or deletes from the app; only the functions write. The migration reserves VL-1001 for Tina at 64 Pinebrook (her lead, her accepted quote, `issued_on` null), since Keenan already sent her a bill with that number; it is issued when her lead is marked Installed.
- `private.invoice_issue(lead) returns invoices`: null unless the lead is Installed; locks the lead's row; a new row takes the highest `VL-` number in `invoices` plus one (1001 when the table is empty), under an advisory lock on `invoice_number` so two installs at once never share a number, and the install's Calgary date; an existing unpaid row (Tina's reservation, or a job installed again after Not installed yet) takes the new date and keeps its number; a paid row is left alone.
- `invoice_set_number(lead, number) returns jsonb` (2026-12-11): Keenan changes an invoice's number. Owner only (`acts_as_owner`); the number keeps the table's `VL-` format with 4 to 6 digits (the digits alone are accepted and prefixed); another invoice's number returns `taken`; the same number returns ok with `unchanged`; the change happens under the `invoice_number` advisory lock so the next automatic number still follows the highest; it writes `invoice_number_changed` with `{from, number}`. A paid invoice's number can be changed too.
- `lead_mark_installed(lead, on date)` is restated: the same checks and update as before, then `private.invoice_issue` and an `invoice_issued` event. Every installed job has an invoice from then on.
- `invoice_mark_paid(lead, on date, method text, note text default null) returns jsonb` (Keenan only, `acts_as_owner`, else 42501): `{ok: false, state: not_invoiced | already_paid | bad_date | bad_method | bad_note}` or `{ok: true, number, day}`; the day set and not after today in Calgary; sets the paid fields with `paid_at` and `paid_by`; writes `invoice_paid`.
- `invoice_undo_paid(lead) returns jsonb` (Keenan only): `not_invoiced | not_paid`, else clears the paid fields and writes `invoice_paid_undone`. The number never changes.
- `quote_link_wrapup(token) returns jsonb`: anyone with a live link. `{state: 'none'}` unless the link is live, the lead is Installed and its invoice is issued; else `{state: 'live', installed_on, invoice: {number, issued_on, paid_on}, payment: {etransfer_email, cheque_payable_to, etransfer_on, cheque_on, cash_on, terms}, gst_number (only when the quote has GST on), prices: {price_per_ft, double_track_per_ft, j_track_per_ft, upper_access_fee, upper_gable_access_fee}}`. Never the note, the method or who marked it. The page prices the bill from `quote_for_customer`'s quote with `lib/pricing.ts`, as everywhere else; the invoice PDF (`/q/[token]/invoice`) is made from the same two functions on the server.
- `quote_link_ask_add_on(token, runs int[]) returns jsonb`: anyone with a live link. `{ok: false, state: expired | not_installed | nothing}` (nothing: every position is covered by the accepted option, or isn't a measured run) or `{ok: true, positions, name, lead_id, targets}`; writes `add_on_asked` with the distinct uncovered positions, their names and feet; `targets` are the link maker's push addresses, sealed, and empty when another `add_on_asked` was written in the last ten minutes, so a customer tapping twice sends Keenan one push. It changes nothing else: not the quote, not the link's booking, not the invoice.
- `lib/leads/purge.ts` removes a purged lead's invoice with its other rows.

### push_subscriptions
Web push addresses for members' devices (2026-11-02). Built for Book my install first and for any later alert (the backlog's booking alerts) without changes.
```
id uuid pk
profile_id uuid not null references profiles
endpoint_hash text not null unique                -- sha256 of the push address, so one device is stored once
sealed text not null                              -- the push address and its keys, AES-GCM sealed with a key derived from the server's VAPID private key; only the server can open it
label text not null                               -- "iPhone", "iPad" and so on, from the browser, for the list in Settings
created_at
last_sent_at timestamptz
removed_at timestamptz                            -- switched off; the row is kept, sealed, and gets nothing
```
Each member reads, adds and switches off only their own rows. A function that decides an event warrants a notice returns the recipient's sealed rows; the server opens them and sends: `quote_link_book` for Keenan's Book my install notice, and `push_targets_for_member(profile_id)` (owner only, 2026-11-03) for the notice a setter gets when Keenan marks, moves or cancels their booking. `push_devices_for_member(profile_id)` (owner only) lists a member's devices by label and date, for View as.

### earnings
What setters are owed and what they have been paid. One row per earning. Rows are created by server actions, never by the client directly.
```
id uuid pk
profile_id uuid not null references profiles      -- the setter who earned it: the lead's assigned setter
lead_id uuid not null references leads
meeting_id uuid references meetings               -- set for type 'booking'
quote_id uuid                                     -- set for type 'commission'; no foreign key (never added); cleared when a commission is voided by Undo, Cancel or the lead leaving Sold, so the quote can be accepted again
source_quote_id uuid                              -- round 8: the quote a commission came from, kept after quote_id is cleared
type earning_type not null
rate numeric(10,4) not null                       -- booking_pay in dollars, or commission_rate as a fraction, at creation
base_amount numeric(10,2)                         -- commission: the lights and control boxes after discounts on the accepted option (round 8); null for booking
amount numeric(10,2) not null                     -- booking: rate; commission: round(base_amount x rate, 2)
status earning_status not null default 'pending'
payable_at timestamptz                            -- booking: set at creation; commission: set when the lead is marked installed
paid_at timestamptz
paid_by uuid references profiles
note text                                         -- void reason or payout reference
created_at, updated_at
unique (lead_id) where type = 'booking'          -- one booking fee per lead, ever
unique (quote_id) where type = 'commission'
```
Rules:
- A booking earning is created when the owner marks a meeting `qualified`, for `meetings.setter_id` (the lead's assigned setter when it was booked, whoever picked the time), at `settings.booking_pay`, with `payable_at = now()`, unless the lead already has a booking earning. Not qualified, no-show and cancelled earn nothing.
- An outcome can be corrected until the booking earning is paid: moving away from Qualified voids an unpaid booking earning (`status = 'void'`, reason in `note`), and moving back to Qualified restores it.
- Round 8 (Keenan, 2026-11-09): a commission earning is created by `quote_accept`, for the lead's setter (`coalesce(leads.assigned_to, leads.created_by)` at that moment, the same person the booking fee goes to unless the lead was reassigned since it was booked), at `settings.commission_rate`, with `payable_at` null, unless that person's role isn't `sales` or the lead already has a pending or paid commission. Earlier no-shows on the lead do not change it.
- The base is worked out in the database from the stored quote (`quote_commission_base`), never from a number a browser sends: feet = the sum over the accepted runs of `least(10000, greatest(0, round(feet)))`, numeric values only; track = `round(price_per_ft x 100) x feet` cents; boxes = `round(box_price x 100) x greatest(box_count, 0)` cents, whatever runs were picked; discounts = the sum of `round(greatest(0, amount) x 100)` cents over `quotes.discounts`, numeric values only; base = `greatest(0, track + boxes - discounts) / 100`; amount = `round(base x rate, 2)`. It never reads `adders`, `colour_timing`, the rush fees, the upper access fees or `min_job_total`, so the rush colour fee, upper access, every extra work line and the minimum top-up are left out by construction. `lib/pay/commission.ts` mirrors it in whole cents and basis points, for previews and unit tests.
- Marking the job Installed sets `payable_at` (the safety net on `leads`). Undo acceptance, Cancel, or the lead leaving Sold or Installed any other way voids a pending unpaid commission (`status = 'void'`, the reason in `note`: "Acceptance undone", "Cancelled: <reason>" or "The lead left Sold") and clears its `quote_id`, keeping `source_quote_id`; that is what lets the quote be accepted again, at its new numbers, under the one-commission-per-quote index. A paid commission is never touched: Undo and Cancel leave it paid, and the lead gets no second commission while one is pending or paid.
- No earning is created when the profile that would receive it has role `owner`: leads assigned to the owner earn nothing.
- "Owed now" everywhere means `status = 'pending' and payable_at is not null`. "Coming once installed" (called pending install before round 8) means `status = 'pending' and payable_at is null`, which only a commission can be.
- Marking paid is a batch: `status = 'paid'`, `paid_at = now()`, `paid_by` = the owner, on the selected rows. Paid rows are never edited again, and the amount, rate, type, setter and lead of any earning never change. The guard (`earnings_guard`) allows one exception from round 8: an unpaid commission's `quote_id` may be cleared as it is voided.

## Planned for V2 (not created in V1)
`jobs` (lead_id, install_date, crew lead, status, materials jsonb, box_location, zones jsonb, photos, checklist, completed_at), `job_assignments` (job_id, profile_id, role), `timesheets` (profile_id, job_id, clock_in, clock_out, minutes, approved), `crew_profiles` (pay_rate, height_authorized, driver_authorized, test_passed_at), `warranty_records`. Leave the `crew` role and `lead_status.installed` in place so these slot in without migrations to existing columns.

## RLS summary

Sales users collaborate, so they can read the team's leads, meetings and knock sessions. They can write only their own. Because of that, no dollar amount is ever stored in `leads`, `lead_events`, `meetings` or `knock_sessions`. Prices live in `quotes` and `earnings` only, and `lead_events.payload` for quote events holds the quote id and, from round 8, fixed-list facts only (a reason from the list, inside the 10-day window or not, the planned install day), never an amount or a typed note.

| Table | owner | sales |
|---|---|---|
| profiles | select, insert, update; no direct delete (round 22) | read own row; read `id`, `full_name` and `role` of active profiles through a view `profiles_public` (for pickers and the schedule); read `id` and `full_name` of every profile, deactivated ones included, through a view `profile_names` (so old leads and timelines still show who did what) |
| track_colours | select, insert, update; never delete | select all (active and retired) |
| ral_classic_colours | select | select |
| settings | all | read only the fields the client needs: slot template, `distance_warning_km`, `lost_reasons`, `door_guide`, `booking_cutoff_minutes`, `hold_grace_minutes`, `booking_window_days`, the three step notes and (round 2) `hold_minutes`, through a view `settings_public` that exposes nothing else |
| leads | select, insert, update; phone and email through `lead_contacts`; no direct delete (round 22: rows leave only in the 30-day purge, with the server key) | insert as themselves; select every lead, every column but `phone` and `email`; update where `created_by = auth.uid()` or `assigned_to = auth.uid()`; change status only among `new`, `follow_up`, `lost`; no delete |
| lead_contacts (view) | every lead's phone and email | the phone and email of their own leads only (created or assigned) |
| lead_photos | select, insert, update; no direct delete (round 22) | select all; insert for their own leads, with the file inside their own storage folder |
| lead_mockups (round 10) | select, insert, update; never delete (Remove stamps `removed_at`) | none |
| lead_events | select and insert; never update or delete | select all; insert `note` events on their own leads |
| knock_sessions | select, insert, update; no direct delete (round 22) | select all; insert and update own rows |
| time_blocks | select, insert, update (removing stamps the row) | select |
| day_schedules | select; writes only through `set_day_schedule` | select |
| slot_holds | select; writes only through the booking functions | select all; writes only through the booking functions |
| meetings | select; writes only through the booking functions | select all; book, move and cancel their own leads' meetings through the booking functions |
| quotes | all, except that accepted, declined and cancelled come only through the outcome functions, and an accepted quote's numbers are locked (round 8) | none |
| quote_links | all, through `issue_quote_link` and `revoke_quote_link` for writes | none |
| link_documents (take 3) | select, insert, update; never delete (Remove stamps `retired_at`) | none |
| lead_link_documents (take 3) | select, insert, update; never delete (untick and Remove stamp `removed_at`) | none |
| lead_link_options (take 3) | select, insert, update; never delete | none |
| agreement_signatures (take 3) | select; rows only through `quote_link_sign_agreement` | none |
| lead_site_visits (round 17) | select, insert, update; never delete | none |
| ai_polishes (round 17) | select; rows only through `ai_polish_take()` | none |
| push_subscriptions | their own rows | their own rows |
| install_days (round 23) | select, insert, update; never delete | none (the customer's link reads the open days through `quote_link_install`) |
| invoices (round 24) | select only; written by `lead_mark_installed`, `invoice_mark_paid` and `invoice_undo_paid` | none (the customer's link reads the number, dates and how to pay through `quote_link_wrapup`) |
| earnings | select; writes only through the booking functions and, from round 8, the quote outcome functions and the lead status safety net | select where `profile_id = auth.uid()`; no writes |

The five views (`lead_contacts`, `lead_notes`, `settings_public`, `profiles_public`, `profile_names`) are how sales read the safe parts of tables they can't read themselves. Since round 22 (Keenan, 2026-11-15) each view runs as the person reading it (`security_invoker`) and reads through a security definer function of the same name plus `_visible` in the `private` schema, which the Data API doesn't serve, holding the same rule; that is what Supabase's security advisor asks for, and its five "security definer view" errors are gone. Only signed-in people (and the service role) may use the `private` schema. The views are read only: a write through one is refused ("cannot update view"). `settings_public`, `profiles_public` and `profile_names` return rows only when the caller has an active profile, so a signed-in account without a profile sees nothing. That is safe only while each view and its function expose nothing but the safe columns. Never add a column to a public view without checking this table; a new column goes in both the function and the view. Because the views read through functions, PostgREST can't follow a link from a view back to its table, so never embed a view in another select; read it on its own, as the app does.

One policy per action (round 22): each table has at most one permissive policy for each of select, insert and update, written with `(select auth.uid())`, `(select public.is_owner())` and `(select public.is_sales_side())` so each is worked out once per query rather than once per row. The owner's old catch-all policies on `leads`, `profiles`, `knock_sessions` and `lead_photos`, and his separate earnings policy, were folded into those and retired without removing anything: renamed "retired in round 22: ...", set to allow nothing and moved to `service_role`, which never reads through policies. A new policy follows the same pattern.

Anonymous callers (the customer's quote page) have no access to any table. They call the four token functions, which return only customer-safe fields and change only their own link, and Storage lets a request carrying a live token sign that quote's mockup and nothing else (below).

Write the policies in SQL in the migration that creates each table. Add a test script that signs in as a sales user and proves it can read another setter's lead but cannot update it, cannot read quotes, cannot read another setter's earnings, and cannot double book a slot.

## Storage buckets
- `lead-photos`: private, signed URLs valid one hour, max 10 MB per file, JPEG, PNG or WebP. Resized in the browser to 1600 px on the long edge and re-encoded as JPEG, which also drops location data, then uploaded straight from the phone to `<uploader id>/<random id>.jpg` while the form is still open. Active owner and sales profiles can read every file; people can upload only into their own folder; only the owner can delete. Files from abandoned forms stay unlinked; cleanup is in the backlog.
- `lead-photos`, the quote link (2026-11-02): an anonymous request can sign (and so show for ten minutes) exactly one object, the mockup of the lead whose live token it carries in the `x-quote-token` header. Listing or signing anything else is refused.
- `quotes`: private, PDFs, owner only.
- `link-documents` (take 3): private, PDFs and photos up to 25 MB. Keenan reads and adds (`library/` for the standard set, `leads/<lead id>/` for one customer's files); a request carrying a live token in `x-quote-token` can sign only the files that link shows, for ten minutes.
- `presentation`: private, owner writes, app reads through signed URLs. From round 7 it also holds Keenan's deck photos (`deck/<uuid>.jpg`, 3200 px, and `deck/<uuid>-640.jpg` thumbnails).

### deck_photos (round 7)
Keenan's own photos for the deck's named slots (`lib/deck.ts`). Owner only (RLS `is_owner()` for everything).
```
id uuid pk
slot text not null              -- 'page.role', e.g. 'what_vesper_is.hero', 'gallery.snow'
path text not null              -- presentation bucket, 3200 px
thumb_path text                 -- 640 px, for the gallery grid and Settings
focus_x, focus_y real           -- 0 to 1, the point every crop keeps
caption text                    -- gallery: the look only, 4 words at most; never an address or name
sort integer                    -- Keenan's order within the slot
created_at, created_by
```

### presentation_references (round 7)
Researched example shots per slot, stored only as links: never downloaded, proxied or re-hosted, loaded in the browser from where they live with no referrer. Shown only in Settings and the rehearsal view; never in meeting mode, its payload or the offline cache. Owner only.
```
id uuid pk
slot text not null, rank integer   -- unique together; rank 1 is shown, the rest are other examples
image_url text                     -- where the site allows it
page_url text not null, site text not null
why text not null                  -- why it works
shot text not null                 -- the exact shot Keenan takes to copy it
created_at
```

### roofline_traces (round 7)
The roofline Keenan traces in prep for the light picker. One per lead. Owner only.
```
lead_id uuid pk references leads
photo_id uuid not null           -- the lead_photos row it was traced on (no foreign key, so a photo can still be removed)
photo_slot photo_slot            -- that photo's slot when traced; a trace counts only while the photo exists and is still in that slot
lines jsonb not null             -- [[[x, y], ...], ...], points from 0 to 1 on the photo
line_feet jsonb not null         -- feet per line when measured, else null
scale jsonb not null             -- {a: [x, y], b: [x, y], feet, kind: double | single | door | other}, from the garage door
dusk_brightness real not null    -- the flat grade that lands the house at about 20%, measured in prep
luminance real                   -- the photo's measured luminance inside the trace's bounds
light_count integer not null     -- 1 to 1,500
updated_at, updated_by
```

