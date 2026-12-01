// One campaign — create, edit, deploy, stake, operate. Adapted from
// blackfire-agent's CampaignProps.
//   id === 'new': the name is editable; Create writes the record and moves to it.
//   otherwise:    the name is fixed; Save rewrites the draft.
// Deployed campaigns lock the form — their terms are on the contract.
//
// Everything happens on this device. The record is sealed and written here; the
// factory is called from here; every act that speaks or pays for the advertiser
// (this session's identity) is signed here by this device's rivet:
//   Deploy / Enable / Disable / Settle — a fresh signature for the factory call.
//   Stake / Add budget / Withdraw — this signer's own transaction through the
//     identity's treasury: the identity pays the stake, the device pays the gas.
// The contract is the truth; the record keeps what this device did, with the
// transaction hash for anyone to check.

import Component from '/lib/componentry.mjs';
import { InputText, InputNumber } from './InputText.mjs';
import { InputSelect } from './InputSelect.mjs';
import { Button } from './Button.mjs';
import AttributesEditor from './AttributesEditor.mjs';
import ImagePicker from './ImagePicker.mjs';
import HeadlinePicker from './HeadlinePicker.mjs';
import LinkPicker from './LinkPicker.mjs';
import CampaignReport from './CampaignReport.mjs';
import { esc, shortAddr, weiToPol, polToWei, fmtPol, polUsd, stateBadge, fmtUsd, campaignKey } from '../util.mjs';
import { newId } from '../records.mjs';
import { mintShortCode } from './Links.mjs';
import { creativeUrl } from '../creatives.mjs';
import { announce } from '../scan.mjs';
import { factoryAuth, addBudget, withdrawBudget, canPay, treasury, signerAddress, explorer } from '../signer.mjs';
import { watch } from '../cache.mjs';

const STATUS_OPTIONS = ['ACTIVE', 'PAUSED', 'INACTIVE'];
// The payment rule the Agency enforces at settlement, baked onto the contract at
// deploy. `whitelisted` is not offered yet: without a publisher list (and an
// updatable on-chain one) it would deploy a campaign that denies everyone.
const SETTLEMENT_RULES = ['open', 'confirmedDomain'];
const NAME_RE = /^[A-Za-z0-9._~-]+$/;
const eqAddr = (a, b) => !!a && !!b && String(a).toLowerCase() === String(b).toLowerCase();

export default class CampaignProps extends Component {
  static css = `
.CampaignProps { display: flex; flex-direction: column; gap: var(--spacer2); min-width: 0; }
/* Slots that hold a position without being a layout box of their own: their
   children flow in the parent flex exactly as if drawn inline. Empty = no gap. */
.CampaignProps .ops-host { display: contents; }
.CampaignProps .money-slot { display: contents; }
.CampaignProps .detail-header { display: flex; justify-content: space-between; align-items: flex-start; gap: var(--spacer); flex-wrap: wrap; }
.CampaignProps .detail-title { flex: 1 1 280px; min-width: 0; }
.CampaignProps .campaign-name { font-size: 1.5rem; font-weight: 700; line-height: 1.2; overflow-wrap: anywhere; margin-bottom: var(--spacerhalf); }
.CampaignProps .name-field { display: flex; flex-direction: column; gap: var(--spacerhalf); max-width: 520px; }
.CampaignProps .name-hint { color: var(--text-muted); font-size: 0.8rem; }
.CampaignProps .detail-meta { display: flex; gap: var(--spacer); flex-wrap: wrap; align-items: center; color: var(--text-muted); font-size: 0.8rem; }
.CampaignProps .detail-controls { display: flex; gap: var(--spacerhalf); flex-wrap: wrap; }
.CampaignProps .section { display: flex; flex-direction: column; gap: var(--spacerhalf); min-width: 0; }
.CampaignProps .section-title { color: var(--text-muted); font-size: 0.75rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; }
.CampaignProps .section-panel { border: 1px solid var(--page-border); border-radius: 8px; background: var(--bg-color); padding: var(--spacer2); min-width: 0; }
.CampaignProps .options-row { display: flex; flex-wrap: wrap; gap: var(--spacer2); align-items: flex-end; }
.CampaignProps .options-row > * { flex: 1 1 180px; min-width: 0; }
.CampaignProps .assets { display: flex; flex-direction: column; gap: var(--spacer2); }
.CampaignProps .field-note { margin: var(--spacer) 0 0; font-size: 0.8em; color: var(--text-muted); }
.CampaignProps .field-note strong { color: var(--text-color); font-family: ui-monospace, monospace; }
.CampaignProps .field-readonly label { display: block; font-size: 0.85em; color: var(--text-muted); margin-bottom: var(--spacerhalf); }
.CampaignProps .field-readonly .ro-value { padding: var(--spacerhalf) var(--spacer); background: var(--adnet-quiet-bg); border-radius: 4px; }
.CampaignProps .money { display: flex; flex-wrap: wrap; gap: var(--spacer2); align-items: stretch; }
.CampaignProps .money-budget { flex: 1 1 220px; min-width: 0; display: flex; flex-direction: column; gap: var(--spacer); }
.CampaignProps .money-burn { height: 8px; border-radius: 999px; background: var(--adnet-quiet-bg); overflow: hidden; }
.CampaignProps .money-burn span { display: block; height: 100%; background: var(--primary-mid); border-radius: 999px; }
.CampaignProps .mb-rows { display: flex; flex-direction: column; gap: var(--spacerhalf); }
.CampaignProps .mb-row { display: flex; align-items: baseline; gap: var(--spacer); font-size: 0.95em; }
.CampaignProps .mb-row .mb-k { flex: 0 0 76px; color: var(--text-muted); font-size: 0.85em; }
.CampaignProps .mb-row b { font-variant-numeric: tabular-nums; }
.CampaignProps .money-usd { color: var(--text-muted); font-size: 0.85em; }
.CampaignProps .mb-pct { margin-left: auto; color: var(--text-muted); font-size: 0.85em; }
.CampaignProps .money-ledger { flex: 2 1 320px; min-width: 0; display: flex; gap: var(--spacer); }
.CampaignProps .money-tile { flex: 1 1 0; min-width: 0; border: 1px solid var(--page-border); border-radius: 8px; padding: var(--spacer); background: var(--adnet-quiet-bg); display: flex; flex-direction: column; gap: 2px; }
.CampaignProps .money-tile .mt-label { font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted); }
.CampaignProps .money-tile .mt-val { font-size: 1.3em; font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; color: var(--text-color); }
.CampaignProps .money-tile .mt-usd { color: var(--text-muted); font-size: 0.85em; }
.CampaignProps .money-tile .mt-hint { font-size: 0.75em; color: var(--text-muted); margin-top: var(--spacerhalf); }
.CampaignProps .money-tile.is-unrealized { border-color: color-mix(in srgb, var(--adnet-warn) 45%, var(--page-border)); background: color-mix(in srgb, var(--adnet-warn) 8%, transparent); }
.CampaignProps .money-tile.is-unrealized .mt-val { color: var(--adnet-warn); }
.CampaignProps .money-note { margin-top: var(--spacer); font-size: 0.85em; color: var(--text-muted); }
.CampaignProps .money-note b { color: var(--text-color); font-variant-numeric: tabular-nums; }
`;

