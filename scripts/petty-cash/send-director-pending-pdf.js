/* Every Monday 10am IST, sends each of the 3 Directors (Hitesh Dusad/Nitesh Dusad/Ankur
   Khandelwal) their own Petty Cash "Hisaab PDF" (pending-amount statement) over WhatsApp -
   but ONLY if that Director actually has a pending balance right now. Mirrors exactly what
   the "📤 Send via WhatsApp" button already does inside public/petty-cash/index.html
   (directorBalance()/directorPendingEntries()/buildDirectorHisaabPdfHtml()) - kept in sync
   by hand, since there is no shared module between the browser app and this script (same
   pattern as every other script in this folder).

   Runs on GitHub Actions, not a Cloud Function - this project stays on Firebase Spark/free
   (no Blaze), and Cloud Functions get zero outbound internet access on Spark regardless of
   secrets (see CLAUDE.md). Uses @google-cloud/firestore, never firebase-admin - firebase-
   admin's own credential loader rejects the Workload Identity Federation "external_account"
   JSON that google-github-actions/auth@v2 writes (FirebaseAppError: Invalid contents in the
   credentials file), a confirmed real bug - same fix as scripts/orders-live and
   scripts/petty-cash/remind-first-entry.js.

   Unlike the client app (which drives html2canvas+jsPDF in a real browser, a workaround for
   a specific html2pdf.js convenience-chain bug - see CLAUDE.md), this script renders the
   exact same HTML with a headless Chromium (Playwright) and uses its native page.pdf() -
   no canvas-sampling guard needed here, since this is a real browser engine producing a
   real PDF directly, not a canvas screenshot glued into one.

   GREEN-API credentials are read from Firestore app_config/greenapi - the SAME doc the live
   app itself reads (public/petty-cash/index.html loads `api` from there) - not separate
   GitHub secrets, so this doesn't depend on GREEN_API_INSTANCE_ID/GREEN_API_TOKEN ever being
   set (those are a different, still-unconfirmed secret pair used only by
   remind-first-entry.js). Director phone numbers come from pc_settings/directorPhones,
   again the same doc the app itself uses. */
const { chromium } = require('playwright');

const PC_DIRECTOR_NAMES = ['Hitesh Dusad', 'Nitesh Dusad', 'Ankur Khandelwal'];

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }
function fmtAmt(n) { return '₹' + Number(n || 0).toLocaleString('en-IN'); }
function fmtDirPdfDateTime(atIso) {
  const d = new Date(atIso);
  if (isNaN(d)) return '-';
  return d.toLocaleDateString('en-IN', {day: '2-digit', month: 'short'}) + ', ' + d.toLocaleTimeString('en-IN', {hour: 'numeric', minute: '2-digit', hour12: true});
}
function dirHisaabRefNo(name, now) {
  const initials = String(name || '').split(/\s+/).filter(Boolean).map(w => w[0]).join('').toUpperCase();
  const ymd = now.toISOString().slice(0, 10).replace(/-/g, '');
  return 'PC-' + initials + '-' + ymd;
}
function dirId(name) { return String(name || '').replace(/\W+/g, '_'); }

// Same FIFO-settle-oldest-first logic as directorPendingEntries() in the app - keeps the
// itemized list summing to exactly the same total as directorBalance().
function directorPendingEntries(spendEntries, paymentEntries) {
  const entries = spendEntries.slice().sort((a, b) => String(a.at || a.date).localeCompare(String(b.at || b.date)));
  let remainingPaid = paymentEntries.reduce((s, x) => s + (x.amount || 0), 0);
  const pending = [];
  for (const x of entries) {
    let amt = x.amount || 0;
    if (remainingPaid >= amt) { remainingPaid -= amt; continue; }
    if (remainingPaid > 0) { amt -= remainingPaid; remainingPaid = 0; }
    pending.push(Object.assign({}, x, {amount: amt}));
  }
  return pending;
}

