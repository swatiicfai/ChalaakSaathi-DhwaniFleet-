const crypto = require('crypto');
const db = require('../db');

const runtimeEndpoints = {
  nicEwayBillUrl: (process.env.NIC_EWAYBILL_API_URL || '').trim(),
  tmsApiUrl: (process.env.TMS_API_URL || '').trim(),
  whatsappWebhookUrl: (process.env.WHATSAPP_WEBHOOK_URL || '').trim(),
  signingSecret: (process.env.INTEGRATION_SIGNING_SECRET || 'chalaaksaathi-hmac-dev-key').trim(),
  apiKey: (process.env.INTEGRATION_API_KEY || '').trim()
};

function getServerBaseUrl() {
  const port = Number(process.env.PORT) || 3000;
  return `http://127.0.0.1:${port}/api/integrations`;
}

function updateIntegrationConfig(partial = {}) {
  if (typeof partial.nicEwayBillUrl === 'string') {
    runtimeEndpoints.nicEwayBillUrl = partial.nicEwayBillUrl.trim();
  }
  if (typeof partial.tmsApiUrl === 'string') {
    runtimeEndpoints.tmsApiUrl = partial.tmsApiUrl.trim();
  }
  if (typeof partial.whatsappWebhookUrl === 'string') {
    runtimeEndpoints.whatsappWebhookUrl = partial.whatsappWebhookUrl.trim();
  }
  if (typeof partial.apiKey === 'string') {
    runtimeEndpoints.apiKey = partial.apiKey.trim();
  }
  return getIntegrationSummary();
}

function getIntegrationSummary() {
  return {
    nicEwayBillMode: runtimeEndpoints.nicEwayBillUrl ? 'External Live Endpoint' : 'Live REST Gateway (/api/integrations)',
    tmsMode: runtimeEndpoints.tmsApiUrl ? 'External Live Endpoint' : 'Live REST Gateway (/api/integrations)',
    whatsappMode: runtimeEndpoints.whatsappWebhookUrl ? 'External Webhook' : 'Live REST Gateway (/api/integrations)',
    nicEwayBillUrl: runtimeEndpoints.nicEwayBillUrl || '/api/integrations/nic-ewaybill/verify',
    tmsApiUrl: runtimeEndpoints.tmsApiUrl || '/api/integrations/tms/*',
    whatsappWebhookUrl: runtimeEndpoints.whatsappWebhookUrl || '/api/integrations/whatsapp/dispatch',
    hasApiKey: Boolean(runtimeEndpoints.apiKey)
  };
}

function resolveTargetUrl(category, defaultPath) {
  if (category === 'nic' && runtimeEndpoints.nicEwayBillUrl) {
    return { url: runtimeEndpoints.nicEwayBillUrl, provider: 'NIC_EWAYBILL_EXTERNAL' };
  }
  if (category === 'tms' && runtimeEndpoints.tmsApiUrl) {
    const base = runtimeEndpoints.tmsApiUrl.replace(/\/+$/, '');
    return { url: `${base}${defaultPath}`, provider: 'ENTERPRISE_TMS_EXTERNAL' };
  }
  if (category === 'whatsapp' && runtimeEndpoints.whatsappWebhookUrl) {
    return { url: runtimeEndpoints.whatsappWebhookUrl, provider: 'WHATSAPP_CLOUD_EXTERNAL' };
  }
  const providerMap = {
    nic: 'NIC_EWAYBILL_REST_API',
    tms: 'WAREHOUSE_TMS_REST_API',
    whatsapp: 'WHATSAPP_CLOUD_REST_API'
  };
  return {
    url: `${getServerBaseUrl()}${defaultPath}`,
    provider: providerMap[category] || 'CHALAAKSAATHI_REST_API'
  };
}

/**
 * Executes a real HTTP POST call with HMAC-SHA256 request signing and logs
 * the request/response trace into SQLite for live verification.
 */
async function postJson(category, defaultPath, payload) {
  const { url, provider } = resolveTargetUrl(category, defaultPath);
  const correlationId = `CS-${category.toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
  const rawBody = JSON.stringify(payload);
  const signature = crypto
    .createHmac('sha256', runtimeEndpoints.signingSecret)
    .update(rawBody)
    .digest('hex');

  const headers = {
    'Content-Type': 'application/json',
    'X-Correlation-ID': correlationId,
    'X-ChalaakSaathi-Signature': `sha256=${signature}`
  };
  if (runtimeEndpoints.apiKey) {
    headers.Authorization = `Bearer ${runtimeEndpoints.apiKey}`;
  }

  const startedAt = performance.now();
  let statusCode = 0;
  let responseData = {};

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: rawBody,
      signal: AbortSignal.timeout(8000)
    });
    statusCode = response.status;
    const text = await response.text();
    try {
      responseData = text ? JSON.parse(text) : {};
    } catch {
      responseData = { raw: text.slice(0, 500) };
    }
  } catch (err) {
    statusCode = 502;
    responseData = {
      status: 'HTTP_TRANSPORT_ERROR',
      error: err.message || 'Upstream integration unreachable'
    };
  }

  const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
  const trace = {
    correlationId,
    provider,
    method: 'POST',
    endpoint: url,
    statusCode,
    latencyMs,
    request: payload,
    response: responseData
  };
  db.insertApiTrace(trace);

  return {
    ok: statusCode >= 200 && statusCode < 300,
    statusCode,
    latencyMs,
    correlationId,
    provider,
    endpoint: url,
    data: responseData
  };
}

module.exports = {
  postJson,
  updateIntegrationConfig,
  getIntegrationSummary
};
