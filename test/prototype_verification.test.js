const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Use an isolated temporary SQLite directory for tests
const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chalaaksaathi-test-'));
process.env.DATA_DIR = tempDataDir;
process.env.PORT = '0';

const { server } = require('../server');
const db = require('../db');
const { executeTool } = require('../tmsService');

let baseUrl = '';

test.before(async () => {
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      process.env.PORT = String(addr.port);
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('1. Health & live integration config endpoints respond cleanly', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.status, 'ok');
  assert.equal(data.sqlite, true);
  assert.ok(data.integrations);
});

test('2. Acoustic validation proves >= 85 dB SPL & spectral profile on calibration WAV', async () => {
  const wavPath = path.join(__dirname, '..', 'public', 'audio', 'sonipat_yard_87db_calibration.wav');
  const wavBase64 = fs.readFileSync(wavPath).toString('base64');

  const res = await fetch(`${baseUrl}/api/acoustic/validate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sourceName: 'Sonipat Yard 87 dB Calibration WAV',
      sourceType: 'REAL_YARD_RECORDING',
      wavBase64,
      compareWithSimMetrics: {
        estimatedSplDb: 87.2,
        lowBandRatio: 0.42,
        crestFactorDb: 9.8,
        passed85Db: true
      }
    })
  });

  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.metrics.passed85Db, true);
  assert.ok(body.metrics.estimatedSplDb >= 85.0, `Expected >= 85 dB SPL, got ${body.metrics.estimatedSplDb}`);
  assert.ok(body.metrics.lowBandRatio > 0.2, 'Expected significant diesel low-frequency band energy');
  assert.ok(body.comparison.bothAbove85Db);
});

test('3. Live HTTP REST API calls succeed for NIC e-Way Bill, TMS Dock Slot, and Excursion', async () => {
  db.resetState();

  const ewb = await executeTool('verify_eway_bill', { eway_bill_number: '408' });
  assert.equal(ewb.status, 'VERIFIED');
  assert.equal(ewb.api_http_status, 200);
  assert.ok(ewb.clearance_token.startsWith('NIC-CLR-'));

  const dock = await executeTool('update_tms_dock_slot', {
    gate_number: 'Gate 2 - Bay 4',
    reason: 'Bay 2 chiller breakdown'
  });
  assert.equal(dock.status, 'SUCCESS');
  assert.equal(dock.api_http_status, 200);
  assert.equal(dock.new_bay, 'Gate 2 - Bay 4');

  const exc = await executeTool('log_reefer_temperature_excursion', {
    current_temp: 5.4,
    status: 'CRITICAL_EXCURSION'
  });
  assert.equal(exc.status, 'LOGGED_CRITICAL');
  assert.equal(exc.api_http_status, 201);

  const state = db.getState();
  assert.equal(state.ewayBillStatus, 'VERIFIED_ACTIVE');
  assert.equal(state.allocatedBay, 'Gate 2 - Bay 4');
  assert.ok(state.apiTraces.length >= 3);
});

test('4. Spoken confirmation guard strictly blocks unconfirmed demurrage claims until confirmed verbally', async () => {
  db.resetState();

  // Attempt to confirm without staging first -> MUST fail
  const prematurelyConfirmed = await executeTool('confirm_detention_demurrage_claim', {
    driver_confirmation_phrase: 'Haanji lock karo'
  });
  assert.equal(prematurelyConfirmed.status, 'NO_STAGED_CLAIM');
  assert.equal(prematurelyConfirmed.locked, false);
  assert.equal(db.getState().totalClaimAmount, 0);

  // Direct TMS HTTP API without confirmation phrase -> MUST return 422
  const unconfirmedHttp = await fetch(`${baseUrl}/api/integrations/tms/demurrage-claims`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ claim_id: 'DEM-9999', total_claim_inr: 4400 })
  });
  assert.equal(unconfirmedHttp.status, 422);

  // Step 1: Stage claim -> MUST NOT lock totalClaimAmount yet
  const staged = await executeTool('stage_detention_demurrage_claim', {
    warehouse_name: 'Sonipat Cold Hub',
    detention_hours: 2.0
  });
  assert.equal(staged.status, 'AWAITING_SPOKEN_CONFIRMATION');
  assert.equal(staged.locked, false);
  assert.equal(staged.total_claim_inr, 4400);
  assert.equal(db.getState().totalClaimAmount, 0);
  assert.ok(db.getState().pendingDemurrageClaim);

  // Refusal phrase -> MUST block lock
  const refused = await executeTool('confirm_detention_demurrage_claim', {
    claim_id: staged.claim_id,
    driver_confirmation_phrase: 'Nahi abhi mat karo'
  });
  assert.equal(refused.status, 'CONFIRMATION_REJECTED');
  assert.equal(refused.locked, false);
  assert.equal(db.getState().totalClaimAmount, 0);

  // Step 2: Affirmative spoken confirmation -> LOCKS & calls live TMS HTTP API
  const confirmed = await executeTool('confirm_detention_demurrage_claim', {
    claim_id: staged.claim_id,
    driver_confirmation_phrase: 'Haanji, 4400 rupaye ka claim lock karo'
  });
  assert.equal(confirmed.status, 'DEMURRAGE_CLAIM_LOCKED');
  assert.equal(confirmed.locked, true);
  assert.equal(confirmed.api_http_status, 201);
  assert.equal(db.getState().totalClaimAmount, 4400);
  assert.equal(db.getState().pendingDemurrageClaim, null);
});