  constructor(props) {
    super(props);
    this.hub = true;
    this.id = props.id;
    this.isNew = this.id === 'new';
    this.context = props.context;
  }

  async render(element) {
    await super.render(element);
    // _run() redraws by calling render() again on THIS instance (no teardown), so
    // drop any prior report watcher before re-wiring — otherwise each act leaves a
    // live subscription behind and the economics get applied twice on every refresh.
    this._reportSub?.();
    this._reportSub = null;
    const { context } = this;
    const { ctx } = context;
    if (this.isNew) {
      // A Copy seeds the new draft from another campaign (content only — never its
      // contract/deploy state). The name is permanent and part of every link, so it
      // is pre-filled as "<name>-copy" for the operator to accept or change.
      const seed = context.copyFrom; context.copyFrom = null;
      this.campaign = {
        name: seed ? `${seed.name}-copy` : '',
        status: seed?.status || 'ACTIVE',
        budget: seed?.budget ?? 0,
        pacing: seed?.pacing ?? null,
        settlementRule: seed?.settlementRule || 'open',
        attributes: { ...(seed?.attributes || {}) },
        images: [...(seed?.images || [])],
        headlines: [...(seed?.headlines || [])],
        links: [...(seed?.links || [])],
        contractAddress: null,
      };
    } else {
      try { this.campaign = await context.records.get('campaign', this.id); }
      catch (e) { this.element.innerHTML = `<p class="empty">Failed to load campaign: ${esc(e.message)}</p>`; return; }
      if (!this.campaign) { this.element.innerHTML = '<p class="empty">No such campaign.</p>'; return; }
      await this._adoptUnfinishedDeploy();
    }
    const c = this.campaign;

    // The working copy the inputs mutate in place.
    this.data = {
      name: c.name || '',
      status: c.status || 'ACTIVE',
      budget: c.budget ?? 0,
      pacing: c.pacing ?? null,
      settlementRule: c.settlementRule || 'open',
      attributes: { ...(c.attributes || {}) },
      images: [...(c.images || [])],
      headlines: [...(c.headlines || [])],
      links: [...(c.links || [])],
    };

    const deployed = !!c.contractAddress;
    const edit = context.canEdit;
    // Whether the budget is staked, and the serving economics, are the CONTRACT's to
    // say — a chain round-trip. The form is all local record, so it paints now;
    // payer/report are read off the paint path (below) and fill the state badge, the
    // money panel, the standing banners and the budget buttons when they land.
    this.payer = false;
    this.report = null;

    // --- header ---
    const header = this.div('detail-header');
    const title = this.div('detail-title', header);
    if (this.isNew) {
      title.innerHTML = '<h1 class="campaign-name">New campaign</h1>';
      const nameField = this.div('name-field', title);
      await this.draw(InputText, { name: 'name', title: 'Campaign name', placeholder: 'e.g. GeistM_AATC_EY_agelessPromo_A', data: this.data }, nameField);
      this.div('name-hint', nameField).textContent = 'The name is permanent and rides in every link. Letters, digits and . _ ~ -';
    } else {
      title.innerHTML = `<h1 class="campaign-name">${esc(c.name)}</h1>`;
      const meta = this.div('detail-meta', title);
      // The serving state the budget gate actually enforces (factory economics) fills
      // into this slot once the contract is read, so a drained-but-active campaign
      // reads `Exhausted`, not just `Deployed`. Until then the record's own facts show.
      meta.innerHTML = `
        <span class="badge ${deployed ? 'deployed' : 'draft'}">${deployed ? 'Deployed' : 'Draft'}</span>
        <span class="state-slot"></span>
        <span>Created ${c._created ? esc(new Date(c._created).toLocaleString()) : '-'}</span>
        ${deployed ? `<span class="mono">${esc(c.contractAddress)}</span>` : ''}`;
      this.stateSlot = meta.querySelector('.state-slot');
      if (c.retired) this.stateSlot.innerHTML = '<span class="badge">Retired</span>';
    }

    this.controls = this.div('detail-controls', header);
    await this.draw(Button, { title: this.isNew ? 'Cancel' : 'Back', onClick: () => context.go('campaigns') }, this.controls);
    if (edit && !deployed) {
      await this.draw(Button, { title: this.isNew ? 'Create' : 'Save', variant: 'primary', onClick: () => this.save() }, this.controls);
      if (!this.isNew) await this.draw(Button, { title: 'Deploy', onClick: () => this.deploy() }, this.controls);
    }
    if (edit && deployed && !c.retired) {
      const isActive = c.active !== false;
      await this.draw(Button, { title: isActive ? 'Disable' : 'Enable', onClick: () => this.setActive(!isActive) }, this.controls);
      await this.draw(Button, { title: 'Settle', onClick: () => this.settle() }, this.controls);
      // Write-off + budget buttons depend on the contract read; _renderOps() draws
      // them into this host, in place (before Copy/Delete), once report/payer land.
      this.opsHost = this.div('ops-host', this.controls);
    }
    if (edit && !this.isNew) await this.draw(Button, { title: 'Copy', onClick: () => this.copy() }, this.controls);
    if (edit && !this.isNew) await this.draw(Button, { title: 'Delete', variant: 'danger', onClick: () => this.remove() }, this.controls);

    if (!this.isNew) {
      this.opSlot = this.div('op-banner-slot');
      this._renderStanding();
    }

    // Money — funded/spent/remaining and the value delivered / paid / unrealized, so
    // the page SHOWS when a campaign is exhausted instead of just looking funded. The
    // slot holds its position; _renderMoney fills it once the economics is read.
    this.moneySlot = deployed ? this.div('money-slot') : null;

    // --- Campaign configuration ---
    const cfg = this._section('Campaign configuration');
    await this.draw(AttributesEditor, { name: 'attributes', title: 'Campaign attributes', data: this.data }, cfg);

    // --- Campaign options ---
    const opts = this._section('Campaign options');
    const row = this.div('options-row', opts);
    await this.draw(InputSelect, { name: 'status', title: 'Status', options: STATUS_OPTIONS, data: this.data }, row);
    await this.draw(InputNumber, { name: 'budget', title: 'Budget (USD)', step: '0.01', data: this.data }, row);
    await this.draw(InputNumber, { name: 'pacing', title: 'Pacing (minutes)', placeholder: 'No pacing', data: this.data }, row);
    // The rule has no on-chain setter, so once deployed it is shown, not offered.
    if (deployed) {
      const ro = this.div('field-readonly', row);
      ro.innerHTML = `<label>Payment rule</label><div class="ro-value mono">${esc(this.data.settlementRule)}</div>`;
    } else {
      await this.draw(InputSelect, { name: 'settlementRule', title: 'Payment rule', options: SETTLEMENT_RULES, data: this.data }, row);
      this.div('field-note', opts).innerHTML = '<strong>open</strong>: pay any publisher we can attribute · '
        + '<strong>confirmedDomain</strong>: only publishers with a verified domain (epistery-scan). '
        + 'Set before deploy — it is baked onto the contract.';
    }

    // --- Ad management ---
    const ads = this._section('Ad management');
    const assets = this.div('assets', ads);
    await this.draw(ImagePicker, { name: 'images', title: 'Images', data: this.data, context }, assets);
    await this.draw(HeadlinePicker, { name: 'headlines', title: 'Headlines', data: this.data, context }, assets);
    await this.draw(LinkPicker, { name: 'links', title: 'Target links', data: this.data, context }, assets);

    // --- Data (deployed) ---
    if (deployed) {
      const data = this._section('Data');
      await this.draw(CampaignReport, { campaign: c, context }, data);
      this.element.classList.add('deployed-locked');
    }

    // --- the contract read, OFF the paint path, cached ACROSS navigation ---
    // The form is already on screen. canPay() is a local signer check (fast). The
    // economics (report) are watched from the context cache: on a revisit the last
    // value fills the state badge, money panel, standing banners and budget buttons
    // instantly, and a background refresh (SWR) updates them — flipping between this
    // page and the list no longer re-blanks and re-waits on the chain.
    if (deployed) {
      this.payer = await canPay(ctx).catch(() => false);
      if (!this.element?.isConnected) return;   // navigated away before canPay resolved
      this._reportSub = watch(context.chain.report(campaignKey(c)), (rep) => this._applyReport(rep));
    }
  }

