/* Read-only diagnostic: dumps full pc_ledger entries matching the given Slip Number(s) (and
   their pc_issue_spends), so a real production situation can be inspected from a GitHub Actions
   log without needing interactive Firestore access (this session has no gcloud credentials of
   its own - the GCP_WORKLOAD_IDENTITY_PROVIDER/GCP_SERVICE_ACCOUNT secrets used by every other
   script in this folder only exist inside an Actions run). Takes no action, writes nothing. */

const SLIP_NUMBERS = (process.env.SLIP_NUMBERS || '').split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n));

async function main() {
  if (!SLIP_NUMBERS.length) { console.log('No SLIP_NUMBERS given - nothing to check.'); return; }
  const {Firestore} = require('@google-cloud/firestore');
  const db = new Firestore({projectId: process.env.FIREBASE_PROJECT_ID});

  const [ledgerSnap, spendsSnap, usersSnap] = await Promise.all([
    db.collection('pc_ledger').get(),
    db.collection('pc_issue_spends').get(),
    db.collection('universal_users').get(),
  ]);
  const usersById = {};
  usersSnap.docs.forEach(d => { usersById[d.id] = d.data(); });
  const nameOf = id => (usersById[id] && usersById[id].name) || id || '-';

  for (const slipNo of SLIP_NUMBERS) {
    const doc = ledgerSnap.docs.find(d => d.data().slipNo === slipNo);
    console.log('\n========== Slip #' + String(slipNo).padStart(3, '0') + ' ==========');
    if (!doc) { console.log('No ledger entry found with this slipNo.'); continue; }
    const x = doc.data();
    console.log('doc id:', doc.id);
    console.log(JSON.stringify(x, null, 2));
    const spends = spendsSnap.docs.filter(d => d.data().issueId === doc.id && !d.data().deletedAt).map(d => d.data());
    const spentTotal = spends.reduce((s, d) => s + (d.amount || 0), 0);
    console.log('person:', nameOf(x.personId), '| amount:', x.amount, '| spent total:', spentTotal, '| remaining:', (x.amount || 0) - spentTotal);
    console.log('spend entries (' + spends.length + '):');
    spends.forEach(s => console.log('  -', s.date, s.amount, s.note || '(no note)', 'by', nameOf(s.by)));
  }
}

main().catch(e => { console.error('diagnose-ledger failed:', e); process.exit(1); });