// Exact copy of buildDirectorHisaabPdfHtml() from public/petty-cash/index.html - if that
// template ever changes, update this copy too.
function buildDirectorHisaabPdfHtml(name, entries, total, nameOfUserId) {
  const now = new Date();
  const rows = entries.map((x, i) => {
    const bg = i % 2 === 1 ? '#FAFCFE' : '#fff';
    return `<tr style="background:${bg}">
      <td style="padding:10px 16px;font-size:12.5px;border-bottom:1px solid #EEF2F5;color:#6E7D76;width:26px">${i + 1}</td>
      <td style="padding:10px 16px;font-size:12.5px;border-bottom:1px solid #EEF2F5">${esc(x.note || '(no note)')}</td>
      <td style="padding:10px 16px;font-size:12.5px;border-bottom:1px solid #EEF2F5">${esc(x.issueId ? nameOfUserId(x.by) : nameOfUserId(x.by) + ' (Direct)')}</td>
      <td style="padding:10px 16px;font-size:12.5px;border-bottom:1px solid #EEF2F5">${esc(fmtDirPdfDateTime(x.at || x.date))}</td>
      <td style="padding:10px 16px;font-size:12.5px;border-bottom:1px solid #EEF2F5;text-align:right;font-weight:700;font-variant-numeric:tabular-nums">${fmtAmt(x.amount)}</td>
    </tr>`;
  }).join('');
  return `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:20px;background:#fff">
  <div style="width:580px;background:#fff;border-radius:10px;overflow:hidden;font-family:Arial,sans-serif;color:#16241F;border:1px solid #E2E8EE">
    <div style="background:linear-gradient(135deg,#153C66,#2D6CB0 55%,#4A8FD6);color:#fff;padding:24px 26px;display:flex;gap:14px;align-items:center;position:relative">
      <div style="width:46px;height:46px;border-radius:10px;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.25);display:grid;place-items:center;font-size:22px;font-weight:900;flex:none">B</div>
      <div>
        <div style="font-size:10px;opacity:.85;text-transform:uppercase;letter-spacing:.07em;font-weight:700">Bliss Gems &amp; Minerals</div>
        <h1 style="font-size:21px;margin:3px 0 3px;font-weight:800">${esc(name)}</h1>
        <p style="font-size:12px;margin:0;opacity:.92">Petty Cash — Statement of Amount Due</p>
      </div>
      <div style="position:absolute;right:26px;top:24px;text-align:right;font-size:9.5px;opacity:.85">Ref No<b style="display:block;font-size:12px;font-weight:800;letter-spacing:.02em">${esc(dirHisaabRefNo(name, now))}</b></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;padding:16px 26px;border-bottom:1px solid #DCE6F0;background:#FAFCFE">
      <div><div style="font-size:9.5px;color:#6E7D76;text-transform:uppercase;font-weight:700;letter-spacing:.02em">Statement Date</div><div style="font-size:13px;font-weight:700;margin-top:2px">${esc(fmtDirPdfDateTime(now.toISOString()))}</div></div>
      <div><div style="font-size:9.5px;color:#6E7D76;text-transform:uppercase;font-weight:700;letter-spacing:.02em">Total Entries</div><div style="font-size:13px;font-weight:700;margin-top:2px">${entries.length}</div></div>
      <div><div style="font-size:9.5px;color:#6E7D76;text-transform:uppercase;font-weight:700;letter-spacing:.02em">Period Covered</div><div style="font-size:13px;font-weight:700;margin-top:2px">All-time (Overall)</div></div>
    </div>
    <div style="font-size:11.5px;font-weight:800;color:#6E7D76;text-transform:uppercase;letter-spacing:.04em;padding:18px 26px 6px;display:flex;align-items:center;gap:8px"><span>Amount Due</span><span style="flex:1;height:1px;background:#DCE6F0"></span></div>
    <div style="margin:0 26px 6px;background:#E8F1FC;border:1px solid #CFE0F3;border-radius:8px;padding:16px 18px;display:flex;justify-content:space-between;align-items:center">
      <div><div style="font-size:11px;font-weight:800;color:#1D5FA6;text-transform:uppercase;letter-spacing:.02em">Payable to Accounts</div><div style="font-size:10px;color:#6E7D76;margin-top:2px">Pending settlement</div></div>
      <span style="font-size:28px;font-weight:900;color:#1D5FA6">${fmtAmt(total)}</span>
    </div>
    <div style="font-size:11.5px;font-weight:800;color:#6E7D76;text-transform:uppercase;letter-spacing:.04em;padding:18px 26px 6px;display:flex;align-items:center;gap:8px"><span>Expense Detail</span><span style="flex:1;height:1px;background:#DCE6F0"></span></div>
    <table style="width:100%;border-collapse:collapse;margin:4px 0 0">
      <thead><tr>
        <th style="text-align:left;font-size:9.5px;text-transform:uppercase;color:#6E7D76;padding:8px 16px;border-bottom:1.5px solid #DCE6F0;font-weight:800;letter-spacing:.02em">#</th>
        <th style="text-align:left;font-size:9.5px;text-transform:uppercase;color:#6E7D76;padding:8px 16px;border-bottom:1.5px solid #DCE6F0;font-weight:800;letter-spacing:.02em">Expense</th>
        <th style="text-align:left;font-size:9.5px;text-transform:uppercase;color:#6E7D76;padding:8px 16px;border-bottom:1.5px solid #DCE6F0;font-weight:800;letter-spacing:.02em">Entered By</th>
        <th style="text-align:left;font-size:9.5px;text-transform:uppercase;color:#6E7D76;padding:8px 16px;border-bottom:1.5px solid #DCE6F0;font-weight:800;letter-spacing:.02em">Date &amp; Time</th>
        <th style="text-align:right;font-size:9.5px;text-transform:uppercase;color:#6E7D76;padding:8px 16px;border-bottom:1.5px solid #DCE6F0;font-weight:800;letter-spacing:.02em">Amount</th>
      </tr></thead>
      <tbody>${rows || '<tr><td colspan="5" style="padding:14px 16px;font-size:12.5px;color:#6E7D76">Koi pending entry nahi hai.</td></tr>'}${rows ? `<tr>
        <td colspan="4" style="padding:12px 16px 10px;text-align:right;font-weight:800;font-size:12.5px;border-top:2px solid #DCE6F0">Total Amount Due</td>
        <td style="padding:12px 16px 10px;text-align:right;font-weight:800;font-size:12.5px;border-top:2px solid #DCE6F0;font-variant-numeric:tabular-nums">${fmtAmt(total)}</td>
      </tr>` : ''}</tbody>
    </table>
    <div style="padding:16px 26px 20px;border-top:1px solid #DCE6F0">
      <div style="display:flex;justify-content:space-between;margin-bottom:16px;padding-top:6px">
        <div style="font-size:10px;color:#6E7D76"><div style="width:150px;border-bottom:1px solid #B9C4CD;height:28px"></div><b style="display:block;margin-top:4px;color:#16241F;font-size:11px">Accounts Department</b>Prepared by</div>
        <div style="font-size:10px;color:#6E7D76;text-align:right"><div style="width:150px;margin-left:auto;border-bottom:1px solid #B9C4CD;height:28px"></div><b style="display:block;margin-top:4px;color:#16241F;font-size:11px">${esc(name)}</b>Acknowledged by</div>
      </div>
      <div style="text-align:center;font-size:9.5px;color:#9AA6AC;line-height:1.5">Bliss Gems &amp; Minerals — Petty Cash App · This is a system-generated statement · Downloaded on ${esc(now.toLocaleDateString('en-IN', {day: '2-digit', month: 'short', year: 'numeric'}))}</div>
    </div>
  </div>
  </body></html>`;
}

