/* Every day at 7pm IST, sends each of the 3 Directors (Hitesh Dusad/Nitesh Dusad/Ankur
   Khandelwal) ONE consolidated WhatsApp message listing every Director-tagged expense entry
   added to Petty Cash since the last time this ran - replaces the old real-time
   notifyDirectorSpend() that used to fire a separate WhatsApp per entry right from
   addIssueSpend() in public/petty-cash/index.html (a busy day could mean 10+ separate
   messages to the same Director). Praveen's explicit ask (2026-12-07): one single daily
   message instead of one per entry.

   "Un-sent" is tracked with a digestSentAt stamp written onto each pc_issue_spends doc once
   it has been included in a digest - NOT by date. A pure date-based ("today's entries only")
   approach would silently lose any entry added after this run fires each evening: tomorrow's
   run would only look at tomorrow's date and never see it. Tracking per-entry instead means
   anything added after tonight's run just rolls into tomorrow's digest automatically - a day
   late at most, never missed. This also makes a manual re-run same evening harmless/idempotent
   (already-stamped entries are simply skipped, no double-send).

   Runs on GitHub Actions, not a Cloud Function - this project stays on Firebase Spark/free
   (no Blaze), and Cloud Functions get zero outbound internet access on Spark regardless of
   secrets (see CLAUDE.md). Uses @google-cloud/firestore, never firebase-admin - firebase-
   admin's own credential loader rejects the Workload Identity Federation "external_account"
   JSON that google-github-actions/auth@v2 writes, a confirmed real bug - same fix as every
   other script in this folder.

   GREEN-API credentials come from Firestore app_config/greenapi, Director phone numbers from
   pc_settings/directorPhones - both the same docs the live app itself reads/writes. */

const PC_DIRECTOR_NAMES = ['Hitesh Dusad', 'Nitesh Dusad', 'Ankur Khandelwal'];

function dirId(name) { return String(name || '').replace(/\W+/g, '_'); }
function fmtAmt(n) { return '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN'); }
function todayDisplayDate() {
  return new Date().toLocaleDateString('en-IN', {day: '2-digit', month: 'short', year: 'numeric'});
}

function normalizePhone(p) {
  p = String(p || '').replace(/\D/g, '');
  if (p.length === 11 && p[0] === '0') p = p.slice(1);
  if (p.length === 10) p = '91' + p;
  return p;
}

async function sendWA(api, phone, message) {
  const id = String(api.idInstance || '').trim();
  const token = String(api.apiToken || '').trim();
  const base = String(api.baseUrl || 'https://api.green-api.com').replace(/\/$/, '');
  if (!id || !token) throw new Error('GREEN-API idInstance/apiToken missing in app_config/greenapi');
  const p = normalizePhone(phone);
  if (p.length < 11) throw new Error('Phone number looks invalid after normalizing: ' + phone);
  const resp = await fetch(`${base}/waInstance${encodeURIComponent(id)}/sendMessage/${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({chatId: p + '@c.us', message}),
  });
  if (!resp.ok) throw new Error('GREEN-API send failed: HTTP ' + resp.status);
}

// Format confirmed with Praveen before building: numbered list of every un-sent entry, a
// same-batch total, then the Director's overall running Total Pending (same number
// directorBalance() in the app itself shows - all-time spend minus all-time payments, not
// just this batch).
function buildDigestMessage(name, entries, batchTotal, totalPending, nameOfUserId) {
  const lines = entries.map((x, i) => `${i + 1}. ${fmtAmt(x.amount)} — ${x.note || '(no note)'} (by ${nameOfUserId(x.by)})`).join('\n');
  return `🔔 *Bliss Gems & Minerals — Petty Cash*\n\n${name}, aaj aapke naam par ${entries.length} expense entries hui hain:\n\n${lines}\n\n💰 *Aaj ka Total: ${fmtAmt(batchTotal)}*\n📅 ${todayDisplayDate()}\n\n*Total Pending: ${fmtAmt(totalPending)}*`;
}

async function main() {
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

  const allSpendDocs = spendsSnap.docs.filter(d => !d.data().deletedAt);
  const allPayments = ledgerSnap.docs.map(d => d.data()).filter(x => !x.deletedAt && x.type === 'in' && x.source === 'director_payment');

  for (const name of PC_DIRECTOR_NAMES) {
    const allSpendForDirector = allSpendDocs.filter(d => d.data().directorName === name);
    const unsentDocs = allSpendForDirector.filter(d => !d.data().digestSentAt);
    if (!unsentDocs.length) { console.log(name + ': no new Director-tagged expenses since the last digest - skipping.'); continue; }

    const phone = phones[dirId(name)];
    if (!phone) { console.log(name + ': ' + unsentDocs.length + ' new entries but no phone number set in pc_settings/directorPhones - skipping (will retry next run).'); continue; }

    const entries = unsentDocs.map(d => d.data()).sort((a, b) => String(a.at || a.date).localeCompare(String(b.at || b.date)));
    const batchTotal = entries.reduce((s, x) => s + (x.amount || 0), 0);
    const paymentEntries = allPayments.filter(x => x.directorPayment === name);
    const totalPending = allSpendForDirector.reduce((s, d) => s + (d.data().amount || 0), 0) - paymentEntries.reduce((s, x) => s + (x.amount || 0), 0);

    const message = buildDigestMessage(name, entries, batchTotal, totalPending, nameOfUserId);
    await sendWA(api, phone, message);

    const now = new Date().toISOString();
    await Promise.all(unsentDocs.map(d => d.ref.update({digestSentAt: now})));
    console.log(name + ': digest sent for ' + entries.length + ' entries (batch total ' + fmtAmt(batchTotal) + ', pending ' + fmtAmt(totalPending) + ').');
  }
}

main().catch(e => { console.error('director-spend-digest failed:', e); process.exit(1); });
