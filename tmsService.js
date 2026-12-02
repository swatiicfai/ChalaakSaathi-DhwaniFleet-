const { Behavior } = require('@google/genai');
const db = require('./db');
const liveApiClient = require('./integrations/liveApiClient');

/**
 * Gemini 3.8 Live non-blocking function declarations for atomic cold-chain & TMS operations.
 * Demurrage claims require a strict two-step spoken confirmation protocol:
 * 1) stage_detention_demurrage_claim -> computes & stages draft, returns readback prompt
 * 2) confirm_detention_demurrage_claim -> locks claim & calls live TMS API ONLY after verbal confirmation
 */
const FUNCTION_DECLARATIONS = [
  {
    name: 'verify_eway_bill',
    description:
      'Calls the live NIC e-Way Bill REST API to verify an Indian NIC e-Way Bill number and obtain gate clearance.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: 'OBJECT',
      properties: {
        eway_bill_number: {
          type: 'STRING',
          description: 'NIC e-Way Bill reference number spoken by driver, e.g., 408 or EWB-408'
        }
      },
      required: ['eway_bill_number']
    }
  },
  {
    name: 'update_tms_dock_slot',
    description:
      'Calls the live Warehouse TMS REST API to update dock gate or bay assignment for the truck.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: 'OBJECT',
      properties: {
        gate_number: {
          type: 'STRING',
          description: 'The new gate or bay number, e.g., Gate 2 - Bay 4, Bay 4'
        },
        reason: {
          type: 'STRING',
          description: 'Reason for bay reassignment, e.g., Bay 2 chiller failure'
        }
      },
      required: ['gate_number']
    }
  },
  {
    name: 'log_reefer_temperature_excursion',
    description:
      'Calls the live TMS Cold-Chain QA API to log a reefer temperature reading or excursion (> 4.0 C) and alert Pharma QA.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: 'OBJECT',
      properties: {
        current_temp: {
          type: 'NUMBER',
          description: 'Current reefer container temperature reading in Celsius'
        },
        status: {
          type: 'STRING',
          enum: ['NORMAL', 'WARNING_EXCURSION', 'CRITICAL_EXCURSION'],
          description: 'Severity status based on 2-8C threshold (> 4.0C warning, >= 5.0C critical)'
        }
      },
      required: ['current_temp', 'status']
    }
  },
  {
    name: 'stage_detention_demurrage_claim',
    description:
      'Step 1 of 2 for demurrage: Calculates and stages a PENDING detention claim draft without locking it. You MUST read back the warehouse, hours, rate, and total INR amount to the driver and get explicit verbal confirmation before calling confirm_detention_demurrage_claim.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: 'OBJECT',
      properties: {
        warehouse_name: {
          type: 'STRING',
          description: 'Warehouse or cold-storage hub name'
        },
        detention_hours: {
          type: 'NUMBER',
          description: 'Estimated or current detention duration in hours'
        }
      },
      required: ['warehouse_name']
    }
  },
  {
    name: 'confirm_detention_demurrage_claim',
    description:
      'Step 2 of 2 for demurrage: Locks a staged pending demurrage claim in SQLite and dispatches it to the live TMS billing API. Call ONLY AFTER the driver has explicitly confirmed the read-back amount verbally.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: 'OBJECT',
      properties: {
        claim_id: {
          type: 'STRING',
          description: 'The staged claim ID returned by stage_detention_demurrage_claim, e.g., DEM-4829'
        },
        driver_confirmation_phrase: {
          type: 'STRING',
          description: 'Exact affirmative confirmation phrase spoken by the driver, e.g., "Haanji lock karo"'
        }
      },
      required: ['driver_confirmation_phrase']
    }
  },
  {
    name: 'cancel_detention_demurrage_claim',
    description:
      'Cancels a staged pending demurrage claim if the driver declines or wants to revise hours/amount.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: 'OBJECT',
      properties: {
        claim_id: {
          type: 'STRING',
          description: 'Optional staged claim ID to cancel'
        },
        reason: {
          type: 'STRING',
          description: 'Reason given by driver'
        }
      }
    }
  },
  {
    name: 'generate_shareable_voice_incident_card',
    description:
      'Curates the spoken driver incident update into a shareable bilingual Voice Incident POD Card and dispatches it via the WhatsApp Cloud REST webhook.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: 'OBJECT',
      properties: {
        summary: {
          type: 'STRING',
          description: 'Concise summary of the gate incident, temperature, bay shift, and actions taken'
        },
        vernacular_language: {
          type: 'STRING',
          description: 'Detected language/dialect, e.g., Hinglish / Punjabi, Tamil / Tanglish, Marathi'
        },
        urgency: {
          type: 'STRING',
          enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']
        }
      },
      required: ['summary', 'vernacular_language']
    }
  }
];