function normalizePhone(p) {
  p = String(p || '').replace(/\D/g, '');
  if (p.length === 11 && p[0] === '0') p = p.slice(1);
  if (p.length === 10) p = '91' + p;
  return p;
}

// Respectful, informational-only wording confirmed with Praveen - addressed to the Director
// by name, on behalf of Accounts, with no instruction/command phrasing (Directors are not
// told what to do, only informed of the pending amount).
function buildCaptionMessage(name, total) {
  return `Mr. ${name},\n\nAttached is your Petty Cash statement. Total pending amount: ${fmtAmt(total)} (Petty Cash Due).\n\nRegards,\nAccounts Department`;
}

async function sendPdfFileWA(api, phone, pdfBuffer, fileName, caption) {
  const id = String(api.idInstance || '').trim();
  const token = String(api.apiToken || '').trim();
  const base = String(api.baseUrl || 'https://api.green-api.com').replace(/\/$/, '');
  if (!id || !token) throw new Error('GREEN-API idInstance/apiToken missing in app_config/greenapi');
  const p = normalizePhone(phone);
  if (p.length < 11) throw new Error('Phone number looks invalid after normalizing: ' + phone);
  const form = new FormData();
  form.append('chatId', p + '@c.us');
  form.append('file', new Blob([pdfBuffer], {type: 'application/pdf'}), fileName);
  form.append('fileName', fileName);
  if (caption) form.append('caption', caption);
  const resp = await fetch(`${base}/waInstance${encodeURIComponent(id)}/sendFileByUpload/${encodeURIComponent(token)}`, {
    method: 'POST',
    body: form,
  });
  if (!resp.ok) throw new Error('GREEN-API send failed: HTTP ' + resp.status);
}

