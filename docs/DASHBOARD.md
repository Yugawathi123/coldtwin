# ColdTwin dashboard: what it does today

A self-contained description of the current dashboard, written to be pasted into a chat when planning further development. Status as of 19 December 2026.

## 1. Summary

ColdTwin is a digital twin of a refrigerated truck: the compartment, the refrigeration unit and the cargo. Ordinary loggers report air temperature. ColdTwin estimates the temperature in the **core of the cargo**, says how sure it is, explains the likely cause of a problem, predicts remaining shelf life and ranks recovery actions.

- **Built for:** NLDSL DigiTwin Grand Challenge, digital twin track.
- **Type:** web app that runs entirely in the browser. There is no server, database or login.
- **Data today:** a physics simulator. Live ESP32 trucks can be added over MQTT, and that path has been tested with a local MQTT broker and made-up messages, not yet with real hardware.
- **Stack:** React, TypeScript, Vite, Zustand, Recharts, Leaflet, mqtt.js, Vitest.

## 2. How it works

```
Simulator (Web Worker)  or  ESP32 over MQTT
                 |
        one shared message format, every 5 s
                 |
Twin:      estimate, calibrate, check sensors, forecast, shelf life
                 |
Decision:  root cause, alerts, what-if options, passport
                 |
Dashboard: 8 screens
```

The twin never sees the simulator's faults or true temperatures. It receives only the messages a real truck would send, plus trip information (cargo, and for simulated trucks the planned stops and a mock weather forecast).

**Input signals:** air, cargo-core (optional) and ambient temperature, humidity, door switch, compressor on/off, compressor current (RMS, plus a 1,024-sample burst each minute), GPS position, speed and setpoint. Humidity is logged only; the twin does not use it.

## 3. Screens

| Screen | What the user sees | What the user can do |
|---|---|---|
| **Control tower** | Card per truck: status, top cause with confidence, worst shelf life, excursion risk in the next 60 min. Map with positions and travelled path. Fleet totals. | Open a truck |
| **Truck twin** | Top view of the compartment, cause with evidence and action, alerts, temperature chart with ±2σ band and 60 min forecast | Inject 8 faults (simulated trucks only) |
| **Shelf life** | Per consignment: days left with a range, quality risk, freezing and chilling exposure, ageing-rate chart | Pick a consignment |
| **What-if** | Five recovery options simulated 4 hours ahead and ranked | Apply the pre-cool setpoint; the other options are advice |
| **Sensors & equipment** | Probe health, compressor health score, current spectrum, cooling capacity, insulation index, residuals | View only |
| **Passport** | Tamper-evident record every 15 min, chained with SHA-256, with its data source. The QR code carries the trip ID, latest hash, record count and source | Tamper with a record to see verification fail, then restore it |
| **Validation** | Stress test with model mismatch, simulator consistency check, and the selected simulated truck against its hidden true temperature | Run all 8 trips in the browser |
| **Fleet setup** | Trucks, cold stores, products, alert webhook, and the source and confidence of each value | Add, edit and remove trucks and cold stores; add and delete custom products; note references; set the webhook |

**On every screen:** truck selector, live/synthetic badge, connection status and trip time. Simulated trucks also have trip, speed (1× to 600×), pause and restart controls.

## 4. Features in detail

### Twin
- **Cargo-core estimate:** a Kalman filter on a two-part heat model (air and cargo). It works without a core probe, with a wider uncertainty band.
- **Self-calibration:** learns each truck's insulation loss and cooling capacity while it drives.
- **Forecast:** 60 minutes ahead, with the probability and time of leaving the safe range.
- **Sensor self-check:** detects dropout, stuck readings, spikes and slow drift, and gives faulty probes less weight.
- **Compressor health:** frequency analysis of the motor current, giving a score from 0 to 1. Below 0.85 is early wear; below 0.6 is failing.
- **Shelf life:** Q10 ageing model with a range taken from the temperature uncertainty. Includes chilling damage, and freezing limits for milk and vaccines.

### Decisions
- **Root cause:** rules turn evidence into ranked causes with a confidence: door open, compressor failing, power cut, insulation degraded, high ambient load, sensor fault, warm loading.
- **Alerts:** raised when an excursion is at least 70% likely, or when a sensor, compressor or power fault is found. An optional webhook posts each new alert as JSON while the dashboard is open; it is not configured by default.
- **What-if options:** continue, pre-cool, re-order drops, divert to a cold store (if there is cold store data), keep doors shut. Ranked by shelf life saved, minus a cost for extra time.
- **Passport:** tamper-evident trip record. It detects changed records; it does not prove who created them.