  // undefined = not fetched yet (keep the form as painted); null = fetch failed. Runs
  // on the first read and on every background refresh, so each redraw is idempotent:
  // the ops host and money slot are cleared before they are rebuilt.
  _applyReport(report) {
    if (report === undefined || !this.element?.isConnected) return;
    this.report = report;
    const c = this.campaign;
    if (this.stateSlot && !c.retired) {
      const sb = report?.economics ? stateBadge(report.economics.state) : null;
      this.stateSlot.innerHTML = sb ? `<span class="badge ${sb.cls}">${sb.label}</span>`
        : this._unfunded() ? '<span class="badge state-unfunded">Unfunded</span>' : '';
    }
    this._renderOps();            // clears + redraws the budget buttons
    this._renderStanding();       // the stake/announce banners, now that economics are known
    if (this.moneySlot) { this.moneySlot.innerHTML = ''; this._renderMoney(this.moneySlot); }
  }

  _section(text, host = this.element) {
    const section = this.div('section', host);
    this.div('section-title', section).textContent = text;
    return this.div('section-panel', section);
  }

  // Write-off and the budget buttons — drawn into the controls once the contract is
  // read: write-off only for a backlog the budget can't cover; Add budget / Withdraw
  // only for a signer who can pay from this identity's treasury.
  async _renderOps() {
    const host = this.opsHost;
    if (!host) return;
    host.innerHTML = '';
    if (this.report?.economics?.owed > 0) {
      await this.draw(Button, { title: 'Write off backlog', onClick: () => this.writeOff() }, host);
    }
    if (this.payer) {
      await this.draw(Button, { title: 'Add budget', onClick: () => this.addBudget() }, host);
      await this.draw(Button, { title: 'Withdraw', onClick: () => this.withdraw() }, host);
    }
  }

