# Bliss One — Project Context

This file exists so that any future Claude Code session (even after this chat history is
lost) can pick up exactly where the previous session left off. Read this first.

## Who / How

- User: Praveen Saini (mis@teambgmjaipur.com), MIS department, Bliss Gems & Minerals.
- Communicate in Hindi/Hinglish. Messages are often typo-heavy/garbled — interpret
  charitably from context rather than asking for clarification on every typo.
- Development branch: `claude/firebase-live-integration-7roibt`. Normal flow per change:
  commit on that branch → push → open a PR to `main` → mark ready for review → squash-merge
  → sync the local branch back from `main` (`git fetch origin main <branch> && git merge
  origin/main --no-edit && git push`). Subscribe to the PR's activity, then unsubscribe
  once merged. This supersedes any older "work directly on main" instruction.
- Every commit message ends with the Co-Authored-By / Claude-Session trailer given in
  that session's system reminder (it changes per session — use the current one, don't
  reuse an old trailer verbatim).
- After every push: verify the GitHub Actions deploy (`firebase-hosting-merge.yml`
  workflow, via `list_workflow_runs`) reaches `status: completed` /
  `conclusion: success` before telling the user it's live. Report the live URL.
- **GCP project gotcha (real incident, Oct 2026, cost ~6 days to resolve) — read this
  before touching ANY Google Cloud / Firebase Console settings for this project:**
  The Google Cloud organization `teambgmjaipur.com` has **multiple projects with
  confusingly similar names** — `bliss-one`, `bliss-gems-one`, `app-bliss-gems`,
  `blissgems-ex`, etc. **The ONLY correct project for this site is `bliss-gems-one`**
  (Firebase Hosting site `bliss-gems-one.web.app` — the real live URL). `bliss-one` is
  a different, unrelated project that happens to have a similarly-named GCP *display
  name* ("BLISS ONE") — it is easy to click into by mistake when searching "bliss" in
  the GCP project switcher, and **nothing in it affects this site's deploys**. A past
  session spent ~6 days debugging a deploy failure entirely inside `bliss-one` (IAM
  roles, Deny Policies, audit logs — all real findings, just on the wrong project)
  before discovering the mistake. The actual root cause was simple: the real deploy
  service account, `github-deployer@bliss-gems-one.iam.gserviceaccount.com` (role
  `roles/firebasehosting.admin`), was missing `roles/serviceusage.serviceUsageConsumer`
  — granting that one role fixed the `firebase deploy` step immediately. **If a GCP
  Console investigation is ever needed again: always run `gcloud projects list` /
  `firebase projects:list` first and confirm you're in `bliss-gems-one` specifically —
  never assume by display-name matching alone.**
- When asked for "link" with no other context, give the Bliss One hub link:
  https://bliss-gems-one.web.app/