### Fleet setup
- **Truck:** ID, data source (simulator or MQTT address), consignments with mass, setpoint, core probe yes/no (simulator).
- **Product:** setpoint, safe range, shelf life, Q10, respiration heat, optional chilling and freezing limits.
- **Cold store:** name, latitude and longitude. The detour time is estimated from the truck's position.
- **Sources:** every preset product and truck value shows its source, a confidence and a field for your own reference. Temperatures of banana, tomato, mango and vaccine cite USDA Handbook 66 or the CDC; everything else is marked as an engineering estimate. Insulation and cooling capacity show "Calibrated from data" once the twin has fitted them.
- Invalid entries are rejected with a message. A setpoint that does not suit every product gives a warning.
- Saved in the browser and restored after a reload.

### Built-in content
- **Products (5):** banana, tomato, mango, pasteurised milk, vaccine.
- **Simulated trips (8):** normal, door left open, compressor failing, heatwave with traffic jam, air probe drift, power cut, mixed-load freeze risk, worn door seals. All use one Chennai–Bengaluru route.
- **Demo trucks (3):** normal trip, failing compressor, power cut.

## 5. Accuracy so far (simulator only)

### Stress test with model mismatch

This is the result to quote. The twin is deliberately given wrong information:
- Insulation and cooling capacity start 15–25% wrong.
- Probes have Gaussian noise (σ 0.15 °C), a random constant bias (σ 0.15 °C) and a delay of 1–2 messages (5–10 s).
- Cargo is loaded off its setpoint (σ 0.5 °C). Without this, a twin with no core probe would start from the right answer.

Each trip was run 20 times with different random errors, with and without a core probe: 320 runs of 6 hours.

| Trip | Mean error, probe | Max, probe | Inside ±2σ, probe | Mean error, no probe | Max, no probe | Inside ±2σ, no probe |
|---|---|---|---|---|---|---|
| Normal trip | 0.145 °C | 0.63 °C | 93.3% | 0.336 °C | 0.86 °C | 100.0% |
| Door left open at a stop | 0.112 °C | 0.39 °C | 100.0% | 0.428 °C | 1.69 °C | 90.0% |
| Compressor slowly failing | 0.153 °C | 0.71 °C | 94.9% | 0.237 °C | 1.07 °C | 99.8% |
| Heatwave plus traffic jam | 0.120 °C | 0.90 °C | 90.0% | 0.470 °C | 1.24 °C | 91.7% |
| Air probe drifting | 0.112 °C | 0.68 °C | 95.0% | 0.515 °C | 1.86 °C | 81.0% |
| Power cut (2 hours) | 0.090 °C | 0.46 °C | 100.0% | 0.221 °C | 1.31 °C | 95.1% |
| Mixed load freeze risk | 0.128 °C | 0.77 °C | 88.2% | 0.359 °C | 1.93 °C | 95.0% |
| Worn door seals | 0.118 °C | 0.69 °C | 95.0% | 0.307 °C | 1.03 °C | 100.0% |
| **All trips** | **0.122 °C** | **0.90 °C** | **94.6%** | **0.359 °C** | **1.93 °C** | **94.1%** |

**How the band was tuned.** Before tuning, the band was far too narrow under these errors: about 40% of true values were inside it, with or without a probe. It was tuned on 960 separate runs (95–96% inside) and then checked on the runs above, which were not used for tuning.

**Before and after self-calibration**

| | Insulation error | Cooling capacity error | Mean core error, probe | Mean core error, no probe |
|---|---|---|---|---|
| Without self-calibration | about 20% (41% with worn seals) | about 20% | 0.122 °C | 0.362 °C |
| With self-calibration | 8–22%, typically 12% | 6–10% | 0.122 °C | 0.359 °C |

Read these with care:
- **Without a core probe, the twin adds little to knowing the loading temperature.** Cargo changes temperature very slowly, so an error at loading lasts most of the trip. Guessing the setpoint would already be about 0.4 °C off on average at loading. Measure the cargo once at loading, or fit a probe.
- **Self-calibration does not improve the current core estimate.** It corrects the insulation and cooling values, which are used for fault diagnosis, forecasts and what-if.
- **The worst case is a drifting air probe with no core probe:** the band holds the true value only 81% of the time.
- The stress test uses the same two-part heat model as the twin. A real truck will differ in ways this does not cover.
- The band suits the sensor bias and loading error assumed above. If the real ones are larger, it will be too narrow.

### Simulator consistency check

Clean sensors and the simulator's own starting values. This only shows that the code is consistent.

| | Mean error | Max error | Inside ±2σ |
|---|---|---|---|
| All 8 trips, core probe | 0.007 °C | 0.06 °C | 100% |
| All 8 trips, no core probe | 0.068 °C | 0.74 °C | 100% |

