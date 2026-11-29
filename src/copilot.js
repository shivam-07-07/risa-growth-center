/* Growth Analyst & Copilot — tools over live app data + two reasoning backends:
   1) Gemini (server proxy /api/gemini on Vercel, or a user-supplied key) with function calling
   2) Offline analyst (deterministic intent router over the same tools; no LLM)                  */
(function (root) {
  'use strict';
  const L = (n) => (n == null ? 'n/a' : '₹' + (Math.abs(n) >= 1e5 ? (n / 1e5).toFixed(2).replace(/\.?0+$/, '') + 'L' : Math.round(n).toLocaleString('en-IN')));
  const P = (x) => (x == null ? 'n/a' : Math.round(x * 1000) / 10 + '%');
  const pick = (o, keys) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

  // ---------------- tool registry ----------------
  function makeTools(ctx) {
    // ctx: { S(asOf) -> snapshot, db(), asOf(), propose(action) -> pending, Engine }
    const snap = (a) => ctx.S(a && a.as_of ? a.as_of : ctx.asOf());
    const campRow = (c) => pick(c, ['sponsor_campaign_id', 'campaign_name', 'channel', 'owner_name', 'status', 'interactions', 'effort_share', 'brands_touched', 'brands_replied', 'brands_positive', 'brands_meeting_held', 'qualified_brands', 'opps', 'open_opps', 'proposals', 'confirmed', 'lost_or_withdrawn', 'confirmed_value_inr', 'confirmed_cash_inr', 'open_pipeline_inr', 'reply_rate', 'meeting_rate', 'qualification_rate', 'touch_to_win', 'win_rate_closed', 'optout_rate', 'avg_deal_inr', 'budget_inr', 'spent_inr', 'cost_per_qualified', 'cost_per_win', 'value_per_rupee', 'value_share', 'stale_open']);
    const resolveCampaign = (q, S) => { if (!q) return null; const n = norm(q); return S.campaigns.find((c) => c.sponsor_campaign_id.toLowerCase() === n || norm(c.campaign_name) === n) || S.campaigns.find((c) => norm(c.campaign_name).includes(n) || n.includes(norm(c.campaign_name))) || S.campaigns.find((c) => CAMP_KEYS[c.sponsor_campaign_id] && CAMP_KEYS[c.sponsor_campaign_id].some((k) => n.includes(k))); };
    const T = [
      { name: 'get_kpis', description: 'Headline KPIs at an as-of date: confirmed partnerships vs goal, qualified brands vs goal, confirmed value (cash/in-kind), open & weighted pipeline, forecast, cash invoiced/received (SIMULATED ledger), days to fest, active target version.', parameters: { type: 'object', properties: { as_of: { type: 'string', description: 'YYYY-MM-DD (end of day IST). Omit for the app’s current as-of date.' } } },
        run: (a) => { const S = snap(a); return { as_of: S.asOf, days_to_fest: S.daysToFest, target_version: S.target && S.target.target_version, target_effective_at: S.target && S.target.effective_at, ...S.kpi, notes: { cash_fields: 'cash_* fields come from a SIMULATED payments ledger (source has no bank receipts).', cash_goal: S.kpi.cash_goal_is_assumption ? 'cash_goal_inr is an ASSUMPTION = partnership goal x ₹93,333 (2025 average deal).' : 'cash goal set in app', forecast: S.forecastMethod } }; } },
      { name: 'get_funnel', description: 'Distinct-brand funnel (researched → contacted → replied → positive → meeting → qualified → has opportunity → proposal → confirmed). Optional campaign filter gives the funnel for one sponsor campaign. Stages are not strictly nested (e.g. some opportunities sit on unqualified brands).', parameters: { type: 'object', properties: { as_of: { type: 'string' }, campaign: { type: 'string', description: 'Campaign id (SC01..) or name' } } },
        run: (a) => { const S = snap(a); if (a && a.campaign) { const c = resolveCampaign(a.campaign, S); if (!c) return { error: 'Unknown campaign: ' + a.campaign, known: S.campaigns.map((x) => x.sponsor_campaign_id + ' ' + x.campaign_name) }; return { as_of: S.asOf, campaign: c.campaign_name, funnel: [['touched', c.brands_touched], ['replied', c.brands_replied], ['positive', c.brands_positive], ['meeting_held', c.brands_meeting_held], ['qualified (latest qual attributed to campaign)', c.qualified_brands], ['opportunities originated', c.opps], ['proposals (reached proposal_sent+)', c.proposals], ['confirmed', c.confirmed]].map(([k, n]) => ({ stage: k, n })) }; }
          return { as_of: S.asOf, funnel: S.funnel.map((f, i) => ({ stage: f.label, n: f.n, conv_from_prev: i ? (S.funnel[i - 1].n ? f.n / S.funnel[i - 1].n : null) : null })), qualification_status_counts: S.qualStatus, opportunity_stage_counts: S.stageCounts }; } },
      { name: 'get_campaigns', description: 'Per sponsor-acquisition campaign metrics with SCALE/CHANGE/STOP verdict and its rule-based reason. Budget/spend are SIMULATED. Attribution: brand touches by interaction campaign; qualification by the latest qualification record’s campaign; opportunities by originating campaign.', parameters: { type: 'object', properties: { as_of: { type: 'string' }, campaign: { type: 'string', description: 'Optional single campaign id or name' } } },
        run: (a) => { const S = snap(a); let rows = S.campaigns; if (a && a.campaign) { const c = resolveCampaign(a.campaign, S); if (!c) return { error: 'Unknown campaign ' + a.campaign }; rows = [c]; } return { as_of: S.asOf, rules: ctx.Engine.RULES, campaigns: rows.map((c) => ({ ...campRow(c), verdict: c.verdict.v, verdict_reason: c.verdict.why, budget_is_simulated: c.budget_simulated })) }; } },
      { name: 'get_opportunities', description: 'List opportunities (latest stage version at as-of). Filters optional. Returns stage, values, owner, days idle in stage, stale flag (>14d idle), originating campaign, brand qualification, p_win and weighted value for open deals.', parameters: { type: 'object', properties: { as_of: { type: 'string' }, stage: { type: 'string', description: 'prospecting|contacted|proposal_sent|negotiating|partner_confirmed|lost|withdrawn|open' }, campaign: { type: 'string' }, owner: { type: 'string' }, support_type: { type: 'string', description: 'cash|in_kind' }, stale_only: { type: 'boolean' }, brand: { type: 'string' }, min_value: { type: 'number' }, limit: { type: 'number' } } },
        run: (a) => { a = a || {}; const S = snap(a); let r = S.opps; if (a.stage) r = a.stage === 'open' ? r.filter((o) => o.is_open) : r.filter((o) => o.stage === a.stage); if (a.campaign) { const c = resolveCampaign(a.campaign, S); r = c ? r.filter((o) => o.sponsor_campaign_id === c.sponsor_campaign_id) : []; } if (a.owner) r = r.filter((o) => norm(o.owner_name).includes(norm(a.owner))); if (a.support_type) r = r.filter((o) => o.support_type === a.support_type); if (a.stale_only) r = r.filter((o) => o.stale); if (a.brand) r = r.filter((o) => norm(o.brand_name).includes(norm(a.brand))); if (a.min_value) r = r.filter((o) => o.proposed_value_inr >= a.min_value);
          const total = r.length; r = r.slice(0, a.limit || 40); return { as_of: S.asOf, count: total, total_proposed_inr: r.reduce((s, o) => s + o.proposed_value_inr, 0), total_confirmed_inr: r.reduce((s, o) => s + o.confirmed_value_inr, 0), opportunities: r.map((o) => pick(o, ['opportunity_id', 'opportunity_name', 'brand_name', 'stage', 'proposed_value_inr', 'confirmed_value_inr', 'support_type', 'owner_name', 'campaign_name', 'days_in_stage', 'stale', 'brand_qualification', 'ever_confirmed', 'cycle_days', 'p_win', 'weighted_inr', 'edited'])) }; } },
      { name: 'get_brands', description: 'Brand-level view: latest qualification, campaigns touched, reply/meeting flags, opportunities. Filters: qualification status, industry, flag (qualified_no_opp | positive_no_meeting | opted_out | dormant), name.', parameters: { type: 'object', properties: { as_of: { type: 'string' }, qualification: { type: 'string' }, industry: { type: 'string' }, flag: { type: 'string' }, name: { type: 'string' }, limit: { type: 'number' } } },
        run: (a) => { a = a || {}; const S = snap(a); let r = S.brands; if (a.flag === 'qualified_no_opp') r = S.leaks.qualified_no_opp; else if (a.flag === 'positive_no_meeting') r = S.leaks.positive_no_meeting; else if (a.flag === 'opted_out') r = r.filter((b) => b.opted_out); else if (a.flag === 'dormant') r = r.filter((b) => b.qualification === 'dormant'); if (a.qualification) r = r.filter((b) => b.qualification === a.qualification); if (a.industry) r = r.filter((b) => norm(b.industry).includes(norm(a.industry))); if (a.name) r = r.filter((b) => norm(b.brand_name).includes(norm(a.name)));
          const by_industry = {}; r.forEach((b) => (by_industry[b.industry] = (by_industry[b.industry] || 0) + 1)); const total = r.length; return { as_of: S.asOf, count: total, by_industry, brands: r.slice(0, a.limit || 30).map((b) => pick(b, ['brand_id', 'brand_name', 'industry', 'owner_name', 'qualification', 'qual_campaign', 'campaigns', 'replied', 'positive', 'meeting_held', 'opted_out', 'last_touch_at', 'opps', 'contacts'])) }; } },
      { name: 'get_entity', description: 'Deep detail for one brand, opportunity, campaign, or team member by name or id: qualification history, stage history, interactions, contacts, payments (simulated). Use for “tell me about X”.', parameters: { type: 'object', properties: { query: { type: 'string' }, as_of: { type: 'string' } }, required: ['query'] },
        run: (a) => entityDetail(ctx, a.query, a.as_of || ctx.asOf()) },
      { name: 'get_insights', description: 'Automatic diagnosis at as-of: effort-vs-value mismatch, STOP/CHANGE campaigns, leakage (qualified brands with no opportunity), stale pipeline, opportunities on unqualified brands, overdue collections, goal gap.', parameters: { type: 'object', properties: { as_of: { type: 'string' } } },
        run: (a) => { const S = snap(a); return { as_of: S.asOf, insights: S.insights, leak_counts: Object.fromEntries(Object.entries(S.leaks).map(([k, v]) => [k, v.length])) }; } },
      { name: 'get_trend', description: 'Weekly series (ISO weeks, Monday start): outreach, replies, positive replies, meetings, inbound/intros, newly qualified brands, newly confirmed deals and value, simulated cash received.', parameters: { type: 'object', properties: { as_of: { type: 'string' } } },
        run: (a) => { const S = snap(a); return { as_of: S.asOf, weeks: S.weekly }; } },
      { name: 'get_owners', description: 'Performance by team member: opportunity owner (deals, confirmed value, open, stale) and brand owner (brands owned vs confirmed).', parameters: { type: 'object', properties: { as_of: { type: 'string' } } },
        run: (a) => { const S = snap(a); return { as_of: S.asOf, opportunity_owners: S.owners, brand_owners: S.brandOwners }; } },
      { name: 'get_collections', description: 'Cash collection ledger for confirmed CASH partnerships (SIMULATED payments; terms: 50% advance due 7 days after confirmation, balance due 5 days before fest). Includes manual payments recorded in the app.', parameters: { type: 'object', properties: { as_of: { type: 'string' }, status: { type: 'string', description: 'paid|partial|unpaid|overdue' } } },
        run: (a) => { a = a || {}; const S = snap(a); let r = S.collections; if (a.status === 'overdue') r = r.filter((c) => c.overdue); else if (a.status) r = r.filter((c) => c.status === a.status); return { as_of: S.asOf, simulated: true, terms: ctx.db().paymentTerms, invoiced_inr: S.kpi.cash_invoiced_inr, received_inr: S.kpi.cash_received_inr, outstanding_inr: S.kpi.cash_outstanding_inr, collection_rate: S.kpi.collection_rate, rows: r.map((c) => pick(c, ['opportunity_id', 'brand_name', 'owner_name', 'invoiced_inr', 'received_inr', 'outstanding_inr', 'status', 'overdue', 'overdue_reason', 'advance_due', 'balance_due'])) }; } },
      { name: 'get_forecast', description: 'Forecast of partnerships and value at fest: method, empirical stage win-rates (closed cohort), Laplace-smoothed channel win-rates, and p_win per open deal (idle-decayed, zero after fest start). Also a naive stage-only forecast for comparison.', parameters: { type: 'object', properties: { as_of: { type: 'string' } } },
        run: (a) => { const S = snap(a); return { as_of: S.asOf, method: S.forecastMethod, stage_win_rates: S.stageProb, channel_win_rates: S.chanP, confirmed: S.kpi.confirmed_partnerships, goal: S.kpi.partnerships_goal, forecast_partnerships: S.kpi.forecast_partnerships_channel, naive_forecast_partnerships: S.kpi.forecast_partnerships_naive, forecast_value_inr: S.kpi.forecast_value_inr, forecast_cash_inr: S.kpi.forecast_cash_inr, open_deals: S.opps.filter((o) => o.is_open).map((o) => pick(o, ['opportunity_id', 'brand_name', 'stage', 'campaign_name', 'proposed_value_inr', 'days_in_stage', 'p_stage', 'p_channel', 'idle_factor', 'p_win', 'weighted_inr'])) }; } },
      { name: 'compare_snapshots', description: 'Compare KPIs between two as-of dates (deltas). Useful for “what changed since…”.', parameters: { type: 'object', properties: { date_a: { type: 'string' }, date_b: { type: 'string' } }, required: ['date_a', 'date_b'] },
        run: (a) => { const A = ctx.S(a.date_a), B = ctx.S(a.date_b); const keys = ['confirmed_partnerships', 'qualified_brands', 'confirmed_value_inr', 'confirmed_cash_inr', 'open_opps', 'open_pipeline_inr', 'stale_open_opps', 'cash_received_inr', 'interactions', 'brands_touched']; return { date_a: A.asOf, date_b: B.asOf, target_a: A.target && A.target.target_version, target_b: B.target && B.target.target_version, deltas: keys.map((k) => ({ metric: k, a: A.kpi[k], b: B.kpi[k], delta: B.kpi[k] - A.kpi[k] })), funnel: A.funnel.map((f, i) => ({ stage: f.label, a: f.n, b: B.funnel[i].n })) }; } },
      { name: 'get_tasks', description: 'Execution tasks (owner, due date, status, priority, linked campaign/insight/opportunity, who created it). Overdue = not done and due before as-of date.', parameters: { type: 'object', properties: { status: { type: 'string' }, owner: { type: 'string' }, overdue_only: { type: 'boolean' } } },
        run: (a) => { a = a || {}; const S = snap({}); let r = S.tasks; if (a.status) r = r.filter((t) => t.status === a.status); if (a.owner) r = r.filter((t) => norm(t.owner_name).includes(norm(a.owner))); if (a.overdue_only) r = r.filter((t) => t.overdue); return { as_of: S.asOf, count: r.length, tasks: r.map((t) => pick(t, ['task_id', 'title', 'owner_name', 'due_at', 'status', 'priority', 'linked_type', 'linked_id', 'created_by', 'overdue'])) }; } },
      { name: 'get_plan', description: 'The 2026 Bengaluru growth plan: base/stretch cash model lines with rates and their evidence basis, ranked five bets, and scale/change/stop thresholds. These are ASSUMPTIONS informed by 2025 data.', parameters: { type: 'object', properties: {} },
        run: () => ({ plan: ctx.Engine.PLAN, base: ctx.Engine.planCalc(ctx.Engine.PLAN.base, ctx.Engine.PLAN.collect_base), bets: root.PLAN_BETS || [] }) },
      { name: 'calculate', description: 'Evaluate an arithmetic expression exactly (numbers, + - * / ( ) and %). Use to show working for derived figures.', parameters: { type: 'object', properties: { expression: { type: 'string' } }, required: ['expression'] },
        run: (a) => { const e = String(a.expression).replace(/,/g, ''); if (!/^[\d\s.+\-*/()%]+$/.test(e)) return { error: 'Only numbers and + - * / ( ) % are allowed' }; try { const v = Function('"use strict";return (' + e.replace(/(\d+(?:\.\d+)?)%/g, '($1/100)') + ')')(); return { expression: a.expression, result: v }; } catch (x) { return { error: 'Could not evaluate' }; } } },
      { name: 'describe_data', description: 'What data exists and what does not: tables, sourced vs SIMULATED vs ASSUMPTION fields, attribution rules, data-quality fixes, and known gaps. Call this when unsure whether the data can answer a question.', parameters: { type: 'object', properties: {} },
        run: () => DATA_DICT(ctx) },
      { name: 'propose_action', description: 'Propose a change for the user to confirm (nothing changes until they click Confirm). action_type: create_task {title, owner_name, due_at YYYY-MM-DD, priority, linked_type, linked_id} | update_opportunity {opportunity_id, stage?, proposed_value_inr?, owner_name?} | create_opportunity {brand_id, sponsor_campaign_id, proposed_value_inr, owner_name, support_type} | update_campaign {sponsor_campaign_id, status (active|paused), budget_inr?, owner_name?} | update_qualification {brand_id, qualification_status, sponsor_campaign_id, reason} | record_payment {opportunity_id, amount_inr, kind}.', parameters: { type: 'object', properties: { action_type: { type: 'string' }, payload: { type: 'object', description: 'Fields for the action' }, rationale: { type: 'string', description: 'Why, citing data' } }, required: ['action_type', 'payload', 'rationale'] },
        run: (a) => ctx.propose(a) }
    ];
    return T;
  }

  const CAMP_KEYS = { SC01: ['email', 'discovery', 'cold email'], SC02: ['warm', 'intro', 'introduction'], SC03: ['linkedin', 'brand leader'], SC04: ['inbound', 'form', 'interest form', 'web'], SC05: ['creator', 'referral'], SC06: ['revival', 'past conversation', 'dormant'] };

  function entityDetail(ctx, query, asOf) {
    const db = ctx.db(), S = ctx.S(asOf), cutoff = ctx.Engine.cutoffOf(asOf), q = norm(query);
    const brand = db.brands.find((b) => b.brand_id.toLowerCase() === q || norm(b.brand_name) === q) || db.brands.filter((b) => norm(b.brand_name).includes(q) || (q.includes(norm(b.brand_name)))).sort((a, b) => b.brand_name.length - a.brand_name.length)[0];
    const opp = db.opportunities.find((o) => o.opportunity_id.toLowerCase() === q);
    const camp = S.campaigns.find((c) => c.sponsor_campaign_id.toLowerCase() === q || norm(c.campaign_name) === q || norm(c.campaign_name).includes(q));
    const owners = Array.from(new Set(db.brands.map((b) => b.owner_name).concat(db.oppHistory.map((h) => h.owner_name)).concat(db.campaigns.map((c) => c.owner_name)))).filter(Boolean);
    const owner = owners.find((o) => norm(o) === q || norm(o).split(' ')[0] === q || q.includes(norm(o)));
    if (opp || brand) {
      const bid = opp ? opp.brand_id : brand.brand_id; const b = db.brands.find((x) => x.brand_id === bid);
      if (b.created_at > cutoff) return { found: 'brand', brand_name: b.brand_name, note: 'Brand not yet created at ' + asOf + ' (created ' + b.created_at + ')' };
      return { found: 'brand', as_of: asOf, brand: pick(b, ['brand_id', 'brand_name', 'industry', 'owner_name', 'created_at']),
        contacts: db.contacts.filter((c) => c.brand_id === bid && c.created_at <= cutoff).map((c) => pick(c, ['contact_id', 'contact_name', 'job_title'])),
        qualification_history: db.qualification.filter((x) => x.brand_id === bid && x.effective_at <= cutoff).sort((a, b) => (a.effective_at < b.effective_at ? -1 : 1)).map((x) => pick(x, ['effective_at', 'qualification_status', 'reason', 'source_campaign_name'])),
        interactions: db.interactions.filter((x) => x.brand_id === bid && x.occurred_at <= cutoff).sort((a, b) => (a.occurred_at < b.occurred_at ? -1 : 1)).map((x) => pick(x, ['occurred_at', 'campaign_name', 'contact_name', 'event_type', 'outcome'])),
        opportunities: S.opps.filter((o) => o.brand_id === bid).map((o) => ({ ...pick(o, ['opportunity_id', 'opportunity_name', 'stage', 'proposed_value_inr', 'confirmed_value_inr', 'support_type', 'owner_name', 'campaign_name', 'days_in_stage', 'ever_confirmed']), stage_history: db.oppHistory.filter((h) => h.opportunity_id === o.opportunity_id && h.effective_at <= cutoff).sort((a, b) => (a.effective_at < b.effective_at ? -1 : 1)).map((h) => pick(h, ['effective_at', 'stage', 'proposed_value_inr', 'confirmed_value_inr', 'owner_name'])) })),
        payments_simulated: S.collections.filter((c) => S.opps.some((o) => o.opportunity_id === c.opportunity_id && o.brand_id === bid)).map((c) => pick(c, ['opportunity_id', 'invoiced_inr', 'received_inr', 'status', 'overdue_reason'])),
        attendee_activations: db.activations.filter((x) => x.brand_id === bid && x.linked_at <= cutoff).map((x) => ({ attendee_campaign: x.attendee_campaign_name, linked_at: x.linked_at, note: 'Association only — does not prove incremental visitors.' })) };
    }
    if (camp) return { found: 'campaign', as_of: asOf, campaign: { ...camp, verdict: camp.verdict.v, verdict_reason: camp.verdict.why }, definition: db.campaigns.find((c) => c.sponsor_campaign_id === camp.sponsor_campaign_id) };
    if (owner) { const ow = S.owners.find((o) => o.owner_name === owner), bo = S.brandOwners.find((o) => o.owner_name === owner); return { found: 'team_member', as_of: asOf, name: owner, as_opportunity_owner: ow || null, as_brand_owner: bo || null, campaigns_owned: S.campaigns.filter((c) => c.owner_name === owner).map((c) => c.campaign_name + ' (' + c.verdict.v + ')'), tasks: S.tasks.filter((t) => t.owner_name === owner).map((t) => t.title + ' [' + t.status + ']') }; }
    const contact = db.contacts.find((c) => norm(c.contact_name) === q);
    if (contact) { const same = db.contacts.filter((c) => norm(c.contact_name) === q); return { found: 'contact', note: same.length > 1 ? 'Name is shared by ' + same.length + ' different contacts (different contact_id).' : undefined, contacts: same.map((c) => pick(c, ['contact_id', 'contact_name', 'job_title', 'brand_name'])) }; }
    return { found: null, message: 'No brand, opportunity, campaign, contact or team member matches "' + query + '".' };
  }

  function DATA_DICT(ctx) {
    const db = ctx.db();
    return {
      sourced_tables: { brands: db.brands.length, contacts: db.contacts.length, campaigns: db.campaigns.length, interactions: db.interactions.length + ' (after dedupe)', qualification_history: db.qualification.length, opportunities: db.opportunities.length, opportunity_history: db.oppHistory.length, activations: db.activations.length, targets: db.targets.length },
      simulated: ['Campaign budgets and spend (source has no sponsor-side spend)', 'Payments ledger: advance/balance receipts per confirmed cash deal (source states confirmed value is NOT cash received)', 'Seed execution tasks'],
      assumptions: ['Cash goal when not set = partnership goal x ₹93,333 (2025 average deal value)', '2026 plan conversion rates, renewal rate, deal sizes and collection rates', 'Forecast idle-decay factors'],
      rules: { snapshot: 'Selected date = end of that day IST. Latest full-state version per entity with effective_at <= cutoff; future rows never leak.', dedupe: db.dq, attribution: 'Touches by interaction campaign; qualification by latest qualification record campaign; opportunities by originating campaign (not overwritten by later channel overlap).', stale: 'Open opportunity with no stage change for > 14 days.', funnel_not_nested: 'Funnel stages are distinct-brand counts; opportunities can exist on unqualified brands.' },
      not_available: ['Bank receipts / real cash collected', 'Why deals were lost (no loss-reason field)', 'Sponsor ROI, satisfaction or renewal intent', 'Incremental attendee impact of activations (association only)', 'Sponsor-side marketing spend in the source', 'Contact emails/phones, social follower counts, company size or revenue', 'Attendee-level data (that is the other track’s dataset)', 'Deliverables/inventory per deal']
    };
  }

  // ---------------- system prompt ----------------
  function systemPrompt(ctx) {
    const S = ctx.S(ctx.asOf());
    return `You are the Growth Analyst & Copilot embedded in "RISA Sponsorship Growth Center" for CampusFest (fictional 2-day college festival, 12–13 Apr 2025; data 15 Jan–20 Apr 2025). The team's goal: maximise sponsorship cash collected before the festival.
Current app as-of date: ${S.asOf} (end of day, Asia/Kolkata). Use it unless the user names another date (then pass as_of).
RULES
1. Ground every number in a tool call made in THIS turn. Never use outside knowledge for figures. Use calculate for any arithmetic and show the formula.
2. Label provenance: SOURCED (dataset), SIMULATED (budgets/spend, payments ledger, seed tasks), ASSUMPTION (2026 plan, cash goal fallback, forecast factors). Distinguish evidence from inference.
3. If the data cannot answer (see describe_data.not_available), say so plainly, explain what data would be needed, and offer the closest answerable question. Flag small samples (n<10).
4. Diagnose with causes: compare campaigns, find the stage where brands drop, check idle time vs the ~10-day median won-deal cycle.
5. Recommendations: say what to SCALE / CHANGE / STOP, why (with numbers), expected effect, and the next action.
6. To change anything (task, opportunity stage/value/owner, campaign status/budget, qualification, payment) call propose_action. NEVER claim a change is done — say it is awaiting the user's confirmation.
7. Style: lead with the direct answer in 1–2 sentences, then short bullets with evidence, then "Next step". Use ₹ with lakh (L) notation. Be concise; use a small markdown table only when comparing ≥3 items.
8. Follow-ups refer to the previous turns (e.g. "it", "that campaign").`;
  }

  // ---------------- providers ----------------
  let lastGoodModel = null; const retired = new Set();
  async function runGemini(ctx, history, cfg, onStep) {
    const t0 = Date.now(); const DEADLINE = 70000; let noThinking = false;
    const tools = makeTools(ctx); const trace = [];
    // Gemini rejects OBJECT schemas with empty properties: drop empty top-level params, send nested free-form objects as JSON strings
    const clean = (sch) => { if (!sch || sch.type !== 'object') return sch; const props = {}; for (const [k, v] of Object.entries(sch.properties || {})) props[k] = (v.type === 'object' && !Object.keys(v.properties || {}).length) ? { type: 'string', description: (v.description || '') + ' (JSON object encoded as a string, e.g. {"title":"…","owner_name":"…"})' } : v; return { ...sch, properties: props }; };
    const decl = tools.map((t) => { const d = { name: t.name, description: t.description }; if (t.parameters && Object.keys(t.parameters.properties || {}).length) d.parameters = clean(t.parameters); return d; });
    const fixArgs = (a) => { a = { ...(a || {}) }; for (const [k, v] of Object.entries(a)) if (typeof v === 'string' && /^\s*\{/.test(v)) { try { a[k] = JSON.parse(v); } catch (e) { /* keep string */ } } return a; };
    const contents = history.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
    const call = async (body) => {
      let r;
      const left = DEADLINE - (Date.now() - t0); if (left < 3000) { const e = new Error('AI took longer than 70 seconds'); e.status = 504; e.final = true; throw e; }
      const gc = { temperature: 0.2 };
      if (!noThinking) { if (/^gemini-3|flash-latest/.test(cfg.model)) gc.thinkingConfig = { thinkingLevel: 'low' }; else if (/^gemini-2\.5/.test(cfg.model)) gc.thinkingConfig = { thinkingBudget: 0 }; }
      body = { ...body, generationConfig: gc };
      const ac = typeof AbortController !== 'undefined' ? new AbortController() : null; const timer = ac ? setTimeout(() => ac.abort(), Math.min(30000, left)) : null;
      try {
        if (cfg.mode === 'proxy') r = await fetch('/api/gemini', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: cfg.model, body }), signal: ac && ac.signal });
        else r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(cfg.model) + ':generateContent', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.key }, body: JSON.stringify(body), signal: ac && ac.signal });
      } catch (fe) { const e = new Error(fe && fe.name === 'AbortError' ? 'Gemini did not respond in time' : String(fe.message || fe)); e.status = 504; throw e; } finally { if (timer) clearTimeout(timer); }
      const raw = await r.text(); let j;
      try { j = JSON.parse(raw); } catch (pe) { const e = new Error(/timeout|FUNCTION_INVOCATION/i.test(raw) ? 'Server time limit reached (' + r.status + ')' : 'Server returned a non-JSON response (' + r.status + ')'); e.status = r.status >= 500 || !r.ok ? (r.status || 504) : 502; throw e; }
      if (!r.ok) { const e = new Error((j.error && j.error.message) || ('HTTP ' + r.status)); e.status = r.status; throw e; } return j;
    };
    // Resilience: retry transient overload (503/429/high demand) once, then fall back to other models; also fall back on unknown model (404)
    const FALLBACK_MODELS = ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-flash-latest', 'gemini-3.5-flash', 'gemini-3.5-flash-lite'];
    const transient = (e) => e.status === 504 || e.status === 502 || e.status === 503 || e.status === 429 || e.status === 500 || /high demand|overloaded|unavailable|try again later|resource.?exhausted|quota|rate/i.test(e.message);
    const missing = (e) => e.status === 404 || /not found|not supported|unknown model|no longer available|deprecated|retired/i.test(e.message);
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const callWithFallback = async (body) => {
      let sticky = null; try { sticky = localStorage.getItem('gc_last_good_model'); } catch (e) { sticky = lastGoodModel; }
      sticky = sticky || lastGoodModel;
      const models = Array.from(new Set([sticky, cfg.model].concat(FALLBACK_MODELS).filter(Boolean))).filter((m) => !retired.has(m));
      let last; const errs = [];
      for (let i = 0; i < models.length; i++) {
        cfg.model = models[i];
        for (let attempt = 0; attempt < 2; attempt++) {
          try { if (onStep) onStep('Asking ' + cfg.model + '…'); const out = await call(body); lastGoodModel = cfg.model; try { localStorage.setItem('gc_last_good_model', cfg.model); } catch (e) { /* no storage */ } return out; } catch (e) {
            last = e; errs.push(cfg.model + ': ' + String(e.message).split('.')[0].slice(0, 90));
            if (e.final) { e.message += ' | tried ' + errs.join(' ; '); throw e; }
            if (!noThinking && /thinking/i.test(e.message)) { noThinking = true; attempt--; continue; }
            if (missing(e)) { retired.add(cfg.model); break; } // try next model
            if (!transient(e)) { e.message = cfg.model + ': ' + e.message; throw e; } // real error (bad key etc.)
            if (attempt === 0 && i === 0) { await sleep(800); continue; } // one retry on the preferred model
            break;                                       // move on to next model
          }
        }
      }
      const quota = errs.some((x) => /quota|exhausted|rate|429/i.test(x));
      const agg = new Error((quota ? 'Gemini free-tier limit reached. ' : 'All Gemini models busy or unavailable. ') + 'Tried ' + errs.join(' ; ')); agg.status = last && last.status; throw agg;
    };
    for (let step = 0; step < 6; step++) {
      const j = await callWithFallback({ systemInstruction: { parts: [{ text: systemPrompt(ctx) }] }, contents, tools: [{ functionDeclarations: decl }] });
      const cand = j.candidates && j.candidates[0]; const parts = (cand && cand.content && cand.content.parts) || [];
      const fcs = parts.filter((p) => p.functionCall);
      if (!fcs.length) return { text: parts.map((p) => p.text || '').join('').trim() || '(no answer)', trace, provider: 'Gemini ' + cfg.model + (cfg.mode === 'proxy' ? ' (server proxy)' : ' (your key)') };
      contents.push({ role: 'model', parts });
      if (onStep) onStep('Reading data: ' + fcs.map((p) => p.functionCall.name.replace(/_/g, ' ')).join(', ') + '…');
      const respParts = fcs.map((p) => { const t = tools.find((x) => x.name === p.functionCall.name); const args = fixArgs(p.functionCall.args); const out = t ? t.run(args) : { error: 'unknown tool' }; trace.push({ tool: p.functionCall.name, args, result: out }); return { functionResponse: { name: p.functionCall.name, response: { result: out } } }; });
      contents.push({ role: 'user', parts: respParts });
    }
    return { text: 'I hit the tool-step limit before finishing. Please narrow the question.', trace, provider: 'Gemini' };
  }

  // ---------------- offline analyst (deterministic) ----------------
  const MONTHS = { jan: '01', feb: '02', mar: '03', apr: '04', january: '01', february: '02', march: '03', april: '04' };
  function parseDate(q) {
    let m = q.match(/(20\d\d)-(\d\d)-(\d\d)/); if (m) return m[0];
    m = q.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|january|february|march|april)\b/i) || null;
    if (m) return '2025-' + MONTHS[m[2].toLowerCase()] + '-' + String(m[1]).padStart(2, '0');
    m = q.match(/\b(jan|feb|mar|apr|january|february|march|april)\s+(\d{1,2})\b/i);
    if (m) return '2025-' + MONTHS[m[1].toLowerCase()] + '-' + String(m[2]).padStart(2, '0');
    if (/\b(fest eve|day before (the )?fest|before the fest(ival)?)\b/i.test(q)) return '2025-04-11';
    if (/\b(replan|revised plan|revision)\b/i.test(q)) return '2025-03-15';
    return null;
  }
  const UNANSWERABLE = [
    [/instagram|followers|social media following|linkedin followers/, 'social follower counts'], [/\bbank\b|actually received|real cash|bank receipt/, 'bank receipts (cash in the payments view is SIMULATED)'],
    [/why .*los[te]|loss reason|reason .*lost|why did .* lose|why .*withdr/, 'reasons for lost/withdrawn deals (no loss-reason field)'], [/\broi\b|return on investment for sponsor|sponsor satisfaction|happy with|nps/, 'sponsor-side ROI or satisfaction'],
    [/footfall|attendance|attendees|visitors|tickets/, 'attendee numbers (that is the attendee dataset, not this sponsorship track)'], [/revenue of|company size|employees|turnover|funding/, 'company size/revenue'],
    [/email address|phone|contact number/, 'contact emails or phone numbers'], [/weather|competitor fest|other fests|mood indigo/, 'external market data']
  ];

  function offlineAnswer(ctx, q0, mem) {
    const tools = makeTools(ctx); const run = (n, a) => { const t = tools.find((x) => x.name === n); const out = t.run(a || {}); trace.push({ tool: n, args: a || {}, result: out }); return out; };
    const trace = []; const q = q0.toLowerCase(); const S0 = ctx.S(ctx.asOf());
    const date = parseDate(q0) || (/\b(then|that date|same date)\b/.test(q) ? mem.date : null); const asOf = date || ctx.asOf(); const A = { as_of: asOf };
    if (date) mem.date = date;
    // entities
    const camp = S0.campaigns.find((c) => q.includes(c.sponsor_campaign_id.toLowerCase()) || q.includes(c.campaign_name.toLowerCase())) || S0.campaigns.find((c) => (CAMP_KEYS[c.sponsor_campaign_id] || []).some((k) => new RegExp('\\b' + k + '\\b').test(q)));
    const db = ctx.db();
    const brand = db.brands.filter((b) => q.includes(b.brand_name.toLowerCase())).sort((a, b) => b.brand_name.length - a.brand_name.length)[0];
    const ownerNames = Array.from(new Set(db.oppHistory.map((h) => h.owner_name).concat(db.brands.map((b) => b.owner_name)).concat(db.campaigns.map((c) => c.owner_name)))).filter(Boolean);
    const owner = ownerNames.find((o) => q.includes(o.toLowerCase()) || new RegExp('\\b' + o.split(' ')[0].toLowerCase() + '\\b').test(q));
    const pron = /\b(it|its|that|this|them|they|their|those|same)\b/.test(q);
    let ent = brand ? { type: 'brand', v: brand.brand_name } : camp ? { type: 'campaign', v: camp.sponsor_campaign_id } : owner ? { type: 'owner', v: owner } : (pron && mem.ent) ? mem.ent : null;
    if (ent) mem.ent = ent;
    const out = (text) => ({ text, trace, provider: 'Offline analyst (deterministic, no LLM)' });

    // proposals
    if (/\b(create|add|make|assign|log|open)\b.*\btask\b|\bremind\b|turn (this|that) into a task/.test(q)) {
      const due = date || ctx.Engine.addDays(ctx.asOf() + 'T12:00:00', 3).slice(0, 10);
      const ownerFor = owner || (pron && mem.lastOwner) || (ent && ent.type === 'campaign' ? (S0.campaigns.find((c) => c.sponsor_campaign_id === ent.v) || {}).owner_name : null) || 'Riya Kapoor';
      let title = q0.replace(/^(please\s+)?(create|add|make|assign|log|open)\s+(a\s+)?task\s*(to|for|:)?\s*/i, '').trim();
      if (!title || title.length < 6 || pron) title = mem.lastRec || ('Follow up: ' + (ent ? ent.v : 'top insight'));
      const p = run('propose_action', { action_type: 'create_task', payload: { title: title.charAt(0).toUpperCase() + title.slice(1), owner_name: ownerFor, due_at: due, priority: 'high', linked_type: ent ? ent.type : 'insight', linked_id: ent ? ent.v : null }, rationale: mem.lastRec ? 'From the previous recommendation' : 'User request' });
      return out(`I've drafted a task — **it is not created until you click Confirm** below.\n\n- **Task:** ${title}\n- **Owner:** ${ownerFor} · **Due:** ${due}\n\n_${p.status}_`);
    }
    const stageWord = (q.match(/\b(confirmed|confirm|won|lost|withdrawn|negotiating|proposal sent|proposal|contacted|prospecting)\b/) || [])[1];
    if (/\b(mark|move|set|change|update)\b/.test(q) && stageWord && (brand || /o\d{3}/i.test(q))) {
      const oid = (q.match(/o\d{3}/i) || [])[0]; const S = ctx.S(ctx.asOf()); const o = oid ? S.opps.find((x) => x.opportunity_id.toLowerCase() === oid.toLowerCase()) : S.opps.filter((x) => x.brand_id === brand.brand_id).sort((a, b) => (a.is_open ? -1 : 1))[0];
      if (!o) return out('I could not find an opportunity for that brand at ' + ctx.asOf() + '.');
      const map = { confirmed: 'partner_confirmed', confirm: 'partner_confirmed', won: 'partner_confirmed', lost: 'lost', withdrawn: 'withdrawn', negotiating: 'negotiating', 'proposal sent': 'proposal_sent', proposal: 'proposal_sent', contacted: 'contacted', prospecting: 'prospecting' };
      const vm = q.match(/(?:₹|rs\.?|inr)\s*([\d,.]+)\s*(l|lakh|k)?/i); let val; if (vm) { val = parseFloat(vm[1].replace(/,/g, '')); if (/l/i.test(vm[2] || '')) val *= 1e5; if (/k/i.test(vm[2] || '')) val *= 1e3; }
      run('propose_action', { action_type: 'update_opportunity', payload: { opportunity_id: o.opportunity_id, stage: map[stageWord], ...(val ? { proposed_value_inr: Math.round(val) } : {}) }, rationale: 'User request' });
      return out(`Drafted an update for **${o.opportunity_name}** (${o.opportunity_id}): ${o.stage} → **${map[stageWord]}**${val ? ' at ' + L(val) : ''}. It is recorded as a new history version effective ${ctx.asOf()} **after you click Confirm**; the dashboard, funnel and forecast will recompute.`);
    }
    if (/\b(pause|stop)\b/.test(q) && !camp && /\b(both|them|those|all|these|the stop|recommended|underperform)/.test(q)) {
      const stops = ctx.S(ctx.asOf()).campaigns.filter((c) => c.verdict.v === 'STOP' && c.status !== 'paused');
      if (!stops.length) return out('No campaigns currently have a STOP verdict, so there is nothing to pause.');
      stops.forEach((c) => run('propose_action', { action_type: 'update_campaign', payload: { sponsor_campaign_id: c.sponsor_campaign_id, status: 'paused' }, rationale: c.verdict.why }));
      return out(`Drafted pausing the ${stops.length} STOP campaign(s) — **nothing changes until you click Confirm** on each card:\n\n` + stops.map((c) => `- **${c.campaign_name}** (${c.sponsor_campaign_id}): ${c.verdict.why}`).join('\n'));
    }
    if (/^\s*(yes|yep|yeah|ok|okay|sure|go ahead|do it|please do|confirm)\b/.test(q) && q.split(' ').length <= 6 && mem.lastRec) {
      run('propose_action', { action_type: 'create_task', payload: { title: mem.lastRec, owner_name: mem.lastOwner || 'Riya Kapoor', due_at: ctx.Engine.addDays(ctx.asOf() + 'T12:00:00', 3).slice(0, 10), priority: 'high', linked_type: 'insight' }, rationale: 'Follow-up to the previous recommendation' });
      return out(`Drafted a task for the last recommendation — **click Confirm to create it**:\n\n- ${mem.lastRec}`);
    }
    if (/\b(pause|stop|resume|reactivate)\b/.test(q) && camp && /\b(campaign|it|now|the)\b/.test(q) && !/\bshould\b|\?$/.test(q.trim())) {
      const status = /resume|reactivate/.test(q) ? 'active' : 'paused';
      run('propose_action', { action_type: 'update_campaign', payload: { sponsor_campaign_id: camp.sponsor_campaign_id, status }, rationale: 'User request' });
      return out(`Drafted: set **${camp.campaign_name}** to **${status}** — awaiting your confirmation.`);
    }
    // unanswerable
    for (const [re, what] of UNANSWERABLE) if (re.test(q)) { const d = run('describe_data'); let facts = ''; if (brand) { const e = run('get_entity', { query: brand.brand_name, as_of: asOf }); facts = (e.opportunities || []).map((o) => `\n- **${o.opportunity_id}**: ${o.stage_history.map((h) => h.stage + ' ' + L(h.proposed_value_inr)).join(' → ')} (${o.campaign_name}, brand ${((e.qualification_history || []).slice(-1)[0] || {}).qualification_status || 'none'})`).join(''); if (facts) facts = `\n\n**What the record does show for ${brand.brand_name}:**` + facts + `\n\n_Pattern, not proof:_ ${bumpPattern(ctx, asOf)}`; }
      return out(`**The data can't answer that.** It has no ${what}.${facts}\n\nWhat I *can* tell you is close by: ${/los[te]|withdr/.test(q) ? 'which deals were lost, when, at what stage and value, and the pattern around them (e.g. value changes during negotiation) — ask "show lost deals".' : /bank|cash|received/.test(q) ? 'confirmed cash value (sourced) and the simulated collections ledger.' : 'pipeline, conversion and campaign metrics from the sponsorship dataset.'}\n\nGaps in this dataset: ${d.not_available.slice(0, 5).join('; ')}.`); }
    // calculation
    const expr = q0.match(/[-(]?\d[\d,.\s]*\s*[-+*/x×]\s*[\d(][\d,.\s+\-*/x×()%]*/);
    if (/\b(calculate|compute|what is|what's)\b/.test(q) && expr) { const e = expr[0].replace(/[x×]/g, '*'); const r = run('calculate', { expression: e }); if (r.result != null) return out(`${e.trim()} = **${Number(r.result).toLocaleString('en-IN', { maximumFractionDigits: 4 })}**`); }

    // comparisons between dates
    if (/\b(change|changed|since|between|compare)\b/.test(q) && (q.match(/(20\d\d-\d\d-\d\d|\d{1,2}\s*(jan|feb|mar|apr)|(jan|feb|mar|apr)[a-z]*\s+\d{1,2})/g) || []).length >= 2) {
      const ds = []; let m; const re = /(20\d\d-\d\d-\d\d)|(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr)[a-z]*|(jan|feb|mar|apr)[a-z]*\s+(\d{1,2})/gi; while ((m = re.exec(q0))) ds.push(parseDate(m[0]));
      const r = run('compare_snapshots', { date_a: ds[0], date_b: ds[1] });
      return out(`**${r.date_a} → ${r.date_b}**\n\n| Metric | ${r.date_a} | ${r.date_b} | Δ |\n|---|---|---|---|\n` + r.deltas.map((d) => `| ${d.metric.replace(/_/g, ' ')} | ${/inr/.test(d.metric) ? L(d.a) : d.a} | ${/inr/.test(d.metric) ? L(d.b) : d.b} | ${/inr/.test(d.metric) ? L(d.delta) : (d.delta > 0 ? '+' : '') + d.delta} |`).join('\n') + (r.target_a !== r.target_b ? `\n\nTarget plan changed: ${r.target_a} → ${r.target_b}.` : ''));
    }

    // brand / entity
    if (ent && ent.type === 'brand' && !/\b(campaign|channel)s?\b/.test(q)) {
      const e = run('get_entity', { query: ent.v, as_of: asOf });
      if (e.note) return out(e.note);
      const op = e.opportunities; const ql = e.qualification_history.slice(-1)[0];
      if (/\bcontact|who\b/.test(q)) return out(`**${e.brand.brand_name}** contacts at ${asOf}: ` + (e.contacts.map((c) => `${c.contact_name} (${c.job_title}, ${c.contact_id})`).join('; ') || 'none') + '.');
      let t = `**${e.brand.brand_name}** (${e.brand.industry}, brand owner ${e.brand.owner_name}) — as of ${asOf}:\n\n- Qualification: **${ql ? ql.qualification_status : 'none'}**${ql ? ` (${ql.effective_at.slice(0, 10)}, via ${ql.source_campaign_name}) — “${ql.reason}”` : ''}\n- Interactions: ${e.interactions.length} across ${Array.from(new Set(e.interactions.map((i) => i.campaign_name))).join(', ') || '—'}; last: ${e.interactions.length ? e.interactions[e.interactions.length - 1].event_type + ' on ' + e.interactions[e.interactions.length - 1].occurred_at.slice(0, 10) : '—'}\n`;
      t += op.length ? op.map((o) => `- ${o.opportunity_id} *${o.opportunity_name}*: **${o.stage}**, ${L(o.stage === 'partner_confirmed' ? o.confirmed_value_inr : o.proposed_value_inr)} ${o.support_type}, owner ${o.owner_name}, ${o.days_in_stage}d in stage. Path: ${o.stage_history.map((h) => h.stage).join(' → ')}`).join('\n') : '- No opportunity yet' + (ql && ql.qualification_status === 'qualified' ? ' — **qualified but no proposal: a leak.**' : '.');
      if (e.payments_simulated.length) t += '\n- Collections (simulated): ' + e.payments_simulated.map((p) => `${L(p.received_inr)} of ${L(p.invoiced_inr)} received (${p.status}${p.overdue_reason ? ', ' + p.overdue_reason : ''})`).join('; ');
      if (e.attendee_activations.length) t += '\n- Linked attendee campaign: ' + e.attendee_activations.map((x) => x.attendee_campaign).join(', ') + ' (association only, not causal).';
      const leak = ql && ql.qualification_status === 'qualified' && !op.length; mem.lastRec = leak ? `Send a proposal to ${e.brand.brand_name} (qualified, no opportunity)` : op.some((o) => o.days_in_stage > 14 && ['prospecting', 'contacted', 'proposal_sent', 'negotiating'].includes(o.stage)) ? `Close-or-kill review for ${e.brand.brand_name} (idle > 14 days)` : mem.lastRec;
      return out(t);
    }
    // owner
    if (ent && ent.type === 'owner' && !camp) {
      const e = run('get_entity', { query: ent.v, as_of: asOf }); const o = e.as_opportunity_owner, b = e.as_brand_owner;
      return out(`**${e.name}** — as of ${asOf}:\n\n` + (o ? `- Opportunity owner: ${o.opps} deals, **${o.confirmed} confirmed (${L(o.confirmed_value_inr)})**, ${o.lost} lost/withdrawn, ${o.open} open (${o.stale_open} idle >14d, ${L(o.open_pipeline_inr)})\n` : '- Owns no opportunities\n') + (b ? `- Brand owner: ${b.brands} brands, ${b.confirmed_brands} became partners (${P(b.confirmed_brands / b.brands)})\n` : '') + (e.campaigns_owned.length ? `- Campaigns: ${e.campaigns_owned.join(', ')}\n` : '') + (e.tasks.length ? `- Tasks: ${e.tasks.join('; ')}` : ''));
    }
    // campaign-specific
    const wantsRank = /\b(best|worst|top|bottom|rank|which|compare|all campaigns|by campaign|per campaign|channels?)\b/.test(q);
    if (ent && ent.type === 'campaign' && !(/\b(best|worst|rank|compare)\b/.test(q))) {
      const c = run('get_campaigns', { ...A, campaign: ent.v }).campaigns[0];
      if (/funnel|drop|bottleneck|where/.test(q)) { const f = run('get_funnel', { ...A, campaign: ent.v }); return out(`**${c.campaign_name} funnel** (${asOf}):\n\n` + f.funnel.map((s, i) => `- ${s.stage}: **${s.n}**${i ? ' (' + P(f.funnel[i - 1].n ? s.n / f.funnel[i - 1].n : null) + ' of previous)' : ''}`).join('\n') + `\n\nBiggest drop: ${biggestDrop(f.funnel)}.`); }
      mem.lastRec = c.verdict === 'STOP' ? `Pause ${c.campaign_name} and move its owner's time to warm channels` : c.verdict === 'CHANGE' ? `Redesign ${c.campaign_name} offer: test ₹50K entry package and warm hand-off` : `Scale ${c.campaign_name}: double the intro/referral volume`;
      return out(`**${c.campaign_name}** (${c.sponsor_campaign_id}, owner ${c.owner_name}) — verdict **${c.verdict}**: ${c.verdict_reason}\n\n- Effort: ${c.interactions} interactions (${P(c.effort_share)} of all)\n- Brands: ${c.brands_touched} touched → ${c.brands_replied} replied (${P(c.reply_rate)}) → ${c.brands_meeting_held} meetings → ${c.qualified_brands} qualified (${P(c.qualification_rate)})\n- Deals: ${c.opps} opps, ${c.confirmed} confirmed (${L(c.confirmed_value_inr)}), ${c.lost_or_withdrawn} lost/withdrawn, ${c.open_opps} open (${c.stale_open} idle >14d)\n- Spend (SIMULATED): ${L(c.spent_inr)} → cost/qualified ${L(c.cost_per_qualified)}, cost/win ${L(c.cost_per_win)}\n\n**Next step:** ${mem.lastRec}. Say "create a task for this" to queue it.`);
    }
    // ranking campaigns / what to scale or stop
    if (wantsRank && /campaign|channel|source|perform|scale|stop|cut|double down|prioriti|invest|allocate|budget/.test(q) || /\b(what should|recommend|double down|where should|reallocate|prioriti[sz]e)\b/.test(q)) {
      const r = run('get_campaigns', A).campaigns.sort((a, b) => b.confirmed_value_inr - a.confirmed_value_inr || b.qualification_rate - a.qualification_rate);
      const sc = r.filter((c) => c.verdict === 'SCALE'), st = r.filter((c) => c.verdict === 'STOP'), ch = r.filter((c) => c.verdict === 'CHANGE');
      const effS = sc.reduce((s, c) => s + c.effort_share, 0), valS = sc.reduce((s, c) => s + (c.value_share || 0), 0);
      const tbl = '| Campaign | Effort | Touched | Qualified | Won | Value | Verdict |\n|---|---|---|---|---|---|---|\n' + r.map((c) => `| ${c.campaign_name} | ${P(c.effort_share)} | ${c.brands_touched} | ${c.qualified_brands} (${P(c.qualification_rate)}) | ${c.confirmed} | ${L(c.confirmed_value_inr)} | **${c.verdict}** |`).join('\n');
      mem.lastRec = st.length ? `Pause ${st.map((c) => c.campaign_name).join(' and ')}; reassign effort to ${sc.map((c) => c.campaign_name).join(', ')}` : 'Rebalance effort toward SCALE campaigns'; mem.lastOwner = st.length ? st[0].owner_name : null;
      return out(`**Scale ${sc.map((c) => c.campaign_name).join(', ') || '—'}; ${st.length ? 'stop ' + st.map((c) => c.campaign_name).join(', ') : 'nothing to stop yet'}${ch.length ? '; change ' + ch.map((c) => c.campaign_name).join(', ') : ''}.** As of ${asOf}, SCALE campaigns generated ${P(valS)} of confirmed value with ${P(effS)} of outreach effort.\n\n${tbl}\n\n_Verdicts are rule-based (see Campaigns → rules). Budgets are simulated; small samples flagged (warm intros n=${(r.find((c) => c.sponsor_campaign_id === 'SC02') || {}).brands_touched})._\n\n**Next step:** ${mem.lastRec}. Say "create a task for this".`);
    }
    // forecast / goal
    if (/forecast|will we|hit (the )?(goal|target)|on track|projection|project|expected|gap/.test(q)) {
      const f = run('get_forecast', A);
      return out(`**Forecast: ${f.forecast_partnerships} partnerships vs goal ${f.goal ?? 'n/a'}** (confirmed ${f.confirmed}) as of ${asOf}; forecast value ${L(f.forecast_value_inr)}.\n\n- Method: ${f.method}\n- A naive stage-only model would say ${f.naive_forecast_partnerships} — it ignores that the open deals come from channels that have never won (e.g. email p=${P((f.channel_win_rates.SC01 || {}).p)}) and have been idle a median ${ctx.S(asOf).kpi.median_open_idle_days} days vs a ${ctx.S(asOf).kpi.median_cycle_days}-day won-deal cycle.\n- Top open deals by weighted value: ${f.open_deals.sort((a, b) => b.weighted_inr - a.weighted_inr).slice(0, 3).map((o) => `${o.brand_name} (${o.stage}, ${L(o.weighted_inr)})`).join(', ') || 'none'}\n\n_Evidence: empirical win-rates from ${Object.values(f.stage_win_rates)[0].n} closed deals; idle factors are an assumption._`);
    }
    // collections / cash
    if (/cash|collect|paid|payment|invoice|outstanding|receiv|overdue|money/.test(q) && !/task/.test(q)) {
      const c = run('get_collections', { ...A, status: /overdue|late|unpaid/.test(q) ? 'overdue' : undefined }); const k = run('get_kpis', A);
      return out(`**Confirmed cash: ${L(k.confirmed_cash_inr)} (SOURCED); received ${L(c.received_inr)} = ${P(c.collection_rate)} (SIMULATED ledger)**, outstanding ${L(c.outstanding_inr)} as of ${asOf}.\n\n- In-kind value ${L(k.confirmed_inkind_inr)} is excluded from cash.\n- ${k.withdrawn_after_confirm} deal(s) withdrew after confirmation — confirmed ≠ cash.\n` + (c.rows.length && /overdue|late|unpaid|who/.test(q) ? c.rows.slice(0, 10).map((r) => `- ${r.brand_name}: ${L(r.outstanding_inr)} outstanding (${r.overdue_reason || r.status}), owner ${r.owner_name}`).join('\n') : '') + `\n\n_The source has no bank receipts; payments are simulated from stated terms (50% advance in 7 days, balance 5 days pre-fest)._`);
    }
    // leakage
    if (/leak|missed|qualified (brands )?(but|without|with no|that have no|have no)|no (opp|opportunit|proposal)|untapped|low.hanging|quick win/.test(q)) {
      const b = run('get_brands', { ...A, flag: 'qualified_no_opp' });
      mem.lastRec = `Send proposals to the ${b.count} qualified brands with no opportunity`;
      return out(`**${b.count} qualified brands have no opportunity** as of ${asOf} — the cheapest pipeline you have.\n\n` + b.brands.slice(0, 18).map((x) => `- ${x.brand_name} (${x.industry}, via ${x.qual_campaign})`).join('\n') + `\n\nWarm-channel qualified brands converted at 54–100% in 2025, so even half of these is material. **Next step:** ${mem.lastRec}.`);
    }
    // stale / pipeline
    if (/stale|stuck|idle|pipeline|open (deals|opps|opportunities)|negotiat|proposal/.test(q)) {
      const stOnly = /stale|stuck|idle/.test(q); const o = run('get_opportunities', { ...A, stage: /negotiat/.test(q) ? 'negotiating' : /proposal/.test(q) ? 'proposal_sent' : 'open', stale_only: stOnly });
      mem.lastRec = 'Close-or-kill review for opportunities idle > 14 days'; const k = ctx.S(asOf).kpi;
      return out(`**${o.count} ${stOnly ? 'stale ' : ''}${/negotiat/.test(q) ? 'negotiating' : /proposal/.test(q) ? 'proposal-stage' : 'open'} opportunities worth ${L(o.total_proposed_inr)}** as of ${asOf} (median idle ${k.median_open_idle_days}d vs ${k.median_cycle_days}-day median won cycle).\n\n` + o.opportunities.sort((a, b) => b.days_in_stage - a.days_in_stage).slice(0, 10).map((x) => `- ${x.brand_name} — ${x.stage}, ${L(x.proposed_value_inr)}, ${x.days_in_stage}d idle, ${x.campaign_name}, brand ${x.brand_qualification}`).join('\n') + `\n\n**Next step:** ${mem.lastRec}.`);
    }
    if (/lost|withdr/.test(q)) {
      const lo = run('get_opportunities', { ...A, stage: 'lost' }), wd = run('get_opportunities', { ...A, stage: 'withdrawn' });
      const all = lo.opportunities.concat(wd.opportunities);
      return out(`**${all.length} deals lost/withdrawn (${L(all.reduce((s, o) => s + o.proposed_value_inr, 0))} proposed)** as of ${asOf}:\n\n` + all.map((o) => `- ${o.brand_name}: ${o.stage}, ${L(o.proposed_value_inr)}, ${o.campaign_name}, brand ${o.brand_qualification}${o.ever_confirmed ? ' — **was confirmed first**' : ''}`).join('\n') + `\n\n_The data records outcomes but no loss reasons, so causes are inference. Pattern: none came from warm channels' won-deal path; check value changes in each deal's history ("tell me about <brand>")._`);
    }
    if (/owner|team|who (is|are)|leaderboard|people/.test(q)) {
      const o = run('get_owners', A);
      return out(`**Opportunity owners (${asOf})**\n\n| Owner | Deals | Confirmed | Value | Open (stale) |\n|---|---|---|---|---|\n` + o.opportunity_owners.map((x) => `| ${x.owner_name} | ${x.opps} | ${x.confirmed} | ${L(x.confirmed_value_inr)} | ${x.open} (${x.stale_open}) |`).join('\n') + `\n\n**Brand owners:** ` + o.brand_owners.map((x) => `${x.owner_name} ${x.confirmed_brands}/${x.brands}`).join(', ') + ' brands converted.');
    }
    if (/trend|week|over time|momentum|velocity|pace/.test(q)) {
      const t = run('get_trend', A).weeks;
      return out(`**Weekly activity (${asOf})**\n\n| Week | Outreach | Replies | Meetings | Qualified | Confirmed | Value |\n|---|---|---|---|---|---|---|\n` + t.map((w) => `| ${w.week} | ${w.outreach} | ${w.replies} | ${w.meetings} | ${w.qualified} | ${w.confirmed} | ${L(w.confirmed_value_inr)} |`).join('\n') + `\n\nPeak confirmations: week of ${t.slice().sort((a, b) => b.confirmed - a.confirmed)[0].week}.`);
    }
    if (/task|to.?do|overdue|action item/.test(q)) {
      const t = run('get_tasks', { overdue_only: /overdue/.test(q), owner: owner || undefined });
      return out(`**${t.count} task(s)${/overdue/.test(q) ? ' overdue' : ''}** (as of ${t.as_of}):\n\n` + t.tasks.map((x) => `- [${x.status}] ${x.title} — ${x.owner_name}, due ${x.due_at || '—'}${x.overdue ? ' **(overdue)**' : ''}${x.created_by === 'copilot' ? ' · by copilot' : ''}`).join('\n'));
    }
    if (/funnel|conversion|convert|bottleneck|drop.?off|where .* los/.test(q)) {
      const f = run('get_funnel', A);
      return out(`**Brand funnel (${asOf})**\n\n` + f.funnel.map((s) => `- ${s.stage}: **${s.n}**${s.conv_from_prev != null ? ' (' + P(s.conv_from_prev) + ')' : ''}`).join('\n') + `\n\nBottleneck: ${biggestDrop(f.funnel.map((x) => ({ stage: x.stage, n: x.n })))}. Note stages are distinct-brand counts and not strictly nested.`);
    }
    if (/how (are|is) (we|it) doing|status|summary|overview|progress|kpi|headline|where do we stand|goal|target|how many (partners|partnerships|sponsors|deals)|confirmed|qualified/.test(q)) {
      const k = run('get_kpis', A);
      return out(`**${k.confirmed_partnerships}/${k.partnerships_goal ?? '—'} partnerships confirmed and ${k.qualified_brands}/${k.qualified_goal ?? '—'} brands qualified** as of ${asOf} (${k.target_version || 'no target yet'}; ${k.days_to_fest > 0 ? k.days_to_fest + ' days to fest' : 'fest started/finished'}).\n\n- Confirmed value ${L(k.confirmed_value_inr)} = ${L(k.confirmed_cash_inr)} cash + ${L(k.confirmed_inkind_inr)} in-kind; avg deal ${L(k.avg_deal_inr)}\n- Open pipeline ${L(k.open_pipeline_inr)} in ${k.open_opps} deals, ${k.stale_open_opps} idle >14d → evidence-weighted ${L(k.weighted_pipeline_channel_inr)}\n- Forecast ${k.forecast_partnerships_channel} partnerships\n- Cash received (SIMULATED) ${L(k.cash_received_inr)} of ${L(k.cash_invoiced_inr)} (${P(k.collection_rate)})`);
    }
    return out(`I couldn't map that to the data with confidence, so I won't guess. I can answer, for any date (e.g. "as of 15 March"):\n\n- status vs goals, funnel & bottlenecks, forecast\n- campaign performance and what to scale/stop\n- a brand, campaign or team member ("tell me about Beardo")\n- stale pipeline, leakage, lost deals, collections\n- create a task / move a deal stage (with your confirmation)\n\n_Tip: add a Gemini key in Settings for free-form questions; this offline analyst is deterministic._`);
  }
  function bumpPattern(ctx, asOf) {
    const S = ctx.S(asOf), db = ctx.db(), cut = ctx.Engine.cutoffOf(asOf);
    const lost = S.opps.filter((o) => o.stage === 'lost' || o.stage === 'withdrawn');
    const bumpF = (o) => { const h = db.oppHistory.filter((x) => x.opportunity_id === o.opportunity_id && x.effective_at <= cut).sort((a, b) => (a.effective_at < b.effective_at ? -1 : 1)); return h.some((x, i) => i && x.proposed_value_inr > h[i - 1].proposed_value_inr); };
    const wonBumped = S.opps.filter((o) => o.stage === 'partner_confirmed').filter(bumpF).length;
    const bumped = lost.filter((o) => { const h = db.oppHistory.filter((x) => x.opportunity_id === o.opportunity_id && x.effective_at <= cut).sort((a, b) => (a.effective_at < b.effective_at ? -1 : 1)); return h.some((x, i) => i && x.proposed_value_inr > h[i - 1].proposed_value_inr); });
    const camps = {}; bumped.forEach((o) => (camps[o.campaign_name] = (camps[o.campaign_name] || 0) + 1));
    return `${bumped.length} of ${lost.length} lost/withdrawn deals had their proposed value raised during the deal (by campaign: ${Object.entries(camps).map(([k, v]) => k + ' ' + v).join(', ') || '—'}); ${wonBumped} won deal(s) had a value increase.`;
  }
  function biggestDrop(f) { let worst = null; for (let i = 1; i < f.length; i++) { const a = f[i - 1].n, b = f[i].n; if (a > 0 && b <= a) { const r = b / a; if (!worst || r < worst.r) worst = { r, from: f[i - 1].stage, to: f[i].stage }; } } return worst ? `${worst.from} → ${worst.to} (${Math.round(worst.r * 100)}% carry through)` : 'none'; }

  root.Copilot = { makeTools, runGemini, offlineAnswer, systemPrompt, DATA_DICT, L, P };
})(typeof window !== 'undefined' ? window : globalThis);