- Must stay on the Firebase **Spark (free)** plan — no paid features/APIs. **Explicitly
  reaffirmed Dec 2026** ("ni karna blnze" / "bina blaze") after a separate, concurrent
  Claude Code session had already built a real Claude+MIDAP backend for Directors
  Assistant (`functions/index.js`, merged via PR #297) that assumed Blaze — Blaze was
  then explicitly declined, so that whole Cloud Functions backend is **permanently
  non-functional** as committed: Spark gives Cloud Functions no outbound internet access
  at all (to Anthropic or MIDAP), regardless of secrets. `functions/index.js` still
  exists in the repo (harmless dead code) — do not assume it runs, and do not spend time
  debugging its secrets/deploy unless the user revisits the Blaze decision.
  **Reaffirmed again Jan 2027** ("No blanze plan") — still a firm no, Spark stays.
- **No-Blaze pattern for anything needing a scheduled job or an outbound API call**
  (established Dec 2026 for Orders Live / Petty Cash reminders, see their sections below):
  use a **GitHub Actions scheduled workflow** (`.github/workflows/*.yml`, `on: schedule` +
  `workflow_dispatch`) running a plain Node script in `scripts/<name>/`, authenticated via
  the existing `google-github-actions/auth@v2` step (`GCP_WORKLOAD_IDENTITY_PROVIDER` +
  `GCP_SERVICE_ACCOUNT` secrets, same ones the hosting-deploy workflow already uses) —
  GitHub's own runners have full internet access and no Firebase plan restriction, only
  Cloud Functions are limited. **Critical gotcha confirmed real**: use
  `@google-cloud/firestore`'s `new Firestore({projectId})`, **never** `firebase-admin`'s
  `admin.initializeApp()`/`applicationDefault()` — firebase-admin's own credential loader
  rejects the Workload Identity Federation "external_account" JSON that
  `google-github-actions/auth@v2` writes to `GOOGLE_APPLICATION_CREDENTIALS`, even though
  it's a valid credential (`FirebaseAppError: Invalid contents in the credentials file`).
  `@google-cloud/firestore` uses `google-auth-library` directly, which does support it.
  **GCP IAM Firestore-access blocker — RESOLVED Dec 2026**: for a long stretch, every live
  test of every no-Blaze script (Orders Live, Petty Cash reminders) failed with
  `PERMISSION_DENIED: Missing or insufficient permissions` on Firestore, despite the user
  repeatedly believing/saying an IAM role had already been added. Guessing and re-triggering
  the workflow never converged. What actually fixed it: got an actual GCP Console screenshot
  of `github-deployer@bliss-gems-one.iam.gserviceaccount.com`'s IAM roles (IAM & Admin → IAM,
  **project `bliss-gems-one` selected in the project switcher** — not "BLISS ONE", the
  similarly-named wrong project from the gotcha above) and found it had only `Firebase
  Hosting Admin` + `Service Usage Consumer` — **no Firestore role at all** had ever actually
  been attached, despite prior belief otherwise. Fix: added **`Cloud Datastore User`**
  (`roles/datastore.user`) to that service account via the pencil/edit icon on its IAM row →
  "ADD ANOTHER ROLE" → search "Cloud Datastore User" → Save. Google's own UI said "may take
  a few minutes to become active" — it took about 3-4 minutes to actually propagate; a
  manual `workflow_dispatch` retry a few minutes after saving succeeded, confirmed across all
  three Petty Cash reminder scripts (Overdue, Director PDF, first-entry). **The lesson that
  held throughout**: never trust "I added the role" without an actual IAM Console screenshot
  in hand — this is the second time this exact gap (user believes a role is set, it
  demonstrably isn't) cost significant back-and-forth before being caught by actually looking.
- **Standing rule, explicitly repeated by the user multiple times — treat as inviolable:**
  any change must be scoped ONLY to what was explicitly asked. Never touch, reset, or
  "clean up" existing Users, Doers, Roles, or any other data as a side effect of an
  unrelated change. Never let a change crash the app or lose data — test the actual
  change (jsdom/vm harness at minimum) before pushing, specifically checking that
  existing records/users/roles still load and behave exactly as before. If a change
  risks touching shared data (Universal Users, appRoles, localStorage keys, Firestore
  collections) beyond its own narrow feature, stop and confirm with the user first
  instead of assuming it's fine.
- **Lesson from a real incident (Sept 2026, Stationery Inventory app):** removed a
  function during a cleanup/simplification pass but missed one remaining call site to
  it, plus one orphaned function still referencing deleted state — both were syntactically
  valid (passed a `new Function(s)` syntax check) but threw `ReferenceError` at runtime on
  every page load. **Whenever you remove or rename a function/variable/constant, grep the
  ENTIRE file for that identifier afterward** to confirm nothing else still references
  it — a syntax check alone does not catch a dangling reference to something you just
  deleted. Do this before considering any refactor/cleanup done, every time, no
  exceptions.
- `bliss-gems-one.web.app` itself is blocked by this environment's agent proxy, so you
  cannot browse the live site directly. Verify changes via: (a) jsdom unit tests, (b) a
  local `python3 -m http.server` serving `public/` + Playwright screenshots, (c) GitHub
  Actions deploy status as the source of truth for "is it actually live".

## The ten apps (all in `public/`, all on one Firebase Hosting site)

The hub's "Live Apps" card grid does **not** come from this file or any hardcoded list — it's
read at runtime from `public/apps.json` (`loadLiveAppsRegistry()` in the hub), a shared
registry every browser fetches. An app only shows up there, and gets its own sidebar entry,
once something pushes it into that JSON (via the hub's own GitHub-push-to-deploy flow, or a
manual edit). **As of this file's last update, `public/apps.json` lists 8 apps** — everything
below except Purchase Slip and Sales Panel, which exist in `public/` and are reachable by
direct URL but are not yet in the registry (Purchase Slip is explicitly labelled
"Not live yet — testing only" in its own header; Sales Panel's absence looks like an
oversight rather than a deliberate choice — confirm with the user before adding it, in case
there's a reason it was left out).

1. **Bliss One hub** — `public/index.html` — https://bliss-gems-one.web.app/
   App launcher/dashboard; embeds the other apps in an iframe when opened inline.
2. **Parcel Dispatch & Return** — `public/parcel-dispatched/index.html` —
   https://bliss-gems-one.web.app/parcel-dispatched/
3. **Trip Expense app** — `public/trip-expense-app/index.html` —
   https://bliss-gems-one.web.app/trip-expense-app/
4. **Stationery Inventory** — `public/stationery-inventory/index.html` —
   https://bliss-gems-one.web.app/stationery-inventory/ — Stock In/Out entries against an
   Item master, with low-stock alerts.
5. **Purchase Price Estimator** — `public/purchase-price-estimator/index.html` —
   https://bliss-gems-one.web.app/purchase-price-estimator/ — Director-rate deal entry
   (per-lot, per-director ₹/ct pricing) with an auto-WhatsApp-sent Purchase Slip PDF once
   the Due Date is filled.
6. **Petty Cash** — `public/petty-cash/index.html` —
   https://bliss-gems-one.web.app/petty-cash/ — Issue/receive/spend ledger with an
   accept-or-reject approval queue, Directors' Personal Spend tracking, and auto-WhatsApp
   Director Hisaab PDFs.
7. **Fuel Tracker** — `public/fuel-tracker/index.html` —
   https://bliss-gems-one.web.app/fuel-tracker/ — Still named "Vehicle Tracker" in
   `public/apps.json`/the hub's sidebar — a rename that's only half done (see its own
   section below for the renamed-vs-not detail). Fuel log with mileage/cost-per-km,
   service log, document (RC/insurance/license) expiry alerts.
8. **Directors Assistant** (renamed from "AI Business Assistant") —
   `public/ai-assistant/index.html` — https://bliss-gems-one.web.app/ai-assistant/ —
   Admin/Director-only chat tool that answers a small fixed set of keyword-matched
   questions (open trips, low stock, petty cash balance, today's fuel spend, Busy report
   totals/breakdowns) by reading other apps' Firestore collections read-only, plus
   multiple named Busy accounting-software report uploads (xlsx/xls/csv). Not a real LLM
   integration — see its own section below.
9. **Sales Call Log** — `public/sales-call-log/index.html` —
   https://bliss-gems-one.web.app/sales-call-log/ — Sales call logging (with audio
   recording) plus Pipeline/Leads and Follow-up Reminders tabs, a My Performance tab, and
   a Directors-only Sales Insights/Call Analysis tab. The call log itself is
   **localStorage-only, not synced** — see Shared architecture.
10. **Sales Panel** — `public/sales-panel/index.html` —
    https://bliss-gems-one.web.app/sales-panel/ — Customers/Orders/Calls mini-CRM. **Not
    in the live apps registry** (see the note above this list) — reachable by direct URL
    but has no hub card or sidebar entry.

One more exists in `public/` but isn't part of the ten above:
- **Purchase Slip** (`public/purchase-slip/index.html`) — an explicitly-labelled
  demo/testing app (violet theme, "Not live yet"): item → piece weights → 3 directors'
  rates → adjustment % → final price. Looks like an earlier prototype of Purchase Price
  Estimator's core idea, built standalone rather than extending it — confirm with the user
  before assuming it should be merged into or replaced by Purchase Price Estimator.

One more exists in `public/` but isn't part of the ten above:
- **Orders Live — Directors** (`public/orders-live/index.html`) — a MIDAP-backed dashboard
  for the **Order To Delivery FMS 2** process (built Dec 2026, modelled on a Claude Data
  dashboard the user had already built called "Orders at a Glance", per a shared UI
  blueprint PDF). Admin/Director-only (`appRoles['orders-live']`), same Universal Users
  login pattern as every other app. **Not in `public/apps.json`** — reachable by direct
  URL only, same as Sales Panel.
  - **Only the Overview tab is built** (KPI tiles, new-orders trend, status donut,
    dispatch-due stack, stage/party hbar breakdowns, a day table, a click-to-open
    order-detail drawer with a step timeline) — All Orders / Delays / Dispatch are
    placeholder pages, a deliberate phase-2 scope cut, not an oversight.
  - **Data pipeline is the no-Blaze pattern above**: `scripts/orders-live/refresh.js`
    (run by `.github/workflows/refresh-orders-live.yml`, ~every 15 min) calls MIDAP's
    `fms_filter_data_fetch.php` for the process, groups rows into one order per
    `record_reference` via `buildOrdersSnapshot()`, and writes a single cached snapshot to
    `Firestore orders_live/snapshot` — the page just reads that one doc with a plain
    `onSnapshot`. **MIDAP field-mapping caveat**: `pickField()`'s candidate field names in
    `refresh.js` (due/completed dates, form answers) are best-effort guesses, never
    confirmed against a real MIDAP response (no MIDAP license key was available while
    building this) — check the first real run's logged sample row and adjust if needed.
  - **Still pending** (as of this file's last update, independent of each other): the GCP
    IAM blocker described above (blocks the Firestore write entirely); `MIDAP_LICENSE_KEY`
    GitHub secret status unconfirmed; `orders_live` is a brand-new Firestore collection,
    so if the client-side read 403s, add a security rule for it (see the brand-new
    collection note under Shared architecture).
  - **Do not confuse this with the Claude.ai artifacts of similar name (confirmed Dec
    2026, cost real back-and-forth)** — there are three separate things:
    (A) this repo's own `public/orders-live/index.html` page, described above;
    (B) a Claude.ai artifact literally named **"Orders Live – Directors"** (slug
    `1c4d6a37-44b9-427b-8dde-e4bdb373c8b1`) — a separate, non-repo Claude.ai Dashboard
    page built on a different occasion, refreshed by a Claude.ai scheduled trigger that
    ran an hourly MIDAP pipeline (`trig_01MqJc4osMc6prVxQ1VU2QJD`, Opus model). **Confirmed
    the user does not actually use this one** — its scheduled trigger was **disabled**
    Dec 2026 (not deleted, reversible) to stop wasting Claude.ai weekly usage limit;
    (C) the Claude.ai artifact the user **actually uses day to day**, named
    **"Orders at a Glance – Directors"** (slug `7NW12sap3chz5vDWtsr9g6`) — a proper
    Claude Dashboard-type artifact (datasets live-queried per-reader against MIDAP, no
    GitHub/Firestore involved at all). It already has a **built-in manual refresh**
    (the circular 🔄 icon next to "Updated X mins ago" in its header) — do not build a
    custom refresh button for it; that need is already met by the Dashboard type itself.
    If the user says "Orders Live" or "DB button"/"refresh button" again, confirm which
    of B/C they mean before touching either — B should probably stay disabled/unused.

## Shared architecture

- **Universal Users** = the shared "Doer" login system (simple username/password, not
  Firebase Auth), stored in the Firestore collection `universal_users`, synced live
  across all three apps (each app has its own `pdStartUsersSync()`/equivalent
  `onSnapshot` listener on that same collection). Session key differs per app but the
  underlying user record is shared.
- **`appRoles`** — a field on each Universal User doc, keyed by app-slug, storing a role
  string:
  - `appRoles['trip-expense-app']` → `sales` / `admin` / `accounts` / `director`
  - `appRoles['parcel-dispatched']` → `admin` / `director` (gates that app's Analytics
    Dashboard)
  - `appRoles['bliss-one']` → `admin` / `director` (lets a Staff-Login user get Bliss One
    hub admin access — Manage/Universal Users panels — **without** needing a separate
    Firebase email/password account; this was built specifically to route around
    recurring Firebase Auth pain: forgotten passwords, "email already in use", and a
    Firestore-rules bootstrap deadlock described below).
  - Editable either from Bliss One hub's Universal Users table (`APP_ROLE_OPTIONS` maps
    app-slug → dropdown options) or from each app's own Manage panel.
- **Bliss One hub's admin access has three independent, non-exclusive paths**
  (`refreshAdminAuthStatus()` in `public/index.html`):
  1. `superAdminUnlocked` — the 10-tap secret gesture (see below) + password.
  2. Real Firebase Auth login where `users/{uid}` doc has `role: admin|director`.
  3. Staff Login (`pdLoggedUserId()`) where the Universal User doc has
     `appRoles['bliss-one']` = admin/director.
- **Secret Super Admin gesture** (same pattern in hub + Parcel Dispatch + Trip Expense):
  a small transparent button `#secretAdminIcon` (~22px circle, bottom-right corner,
  `background:transparent;color:transparent`), tap it **10 times within 2.5s** to open a
  password modal. This is the FINAL design after three escalating attempts at a fully
  invisible/blind-typed password field all failed on the user's real phone (root cause
  never fully confirmed — likely mobile keyboard-suppression heuristics). User explicitly
  chose to revert to this reliable-but-slightly-visible version — **do not re-attempt
  blind/invisible entry** unless the user asks again.
