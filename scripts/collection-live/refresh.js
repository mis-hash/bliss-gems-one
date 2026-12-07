/* Fetches MIDAP's "Delivery To Collection Flow Chart" data and writes one cached snapshot
   doc to Firestore (`collection_live/snapshot`) for public/collection-live/index.html to
   read. Same no-Blaze architecture as scripts/orders-live/refresh.js - see that file's own
   header for the full rationale (Spark/free plan, Cloud Functions get no outbound internet
   access regardless of secrets, so this runs as a plain GitHub Actions script instead).

   FIELD NAMES: unlike orders-live/refresh.js (which had to guess field names with no real
   MIDAP response to check against), this process's basic-form and per-step field references
   were confirmed directly from MIDAP's own form_field/process_step configuration via the
   MIDD_APP tool (Dec 2026) - Party_Code_, Broker_, Due_Date_, Handled_By, SP_Name, City,
   Total, Sale_slip_confirm_by, Slip_Date, Slip_No, Balance on the basic form, and a
   per-step "status" dropdown field on each of the 14 steps (Status_, PaymentStatus, Status3,
   Status4, Payment_Status6, Status_5, Status_6, TRANSFER_TO, PAYMENT_STATUS,
   PAYMENT_STATUS1, PAYMENT_STATUS2, PAYMENT_STATUS_3 - step 2 "Generate Invoice" and step 14
   "Payment Confirmation From Client" have no status field of their own). These are real
   field references, not guesses - but the actual JSON response shape MIDAP's REST API
   returns for fms_filter_data_fetch.php has still never been fetched live (no MIDAP license
   key was available while writing this), so pickField()'s defensive candidate-list pattern
   is kept anyway in case the API serializes a field under a slightly different key (trailing
   underscore dropped, case changed, etc.). Check the first real GitHub Actions run's logged
   sample row and adjust the candidate lists if real field names differ, rather than
   rewriting the shape - same as orders-live/refresh.js's own caveat. */

const MIDAP_BASE = 'https://blissgems.midap.in/api';
const COLLECTION_LIVE_PROCESS = 'Delivery To Collection Flow Chart';

// Final step - reaching here with status Completed is what "payment confirmed" means.
const FINAL_STEP_NAME = 'Payment Confirmation From Client';

function pickField(row, candidates) {
  for (const key of candidates) {
    if (row && row[key] !== undefined && row[key] !== null && row[key] !== '') return row[key];
  }
  return '';
}

async function callMidap(path, data) {
  const resp = await fetch(MIDAP_BASE + path, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({licenseKey: process.env.MIDAP_LICENSE_KEY, data}),
    signal: AbortSignal.timeout(20000),
  });
  const json = await resp.json();
  if (json.status !== 'success') throw new Error(json.message || 'MIDAP API error');
  return json;
}

async function fetchCollectionRows() {
  const json = await callMidap('/api_fms_data/fms_filter_data_fetch.php', {
    fms_name: COLLECTION_LIVE_PROCESS, doer_name: 'all', steps: 'all', field_name: '', field_value: '',
    status: 'all', department_name: 'all', start_date: '', end_date: '', pc: '',
  });
  return Array.isArray(json.data) ? json.data : [];
}

function buildCollectionSnapshot(rows) {
  const byRecord = new Map();
  for (const r of rows) {
    const recordId = String(pickField(r, ['record_reference', 'reference', 'unique_id']) || '').trim();
    if (!recordId) continue;
    if (!byRecord.has(recordId)) {
      byRecord.set(recordId, {
        recordId,
        slipNo: pickField(r, ['Slip_No', 'slip_no']) || recordId,
        party: pickField(r, ['Party_Code_', 'Party_Code', 'party_name']) || '-',
        broker: pickField(r, ['Broker_', 'Broker']) || '-',
        spName: pickField(r, ['SP_Name', 'sp_name']) || '-',
        city: pickField(r, ['City']) || '-',
        handledBy: pickField(r, ['Handled_By']) || '-',
        total: Number(pickField(r, ['Total']) || 0),
        balance: Number(pickField(r, ['Balance']) || 0),
        slipDate: String(pickField(r, ['Slip_Date']) || '').slice(0, 10),
        dueDate: String(pickField(r, ['Due_Date_', 'Due_Date']) || '').slice(0, 10),
        startedOn: String(pickField(r, ['record_started_on', 'started_on', 'created_on']) || '').slice(0, 10),
        status: pickField(r, ['record_status']) || 'Still going',
        currentStep: pickField(r, ['step_name']) || '-',
        steps: [],
      });
    }
    const record = byRecord.get(recordId);
    const stepName = pickField(r, ['step_name']) || '-';
    if (String(stepName).trim().toLowerCase() === 'dummy') continue;
    const step = {
      name: stepName,
      status: pickField(r, ['step_status']) || (pickField(r, ['delay']) ? 'Pending' : 'Completed'),
      dueOn: String(pickField(r, ['due_on', 'planned_date', 'due_date']) || '').slice(0, 10),
      completedOn: String(pickField(r, ['completed_on', 'actual_date', 'completed_date']) || '').slice(0, 10) || null,
    };
    record.steps.push(step);
  }
  return [...byRecord.values()];
}

async function main() {
  if (!process.env.MIDAP_LICENSE_KEY) throw new Error('MIDAP_LICENSE_KEY env var is required');
  // @google-cloud/firestore, not firebase-admin - see scripts/orders-live/healthcheck.js for
  // why (Workload Identity Federation credential format firebase-admin's own loader rejects).
  const {Firestore} = require('@google-cloud/firestore');
  const db = new Firestore({projectId: process.env.FIREBASE_PROJECT_ID});

  const rows = await fetchCollectionRows();
  if (rows.length) console.log('Sample raw row (check field names match pickField() candidates):', JSON.stringify(rows[0]));
  const records = buildCollectionSnapshot(rows);
  await db.collection('collection_live').doc('snapshot').set({records, finalStepName: FINAL_STEP_NAME, updatedAt: new Date().toISOString()});
  console.log('Wrote ' + records.length + ' records to collection_live/snapshot');
}

main().catch(e => { console.error('refresh-collection-live failed:', e); process.exit(1); });