The band is sized for imperfect sensors, so 100% is expected here.

### Comparison with an air-temperature alarm

`npm run evidence` runs 320 more trips with random errors and writes the results to `evidence/`. The air alarm sounds when the measured air is more than 1 °C outside the product's range.

| | False alarms in 222 safe trips | Excursions missed (of 40) | Median warning |
|---|---|---|---|
| ColdTwin cargo alert | 0 | 0 | 49 min |
| Air alarm, instant | 222 | 0 | 92 min |
| Air alarm, 30 min delay | 40 | 0 | 59 min |

- All 40 excursions are power cuts, so other ways of losing cargo are untested.
- The air alarm warns earlier, but it also sounds on safe trips.
- In 34 of 280 trips a biased air probe was shown as "Sensor fault" for most of the trip and could hide the real cause.
- In 18 trips the fruit was loaded just below its limit; only 6 raised a cargo alert.

All 47 automated tests pass, including the stress test.

## 6. Live truck compared with simulated truck

| | Simulated | Live (MQTT) |
|---|---|---|
| Estimate, causes, alerts, shelf life, sensors, passport | Yes | Yes |
| Forecast and what-if | Uses planned stops and weather, marked "Demo data" | Assumes ambient stays as it is now; no stops known |
| Re-order drops | Yes, with two or more consignments | No benefit, because there is no stop plan |
| Divert to a cold store | Demo stores and your own | Only stores you entered; otherwise "No cold store data" |
| Fault injection, validation against truth, speed control | Yes | No |
| Apply setpoint | Changes the simulated unit | Publishes a command; the truck's controller must act on it |

## 7. Known problems

1. **The QR code opens on a phone only after the app is deployed on HTTPS.** On a laptop it points at `localhost`.
2. **A scanned passport cannot check itself.** The QR code no longer carries the records, so the reader compares the hash with the operator's Passport screen.
3. **A constant air-probe bias can still be reported as drift.** In tuning runs on trips without drift, this happened in 9 of 70 with a core probe and 2 of 70 without. A real drift was found in all 10 drift trips.
4. **The webhook works only with receivers that accept requests from a browser (CORS).** Some services need a small relay in between.

Fixed since the last version: wrong data source on scanned passports, QR code overflow on long trips, simulation controls on live trucks, demo cold stores offered to live trucks, the bundle size warning, and sideways overflow on phones.

## 8. Limits

- **Hardware:** no test yet with a real ESP32 or truck. Live data was tested with a local MQTT broker and made-up messages.
- **Shared use:** data stays in one browser. No accounts, roles or shared fleet.
- **History:** readings and trips are not stored; a reload starts them again.
- **Notifications:** webhook only, and only while the dashboard is open. WhatsApp and SMS need a service behind the webhook.
- **Demo data:** the route, stops and weather of simulated trucks, and the two built-in cold stores, are made up and labelled "Demo data". Live trucks use none of them, so they have no weather forecast or stop plan.
- **Cold store detour:** straight-line distance × 1.3 at 40 km/h, not a real route.
- **Unverified values:** truck values, shelf lives, Q10 and respiration heat are engineering estimates, marked as such. Only the product temperatures were checked.
- **One cargo temperature:** pallet temperatures in the top view are labelled "Interpolated, not measured".
- **Passport:** tamper-evident. It shows that a record was changed, not who made it.
- **One setpoint per truck:** no multi-compartment trucks.

## 9. Ideas for further development

These are options, not commitments.

**Before submission**
- Deploy on HTTPS and scan the QR code with a phone.
- Run one end-to-end test: ESP32, broker, dashboard.
- Decide how to present estimates without a core probe: add a loading-temperature entry, or recommend one probe per load.
- Stop a biased air probe from hiding another fault.

**Next**
- Validate against a small insulated box with a reference probe.
- Add a stop plan and weather feed for live trucks, and real cold-store locations.
- Connect the webhook to SMS or WhatsApp.
- Add a server with trip history, accounts and a shared fleet.
- Sign the passport so a buyer can check who issued it.

**Later**
- Separate temperature estimates for the front, middle and door end.
- Learn from many trips: maintenance prediction and fleet comparison.
- Energy, fuel and CO₂ reporting.

## 10. Questions to discuss

1. Which features matter most for the judging criteria, and which should be cut from the demo?
2. What is the cheapest convincing hardware test before the deadline?
3. Who is the first user: fleet operator, driver, or cargo owner? What does each need to see?
4. What makes this clearly different from existing cold-chain monitoring products?
5. What is the money case: spoilage avoided per truck against the cost of the hardware?