- **Cross-app Super Admin propagation**: when the hub opens an app inline (same-origin
  iframe), it calls that app's `silentUnlockSuperAdmin()` via `contentWindow` if the
  hub's own Super Admin is already unlocked — avoids asking for the password twice.
- **Firestore rules gotcha (confirmed real bug, already fixed)**: listing/querying a
  collection requires the caller to already be admin; a single-document `get()` by UID
  does not have that restriction. The original "first signup becomes admin" bootstrap did
  a `collection('users').limit(1).get()` query, which failed for every signup (not just
  non-first ones), leaving Firebase Auth accounts with no Firestore profile at all. Fixed
  by using a single sentinel doc `app_config/first_admin_bootstrap` instead of a
  collection query. If you see "Missing or insufficient permissions" errors again on a
  `users` or similar collection, suspect the same pattern (list/query requiring
  pre-existing privilege) before assuming user error.
- **Testing convention**: for every change, run a jsdom + `vm.runInContext` test (scripts
  live in the session's scratchpad, not the repo — recreate as needed) that loads the
  actual HTML file's inline `<script>` blocks into a stubbed `window`/`firebase` context,
  then asserts DOM state after calling app functions directly. For anything visual,
  cross-iframe, or touch/focus-related, additionally use Playwright against a local
  `python3 -m http.server` in `public/` (Chromium at
  `/opt/pw-browsers/chromium-1194/chrome-linux/chrome`, `--no-sandbox`). Known jsdom/vm
  quirks: top-level `let`/`const` inside `vm.runInContext` code are NOT exposed as
  `context.propertyName` — set them via another `vm.runInContext` call in the same
  context; a Firebase Auth stub's `currentUser` must be a getter, not a plain property,
  to reflect later mutations; `indexedDB` must be stubbed for anything touching the hub's
  saved-apps list.
- **New Firestore collections may not actually be reachable** — this project's Firestore
  security rules only grant access to the collections that already existed when they were
  last written, and a session working from inside one of these apps has no way to open the
  Firebase Console itself to add a new one. Confirmed real for two collections so far: AI
  Business Assistant's Busy-import summary (`busy_import` — a direct unauthenticated read
  returns 403 `PERMISSION_DENIED`) and Sales Call Log's own call log. Both fall back to
  **localStorage instead of Firestore** for that one piece of data as a result — it works,
  but it's per-device, not synced across everyone's browsers, until a human adds the rule
  in the Console. Collections already covered by the existing rules (`te_ledger`,
  `pc_ledger`, `fuel_log`, `sp_customers`/`sp_orders`/`sp_calls`, etc.) sync via Firestore
  normally. **If a new feature needs a brand-new collection, try it, and if reads/writes
  silently fail (no visible error, just nothing happening) or return 403, assume this is
  the cause before anything else** — fall back to localStorage the same way, and tell the
  user a rules change would let it sync properly.

## Parcel Dispatch & Return — specifics

- Two modules, top-level tabs: **📦 PARCEL DISPATCH** / **↩ PARCEL RETURN**
  (`dispatchTabBtn`/`returnTabBtn`, `switchModule()`). Each module has a list view and a
  form view (`dispatchListView`/`dispatchFormView`, `returnListView`/`returnFormView`),
  shown/hidden via `showDispatchFormView()`/`closeDispatchForm()` and the Return
  equivalents.
- **Dispatch has a 6-stage mandatory sequential lock system** (`STAGE_SEQUENCE`, each
  stage lists its field IDs): 1. Basic Dispatch & Preparation → 2. Weight & Checking →
  3. Noting → 4. Recheck & Packing → 5. Final Packing → 6. Courier/Shipping Dispatch. A
  stage must have all its fields filled (`stageComplete`) before it can be locked
  (`lockCurrentStage`, auto-called by `autoLockCompletedStage`); the next stage only
  becomes editable once the previous one is locked (`previousStagesLocked`). Locks live
  in `localStorage[APPROVAL_LOCK_KEY]`, keyed by `parcelId`.
  - `canEditField()` currently gives the Doer who locked a stage a **self-correction
    grace window**: a fixed `STAGE_SELF_CORRECTION_WINDOW_MS` (15 minutes) after locking,
    during which only that same Doer can still edit it; after that, only
    `unlockStageAsAdmin()` (Admin/Super Admin) can reopen it.
  - **RESOLVED**: the user was asked whether to remove this grace window entirely so any
    locked stage needs Admin Unlock immediately, even for the Doer who locked it — they
    said to leave it as-is ("jaisa tha vaisa sai tha"). Do not remove/change this window
    unless the user explicitly asks again.
