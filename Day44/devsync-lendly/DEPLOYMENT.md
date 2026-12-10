# Lendly Deployment Guide

## 1. Deployment Order
1. **Deploy Backend** (Render / Railway / Fly.io / Docker) with all backend environment variables set (initially set `APP_ALLOWED_ORIGINS=http://localhost:5173`).
2. **Copy Backend Public URL** (e.g. `https://lendly-api.onrender.com`) and set `VITE_API_BASE_URL=https://lendly-api.onrender.com/api` in your frontend host.
3. **Deploy Frontend** (Vercel or Netlify) and copy its public URL (e.g. `https://lendly.vercel.app`).
4. **Update Backend CORS & Redeploy:** Set `APP_ALLOWED_ORIGINS=https://lendly.vercel.app` (comma-separated if multiple origins) on the backend and redeploy. Also add `https://lendly.vercel.app/**` to Supabase Auth **Redirect URLs**.

---

## 2. Backend (Spring Boot)

- **Build command:**
  ```bash
  cd backend && ./mvnw clean package -DskipTests
  ```
- **Start command:**
  ```bash
  java -jar backend/target/*.jar
  ```
- **Health check endpoint:** `GET /actuator/health`

### Render (Docker)
- **Service type:** New Web Service
- **Runtime:** `Docker`
- **Root Directory:** `backend`
- **Dockerfile Path:** `Dockerfile`
- **Health Check Path:** `/actuator/health`
- **Environment Variables** (names only, see `backend/.env.example`):
  - `PORT` (optional; Render injects `PORT` automatically and Spring Boot binds `server.port=${PORT:8080}`)
  - `APP_ALLOWED_ORIGINS`
  - `SUPABASE_DB_URL`
  - `SUPABASE_DB_USER`
  - `SUPABASE_DB_PASSWORD`
  - `SUPABASE_ISSUER_URI`
  - `SUPABASE_JWKS_URI`
  - `RAZORPAY_KEY_ID`
  - `RAZORPAY_KEY_SECRET`
  - `GEMINI_API_KEY`
  - `GEMINI_MODEL`
- **Note:** Render's free tier spins down after ~15 minutes of inactivity, so the first request after idle can take around 50–60 seconds while the container wakes up.
- **Required Environment Variables** (see `backend/.env.example`):
  - `PORT` (provided by host, defaults to `8080`)
  - `APP_ALLOWED_ORIGINS` (comma-separated frontend origins, e.g. `https://lendly.vercel.app`)
  - `SUPABASE_DB_URL`
  - `SUPABASE_DB_USER`
  - `SUPABASE_DB_PASSWORD`
  - `SUPABASE_ISSUER_URI`
  - `SUPABASE_JWKS_URI`
  - `RAZORPAY_KEY_ID`
  - `RAZORPAY_KEY_SECRET`
  - `GEMINI_API_KEY` (optional, for AI return inspection)
  - `GEMINI_MODEL` (optional, defaults to `gemini-2.5-flash`)

---

## 3. Frontend (React + Vite)

- **Root / Base directory:** `frontend`
- **Build command:**
  ```bash
  npm ci && npm run build
  ```
- **Output directory:** `dist`
- **SPA Routing:** Configured for both Vercel (`frontend/vercel.json`) and Netlify (`frontend/public/_redirects`).
- **Required Environment Variables** (see `frontend/.env.example`):
  - `VITE_API_BASE_URL` (e.g. `https://lendly-api.onrender.com/api`)
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_PUBLISHABLE_KEY` (or `VITE_SUPABASE_ANON_KEY`)
  - `VITE_RAZORPAY_KEY_ID` (public key ID only — never put `RAZORPAY_KEY_SECRET` in frontend)