  // The money panel — budget burn and the value ledger (delivered / paid / unrealized),
  // read from the factory's own economics. All figures are the contract's and the
  // event log's; this only shows them. USD is a display label (null price = POL only).
  async _renderMoney(host = this.element) {
    const econ = this.report?.economics;
    if (!econ) return;
    const price = await polUsd();
    const usd = (p) => { const s = fmtUsd(p, price); return s ? `<span class="money-usd">${s}</span>` : ''; };
    const burn = econ.budget > 0 ? Math.min(100, Math.round((econ.spent / econ.budget) * 100)) : 0;

    const sec = this._section('Performance & budget', host);
    this.div('money', sec).innerHTML = `
      <div class="money-budget">
        <div class="money-burn" title="${burn}% of the stake spent"><span style="width:${burn}%"></span></div>
        <div class="mb-rows">
          <div class="mb-row"><span class="mb-k">Funded</span><b>${fmtPol(econ.budget, 3)}</b>${usd(econ.budget)}</div>
          <div class="mb-row"><span class="mb-k">Spent</span><b>${fmtPol(econ.spent, 3)}</b>${usd(econ.spent)}<span class="mb-pct">${burn}%</span></div>
          <div class="mb-row"><span class="mb-k">Remaining</span><b>${fmtPol(econ.remaining, 3)}</b>${usd(econ.remaining)}</div>
        </div>
      </div>
      <div class="money-ledger">
        ${this._moneyTile('Delivered', econ.deliveredValue, price, 'Value of everything served')}
        ${this._moneyTile('Paid out', econ.paidValue, price, 'Settled and paid to publishers on chain')}
        ${this._moneyTile('Unrealized', econ.unrealized, price, 'Earned by publishers, not yet paid — settles as they key in and budget is added', 'is-unrealized')}
      </div>`;

    if (econ.state === 'exhausted') {
      this.div('money-note', sec).innerHTML = econ.owed > 0
        ? `Out of on-chain budget: this campaign delivered more than its stake covers and has stopped serving. `
          + `Write off its <b>${fmtPol(econ.owed, 2)}</b> backlog so added budget serves forward, or add budget to settle it.`
        : `Out of on-chain budget — add budget to serve forward. `
          + `Its <b>${fmtPol(econ.writtenOffValue, 2)}</b> written-off backlog stays on record as unrealized payout.`;
    } else if (econ.state === 'unfunded') {
      this.div('money-note', sec).innerHTML = 'Deployed but not staked — add budget to start serving.';
    } else if (econ.writtenOffValue > 0) {
      this.div('money-note', sec).innerHTML =
        `Serving. <b>${fmtPol(econ.writtenOffValue, 2)}</b> of earlier delivery is written off — on record as unrealized payout, no longer charged to budget.`;
    }
  }

