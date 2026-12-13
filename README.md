# 🚚 ChalaakSaathi (चालाक साथी / DhwaniFleet)
### Real-Time Vernacular Voice AI Co-Pilot for Cold-Chain & Reefer Truck Driver Detention Resolution
**Built with Google Gemini 3.8 Live | Hack2Skill "Build with Google Gemini" Hackathon (Prototype Stage)**

- **🌐 Live Cloud Run Prototype:** https://chalaaksaathi-dhwanifleet-434835747487.asia-south1.run.app
- **🎬 2-Minute Demo Video (Gurpreet Singh — Punjabi-Hindi Live):** https://youtu.be/q4rz9TFQRns ([`ChalaakSaathi_Demo_Video.mp4`](ChalaakSaathi_Demo_Video.mp4))
- **📊 Prototype Submission Deck (Updated):** [`ChalaakSaathi_Prototype_Submission_Deck.pdf`](ChalaakSaathi_Prototype_Submission_Deck.pdf) | [`PPTX`](ChalaakSaathi_Prototype_Submission_Deck.pptx)
- **📝 Idea Submission Deck (Shortlisted Phase 1):** [`ChalaakSaathi_Idea_Submission_Deck.pdf`](ChalaakSaathi_Idea_Submission_Deck.pdf) | [`PPTX`](ChalaakSaathi_Idea_Submission_Deck.pptx)

