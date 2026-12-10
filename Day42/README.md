# 📅 Day 42: Project Lendly — Full-Stack Cloud Deployment (Supabase, Render & Vercel)

**Course / Training:** UPS Fullstack Training  
**Project:** Lendly — Neighborhood Peer-to-Peer Item Rental Platform  
**GitHub:** [baskarsaraswathy](https://github.com/baskarsaraswathy)  
**Team DevSync:**
- **Baskar J** — Database Design & Integration (PostgreSQL / Supabase)
- **Iyalarasu C** — Backend Architecture & APIs (Java 21 / Spring Boot)
- **Dharmalingam S** — Frontend UI & State Management (React / Vite / Tailwind CSS)

---

## 🎯 Day 42 Objective
Deploy all three tiers of **Project Lendly**—PostgreSQL database, Spring Boot REST API, and React + Vite frontend—to production cloud hosting and wire cross-origin communication over HTTPS.

---

## 🏗️ Production Architecture & Hosting

| Tier | Technology | Cloud Platform | Status |
| :--- | :--- | :--- | :--- |
| **Database** | PostgreSQL, RLS, Auth-Sync Triggers | Supabase | Live |
| **Backend API** | Java 21, Spring Boot, Spring Security (JWT) | Render / Railway | Live |
| **Frontend UI** | React, Vite, Tailwind CSS | Vercel / Netlify | Live |

---

## 🚀 Deployment Steps Executed

### 1. Database Tier — Supabase PostgreSQL
- Verified production tables across identity, item catalog, bookings, trust-score scaling, and escrow transactions.
- Confirmed connection pooling settings (`HikariCP`), unique user constraints, Row Level Security (RLS) policies, and seed catalog items.

### 2. Backend Tier — Render / Railway (Spring Boot)
- Connected the GitHub repository and configured the Java 21 build and runtime environment (`mvn clean package -DskipTests` / Dockerfile).
- Configured all production environment variables (`SPRING_DATASOURCE_URL`, `JWT_SECRET`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `SERVER_PORT`).
- Verified public API endpoints and health check routes respond with `200 OK` over HTTPS.

### 3. Frontend Tier — Vercel / Netlify (React + Vite)
- Imported the frontend repository with build command `npm run build` and output directory `dist`.
- Set `VITE_API_BASE_URL` and `VITE_RAZORPAY_KEY_ID` in the hosting dashboard.
- Copied the generated production frontend URL into the backend `ALLOWED_ORIGINS` variable and redeployed the backend to complete CORS pairing.

---

## ✅ Outcome
All three layers of Project Lendly are deployed in the cloud and communicating securely over HTTPS.