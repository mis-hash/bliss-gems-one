/* Sends a WhatsApp "CRITICALLY DELAYED" alert to each Doer who has an overdue (3+ days
   pending verification) Cash Out issued to them in Petty Cash - one message per overdue
   ledger entry. Deliberately a stricter threshold (3+ days) than the app's own "Overdue"
   tab (isOverdueVerify() in public/petty-cash/index.html, 2+ days) - Praveen's ask, Dec
   2026: this WhatsApp alert should only fire once something is truly critically delayed,
   not the moment it first crosses the in-app Overdue badge.

   Confirmed with Praveen: goes ONLY to the Doer (no Accountant/Admin escalation - that is a
   separate, existing in-app Reports-page escalation and is left untouched), wording finalized
   after a few rounds of review.

   No business-hours gate (removed Dec 2026, real incident): the cron below asks for hourly
   runs, but GitHub Actions does not honor that for this repo - confirmed via actual run logs,
   it fires roughly once a day at an effectively random time, not every hour. With a 9am-9pm
   IST gate, most of those once-a-day firings landed outside the window and silently skipped,
   so reminders mostly never went out at all. Removing the gate means whenever GitHub actually
   runs this (whatever time that turns out to be), it sends - better than reliably skipping.

   Runs on GitHub Actions (no-Blaze pattern - this project stays on Firebase Spark/free, no
   Blaze, and Cloud Functions get no outbound internet access on Spark regardless of secrets -
   see CLAUDE.md and scripts/orders-live/refresh.js). Uses @google-cloud/firestore, never
   firebase-admin - firebase-admin's own credential loader rejects the Workload Identity
   Federation "external_account" JSON that google-github-actions/auth@v2 writes, a confirmed
   real bug - same fix as every other script in this folder.

   GREEN-API credentials come from Firestore app_config/greenapi - the same doc the live app
   itself reads - not a separate GitHub secret, same pattern as
   send-director-pending-pdf.js. */

const CRITICALLY_DELAYED_DAYS = 3; // stricter than the app's own 2-day isOverdueVerify() threshold

function daysPendingVerify(dateStr) {
  return Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000);
}
function fmtAmt(n) { return '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN'); }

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

// Final wording confirmed with Praveen over several rounds of review.
function buildMessage(name, remaining, days) {
  return `🔴 *CRITICALLY DELAYED — Petty Cash*\n\n${name} ji, aapka ${fmtAmt(remaining)} ka Petty Cash hisaab ${days} din se pending hai.\n\n*Turant hisaab/receipt submit karein.*\n\nBy Accounts`;
}

async function main() {
  const {Firestore} = require('@google-cloud/firestore');
  const db = new Firestore({projectId: process.env.FIREBASE_PROJECT_ID});

  const [greenApiDoc, usersSnap, ledgerSnap, spendsSnap] = await Promise.all([
    db.collection('app_config').doc('greenapi').get(),
    db.collection('universal_users').get(),
    db.collection('pc_ledger').get(),
    db.collection('pc_issue_spends').get(),
  ]);

  if (!greenApiDoc.exists) { console.log('app_config/greenapi not set up yet - nothing to send.'); return; }
  const api = greenApiDoc.data() || {};

  const usersById = {};
  usersSnap.docs.forEach(d => { usersById[d.id] = d.data(); });

  const allSpends = spendsSnap.docs.map(d => d.data()).filter(x => !x.deletedAt);
  function issueSpentTotal(issueId) {
    return allSpends.filter(s => s.issueId === issueId).reduce((s, x) => s + (x.amount || 0), 0);
  }

  const overdue = ledgerSnap.docs
    .map(d => ({id: d.id, ...d.data()}))
    .filter(x => x.type === 'out' && x.personId && !x.verified && !x.deletedAt)
    .map(x => ({...x, days: daysPendingVerify(x.date), remaining: (x.amount || 0) - issueSpentTotal(x.id)}))
    .filter(x => x.days >= CRITICALLY_DELAYED_DAYS);

  if (!overdue.length) { console.log('No overdue entries right now.'); return; }

  for (const entry of overdue) {
    // A Doer who has spent AT LEAST as much as was issued to them (remaining <= 0) has no
    // un-accounted cash left to submit a hisaab for - "submit your hisaab" would be wrong
    // and confusing here. This is instead an Accounts-side action (verify & settle, possibly
    // reimbursing the Doer for the excess) - out of scope for this Doer-only reminder, so it
    // is skipped rather than sent with misleading wording.
    if (entry.remaining <= 0) { console.log(entry.id + ': remaining is ' + fmtAmt(entry.remaining) + ' (Doer has spent >= issued amount) - needs Accounts verify/settle, not a Doer reminder - skipping.'); continue; }
    const user = usersById[entry.personId];
    if (!user || !user.phone) { console.log(entry.id + ': overdue but person has no phone on file - skipping.'); continue; }
    const message = buildMessage(user.name || entry.person || '-', entry.remaining, entry.days);
    await sendWA(api, user.phone, message);
    console.log(entry.id + ': reminder sent to ' + (user.name || entry.person) + ' (' + fmtAmt(entry.remaining) + ', ' + entry.days + ' din pending).');
  }
}

main().catch(e => { console.error('remind-overdue failed:', e); process.exit(1); });
