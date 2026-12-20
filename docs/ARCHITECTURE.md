# Architecture

```
L0 Sources      SyntheticSource (worker sim + faults) | MqttSource (ESP32, later) | weather/route (mocked)
                        │  SensorMessage (DATA_SCHEMA.md), every 5 s of sim time
L1 Ingest       validate → buffer → store (ring buffer, last 24 h sim time)
L2 Twin core    Estimator (Kalman, 2-node) → Calibration (UA, cooling capacity, insulation index)
                Forecaster (60 min) · SensorHealth · CompressorHealth (FFT) · ShelfLife (per product)
L3 Decision     RootCause (scores + confidence) · WhatIf (rank recovery options) · Alerts · Passport (hash chain)
L4 UI           Control tower · Compartment view · Cause panel · Shelf life · What-if · Validation · Passport/QR
```

Pre-cool command: decision layer can send `{type:"setpoint", valueC}` back to the source. SyntheticSource applies it; MqttSource will publish it to `coldtwin/<truckId>/cmd`. On real trucks this stays advisory.

## Data flow per tick
1. Source emits `SensorMessage`.
2. Estimator predict + update → state `{tAir, tCore, σ}`.
3. SensorHealth checks residuals; faulty sensors are down-weighted (R increased ×100) before the update.
4. Every 60 s sim time: calibration, forecast, shelf life, root cause; if risk → what-if + alert.
5. Every 15 min sim time: append a Passport record.

## Disadvantages accepted
- Twin runs in the browser for v1: simple to deploy, but one tab = one truck. Port `src/twin` to a Node/Python service later if fleets are needed.
- Synthetic data can be questioned by judges; the validation panel and the hardware rig answer that.
