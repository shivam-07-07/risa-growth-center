/* RISA Sponsorship Growth Center — analytics engine (pure functions, no DOM).
   All timestamps are IST wall-clock strings 'YYYY-MM-DDTHH:MM:SS' (source has +05:30).
   A selected date D means end of day D in Asia/Kolkata => cutoff 'D T23:59:59'. */
(function (root) {
  'use strict';

  const STAGES_OPEN = ['prospecting', 'contacted', 'proposal_sent', 'negotiating'];
  const STAGE_ORDER = { prospecting: 0, contacted: 1, proposal_sent: 2, negotiating: 3, partner_confirmed: 4, lost: 5, withdrawn: 5 };
  const ROOT_TOUCH = ['outreach_sent', 'introduction_received', 'web_inbound'];
  const DAY = 86400000;

  // ---------- helpers ----------
  const toRows = (t) => t.rows.map((r) => { const o = {}; t.cols.forEach((c, i) => (o[c] = r[i])); return o; });
  const cutoffOf = (d) => d + 'T23:59:59';
  const dParse = (s) => new Date(s.slice(0, 19) + 'Z').getTime(); // treat IST wall-clock as a UTC-like axis (consistent)
  const daysBetween = (a, b) => Math.floor((dParse(b) - dParse(a)) / DAY);
  const uniq = (a) => Array.from(new Set(a));
  const sum = (a, f) => a.reduce((s, x) => s + (f ? f(x) : x), 0);
  const groupBy = (a, f) => a.reduce((m, x) => { const k = f(x); (m[k] = m[k] || []).push(x); return m; }, {});
  const pct = (n, d) => (d ? n / d : null);
  const round = (x, p = 1) => (x == null ? null : Math.round(x * 10 ** p) / 10 ** p);
  const addDays = (s, n) => { const t = new Date(dParse(s) + n * DAY).toISOString().slice(0, 19); return t; };
  function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967295; }
  function isoWeekStart(s) { const t = new Date(s.slice(0, 10) + 'T00:00:00Z'); const wd = (t.getUTCDay() + 6) % 7; return new Date(t.getTime() - wd * DAY).toISOString().slice(0, 10); }

  // latest full-state version per key with effective <= cutoff; ties broken by load order (seq)
  function latestBy(rows, keyF, tsF, cutoff) {
    const m = {};
    for (const r of rows) {
      const ts = tsF(r); if (ts > cutoff) continue;
      const k = keyF(r); const cur = m[k];
      if (!cur || ts > tsF(cur) || (ts === tsF(cur) && r._seq > cur._seq)) m[k] = r;
    }
    return m;
  }
  function dedupe(rows, idF) {
    const seen = new Map(); const out = []; let dupIdentical = 0, dupConflict = 0;
    for (const r of rows) {
      const id = idF(r);
      if (seen.has(id)) { const prev = seen.get(id); if (JSON.stringify({ ...prev, _seq: 0 }) === JSON.stringify({ ...r, _seq: 0 })) dupIdentical++; else dupConflict++; continue; }
      seen.set(id, r); out.push(r);
    }
    return { rows: out, dupIdentical, dupConflict };
  }

  // ---------- simulated enrichment (clearly labelled; NOT in source) ----------
  const SIM_BUDGETS = {
    SC01: { budget_inr: 30000, spent_inr: 27500, basis: 'Email tool + contact-data subscription' },
    SC02: { budget_inr: 15000, spent_inr: 12000, basis: 'Alumni/partner intro meetups, thank-you gifts' },
    SC03: { budget_inr: 25000, spent_inr: 24000, basis: 'LinkedIn Sales Navigator seats' },
    SC04: { budget_inr: 10000, spent_inr: 8500, basis: 'Partner form + landing page + small boosts' },
    SC05: { budget_inr: 40000, spent_inr: 36000, basis: 'Creator referral bounties (pay on intro)' },
    SC06: { budget_inr: 5000, spent_inr: 4500, basis: 'Email sequences to dormant brands' }
  };

  function simulateCollections(db) {
    // Payment terms assumption: 50% advance due 7 days after confirmation, 50% balance due 5 days before fest.
    // Payments generated deterministically from opportunity id (seeded hash) — SIMULATED.
    const pays = [];
    const fest = db.event.event_starts_at;
    const balanceDue = addDays(fest, -5).slice(0, 10) + 'T18:00:00';
    for (const opp of db.opportunities) {
      if (opp.support_type !== 'cash') continue;
      const hist = db.oppHistory.filter((h) => h.opportunity_id === opp.opportunity_id).sort((a, b) => (a.effective_at < b.effective_at ? -1 : 1));
      const conf = hist.find((h) => h.stage === 'partner_confirmed');
      if (!conf || conf._seq >= 1e6) continue; // only source confirmations get simulated payments
      const later = hist.filter((h) => h.effective_at > conf.effective_at);
      const withdrew = later.some((h) => h.stage === 'withdrawn' || h.stage === 'lost');
      const val = conf.confirmed_value_inr || conf.proposed_value_inr;
      const r1 = hash(opp.opportunity_id + 'a'), r2 = hash(opp.opportunity_id + 'b');
      if (withdrew) continue; // no advance was received (assumption) -> illustrates risk of no-advance terms
      if (r1 < 0.85) pays.push({ payment_id: 'PAY-' + opp.opportunity_id + '-A', opportunity_id: opp.opportunity_id, amount_inr: Math.round(val / 2), kind: 'advance', received_at: addDays(conf.effective_at, 2 + Math.floor(r1 * 9)), simulated: true });
      if (r2 < 0.72) pays.push({ payment_id: 'PAY-' + opp.opportunity_id + '-B', opportunity_id: opp.opportunity_id, amount_inr: val - (r1 < 0.85 ? Math.round(val / 2) : 0), kind: r1 < 0.85 ? 'balance' : 'full', received_at: addDays(balanceDue, -Math.floor(r2 * 12)), simulated: true });
    }
    return { payments: pays, terms: { advance_share: 0.5, advance_due_days: 7, balance_due: balanceDue } };
  }

  const SEED_TASKS = [
    { task_id: 'T-001', title: 'Send proposals to qualified brands that have no opportunity yet', owner_name: 'Riya Kapoor', due_at: '2025-03-20', status: 'todo', priority: 'high', linked_type: 'insight', linked_id: 'leak_qualified_no_opp', created_by: 'seed', created_at: '2025-03-15T10:00:00' },
    { task_id: 'T-002', title: 'Pause Brand Discovery Email for brands without a fit signal', owner_name: 'Kabir Shah', due_at: '2025-03-18', status: 'doing', priority: 'high', linked_type: 'campaign', linked_id: 'SC01', created_by: 'seed', created_at: '2025-03-15T10:05:00' },
    { task_id: 'T-003', title: 'Close-or-kill review for negotiations idle > 21 days', owner_name: 'Nisha Rao', due_at: '2025-03-25', status: 'todo', priority: 'high', linked_type: 'insight', linked_id: 'stale_pipeline', created_by: 'seed', created_at: '2025-03-15T10:10:00' },
    { task_id: 'T-004', title: 'Ask 2025 confirmed partners for 2 warm introductions each', owner_name: 'Meera Iyer', due_at: '2025-03-28', status: 'todo', priority: 'medium', linked_type: 'campaign', linked_id: 'SC02', created_by: 'seed', created_at: '2025-03-15T10:15:00' },
    { task_id: 'T-005', title: 'Chase advance invoices unpaid > 7 days after confirmation', owner_name: 'Riya Kapoor', due_at: '2025-04-04', status: 'todo', priority: 'high', linked_type: 'insight', linked_id: 'collections_overdue', created_by: 'seed', created_at: '2025-03-20T09:00:00' },
    { task_id: 'T-006', title: 'Brief creators on the partner brief to raise referral fit', owner_name: 'Nisha Rao', due_at: '2025-03-10', status: 'done', priority: 'medium', linked_type: 'campaign', linked_id: 'SC05', created_by: 'seed', created_at: '2025-03-01T09:00:00' },
    { task_id: 'T-007', title: 'Test ₹50K entry package in LinkedIn follow-ups (no price escalation)', owner_name: 'Meera Iyer', due_at: '2025-03-30', status: 'todo', priority: 'medium', linked_type: 'campaign', linked_id: 'SC03', created_by: 'seed', created_at: '2025-03-16T09:00:00' }
  ];

  // ---------- build: raw source + change log -> working database ----------
  function build(raw, ops) {
    ops = ops || [];
    let seq = 0;
    const tag = (rows, src) => rows.map((r) => ({ ...r, _seq: seq++, _src: src }));
    const db = {};
    db.event = toRows(raw.event)[0];
    db.targetsRaw = tag(toRows(raw.targets), 'source');
    db.brands = tag(toRows(raw.brands), 'source');
    db.contacts = tag(toRows(raw.contacts), 'source');
    db.campaigns = tag(toRows(raw.campaigns), 'source').map((c) => ({ ...c, status: 'active', ...SIM_BUDGETS[c.sponsor_campaign_id], budget_simulated: true }));
    const I = dedupe(tag(toRows(raw.interactions), 'source'), (r) => r.interaction_id);
    const Q = dedupe(tag(toRows(raw.qualification), 'source'), (r) => r.history_id);
    const H = dedupe(tag(toRows(raw.opp_history), 'source'), (r) => r.history_id);
    db.interactions = I.rows; db.qualification = Q.rows; db.oppHistory = H.rows;
    db.opportunities = tag(toRows(raw.opportunities), 'source');
    db.activations = tag(toRows(raw.activations), 'source');
    db.dq = {
      interactions: { raw: raw.interactions.rows.length, kept: I.rows.length, identical_dups_removed: I.dupIdentical, conflicting_dups: I.dupConflict },
      qualification: { raw: raw.qualification.rows.length, kept: Q.rows.length, identical_dups_removed: Q.dupIdentical, conflicting_dups: Q.dupConflict },
      opp_history: { raw: raw.opp_history.rows.length, kept: H.rows.length, identical_dups_removed: H.dupIdentical, conflicting_dups: H.dupConflict }
    };
    db.targets = db.targetsRaw.map((t) => ({ ...t, cash_goal_inr: null }));
    const col = simulateCollections(db);
    db.payments = col.payments; db.paymentTerms = col.terms;
    db.tasks = SEED_TASKS.map((t) => ({ ...t }));
    db.notes = [];
    // apply change log (append-only; source rows are never mutated)
    seq = 1e6;
    db.applied = [];
    for (const op of ops) { try { applyOp(db, op, () => seq++); db.applied.push(op); } catch (e) { db.applied.push({ ...op, error: String(e.message || e) }); } }
    db.idx = {
      brand: Object.fromEntries(db.brands.map((b) => [b.brand_id, b])),
      contact: Object.fromEntries(db.contacts.map((c) => [c.contact_id, c])),
      campaign: Object.fromEntries(db.campaigns.map((c) => [c.sponsor_campaign_id, c])),
      opp: Object.fromEntries(db.opportunities.map((o) => [o.opportunity_id, o]))
    };
    return db;
  }

  function nextId(prefix, list, key) {
    let n = 0; for (const r of list) { const m = String(r[key]).match(/(\d+)$/); if (m && String(r[key]).startsWith(prefix)) n = Math.max(n, +m[1]); }
    return prefix + String(n + 1).padStart(3, '0');
  }

  function applyOp(db, op, nseq) {
    const p = op.payload || {};
    const campName = (id) => (db.campaigns.find((c) => c.sponsor_campaign_id === id) || {}).campaign_name;
    switch (op.type) {
      case 'opp_update': {
        const opp = db.opportunities.find((o) => o.opportunity_id === p.opportunity_id);
        if (!opp) throw new Error('Unknown opportunity ' + p.opportunity_id);
        const prev = Object.values(latestBy(db.oppHistory.filter((h) => h.opportunity_id === p.opportunity_id), (h) => h.opportunity_id, (h) => h.effective_at, p.effective_at))[0];
        if (!prev) throw new Error('Opportunity has no history before ' + p.effective_at);
        const stage = p.stage || prev.stage;
        const proposed = p.proposed_value_inr != null ? +p.proposed_value_inr : prev.proposed_value_inr;
        const confirmed = stage === 'partner_confirmed' ? (p.confirmed_value_inr != null ? +p.confirmed_value_inr : proposed) : 0;
        const owner = p.owner_name || prev.owner_name;
        db.oppHistory.push({ ...prev, history_id: 'OHX' + op.id, stage, proposed_value_inr: proposed, confirmed_value_inr: confirmed, owner_name: owner, effective_at: p.effective_at, _seq: nseq(), _src: 'edit', _op: op.id });
        break;
      }
      case 'opp_create': {
        const b = db.brands.find((x) => x.brand_id === p.brand_id); if (!b) throw new Error('Unknown brand ' + p.brand_id);
        const id = p.opportunity_id || nextId('ON', db.opportunities, 'opportunity_id');
        db.opportunities.push({ opportunity_name: p.opportunity_name || b.brand_name + ' festival partnership', brand_name: b.brand_name, primary_contact_name: p.primary_contact_name || null, originating_campaign_name: campName(p.sponsor_campaign_id), support_type: p.support_type || 'cash', created_at: p.effective_at, opportunity_id: id, brand_id: b.brand_id, primary_contact_id: p.primary_contact_id || null, sponsor_campaign_id: p.sponsor_campaign_id, _seq: nseq(), _src: 'edit', _op: op.id });
        db.oppHistory.push({ opportunity_name: p.opportunity_name || b.brand_name + ' festival partnership', brand_name: b.brand_name, stage: p.stage || 'prospecting', proposed_value_inr: +p.proposed_value_inr || 0, confirmed_value_inr: 0, owner_name: p.owner_name, effective_at: p.effective_at, history_id: 'OHX' + op.id, opportunity_id: id, brand_id: b.brand_id, owner_id: null, _seq: nseq(), _src: 'edit', _op: op.id });
        break;
      }
      case 'qual_update': {
        const b = db.brands.find((x) => x.brand_id === p.brand_id); if (!b) throw new Error('Unknown brand ' + p.brand_id);
        db.qualification.push({ brand_name: b.brand_name, qualification_status: p.qualification_status, reason: p.reason || 'Updated in Growth Center', source_campaign_name: campName(p.sponsor_campaign_id), effective_at: p.effective_at, history_id: 'BQX' + op.id, brand_id: b.brand_id, sponsor_campaign_id: p.sponsor_campaign_id, _seq: nseq(), _src: 'edit', _op: op.id });
        break;
      }
      case 'interaction_add': {
        const b = db.brands.find((x) => x.brand_id === p.brand_id); if (!b) throw new Error('Unknown brand ' + p.brand_id);
        const c = db.contacts.find((x) => x.contact_id === p.contact_id) || {};
        const camp = db.campaigns.find((x) => x.sponsor_campaign_id === p.sponsor_campaign_id) || {};
        db.interactions.push({ brand_name: b.brand_name, contact_name: c.contact_name || null, campaign_name: camp.campaign_name, channel: camp.channel, event_type: p.event_type, outcome: p.outcome, summary: p.summary || 'Logged in Growth Center', occurred_at: p.effective_at, interaction_id: 'SIX' + op.id, attempt_id: p.attempt_id || 'SAX' + op.id, origin_interaction_id: null, brand_id: b.brand_id, contact_id: p.contact_id || null, sponsor_campaign_id: p.sponsor_campaign_id, owner_id: camp.owner_id, _seq: nseq(), _src: 'edit', _op: op.id });
        break;
      }
      case 'campaign_update': {
        const c = db.campaigns.find((x) => x.sponsor_campaign_id === p.sponsor_campaign_id); if (!c) throw new Error('Unknown campaign ' + p.sponsor_campaign_id);
        for (const k of ['status', 'budget_inr', 'spent_inr', 'owner_name', 'objective']) if (p[k] != null && p[k] !== '') c[k] = (k.endsWith('_inr') ? +p[k] : p[k]);
        c._edited = true; break;
      }
      case 'campaign_create': {
        const id = p.sponsor_campaign_id || nextId('SCN', db.campaigns, 'sponsor_campaign_id');
        db.campaigns.push({ campaign_name: p.campaign_name, channel: p.channel || 'other', objective: p.objective || '', audience: p.audience || '', owner_name: p.owner_name || '', planned_start_at: p.effective_at, planned_end_at: p.planned_end_at || null, created_at: p.effective_at, sponsor_campaign_id: id, owner_id: null, status: 'active', budget_inr: +p.budget_inr || 0, spent_inr: 0, basis: 'Created in Growth Center', budget_simulated: false, _seq: nseq(), _src: 'edit', _op: op.id });
        break;
      }
      case 'target_add': {
        db.targets.push({ effective_at: p.effective_at, qualified_brands_goal: +p.qualified_brands_goal, confirmed_partnerships_goal: +p.confirmed_partnerships_goal, cash_goal_inr: p.cash_goal_inr != null && p.cash_goal_inr !== '' ? +p.cash_goal_inr : null, target_version: p.target_version || 'Growth Center revision', _seq: nseq(), _src: 'edit', _op: op.id });
        break;
      }
      case 'payment_add': {
        db.payments.push({ payment_id: 'PAYX' + op.id, opportunity_id: p.opportunity_id, amount_inr: +p.amount_inr, kind: p.kind || 'manual', received_at: p.effective_at, simulated: false, _op: op.id });
        break;
      }
      case 'task_create': {
        db.tasks.push({ task_id: p.task_id || nextId('T-', db.tasks, 'task_id'), title: p.title, owner_name: p.owner_name || 'Unassigned', due_at: p.due_at || null, status: p.status || 'todo', priority: p.priority || 'medium', linked_type: p.linked_type || null, linked_id: p.linked_id || null, rationale: p.rationale || null, created_by: op.by || 'user', created_at: op.ts, _op: op.id });
        break;
      }
      case 'task_update': {
        const t = db.tasks.find((x) => x.task_id === p.task_id); if (!t) throw new Error('Unknown task ' + p.task_id);
        for (const k of ['title', 'owner_name', 'due_at', 'status', 'priority']) if (p[k] != null) t[k] = p[k];
        break;
      }
      case 'task_delete': { db.tasks = db.tasks.filter((x) => x.task_id !== p.task_id); break; }
      default: throw new Error('Unknown op ' + op.type);
    }
  }

  // ---------- snapshot: everything computed for one as-of date ----------
  function snapshot(db, asOf) {
    const cutoff = cutoffOf(asOf);
    const S = { asOf, cutoff, event: db.event };
    S.daysToFest = daysBetween(cutoff, db.event.event_starts_at);
    const tgt = db.targets.filter((t) => t.effective_at <= cutoff).sort((a, b) => (a.effective_at < b.effective_at ? -1 : a.effective_at > b.effective_at ? 1 : a._seq - b._seq));
    S.target = tgt.length ? { ...tgt[tgt.length - 1] } : null;
    if (S.target && S.target.cash_goal_inr == null) { S.target.cash_goal_inr = null; }

    const brands = db.brands.filter((b) => b.created_at <= cutoff);
    const I = db.interactions.filter((r) => r.occurred_at <= cutoff);
    const qLatest = latestBy(db.qualification, (r) => r.brand_id, (r) => r.effective_at, cutoff);
    const opps = db.opportunities.filter((o) => o.created_at <= cutoff);
    const hLatest = latestBy(db.oppHistory, (r) => r.opportunity_id, (r) => r.effective_at, cutoff);
    const hUpTo = db.oppHistory.filter((h) => h.effective_at <= cutoff);
    const reached = {}; // opp -> max stage order ever reached (non-terminal ladder)
    const everConfirmed = {}; const firstConfirmAt = {};
    for (const h of hUpTo) {
      const o = STAGE_ORDER[h.stage];
      if (h.stage !== 'lost' && h.stage !== 'withdrawn') reached[h.opportunity_id] = Math.max(reached[h.opportunity_id] ?? -1, o);
      if (h.stage === 'partner_confirmed') { everConfirmed[h.opportunity_id] = true; if (!firstConfirmAt[h.opportunity_id] || h.effective_at < firstConfirmAt[h.opportunity_id]) firstConfirmAt[h.opportunity_id] = h.effective_at; }
    }
    const firstVersionAt = {};
    for (const h of hUpTo) if (!firstVersionAt[h.opportunity_id] || h.effective_at < firstVersionAt[h.opportunity_id]) firstVersionAt[h.opportunity_id] = h.effective_at;

    // opportunity view rows
    const oppRows = opps.filter((o) => hLatest[o.opportunity_id]).map((o) => {
      const h = hLatest[o.opportunity_id];
      const q = qLatest[o.brand_id];
      const daysInStage = daysBetween(h.effective_at, cutoff);
      return {
        opportunity_id: o.opportunity_id, opportunity_name: o.opportunity_name, brand_id: o.brand_id, brand_name: o.brand_name,
        sponsor_campaign_id: o.sponsor_campaign_id, campaign_name: o.originating_campaign_name, support_type: o.support_type,
        stage: h.stage, proposed_value_inr: h.proposed_value_inr || 0, confirmed_value_inr: h.stage === 'partner_confirmed' ? (h.confirmed_value_inr || 0) : 0,
        owner_name: h.owner_name, last_change_at: h.effective_at, days_in_stage: daysInStage, created_at: o.created_at,
        age_days: daysBetween(o.created_at, cutoff), brand_qualification: q ? q.qualification_status : 'none',
        reached_stage: Object.keys(STAGE_ORDER).find((k) => STAGE_ORDER[k] === reached[o.opportunity_id]) || h.stage,
        ever_confirmed: !!everConfirmed[o.opportunity_id], primary_contact_name: o.primary_contact_name, edited: h._src === 'edit',
        is_open: STAGES_OPEN.includes(h.stage), stale: STAGES_OPEN.includes(h.stage) && daysInStage > 14,
        cycle_days: everConfirmed[o.opportunity_id] ? daysBetween(firstVersionAt[o.opportunity_id], firstConfirmAt[o.opportunity_id]) : null
      };
    });
    S.opps = oppRows;

    // stage probabilities from closed cohort (empirical, as of cutoff)
    const closed = oppRows.filter((o) => ['partner_confirmed', 'lost', 'withdrawn'].includes(o.stage));
    S.stageProb = {};
    for (const s of STAGES_OPEN) {
      const coh = closed.filter((o) => STAGE_ORDER[o.reached_stage] >= STAGE_ORDER[s] || (o.stage !== 'partner_confirmed' && reachedAtLeast(db, o.opportunity_id, s, cutoff)));
      const wins = coh.filter((o) => o.stage === 'partner_confirmed').length;
      S.stageProb[s] = { p: coh.length ? wins / coh.length : null, wins, n: coh.length };
    }

    // per-campaign
    const camps = db.campaigns.filter((c) => c.created_at <= cutoff || c._src === 'edit');
    const totalInter = I.length;
    S.campaigns = camps.map((c) => {
      const id = c.sponsor_campaign_id;
      const ci = I.filter((r) => r.sponsor_campaign_id === id);
      const bset = (f) => uniq(ci.filter(f).map((r) => r.brand_id));
      const touched = bset((r) => ROOT_TOUCH.includes(r.event_type));
      const replied = bset((r) => r.event_type === 'replied');
      const positive = bset((r) => r.outcome === 'positive');
      const mtgBooked = bset((r) => r.event_type === 'meeting_booked');
      const mtgHeld = bset((r) => r.event_type === 'meeting_held');
      const optOut = bset((r) => r.event_type === 'opt_out');
      const notInt = bset((r) => r.outcome === 'not_interested');
      const qAll = Object.values(qLatest).filter((q) => q.sponsor_campaign_id === id);
      const qualified = qAll.filter((q) => q.qualification_status === 'qualified').length;
      const co = oppRows.filter((o) => o.sponsor_campaign_id === id);
      const conf = co.filter((o) => o.stage === 'partner_confirmed');
      const lost = co.filter((o) => o.stage === 'lost' || o.stage === 'withdrawn');
      const open = co.filter((o) => o.is_open);
      const proposals = co.filter((o) => STAGE_ORDER[o.reached_stage] >= 2).length;
      const confValue = sum(conf, (o) => o.confirmed_value_inr);
      const confCash = sum(conf.filter((o) => o.support_type === 'cash'), (o) => o.confirmed_value_inr);
      const row = {
        sponsor_campaign_id: id, campaign_name: c.campaign_name, channel: c.channel, owner_name: c.owner_name, status: c.status || 'active',
        budget_inr: c.budget_inr || 0, spent_inr: c.spent_inr || 0, budget_simulated: !!c.budget_simulated,
        interactions: ci.length, effort_share: pct(ci.length, totalInter), attempts: uniq(ci.filter((r) => ROOT_TOUCH.includes(r.event_type)).map((r) => r.attempt_id)).length,
        outreach_sent: ci.filter((r) => r.event_type === 'outreach_sent').length,
        brands_touched: touched.length, brands_replied: replied.length, brands_positive: positive.length, brands_meeting_booked: mtgBooked.length, brands_meeting_held: mtgHeld.length,
        brands_opted_out: optOut.length, brands_not_interested: notInt.length,
        qualified_brands: qualified, opps: co.length, open_opps: open.length, proposals, confirmed: conf.length, lost_or_withdrawn: lost.length,
        confirmed_value_inr: confValue, confirmed_cash_inr: confCash, open_pipeline_inr: sum(open, (o) => o.proposed_value_inr),
        reply_rate: pct(replied.length, touched.length), positive_rate: pct(positive.length, touched.length), meeting_rate: pct(mtgHeld.length, touched.length),
        qualification_rate: pct(qualified, touched.length), touch_to_win: pct(conf.length, touched.length), win_rate_closed: pct(conf.length, conf.length + lost.length),
        optout_rate: pct(optOut.length, touched.length), avg_deal_inr: conf.length ? confValue / conf.length : null,
        cost_per_qualified: qualified ? (c.spent_inr || 0) / qualified : null, cost_per_win: conf.length ? (c.spent_inr || 0) / conf.length : null,
        value_per_rupee: c.spent_inr ? confValue / c.spent_inr : null, stale_open: open.filter((o) => o.stale).length
      };
      row.verdict = verdict(row);
      return row;
    });
    const totConf = sum(S.campaigns, (c) => c.confirmed_value_inr);
    S.campaigns.forEach((c) => (c.value_share = pct(c.confirmed_value_inr, totConf)));

    // brand funnel (distinct brands)
    const touchedAll = uniq(I.filter((r) => ROOT_TOUCH.includes(r.event_type)).map((r) => r.brand_id));
    const qVals = Object.values(qLatest);
    const brandConf = uniq(oppRows.filter((o) => o.stage === 'partner_confirmed').map((o) => o.brand_id));
    S.funnel = [
      { key: 'researched', label: 'Brands researched', n: brands.length },
      { key: 'touched', label: 'Contacted / inbound', n: touchedAll.length },
      { key: 'replied', label: 'Replied', n: uniq(I.filter((r) => r.event_type === 'replied').map((r) => r.brand_id)).length },
      { key: 'positive', label: 'Positive reply', n: uniq(I.filter((r) => r.outcome === 'positive').map((r) => r.brand_id)).length },
      { key: 'meeting', label: 'Meeting held', n: uniq(I.filter((r) => r.event_type === 'meeting_held').map((r) => r.brand_id)).length },
      { key: 'qualified', label: 'Qualified (latest)', n: qVals.filter((q) => q.qualification_status === 'qualified').length },
      { key: 'opportunity', label: 'Has opportunity', n: uniq(oppRows.map((o) => o.brand_id)).length },
      { key: 'proposal', label: 'Proposal sent+', n: uniq(oppRows.filter((o) => STAGE_ORDER[o.reached_stage] >= 2).map((o) => o.brand_id)).length },
      { key: 'confirmed', label: 'Confirmed partner', n: brandConf.length }
    ];
    S.qualStatus = groupCount(qVals, (q) => q.qualification_status);
    S.stageCounts = groupCount(oppRows, (o) => o.stage);

    // KPIs
    const confRows = oppRows.filter((o) => o.stage === 'partner_confirmed');
    const openRows = oppRows.filter((o) => o.is_open);
    const weighted = sum(openRows, (o) => o.proposed_value_inr * (S.stageProb[o.stage].p ?? 0));
    // channel-aware probability (Laplace-smoothed channel win rate on closed deals)
    const chanP = {};
    for (const c of S.campaigns) { const n = c.confirmed + c.lost_or_withdrawn; chanP[c.sponsor_campaign_id] = { p: (c.confirmed + 1) / (n + 2), n }; }
    S.chanP = chanP;
    // Evidence-weighted probability per open deal: min(stage p, channel p) x idle decay x time feasibility
    const festPassed = cutoff >= db.event.event_starts_at;
    const idleF = (d) => (d <= 14 ? 1 : d <= 30 ? 0.5 : 0.2);
    for (const o of openRows) {
      const ps = S.stageProb[o.stage].p ?? 0, pc = (chanP[o.sponsor_campaign_id] || { p: 0.5 }).p;
      o.p_stage = ps; o.p_channel = pc; o.idle_factor = idleF(o.days_in_stage); o.time_factor = festPassed ? 0 : 1;
      o.p_win = Math.min(ps, pc) * o.idle_factor * o.time_factor;
      o.weighted_inr = Math.round(o.proposed_value_inr * o.p_win);
    }
    const weightedChan = sum(openRows, (o) => o.weighted_inr);
    S.forecastMethod = 'p(win) = min(stage win-rate, Laplace-smoothed channel win-rate) x idle factor (1 if idle <=14d, 0.5 if 15-30d, 0.2 if >30d) x 0 once the fest has started.';

    // collections
    const pays = db.payments.filter((p) => p.received_at <= cutoff);
    const confCashRows = confRows.filter((o) => o.support_type === 'cash');
    const balanceDue = db.paymentTerms.balance_due;
    S.collections = confCashRows.map((o) => {
      const pp = pays.filter((p) => p.opportunity_id === o.opportunity_id);
      const received = sum(pp, (p) => p.amount_inr);
      const confAt = firstConfirmAt[o.opportunity_id] || o.last_change_at;
      const advDue = addDays(confAt, db.paymentTerms.advance_due_days);
      const advPaid = pp.some((p) => p.kind === 'advance' || p.kind === 'full' || p.kind === 'manual');
      const val = o.confirmed_value_inr;
      let status = received >= val ? 'paid' : received > 0 ? 'partial' : 'unpaid';
      const overdueAdv = !advPaid && advDue <= cutoff; const overdueBal = received < val && balanceDue <= cutoff;
      return { opportunity_id: o.opportunity_id, brand_name: o.brand_name, owner_name: o.owner_name, invoiced_inr: val, received_inr: received, outstanding_inr: Math.max(0, val - received), confirmed_at: confAt, advance_due: advDue.slice(0, 10), balance_due: balanceDue.slice(0, 10), status, overdue: overdueAdv || overdueBal, overdue_reason: overdueAdv ? 'advance overdue' : overdueBal ? 'balance overdue' : '', payments: pp, any_simulated: pp.some((p) => p.simulated) || pp.length === 0 };
    });
    const invoiced = sum(S.collections, (c) => c.invoiced_inr), received = sum(S.collections, (c) => c.received_inr);
    const recvBeforeFest = sum(pays.filter((p) => p.received_at < db.event.event_starts_at && confCashRows.some((o) => o.opportunity_id === p.opportunity_id)), (p) => p.amount_inr);

    S.kpi = {
      confirmed_partnerships: confRows.length, confirmed_brands: brandConf.length,
      partnerships_goal: S.target ? S.target.confirmed_partnerships_goal : null,
      qualified_brands: qVals.filter((q) => q.qualification_status === 'qualified').length,
      qualified_goal: S.target ? S.target.qualified_brands_goal : null,
      confirmed_value_inr: sum(confRows, (o) => o.confirmed_value_inr),
      confirmed_cash_inr: sum(confCashRows, (o) => o.confirmed_value_inr),
      confirmed_inkind_inr: sum(confRows.filter((o) => o.support_type !== 'cash'), (o) => o.confirmed_value_inr),
      avg_deal_inr: confRows.length ? sum(confRows, (o) => o.confirmed_value_inr) / confRows.length : null,
      open_opps: openRows.length, open_pipeline_inr: sum(openRows, (o) => o.proposed_value_inr),
      weighted_pipeline_naive_inr: Math.round(weighted), weighted_pipeline_channel_inr: Math.round(weightedChan),
      stale_open_opps: openRows.filter((o) => o.stale).length, stale_open_value_inr: sum(openRows.filter((o) => o.stale), (o) => o.proposed_value_inr),
      cash_invoiced_inr: invoiced, cash_received_inr: received, cash_outstanding_inr: invoiced - received, collection_rate: pct(received, invoiced),
      cash_received_before_fest_inr: recvBeforeFest,
      cash_goal_inr: S.target && S.target.cash_goal_inr != null ? S.target.cash_goal_inr : (S.target ? S.target.confirmed_partnerships_goal * 93333 : null),
      cash_goal_is_assumption: !(S.target && S.target.cash_goal_inr != null),
      withdrawn_after_confirm: oppRows.filter((o) => o.ever_confirmed && o.stage !== 'partner_confirmed').length,
      median_cycle_days: median(oppRows.filter((o) => o.cycle_days != null).map((o) => o.cycle_days)),
      median_open_idle_days: median(openRows.map((o) => o.days_in_stage)),
      interactions: I.length, brands_touched: touchedAll.length
    };
    S.kpi.forecast_partnerships_naive = round(confRows.length + sum(openRows, (o) => S.stageProb[o.stage].p ?? 0), 1);
    S.kpi.forecast_partnerships_channel = round(confRows.length + sum(openRows, (o) => o.p_win), 1);
    S.kpi.forecast_value_inr = S.kpi.confirmed_value_inr + S.kpi.weighted_pipeline_channel_inr;
    S.kpi.forecast_cash_inr = S.kpi.confirmed_cash_inr + sum(openRows.filter((o) => o.support_type === 'cash'), (o) => o.weighted_inr);

    // owners
    S.owners = Object.entries(groupBy(oppRows, (o) => o.owner_name || 'Unassigned')).map(([owner, rows]) => ({
      owner_name: owner, opps: rows.length, open: rows.filter((r) => r.is_open).length, stale_open: rows.filter((r) => r.stale).length,
      confirmed: rows.filter((r) => r.stage === 'partner_confirmed').length, lost: rows.filter((r) => r.stage === 'lost' || r.stage === 'withdrawn').length,
      confirmed_value_inr: sum(rows.filter((r) => r.stage === 'partner_confirmed'), (r) => r.confirmed_value_inr), open_pipeline_inr: sum(rows.filter((r) => r.is_open), (r) => r.proposed_value_inr)
    })).sort((a, b) => b.confirmed_value_inr - a.confirmed_value_inr);
    S.brandOwners = Object.entries(groupBy(brands, (b) => b.owner_name)).map(([o, rows]) => ({ owner_name: o, brands: rows.length, confirmed_brands: rows.filter((b) => brandConf.includes(b.brand_id)).length }));

    // brand table
    const lastTouch = {}; for (const r of I) if (!lastTouch[r.brand_id] || r.occurred_at > lastTouch[r.brand_id].occurred_at) lastTouch[r.brand_id] = r;
    S.brands = brands.map((b) => {
      const q = qLatest[b.brand_id]; const bo = oppRows.filter((o) => o.brand_id === b.brand_id); const lt = lastTouch[b.brand_id];
      const bi = I.filter((r) => r.brand_id === b.brand_id);
      return { brand_id: b.brand_id, brand_name: b.brand_name, industry: b.industry, owner_name: b.owner_name, qualification: q ? q.qualification_status : 'none', qual_campaign: q ? q.source_campaign_name : null, qual_reason: q ? q.reason : null, qual_at: q ? q.effective_at : null,
        campaigns: uniq(bi.map((r) => r.campaign_name)), interactions: bi.length, replied: bi.some((r) => r.event_type === 'replied'), positive: bi.some((r) => r.outcome === 'positive'), meeting_held: bi.some((r) => r.event_type === 'meeting_held'), opted_out: bi.some((r) => r.event_type === 'opt_out'),
        last_touch_at: lt ? lt.occurred_at : null, last_touch: lt ? lt.event_type + ' (' + lt.outcome + ')' : null, opps: bo.map((o) => ({ id: o.opportunity_id, stage: o.stage, value: o.proposed_value_inr })), contacts: db.contacts.filter((c) => c.brand_id === b.brand_id && c.created_at <= cutoff).length };
    });

    // leakage / bottlenecks
    const oppBrand = new Set(oppRows.map((o) => o.brand_id));
    S.leaks = {
      qualified_no_opp: S.brands.filter((b) => b.qualification === 'qualified' && !oppBrand.has(b.brand_id)),
      positive_no_meeting: S.brands.filter((b) => b.positive && !b.meeting_held),
      opp_on_unqualified: oppRows.filter((o) => o.brand_qualification !== 'qualified'),
      stale_open: openRows.filter((o) => o.stale).sort((a, b) => b.days_in_stage - a.days_in_stage),
      confirmed_unpaid_advance: S.collections.filter((c) => c.overdue)
    };

    // weekly trend
    const weeks = {};
    const wk = (s) => (weeks[isoWeekStart(s)] = weeks[isoWeekStart(s)] || { week: isoWeekStart(s), outreach: 0, replies: 0, positive: 0, meetings: 0, inbound_intro: 0, qualified: 0, confirmed: 0, confirmed_value_inr: 0, cash_received_inr: 0 });
    for (const r of I) { const w = wk(r.occurred_at); if (r.event_type === 'outreach_sent') w.outreach++; if (r.event_type === 'replied') w.replies++; if (r.outcome === 'positive') w.positive++; if (r.event_type === 'meeting_held') w.meetings++; if (r.event_type === 'introduction_received' || r.event_type === 'web_inbound') w.inbound_intro++; }
    const firstQual = {}; for (const q of db.qualification) if (q.effective_at <= cutoff && q.qualification_status === 'qualified' && (!firstQual[q.brand_id] || q.effective_at < firstQual[q.brand_id])) firstQual[q.brand_id] = q.effective_at;
    for (const t of Object.values(firstQual)) wk(t).qualified++;
    for (const o of confRows) { const t = firstConfirmAt[o.opportunity_id]; if (t) { const w = wk(t); w.confirmed++; w.confirmed_value_inr += o.confirmed_value_inr; } }
    for (const p of pays) wk(p.received_at).cash_received_inr += p.amount_inr;
    S.weekly = Object.values(weeks).sort((a, b) => (a.week < b.week ? -1 : 1));

    S.insights = buildInsights(S);
    S.tasks = db.tasks.map((t) => ({ ...t, overdue: t.status !== 'done' && t.due_at && t.due_at < asOf }));
    S.dq = db.dq;
    return S;
  }

  function reachedAtLeast(db, oid, stage, cutoff) {
    return db.oppHistory.some((h) => h.opportunity_id === oid && h.effective_at <= cutoff && h.stage !== 'lost' && h.stage !== 'withdrawn' && STAGE_ORDER[h.stage] >= STAGE_ORDER[stage]);
  }
  function groupCount(a, f) { const m = {}; for (const x of a) { const k = f(x); m[k] = (m[k] || 0) + 1; } return m; }
  function median(a) { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

  // Transparent decision rules (shown in UI)
  const RULES = {
    min_brands: 5,
    scale_touch_to_win: 0.25, scale_qualification: 0.5,
    stop_qualification_below: 0.2, stop_optout_above: 0.05, stop_min_touched: 30,
    change_reply_at_least: 0.6, stop_opps_min: 8
  };
  function verdict(r) {
    const R = RULES;
    if (r.status === 'paused') return { v: 'PAUSED', why: 'Campaign is paused in the tool.' };
    if (r.brands_touched < R.min_brands) return { v: 'TOO EARLY', why: `Only ${r.brands_touched} brands touched (< ${R.min_brands}). Not enough evidence.` };
    const lowN = r.brands_touched < 10 ? ' (low sample, n=' + r.brands_touched + ')' : '';
    if (r.touch_to_win >= R.scale_touch_to_win && r.qualification_rate >= R.scale_qualification) return { v: 'SCALE', why: `${fmtPct(r.touch_to_win)} of touched brands confirmed and ${fmtPct(r.qualification_rate)} qualified${lowN}.` };
    if (r.confirmed === 0 && r.brands_touched >= R.stop_min_touched && (r.qualification_rate < R.stop_qualification_below || r.optout_rate > R.stop_optout_above)) return { v: 'STOP', why: `${r.brands_touched} brands touched, 0 confirmed, qualification ${fmtPct(r.qualification_rate)}, opt-out ${fmtPct(r.optout_rate)}.` };
    if (r.confirmed === 0 && r.reply_rate >= R.change_reply_at_least) return { v: 'CHANGE', why: `Interest is real (reply ${fmtPct(r.reply_rate)}) but 0 of ${r.opps} opportunities confirmed — fix the offer / proposal stage, not the reach.` };
    if (r.confirmed === 0 && r.opps >= R.stop_opps_min) return { v: 'STOP', why: `${r.opps} opportunities, 0 confirmed, ${r.stale_open} idle > 14 days.` };
    if (r.touch_to_win < 0.1) return { v: 'CHANGE', why: `Only ${fmtPct(r.touch_to_win)} of touched brands confirmed.` };
    return { v: 'MONITOR', why: `Mid-range: ${fmtPct(r.touch_to_win)} touch→win.` };
  }
  function fmtPct(x) { return x == null ? 'n/a' : Math.round(x * 100) + '%'; }

  function buildInsights(S) {
    const out = [];
    const warm = S.campaigns.filter((c) => c.verdict.v === 'SCALE');
    const warmEffort = sum(warm, (c) => c.effort_share || 0), warmValue = sum(warm, (c) => c.value_share || 0);
    if (warm.length) out.push({ sev: 'opportunity', id: 'effort_mismatch', title: `${warm.map((c) => c.campaign_name).join(', ')} produced ${fmtPct(warmValue)} of confirmed value with ${fmtPct(warmEffort)} of outreach effort`, evidence: 'Interactions vs confirmed value by originating campaign', action: 'Move effort from STOP/CHANGE campaigns into these channels.' });
    for (const c of S.campaigns.filter((c) => c.verdict.v === 'STOP')) out.push({ sev: 'risk', id: 'stop_' + c.sponsor_campaign_id, title: `${c.campaign_name}: ${c.verdict.why}`, evidence: `${c.interactions} interactions (${fmtPct(c.effort_share)} of effort)`, action: 'Stop or narrow to brands with a fit signal.' });
    for (const c of S.campaigns.filter((c) => c.verdict.v === 'CHANGE')) out.push({ sev: 'warn', id: 'change_' + c.sponsor_campaign_id, title: `${c.campaign_name}: ${c.verdict.why}`, evidence: `${c.brands_replied}/${c.brands_touched} brands replied`, action: 'Change offer/hand-off; test entry package.' });
    if (S.leaks.qualified_no_opp.length) out.push({ sev: 'opportunity', id: 'leak_qualified_no_opp', title: `${S.leaks.qualified_no_opp.length} qualified brands have no opportunity`, evidence: 'Latest qualification = qualified, no opportunity record', action: 'Send proposals within 48h of qualification.' });
    if (S.leaks.stale_open.length) out.push({ sev: 'risk', id: 'stale_pipeline', title: `${S.leaks.stale_open.length} open opportunities idle > 14 days (₹${(sum(S.leaks.stale_open, (o) => o.proposed_value_inr) / 1e5).toFixed(1)}L)`, evidence: `Median won-deal cycle is ${S.kpi.median_cycle_days ?? 'n/a'} days`, action: 'Close-or-kill review; re-forecast.' });
    if (S.leaks.opp_on_unqualified.length) out.push({ sev: 'warn', id: 'unqualified_opps', title: `${S.leaks.opp_on_unqualified.length} opportunities sit on brands not qualified`, evidence: `${S.leaks.opp_on_unqualified.filter((o) => o.stage === 'partner_confirmed').length} of them confirmed`, action: 'Gate proposals on qualification.' });
    if (S.leaks.confirmed_unpaid_advance.length) out.push({ sev: 'risk', id: 'collections_overdue', title: `${S.leaks.confirmed_unpaid_advance.length} confirmed partners with overdue payments (₹${(sum(S.leaks.confirmed_unpaid_advance, (c) => c.outstanding_inr) / 1e5).toFixed(1)}L) — simulated ledger`, evidence: 'Collections ledger (simulated)', action: 'Chase advance; hold activation until advance clears.' });
    if (S.kpi.partnerships_goal != null) { const gap = S.kpi.partnerships_goal - S.kpi.confirmed_partnerships; if (gap > 0) out.push({ sev: 'warn', id: 'goal_gap', title: `${gap} partnerships short of goal (${S.kpi.confirmed_partnerships}/${S.kpi.partnerships_goal}); channel-aware forecast ${S.kpi.forecast_partnerships_channel}`, evidence: 'Targets + empirical stage probabilities', action: S.daysToFest > 0 ? 'Prioritise qualified-no-opp brands (warm channels close in ~10 days).' : 'Post-event: carry learnings into next edition.' }); }
    return out;
  }

  // ---------- 2026 plan model (assumptions explicit) ----------
  const PLAN = {
    city: 'Bengaluru', collect_base: 0.85, collect_stretch: 0.92, collect_baseline: 0.70,
    base: [
      { idea: 'Partner Re-Up', line: 'Renewals of 2025 cash partners', prospects: 20, q: 1.0, w: 0.50, avg: 110000, basis: '20 cash partners in source; renewal rate assumed' },
      { idea: 'Warm Graph', line: 'Alumni / partner introductions', prospects: 25, q: 0.80, w: 0.60, avg: 98000, basis: 'SC02 2025: 8/8 qualified, 8/8 won (haircut for small n)' },
      { idea: 'Warm Graph', line: 'Creator referrals', prospects: 30, q: 0.75, w: 0.55, avg: 87000, basis: 'SC05 2025: 79% qualified, 60% of qualified won' },
      { idea: 'Sponsor Storefront', line: 'Inbound / self-serve packages', prospects: 35, q: 0.70, w: 0.50, avg: 80000, basis: 'SC04 2025: 76% qualified, 54% won; lower avg for entry tiers' },
      { idea: 'Talent Partner', line: 'Employer-branding packages (HR budgets)', prospects: 15, q: 0.40, w: 0.50, avg: 150000, basis: 'New segment — assumption only' },
      { idea: '(Re-tooled cold)', line: 'Cold outbound, ICP-filtered only', prospects: 80, q: 0.10, w: 0.30, avg: 55000, basis: 'SC01 2025: 8% qualified, 0 won — kept small' }
    ]
  };
  function planCalc(lines, collect) {
    const rows = lines.map((l) => { const qn = l.prospects * l.q, won = qn * l.w, val = won * l.avg; return { ...l, qualified: qn, won, value: val, collected: val * collect }; });
    return { rows, deals: sum(rows, (r) => r.won), value: sum(rows, (r) => r.value), collected: sum(rows, (r) => r.value) * collect };
  }

  root.Engine = { build, snapshot, applyOp, RULES, PLAN, planCalc, STAGES_OPEN, STAGE_ORDER, cutoffOf, daysBetween, addDays, fmtPct, latestBy };
})(typeof window !== 'undefined' ? window : globalThis);
