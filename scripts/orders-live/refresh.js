/* Fetches MIDAP's "Order To Delivery FMS 2" data and writes one cached snapshot doc to
   Firestore (`orders_live/snapshot`) for public/orders-live/index.html to read.

   WHY A PLAIN SCRIPT, NOT A CLOUD FUNCTION: Firebase Cloud Functions only get outbound
   internet access (needed to call MIDAP's API at all) on the Blaze (paid) plan - this
   project stays on Spark (free), per a standing decision (CLAUDE.md / Praveen, Dec 2026).
   Firestore itself needs no Blaze, so this script runs on an ordinary GitHub Actions
   runner (full internet access, no plan restriction) and writes straight to Firestore with
   a service account - see .github/workflows/refresh-orders-live.yml for the schedule.

   FIELD-MAPPING CAVEAT: the exact JSON shape MIDAP's REST API returns for
   fms_filter_data_fetch.php has not been confirmed against a real response - no MIDAP
   license key was available while writing this. The field names in pickField()'s
   candidate lists below are best-effort guesses at common MIDAP naming; check the first
   real GitHub Actions run's log (this script logs a sample raw row) and adjust the
   candidate lists if real field names differ, rather than rewriting the shape. */

const MIDAP_BASE = 'https://blissgems.midap.in/api';
const ORDERS_LIVE_PROCESS = 'Order To Delivery FMS 2';

function pickField(row, candidates) {
  for (const key of candidates) {
    if (row && row[key] !== undefined && row[key] !== null && row[key] !== '') return row[key];
  }
  return '';
}
function isDispatchStepName(name) {
  return /dispatch/i.test(String(name || ''));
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

async function fetchOrderToDeliveryRows() {
  const json = await callMidap('/api_fms_data/fms_filter_data_fetch.php', {
    fms_name: ORDERS_LIVE_PROCESS, doer_name: 'all', steps: 'all', field_name: '', field_value: '',
    status: 'all', department_name: 'all', start_date: '', end_date: '', pc: '',
  });
  return Array.isArray(json.data) ? json.data : [];
}

function buildOrdersSnapshot(rows) {
  const byOrder = new Map();
  for (const r of rows) {
    const orderNo = String(pickField(r, ['record_reference', 'order_number', 'order_no', 'reference', 'unique_id']) || '').trim();
    if (!orderNo) continue;
    if (!byOrder.has(orderNo)) {
      byOrder.set(orderNo, {
        orderNumber: orderNo,
        party: pickField(r, ['party_name', 'customer_name', 'client_name']) || '-',
        item: pickField(r, ['item_name', 'item']) || '-',
        qty: pickField(r, ['qty', 'quantity']) || '-',
        orderType: pickField(r, ['order_type']) || '-',
        shape: pickField(r, ['shape']) || '',
        size: pickField(r, ['size']) || '',
        quality: pickField(r, ['quality']) || '',
        startedOn: String(pickField(r, ['record_started_on', 'started_on', 'created_on']) || '').slice(0, 10),
        status: pickField(r, ['record_status']) || 'Still going',
        currentStep: pickField(r, ['step_name']) || '-',
        steps: [],
        dispatchStepIndex: -1,
      });
    }
    const order = byOrder.get(orderNo);
    const stepName = pickField(r, ['step_name']) || '-';
    if (String(stepName).trim().toLowerCase() === 'dummy') continue; // Dummy step excluded from every count, per the blueprint.
    const step = {
      name: stepName,
      status: pickField(r, ['step_status']) || (pickField(r, ['delay']) ? 'Pending' : 'Completed'),
      dueOn: String(pickField(r, ['due_on', 'planned_date', 'due_date']) || '').slice(0, 10),
      completedOn: String(pickField(r, ['completed_on', 'actual_date', 'completed_date']) || '').slice(0, 10) || null,
    };
    order.steps.push(step);
    if (order.dispatchStepIndex === -1 && isDispatchStepName(stepName)) order.dispatchStepIndex = order.steps.length - 1;
  }
  return [...byOrder.values()].map(o => {
    if (o.dispatchStepIndex === -1) o.dispatchStepIndex = Math.max(0, o.steps.length - 1);
    return o;
  });
}

async function main() {
  if (!process.env.MIDAP_LICENSE_KEY) throw new Error('MIDAP_LICENSE_KEY env var is required');
  // @google-cloud/firestore, not firebase-admin - see healthcheck.js for why (Workload
  // Identity Federation credential format firebase-admin's own loader rejects).
  const {Firestore} = require('@google-cloud/firestore');
  const db = new Firestore({projectId: process.env.FIREBASE_PROJECT_ID});

  const rows = await fetchOrderToDeliveryRows();
  if (rows.length) console.log('Sample raw row (check field names match pickField() candidates):', JSON.stringify(rows[0]));
  const orders = buildOrdersSnapshot(rows);
  await db.collection('orders_live').doc('snapshot').set({orders, updatedAt: new Date().toISOString()});
  console.log('Wrote ' + orders.length + ' orders to orders_live/snapshot');
}

main().catch(e => { console.error('refresh-orders-live failed:', e); process.exit(1); });
