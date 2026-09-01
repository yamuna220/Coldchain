# ColdChain Digital Twin Platform
### Physics-Based Clinical Cold-Chain Monitoring, Prediction & Autonomous Safety System

A software-based Digital Twin platform for monitoring and protecting temperature-sensitive clinical products such as **vaccines and insulin**.

The system creates a virtual representation of a cold-storage refrigerator, virtual sensor, and virtual IoT device. It combines physics-based temperature simulation, telemetry, AUC-based thermal exposure analysis, predictive analytics, anomaly detection, decision support, what-if simulation, fleet monitoring, and autonomous safety response.

> **Hardware Status:** The current system is a fully software-based Digital Twin. Physical ESP8266 and DS18B20 hardware are **not required**. Their behavior is represented using virtual models.

---

# 🏗️ System Architecture

```text
┌─────────────────────────────────────────────┐
│          PHYSICS-BASED DIGITAL TWIN         │
│                                             │
│  Virtual Refrigerator                       │
│  • Internal Temperature                     │
│  • Ambient Temperature                      │
│  • Thermal Leakage                          │
│  • Door State                               │
│  • Power State                              │
│  • Cooling / Compressor State               │
│  • Cooling Efficiency                       │
└──────────────────────┬──────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────┐
│       VIRTUAL SENSOR + VIRTUAL ESP8266      │
│                                             │
│  • DS18B20 temperature reading              │
│  • Sensor noise                             │
│  • Battery level                            │
│  • Signal strength                          │
└──────────────────────┬──────────────────────┘
                       │
                       │ POST /api/telemetry
                       ▼
┌─────────────────────────────────────────────┐
│             EXPRESS REST BACKEND            │
│                                             │
│  • Telemetry API                            │
│  • Historical Analytics                     │
│  • Predictive Analytics                     │
│  • Anomaly Detection                        │
│  • Decision Support                         │
│  • What-if Simulation                       │
│  • Fleet Intelligence                       │
│  • Autonomous Response                      │
└──────────────────────┬──────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────┐
│              SQLITE DATABASE                │
│                                             │
│  • Telemetry                               │
│  • Device/Fleet Information                 │
│  • Scenario Events                          │
│  • Audit Logs                               │
└──────────────────────┬──────────────────────┘
                       │
                       │ REST API
                       ▼
┌─────────────────────────────────────────────┐
│             COLDCHAIN DASHBOARD             │
│                                             │
│  • Live Temperature                         │
│  • AUC / Thermal Damage                     │
│  • Viability                                │
│  • Alerts                                   │
│  • Historical Trends                        │
│  • Predictions                              │
│  • Anomalies                                │
│  • Fleet Monitoring                         │
│  • Decision Support                         │
│  • Recovery Status                          │
└─────────────────────────────────────────────┘