- **Analytics Dashboard** (renamed from a generic "Dashboard"): gated to Admin/Director
  only via `parcelDashboardAccessAllowed()` (`superAdminUnlocked` OR the logged-in Doer's
  `appRoles['parcel-dispatched']` is admin/director). Role is settable either from the
  hub's Universal Users table or from this app's own Manage → Universal Users tab (a
  small inline "Analytics Dashboard:" dropdown per user card,
  `setParcelDashboardRole()`).
  - It is a **separate page/view**, not inline on the records list: `#dashboardView` is
    a sibling of `#dispatchModule`/`#returnModule` inside `#pdMainContent`. Reached via a
    nav button (`#openDashboardBtnWrap` / `#openDashboardBtn`) placed directly below the
    PARCEL DISPATCH/PARCEL RETURN tabs (visible from either tab), shown/hidden by
    `refreshDashboardButtonVisibility()` (called from `renderHistory()`,
    `renderReturnHistory()`, and `renderDashboard()` itself). `showDashboardView()` opens
    it (hides both modules, calls `renderDashboard()`); `closeDashboardView()` returns to
    whichever module was open before (`pdDashboardReturnModule`).
  - Contents (`renderDashboard()`): stat tiles for a Today/This Week/All Time range
    (`#dashboardRange`) — Dispatched, Pending, Top Courier, Most Active Party, Stuck
    24h+ (always overall, not range-limited), Returns; then three sub-sections, each
    calling its own render function:
    - **Stage-wise Pending Breakdown** (`renderStagePendingBreakdown`) — for every
      currently-pending record, finds the first unlocked stage in `STAGE_SEQUENCE` and
      counts by stage. Live snapshot, no date range — shows the real bottleneck.
    - **Courier-wise Spend** (`renderCourierSpendBreakdown`) — own independent filters
      (courier dropdown, month quick-pick, from/to date) separate from the main
      Today/Week/All range, because accounting needs arbitrary custom periods.
    - **Party-wise Spend** (`renderPartySpendBreakdown`) — identical pattern to
      Courier-wise Spend, grouped by `shipTo` (party) instead of courier.
  - Possible future additions discussed but not yet built (ask before adding more, the
    dashboard shouldn't get overloaded): Doer-wise performance, average turnaround time,
    month-over-month spend trend, daily/weekly trend chart, return-rate %, top N parties
    by volume, courier on-time vs delayed.

## Trip Expense app — specifics

- **`te_ledger` entry types**: `advance` / `additional_advance` / `expense` /
  `transfer_in` / `transfer_out` / `party_cash`. `tripIssued(id)` sums
  advance+additional_advance+transfer_in+party_cash (money in hand); `tripExpense(id)`
  sums expense+transfer_out; `tripBalance(id)` = issued − expense.
- **Company-wide aggregate reports** (Director/Accounts dashboards, Analytics, Bookkeeping
  → Export Report) must filter on the **literal** `advance`/`expense` types only, never
  call `tripIssued()`/`tripExpense()` — those include peer-to-peer transfers and party
  cash, which would double-count money the company itself never issued/spent. This was a
  real bug in `openReport()`, already fixed — if a similar company-wide total looks
  inflated, suspect this exact pattern first.
- **Sales role is hard-locked to the "My Trip" page only**, two enforcement points:
  1. `applyRoleVisibility()`'s `allowed()` closure checks `myRole()==='sales'` **first**,
     before any other check, and only allows buttons with no `data-role`/`data-superadmin`/
     `data-role-or-superadmin` attribute — this overrides `effectiveRole()`'s
     `superAdminUnlocked ? 'director' : myRole()` fold, which would otherwise let a Sales
     account see the whole Admin/Director menu whenever Super Admin is unlocked on that
     device.
  2. The `#admin` page section (and its nav button) start with `class="on"` in the static
     HTML. `applyRoleVisibility()`'s auto-redirect-away-from-a-hidden-page logic only
     considers nav buttons that have a `data-role`/`data-role-or-superadmin` attribute
     (`firstAllowed`) — and "My Trip" deliberately has neither (it's visible to everyone).
     So `firstAllowed` can never become the My Trip button, and a **fresh Sales-role login
     would never get redirected off Admin Control**, silently showing live Admin data on
     first load even though its nav button was correctly hidden. Fixed with an explicit
     early branch: `if(myRole()==='sales'){ if current page isn't 'sales' or an
     appFeatureAccess-granted page, force-click the My Trip nav button; return; }`. Any
     future role-gated page added with no `data-role` attribute (because it should be
     visible to everyone) needs the same explicit-branch treatment, not just a button-hide.
  - An explicit per-user `appFeatureAccess['trip-expense-app']` array (deliberate Admin
    grant) still overrides both checks above.
- **Money breakdown tiles** (My Trip page + Admin's per-trip detail modal, shared markup):
  6 tiles with +/− signs — `COMPANY ADVANCE(+)` `PARTY CASH(+)` `TRANSFER RECEIVED(+)`
  `TRANSFER SENT(-)` `EXPENSE(-)` `BALANCE`. Mobile CSS: the shared `.money`/`.tripMoney`
  "last tile spans full width" rule is scoped to `:last-child:nth-child(odd)` — it only
  fires when the tile count is odd (so it doesn't stretch/misplace a tile on an even grid).
- **"Add Fund From Party Cash"** (final name, after several renames — do not rename again
  without the user explicitly asking): a Sales person self-records cash collected from a
  party to cover expenses; a `party_cash` credit entry, `+` icon matching Add Expense. The
  actual spend is still tracked via a separate Add Expense entry — this is intentional,
  not a bug.
- **Admin Trip Control's name-click filter** scopes the top tiles to one **specific trip**
  (`tripId`), not every trip belonging to that sales person — a person can have multiple
  concurrent trips (e.g. running an Ahmedabad trip and an Udaipur trip at once), and
  filtering by person would wrongly combine them.
- **Add Expense categories**: 24 categories (Hotel, Food, Breakfast/Lunch/Dinner,
  Tea/Snacks, Taxi/Cab, Local Conveyance, Bus, Train, Flight, Fuel, Toll/Parking, Party
  Entertainment, Sample/Gift to Party, Courier/Parcel, Mobile/Internet, Stationery/
  Printing, Porter/Coolie, Labour Charges, Godown/Warehouse, Vehicle Repair, Medical,
  Laundry, Bank/ATM Charges, Misc, Other), each mapped to an accounting ledger head in
  `ledgerHeads.categories`. The field is a searchable `<input list="expCategoryList">` +
  `<datalist>` (not a `<select>`) — typing a brand-new category on Save auto-syncs it to
  `te_settings/expenseCategories` so every other Sales person's dropdown gets it as a
  suggestion too (same self-growing-list pattern as Parcel Dispatch's `courierNames`).
- **Submit Hisaab** WhatsApps a full breakdown (advance, expense, party cash, transfers,
  net receivable/payable) to both Admin/Director **and** the Sales person themselves.
- **Trip Summary PDF** (`sendTripSummaryToDirectors(tripId, extra)`): auto-sent on WhatsApp
  to **both Hitesh Dusad and Nitesh Dusad** when Admin clicks "Close Trip" — looked up via
  `findUserByName()` (case-insensitive `startsWith` match against the shared Universal
  Users `users` array, independent of their per-app role). Contents (`buildTripSummaryHtml`):
  gradient hero banner (green, `.tripPdfHero`), money breakdown, expense-category bars
  (`tripExpenseCategoryBreakdown`), Expense Entries/Proof Rate glance tiles, and an NOC card
  with the settled amount, mode, and a **"Received By"** row (who actually collected/paid
  the balance — `extra.closerName`). Filename: `Trip Summary - <Location> - <TripID>.pdf`.
  Uses the same direct-html2canvas-then-jsPDF pipeline as Purchase Price Estimator's PDF
  (see below) — built from a standalone HTML string (`buildTripSummaryHtml`), not a clone
  of any on-screen panel, since this app has no single "deal form" panel to clone.
- **Reassigning a trip's Doer** (Edit Trip modal, Admin/Director only, same
  `canEditTripDates()` gate): built in response to a real mistaken-issue incident — a
  trip was issued to the wrong Sales Person by mistake. The "Sales Person (Doer)"
  dropdown in `openEditTripModal`/`saveEditTrip` (same active-users list as the Issue
  Advance form) reassigns `trip.salesId`/`salesName` in one step (confirm prompt naming
  both old and new Doer, logged to Activity), **and sends the newly-assigned Doer the
  same WhatsApp notification a fresh Issue Advance would** (`messageTemplates.reassigned`,
  gated by `notifySettings.issued`) — added after the user pointed out the first version
  silently reassigned with no message. Past ledger entries' own `byId`/`byName` (who
  actually performed each past action) are left untouched — only which trip/person the
  trip itself is attributed to going forward changes.
- **"Live Sales Person Trips" (Admin Trip Control) is sorted newest-issue-first**
  (`renderAdminPage`, sorted by `createdAt` descending) — previously rendered in
  whatever arbitrary order Firestore's `onSnapshot` delivered trips.
- **"BOOKED BY" tile** (Bookkeeping Register, `renderAccountsPage`): `markBooked()` now
  stamps `bookedBy`/`bookedAt` on the trip doc (cleared via `FieldValue.delete()` on
  `unmarkBooked()`) and shows a tile with that name once a trip is booked — same visual
  pattern as the existing "RECEIVED BY" tile. Previously who-marked-it was only visible in
  the Activity Log, not on the card itself.
- **Automatic "no spending" Doer check-in** (`autoSendNoSpendingReminders`,
  `NO_SPENDING_GAP_DAYS=2`): built in response to a real incident — a trip had been issued
  2+ days with zero expense entries, and the user manually WhatsApp'd the Doer asking if
  they were facing an app issue or genuinely hadn't spent yet. Automates exactly that:
  same self-checking/dedup pattern as `autoSendOverdueReminders()` (role gate, re-entrancy
  guard, a `lastNoSpendReminderSentAt` date stamp that blocks a same-day resend but
  re-fires every subsequent day the trip is still at zero expenses — not a send-once-ever
  reminder), goes **only to the Doer** (not Admin/Director, matching the user's own manual
  message), stops the moment any expense entry is logged. New `messageTemplates.no_spending`
  (English, matching the existing templates' style) and a `notifySettings.noSpending`
  toggle (Notify settings page, Sales Person group), on by default.

## Stationery Inventory — specifics

- Stock In / Stock Out forms' **Item** field is a searchable `<input list="…"> +
  <datalist>` starting blank (not a pre-filled `<select>` defaulting to whichever item is
  first in the list — that was a real bug: a wrong-item entry could go unnoticed). A
  hidden field tracks the resolved item's real Firestore ID for the existing save logic.

## Purchase Price Estimator — specifics

- **Deal entry**: per-lot, per-director ₹/ct rates (3 directors — editable display names
  `g1Name`/`g2Name`/`g3Name`). `Guess Avg` = average of the live director rates; once a
  deal closes, `Final Rate` is entered manually and all lots' `Final Cost` scale off the
  `Guess Avg → Final Rate` diff %.
- **Deals History filter defaults to "Pending"** on every fresh app load (`let dealFilter
  = 'pending'` + the `active` class on the Pending button in the static HTML, both kept in
  sync) — changed from the old default of "All" so the app always opens on the
  still-open/actionable deals, not a mixed list.
- **WhatsApp-auto-sent Purchase Slip PDF** (fires automatically once the Due Date is filled
  on a deal — no manual Print/Share needed): built via `generateSlipPdfBlob()`, which
  drives **html2canvas 1.4.1 + jsPDF 2.5.1 directly** (loaded as separate CDN libraries,
  NOT via the `html2pdf.js` convenience chain — that chain was the root cause of a
  persistent, hard-to-diagnose "blank PDF" bug fixed in a prior session; see git history
  for `generateSlipPdfBlob` if this pattern is ever touched again). Pipeline: clone
  `#dealFormPanel` off-screen (`buildPdfExportClone()`, `.pdfExportMode` class) → swap the
  on-screen wide lot table for per-lot vertical cards (`buildTransposedItemsHtml()`, full
  director names as row labels, not abbreviated initials) → `html2canvas` capture →
  `canvasHasContent()` sparse-pixel-sample guard (aborts rather than sending a blank PDF)
  → `jsPDF` with the page sized to the captured canvas's own aspect ratio (150mm wide —
  a deliberate mobile/desktop compromise, see code comments) → WhatsApp via GREEN-API
  (`sendFileWA`, `sendFileByUpload` endpoint).
  - **PDF header** (`.pdfExportMode #printHeader`, injected into the clone only inside
    `buildPdfExportClone()` — the physical `@media print` Print Slip keeps its original
    plain look untouched): a gradient hero banner with a "B" logo badge (matching the
    letter-badge pattern every other Bliss app uses — there is no real logo image file
    anywhere in this repo) and the full company name **"Bliss Gems & Minerals"** (not the
    shorter "Bliss Gems"). Current theme: **Slate Gray** gradient
    (`#3A4550` → `#717E8C`) — deliberately different from Trip Expense's green hero so the
    two apps' PDFs are visually distinguishable at a glance. User picked this from ~8
    color options previewed first (amber/gold, royal purple, wine/maroon, navy blue, and
    several grays) — do not change the color again without showing options first, per the
    standing "preview before implementing" pattern below.
  - **Standing pattern for ANY visual/PDF-design change in this app** (established over
    many iterations): always build and send a preview (mockup screenshot and/or an actual
    openable example PDF, e.g. via `weasyprint` in the scratchpad if the real CDN pipeline
    can't run in-sandbox) **before** touching the real file, and wait for explicit
    approval. This was asked for and reinforced repeatedly — don't skip it even for a
    "small" tweak.

## Petty Cash — specifics

- **Three roles** (`appRoles['petty-cash']`): `accountant` / `admin` / `director`. An
  ordinary employee has no role entry at all — they can only submit a spend as a
  **pending entry**, never post directly to the ledger.
- **Two-step spend flow**: an employee's "Add Spend" writes to `pc_pending_entries`, not
  `pc_ledger`, with `status` left unset; `pcAccountantLikeUsers()` (accountant/admin/
  director with a phone number) get notified. One of them Accepts (copies it into
  `pc_ledger` as a normal `out` entry, marks the pending doc `status:'accepted'`) or
  Rejects (`pcRejectPending()`, requires a reason, `status:'rejected'`). `canAddFund()`
  (admin/director) and `canCloseLoan()` (accountant/admin/director) gate the other direct
  actions.
- **Spend categories** (`pc_settings/spendCategories`, `PC_SPEND_CATEGORIES`): each one has
  its own `proofRequired` toggle, editable from the Manage panel — some categories can be
  configured to not need a bill photo at all, others always require one.
- **Notifications** (`notifyHighAmount`, `notifyLowBalance`, `notifyRecipientOfNewEntry`):
  WhatsApp alerts to `masters.alertRecipients` for a high-value entry or the balance
  dropping below a threshold — same GREEN-API pattern as the other apps'
  WhatsApp-sending code. `isPettyCashNoticeExcluded(phone)` lets specific numbers opt out.
- **Directors' Personal Spend** (`directorSpendEntries`/`directorPaymentEntries`/
  `directorBalance`, keyed by director **name**, not a user id — `dirId(name)` just
  slugifies the name) tracks each of the 3 directors' own running balance separately from
  the main ledger, with its own auto-sent (every 3 days) + manual "Director Hisaab PDF"
  (`buildDirectorHisaabPdfHtml`), sent via the same direct html2canvas+jsPDF pipeline
  described under Purchase Price Estimator (`pcPdfCanvasHasContent` is that app's
  `canvasHasContent` guard, same purpose).
- **`isAwaitingVerify`/`isOverdueVerify`**: a ledger `out` entry issued to a specific person
  (`personId` set) is "pending verification" until reconciled; `PENDING_REMINDER_GAP_DAYS`
  controls when it's flagged overdue and eligible for the auto-reminder
  (`maybeAutoSendReminders`, `toggleAutoReminder` for the on/off switch).
- **"Add Fund" (Cash In) is Admin/Director only** (`canAddFund()`) — an ordinary
  Accountant cannot self-serve an Opening Balance entry; Admin/Director must create it,
  then the target person just Accepts it from their own Pending Accept panel. Came up
  during the Dec 2026 rollout: the user initially expected the Accountant (Amit Yogi) to
  enter his own opening balance, which this role gate blocks by design.
- **First-rollout WhatsApp reminder** (`scripts/petty-cash/remind-first-entry.js`, run by
  `.github/workflows/remind-petty-cash-first-entry.yml`, ~every 10 min, Dec 2026): reminds
  one named Doer (currently "Amit Yogi", set via the workflow's `REMIND_TARGET_NAME` env,
  matched case-insensitively against `universal_users`) to accept their Opening Balance
  entry, and **stops on its own the moment `pc_ledger` has any document at all** — a
  one-time rollout nudge, not a recurring feature. Same no-Blaze
  GitHub-Actions-plus-`@google-cloud/firestore` pattern as Orders Live (see above), reusing
  the same `sendMessage`/phone-normalization shape as `sendRawWA()` in this app's own code.
  Needs two GitHub secrets not otherwise used elsewhere in this repo:
  `GREEN_API_INSTANCE_ID`, `GREEN_API_TOKEN` (the same GREEN-API account already
  configured inside this app itself) — status still unconfirmed as of this file's last
  update (the GCP IAM blocker that used to also block this one is now fixed, see above -
  this script's remaining blocker, if any, is specifically these two secrets).

## Fuel Tracker — specifics

- **Folder renamed from `vehicle-tracker` to `fuel-tracker`, but the user-facing name is
  only half-migrated**: `public/apps.json` and the hub's sidebar still list it as
  "Vehicle Tracker" (see "Fuel Tracker label rename" in git history for what was and
  wasn't changed) — don't assume the display name matches the folder/slug.
- Two logs, both regular Firestore collections (not the localStorage-fallback pattern):
  `fuel_log` (fill-ups, `meterBefore`/`meterAfter` → `entryDistance`/`entryCostPerUnit` for
  a per-fill cost-per-km) and `vehicle_service_log` (servicing). Settings doc
  `fv_settings/masters` holds the vehicle list, payment modes, and per-vehicle service/
  cleaning/document metadata.
- **Documents tab** (`renderVehicleDocuments`/`renderAllDocumentsTable`): per-vehicle RC,
  insurance, and **driving license** photos with expiry dates; `computeDocAlerts`/
  `docDaysLeft` surface what's expiring soon. Redesigned with Download buttons on photo/
  proof viewers — same small UX addition made across Trip Expense and Petty Cash's proof
  viewers at the same time (see git history around that commit if touching any of the
  three apps' photo-viewer modals).
- **Reminders**: `computeServiceReminders`/`renderServiceReminders` (service due) and
  `computeCleaningReminders`/`renderCleaningReminders` (weekly, anchored to
  `mostRecentMonday()`) are independent of the mileage alerts
  (`computeMileageAlerts`/`renderMileageAlerts`, flags a vehicle whose cost-per-km has
  drifted up).
- **Vehicle Cost Report** (`buildVehicleCostReportHtml`, `vehicleCostReportCanvasHasContent`):
  a per-vehicle PDF over a custom date range (`resolveCostDateRange`/`setCostRangeQuick`/
  `setCostRangeCustom`), same direct html2canvas+jsPDF pattern as Purchase Price
  Estimator/Petty Cash's PDFs.
- **Monthly Trend chart** (`renderMonthlyTrend`, `lastNMonthKeys`/`monthLabel`) is a
  hand-rolled chart (no library) with its own hover tooltip (`showTrendTip`/`hideTrendTip`)
  — follow this same approach rather than introducing a charting library if another app
  ever needs a similar trend view.

## Directors Assistant — specifics

- **Renamed from "AI Business Assistant"** to **"Directors Assistant"** (title, brand,
  gate text in `public/ai-assistant/index.html`, and the `name` field in
  `public/apps.json` that drives the hub card/sidebar label) — folder/slug/URL
  (`public/ai-assistant/`, `/ai-assistant/`) and all function/variable names are
  unchanged, only the user-facing name changed. If older notes or git history refer to
  "AI Business Assistant", that's this same app.
- **Not a real LLM / no AI API call anywhere** — despite the (new) name, `answerQuestion()`
  is a plain `if(q.includes(...))` keyword router over a handful of hardcoded intents
  (open trips, stationery low stock, petty cash balance, today's fuel expense, Busy
  report totals/breakdowns). A question outside those gets a fixed "I can only answer
  these for now" reply. If the user asks for it to "understand more" or "answer
  anything", that means adding more keyword branches to `answerQuestion()`, not
  integrating a real model, unless they explicitly ask for the latter (which would need
  its own API key/billing decision — this project must stay on Firebase's free Spark
  plan, see above, but a separate LLM API is a different billing surface entirely and
  would need explicit sign-off). **Confirmed again in a later session**: user explicitly
  chose "Free rahe, keywords badhao" over a paid LLM — keep this free/keyword-based
  unless they say otherwise.
- **Read-only cross-app queries** (`liveTeTrips`/`liveSiItems`/`livePcLedger`/
  `liveFuelLog`): plain `.get()` reads (not `.onSnapshot()`) against other apps'
  collections (`te_trips`, `si_items`, `pc_ledger`, `fuel_log`) — this app never writes to
  any of them.
- **Busy accounting software export — now supports multiple named reports**, not just one:
  `parseBusySheet(arrayBuffer)` uses the **SheetJS/XLSX** library (loaded via CDN,
  `cdnjs.cloudflare.com/.../xlsx.full.min.js`) to parse any of `.xlsx`/`.xls`/`.csv`
  (replaced the old naive CSV-only string-split `parseBusyCsv`), auto-detecting an
  amount column and an optional label/grouping column for a top-10 breakdown. Each
  upload is named by the user (e.g. "Sales Register", "Purchase Register") and stored in
  `BUSY_IMPORTS_KEY='ai_busy_imports'` (a map keyed by `busyReportKey(name)`) — uploading
  the same name again refreshes that report instead of duplicating it. A chat question
  naming a specific report answers about that one; with exactly one report uploaded it
  answers about that one regardless of name; with 2+ reports and no name match it lists
  all of them instead of guessing. A 👁 view button per report (`viewBusyReport`) shows
  the total/row-count/top-10 breakdown — honest in the modal itself that only this
  summary is stored, not the full raw file (still localStorage, not Firestore — see the
  Shared architecture note on `busy_import` not being rules-covered).
  - **Known real bug, already fixed**: `parseBusySheet` was initially handed the raw
    `ArrayBuffer` from `FileReader.readAsArrayBuffer` directly, but `XLSX.read`'s
    `type:'array'` needs a byte-indexable `Uint8Array` — this silently failed to parse in
    a real browser (a jsdom test using the real `xlsx` npm package did NOT catch it,
    since that package's own `XLSX.write(...,{type:'array'})` output was already a
    `Uint8Array` — only a real-browser Playwright test surfaced it). Fixed with
    `new Uint8Array(arrayBuffer)`. If this pattern is ever touched again, verify with a
    real browser, not just jsdom.
- **Gated to Admin/Director only** (`isAiAdmin`) — a logged-in user with no
  `appRoles['ai-assistant']` of admin/director sees a "Directors Only" gate screen, not
  the chat.

## Sales Call Log — specifics

- **The call log itself is localStorage-only** (`CALL_LOG_KEY='scl_call_log'`, per-device,
  not synced) — see the Shared architecture note above for why. Everything else UI-visible
  (pipeline stage overrides, follow-up reminders, call targets) is also localStorage
  (`PIPELINE_OVERRIDE_KEY`/`FOLLOWUP_KEY`/`CALL_TARGETS_KEY`) by the same constraint, not
  just the call log.
- **Sidebar + bottomNav navigation** (same component/CSS as Petty Cash's left nav — grouped
  buttons, active = mint background + green left border; replaced an earlier top-tab nav
  per the user's explicit request to match Petty Cash's look). `goPage(id)` toggles `.on`
  on `.sclPage` divs and on every `[data-page]` element (covers both the sidebar button and
  its bottomNav twin via one shared class, not a unique ID per button). Two groups:
  - **Operations**: 📞 Call Log (entry form + history, with audio recording +
    `getAudioDuration`), 📈 Pipeline (`computePipelineLeads`/`pipelineCardHtml`, a lead's
    stage defaults from its last call's outcome via `defaultStageForOutcome` but can be
    manually overridden), ⏰ Follow-ups (`computeFollowups`/`followupCardHtml` -
    Overdue/Aaj/Upcoming buckets from the reminder date set on a Pipeline card; Won/Lost
    leads are excluded even with an old reminder still set).
  - **Insights**: 📊 My Performance (`renderMyPerformance` - always the viewer's own data,
    ignoring the shared filter), and two Directors-only tabs sharing one `.directorsNavBtn`
    class (both hidden/shown together, both redirect to My Performance if access is lost
    while open — see `refreshDirectorsTabVisibility()`), gated the same
    `canViewAllSales()` way (`appRoles['sales-call-log']` admin/director, or the
    Preview-as-Director toggle):
    - 👑 **Directors**: Call Analysis Overview + a large set of Sales Insights sections
      (`renderSalesInsightsHtml`), topped by a **Smart Coaching Flags** section
      (`computeSalesPersonCoachingFlags`) — per-Sales-Person 🔴/🟠/🟢 flags turning the
      Leaderboard/breakdown numbers into plain-language "what to discuss with this
      person" bullets (negative-call ratio ≥30%, a declining win-rate trend, a topic
      recurring ≥2× specifically in calls that showed resistance — deliberately excludes
      topics from friction-free calls so a successful close's "Decision" topic doesn't
      wrongly flag — or behind the weekly call target; an all-clear green flag when none
      apply). Then outcome leaderboard, objection→outcome correlation, deal-size trend,
      stuck leads, follow-up speed, monthly/lost-rate trends, top parties by volume,
      client-wise and per-sales-person breakdowns. Each Insights section (and each
      Pipeline/Follow-ups stage section) is colour-coded independently via the shared
      `insightSectionHtml(icon, accent, accentbg, title, bodyHtml)` helper (see
      "color-code each Director Insights section" in git history if adding another
      section — match that pattern, don't reintroduce a single flat colour).
    - 🎙 **Recordings** (`renderRecordingLibrary`): a searchable library of every call that
      has a recording (own free-text search box on top of the shared Sales
      Person/date filter bar), each as its own bordered `.recLibCard` (an earlier version
      copied an undefined `class="item"` from Sales Panel's code and had no visible
      separation at all — if a list ever looks flat/cramped again, check for exactly this:
      a class copied from another app's code that isn't defined in this file's CSS).
      Reuses the existing ▶ Play (`playRecording()`/`photoModal`) and 🧠 Analysis
      (`callAnalysisCardHtml()`/the shared `callsExpanded` state) UI rather than
      duplicating it.
- **Call Analysis card color**: the dark "call intelligence" card (`callAnalysisCardHtml`,
  `sentimentPillHtmlDark`) is **Teal/Mint** (matches the app's own brand palette) — was
  dark navy, then briefly Deep Purple, before the user asked to see more options and
  picked Teal/Mint for brand consistency. **Sales Panel has the exact same dark-card
  pattern** (`sentimentPillHtmlDark`/`callAnalysisCardHtml` in `public/sales-panel/
  index.html`) as a separate, independent implementation (not shared code) — it was
  updated to match this same Teal/Mint, but if this card's color is ever changed again,
  remember to also update Sales Panel's copy or explicitly confirm leaving it out of sync.
- **`analyzeCallNote(note)`** is simple keyword/sentiment heuristics on the free-text call
  note (not a real NLP/LLM call, same caveat as Directors Assistant above) — drives the
  sentiment pill and the objection-outcome insight.
- **"Preview as Director" toggle** (`sclPreviewAsDirector`/`sclTogglePreviewAsDirector`,
  `SCL_PREVIEW_KEY`): lets anyone self-service-preview the Directors tab without actually
  having the role — a deliberate convenience, not a security hole, since the real gate is
  still `canViewAllSales()`/`appRoles` server-side-equivalent data access (the toggle only
  affects what this one browser *shows*, not what it can *read*).
- **Admin/Director Demo Data** (`renderDemoDataActions`/`sclClearDemoData`): seeds fake
  call-log rows for trying out the Insights sections before real data exists — make sure
  any new Insights section is exercised against this demo data path too, not just live
  rows, since that's how it'll first get reviewed.
- **Mobile header overlap bug (fixed)**: the header's `<b>Sales Call Log</b>` brand title
  wrapped to 2 lines on narrow phones, and the header-right button group (Preview toggle +
  user badge + Logout) couldn't fit alongside it in the header's old *fixed* 68px height —
  both visually overflowed and collided with the nav bar underneath. Fixed by giving
  `header`/`.head` an automatic height (`flex-wrap` instead of a fixed `height:68px`) and
  wrapping `<header>` + `.navBar` together in one `#topBar` sticky container, so the nav
  bar no longer depends on a hardcoded `top: 68px` offset that assumed a single-line
  header. If a future header/nav addition looks cramped or overlapping on a narrow
  screen, check for this same pattern again (a fixed-height sticky element whose content
  can wrap).
- **Enterprise-readiness gap analysis** (discussed when asked what a multinational
  company would find missing): the Pipeline, Follow-ups, and Recordings tabs, and the
  Smart Coaching Flags section, above were built in direct response to gaps raised here.
  Still **not** built (raised but not asked for yet — confirm before building): an
  Admin/Settings tab (targets/categories/outcomes in one place),
  phone/WhatsApp/email/calendar integrations, and an audit/edit-history log. The bigger
  structural gaps (localStorage-only data per device, keyword-only "AI" analysis,
  Spark-plan scale limits, weak auth) are architectural and were explained to the user as
  honest trade-offs, not something to silently start fixing.

## Sales Panel — specifics

- Mini-CRM: **Customers** (`sp_customers`, auto-created on first order via
  `findOrCreateCustomer` if the typed name doesn't match an existing one), **Orders**
  (`sp_orders`, status one of quotation/pending-payment/paid — `orderIsPaymentPending`),
  **Calls** (`sp_calls`, with its own sentiment pill, same pattern as Sales Call Log's but
  a separate, simpler implementation — the two apps' call-logging code was not unified).
- Unlike Sales Call Log, this app's collections (`sp_customers`/`sp_orders`/`sp_calls`) are
  **regular Firestore**, not localStorage — they predate whatever rules gap affects the
  newer apps (see Shared architecture note above).
- **Not in `public/apps.json`** — reachable by direct URL only, no hub card/sidebar entry.
  Looks like an oversight (nothing in the code marks it "demo/testing" the way Purchase
  Slip's header does) rather than deliberate — flag this to the user rather than silently
  adding or leaving it out if the topic comes up.

## Purchase Slip — specifics

- Explicitly labelled **"Demo Testing Purchase Item Slip — Not live yet"** in its own
  header and page title — treat it as a prototype, not a production app, unless the user
  says otherwise.
- Core idea overlaps heavily with Purchase Price Estimator (item → piece weights → each of
  3 directors gives a rate per piece → average → adjustment % → final price) but is a
  **separate, independent implementation** (`ps_purchases`/`ps_settings` collections, its
  own violet colour theme deliberately different from the shared Bliss teal/mint, its own
  director-label editing in Manage → Director Labels) — not a shared component, not kept
  in sync with Purchase Price Estimator's own pricing logic. A pricing-formula fix in one
  does not apply to the other.
- `computePurchaseCalc`: each director's own average (across all their filled-in piece
  rates) is computed first, **then** those 3 director-averages are averaged together for
  the overall rate — not a single flat average across every rate from every director. If
  ever asked to "fix" Purchase Slip's average to match Purchase Price Estimator's, confirm
  which of these two averaging approaches is actually wanted; they give different numbers
  whenever directors didn't rate the same number of pieces.

## Bliss One hub — specifics

- **Mobile horizontal-overflow bug (fixed)**: `.shellWrap{align-items:flex-start}` only
  affects vertical alignment in the normal desktop row layout; the `max-width:900px`
  media query switches `.shellWrap` to `flex-direction:column` without also correcting
  `align-items`, so on mobile `align-items:flex-start` became a **horizontal sizing**
  rule — flex children shrink-to-fit their widest descendant instead of stretching to the
  viewport width. The Manage panel's Universal Users table (`min-width:760px`, always
  present in the DOM regardless of whether that panel is open) was the widest descendant,
  stretching the whole page to ~800px in a 375px viewport. Fixed with
  `align-items:stretch` on `.shellWrap` inside that same mobile media query. If a future
  mobile layout looks stretched/cut-off again, check for exactly this pattern: a flex
  container whose `align-items` value only makes sense for its desktop axis.

- **Manage — Users** panel merges what used to be separate "Staff Accounts" (Firebase
  Auth admins) and "Universal Users" (Doers) into one modal with tabs
  (`setHubAdminPanelsVisible()`, `umShowTab()`), reachable via any of the 3 admin-access
  paths described above.
- Universal Users table columns: Name, Username, Mobile, **Email**, Password, Status,
  **App Access/Role** (per-app checkbox + role dropdown — only apps with a role system,
  i.e. `trip-expense-app` and `parcel-dispatched`, get the extra dropdown; other apps
  just get the access checkbox), **Bliss One Role** (dedicated dropdown, always
  rendered, values No Access/Admin/Director), Action.
- **Bulk Import**: `UU_BULK_IMPORT_SAMPLE` (hardcoded from an uploaded staff-list PDF) +
  `uuFillBulkImportSample()` / `uuBulkImportEmails()` — matches existing Universal Users
  by exact case-insensitive name and backfills their email field; reports unmatched names
  separately. Does not create new users.

## Known unresolved / pending items (as of this file's last update)

1. **Feature Access Control** (per-Doer, per-section/feature visibility toggles within
   Parcel Dispatch, e.g. hiding specific stage sections or Notification Control from
   specific Doers) — a concrete proposal was given once but the user moved on to other
   requests without confirming. Do not build without re-confirming scope first.
2. **Trip Expense App has no way to backdate an expense** — `submitExpense()` always
   stamps `at:new Date().toISOString()` and the Add Expense modal has no date field
   (Category/Amount/Paid To/Bill/Remark only). A date-picker fix was proposed to the user
   but never confirmed — don't add it without the user explicitly saying to.
3. **Sales Panel is missing from `public/apps.json`** (see "Sales Panel — specifics" above)
   — looks like an oversight, not deliberate, but hasn't been confirmed with the user
   either way. Flag it if the topic comes up rather than silently adding or leaving it out.
4. ~~GCP IAM Firestore-write role for `github-deployer@bliss-gems-one`~~ — **RESOLVED
   Dec 2026**, see the full writeup above. It needed `Cloud Datastore User`
   (`roles/datastore.user`), which had never actually been attached despite repeated belief
   otherwise; confirmed working across Overdue/Director-PDF/first-entry reminders.
5. **`ANTHROPIC_API_KEY`/`MIDAP_LICENSE_KEY`/`GREEN_API_INSTANCE_ID`/`GREEN_API_TOKEN`
   GitHub secrets** — all pending/unconfirmed as of this file's last update (the GCP IAM
   blocker that used to also sit in front of these is now fixed, see above). Directors
   Assistant's real backend needs the first two (but is permanently non-functional
   without Blaze regardless, see above); Orders Live needs the second; the Petty Cash
   first-entry reminder needs the last two. Note: the Director PDF and Overdue reminders do
   NOT need `GREEN_API_INSTANCE_ID`/`GREEN_API_TOKEN` as secrets - they read GREEN-API
   credentials straight from Firestore `app_config/greenapi`, the same doc the live app
   itself uses, and both are confirmed working end-to-end already.
6. **`functions/index.js` (Directors Assistant's real Claude+MIDAP backend, PR #297) is
   permanently non-functional** per the explicit no-Blaze decision above — don't try to
   get it deployed/working without the user first reversing that decision.

## Style reminders specific to this project

- These are small internal ops tools for a gems/minerals trading business — keep changes
  scoped and pragmatic, mirror existing patterns (e.g. new spend-breakdown sections
  should look and behave exactly like Courier-wise Spend, not reinvent the UI).
- Firestore/localStorage dual-storage pattern is used throughout (localStorage as the
  fast/offline source of truth for rendering, Firestore for cross-device sync) — when
  adding a new data-driven section, read from `localStorage` the same way existing
  sections do, not directly from Firestore.
