const express = require('express');
const crypto = require('crypto');
const db = require('../db');

const router = express.Router();

function makeCorrelationId(prefix = 'API') {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

/**
 * Live NIC e-Way Bill Verification Endpoint
 * Simulates GSTN / NIC e-Way Bill v1.03 API semantics with verifiable HTTP status & clearance token.
 */
router.post('/nic-ewaybill/verify', (req, res) => {
  const correlationId = req.headers['x-correlation-id'] || makeCorrelationId('NIC');
  const rawNo = String(req.body?.eway_bill_number || '').trim();

  if (!rawNo) {
    return res.status(400).json({
      status: 'INVALID_REQUEST',
      correlationId,
      error: 'eway_bill_number is required'
    });
  }

  const record = db.lookupEwayBill(rawNo);
  if (!record) {
    return res.status(404).json({
      status: 'NOT_FOUND',
      correlationId,
      eway_bill_number: rawNo,
      nic_code: 'EWB_204_NOT_IN_MANIFEST',
      message: `e-Way Bill ${rawNo} was not found in active NIC manifest.`
    });
  }

  const clearanceToken = 'NIC-CLR-' + crypto.createHash('sha256').update(`${record.eway_bill_no}:${correlationId}`).digest('hex').slice(0, 10).toUpperCase();

  return res.status(200).json({
    status: 'VERIFIED_ACTIVE',
    correlationId,
    eway_bill_number: record.eway_bill_no,
    truck_id: record.truck_id,
    origin: record.origin,
    destination: record.destination,
    cargo_type: record.cargo_type,
    valid_until: record.valid_until,
    clearance_token: clearanceToken,
    verified_at: new Date().toISOString()
  });
});

/**
 * Live Warehouse TMS Dock Slot Mutation Endpoint
 */
router.post('/tms/dock-slots', (req, res) => {
  const correlationId = req.headers['x-correlation-id'] || makeCorrelationId('TMS');
  const requestedBay = String(req.body?.gate_number || '').trim();
  const reason = String(req.body?.reason || 'Guard instructed / bay chiller reallocation').trim();

  if (!requestedBay) {
    return res.status(400).json({
      status: 'INVALID_REQUEST',
      correlationId,
      error: 'gate_number is required'
    });
  }

  const formattedBay = /gate/i.test(requestedBay) ? requestedBay : `Gate 2 - ${requestedBay}`;
  const gatePass = 'GP-' + Math.floor(1000 + Math.random() * 9000);

  return res.status(200).json({
    status: 'SLOT_MUTATED',
    correlationId,
    assigned_bay: formattedBay,
    reason,
    e_gate_pass_code: gatePass,
    dock_supervisor_alerted: true,
    updated_at: new Date().toISOString()
  });
});

/**
 * Live Cold-Chain Reefer Excursion & Pharma QA Endpoint
 */
router.post('/tms/excursions', (req, res) => {
  const correlationId = req.headers['x-correlation-id'] || makeCorrelationId('QA');
  const temp = Number(req.body?.current_temp);
  const status = String(req.body?.status || 'WARNING_EXCURSION');

  if (!Number.isFinite(temp)) {
    return res.status(400).json({
      status: 'INVALID_REQUEST',
      correlationId,
      error: 'Valid numeric current_temp is required'
    });
  }

  const ticketId = 'CC-EXC-' + Math.floor(10000 + Math.random() * 90000);

  return res.status(201).json({
    status: 'EXCURSION_LOGGED',
    correlationId,
    ticket_id: ticketId,
    recorded_temp: temp,
    severity: status,
    pharma_qa_notified: true,
    logged_at: new Date().toISOString()
  });
});

/**
 * Live TMS Demurrage & Detention Billing Ledger Endpoint
 * Strictly requires non-empty driver_confirmation_phrase to enforce spoken confirmation.
 */
router.post('/tms/demurrage-claims', (req, res) => {
  const correlationId = req.headers['x-correlation-id'] || makeCorrelationId('DEM');
  const { claim_id, warehouse_name, detention_hours, rate_per_hour, total_claim_inr, driver_confirmation_phrase } = req.body || {};

  if (!driver_confirmation_phrase || !String(driver_confirmation_phrase).trim()) {
    return res.status(422).json({
      status: 'SPOKEN_CONFIRMATION_REQUIRED',
      correlationId,
      error: 'Cannot lock demurrage claim in TMS ledger without driver_confirmation_phrase.'
    });
  }

  return res.status(201).json({
    status: 'CLAIM_LOCKED_IN_TMS',
    correlationId,
    claim_id,
    warehouse_name,
    detention_hours,
    rate_per_hour,
    total_claim_inr,
    driver_confirmation_phrase,
    billing_ledger_ref: 'LEDGER-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
    locked_at: new Date().toISOString()
  });
});

/**
 * Live WhatsApp Business Cloud POD Dispatch Endpoint
 */
router.post('/whatsapp/dispatch', (req, res) => {
  const correlationId = req.headers['x-correlation-id'] || makeCorrelationId('WA');
  const { card_id, summary, language, urgency } = req.body || {};

  return res.status(200).json({
    status: 'DISPATCHED',
    correlationId,
    wamid: `wamid.${crypto.randomBytes(8).toString('hex')}`,
    card_id,
    language,
    urgency,
    summary_preview: String(summary || '').slice(0, 120),
    dispatched_at: new Date().toISOString()
  });
});

/**
 * Inspect recent live HTTP API integration traces
 */
router.get('/traces', (req, res) => {
  const state = db.getState();
  res.json({
    count: state.apiTraces.length,
    traces: state.apiTraces
  });
});

module.exports = router;