async function renderPdf(browser, html) {
  const page = await browser.newPage();
  try {
    await page.setContent(html, {waitUntil: 'networkidle'});
    const box = await page.evaluate(() => {
      const el = document.body.firstElementChild;
      const r = el.getBoundingClientRect();
      return {w: Math.ceil(r.width), h: Math.ceil(r.height)};
    });
    const margin = 20;
    return await page.pdf({
      width: (box.w + margin * 2) + 'px',
      height: (box.h + margin * 2) + 'px',
      printBackground: true,
      margin: {top: margin + 'px', bottom: margin + 'px', left: margin + 'px', right: margin + 'px'},
    });
  } finally {
    await page.close();
  }
}

// Praveen's ask, Dec 2026: this weekly job should only start firing from 28 Dec 2026
// (the Monday after that) - skip any Monday run before then, even though the cron itself
// fires every Monday unconditionally (cron has no "start date" concept).
const EFFECTIVE_FROM_DATE = '2026-12-28';
async function main() {
  const todayIST = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (todayIST < EFFECTIVE_FROM_DATE) {
    console.log('Skipping - this job only starts from ' + EFFECTIVE_FROM_DATE + ' (today IST: ' + todayIST + ').');
    return;
  }
  const {Firestore} = require('@google-cloud/firestore');
  const db = new Firestore({projectId: process.env.FIREBASE_PROJECT_ID});

  const [greenApiDoc, phonesDoc, usersSnap, spendsSnap, ledgerSnap] = await Promise.all([
    db.collection('app_config').doc('greenapi').get(),
    db.collection('pc_settings').doc('directorPhones').get(),
    db.collection('universal_users').get(),
    db.collection('pc_issue_spends').get(),
    db.collection('pc_ledger').get(),
  ]);

  if (!greenApiDoc.exists) { console.log('app_config/greenapi not set up yet - nothing to send.'); return; }
  const api = greenApiDoc.data() || {};
  const phones = phonesDoc.exists ? (phonesDoc.data() || {}) : {};

  const usersById = {};
  usersSnap.docs.forEach(d => { usersById[d.id] = d.data(); });
  const nameOfUserId = id => (usersById[id] && usersById[id].name) || id || '-';

  const allSpends = spendsSnap.docs.map(d => d.data()).filter(x => !x.deletedAt);
  const allPayments = ledgerSnap.docs.map(d => d.data()).filter(x => !x.deletedAt && x.type === 'in' && x.source === 'director_payment');

  const browser = await chromium.launch();
  try {
    for (const name of PC_DIRECTOR_NAMES) {
      const spendEntries = allSpends.filter(s => s.directorName === name);
      const paymentEntries = allPayments.filter(x => x.directorPayment === name);
      const total = spendEntries.reduce((s, x) => s + (x.amount || 0), 0) - paymentEntries.reduce((s, x) => s + (x.amount || 0), 0);
      if (total <= 0) { console.log(name + ': no pending amount, skipping.'); continue; }

      const phone = phones[dirId(name)];
      if (!phone) { console.log(name + ': pending ' + total + ' but no phone number set in pc_settings/directorPhones - skipping.'); continue; }

      const entries = directorPendingEntries(spendEntries, paymentEntries);
      const html = buildDirectorHisaabPdfHtml(name, entries, total, nameOfUserId);
      const pdfBuffer = await renderPdf(browser, html);
      await sendPdfFileWA(api, phone, pdfBuffer, 'Petty Cash - Hisaab Due - ' + name + '.pdf', buildCaptionMessage(name, total));
      console.log(name + ': pending ' + total + ', Hisaab PDF sent on WhatsApp.');
    }
  } finally {
    await browser.close();
  }
}

main().catch(e => { console.error('send-director-pending-pdf failed:', e); process.exit(1); });
