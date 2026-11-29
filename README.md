# RISA Labs Growth APM Assignment: Sponsorship Growth Center

**Shivam Kumar** (Roll No. 23035056), IIT (BHU) Varanasi · **Challenge B: Sponsorship Growth** (maximise sponsorship cash collected before the festival)

| Deliverable | Where |
|---|---|
| 3-slide strategy deck | `Shivam_Kumar_23035056_RISA_Growth_APM_Strategy.pdf` |
| Working product (dashboard + campaign/task management + embedded AI analyst) | `index.html`: one self-contained file, deployed on Vercel (see **Setup**) |
| This README | research, assumptions, calculations, sources, framework, setup, tools, tests, limitations |

---

## 1. TL;DR

- **The 2025 data has one big finding.** Three warm channels (Warm Partner Introductions, Creator Network Referrals, Partner Interest Form) produced **100% of the ₹22.4L confirmed value (24 of 24 partnerships) using 17.7% of outreach effort**. Cold Brand Discovery Email used **53.4% of effort** and produced **0 partnerships**, with an 8% opt-out rate. LinkedIn and Past Conversation Revival also produced 0.
- **Target for CampusFest 2026 in Bengaluru:** **₹42L sponsorship cash collected before the fest (base)** and **₹83L (stretch)**. If we repeat the 2025 playbook, we collect about ₹14L. Both targets are built bottom-up from 2025 conversion rates for each channel.
- **Bets, in ranked order:** (1) Partner Re-Up, (2) Cash-First Deal Desk, (3) Warm Graph referral engine. These are the double-down bets. Then two capped tests: (4) Sponsor Storefront and (5) Talent Partner packages. **Rejected:** mass cold email, Revival, in-kind deals above 10%, and "title-sponsor-or-bust".
- **Product:** a command center that recomputes every metric from the raw records at any as-of date. It shows rule-based SCALE / CHANGE / STOP verdicts and flags leaks, idle deals and overdue cash. Opportunities, campaigns, qualification, payments, targets and tasks are all editable and the edits persist. An **AI Growth Analyst** answers through 17 data tools and shows its evidence. It says when the data can't answer, and it drafts actions that change data only after the user clicks **Confirm**.

---

## 2. Choices and research

### Why Challenge B
- The dataset contains a clear causal story that I can act on (section 3). Sponsorship is also a B2B pipeline problem (prospects → qualification → proposal → negotiation → cash), which is the same growth motion as selling an enterprise product.
- The challenge's metric is **cash collected**, not "confirmed value". The dataset itself warns that confirmed value is *not* bank receipt, and one 2025 partner withdrew after confirming. So the strategy treats collection as a lever of its own (Bet 2).

### Why Bengaluru (Tier 1)
| Claim | Source |
|---|---|
| Bengaluru Urban has the most colleges of any district in India: 1,106 (AISHE 2021-22) | The South First / PTI; Statista |
| Bengaluru startups raised $4.6B+ across ~300 deals in 2025, the most of any Indian city. That is the densest pool of Gen-Z-facing brand budgets (D2C, fintech, edtech, quick-commerce) | Inc42 |
| Precedent for the stretch: IIM Bangalore's fest Unmaad collected ₹80L in sponsorships | India Today (2014) |
| Title-deal benchmark: Mood Indigo (IIT Bombay) raised ~₹50L, of which ~₹15L came from the title sponsor | DNA India |

Mumbai was the runner-up: it has the media/FMCG headquarters and the largest fests. But the brands that behaved like 2025's winners (D2C, personal care, consumer apps) are concentrated in Bengaluru.

---

## 3. What the 2025 data says (sourced, as of 2025-04-20 end of day IST)

Computed by the app engine and independently re-computed in pandas (`tests/verify.py`).

