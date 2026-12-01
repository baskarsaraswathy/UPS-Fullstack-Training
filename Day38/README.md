# Day 38: Cloud Networking Essentials & Architecture Takeaways

## 📌 Overview
Today's session focused on the foundational history of the internet, how data moves across networks using the 7-layer OSI Model, and core cloud computing architectural principles from AWS re/Start.

---

## 🌐 1. Evolution of Networking & The Internet
* **1960s (Packet-Switching Theory):** Data is divided into small blocks (packets) for dynamic routing across shared network paths.
* **1970s (TCP/IP Development):** Standardized Transmission Control Protocol (TCP) and Internet Protocol (IP) for reliable addressing and packet delivery.
* **1980s (Dial-up & Email):** Early commercial network access via dial-up connections and electronic mail communication.
* **1990s (World Wide Web & URLs):** Public internet adoption driven by the World Wide Web, Windows 95, and Uniform Resource Locators (URLs).
* **2000s–Present (Wireless & Cloud Networking):** Transition from traditional LANs to wireless devices, high-speed fiber, and scalable cloud infrastructure.

---

## 📦 2. Data Flow & Encapsulation (PDUs)
When data travels from a client (e.g., React frontend) to a server (e.g., Spring Boot backend), it undergoes **Encapsulation** moving down the stack (adding layer headers) and **De-encapsulation** moving up the stack on the receiver side:
* **Layers 7–5:** `Data` (Raw application payload, JSON, HTTP requests)
* **Layer 4 (Transport):** `Segment` (TCP) / `Datagram` (UDP) — Adds source and destination **Ports**
* **Layer 3 (Network):** `Packet` — Adds source and destination **IP Addresses**
* **Layer 2 (Data Link):** `Frame` — Adds physical **MAC Addresses** and CRC error-checking trailer
* **Layer 1 (Physical):** `Bits` (`0`s and `1`s) — Transmitted as electrical, optical, or radio signals

---

## 📶 3. The 7-Layer OSI Model

| Layer | Name | Data Unit (PDU) | Primary Role | Key Protocols & Components |
| :--- | :--- | :--- | :--- | :--- |
| **7** | **Application** | Data | End-user network services & API communication | HTTP/HTTPS, DNS, SSH, SMTP |
| **6** | **Presentation** | Data | Data formatting, encoding, compression, & encryption | TLS/SSL, UTF-8, JSON, JPEG |
| **5** | **Session** | Data | Establishes, manages, & terminates sessions | RPC, Session Tokens, NetBIOS |
| **4** | **Transport** | Segment / Datagram | End-to-end reliability, flow control, & port routing | TCP, UDP |
| **3** | **Network** | Packet | Logical addressing & cross-network routing | IPv4, IPv6, ICMP, Routers |
| **2** | **Data Link** | Frame | Node-to-node local delivery & MAC addressing | Ethernet, Wi-Fi (802.11), ARP, Switches |
| **1** | **Physical** | Bits | Raw binary transmission over physical hardware | Fiber Optics, Cat6 Cables, Hubs |

---

## ☁️ 4. Cloud Computing Key Takeaways
* **On-Demand & Pay-As-You-Go:** Provision IT resources over the internet with usage-based pricing rather than upfront hardware costs.
* **Infrastructure as Software:** Manage and automate servers, networks, and storage programmatically via code and APIs.
* **Cloud Service Models:**
  * **IaaS (Infrastructure as a Service):** Virtual servers, networking, and storage (e.g., AWS EC2, VPC).
  * **PaaS (Platform as a Service):** Managed runtime and deployment platforms (e.g., Render, Supabase).
  * **SaaS (Software as a Service):** Ready-to-use web applications delivered over the internet.
* **Cloud Deployment Models:** Public Cloud, Hybrid Cloud, and Private (On-Premises) Cloud.
* **Traditional IT Parity:** Virtually any workload built in a traditional on-premises data center can be replicated and scaled using AWS cloud services.