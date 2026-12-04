# Day 40 – Project Lendly Demo Presentation & Trainer Review

## Overview
Presented the live end-to-end demonstration of **Project Lendly** (Neighborhood Peer-to-Peer Item Rental Platform) to the trainer and evaluation panel. Reviewed system workflows, identified functional and UI/database edge cases during live testing, and logged action items for refinement.

---

## Team DevSync Roles
* **Baskar J** – Database Architecture & Integration (PostgreSQL / Supabase)
* **Dharmalingam S** – Frontend Development (React, Vite, Tailwind CSS)
* **Iyalarasu C** – Backend Development (Java, Spring Boot)

---

## Demo Walkthrough Highlights
1. **Authentication & User Flow:** Demonstrated account login and role-based session handling between item owners and renters.
2. **Item Discovery & Catalog:** Showcased live product listings (including camera gear such as the Digitek 500BH Camera Tripod) with pricing, availability status, and security deposit details.
3. **End-to-End Rental Lifecycle:**
   * Date selection and rental cost calculation (`days × rental_price + deposit_amount`).
   * Booking request submission and owner approval workflow.
   * Item handover, return tracking, and security deposit settlement.
4. **Full-Stack Data Flow:** Walked through how React frontend actions communicate via REST APIs with the Spring Boot backend and persist relational state in Supabase (PostgreSQL).

---

## Findings & Corrections Identified with Trainer

| Area | Finding / Issue Observed | Planned Correction |
| :--- | :--- | :--- |
| **Database & Data Integrity** | Demo seed records require strict foreign key alignment between `items` and `item_images`, as well as non-null constraints on `rental_price` and `deposit_amount`. | Standardize SQL seed scripts and enforce schema constraints across local and Supabase environments. |
| **Media & Image Rendering** | Broken or mismatched external image URLs on specific product cards affected catalog consistency. | Validate image URLs prior to insertion and add fallback handling in the UI. |
| **Frontend-Backend Connectivity** | Proxy connection errors (`ECONNREFUSED`) occur if the Spring Boot server on port `8080` is not active before launching Vite (`5173`). | Document startup sequence and add user-friendly API error states on the frontend. |
| **Booking Edge Cases** | Need clearer validation feedback when a user attempts to book unavailable dates or submit incomplete rental parameters. | Tighten request validation and surface clear inline messages during checkout. |

---

## Key Takeaways
* Validated the core peer-to-peer rental workflow in a live review setting.
* Prioritized database consistency, media asset reliability, and input validation fixes for the next iteration of **Project Lendly**.