  _moneyTile(label, pol, price, hint, cls = '') {
    const u = fmtUsd(pol, price);
    return `<div class="money-tile ${cls}">`
      + `<span class="mt-label">${esc(label)}</span>`
      + `<b class="mt-val">${fmtPol(pol, 2)}</b>`
      + (u ? `<span class="mt-usd">${u}</span>` : '')
      + `<span class="mt-hint">${esc(hint)}</span>`
      + `</div>`;
  }

  // Deployed, not retired, and the contract holds no budget yet. Read from the
  // contract (via the factory report); the record only remembers what was tried.
  _unfunded() {
    const c = this.campaign;
    if (!c.contractAddress || c.retired || !c.fundingTargetWei) return false;
    return this.report ? Number(this.report.budget) === 0 : !c.fundedTxHash;
  }

  _payload() {
    const pacing = Number(this.data.pacing);
    return {
      status: this.data.status || 'ACTIVE',
      budget: Number(this.data.budget) || 0,
      pacing: pacing > 0 ? pacing : null,   // empty, 0 and NaN all mean "no pacing"
      settlementRule: this.data.settlementRule || 'open',
      attributes: this.data.attributes || {},
      images: this.data.images,
      headlines: this.data.headlines,
      links: this.data.links,
    };
  }

  async save() {
    const { context } = this;
    if (this.isNew) {
      const name = this.data.name?.trim();
      if (!name) return window.toast?.warning('Campaign name is required');
      if (!NAME_RE.test(name)) return window.toast?.warning('Name must be URL-safe (letters, digits, . _ ~ -)');
      try {
        const taken = (await context.records.list('campaign')).some((x) => x.name === name);
        if (taken) return window.toast?.warning(`A campaign named "${esc(name)}" already exists`);
        const id = newId(8);
        await context.records.put('campaign', { id, name, ...this._payload(), contractAddress: null, payments: [], _created: new Date().toISOString(), _createdBy: await signerAddress() });
        window.toast?.success('Campaign created');
        context.go(`campaigns/${id}`);
      } catch (e) { window.toast?.error('Create failed: ' + esc(e.message)); }
      return;
    }
    try {
      Object.assign(this.campaign, this._payload(), { _modified: new Date().toISOString() });
      await context.records.put('campaign', this.campaign);
      window.toast?.success('Saved');
    } catch (e) { window.toast?.error('Save failed: ' + esc(e.message)); }
  }

  // ── acts, run here with a progress banner ────────────────────────────────

  async _run(title, fn) {
    if (this._busy) return;
    this._busy = true;
    this.controls?.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    const step = (text) => this._banner('running', `${title} — ${text}…`);
    try {
      const done = await fn(step);
      // The act changed the on-chain truth, so drop the cached reads it touched; the
      // redraw below then refetches instead of painting the pre-act economics.
      this.context.chain?.touched(campaignKey(this.campaign));
      // Redraw this page from the updated record, then say what happened.
      this.components = [];
      await this.render();
      this._banner('done', done);
    } catch (e) {
      this._banner('error', `${title} failed — ${e.message}`);
      this.controls?.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    } finally {
      this._busy = false;
    }
  }

