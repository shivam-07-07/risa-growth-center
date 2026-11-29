/* RISA Sponsorship Growth Center — UI */
(function () {
  'use strict';
  const E = window.Engine, C = window.Copilot;
  const RAW = window.SOURCE_DATA;
  const KEY = 'risa_sponsor_growth_center_v1';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const L = C.L, P = C.P;
  const $ = (sel, el = document) => el.querySelector(sel);

  // ---------- plan bets (assumptions; shown in Plan tab, available to copilot) ----------
  window.PLAN_BETS = [
    { rank: 1, name: 'Partner Re-Up', score: 3.9, incr_L: 7.7, conf: 0.5, effort: 1, budget: 30000, when: 'T-14w → T-10w', kpi: 'Renewal meetings booked / 20 cash partners', scale: '≥50% meetings & ≥30% verbal by T-10w', change: 'meetings ok but <20% verbal → add proof-of-performance pack + 8% early-bird for full prepay', stop: '<25% respond by T-11w → move owners to Warm Graph', live: (S) => ({ label: '2025 cash partners available to renew', value: S.collections.length }) },
    { rank: 2, name: 'Cash-First Deal Desk', score: 3.7, incr_L: 7.4, conf: 0.5, effort: 1, budget: 15000, when: 'From T-14w (process)', kpi: '% advances paid ≤7d of signing; stale opps', scale: '≥80% advances on time → make advance a hard gate for activation slots', change: '60–80% → payment links + 3-touch reminder cadence', stop: '<60% → escalate to founder calls; renegotiate terms', live: (S) => ({ label: 'Collection rate now (simulated)', value: P(S.kpi.collection_rate) }) },
    { rank: 3, name: 'Warm Graph Referral Engine', score: 2.5, incr_L: 6.2, conf: 0.8, effort: 2, budget: 100000, when: 'T-13w → T-3w', kpi: 'Intros/week; intro→qualified', scale: '≥6 intros/wk and ≥60% intro→meeting → raise bounty cap', change: 'intro→qualified <40% → tighten creator brief', stop: '<2 intros/wk after 3 weeks → switch to alumni mixers', live: (S) => { const w = S.campaigns.filter((c) => ['SC02', 'SC05'].includes(c.sponsor_campaign_id)); return { label: 'Warm intros+creator touch→win (2025)', value: P(w.reduce((s, c) => s + c.confirmed, 0) / Math.max(1, w.reduce((s, c) => s + c.brands_touched, 0))) }; } },
    { rank: 4, name: 'Sponsor Storefront', score: 0.6, incr_L: 2.4, conf: 0.5, effort: 2, budget: 45000, when: 'Build T-12w, run T-11w → T-2w', kpi: 'Visitor→form; form→qualified; self-serve paid', scale: '≥3% visitor→form, ≥50% form→qualified, ≥1 paid in 14 days → add ad budget', change: 'forms but no payments → re-price tiers', stop: '0 forms after ₹10K → keep page, stop ads', live: (S) => { const c = S.campaigns.find((x) => x.sponsor_campaign_id === 'SC04'); return { label: 'Inbound form touch→win (2025)', value: c ? P(c.touch_to_win) : 'n/a' }; } },
    { rank: 5, name: 'Talent Partner packages (HR budgets)', score: 0.3, incr_L: 3.2, conf: 0.3, effort: 3, budget: 30000, when: 'Pilot T-12w → T-8w', kpi: 'HR leads qualified of 5 pilot pitches', scale: '≥2 of 5 qualified by week 4 → build 3-tier hiring package', change: '1 of 5 → bundle with tech-event naming', stop: '0 of 5 → drop for this edition', live: () => ({ label: 'No 2025 evidence', value: 'assumption' }) }
  ];

  // ---------- state ----------
  const DEFAULT = { ops: [], asOf: '2025-04-20', view: 'overview', settings: { provider: 'auto', geminiKey: '', geminiModel: 'gemini-3.8-flash' }, chat: [], plan: null };
  let state; try { state = Object.assign({}, DEFAULT, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { state = { ...DEFAULT }; }
  state.settings = Object.assign({}, DEFAULT.settings, state.settings || {});
  let storageOk = true;
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ ops: state.ops, asOf: state.asOf, view: state.view, settings: state.settings, chat: state.chat.slice(-40), plan: state.plan })); storageOk = true; } catch (e) { storageOk = false; } }

  let db, cache = {};
  function rebuild() { db = E.build(RAW, state.ops); cache = {}; }
  const S = (d) => cache[d || state.asOf] || (cache[d || state.asOf] = E.snapshot(db, d || state.asOf));
  rebuild();

  let opSeq = Date.now();
  function addOp(type, payload, by, summary) {
    const op = { id: String(opSeq++), type, payload: { effective_at: state.asOf + 'T23:58:00', ...payload }, ts: new Date().toISOString(), by: by || 'user', summary };
    state.ops.push(op); rebuild();
    const applied = db.applied.find((a) => a.id === op.id);
    if (applied && applied.error) { state.ops.pop(); rebuild(); toast('Not saved: ' + applied.error, 'err'); return null; }
    save(); render(); toast('Saved · ' + (summary || type) + ' · analytics recomputed'); return op;
  }

  // ---------- pending copilot actions ----------
  const pending = [];
  function propose(a) {
    const id = 'PA' + (pending.length + 1) + '-' + Date.now().toString(36);
    const v = validateAction(a); if (v) return { error: v };
    pending.push({ id, ...a, state: 'pending' });
    return { pending_id: id, status: 'awaiting_user_confirmation', note: 'Shown to the user with Confirm / Dismiss buttons. Nothing has changed yet.' };
  }
  function validateAction(a) {
    const p = a.payload || {};
    if (a.action_type === 'create_task' && !p.title) return 'title required';
    if (a.action_type === 'update_opportunity' && !db.idx.opp[p.opportunity_id]) return 'unknown opportunity_id ' + p.opportunity_id;
    if (a.action_type === 'update_opportunity' && p.stage && !(p.stage in E.STAGE_ORDER)) return 'invalid stage ' + p.stage;
    if (a.action_type === 'create_opportunity' && !db.idx.brand[p.brand_id]) return 'unknown brand_id ' + p.brand_id;
    if (a.action_type === 'update_campaign' && !db.campaigns.find((c) => c.sponsor_campaign_id === p.sponsor_campaign_id)) return 'unknown campaign ' + p.sponsor_campaign_id;
    if (a.action_type === 'update_qualification' && !db.idx.brand[p.brand_id]) return 'unknown brand_id';
    if (a.action_type === 'record_payment' && !db.idx.opp[p.opportunity_id]) return 'unknown opportunity_id';
    if (!['create_task', 'update_opportunity', 'create_opportunity', 'update_campaign', 'update_qualification', 'record_payment'].includes(a.action_type)) return 'unsupported action_type ' + a.action_type;
    return null;
  }
  function confirmPending(id) {
    const a = pending.find((x) => x.id === id); if (!a || a.state !== 'pending') return;
    const p = a.payload; let op;
    const by = 'copilot';
    if (a.action_type === 'create_task') op = addOp('task_create', { ...p, rationale: a.rationale }, by, 'Task: ' + p.title);
    if (a.action_type === 'update_opportunity') op = addOp('opp_update', p, by, `${p.opportunity_id} → ${p.stage || 'updated'}`);
    if (a.action_type === 'create_opportunity') op = addOp('opp_create', p, by, 'New opportunity for ' + (db.idx.brand[p.brand_id] || {}).brand_name);
    if (a.action_type === 'update_campaign') op = addOp('campaign_update', p, by, `${p.sponsor_campaign_id} ${p.status || 'updated'}`);
    if (a.action_type === 'update_qualification') op = addOp('qual_update', p, by, `${p.brand_id} → ${p.qualification_status}`);
    if (a.action_type === 'record_payment') op = addOp('payment_add', p, by, `Payment ${L(p.amount_inr)} for ${p.opportunity_id}`);
    a.state = op ? 'confirmed' : 'failed'; renderChat();
  }

  // ---------- charts ----------
  function funnelSVG(f) {
    const W = 760, rowH = 30, max = Math.max(1, ...f.map((x) => x.n));
    return `<svg viewBox="0 0 ${W} ${f.length * rowH + 6}" class="chart" role="img" aria-label="Brand funnel">` + f.map((s, i) => {
      const w = Math.max(2, (s.n / max) * 500), y = i * rowH + 3, prev = i ? f[i - 1].n : null, conv = prev ? Math.round((s.n / prev) * 100) : null;
      return `<text x="150" y="${y + 19}" text-anchor="end" class="lbl">${esc(s.label)}</text><rect x="160" y="${y + 4}" width="${w}" height="${rowH - 10}" rx="4" class="bar ${s.key === 'confirmed' ? 'acc' : ''}"/><text x="${166 + w}" y="${y + 19}" class="val">${s.n}${conv != null ? `<tspan class="muted"> · ${conv}%</tspan>` : ''}</text>`;
    }).join('') + '</svg>';
  }
  function effortValueSVG(camps) {
    const W = 760, rowH = 40, rows = [...camps].sort((a, b) => (b.value_share || 0) - (a.value_share || 0));
    return `<svg viewBox="0 0 ${W} ${rows.length * rowH + 30}" class="chart" role="img" aria-label="Effort vs value by campaign"><text x="170" y="12" class="lgd"><tspan class="sw1">■</tspan> share of outreach effort   <tspan class="sw2">■</tspan> share of confirmed value</text>` + rows.map((c, i) => {
      const y = i * rowH + 22, e = (c.effort_share || 0) * 480, v = (c.value_share || 0) * 480;
      return `<text x="160" y="${y + 17}" text-anchor="end" class="lbl">${esc(c.campaign_name)}</text><rect x="170" y="${y + 3}" width="${Math.max(1, e)}" height="12" rx="3" class="bar eff"/><text x="${176 + e}" y="${y + 13}" class="val sm">${P(c.effort_share)}</text><rect x="170" y="${y + 18}" width="${Math.max(1, v)}" height="12" rx="3" class="bar acc"/><text x="${176 + v}" y="${y + 28}" class="val sm">${P(c.value_share)}</text>`;
    }).join('') + '</svg>';
  }
  function weeklySVG(weeks) {
    if (!weeks.length) return '<p class="muted">No activity yet at this date.</p>';
    const W = 760, H = 240, pad = 34, bw = (W - pad * 2) / weeks.length;
    const maxO = Math.max(1, ...weeks.map((w) => w.outreach + w.inbound_intro));
    let cum = 0; const cumV = weeks.map((w) => (cum += w.confirmed_value_inr)); const maxV = Math.max(1, ...cumV);
    const line = cumV.map((v, i) => `${pad + i * bw + bw / 2},${H - pad - (v / maxV) * (H - pad * 1.6)}`).join(' ');
    return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Weekly activity"><text x="${pad}" y="12" class="lgd"><tspan class="sw1">■</tspan> touches/wk (outreach + intros/inbound)   <tspan class="sw2">—</tspan> cumulative confirmed value (max ${L(maxV)})</text>` +
      weeks.map((w, i) => { const h = ((w.outreach + w.inbound_intro) / maxO) * (H - pad * 1.6); return `<rect x="${pad + i * bw + 3}" y="${H - pad - h}" width="${bw - 6}" height="${h}" rx="2" class="bar eff"><title>${w.week}: ${w.outreach} outreach, ${w.inbound_intro} intros/inbound, ${w.confirmed} confirmed</title></rect>${i % 2 === 0 ? `<text x="${pad + i * bw + bw / 2}" y="${H - pad + 14}" text-anchor="middle" class="tick">${w.week.slice(5)}</text>` : ''}`; }).join('') +
      `<polyline points="${line}" class="ln"/>` + cumV.map((v, i) => `<circle cx="${pad + i * bw + bw / 2}" cy="${H - pad - (v / maxV) * (H - pad * 1.6)}" r="3" class="dot"><title>${weeks[i].week}: ${L(v)} cumulative</title></circle>`).join('') + '</svg>';
  }
  const bar = (v, max, cls = '') => `<div class="mbar ${cls}"><span style="width:${Math.min(100, max ? (v / max) * 100 : 0)}%"></span></div>`;

  // ---------- views ----------
  const VIEWS = [
    ['overview', 'Command Center', '◎'], ['campaigns', 'Campaigns', '▤'], ['pipeline', 'Pipeline', '⇶'], ['brands', 'Brands', '◇'], ['cash', 'Cash & Collections', '₹'], ['tasks', 'Execution', '✓'], ['plan', 'Strategy & Bets', '◆'], ['data', 'Data & Settings', '⚙']
  ];

  function kpiCard(label, value, sub, prog, tag) {
    return `<div class="kpi"><div class="kl">${esc(label)}${tag ? ` <span class="tag ${tag.toLowerCase()}">${tag}</span>` : ''}</div><div class="kv">${value}</div>${prog != null ? bar(prog[0], prog[1], prog[0] >= prog[1] ? 'ok' : '') : ''}<div class="ks">${sub || ''}</div></div>`;
  }

  function viewOverview() {
    const s = S(), k = s.kpi;
    return `
    <div class="grid kpis">
      ${kpiCard('Confirmed partnerships', `${k.confirmed_partnerships}<small> / ${k.partnerships_goal ?? '—'}</small>`, `${s.target ? esc(s.target.target_version) : 'No target yet'} · forecast <b>${k.forecast_partnerships_channel}</b>`, k.partnerships_goal ? [k.confirmed_partnerships, k.partnerships_goal] : null)}
      ${kpiCard('Qualified brands', `${k.qualified_brands}<small> / ${k.qualified_goal ?? '—'}</small>`, `${s.funnel[1].n} brands contacted`, k.qualified_goal ? [k.qualified_brands, k.qualified_goal] : null)}
      ${kpiCard('Confirmed value', L(k.confirmed_value_inr), `${L(k.confirmed_cash_inr)} cash · ${L(k.confirmed_inkind_inr)} in-kind · avg ${L(k.avg_deal_inr)}`)}
      ${kpiCard('Cash received', L(k.cash_received_inr), `${P(k.collection_rate)} of invoiced · goal ${L(k.cash_goal_inr)}${k.cash_goal_is_assumption ? '*' : ''}`, [k.cash_received_inr, k.cash_goal_inr || 1], 'SIM')}
      ${kpiCard('Open pipeline', L(k.open_pipeline_inr), `${k.open_opps} deals · <b class="${k.stale_open_opps ? 'bad' : ''}">${k.stale_open_opps} idle &gt;14d</b> · weighted ${L(k.weighted_pipeline_channel_inr)}`)}
      ${kpiCard('Velocity', `${k.median_cycle_days ?? '—'}<small> days</small>`, `median won-deal cycle · open deals idle median <b>${k.median_open_idle_days ?? '—'}d</b> · ${s.daysToFest > 0 ? s.daysToFest + ' days to fest' : 'fest has started'}`)}
    </div>
    <div class="grid two">
      <section class="card"><h3>Brand funnel <span class="hint">distinct brands · % = carry-through from previous step (not strictly nested)</span></h3>${funnelSVG(s.funnel)}</section>
      <section class="card"><h3>Where effort goes vs where value comes from</h3>${effortValueSVG(s.campaigns)}</section>
    </div>
    <div class="grid two">
      <section class="card"><h3>Diagnosis <span class="hint">auto-generated from current data</span></h3><ul class="insights">${s.insights.map((i) => `<li class="ins ${i.sev}"><div><b>${esc(i.title)}</b><div class="muted sm">Evidence: ${esc(i.evidence)} · Action: ${esc(i.action)}</div></div><div class="btns"><button class="sm ghost" data-act="ask" data-q="${esc('Explain this and what to do: ' + i.title)}">Ask AI</button><button class="sm" data-act="insight-task" data-id="${esc(i.id)}">→ Task</button></div></li>`).join('') || '<li class="muted">No issues detected.</li>'}</ul></section>
      <section class="card"><h3>Weekly momentum</h3>${weeklySVG(s.weekly)}<p class="muted sm">${k.cash_goal_is_assumption ? '* Cash goal is an assumption (partnership goal × 2025 avg deal ₹93.3K) until you set one in Strategy → Targets. ' : ''}SIM = simulated ledger (source has no bank receipts).</p></section>
    </div>`;
  }

  const verdictBadge = (v) => `<span class="vd ${v.v.toLowerCase().replace(/\s/g, '')}" title="${esc(v.why)}">${v.v}</span>`;
  function viewCampaigns() {
    const s = S(); const R = E.RULES; const rows = [...s.campaigns].sort((a, b) => b.confirmed_value_inr - a.confirmed_value_inr || b.qualification_rate - a.qualification_rate);
    return `<section class="card"><div class="hrow"><h3>Sponsor acquisition campaigns <span class="hint">as of ${s.asOf}</span></h3><button data-act="new-campaign">+ New campaign</button></div>
    <div class="tw"><table><thead><tr><th>Campaign</th><th>Verdict</th><th>Effort</th><th>Touched</th><th>Reply</th><th>Meeting</th><th>Qualified</th><th>Opps</th><th>Won</th><th>Value</th><th>Spend<sup>SIM</sup></th><th>Cost/win</th><th>Idle opps</th><th></th></tr></thead><tbody>
    ${rows.map((c) => `<tr class="${c.status === 'paused' ? 'paused' : ''}"><td><b>${esc(c.campaign_name)}</b><div class="muted sm">${esc(c.sponsor_campaign_id)} · ${esc(c.channel)} · ${esc(c.owner_name)}${c.status === 'paused' ? ' · <b>paused</b>' : ''}</div></td><td>${verdictBadge(c.verdict)}<div class="muted xs">${esc(c.verdict.why)}</div></td><td>${P(c.effort_share)}<br><span class="muted xs">${c.interactions} int.</span></td><td>${c.brands_touched}</td><td>${P(c.reply_rate)}</td><td>${P(c.meeting_rate)}</td><td>${c.qualified_brands} <span class="muted xs">${P(c.qualification_rate)}</span></td><td>${c.opps}</td><td><b>${c.confirmed}</b> <span class="muted xs">${P(c.touch_to_win)}</span></td><td>${L(c.confirmed_value_inr)}</td><td>${L(c.spent_inr)}<span class="muted xs"> / ${L(c.budget_inr)}</span></td><td>${L(c.cost_per_win)}</td><td>${c.stale_open || ''}</td><td class="nowrap"><button class="sm ghost" data-act="ask" data-q="Diagnose ${esc(c.campaign_name)}: where does it lose brands and what should we change?">AI</button> <button class="sm" data-act="edit-campaign" data-id="${c.sponsor_campaign_id}">Edit</button></td></tr>`).join('')}
    </tbody></table></div>
    <details class="rules"><summary>Decision rules (transparent, applied in order)</summary><ol>
      <li>Fewer than ${R.min_brands} brands touched → TOO EARLY. Under 10 → flagged "low sample".</li>
      <li>SCALE if touch→win ≥ ${P(R.scale_touch_to_win)} and qualification rate ≥ ${P(R.scale_qualification)}.</li>
      <li>STOP if 0 wins, ≥ ${R.stop_min_touched} brands touched and (qualification &lt; ${P(R.stop_qualification_below)} or opt-out &gt; ${P(R.stop_optout_above)}).</li>
      <li>CHANGE if 0 wins but reply rate ≥ ${P(R.change_reply_at_least)} (interest exists; the offer/hand-off fails).</li>
      <li>STOP if 0 wins and ≥ ${R.stop_opps_min} opportunities. CHANGE if touch→win &lt; 10%. Else MONITOR.</li></ol>
      <p class="muted sm">Attribution: touches by interaction campaign; qualification by the latest qualification record’s campaign; opportunities by originating campaign. Spend/budget are SIMULATED (not in source).</p></details></section>
    <section class="card"><h3>Team</h3><div class="tw"><table><thead><tr><th>Opportunity owner</th><th>Deals</th><th>Confirmed</th><th>Value</th><th>Lost/withdrawn</th><th>Open</th><th>Idle &gt;14d</th></tr></thead><tbody>${s.owners.map((o) => `<tr><td>${esc(o.owner_name)}</td><td>${o.opps}</td><td>${o.confirmed}</td><td>${L(o.confirmed_value_inr)}</td><td>${o.lost}</td><td>${o.open} · ${L(o.open_pipeline_inr)}</td><td class="${o.stale_open ? 'bad' : ''}">${o.stale_open}</td></tr>`).join('')}</tbody></table></div>
    <p class="muted sm">Brand owners: ${s.brandOwners.map((b) => `${esc(b.owner_name)} owns ${b.brands} brands → ${b.confirmed_brands} partners`).join(' · ')}</p></section>`;
  }

  function viewPipeline() {
    const s = S(); const cols = ['prospecting', 'contacted', 'proposal_sent', 'negotiating', 'partner_confirmed'];
    const closed = s.opps.filter((o) => o.stage === 'lost' || o.stage === 'withdrawn');
    return `<div class="hrow"><p class="muted">Each change is saved as a new full-state history version effective at the as-of date (${s.asOf}); earlier snapshots are unaffected. Stale = idle &gt;14 days (won deals took a median ${s.kpi.median_cycle_days ?? '—'} days end-to-end).</p><button data-act="new-opp">+ New opportunity</button></div>
    <div class="kanban">${cols.map((st) => { const items = s.opps.filter((o) => o.stage === st).sort((a, b) => b.days_in_stage - a.days_in_stage); const v = items.reduce((x, o) => x + (st === 'partner_confirmed' ? o.confirmed_value_inr : o.proposed_value_inr), 0);
      return `<div class="col"><div class="colh"><b>${st.replace('_', ' ')}</b><span>${items.length} · ${L(v)}</span></div>${st !== 'partner_confirmed' && s.stageProb[st] ? `<div class="muted xs pad">stage win-rate ${P(s.stageProb[st].p)} (n=${s.stageProb[st].n})</div>` : ''}${items.map((o) => `<div class="oc ${o.stale ? 'stale' : ''} ${o.edited ? 'edited' : ''}" data-act="edit-opp" data-id="${o.opportunity_id}"><div class="ot">${esc(o.brand_name)}</div><div class="om">${L(st === 'partner_confirmed' ? o.confirmed_value_inr : o.proposed_value_inr)} ${o.support_type === 'in_kind' ? '<span class="tag">in-kind</span>' : ''} · ${esc(o.owner_name || '')}</div><div class="om muted">${esc(o.campaign_name || '')} · ${o.days_in_stage}d in stage${o.is_open ? ' · p(win)=' + P(o.p_win) + (s.daysToFest < 0 ? ' (fest over)' : '') : ''}</div>${o.brand_qualification !== 'qualified' ? `<div class="xs warnc">brand: ${esc(o.brand_qualification)}</div>` : ''}${o.edited ? '<div class="xs accc">edited</div>' : ''}</div>`).join('')}</div>`; }).join('')}</div>
    <section class="card"><h3>Lost / withdrawn (${closed.length})</h3><div class="chips">${closed.map((o) => `<span class="chip" data-act="edit-opp" data-id="${o.opportunity_id}">${esc(o.brand_name)} · ${o.stage}${o.ever_confirmed ? ' after confirm' : ''} · ${L(o.proposed_value_inr)}</span>`).join('')}</div></section>`;
  }

  let brandFilter = 'all', brandSearch = '';
  function viewBrands() {
    const s = S(); let rows = s.brands;
    const F = { all: ['All', rows.length], qualified_no_opp: ['Qualified · no opportunity', s.leaks.qualified_no_opp.length], positive_no_meeting: ['Positive reply · no meeting', s.leaks.positive_no_meeting.length], dormant: ['Dormant', rows.filter((b) => b.qualification === 'dormant').length], opted_out: ['Opted out', rows.filter((b) => b.opted_out).length] };
    if (brandFilter === 'qualified_no_opp') rows = s.leaks.qualified_no_opp; else if (brandFilter === 'positive_no_meeting') rows = s.leaks.positive_no_meeting; else if (brandFilter === 'dormant') rows = rows.filter((b) => b.qualification === 'dormant'); else if (brandFilter === 'opted_out') rows = rows.filter((b) => b.opted_out);
    if (brandSearch) rows = rows.filter((b) => (b.brand_name + ' ' + b.industry + ' ' + b.owner_name).toLowerCase().includes(brandSearch.toLowerCase()));
    return `<section class="card"><div class="hrow"><div class="chips">${Object.entries(F).map(([k, [l, n]]) => `<span class="chip ${brandFilter === k ? 'on' : ''}" data-act="bfilter" data-id="${k}">${l} <b>${n}</b></span>`).join('')}</div><input id="bsearch" placeholder="Search brand / industry / owner" value="${esc(brandSearch)}"></div>
    <div class="tw tall"><table><thead><tr><th>Brand</th><th>Industry</th><th>Owner</th><th>Qualification</th><th>Campaigns</th><th>Signals</th><th>Last touch</th><th>Opportunities</th><th></th></tr></thead><tbody>
    ${rows.slice(0, 200).map((b) => `<tr><td><b>${esc(b.brand_name)}</b><div class="muted xs">${b.brand_id} · ${b.contacts} contact(s)</div></td><td>${esc(b.industry)}</td><td>${esc(b.owner_name)}</td><td><span class="q ${b.qualification}">${b.qualification}</span></td><td class="sm">${esc(b.campaigns.join(', '))}</td><td class="sm">${b.replied ? 'replied ' : ''}${b.positive ? '· positive ' : ''}${b.meeting_held ? '· meeting' : ''}${b.opted_out ? '<span class="bad"> · opt-out</span>' : ''}</td><td class="sm">${b.last_touch_at ? b.last_touch_at.slice(0, 10) : '—'}<div class="muted xs">${esc(b.last_touch || '')}</div></td><td class="sm">${b.opps.map((o) => `${o.id} ${o.stage}`).join('<br>') || '—'}</td><td class="nowrap"><button class="sm ghost" data-act="ask" data-q="Tell me about ${esc(b.brand_name)}">AI</button> <button class="sm" data-act="brand-menu" data-id="${b.brand_id}">Act</button></td></tr>`).join('')}
    </tbody></table></div></section>`;
  }

  function viewCash() {
    const s = S(), k = s.kpi;
    return `<div class="banner">SIMULATED ledger: the source records confirmed value but explicitly not bank receipts. Payments are generated from stated terms (50% advance due 7 days after confirmation, balance due ${db.paymentTerms.balance_due.slice(0, 10)}), seeded per deal. Payments you record here are real edits.</div>
    <div class="grid kpis">${kpiCard('Invoiced (confirmed cash)', L(k.cash_invoiced_inr), `${s.collections.length} cash partnerships`)}${kpiCard('Received', L(k.cash_received_inr), P(k.collection_rate) + ' collection rate', [k.cash_received_inr, k.cash_invoiced_inr || 1], 'SIM')}${kpiCard('Outstanding', L(k.cash_outstanding_inr), `${s.collections.filter((c) => c.overdue).length} overdue`)}${kpiCard('Confirmed then withdrawn', String(k.withdrawn_after_confirm), 'confirmed ≠ cash')}</div>
    <section class="card"><div class="tw"><table><thead><tr><th>Partner</th><th>Owner</th><th>Confirmed</th><th>Invoiced</th><th>Received</th><th>Outstanding</th><th>Advance due</th><th>Status</th><th></th></tr></thead><tbody>
    ${s.collections.sort((a, b) => b.outstanding_inr - a.outstanding_inr).map((c) => `<tr><td><b>${esc(c.brand_name)}</b><div class="muted xs">${c.opportunity_id}</div></td><td>${esc(c.owner_name)}</td><td>${c.confirmed_at.slice(0, 10)}</td><td>${L(c.invoiced_inr)}</td><td>${L(c.received_inr)}</td><td class="${c.outstanding_inr ? 'bad' : ''}">${L(c.outstanding_inr)}</td><td>${c.advance_due}</td><td><span class="q ${c.status}">${c.status}</span>${c.overdue ? `<div class="xs bad">${c.overdue_reason}</div>` : ''}</td><td><button class="sm" data-act="pay" data-id="${c.opportunity_id}" ${c.outstanding_inr ? '' : 'disabled'}>Record payment</button></td></tr>`).join('') || '<tr><td colspan="9" class="muted">No confirmed cash partnerships at this date.</td></tr>'}
    </tbody></table></div></section>`;
  }

  function viewTasks() {
    const s = S(); const cols = [['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done']];
    return `<div class="hrow"><p class="muted">Tasks link to campaigns, insights and opportunities. Copilot-created tasks are tagged. Overdue is judged against the as-of date (${s.asOf}).</p><button data-act="new-task">+ New task</button></div>
    <div class="kanban three">${cols.map(([st, lab]) => { const it = s.tasks.filter((t) => t.status === st); return `<div class="col"><div class="colh"><b>${lab}</b><span>${it.length}</span></div>${it.map((t) => `<div class="oc ${t.overdue ? 'stale' : ''}" data-act="edit-task" data-id="${t.task_id}"><div class="ot">${esc(t.title)}</div><div class="om">${esc(t.owner_name)} · due ${t.due_at || '—'} · <span class="pr ${t.priority}">${t.priority}</span></div><div class="om muted xs">${t.linked_type ? esc(t.linked_type + ': ' + (t.linked_id || '')) : ''} ${t.created_by === 'copilot' ? '<span class="tag ai">AI</span>' : ''}${t.overdue ? '<b class="bad"> overdue</b>' : ''}</div></div>`).join('')}</div>`; }).join('')}</div>`;
  }

  function planLines() { return state.plan || E.PLAN.base.map((l) => ({ ...l })); }
  function viewPlan() {
    const s = S(); const lines = planLines(); const pc = state.planCollect || E.PLAN.collect_base; const calc = E.planCalc(lines, pc);
    const base2025 = s.kpi.confirmed_cash_inr * E.PLAN.collect_baseline;
    return `<section class="card"><h3>2026 Bengaluru plan — live model <span class="hint">edit any assumption; totals recompute. Lines are ASSUMPTIONS anchored on 2025 SOURCED rates.</span></h3>
    <div class="tw"><table class="plan"><thead><tr><th>Bet</th><th>Source line</th><th>Prospects</th><th>→ Qualified %</th><th>→ Won %</th><th>Avg deal ₹</th><th>Won</th><th>Confirmed cash</th><th>Evidence</th></tr></thead><tbody>
    ${calc.rows.map((r, i) => `<tr><td>${esc(r.idea)}</td><td>${esc(r.line)}</td><td><input type="number" data-plan="${i}" data-f="prospects" value="${r.prospects}"></td><td><input type="number" step="1" data-plan="${i}" data-f="q" value="${Math.round(r.q * 100)}"></td><td><input type="number" data-plan="${i}" data-f="w" value="${Math.round(r.w * 100)}"></td><td><input type="number" step="1000" data-plan="${i}" data-f="avg" value="${r.avg}"></td><td>${r.won.toFixed(1)}</td><td>${L(r.value)}</td><td class="xs muted">${esc(r.basis)}</td></tr>`).join('')}
    <tr class="tot"><td colspan="6">Total · collected before fest at <input type="number" id="plancollect" value="${Math.round(pc * 100)}">%</td><td>${calc.deals.toFixed(1)}</td><td>${L(calc.value)} → <b>${L(calc.collected)} collected</b></td><td class="xs">vs 2025 playbook baseline ${L(base2025)} (₹${(s.kpi.confirmed_cash_inr / 1e5).toFixed(1)}L cash × ${E.PLAN.collect_baseline * 100}% assumed)</td></tr>
    </tbody></table></div><button class="sm ghost" data-act="plan-reset">Reset to deck base case</button> <span class="muted sm">Deck: base ₹41.8L collected · stretch ₹82.9L (adds title sponsor, higher volumes, 92% collection).</span></section>
    <section class="card"><h3>Five bets, ranked <span class="hint">Score = incremental ₹L × confidence ÷ effort (1–3)</span></h3><div class="tw"><table><thead><tr><th>#</th><th>Bet</th><th>Score</th><th>Incr.</th><th>Budget</th><th>When</th><th>Leading KPI</th><th>Scale</th><th>Change</th><th>Stop</th><th>Live readout</th></tr></thead><tbody>
    ${window.PLAN_BETS.map((b) => { const lv = b.live(s); return `<tr><td>${b.rank}</td><td><b>${esc(b.name)}</b></td><td>${b.score}</td><td>₹${b.incr_L}L</td><td>${L(b.budget)}</td><td class="xs">${esc(b.when)}</td><td class="xs">${esc(b.kpi)}</td><td class="xs okc">${esc(b.scale)}</td><td class="xs warnc">${esc(b.change)}</td><td class="xs bad">${esc(b.stop)}</td><td class="xs">${esc(lv.label)}: <b>${esc(lv.value)}</b></td></tr>`; }).join('')}
    </tbody></table></div><p class="muted sm">Rejected: mass cold email (53% of 2025 effort, 0 wins, 8% opt-out) · Past Conversation Revival · in-kind beyond 10% of inventory (doesn’t count as cash) · “title-sponsor-or-bust” (kept only as a stretch option with one owner).</p></section>
    <section class="card"><div class="hrow"><h3>Targets</h3><button data-act="new-target">+ New target version</button></div><div class="tw"><table><thead><tr><th>Effective</th><th>Version</th><th>Qualified goal</th><th>Partnerships goal</th><th>Cash goal</th><th>Source</th></tr></thead><tbody>${db.targets.map((t) => `<tr class="${s.target && t.effective_at === s.target.effective_at && t.target_version === s.target.target_version ? 'hl' : ''}"><td>${t.effective_at}</td><td>${esc(t.target_version)}</td><td>${t.qualified_brands_goal}</td><td>${t.confirmed_partnerships_goal}</td><td>${t.cash_goal_inr != null ? L(t.cash_goal_inr) : '<span class="muted">not set (assumed)</span>'}</td><td>${t._src}</td></tr>`).join('')}</tbody></table></div></section>`;
  }

  function viewData() {
    const s = S(); const st = state.settings;
    return `<div class="grid two"><section class="card"><h3>AI Copilot settings</h3>
      <p class="sm">Active backend: <b id="provname">${esc(providerName())}</b></p>
      <label>Backend<select id="set-provider"><option value="auto" ${st.provider === 'auto' ? 'selected' : ''}>Auto (server Gemini → your Gemini key → offline)</option><option value="gemini" ${st.provider === 'gemini' ? 'selected' : ''}>Gemini with my key</option><option value="offline" ${st.provider === 'offline' ? 'selected' : ''}>Offline analyst only (no LLM)</option></select></label>
      <label>Gemini API key (stored only in this browser)<input id="set-key" type="password" value="${esc(st.geminiKey)}" placeholder="AIza… from aistudio.google.com"></label>
      <label>Gemini model<input id="set-model" value="${esc(st.geminiModel)}"></label><button data-act="save-settings">Save settings</button>
      <p class="muted xs">All backends call the same tools over the live data below; answers show their tool calls as evidence.</p></section>
    <section class="card"><h3>Data provenance & quality</h3><table><tbody>
      <tr><td>Source</td><td>CampusFest 2025 sponsor dataset (fictional), 15 Jan–20 Apr 2025, 10 tables</td></tr>
      <tr><td>Duplicates removed</td><td>interactions ${s.dq.interactions.identical_dups_removed} · qualification ${s.dq.qualification.identical_dups_removed} · opp history ${s.dq.opp_history.identical_dups_removed} (identical rows with same stable ID); conflicting dup IDs: ${s.dq.interactions.conflicting_dups + s.dq.qualification.conflicting_dups + s.dq.opp_history.conflicting_dups}</td></tr>
      <tr><td>Snapshot rule</td><td>Date = end of day IST; latest full-state version ≤ cutoff per entity; nothing later leaks</td></tr>
      <tr><td><span class="tag sim">SIM</span> Simulated</td><td>Campaign budgets/spend · payments ledger · seed tasks</td></tr>
      <tr><td>Assumptions</td><td>Cash goal fallback · 2026 plan rates · forecast idle factors</td></tr>
      <tr><td>Not in data</td><td>Bank receipts, loss reasons, sponsor ROI, attendee impact (activations are associations only)</td></tr></tbody></table></section></div>
    <section class="card"><div class="hrow"><h3>Change log <span class="hint">${state.ops.length} change(s) on top of the original source · persisted in this browser${storageOk ? '' : ' (storage unavailable — changes last until reload)'}</span></h3><div class="btns"><button class="sm" data-act="export">Export changes</button><label class="btnlike sm">Import<input type="file" id="importf" accept="application/json" hidden></label><button class="sm danger" data-act="reset">Reset to original data</button></div></div>
    <div class="tw"><table><thead><tr><th>When</th><th>By</th><th>Change</th><th>Effective</th><th></th></tr></thead><tbody>${state.ops.slice().reverse().map((o) => { const ap = db.applied.find((a) => a.id === o.id) || {}; return `<tr><td class="xs">${o.ts.replace('T', ' ').slice(0, 19)}</td><td>${o.by === 'copilot' ? '<span class="tag ai">AI-proposed, user-confirmed</span>' : 'user'}</td><td>${esc(o.summary || o.type)}${ap.error ? ' <span class="bad">' + esc(ap.error) + '</span>' : ''}</td><td class="xs">${esc(o.payload.effective_at || '')}</td><td><button class="sm ghost" data-act="undo" data-id="${o.id}">Undo</button></td></tr>`; }).join('') || '<tr><td colspan="5" class="muted">No changes yet — the app is showing the original source data.</td></tr>'}</tbody></table></div></section>`;
  }

  // ---------- modal forms ----------
  function modal(title, fields, onSubmit, extra) {
    const m = $('#modal'); m.innerHTML = `<div class="mbox"><h3>${esc(title)}</h3>${extra || ''}<form id="mform">${fields.map((f) => `<label>${esc(f.label)}${f.type === 'select' ? `<select name="${f.name}">${f.options.map((o) => `<option value="${esc(o[0])}" ${String(o[0]) === String(f.value) ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>` : `<input name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value ?? '')}" ${f.required ? 'required' : ''}>`}</label>`).join('')}<div class="btns"><button type="submit">Save</button><button type="button" class="ghost" data-act="close-modal">Cancel</button></div></form></div>`;
    m.classList.add('on');
    $('#mform').onsubmit = (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target).entries()); m.classList.remove('on'); onSubmit(d); };
  }
  const owners = () => Array.from(new Set(db.oppHistory.map((h) => h.owner_name).concat(db.brands.map((b) => b.owner_name)).concat(db.campaigns.map((c) => c.owner_name)))).filter(Boolean).sort().map((o) => [o, o]);
  const stageOpts = Object.keys(E.STAGE_ORDER).map((s) => [s, s]);
  const campOpts = () => db.campaigns.map((c) => [c.sponsor_campaign_id, c.campaign_name]);

  function editOpp(id) {
    const o = S().opps.find((x) => x.opportunity_id === id); if (!o) return;
    const hist = db.oppHistory.filter((h) => h.opportunity_id === id && h.effective_at <= E.cutoffOf(state.asOf)).sort((a, b) => (a.effective_at < b.effective_at ? -1 : 1));
    modal(`${o.opportunity_name} (${id})`, [{ name: 'stage', label: 'Stage', type: 'select', options: stageOpts, value: o.stage }, { name: 'proposed_value_inr', label: 'Proposed value ₹', type: 'number', value: o.proposed_value_inr }, { name: 'confirmed_value_inr', label: 'Confirmed value ₹ (if confirmed; blank = proposed)', type: 'number', value: o.confirmed_value_inr || '' }, { name: 'owner_name', label: 'Owner', type: 'select', options: owners(), value: o.owner_name }],
      (d) => addOp('opp_update', { opportunity_id: id, stage: d.stage, proposed_value_inr: +d.proposed_value_inr, confirmed_value_inr: d.confirmed_value_inr ? +d.confirmed_value_inr : null, owner_name: d.owner_name }, 'user', `${o.brand_name}: ${o.stage} → ${d.stage}`),
      `<p class="muted sm">${esc(o.campaign_name)} · ${o.support_type} · brand ${o.brand_qualification} · history: ${hist.map((h) => `${h.effective_at.slice(0, 10)} ${h.stage} ${L(h.proposed_value_inr)}`).join(' → ')}</p>`);
  }
  function newOpp(brandId) {
    const s = S(); const cands = (brandId ? s.brands.filter((b) => b.brand_id === brandId) : s.leaks.qualified_no_opp.concat(s.brands.filter((b) => !s.leaks.qualified_no_opp.includes(b))));
    const b0 = cands[0];
    modal('New opportunity', [{ name: 'brand_id', label: 'Brand (qualified-without-opportunity listed first)', type: 'select', options: cands.map((b) => [b.brand_id, `${b.brand_name} · ${b.qualification}`]), value: b0 && b0.brand_id }, { name: 'sponsor_campaign_id', label: 'Originating campaign', type: 'select', options: campOpts(), value: (db.campaigns.find((c) => c.campaign_name === (b0 && b0.qual_campaign)) || {}).sponsor_campaign_id }, { name: 'proposed_value_inr', label: 'Proposed value ₹', type: 'number', value: 90000 }, { name: 'support_type', label: 'Support type', type: 'select', options: [['cash', 'cash'], ['in_kind', 'in_kind']], value: 'cash' }, { name: 'stage', label: 'Starting stage', type: 'select', options: stageOpts.slice(0, 4), value: 'proposal_sent' }, { name: 'owner_name', label: 'Owner', type: 'select', options: owners(), value: 'Riya Kapoor' }],
      (d) => addOp('opp_create', { ...d, proposed_value_inr: +d.proposed_value_inr }, 'user', 'New opportunity: ' + (db.idx.brand[d.brand_id] || {}).brand_name));
  }
  function editCampaign(id) {
    const c = db.campaigns.find((x) => x.sponsor_campaign_id === id);
    modal(`Edit ${c.campaign_name}`, [{ name: 'status', label: 'Status', type: 'select', options: [['active', 'active'], ['paused', 'paused']], value: c.status }, { name: 'budget_inr', label: 'Budget ₹', type: 'number', value: c.budget_inr }, { name: 'spent_inr', label: 'Spent to date ₹', type: 'number', value: c.spent_inr }, { name: 'owner_name', label: 'Owner', type: 'select', options: owners(), value: c.owner_name }],
      (d) => addOp('campaign_update', { sponsor_campaign_id: id, ...d }, 'user', `${c.campaign_name} updated (${d.status})`), `<p class="muted sm">${esc(c.objective)} · audience: ${esc(c.audience)}</p>`);
  }
  function newCampaign() {
    modal('New campaign', [{ name: 'campaign_name', label: 'Name', value: 'Sponsor Storefront', required: true }, { name: 'channel', label: 'Channel', type: 'select', options: [['web_inbound', 'web_inbound'], ['introduction', 'introduction'], ['email', 'email'], ['linkedin', 'linkedin'], ['other', 'other']], value: 'web_inbound' }, { name: 'objective', label: 'Objective', value: 'Self-serve packages with pay-to-reserve' }, { name: 'owner_name', label: 'Owner', type: 'select', options: owners(), value: 'Kabir Shah' }, { name: 'budget_inr', label: 'Budget ₹', type: 'number', value: 45000 }],
      (d) => addOp('campaign_create', d, 'user', 'New campaign: ' + d.campaign_name));
  }
  function taskForm(t) {
    const s = S();
    modal(t ? 'Edit task' : 'New task', [{ name: 'title', label: 'Title', value: t ? t.title : '', required: true }, { name: 'owner_name', label: 'Owner', type: 'select', options: owners(), value: t ? t.owner_name : 'Riya Kapoor' }, { name: 'due_at', label: 'Due', type: 'date', value: t ? t.due_at : E.addDays(state.asOf + 'T12:00:00', 3).slice(0, 10) }, { name: 'status', label: 'Status', type: 'select', options: [['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done']], value: t ? t.status : 'todo' }, { name: 'priority', label: 'Priority', type: 'select', options: [['high', 'high'], ['medium', 'medium'], ['low', 'low']], value: t ? t.priority : 'medium' }, { name: 'linked', label: 'Linked to', type: 'select', options: [['', '—']].concat(s.campaigns.map((c) => ['campaign:' + c.sponsor_campaign_id, 'Campaign: ' + c.campaign_name])).concat(s.insights.map((i) => ['insight:' + i.id, 'Insight: ' + i.title.slice(0, 60)])), value: t && t.linked_type ? t.linked_type + ':' + t.linked_id : '' }],
      (d) => { const [lt, ...li] = (d.linked || '').split(':'); const p = { title: d.title, owner_name: d.owner_name, due_at: d.due_at, status: d.status, priority: d.priority, linked_type: lt || null, linked_id: li.join(':') || null }; if (t) addOp('task_update', { task_id: t.task_id, ...p }, 'user', 'Task updated: ' + d.title); else addOp('task_create', p, 'user', 'Task: ' + d.title); },
      t ? `<p class="xs muted">${esc(t.task_id)} · created by ${esc(t.created_by)}${t.rationale ? ' · ' + esc(t.rationale) : ''} <button type="button" class="sm danger" data-act="del-task" data-id="${t.task_id}">Delete</button></p>` : '');
  }
  function brandMenu(id) {
    const b = S().brands.find((x) => x.brand_id === id);
    $('#modal').innerHTML = `<div class="mbox"><h3>${esc(b.brand_name)}</h3><p class="muted sm">${esc(b.qualification)} · ${esc(b.qual_reason || '')}</p><div class="btns col"><button data-act="b-opp" data-id="${id}">Create opportunity</button><button data-act="b-qual" data-id="${id}">Update qualification</button><button data-act="b-int" data-id="${id}">Log interaction</button><button class="ghost" data-act="close-modal">Close</button></div></div>`; $('#modal').classList.add('on');
  }
  function qualForm(id) {
    const b = S().brands.find((x) => x.brand_id === id);
    modal('Qualification: ' + b.brand_name, [{ name: 'qualification_status', label: 'Status', type: 'select', options: ['unreviewed', 'engaged', 'qualified', 'unqualified', 'dormant'].map((x) => [x, x]), value: b.qualification }, { name: 'sponsor_campaign_id', label: 'Source campaign', type: 'select', options: campOpts(), value: (db.campaigns.find((c) => c.campaign_name === b.qual_campaign) || {}).sponsor_campaign_id }, { name: 'reason', label: 'Reason', value: '' }], (d) => addOp('qual_update', { brand_id: id, ...d }, 'user', `${b.brand_name} → ${d.qualification_status}`));
  }
  function interForm(id) {
    const b = S().brands.find((x) => x.brand_id === id); const cs = db.contacts.filter((c) => c.brand_id === id);
    modal('Log interaction: ' + b.brand_name, [{ name: 'contact_id', label: 'Contact', type: 'select', options: cs.map((c) => [c.contact_id, c.contact_name + ' · ' + c.job_title]), value: cs[0] && cs[0].contact_id }, { name: 'sponsor_campaign_id', label: 'Campaign', type: 'select', options: campOpts(), value: 'SC02' }, { name: 'ev', label: 'Event', type: 'select', options: [['outreach_sent|sent', 'Outreach sent'], ['replied|positive', 'Replied — positive'], ['replied|neutral', 'Replied — neutral'], ['replied|not_interested', 'Replied — not interested'], ['meeting_booked|scheduled', 'Meeting booked'], ['meeting_held|attended', 'Meeting held'], ['introduction_received|introduced', 'Introduction received'], ['opt_out|do_not_contact', 'Opt-out']], value: 'replied|positive' }],
      (d) => { const [et, oc] = d.ev.split('|'); addOp('interaction_add', { brand_id: id, contact_id: d.contact_id, sponsor_campaign_id: d.sponsor_campaign_id, event_type: et, outcome: oc }, 'user', `${b.brand_name}: ${et} (${oc})`); });
  }
  function payForm(id) {
    const c = S().collections.find((x) => x.opportunity_id === id);
    modal('Record payment: ' + c.brand_name, [{ name: 'amount_inr', label: 'Amount ₹', type: 'number', value: c.outstanding_inr }, { name: 'kind', label: 'Kind', type: 'select', options: [['manual', 'manual'], ['advance', 'advance'], ['balance', 'balance']], value: 'manual' }], (d) => addOp('payment_add', { opportunity_id: id, amount_inr: +d.amount_inr, kind: d.kind }, 'user', `Payment ${L(+d.amount_inr)} · ${c.brand_name}`));
  }
  function targetForm() {
    const t = S().target || {};
    modal('New target version (effective at as-of date)', [{ name: 'target_version', label: 'Label', value: 'Growth Center revision' }, { name: 'qualified_brands_goal', label: 'Qualified brands goal', type: 'number', value: t.qualified_brands_goal || 55 }, { name: 'confirmed_partnerships_goal', label: 'Confirmed partnerships goal', type: 'number', value: t.confirmed_partnerships_goal || 28 }, { name: 'cash_goal_inr', label: 'Cash collected goal ₹', type: 'number', value: 2600000 }], (d) => addOp('target_add', d, 'user', 'Target: ' + d.target_version));
  }
  function insightTask(id) {
    const i = S().insights.find((x) => x.id === id); if (!i) return;
    const camp = id.split('_')[1]; const c = db.campaigns.find((x) => x.sponsor_campaign_id === camp);
    taskForm(null); const f = $('#mform'); f.title.value = i.action + ' — ' + i.title.slice(0, 80); if (c) f.owner_name.value = c.owner_name; f.priority.value = i.sev === 'risk' ? 'high' : 'medium'; f.linked.value = c ? 'campaign:' + c.sponsor_campaign_id : 'insight:' + id;
  }

  // ---------- copilot ----------
  let proxyOk = false, busy = false, busyText = '', busySince = 0, busyTick = null; const mem = {};
  function providerName() {
    const st = state.settings;
    if (st.provider === 'offline') return 'Offline analyst (deterministic)';
    if (st.provider === 'auto' && proxyOk) return 'Gemini via server proxy';
    if (st.geminiKey) return 'Gemini (' + st.geminiModel + ', your key)';
    return 'Offline analyst (deterministic) — add a Gemini key for free-form AI';
  }
  const ctx = { Engine: E, db: () => db, asOf: () => state.asOf, S, propose };
  function md(t) {
    t = esc(t);
    t = t.replace(/^\|(.+)\|\s*\n\|[-| :]+\|\s*\n((?:\|.*\|\s*\n?)*)/gm, (m, h, body) => `<table class="mdt"><thead><tr>${h.split('|').map((x) => `<th>${x.trim()}</th>`).join('')}</tr></thead><tbody>${body.trim().split('\n').map((r) => `<tr>${r.replace(/^\||\|\s*$/g, '').split('|').map((x) => `<td>${x.trim()}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
    t = t.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[\s(>])_([^_\n]+?)_(?=[\s.,)<]|$)/gm, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>');
    t = t.replace(/^#{1,4} (.+)$/gm, '<h4>$1</h4>');
    t = t.replace(/(?:^|\n)((?:[ \t]*[-•*] .+(?:\n|$))+)/g, (m, b) => '\n<ul>' + b.trim().split('\n').map((l) => `<li>${l.replace(/^\s*[-•*] /, '')}</li>`).join('') + '</ul>');
    t = t.replace(/^-{3,}$/gm, '<hr>');
    t = t.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, '$1<i>$2</i>');
    t = t.replace(/(?:^|\n)((?:\s*\d+\. .+(?:\n|$))+)/g, (m, b) => '\n<ol>' + b.trim().split('\n').map((l) => `<li>${l.replace(/^\s*\d+\. /, '')}</li>`).join('') + '</ol>');
    return t.replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>').replace(/<br>(<\/?(ul|ol|table|h4))/g, '$1').replace(/(<\/(ul|ol|table|h4)>)<br>/g, '$1');
  }
  function renderChat() {
    const box = $('#chatlog'); if (!box) return;
    box.innerHTML = (state.chat.length ? '' : `<div class="hello"><b>Growth Analyst</b> — I answer from the live data at the selected date, show my evidence, and can draft tasks or pipeline changes for you to confirm.<div class="sugg">${['How are we doing vs goal?', 'Which campaigns should we scale or stop?', 'Where is the funnel leaking?', 'Show stale negotiations', 'Tell me about Beardo', 'Forecast as of 1 March', 'Why did Cedar Studio lose?'].map((q) => `<span class="chip" data-act="ask" data-q="${esc(q)}">${esc(q)}</span>`).join('')}</div></div>`) +
      state.chat.map((m, i) => m.role === 'user' ? `<div class="msg u">${esc(m.content)}</div>` : `<div class="msg a">${md(m.content)}<div class="meta">${esc(m.provider || '')}${m.asOf ? ' · as of ' + m.asOf : ''}${m.trace && m.trace.length ? ` · <a href="#" data-act="trace" data-i="${i}">evidence: ${m.trace.length} tool call(s)</a>` : ''}</div>${m.showTrace ? `<pre class="trace">${esc(m.trace.map((t) => `▶ ${t.tool}(${JSON.stringify(t.args || {})})\n${JSON.stringify(t.result).slice(0, 1200)}${JSON.stringify(t.result).length > 1200 ? '…' : ''}`).join('\n\n'))}</pre>` : ''}${(m.pending || []).map((pid) => { const a = pending.find((x) => x.id === pid); if (!a) return ''; return `<div class="pa ${a.state}"><div><b>Proposed ${esc(a.action_type.replace('_', ' '))}</b><div class="xs">${Object.entries(a.payload || {}).filter(([k, v]) => v != null && v !== '').map(([k, v]) => `${esc(k.replace(/_/g, ' '))}: <b>${esc(v)}</b>`).join(' · ')}</div><div class="xs muted">${esc(a.rationale || '')}</div></div>${a.state === 'pending' ? `<div class="btns"><button class="sm" data-act="pa-ok" data-id="${a.id}">Confirm</button><button class="sm ghost" data-act="pa-no" data-id="${a.id}">Dismiss</button></div>` : `<b class="pst ${a.state === 'confirmed' ? 'okc' : 'muted'}">${a.state === 'confirmed' ? '✓ confirmed & saved' : a.state}</b>`}</div>`; }).join('')}</div>`).join('') + (busy ? `<div class="msg a typing">${esc(busyText || 'Analysing live data…')} <span class="xs">${busySince ? Math.round((Date.now() - busySince) / 1000) + 's' : ''}</span></div>` : '');
    box.scrollTop = box.scrollHeight;
    const pn = $('#provbadge'); if (pn) pn.textContent = providerName();
  }
  async function ask(q) {
    if (!q || busy) return; openChat(true);
    state.chat.push({ role: 'user', content: q }); busy = true; busyText = ''; busySince = Date.now(); busyTick = setInterval(renderChat, 1000); renderChat();
    const onStep = (txt) => { busyText = txt; renderChat(); };
    const before = pending.length; let res;
    const hist = state.chat.filter((m) => m.role === 'user' || m.role === 'assistant').slice(-10).map((m) => ({ role: m.role, content: m.content }));
    const st = state.settings;
    try {
      if (st.provider !== 'offline' && st.provider === 'auto' && proxyOk) res = await C.runGemini(ctx, hist, { mode: 'proxy', model: st.geminiModel }, onStep);
      else if (st.provider !== 'offline' && st.geminiKey) res = await C.runGemini(ctx, hist, { mode: 'key', key: st.geminiKey, model: st.geminiModel }, onStep);
      else res = C.offlineAnswer(ctx, q, mem);
    } catch (e) {
      const off = C.offlineAnswer(ctx, q, mem); res = { ...off, text: `_AI backend error (${esc(e.message || e.code || e)}); answered by the offline analyst instead._\n\n` + off.text };
    }
    busy = false; clearInterval(busyTick); busyText = '';
    state.chat.push({ role: 'assistant', content: res.text, trace: res.trace, provider: res.provider, asOf: state.asOf, pending: pending.slice(before).map((p) => p.id) });
    save(); renderChat();
  }
  function openChat(on) { document.body.classList.toggle('chat-on', on == null ? !document.body.classList.contains('chat-on') : on); }

  // ---------- shell ----------
  function render() {
    const s = S();
    $('#nav').innerHTML = VIEWS.map(([k, l, i]) => `<a href="#" class="${state.view === k ? 'on' : ''}" data-act="nav" data-id="${k}"><span>${i}</span>${l}${k === 'tasks' ? ` <em>${s.tasks.filter((t) => t.overdue).length || ''}</em>` : ''}</a>`).join('');
    $('#asof').value = state.asOf;
    $('#asofinfo').innerHTML = `${s.target ? esc(s.target.target_version) : 'no target'} · ${s.daysToFest > 0 ? s.daysToFest + ' days to fest' : s.daysToFest === 0 ? 'fest eve' : 'post-fest'} · ${state.ops.length} change(s)`;
    const v = { overview: viewOverview, campaigns: viewCampaigns, pipeline: viewPipeline, brands: viewBrands, cash: viewCash, tasks: viewTasks, plan: viewPlan, data: viewData }[state.view] || viewOverview;
    $('#title').textContent = (VIEWS.find((x) => x[0] === state.view) || VIEWS[0])[1];
    $('#main').innerHTML = v();
    renderChat();
  }
  function toast(t, cls) { const el = $('#toast'); el.textContent = t; el.className = 'on ' + (cls || ''); clearTimeout(toast._t); toast._t = setTimeout(() => (el.className = ''), 2600); }

  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act]'); if (!t) return; const a = t.dataset.act, id = t.dataset.id;
    if (t.tagName === 'A') e.preventDefault();
    const acts = {
      nav: () => { state.view = id; save(); render(); }, ask: () => ask(t.dataset.q), 'edit-opp': () => editOpp(id), 'new-opp': () => newOpp(), 'edit-campaign': () => editCampaign(id), 'new-campaign': newCampaign,
      'new-task': () => taskForm(null), 'edit-task': () => taskForm(S().tasks.find((x) => x.task_id === id)), 'del-task': () => { $('#modal').classList.remove('on'); addOp('task_delete', { task_id: id }, 'user', 'Task deleted ' + id); },
      'brand-menu': () => brandMenu(id), 'b-opp': () => newOpp(id), 'b-qual': () => qualForm(id), 'b-int': () => interForm(id), pay: () => payForm(id), 'new-target': targetForm, 'insight-task': () => insightTask(id),
      bfilter: () => { brandFilter = id; render(); }, 'close-modal': () => $('#modal').classList.remove('on'),
      undo: () => { state.ops = state.ops.filter((o) => o.id !== id); rebuild(); save(); render(); toast('Change undone · analytics recomputed'); },
      reset: () => { $('#modal').innerHTML = `<div class="mbox"><h3>Reset to original data?</h3><p>This discards all ${state.ops.length} change(s) (tasks, stage edits, payments, targets) and restores the untouched source dataset.</p><div class="btns"><button class="danger" data-act="reset-yes">Discard changes</button><button class="ghost" data-act="close-modal">Cancel</button></div></div>`; $('#modal').classList.add('on'); },
      'reset-yes': () => { $('#modal').classList.remove('on'); state.ops = []; state.plan = null; state.planCollect = null; rebuild(); save(); render(); toast('Reset to original data'); },
      export: () => { const txt = JSON.stringify({ exported_at: new Date().toISOString(), ops: state.ops }, null, 2); $('#modal').innerHTML = `<div class="mbox"><h3>Export changes (${state.ops.length})</h3><p class="muted sm">Copy this JSON and keep it; Import restores it on any device.</p><textarea id="exptxt" readonly style="width:100%;height:260px;font:11px monospace">${esc(txt)}</textarea><div class="btns"><button data-act="copyexp">Copy</button><button class="ghost" data-act="dlexp">Download file</button><button class="ghost" data-act="close-modal">Close</button></div></div>`; $('#modal').classList.add('on'); },
      copyexp: () => { const el = $('#exptxt'); el.select(); try { navigator.clipboard.writeText(el.value).then(() => toast('Copied'), () => toast('Select and copy manually', 'err')); } catch (er) { toast('Select and copy manually', 'err'); } },
      dlexp: () => { try { const b = new Blob([$('#exptxt').value], { type: 'application/json' }); const l = document.createElement('a'); l.href = URL.createObjectURL(b); l.download = 'growth-center-changes.json'; l.click(); } catch (er) { toast('Download blocked here — use Copy', 'err'); } },
      'save-settings': () => { state.settings.provider = $('#set-provider').value; state.settings.geminiKey = $('#set-key').value.trim(); state.settings.geminiModel = $('#set-model').value.trim() || 'gemini-3.8-flash'; save(); render(); toast('Settings saved · ' + providerName()); },
      'plan-reset': () => { state.plan = null; state.planCollect = null; save(); render(); },
      chat: () => openChat(), 'pa-ok': () => confirmPending(id), 'pa-no': () => { const p = pending.find((x) => x.id === id); if (p) p.state = 'dismissed'; renderChat(); },
      trace: () => { const m = state.chat[+t.dataset.i]; m.showTrace = !m.showTrace; renderChat(); }, preset: () => { state.asOf = id; save(); render(); }, clearchat: () => { state.chat = []; save(); renderChat(); }
    };
    if (acts[a]) acts[a]();
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'bsearch') { brandSearch = e.target.value; const pos = e.target.selectionStart; render(); const el = $('#bsearch'); el.focus(); el.setSelectionRange(pos, pos); }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'asof') { if (t.value) { state.asOf = t.value < '2025-01-15' ? '2025-01-15' : t.value; save(); render(); } }
    if (t.dataset.plan != null) { const lines = planLines(); const f = t.dataset.f; lines[+t.dataset.plan][f] = (f === 'q' || f === 'w') ? +t.value / 100 : +t.value; state.plan = lines; save(); render(); }
    if (t.id === 'plancollect') { state.planCollect = +t.value / 100; save(); render(); }
    if (t.id === 'importf' && t.files[0]) { t.files[0].text().then((x) => { try { const j = JSON.parse(x); if (!Array.isArray(j.ops)) throw 0; state.ops = j.ops; rebuild(); save(); render(); toast('Imported ' + j.ops.length + ' changes'); } catch (er) { toast('Invalid file', 'err'); } }); }
  });
  document.addEventListener('submit', (e) => { if (e.target.id === 'chatform') { e.preventDefault(); const i = $('#chatin'); const q = i.value.trim(); i.value = ''; ask(q); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#modal').classList.remove('on'); });

  render();
  // detect AI backends (non-blocking)
  (async () => {
    try { if (/^https?:/.test(location.protocol)) { const r = await fetch('/api/gemini', { method: 'GET' }); if (r.ok) { const j = await r.json(); proxyOk = !!j.ok; renderChat(); } } } catch (e) { /* no proxy */ }
  })();
  window.GC = { ask, S, state: () => state, db: () => db };
})();