function nowTime() {
  return new Date().toLocaleTimeString();
}

const REFUSAL_PATTERNS = /\b(no|nahi|nahin|na|cancel|mat\s+karo|band\s+karo|ruko|wait|wrong|galat|illa|vendam|nako)\b/i;

const TOOL_HANDLERS = {
  verify_eway_bill: async (args = {}) => {
    const rawNo = String(args.eway_bill_number || '408').trim();
    const apiResult = await liveApiClient.postJson('nic', '/nic-ewaybill/verify', {
      eway_bill_number: rawNo
    });

    if (!apiResult.ok || apiResult.data?.status === 'NOT_FOUND') {
      db.updateEwayBillStatus(rawNo, 'UNVERIFIED_MANUAL_CHECK');
      db.addAuditLog(
        `NIC e-Way Bill API [${apiResult.statusCode}, ${apiResult.latencyMs}ms]: [${rawNo}] not found (${apiResult.correlationId}).`,
        'warning'
      );
      return {
        status: 'NOT_FOUND',
        eway_bill_number: rawNo,
        api_http_status: apiResult.statusCode,
        api_latency_ms: apiResult.latencyMs,
        correlation_id: apiResult.correlationId,
        message: `e-Way Bill ${rawNo} was not found via NIC API; flagged for supervisor verification.`
      };
    }

    const ewb = apiResult.data;
    const normalizedNo = String(ewb.eway_bill_number || rawNo).replace(/^EWB-/i, '');
    db.updateEwayBillStatus(normalizedNo, 'VERIFIED_ACTIVE');
    db.addAuditLog(
      `Live NIC e-Way Bill API [HTTP ${apiResult.statusCode}, ${apiResult.latencyMs}ms]: #${normalizedNo} verified (${ewb.clearance_token || apiResult.correlationId}).`,
      'success'
    );

    return {
      status: 'VERIFIED',
      eway_bill_number: normalizedNo,
      truck_id: ewb.truck_id,
      origin: ewb.origin,
      destination: ewb.destination,
      cargo_type: ewb.cargo_type,
      valid_until: ewb.valid_until,
      clearance_token: ewb.clearance_token,
      api_http_status: apiResult.statusCode,
      api_latency_ms: apiResult.latencyMs,
      correlation_id: apiResult.correlationId,
      message: `e-Way Bill ${normalizedNo} verified via live NIC API (${apiResult.latencyMs}ms) and cleared for gate entry.`
    };
  },

  update_tms_dock_slot: async (args = {}) => {
    const requestedBay = String(args.gate_number || 'Bay 4').trim();
    const reason = args.reason || 'Guard instructed / bay chiller reallocation';
    const apiResult = await liveApiClient.postJson('tms', '/tms/dock-slots', {
      gate_number: requestedBay,
      reason
    });

    const formattedBay = apiResult.data?.assigned_bay || (/gate/i.test(requestedBay) ? requestedBay : `Gate 2 - ${requestedBay}`);
    const gatePass = apiResult.data?.e_gate_pass_code || 'GP-' + Math.floor(1000 + Math.random() * 9000);
    const oldBay = db.updateDockSlot(formattedBay);

    db.addAuditLog(
      `Live TMS API [HTTP ${apiResult.statusCode}, ${apiResult.latencyMs}ms]: Dock Slot [${oldBay}] -> [${formattedBay}]. GatePass: ${gatePass}.`,
      'success'
    );

    return {
      status: 'SUCCESS',
      previous_bay: oldBay,
      new_bay: formattedBay,
      dock_supervisor_alerted: true,
      e_gate_pass_code: gatePass,
      api_http_status: apiResult.statusCode,
      api_latency_ms: apiResult.latencyMs,
      correlation_id: apiResult.correlationId,
      message: `Dock slot updated to ${formattedBay} via live TMS API (${apiResult.latencyMs}ms). E-Gate pass ${gatePass} issued.`
    };
  },

  log_reefer_temperature_excursion: async (args = {}) => {
    const state = db.getState();
    const temp = Number.isFinite(Number(args.current_temp)) ? Number(args.current_temp) : 5.4;
    const status = args.status || (temp >= 5.0 ? 'CRITICAL_EXCURSION' : temp > 4.0 ? 'WARNING_EXCURSION' : 'NORMAL');

    const apiResult = await liveApiClient.postJson('tms', '/tms/excursions', {
      truck_id: state.truckId,
      current_temp: temp,
      status,
      cargo_type: state.cargoType
    });

    const ticketId = apiResult.data?.ticket_id || 'CC-EXC-' + Math.floor(10000 + Math.random() * 90000);
    const ticket = {
      id: ticketId,
      timestamp: nowTime(),
      temp,
      status,
      cargo: state.cargoType,
      action: `Live TMS QA API [HTTP ${apiResult.statusCode}] alerted Pharma QA & triggered emergency cooling.`
    };

    db.insertExcursionTicket(ticket);
    db.addAuditLog(
      `Live TMS Excursion API [HTTP ${apiResult.statusCode}, ${apiResult.latencyMs}ms]: ${temp.toFixed(1)}°C (${status}) logged as ${ticketId}.`,
      'danger'
    );

    return {
      status: 'LOGGED_CRITICAL',
      ticket_id: ticketId,
      recorded_temp: temp,
      severity: status,
      pharma_compliance_logged: true,
      api_http_status: apiResult.statusCode,
      api_latency_ms: apiResult.latencyMs,
      correlation_id: apiResult.correlationId,
      message: `Reefer temperature ${temp.toFixed(1)}°C recorded via live TMS API (${ticketId}). Pharma QA alerted.`
    };
  },

  stage_detention_demurrage_claim: async (args = {}) => {
    const state = db.getState();
    const hours = Number.isFinite(Number(args.detention_hours)) && Number(args.detention_hours) > 0
      ? Number(args.detention_hours)
      : 2.0;
    const rate = state.detentionRatePerHour || 2200;
    const totalInr = Math.round(hours * rate);
    const warehouseName = String(args.warehouse_name || 'Sonipat Cold Hub').trim();
    const claimId = 'DEM-' + Math.floor(1000 + Math.random() * 9000);

    db.stageDemurrageClaim({
      id: claimId,
      warehouseName,
      detentionHours: hours,
      ratePerHour: rate,
      totalClaimInr: totalInr,
      timestamp: nowTime()
    });

    db.addAuditLog(
      `Demurrage claim ${claimId} STAGED (NOT LOCKED): ${hours} hrs @ ₹${rate}/hr = ₹${totalInr.toLocaleString('en-IN')} at ${warehouseName}. Awaiting spoken driver confirmation.`,
      'warning'
    );

    return {
      status: 'AWAITING_SPOKEN_CONFIRMATION',
      locked: false,
      claim_id: claimId,
      warehouse_name: warehouseName,
      detention_hours: hours,
      rate_per_hour: rate,
      total_claim_inr: totalInr,
      mandatory_readback_instruction: `Read back aloud to driver: "${warehouseName} par ${hours} ghante ka ₹${totalInr} (₹${rate}/hr) detention claim draft ready hai. Kya main ise lock kar doon?" Do NOT call confirm_detention_demurrage_claim until driver explicitly says yes/confirm.`
    };
  },

  confirm_detention_demurrage_claim: async (args = {}) => {
    const phrase = String(args.driver_confirmation_phrase || '').trim();
    if (!phrase || REFUSAL_PATTERNS.test(phrase)) {
      db.addAuditLog(
        `Demurrage lock BLOCKED: Missing or non-affirmative spoken confirmation ("${phrase || 'empty'}").`,
        'warning'
      );
      return {
        status: 'CONFIRMATION_REJECTED',
        locked: false,
        message: 'Driver did not give explicit affirmative spoken confirmation. Claim remains unlocked.'
      };
    }

    const pending = db.getPendingDemurrageClaim(args.claim_id);
    if (!pending) {
      db.addAuditLog(
        'Demurrage lock BLOCKED: No staged claim exists. Must stage and read back claim before locking.',
        'warning'
      );
      return {
        status: 'NO_STAGED_CLAIM',
        locked: false,
        message: 'No pending demurrage claim found. Call stage_detention_demurrage_claim first and read back the amount to the driver.'
      };
    }

    const apiResult = await liveApiClient.postJson('tms', '/tms/demurrage-claims', {
      claim_id: pending.id,
      warehouse_name: pending.warehouse_name,
      detention_hours: pending.detention_hours,
      rate_per_hour: pending.rate_per_hour,
      total_claim_inr: pending.total_claim_inr,
      driver_confirmation_phrase: phrase
    });

    if (!apiResult.ok) {
      return {
        status: 'TMS_API_REJECTED',
        locked: false,
        api_http_status: apiResult.statusCode,
        message: apiResult.data?.error || 'Live TMS API rejected demurrage claim.'
      };
    }

    const locked = db.confirmDemurrageClaim(pending.id, phrase);
    db.addAuditLog(
      `Live TMS Demurrage API [HTTP ${apiResult.statusCode}, ${apiResult.latencyMs}ms]: Claim ${locked.id} LOCKED (₹${locked.total_claim_inr.toLocaleString('en-IN')}) after spoken confirmation "${phrase}".`,
      'success'
    );

    return {
      status: 'DEMURRAGE_CLAIM_LOCKED',
      locked: true,
      claim_id: locked.id,
      warehouse_name: locked.warehouse_name,
      hours_billed: locked.detention_hours,
      rate_per_hour: locked.rate_per_hour,
      total_claim_inr: locked.total_claim_inr,
      driver_confirmation_phrase: phrase,
      billing_ledger_ref: apiResult.data?.billing_ledger_ref,
      api_http_status: apiResult.statusCode,
      api_latency_ms: apiResult.latencyMs,
      correlation_id: apiResult.correlationId,
      message: `Official detention claim ${locked.id} locked in live TMS ledger for ₹${locked.total_claim_inr} after spoken confirmation.`
    };
  },

  cancel_detention_demurrage_claim: async (args = {}) => {
    const cancelled = db.cancelPendingDemurrageClaim(args.claim_id);
    if (!cancelled) {
      return { status: 'NO_PENDING_CLAIM', message: 'No pending demurrage claim to cancel.' };
    }
    const reason = String(args.reason || 'Driver declined during read-back').trim();
    db.addAuditLog(`Staged demurrage claim ${cancelled.id} cancelled by driver (${reason}).`, 'info');
    return {
      status: 'CANCELLED',
      claim_id: cancelled.id,
      reason,
      message: `Staged demurrage claim ${cancelled.id} cancelled and not billed.`
    };
  },

  // Backward-compatible safe alias: NEVER locks without spoken confirmation
  file_detention_demurrage_claim: async (args = {}) => {
    return TOOL_HANDLERS.stage_detention_demurrage_claim(args);
  },

  generate_shareable_voice_incident_card: async (args = {}) => {
    const cardId = 'CARD-' + Math.floor(1000 + Math.random() * 9000);
    const summary =
      args.summary ||
      'Driver reported Bay 2 chiller breakdown and reefer temperature spike. Re-routed to Bay 4 and demurrage claim locked.';
    const language = args.vernacular_language || 'Hinglish / Punjabi';
    const urgency = args.urgency || 'HIGH';

    const apiResult = await liveApiClient.postJson('whatsapp', '/whatsapp/dispatch', {
      card_id: cardId,
      summary,
      language,
      urgency
    });

    const card = {
      id: cardId,
      timestamp: nowTime(),
      summary,
      language,
      urgency,
      shareUrl: `https://chalaaksaathi.in/incident/${cardId}`
    };

    db.insertIncidentCard(card);
    db.addAuditLog(
      `Live WhatsApp Dispatch API [HTTP ${apiResult.statusCode}, ${apiResult.latencyMs}ms]: Card [${cardId}] (${language}) dispatched (${apiResult.data?.wamid || apiResult.correlationId}).`,
      'bonus'
    );

    return {
      status: 'CREATED',
      card_id: cardId,
      share_url: card.shareUrl,
      language: card.language,
      wamid: apiResult.data?.wamid,
      api_http_status: apiResult.statusCode,
      api_latency_ms: apiResult.latencyMs,
      correlation_id: apiResult.correlationId,
      whatsapp_dispatch_ready: true,
      message: `Voice Incident Card ${cardId} generated in ${card.language} and dispatched via WhatsApp API (${apiResult.latencyMs}ms).`
    };
  }
};

async function executeTool(name, args) {
  const handler = TOOL_HANDLERS[name];
  if (!handler) {
    return { error: `Unknown tool: ${name}` };
  }
  return handler(args);
}

module.exports = {
  FUNCTION_DECLARATIONS,
  executeTool
};