[![Track](https://img.shields.io/badge/Track-Open%20Innovation%3A%20Real--World%20Voice%20AI-blue.svg)](https://hack2skill.com/event/buildwithgemini/)
[![AI Model](https://img.shields.io/badge/Model-Gemini%203.8%20Live-cyan.svg)](https://deepmind.google/technologies/gemini/)
[![SDK](https://img.shields.io/badge/SDK-%40google%2Fgenai%20v1beta-purple.svg)](https://github.com/googleapis/js-genai)
[![Persistence](https://img.shields.io/badge/Storage-SQLite%20(node%3Asqlite)-green.svg)]()
[![Verification](https://img.shields.io/badge/Tests-4%2F4%20Passing-emerald.svg)]()
[![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg)]()

## 🖥️ Live Application Dashboard

![ChalaakSaathi Live Dashboard](app_screenshot.png)

---

## ✅ Prototype Upgrades (Shortlisted Judge Feedback Implemented)

1. **85+ dB Real Yard Audio Validation & Spectral Calibration (`acousticValidator.js`):**
   - Upload real truck-yard recordings (`.wav`, `.mp3`, `.ogg`, `.webm`) or run the calibrated `87.8 dB SPL` Sonipat yard WAV fixture (`public/audio/sonipat_yard_87db_calibration.wav`) directly into the live 16kHz PCM stream.
   - Real-time Hann-windowed spectral validation computes RMS dBFS, calibrated dB SPL, Crest Factor, Diesel Band Energy (30–185 Hz), and Air-Horn Band Energy (340–490 Hz), logging pass/fail results into SQLite (`POST /api/acoustic/validate`).
2. **Live NIC e-Way Bill & Warehouse TMS HTTP REST API Integrations (`integrations/`):**
   - Every tool invocation executes real HMAC-SHA256 signed HTTP `POST` calls with `X-Correlation-ID` headers against `/api/integrations/nic-ewaybill/verify`, `/api/integrations/tms/dock-slots`, `/api/integrations/tms/excursions`, `/api/integrations/tms/demurrage-claims`, and `/api/integrations/whatsapp/dispatch` (or configurable external enterprise URLs in Settings / `.env`).
   - Live HTTP status codes (`200`/`201`), round-trip latency (ms), and payloads appear in the **Live NIC e-Way Bill & TMS HTTP API Trace Inspector**.
3. **Mandatory Two-Step Spoken Confirmation Guard for Demurrage Claims (`tmsService.js`, `db.js`):**
   - `stage_detention_demurrage_claim` creates a `PENDING_SPOKEN_CONFIRMATION` draft without touching `total_claim_amount` or calling the TMS billing endpoint.
   - Gemini reads back the warehouse, hours, ₹2,200/hr rate, and total ₹ amount in the driver's language.
   - Only `confirm_detention_demurrage_claim` (with an affirmative `driver_confirmation_phrase` and an existing staged claim) locks the ledger and fires `POST /api/integrations/tms/demurrage-claims` (HTTP 422 enforced if unconfirmed).

---

## 🎯 Problem Statement & Operational Friction
Across India's highways, distribution gates, and cold-storage hubs, over **8 million commercial vehicle drivers** operate in extreme, loud physical environments (85+ dB diesel engine rumble, blaring pneumatic air horns).

When a reefer (refrigerated) truck arrives with high-value, temperature-sensitive cargo (vaccines, biologics, dairy), drivers face:
- **Gate Bottlenecks & Rejected Dock Slots:** Gate guards shout contradictory parking or bay orders while drivers are maneuvering 16-wheelers.
- **Unpaid Gate Detention:** Trucks idle 3 to 6 hours at gates burning ₹1,800–₹3,200/hr in wasted diesel.
- **Unlogged Temperature Spoilage:** India loses **₹89,000+ Crore annually** to cold-chain spoilage because reefer temperature spikes go unrecorded during gate arguments.
- **Linguistic Exclusion:** Drivers speak mixed vernaculars (Hinglish, Punjabi, Marathi, Tamil) and cannot pause to type English prompts or navigate complex smartphone forms.

---

## 🏗️ System Architecture

![ChalaakSaathi Architecture Diagram](ChalaakSaathi_Architecture_Diagram.png)

```
[ FRONTEND CLIENT (Browser / Mobile PWA) ]
 ├── Audio Input: AudioWorklet pcm-16k-capture-processor (16kHz PCM + Clean/Mixed RMS)
 ├── Audio Output: Web Audio API (24kHz AudioBufferQueue, Voice 'Puck')
 ├── Acoustic Lab: 85+ dB Simulator + Real Yard WAV/MP3 Upload & Live dB SPL Meter
 └── Live HUD: TTFT Latency, HTTP API Trace Inspector & SQLite TMS Mutation Ledger
                            │
               Bidirectional WebSocket Stream
                            │
[ NODE.JS WEBSOCKET GATEWAY & REST API ]
 ├── Stream multiplexer, origin security verification & turn coordinator
 ├── Session Resumption & GoAway handle management
 └── Gemini 3.8 Live Bridge via @google/genai SDK (v1beta BidiGenerateContent)
                            │
[ GOOGLE GEMINI 3.8 LIVE ENGINE ]
 ├── Native Audio-to-Audio (24kHz synthesis, voice 'Puck')
 ├── Vernacular context & code-switching reasoner
 └── Non-Blocking Tool Declarations:
      ├── `verify_eway_bill(eway_bill_number)`
      ├── `update_tms_dock_slot(gate_number, reason)`
      ├── `log_reefer_temperature_excursion(current_temp, status)`
      ├── `stage_detention_demurrage_claim(warehouse_name, detention_hours)`
      ├── `confirm_detention_demurrage_claim(claim_id, driver_confirmation_phrase)`
      ├── `cancel_detention_demurrage_claim(claim_id, reason)`
      └── `generate_shareable_voice_incident_card(summary, vernacular_language)`
                            │
[ LIVE HTTP INTEGRATIONS & SQLITE LEDGER ]
 ├── HMAC-SHA256 Signed HTTP REST Client (`integrations/liveApiClient.js`)
 ├── Live NIC e-Way Bill, TMS Dock/Excursion/Demurrage & WhatsApp Endpoints
 └── Native SQLite State Ledger (`node:sqlite` WAL Mode)
```

---

## 🚀 Quickstart, Verification & Cloud Run

### Prerequisites
- Node.js v24+ (uses built-in `node:sqlite` and `node:test`)
- Google Gemini API Key

### 1. Clone & Install
```bash
git clone https://github.com/swatiicfai/ChalaakSaathi-DhwaniFleet-.git
cd ChalaakSaathi-DhwaniFleet-
npm install
```

### 2. Configure Environment
Create a `.env` file or enter your API key directly in the UI settings:
```env
PORT=3000
GEMINI_API_KEY=YOUR_GEMINI_API_KEY
```

### 3. Run Automated Prototype Verification Tests
```bash
npm test
```
Verifies syntax across all backend modules, 85+ dB acoustic validation, live HTTP REST API execution (`200`/`201`), and the strict two-step spoken confirmation guard (`422` / blocked when unconfirmed).

### 4. Start the Application
```bash
npm start
```
Open **`http://localhost:3000`** in your browser.

### 5. Deploy to Google Cloud Run
Includes a production `Dockerfile` (`node:24-slim`) configured for `PORT=8080` and WebSocket support.

---

## 👥 Team
- **Team Name:** ChalaakSaathi (चालाक साथी)
- **Team Leader:** Swati Gupta
- **Hackathon:** Build with Google Gemini (Hack2Skill, 2026)
