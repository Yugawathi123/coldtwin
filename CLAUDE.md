# ColdTwin – project rules for Claude Code

## What this is
A digital twin of a refrigerated truck compartment, its refrigeration unit and its cargo. It estimates unmeasured cargo temperature, explains the cause of problems, predicts shelf life with confidence, checks its own sensors and ranks recovery actions. Hackathon: NLDSL DigiTwin Grand Challenge (digital twin track).

## Stack
- Vite + React 18/19 + TypeScript (strict)
- Zustand for state, Recharts for charts, plain CSS modules (no UI kit needed)
- Vitest for tests
- Web Worker for the simulator
- Later: mqtt.js over WebSocket for real ESP32 data

## Folder layout
```
src/
  sources/      DataSource interface, SyntheticSource (worker), MqttSource (stub)
  sim/          "true" physics model + fault injection (simulator only, never imported by twin/)
  twin/         estimator, calibration, forecast, sensorHealth, compressorHealth, shelfLife
  decision/     rootCause, whatIf, alerts, passport
  store/        Zustand stores
  ui/           components and screens
  data/         imports of /data/*.json
tests/
docs/
data/
```

## Hard rules
1. `src/twin/` and `src/decision/` never import from `src/sim/`. The twin only sees `SensorMessage` objects (docs/DATA_SCHEMA.md), exactly like with real hardware. The simulator's hidden truth is exposed only to the validation panel.
2. All parameters live in `data/*.json`.
3. Units: °C, W, J, seconds, A. Name variables with units where useful (`tAirC`, `qCoolW`).
4. Every estimate has an uncertainty (σ) and every root cause has a confidence (0–1).
5. Keep functions pure and testable. No `any`.
6. Commit after each milestone in PROMPT.md.