  async deploy() {
    const { context } = this;
    const { ctx } = context;
    const c = this.campaign;
    Object.assign(c, this._payload());   // deploy what is on the screen
    if (!c.images?.length) return window.toast?.warning('The campaign needs at least one image');
    if (!c.links?.length) return window.toast?.warning('The campaign needs at least one target link');
    const ok = await window.toast.prompt('Deploy this campaign to Adnet? Its images are published publicly and the factory creates the campaign contract with this identity as the advertiser. Staking the budget is a separate step.', { ok: 'Deploy', cancel: 'Cancel' });
    if (!ok) return;

    await this._run('Deploy', async (step) => {
      step('publishing creatives');
      const { entries = [] } = await ctx.io.api('GET', '/entries');
      const creatives = [];
      for (const id of c.images) {
        const entry = entries.find((e) => e.id === id && e.type === 'file');
        if (!entry) throw new Error(`image ${id} is no longer in Art`);
        creatives.push(await creativeUrl(ctx, context.records, entry));
      }

      step('gathering headlines and links');
      const headlines = (await Promise.all((c.headlines || []).map((id) => context.records.get('headline', id)))).filter(Boolean);
      const allLinks = await context.records.list('link');
      const links = (c.links || []).map((id) => allLinks.find((l) => l.id === id)).filter(Boolean);
      if (!links.length) throw new Error('none of the target links exist any more');
      for (const link of links) {
        if (!link.code) {   // older links may predate shortcodes
          link.code = mintShortCode((x) => allLinks.some((l) => l.code === x));
          await context.records.put('link', link);
        }
      }

      // Round-robin creatives × headlines into promotions. The click destination
      // is not baked in: the factory resolves it at click time from links[].
      const count = Math.max(creatives.length, headlines.length || 1, links.length);
      const promotions = [];
      for (let i = 0; i < count; i++) {
        const h = headlines.length ? headlines[i % headlines.length] : null;
        promotions.push({ promotionId: `${c.id}_p${i}`, creative: creatives[i % creatives.length], title: h?.text || '', subtitle: h?.subtext || '' });
      }
      const linkDefs = links.map((l) => ({ code: l.code, urls: [{ href: l.url, weight: 1 }], attributes: l.attributes || {} }));
      const ep = await import('/epistery.mjs');
      const advertiserName = (await ep.contractName(ctx.session.owner).catch(() => null)) || ctx.session.name || ctx.session.owner;

      step('signing');
      const auth = await factoryAuth();
      // Mark it before the factory call, so a page left mid-deploy can adopt the
      // result on its next visit.
      c.deploying = { at: new Date().toISOString(), by: await signerAddress() };
      await context.records.put('campaign', c);

      step('deploying the contract through the factory');
      const out = await context.factory.deploy(auth, {
        campaignId: c.name,
        name: c.name,
        brand: advertiserName,
        advertiserName,
        advertiserWallet: ctx.session.owner,
        advertiserSession: ctx.session.id,
        budget: String(c.budget || 0),
        pacing: c.pacing ?? undefined,
        settlementRule: c.settlementRule || 'open',
        promotions,
        links: linkDefs,
      });

      c.contractAddress = out.contractAddress || null;
      c.factoryCampaignId = out.id || c.name;
      c.fundingTargetWei = out.fundingTargetWei ? String(out.fundingTargetWei) : null;
      c.active = true;
      c.deployedPromotions = promotions.length;
      c._deployed = new Date().toISOString();
      c._deployedBy = c.deploying.by;
      delete c.deploying;
      await context.records.put('campaign', c);

      // Tell scan the campaign exists. The deploy stands either way; a campaign
      // that is not yet announced keeps an Announce button.
      step('announcing to scan');
      let announced = '';
      try {
        await announce(c.contractAddress);
        c.announcedAt = new Date().toISOString();
        await context.records.put('campaign', c);
        announced = ' Announced to scan.';
      } catch (e) { announced = ` Not announced to scan (${esc(e.message)}).`; }
      return `Deployed — contract ${esc(c.contractAddress)}.${announced} Stake its budget to start serving.`;
    });
  }

  // A deploy this record started but never recorded: if the factory holds a
  // campaign by this name whose advertiser is this identity, it is ours — adopt it.
  async _adoptUnfinishedDeploy() {
    const c = this.campaign;
    if (!c.deploying || c.contractAddress) return;
    const found = await this.context.factory.detail(c.name);
    if (found?.contractAddress && eqAddr(found.advertiser?.wallet, this.context.ctx.session.owner)) {
      c.contractAddress = found.contractAddress;
      c.factoryCampaignId = found.id || c.name;
      c.active = found.active !== false;
      c._deployed = c.deploying.at;
      c._deployedBy = c.deploying.by;
      delete c.deploying;
      if (this.context.canEdit) await this.context.records.put('campaign', c).catch(() => {});
    }
  }

  setActive(active) {
    const c = this.campaign;
    return this._confirmThen(active ? 'Enable' : 'Disable',
      active ? 'Enable this campaign? It resumes serving to publishers.' : 'Disable this campaign? It stops serving to publishers and stays deployed.',
      async (step) => {
        step('signing');
        const auth = await factoryAuth();
        step(`${active ? 'unpausing' : 'pausing'} the contract through the factory`);
        await this.context.factory.setActive(auth, campaignKey(c), active);
        c.active = active;
        await this.context.records.put('campaign', c);
        return active ? 'Enabled — serving to publishers.' : 'Disabled — pulled from rotation (stays deployed).';
      });
  }

