# 📦 Project Lendly — Peer-to-Peer Neighborhood Item Rental Platform

**Project Lendly** is a community-driven platform that connects neighbors to lend and borrow everyday items—such as power tools, camping gear, electronics, and household equipment—safely, affordably, and sustainably.

---

## 🌟 Platform Overview

Instead of purchasing expensive items used only a few times a year, Lendly empowers local communities to share resources. Owners can monetize idle items sitting in their garages, while borrowers gain instant, affordable access to the equipment they need right in their neighborhood.

---

## ✨ Key Features

* **🏘️ Neighborhood Item Marketplace:**
  * Browse available items across local categories including Tools, Electronics, Outdoor Gear, and Home Appliances.
  * View transparent daily rental pricing, item descriptions, and availability status.
* **🤝 Seamless Listing Management:**
  * Community members can easily list new items for rent, update item details, and manage their active inventory.
  * Administrative moderation ensures listing quality and community trust across the platform.
* **🔐 Secure Member Accounts:**
  * Dedicated account registration and login workflows for community members and platform administrators.
  * Account-level permissions protect user listings and ensure only authorized owners or moderators can modify or remove items.
* **🛡️ Reliable Platform Experience:**
  * Strict input checks ensure all listed items include accurate titles, descriptions, categories, and valid pricing.
  * Clear, structured feedback guides users whenever an action cannot be completed or an item is unavailable.

---

## 📂 Project Structure

```text
lendly-backend/
├── src/main/java/com/devsync/lendly/
│   ├── config/          # Application & security configurations
│   ├── controller/      # REST API endpoints for authentication & item listings
│   ├── dto/             # Request and response data models
│   ├── exception/       # Domain error definitions & response formatting
│   ├── model/           # Core database entities (User, Item)
│   ├── repository/      # Database persistence interfaces
│   └── service/         # Core business logic & item management workflows
└── src/main/resources/
    └── application.yml  # Environment & database configuration
```

---

## 🌐 API Endpoints

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/register` | Public | Create a new Lendly member account |
| `POST` | `/api/v1/auth/login` | Public | Sign in to an existing Lendly account |
| `GET` | `/api/v1/items` | Public | Browse all available rental items |
| `GET` | `/api/v1/items/{id}` | Public | View full details of a specific item |
| `POST` | `/api/v1/items` | Members | Publish a new item listing for rent |
| `PUT` | `/api/v1/items/{id}` | Members | Update an existing item listing |
| `DELETE` | `/api/v1/items/{id}` | Admins | Remove an item listing from the platform |

---

## 🛠️ Tech Stack

* **Backend Framework:** Java 21, Spring Boot 3.x
* **Database:** PostgreSQL (Supabase)
* **Build Tool:** Maven

---

## 🚀 Getting Started

1. **Clone the repository:**
   ```bash
   git clone https://github.com/your-username/lendly-backend.git
   cd lendly-backend
   ```

2. **Configure Environment Variables:**
   Update `src/main/resources/application.yml` with your PostgreSQL database credentials and application secret:
   ```yaml
   spring:
     datasource:
       url: jdbc:postgresql://localhost:5432/lendly_db
       username: ${DB_USERNAME}
       password: ${DB_PASSWORD}
   jwt:
     secret: ${JWT_SECRET_KEY}
     expiration: 86400000
   ```

3. **Run the Application:**
   ```bash
   ./mvnw spring-boot:run
   ```