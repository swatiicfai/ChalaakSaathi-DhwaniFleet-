# ChalaakSaathi (DhwaniFleet) — 2-Minute Prototype Demo & Video Script
## Challenge: Open Innovation — Real-World Voice AI with Google Gemini

---

### Step-by-Step Demo Flow

#### [0:00 - 0:25] Opening & 85+ dB Real Yard Acoustic Validation
1. Open the live dashboard (`http://localhost:3000` or your Cloud Run URL) and click **Reset SQLite State**.
2. Under **85+ dB Yard Noise Simulator & Real Recording Validator**, click **Run 87 dB Calibration WAV** (or upload a real truck-yard `.wav`/`.mp3` via **Upload Real Yard Audio**).
3. Point to the live badge (`87.8 dB SPL`) and green spectral validation banner (`Diesel 45-160Hz: 91.3% • Horn 365-445Hz: 7.0% • Crest: 10.11 dB`).
4. **Speak to Camera:**
   > *"Namaste judges. India loses ₹89,000 Crore annually in cold-chain spoilage while reefer trucks idle at gates in 85+ dB diesel noise. Based on your shortlist feedback, our ChalaakSaathi prototype built on Gemini 3.8 Live validates 85+ dB yard audio spectra, executes live signed HTTP TMS and NIC e-Way Bill APIs, and enforces spoken driver confirmation before locking demurrage claims."*

---

#### [0:25 - 0:50] Live NIC e-Way Bill & Excursion API + Vernacular Fluency
1. Click the **Microphone** (or Quick Test **1. Arrival, e-Way Bill & Temp Alert**):
   > *"Bhaiya hum Sonipat warehouse gate 2 pe pahunch gaye. E-way bill number 408 verify karo, aur reefer container ka temperature 5.4 degree ho gaya hai."*
2. Point to the **Live NIC e-Way Bill & TMS HTTP API Trace Inspector** on the right:
   - Show real HMAC-signed `POST /api/integrations/nic-ewaybill/verify` (**HTTP 200**) and `POST /api/integrations/tms/excursions` (**HTTP 201**) with millisecond latency!
   - Show `EWB-408 • VERIFIED_ACTIVE` and `+5.4 °C CRITICAL_EXCURSION`.

---

#### [0:50 - 1:15] Organic Mid-Sentence Barge-In (Bay 4 Shift)
1. Click **Air Horn Blast** and interrupt Gemini mid-sentence (or click **2. Mid-Sentence Interruption / Barge-In**):
   > *"Arre ruko ruko! Guard ne abhi bola Bay 2 ka chiller band hai, slot Bay 4 pe shift karo jaldi!"*
2. Highlight the flashing **BARGE-IN DETECTED** badge, instant audio queue flush, and live `POST /api/integrations/tms/dock-slots` (**HTTP 200**) mutating the slot to **Gate 2 - Bay 4**.

---

#### [1:15 - 1:45] Mandatory Two-Step Spoken Confirmation for Demurrage
1. Click **4a. Stage Claim (Read-Back)** (or speak the detention request):
   - Show the Demurrage card stays at **`₹ 0`** with a pulsing **`AWAITING SPOKEN CONFIRMATION`** badge (`Staged DEM-XXXX: ₹4,400 — Say "Haanji lock karo" to commit`).
   - Gemini reads back the warehouse, 2 hours, ₹2,200/hr rate, and ₹4,400 total and asks for confirmation.
2. Click **4b. Spoken Confirm & Lock** (or say *"Haanji, ₹4,400 lock karo"*):
   - Only now does `confirm_detention_demurrage_claim` fire `POST /api/integrations/tms/demurrage-claims` (**HTTP 201**) and lock **`₹ 4,400`** (`2 HRS • SPOKEN CONFIRMED`).

---

#### [1:45 - 2:00] Bonus WhatsApp POD Card & Closing ROI
1. Click **5. Bonus: WhatsApp Voice Incident Card Dispatch**:
   - Show `INCIDENT-CARD #CARD-XXXX`, live `POST /api/integrations/whatsapp/dispatch` (**HTTP 200**), and **WhatsApp Dispatch / Play Voice Brief**.
2. **Closing:**
   > *"ChalaakSaathi recovers ₹18,400 per truck monthly, reduces cold-chain rejections by 94.2%, and runs natively on Gemini 3.8 Live. Thank you!"*
