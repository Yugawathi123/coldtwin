# Prompt to paste into Claude Code

Copy everything below the line into Claude Code, run from an empty folder that contains this kit (CLAUDE.md, docs/, data/).

---

Build **ColdTwin**, a digital twin web app for refrigerated (reefer) trucks, running on synthetic sensor data for now. Real ESP32 sensor data will replace the synthetic source later without changing the twin or the UI.

Read these files first and follow them exactly:
- `CLAUDE.md`: rules, stack and folder layout
- `docs/ARCHITECTURE.md`: layers and modules
- `docs/MODEL_SPEC.md`: physics equations, Kalman filter, shelf life, root cause, what-if
- `docs/DATA_SCHEMA.md`: the sensor message format (shared by simulator and real hardware)
- `docs/UI_SPEC.md`: dashboard screens
- `data/products.json`, `data/scenarios.json`, `data/truck_params.json`

Work in these milestones. After each one, run `npm run build` and `npm test`, fix all errors, then `git commit` with a clear message. Stop and show me a summary after each milestone.

1. **Setup:** Vite + React + TypeScript project, folder layout from CLAUDE.md, Vitest, Zustand, Recharts. Add the `DataSource` interface and an empty `SyntheticSource`.
2. **Simulator:** the "true" truck model from MODEL_SPEC section 1 with thermostat, door, compressor wear, insulation, ambient profile, respiration heat, and sensor faults (section 2). Runs in a Web Worker at adjustable speed (1x to 600x). Loads scenarios from `data/scenarios.json`. Unit tests: steady state reaches setpoint; door open raises air temperature faster than cargo temperature.
3. **Twin core:** Kalman estimator (section 3), online calibration and insulation index (section 4), forecaster (section 5), sensor health (section 6), compressor health (section 7), shelf life (section 8). Twin code must be pure TypeScript functions in `src/twin/` with no React imports. Unit tests for each module.
4. **Decision layer:** root-cause engine (section 9), what-if recovery simulator (section 10), alert manager (section 11), Freshness Passport hash chain using Web Crypto SHA-256 (section 12).
5. **Dashboard:** all screens in UI_SPEC.md. Scenario picker, speed control, and live fault-injection buttons.
6. **Validation panel:** compare the twin's estimated cargo-core temperature with the simulator's hidden true value; show MAE, max error and % of time inside the confidence band.
7. **Polish:** README with run steps, screenshots folder, `npm run build` produces a static site that deploys to Vercel or Netlify. Add `MqttSource` stub (mqtt.js over WebSocket) that follows DATA_SCHEMA, not yet connected.

Rules:
- Never hard-code a number that belongs in `data/*.json`.
- Every estimate shown in the UI must show its confidence or uncertainty.
- Mark all synthetic data clearly in the UI ("Synthetic data" badge).
- If a requirement is unclear, choose the simplest option and write the assumption in `docs/DECISIONS.md`.
