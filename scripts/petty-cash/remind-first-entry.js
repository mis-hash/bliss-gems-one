/* Reminds a specific Doer (by name) over WhatsApp, every ~10 minutes, to make Petty Cash's
   very first ledger entry (the Opening Balance) - stops sending the moment pc_ledger has
   ANY document, since that means Petty Cash has been rolled out and this reminder's job is
   done. Runs on a GitHub Actions schedule, not a Cloud Function - see scripts/orders-live
   for why (Firebase Spark/free plan, no Blaze - Cloud Functions get no outbound internet
   access on Spark at all). Uses @google-cloud/firestore, not firebase-admin, for the same
   Workload Identity Federation credential reason documented in scripts/orders-live.

   REMIND_TARGET_NAME picks who gets the message, matched case-insensitively against
   universal_users' name field - set via the workflow's env, not hardcoded here, so this
   can be reused for a different rollout later without editing code. */
const REMIND_MESSAGE = `🔴 *DELAY ALERT — Petty Cash*

*Amit Yogi ji, Petty Cash rollout ke liye aapka Opening Balance entry abhi tak pending hai — ye delay ho raha hai.*

*Kripya AAJ hi Opening Balance entry ko Accept kar lein Petty Cash app mein.*

*Koi issue ho to turant MIS team (Praveen) ko batayein.*

*By Hitesh Dusad*`;

function normalizePhone(p) {
  p = String(p || '').replace(/\D/g, '');
  if (p.length === 11 && p[0] === '0') p = p.slice(1);
  if (p.length === 10) p = '91' + p;
  return p;
}

async function sendWA(phone, message) {
  const id = String(process.env.GREEN_API_INSTANCE_ID || '').trim();
  const token = String(process.env.GREEN_API_TOKEN || '').trim();
  const base = 'https://api.green-api.com';
  if (!id || !token) throw new Error('GREEN_API_INSTANCE_ID/GREEN_API_TOKEN env vars are required');
  const p = normalizePhone(phone);
  if (p.length < 11) throw new Error('Target phone number looks invalid after normalizing: ' + phone);
  const resp = await fetch(`${base}/waInstance${encodeURIComponent(id)}/sendMessage/${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({chatId: p + '@c.us', message}),
  });
  if (!resp.ok) throw new Error('GREEN-API send failed: HTTP ' + resp.status);
}

async function main() {
  const targetName = String(process.env.REMIND_TARGET_NAME || '').trim().toLowerCase();
  if (!targetName) throw new Error('REMIND_TARGET_NAME env var is required');

  const {Firestore} = require('@google-cloud/firestore');
  const db = new Firestore({projectId: process.env.FIREBASE_PROJECT_ID});

  const ledgerSnap = await db.collection('pc_ledger').limit(1).get();
  if (!ledgerSnap.empty) {
    console.log('pc_ledger already has at least one entry - Petty Cash is rolled out, nothing to send.');
    return;
  }

  const usersSnap = await db.collection('universal_users').get();
  const match = usersSnap.docs.map(d => d.data()).find(u => String(u.name || '').trim().toLowerCase() === targetName);
  if (!match) throw new Error('No universal_users doc found with name matching "' + targetName + '"');
  if (!match.phone) throw new Error('Matched user "' + targetName + '" has no phone number on file');

  await sendWA(match.phone, REMIND_MESSAGE);
  console.log('Reminder sent to ' + match.name + ' (pc_ledger still empty).');
}

main().catch(e => { console.error('remind-first-entry failed:', e); process.exit(1); });
