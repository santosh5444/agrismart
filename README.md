# AgriSmart — Andhra Pradesh Farm-to-Consumer Marketplace

AgriSmart is a full-stack agricultural marketplace for Andhra Pradesh connecting verified local farmers directly with nearby consumers, supported by AI-driven fair pricing, multilingual voice assistance, direct local delivery partner dispatch, and administrative oversight.

## Portals & Routes

| Portal | Route(s) | Visibility | Purpose |
| :--- | :--- | :--- | :--- |
| **Landing** | `/` | Public | Platform entry point for consumers and farmers |
| **Consumer Marketplace** | `/consumer/login`, `/home` | Public | Local produce discovery, checkout, order history, and live rider tracking |
| **Farmer Portal** | `/farmer`, `/farmer/login`, `/farmer/details` | Public | Crop listing, AI rate advisor, voice assistant, order fulfillment, and payouts |
| **Delivery Partner Portal** | `/driver` | Direct URL only | Admin-approved local rider queue, GPS location updates, and trip earnings |
| **Admin Dashboard** | `/admin` | Direct URL only | Passkey-gated settlements, driver approvals, live rate overrides, and ML retraining |
| **Model Metrics** | `/settings` | Public | Read-only Random Forest accuracy (MAE) and dataset summary |

> `/driver` and `/admin` are intentionally hidden from the public navigation bar and accessed directly by URL.

## Key Features

### Consumer Marketplace (`/home`)
- **Local Discovery & Stock Pooling**: Searches active farmer listings within `20 km` (GPS) or the selected district across 12 Andhra Pradesh districts, combining available local farmer stock cleanly.
- **Transparent Checkout & Pricing**: Supports UPI and Cash on Delivery with flat local delivery (`₹20`, free on orders `₹199+`) and a `₹5` platform fee, plus downloadable PDF receipts.
- **Orders, Reorder & Live Tracking**: Cancel pending orders (restoring stock automatically), one-tap reorder from past orders, inspect 30-day AI price trends, and view live delivery partner GPS tracking on a Leaflet map once a rider accepts the trip.

### Farmer Portal (`/farmer/details`)
- **Equal AI-Predicted Pricing**: Farmers do not enter manual prices; listings receive an equal AI-predicted rate (or an active Admin spike override rate) automatically.
- **Tap-Friendly Listing & GPS Auto-Detection**: Quick crop selection across 16 vegetables with browser GPS auto-detection across 12 AP districts.
- **Multilingual UI & Voice Assistant**: Built-in English (`en-IN`), Telugu (`te-IN`), and Hindi (`hi-IN`) interface and voice assistance.
- **Order Workflow & Settlements**: Manage incoming orders (`pending -> packing -> dispatched -> delivered`), review profit projections in the **Advisor** tab, and track **Delivered Earned**, **Settled**, **Balance Due**, and `PAY-XXXXXX` payout history.

### Delivery Partner Portal (`/driver`)
- **Admin-Gated Onboarding**: Newly registered drivers start in `pending` status until approved in the Admin Dashboard.
- **Direct Local Partner Delivery**: Matches open dispatches within `25 km` GPS radius or matching district without intermediate store hubs.
- **Live GPS & Earnings**: Broadcasts rider coordinates (`PUT /api/driver/orders/{order_id}/location`) and tracks `₹30` per delivered trip, COD cash collected, and `DPAY-XXXXXX` settlements.

### Admin Dashboard (`/admin`)
- **Passkey Security & District Filter**: Protected by `ADMIN_PASSKEY`, with `All Districts` and per-district KPI summaries (Hub Profit, Farmer Settlements, Gross Sales, Order Volume).
- **Settlements & Approvals**: Approve pending drivers and mark farmer (`PAY-XXXXXX`) and driver (`DPAY-XXXXXX`) balances as settled.
- **Live Market Rate Overrides & ML Retraining**: Apply or clear temporary spike price overrides (`POST`/`DELETE /api/admin/price-overrides`) and trigger Random Forest retraining (`POST /api/train-model`).

## Tech Stack

- **Frontend**: React 18, TypeScript, Vite 5, Tailwind CSS, Zustand, Framer Motion, React-Leaflet / Leaflet, Lucide React, jsPDF, html2canvas
- **Backend**: Python, FastAPI, Uvicorn, Pydantic, PyJWT (`HS256`), bcrypt
- **ML Engine**: Scikit-learn (Random Forest), Pandas, NumPy, joblib
- **Persistence**: PostgreSQL (`psycopg2-binary` via `DATABASE_URL` in `backend/db_helper.py`), with automatic local JSON fallback when `DATABASE_URL` is unset

## Environment Variables

### Backend
- `DATABASE_URL` — PostgreSQL connection string (for example, Neon PostgreSQL). Omit for local JSON storage fallback.
- `JWT_SECRET_KEY` — Secret key used to sign and verify HS256 JWT tokens.
- `ADMIN_PASSKEY` — Passkey required to log in to `/admin`.
- `ALLOWED_ORIGINS` — Optional comma-separated list of allowed CORS origins.

### Frontend
- `VITE_API_URL` — Optional backend origin URL (defaults to `/api` in Vite development and `https://agrismart-active.onrender.com` in production builds).

## Local Development

### Option 1: Windows Batch Scripts
1. Run `start_backend.bat` to start the FastAPI backend on `http://localhost:8000`.
2. Run `start_frontend.bat` to start the Vite dev server on `http://localhost:5173`.
3. Open `http://localhost:5173` in your browser.

### Option 2: Manual Setup
1. **Backend**:
   ```bash
   cd backend
   pip install -r requirements.txt
   uvicorn app:app --reload --port 8000
   ```
2. **Frontend**:
   ```bash
   npm install
   npm run dev
   ```
3. **Production Build Check**:
   ```bash
   npm run build
   ```

## Deployment Notes

- **Frontend (Vercel / Static Hosting)**: `vercel.json` configures SPA rewrites to `index.html` so direct route refreshes (such as `/home`, `/farmer/details`, `/driver`, or `/admin`) resolve cleanly.
- **Backend (Render)**: `render.yaml` defines the backend service startup (`uvicorn app:app --host 0.0.0.0 --port $PORT`) and static frontend build (`npm install && npm run build` publishing `dist`).
- **Health Verification**: Check `GET /health` on the backend to inspect storage mode (`postgres` vs local JSON) and database status.

---
*AgriSmart — Andhra Pradesh Digital Agriculture Initiative*
