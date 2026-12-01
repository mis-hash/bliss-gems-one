/* Tiny, MIDAP-independent connectivity check: confirms the GitHub Actions service account
   (GCP_SERVICE_ACCOUNT) actually has Firestore write permission, without needing
   MIDAP_LICENSE_KEY at all. Writes a harmless doc, then deletes it. Run this whenever you
   add/change an IAM role and want to confirm it before waiting on the MIDAP secret too. */
async function main() {
  const admin = require('firebase-admin');
  admin.initializeApp({projectId: process.env.FIREBASE_PROJECT_ID});
  const db = admin.firestore();
  const ref = db.collection('orders_live').doc('_healthcheck');
  await ref.set({checkedAt: new Date().toISOString()});
  await ref.delete();
  console.log('Firestore write/delete succeeded - the service account has write access.');
}
main().catch(e => { console.error('Firestore healthcheck failed:', e); process.exit(1); });