| Metric | Value |
|---|---|
| Brands researched / contacted | 180 / 180 |
| Brands replied / positive / meeting held | 109 / 74 / 60 |
| Qualified brands (latest status) vs goal | **60 / 55** (revised plan from 15 Mar) |
| Confirmed partnerships vs goal | **24 / 28** |
| Confirmed value | **₹22.4L** = ₹20.0L cash + ₹2.4L in-kind (avg ₹93,333) |
| Open opportunities at end | 26 worth ₹14.4L, **all idle >14 days** (median 51.5 days; median 42.5 days on fest eve) |
| Median won-deal cycle (first stage version → confirmed) | **10 days** |
| Confirmed then withdrawn | 1 (Cobalt Learning, ₹80K) |
| Qualified brands that never got an opportunity | **18** (12 of them from the warm channels) |
| Opportunities opened on brands *not* qualified | 15 (none of them won) |

**By campaign** (touches by interaction campaign; qualification by the latest record's campaign; opportunities by originating campaign):

| Campaign | Effort share | Brands touched | Replied | Qualified | Opps | Won | Value | Verdict |
|---|---|---|---|---|---|---|---|---|
| Warm Partner Introductions | 3.6% | 8 | 8 | 8 | 9 | 8 | ₹7.85L | SCALE (n=8, low sample) |
| Creator Network Referrals | 7.6% | 19 | 19 | 15 | 9 | 9 | ₹7.85L | SCALE |
| Partner Interest Form | 6.5% | 17 | 17 | 13 | 7 | 7 | ₹6.70L | SCALE |
| Brand Leader LinkedIn | 16.9% | 37 | 30 | 10 | 12 | 0 | ₹0 | CHANGE (reply 81%, never closes) |
| Past Conversation Revival | 12.0% | 20 | 10 | 7 | 10 | 0 | ₹0 | STOP |
| Brand Discovery Email | 53.4% | 91 | 34 | 7 | 11 | 0 | ₹0 | STOP |

Other patterns:
- **6 of 8** lost or withdrawn deals had their proposed value *raised* during negotiation, for example ₹1.25L → ₹1.35L before being lost. **0** won deals changed value. The data has no loss-reason field, so this is a pattern and not proof of cause.
- Kabir Shah owns 126 of the 180 brands and both cold-email campaigns. That is a capacity misallocation, not a people problem.

---

## 4. Target model (Slide 1): calculations and assumptions

Formula per line: **deals = prospects × P(qualify) × P(win | qualified)**; **confirmed cash = deals × average deal**. Then **collected = Σ confirmed cash × collection rate**.

### Base case (₹41.8L collected)
| Line (bet) | Prospects | Qualify | Win | Avg deal | Deals | Confirmed cash | Evidence |
|---|---|---|---|---|---|---|---|
| Re-Up: renew 2025 cash partners | 20 | 100% | 50% | ₹1.10L | 10.0 | ₹11.00L | 20 cash partners exist (sourced). The 50% renewal rate is an **assumption** |
| Warm Graph: alumni/partner intros | 25 | 80% | 60% | ₹0.98L | 12.0 | ₹11.76L | SC02 2025: 8/8 qualified, 8/8 won, avg ₹98K. **Haircut** for n=8 |
| Warm Graph: creator referrals | 30 | 75% | 55% | ₹0.87L | 12.4 | ₹10.77L | SC05 2025: 79% qualified, 60% of qualified won, avg ₹87K |
| Storefront: self-serve inbound | 35 | 70% | 50% | ₹0.80L | 12.3 | ₹9.80L | SC04 2025: 76% qualified, 54% won, avg ₹96K, lowered for entry tiers |
| Talent: HR-budget packages | 15 | 40% | 50% | ₹1.50L | 3.0 | ₹4.50L | New segment: **assumption only** |
| Cold outbound, ICP-only | 80 | 10% | 30% | ₹0.55L | 2.4 | ₹1.32L | SC01 2025: 8% qualified, 0 won. Kept small |
| **Total** | 205 | | | | **52.0** | **₹49.15L** | × **85%** collected = **₹41.77L** |

### Stretch case (₹82.9L collected)
Re-Up 65% at ₹1.15L (₹14.95L) · intros 35 × 80% × 65% (₹17.84L) · creators 40 × 75% × 60% (₹15.66L) · storefront 50 × 70% × 55% at ₹85K (₹16.36L) · talent 25 × 40% × 60% (₹9.0L) · cold ₹1.32L · **one title sponsor at ₹15L** (6 shortlisted × 50% × 33%; ₹14.98L). The total is **₹90.1L** confirmed × **92%** collected = **₹82.9L**.

### Baseline (rerun 2025)
₹20.0L confirmed cash × **70%** collected before the fest (assumption: no advance terms) = **₹14.0L**.

### Capacity and timeline checks
- 52 deals ≈ 5 closers × ~9 deals + self-serve storefront deals. In 2025, 3 opportunity owners closed 24 in about 12 weeks. The stretch case needs ~8 closers (recruit from the fest team).
- A 14-week window (T-14w → T-0) against a 10-day median won cycle. Last proposals go out by T-4w. Balance is due T-5d.

### Assumptions register (what is *not* in the data)
| Assumption | Value | How it gets tested |
|---|---|---|
| Renewal rate of 2025 partners | 50% base / 65% stretch | Re-Up signal: meetings booked of 20 by T-12w |
| Collection rate before fest | 70% baseline → 85% base → 92% stretch | Deal Desk signal: % of advances paid ≤7 days |
| HR-budget segment conversion | 40% × 50% | 5 pilot pitches by week 4 |
| Warm-channel volumes next year | 25 intros, 30 creator referrals, 35 inbound | Intros/week, storefront form rate |
| Haircuts on small samples | intros 100% → 60% win | Watch intro → qualified ≥60% |

---

## 5. Prioritization (Slide 2)

**Framework: Score = incremental ₹L × confidence ÷ effort (1–3).** Confidence is 0.8 when the 2025 data directly shows the effect, 0.5 when it is partly evidenced, and 0.3 when it rests on assumption alone. Incremental cash is measured against the ₹14.0L baseline at a 70% collection rate. The collection uplift (70% → 85% on ₹49.15L = ₹7.37L) is credited **only** to the Deal Desk, so no rupee is counted twice.

| # | Bet | Incremental | Conf. | Effort | Score | Budget | When |
|---|---|---|---|---|---|---|---|
| 1 | Partner Re-Up: renew first, with a proof-of-performance pack and 8% off for full prepay | ₹11.0L × 0.7 = **+₹7.7L** | 0.5 | 1 | **3.9** | ₹30K | T-14w → T-10w |
| 2 | Cash-First Deal Desk: 50% advance at signing, proposal ≤48h after qualifying, kill deals idle 21 days | ₹49.15L × 15pp = **+₹7.4L** | 0.5 | 1 | **3.7** | ₹15K | always on |
| 3 | Warm Graph: 5% finder's fee (cap ₹5K) per signed intro from creators, alumni and partners | (₹22.53L − ₹13.65L) × 0.7 = **+₹6.2L** | 0.8 | 2 | **2.5** | ₹1.0L, paid on success | T-13w → T-3w |
| 4 | Sponsor Storefront: fixed-price tiers, instant proposal, pay-to-reserve | (₹9.8L − ₹6.35L) × 0.7 = **+₹2.4L** | 0.5 | 2 | **0.6** | ₹45K | build by T-12w |
| 5 | Talent Partner: hiring challenges and résumé books sold to startup HR budgets | ₹4.5L × 0.7 = **+₹3.2L** | 0.3 | 3 | **0.3** | ₹30K | pilot T-12w → T-8w |
| – | Cold outbound restricted to an 80-brand ICP list | +₹0.9L | | | | ₹20K tooling | |

The sum of increments is ₹27.8L. Adding the ₹14.0L baseline gives **₹41.8L** (it reconciles with Slide 1). The 2025 warm-channel cash used above is ₹6.40L (SC02) + ₹7.25L (SC05) for Warm Graph and ₹6.35L (SC04) for the Storefront. In-kind value is excluded.

**Explicit bets.** Double down on 1–3: ₹21.3L of the ₹27.8L increment for ₹1.45L of budget. Test 4–5 small: a ₹75K cap with kill dates. **Reject** mass cold email (53% of 2025 effort, 0 wins, 8% opt-out), Revival (0 of 10 deals), in-kind deals above 10% of inventory (they don't count as cash), and title-sponsor-or-bust (a binary outcome; kept as a stretch option with one owner). **Dependencies:** Re-Up needs activation proof from the attendee team. Re-Up and Warm Graph share closers (cap: 5). The Storefront reuses the Deal Desk's payment links.

---

## 6. Experimentation (Slide 3)

| Bet | Critical variable · risk | Early signal | Scale | Change | Stop |
|---|---|---|---|---|---|
| Re-Up | Renewal rate · no ROI proof | Meetings booked of 20 by T-12w | ≥50% booked and ≥30% verbal → 2-year deals | <20% verbal → impact pack + early-bird | <25% reply by T-11w → move owners to Warm Graph |
| Deal Desk | Advance paid ≤7 days · confirmed ≠ cash | % of advances on time; deals idle 14+ days | ≥80% → advance gates activation slots | 60–80% → payment links + 3 reminders | <60% → founder calls; idle 21 days → close-lost |
| Warm Graph | Intro fit · low-fit intros clog closers | Intros/week; intro → qualified | ≥6/week and ≥60% → raise the fee cap | qualified <40% → tighten the brief | <2/week after 3 weeks → alumni mixers |
| Storefront | Pricing · browsers, not buyers | Visitor → form; form → qualified | ≥3%, ≥50%, 1 paid in 14 days → double ads | Forms but no payments → re-price | 0 forms after ₹10K → keep page, stop ads |
| Talent | HR access · slow HR cycles | Qualified of 5 pilot pitches | ≥2 by week 4 → 3-tier package | 1 → bundle with a tech event | 0 → drop this edition |

**Forecast backtest (honesty check).** On 2025-03-15 data, the app's evidence-weighted forecast said **27.1** partnerships. The actual result was **24**. A naive stage-probability model said **41.3**.

---

## 7. The product: RISA Sponsorship Growth Center

A single-page app with no build step and no server needed to run it. Every number is recomputed from the raw records for the selected **as-of date** (presets: 15 Feb, 15 Mar replan, fest eve, end of data).

| Brief requirement | Where it lives |
|---|---|
| **1. Measure**: funnel, campaign KPIs, targets vs actuals, conversion, budgets, projections | *Command Center*: KPI cards vs the active target version, a distinct-brand funnel with carry-through %, effort-vs-value by campaign, weekly momentum, forecast. *Campaigns*: 20+ metrics per campaign, including budget and spend (simulated) and cost per win |
| **2. Diagnose**: what works, bottlenecks, drivers | Auto-generated *Diagnosis* list (effort mismatch, STOP/CHANGE campaigns, leakage, idle pipeline, unqualified opportunities, overdue cash, goal gap). Rule-based verdict with its reason for each campaign. Brand filters for leaks |
| **3. Support decisions**: prioritise, allocate, scale/change/stop | Transparent decision rules (shown in the UI). *Strategy & Bets*: an editable live plan model (change any rate or volume and the totals recompute), ranked bets with live readouts, target versions |
| **4. Manage execution**: campaigns, tasks, owners, deadlines; edits update analytics | *Pipeline* kanban (edit stage, value or owner; create opportunities) · *Brands* (update qualification, log interactions, create opportunities) · *Campaigns* (pause, budget, owner, new campaign) · *Cash* (record payments) · *Execution* (task board with owner, due date, priority, links, overdue flags) · *Data* (change log with undo, export/import, reset) |
| **5. AI Growth Analyst & Copilot** | Side panel available on every tab (section 8) |

### Data rules implemented (from the dataset's Read-me)
- A date means **end of that day, Asia/Kolkata**. For every entity the engine uses the **latest full-state version ≤ cutoff**. Later outcomes never leak into earlier snapshots, and planned dates are not treated as actuals.
- **Dedupe** by stable ID: 3 interaction rows, 1 qualification row and 2 opportunity-history rows were removed (all identical import retries; 0 conflicting duplicates).
- Outreach attempts, contacts, responding brands, qualified brands and partnerships are **separate populations**. The funnel counts distinct brands and is labelled "not strictly nested".
- Edits are **append-only**. A stage change is written as a new full-state history version effective at the as-of date, so earlier snapshots are unaffected. Edits are stored as a change log in the browser (localStorage) and can be undone, exported and imported. "Reset" restores the original source data, which stays available for testing.

### Simulated or assumed data (labelled SIM in the UI)
- **Campaign budgets and spend**: the source has no sponsor-side spend. The values are plausible and can be edited.
- **Payments ledger**: generated deterministically from stated terms (50% advance due 7 days after confirmation, balance due 5 days before the fest) with a seeded per-deal hash. It produces 64% collected by the end of the data. Payments recorded by the user are real edits.
- **Seed tasks** (7).
- **Cash goal fallback**: partnership goal × ₹93,333 (2025 average deal) until a target version with a cash goal is added.
- **Forecast**: p(win) = min(stage win-rate on closed deals, Laplace-smoothed channel win-rate) × idle factor (1 if idle ≤14 days, 0.5 if 15–30 days, 0.2 if >30 days) × 0 once the fest starts.

---

## 8. AI Growth Analyst

**Architecture.** The model never sees a data dump. It calls **17 tools** that run against the *live* in-browser data (including user edits) at any as-of date:
`get_kpis`, `get_funnel`, `get_campaigns`, `get_opportunities`, `get_brands`, `get_entity`, `get_insights`, `get_trend`, `get_owners`, `get_collections`, `get_forecast`, `compare_snapshots`, `get_tasks`, `get_plan`, `calculate`, `describe_data`, `propose_action`.

**Backends** (selected automatically; you can override in Settings):
1. **Gemini via server proxy**, when deployed on Vercel with `GEMINI_API_KEY` (the key stays on the server; the browser runs the tool loop).
2. **Gemini with the user's key** (stored only in that browser).
3. **Offline analyst**: a deterministic intent router over the *same* tools. It always works, but has no free-form reasoning.

**Guardrails (system prompt and code).**
- Numbers come only from tool calls in the current turn, and arithmetic goes through `calculate`.
- Every value is labelled SOURCED, SIMULATED or ASSUMPTION. Small samples (n < 10) are flagged.
- `describe_data` lists what the data **cannot** answer: bank receipts, loss reasons, sponsor ROI, attendee impact of activations, follower counts, and so on. The analyst says so and offers the nearest answerable question.
- **Insight → action:** `propose_action` only *queues* a change, which is validated (IDs, stages). It renders as a card with Confirm / Dismiss. Only Confirm writes to the change log, which immediately recomputes analytics. In the change log it is tagged "AI-proposed, user-confirmed".
- Every answer shows "evidence: N tool calls", which expands to the exact tool arguments and results.

**Demo workflow** (works in every backend; the offline outputs are reproduced in `tests/copilot_test.js`):
1. "Which campaigns should we scale or stop?" → a table: SCALE = 3 warm channels (100% of value on 17.7% of effort); STOP = Email and Revival; CHANGE = LinkedIn.
2. "create a task for this" → drafts *"Pause Past Conversation Revival and Brand Discovery Email; reassign effort to …"* for **Kabir Shah** (owner of the STOP campaigns). Click **Confirm** → the task appears in Execution and the change log.
3. "tell me about Beardo" → "who are its contacts?" (a follow-up resolved from context).
4. "why did Cedar Studio lose?" → **"The data can't answer that"** (no loss-reason field). It then shows what the record *does* show (₹1.25L → ₹1.35L → lost) and the computed pattern across all losses.
5. "mark Evergreen Pantry as confirmed" → proposal → Confirm → confirmed partnerships go from 24 to 25 and the forecast and funnel recompute. Change the as-of date to before the edit, and it disappears (no leakage).
6. "forecast as of 1 March" or "what changed between 1 March and 1 April" → time-travel answers.

---

## 9. Setup

**Run locally:** open `index.html` in any modern browser. Data, edits and the offline analyst all work with no network.

**Deploy for reviewers (recommended, so the AI works without anyone entering keys):**
1. Get a free Gemini API key at aistudio.google.com.
2. From this package's root folder (it already holds `index.html` and `api/gemini.js`), run `npx vercel deploy`, or import the folder in the Vercel dashboard or a GitHub repo.
3. In Vercel → Project → Settings → Environment Variables, add `GEMINI_API_KEY`, then redeploy. The app detects `/api/gemini` and uses it automatically.
4. To pick a model, open Settings in the app. The default is `gemini-3.5-flash`, and any current Gemini model name works.

**Other hosts:** Netlify Drop or GitHub Pages serve `index.html` as-is. On those hosts the AI uses the offline analyst unless a viewer pastes a Gemini key in Settings.

**Rebuild from source:** `python3 build.py` inlines `data.json` and `src/*.js` into `index.html`. To regenerate `data.json` from the Excel file: `python3 tools/export.py Sponsor_Dataset_1.xlsx data.json`.

---

## 10. Testing

| Test | Result |
|---|---|
| `tests/verify.py`: independent pandas recomputation vs the JS engine at 7 dates (confirmed count, value, cash, qualified, open pipeline, interactions, goals, 8 funnel stages, 6 campaigns × 6 metrics) | **All checks passed** |
| Headless Chrome (Playwright): every tab renders with 0 console errors. Editing a stage updates KPIs (24 → 25). The edit survives a reload. An AI-proposed task is created only after Confirm (7 → 8 tasks). The as-of switch to 15 Mar shows 17 confirmed | Pass |
| Offline analyst: 17 varied questions (status, ranking, follow-ups, time travel, comparisons, calculations, unanswerable questions, proposals) | Pass (see `tests/copilot_test.js`) |
| Forecast backtest at 15 Mar | 27.1 forecast vs 24 actual (naive: 41.3) |

---

## 11. Tools used

- **AI assistance:** Claude (Anthropic) was used for analysis, coding and drafting. Every number was verified by scripts run against the dataset (section 10).
- **Python + pandas** for analysis, data export and the verification suite. **Node.js** for engine tests. **Playwright + Chrome** for UI tests.
- **App:** vanilla HTML/CSS/JS with hand-written SVG charts. No frameworks or libraries were reused; all code was written for this assignment.
- **AI runtime in the product:** Google Gemini API (free tier) through a Vercel serverless function that keeps the key on the server.
- **Deck:** HTML slides exported to PDF.
- **Web research** for the city and benchmark facts (sources below).

## 12. Known limitations

- Budgets/spend, the payments ledger and seed tasks are **simulated**. In production, payments would come from a payment-gateway webhook and spend from a finance sheet.
- Persistence is **per browser** (localStorage plus export/import). A team deployment would move the change log to Supabase or Postgres with auth. The append-only op log was designed so that move is straightforward.
- Attribution is single-source (the originating campaign for opportunities). Brands touched by two campaigns (12 such brands) are counted in each campaign's touch metrics.
- Forecast idle factors and the 2026 plan rates are judgement calls, documented above and editable in the app.
- The offline analyst is pattern-based. It refuses rather than guesses on unmapped questions; free-form reasoning needs the Gemini backend.
- The 2026 targets rely on a renewal rate and an HR segment that the 2025 data cannot evidence. Slide 3's week-3 thresholds exist to catch those assumptions early.

## 13. Sources

- AISHE district college counts (Bengaluru Urban 1,106): The South First / PTI; Statista, *Number of colleges in India 2022, by main district*
- Inc42, *Bengaluru Regains The Crown Of India's Top Startup Hub* and *Top 30 Funded Startups in Bengaluru (2026)*: $4.6B+ across ~300 deals in 2025
- India Today (31 Mar 2014), *When Students Become Stars*: Unmaad (IIM-B) ₹80L in sponsorships
- DNA India, *Mood generates almost Rs 50 lakh with corporate sponsorship*: ~₹15L from the title sponsor
- WPP Media, *Sporting Nation 2025*: India sports sponsorship ₹7,943 crore in 2025 (context on brand sponsorship budgets)
- Google AI for Developers, Gemini API models page (model names)
- Dataset: *CampusFest 2025 Sponsor Acquisition Data* (fictional, provided with the assignment)
