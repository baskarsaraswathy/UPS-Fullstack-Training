# 📅 Day 41: Project Lendly — Pre-Deployment Polish, Security & Configuration Cleanup

**Course / Training:** UPS Fullstack Training  
**Project:** Lendly — Neighborhood Peer-to-Peer Item Rental Platform  
**GitHub:** [baskarsaraswathy](https://github.com/baskarsaraswathy)  
**Team DevSync:**
- **Baskar J** — Database Design & Integration (PostgreSQL / Supabase)
- **Iyalarasu C** — Backend Architecture & APIs (Java 21 / Spring Boot)
- **Dharmalingam S** — Frontend UI & State Management (React / Vite / Tailwind CSS)

---

## 🎯 Day 41 Objective
Prepare **Project Lendly** for production deployment by hardening backend security, externalizing environment configurations, and verifying local production builds across the React frontend and Spring Boot backend.

---

## 🛠️ Key Tasks Completed

### 1. End-to-End Rental Workflow Verification
- Verified borrower/lender registration, item listing, task-based catalog search, and booking date validation.
- Tested rental pricing and deposit calculations (`days × rental_price + dynamic_deposit`), overtime return fee logic, and QR-verified escrow release workflows.
- Confirmed Razorpay test-mode order creation and server-side HMAC-SHA256 payment signature verification.

### 2. Environment & Configuration Externalization
- Replaced hardcoded `http://localhost:8080` API calls in the React frontend with `import.meta.env.VITE_API_BASE_URL`.
- Moved sensitive backend properties (`SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD`, `JWT_SECRET`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`) into environment variables.
- Verified `.env` is ignored in `.gitignore` and documented required keys in `.env.example`.

### 3. Security Hardening & Local Production Build
- Updated Spring Security CORS configuration to restrict cross-origin requests strictly to approved frontend origins (`ALLOWED_ORIGINS`).
- Verified `GlobalExceptionHandler` returns structured JSON error responses without leaking internal stack traces.
- Built and verified production artifacts locally with zero errors:
  ```bash
  # Backend production JAR
  mvn clean package -DskipTests

  # Frontend production bundle
  npm run build