/* Tiny, MIDAP-independent connectivity check: confirms the GitHub Actions service account
   (GCP_SERVICE_ACCOUNT) actually has Firestore write permission for the collection_live
   collection, without needing MIDAP_LICENSE_KEY at all. Writes a harmless doc, then deletes
   it. Same pattern as scripts/orders-live/healthcheck.js. */
async function main() {
  const {Firestore} = require('@google-cloud/firestore');
  const db = new Firestore({projectId: process.env.FIREBASE_PROJECT_ID});
  const ref = db.collection('collection_live').doc('_healthcheck');
  await ref.set({checkedAt: new Date().toISOString()});
  await ref.delete();
  console.log('Firestore write/delete succeeded - the service account has write access.');
}
main().catch(e => { console.error('Firestore healthcheck failed:', e); process.exit(1); });
