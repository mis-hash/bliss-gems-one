/* Tiny, MIDAP-independent connectivity check: confirms the GitHub Actions service account
   (GCP_SERVICE_ACCOUNT) actually has Firestore write permission, without needing
   MIDAP_LICENSE_KEY at all. Writes a harmless doc, then deletes it. Run this whenever you
   add/change an IAM role and want to confirm it before waiting on the MIDAP secret too.

   Uses @google-cloud/firestore directly, NOT firebase-admin - firebase-admin's own
   applicationDefault() credential loader rejects the Workload Identity Federation
   "external_account" JSON that google-github-actions/auth@v2 writes to
   GOOGLE_APPLICATION_CREDENTIALS ("Invalid contents in the credentials file"), even though
   it's valid. @google-cloud/firestore uses google-auth-library directly, which does
   support that format. */
async function main() {
  const {Firestore} = require('@google-cloud/firestore');
  const db = new Firestore({projectId: process.env.FIREBASE_PROJECT_ID});
  const ref = db.collection('orders_live').doc('_healthcheck');
  await ref.set({checkedAt: new Date().toISOString()});
  await ref.delete();
  console.log('Firestore write/delete succeeded - the service account has write access.');
}
main().catch(e => { console.error('Firestore healthcheck failed:', e); process.exit(1); });