  writeOff() {
    const c = this.campaign;
    const owed = this.report?.economics?.owed || 0;
    return this._confirmThen('Write off',
      `Write off this campaign's backlog of ${fmtPol(owed, 2)}? The delivery is kept as a record of unrealized payout — it still shows as earned — but it stops counting against the budget, so budget you add afterward serves forward instead of paying it down. This cannot be undone.`,
      async (step) => {
        step('signing');
        const auth = await factoryAuth();
        step('writing off the backlog through the factory');
        const w = await this.context.factory.writeOff(auth, campaignKey(c));
        return `Backlog written off: ${w.views || 0} views / ${w.clicks || 0} clicks kept as unrealized payout. Add budget to serve forward.`;
      });
  }
  settle() {
    const c = this.campaign;
    return this._confirmThen('Settle',
      "Settle now? Adnet flushes this campaign's accrued views and clicks on chain — dropping spam, confirming each publisher against the payment rule, and crediting publishers from the budget.",
      async (step) => {
        step('signing');
        const auth = await factoryAuth();
        step('settling on chain through the factory');
        const s = await this.context.factory.settle(auth, campaignKey(c));
        const paid = (s.settled?.views || 0) + (s.settled?.clicks || 0);
        return paid
          ? `Settled ${s.settled.batches} batch(es): ${s.settled.views} views / ${s.settled.clicks} clicks paid` + (s.denied ? `, ${s.denied} denied` : '') + (s.spam ? `, ${s.spam} spam` : '')
          : 'Nothing to settle' + (s.denied ? ` (${s.denied} denied)` : '') + (s.spam ? ` (${s.spam} spam)` : '');
      });
  }

  // Stake the amount the factory named at deploy.
  async fund() {
    const c = this.campaign;
    const wei = BigInt(c.fundingTargetWei);
    if (!(await this._treasuryCovers(wei))) return;
    return this._pay('Stake',
      `Stake ${fmtPol(weiToPol(wei))} from this identity's treasury into campaign contract ${shortAddr(c.contractAddress)}? This device signs; the identity pays the stake, the device pays the gas.`,
      'fund', wei, (step) => addBudget(this.context.ctx, c.contractAddress, wei, step));
  }

  async addBudget() {
    const c = this.campaign;
    // POL is the amount entered; the price is only for the USD gloss, so an
    // unavailable price no longer blocks the operation — it just drops the hint.
    const price = await polUsd();
    const input = await window.popup.prompt('Add budget — amount in POL', {
      placeholder: 'e.g. 25',
      ok: 'Continue',
      validate: (v) => (Number(v) > 0 ? null : 'Enter a positive POL amount'),
    });
    if (input == null) return;
    const wei = polToWei(Number(input));
    if (!(await this._treasuryCovers(wei))) return;
    const pol = weiToPol(wei);
    const gloss = fmtUsd(pol, price);
    return this._pay('Add budget',
      `Add ${fmtPol(pol, 3)}${gloss ? ` (${gloss})` : ''} from this identity's treasury to ${esc(c.name)}? This device signs; the identity pays, the device pays the gas.`,
      'budget', wei, (step) => addBudget(this.context.ctx, c.contractAddress, wei, step), price ? { usd: pol * price } : {});
  }

  withdraw() {
    const c = this.campaign;
    return this._pay('Withdraw',
      'Withdraw the unspent budget back to this identity and retire the campaign? It is paused on chain and the remaining balance returns to the treasury.',
      'withdraw', 0n, (step) => withdrawBudget(this.context.ctx, c.contractAddress, step));
  }

  async _confirmThen(label, question, fn) {
    if (!(await window.toast.prompt(question, { ok: label, cancel: 'Cancel' }))) return;
    return this._run(label, fn);
  }

  // Sign and send a treasury payment; once the chain shows it, keep it on the
  // record with its hash.
  _pay(label, question, kind, wei, send, extra = {}) {
    const c = this.campaign;
    return this._confirmThen(label, question, async (step) => {
      const txHash = await send(step);
      const payment = { kind, txHash, amountWei: wei.toString(), ...extra, confirmed: true, by: await signerAddress(), at: new Date().toISOString() };
      c.payments = [...(c.payments || []), payment];
      if (kind === 'fund') c.fundedTxHash = txHash;
      if (kind === 'budget' && extra.usd) c.budget = (Number(c.budget) || 0) + extra.usd;   // display; the contract is the truth
      if (kind === 'withdraw') { c.active = false; c.retired = true; }
      await this.context.records.put('campaign', c);
      const x = await explorer();
      return `${label} confirmed — transaction <a href="${x.tx(txHash)}" target="_blank" rel="noopener" class="mono">${shortAddr(txHash)}</a>.`;
    });
  }

  // A payment the treasury cannot cover is refused before anyone is asked to sign.
  async _treasuryCovers(wei) {
    try {
      const t = await treasury(this.context.ctx);
      if (t.wei >= wei) return true;
      window.toast?.error(`Insufficient funds: the identity treasury holds ${fmtPol(t.pol, 3)}, this needs ${fmtPol(weiToPol(wei), 3)}. Fund the identity, then retry.`);
    } catch (e) {
      window.toast?.error('Could not read the treasury: ' + esc(e.message));
    }
    return false;
  }

  // ── the banner ───────────────────────────────────────────────────────────

  // `html` for 'done' is ours (it may carry a link); everything else is escaped.
  _banner(state, text) {
    if (!this.opSlot) return;
    this.opSlot.innerHTML = '';
    const b = document.createElement('div');
    b.className = `op-banner ${state}`;
    if (state === 'running') b.innerHTML = `<span class="op-spinner"></span><span class="op-text">${esc(text)}</span>`;
    else if (state === 'done') b.innerHTML = `<span class="op-icon">✓</span><span class="op-text">${text}</span>`;
    else b.innerHTML = `<span class="op-icon">✕</span><span class="op-text">${esc(text)}</span>`;
    if (state !== 'running') {
      const x = document.createElement('button');
      x.className = 'op-dismiss';
      x.title = 'Dismiss';
      x.textContent = '×';
      x.addEventListener('click', () => this._renderStanding());
      b.append(x);
    }
    this.opSlot.append(b);
    // What is still owed stays in view under the outcome.
    if (state !== 'running') this._renderStanding({ clear: false });
    b.scrollIntoView?.({ block: 'nearest' });
  }

  announceNow() {
    const c = this.campaign;
    return this._run('Announce', async (step) => {
      step('telling scan about the campaign contract');
      await announce(c.contractAddress);
      c.announcedAt = new Date().toISOString();
      await this.context.records.put('campaign', c);
      return 'Announced to scan — it now reads this campaign from the chain.';
    });
  }

  // What stays in view between acts: an unfinished deploy, a stake still owed, or
  // a campaign scan has not been told about.
  _renderStanding({ clear = true } = {}) {
    if (!this.opSlot) return;
    if (clear) this.opSlot.innerHTML = '';
    const c = this.campaign;
    if (c.deploying && !c.contractAddress) {
      const b = document.createElement('div');
      b.className = 'op-banner error';
      b.innerHTML = `<span class="op-text">A deploy started ${esc(new Date(c.deploying.at).toLocaleString())} did not finish, and the factory has no campaign by this name for this identity. Deploy again when ready.</span>`;
      this.opSlot.append(b);
    }
    if (this._unfunded()) {
      const amount = fmtPol(weiToPol(c.fundingTargetWei));
      const b = document.createElement('div');
      b.className = 'op-banner pending';
      b.innerHTML = `<span class="op-text">Deployed, not yet staked. The contract serves once its budget of <strong>${amount}</strong> is staked from this identity's treasury.</span>`;
      if (this.context.canEdit && this.payer) {
        const btn = document.createElement('button');
        btn.className = 'adnet-btn';
        btn.textContent = `Stake ${amount}`;
        btn.addEventListener('click', () => this.fund());
        b.append(btn);
      } else {
        b.insertAdjacentHTML('beforeend', '<span class="op-when">A device of the advertiser identity stakes it.</span>');
      }
      this.opSlot.append(b);
    }
    if (c.contractAddress && !c.announcedAt && !c.retired && this.context.canEdit) {
      const b = document.createElement('div');
      b.className = 'op-banner pending';
      b.innerHTML = '<span class="op-text">Scan has not been told about this campaign, so it is not in the index.</span>';
      const btn = document.createElement('button');
      btn.className = 'adnet-btn';
      btn.textContent = 'Announce to scan';
      btn.addEventListener('click', () => this.announceNow());
      b.append(btn);
      this.opSlot.append(b);
    }
  }

  // Copy this campaign into a fresh draft — the analyst's revise primitive: reuse the
  // creatives, headlines, links and settings, change what you need, deploy anew. Nothing
  // of the contract/deploy comes along; a deployed campaign is immutable, so "revise" is
  // Withdraw the old + Copy + Deploy. The new draft opens in the editor to be named
  // (names are permanent) and deployed.
  copy() {
    const c = this.campaign;
    this.context.copyFrom = {
      name: c.name,
      status: c.status || 'ACTIVE',
      budget: c.budget ?? 0,
      pacing: c.pacing ?? null,
      settlementRule: c.settlementRule || 'open',
      attributes: { ...(c.attributes || {}) },
      images: [...(c.images || [])],
      headlines: [...(c.headlines || [])],
      links: [...(c.links || [])],
    };
    this.context.go('campaigns/new');
  }

  async remove() {
    const c = this.campaign;
    const deployedNote = c.contractAddress ? ' Its contract stays on chain; only this record goes.' : '';
    if (!(await window.toast.prompt(`Delete campaign "${esc(c.name)}"?${deployedNote}`, { ok: 'Delete', cancel: 'Cancel' }))) return;
    try {
      await this.context.records.remove('campaign', this.id);
      window.toast?.success('Deleted');
      this.context.go('campaigns');
    } catch (e) { window.toast?.error('Delete failed: ' + esc(e.message)); }
  }

  teardown() {
    this._reportSub?.();
    this._reportSub = null;
    for (const comp of this.components) comp.teardown?.();
  }
}
