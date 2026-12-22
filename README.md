# ColdTwin

A digital twin of a refrigerated truck: compartment, refrigeration unit and cargo. It estimates cargo-core temperature, explains problems, predicts shelf life with uncertainty, checks its own sensors and ranks recovery actions. **The demo fleet is synthetic; live ESP32 trucks can be added from the dashboard** (NLDSL DigiTwin Grand Challenge).

Team Pulse Pair: Yugawathi E, Venkadalakshmi R

![Truck twin screen](screenshots/2-truck-twin.png)

## Results (simulated trips only)

| Test | Result |
|---|---|
| Warning before vaccines passed 8 °C in a 2-hour power cut | All 40 trips, median 49 minutes ahead |
| False cargo alarms in 222 safe trips | ColdTwin 0; air alarm with a 30-minute delay 40 |
| Average error of the cargo temperature estimate | 0.12 °C with a cargo probe, 0.36 °C without |

The first two rows come from `npm run evidence`, the last from the stress test in `tests/stress.test.ts`. Nothing has been tested on a real truck, and the hardware is designed but not built.

## Run

Needs Node.js.

```
npm install
npm run dev       # http://localhost:5173
npm test
npm run evidence  # ColdTwin against an air-temperature alarm; writes evidence/
npm run build     # static site in dist/
npm run preview
```

`?speed=600&screen=twin` opens the app at a given speed and screen.

## Deploy

`dist/` is a static site. On Vercel or Netlify, import the repository with build command `npm run build` and output directory `dist`. The Passport QR code points at the address the app is served from, so it only scans from a phone once deployed.

## Adding trucks, cargo and real sensors

Open **Fleet setup**:

- **Add a truck:** give it an ID, pick the data source and list its consignments (product and mass) and the setpoint.
  - *Simulator:* choose a simulated trip (route, weather and faults).
  - *Live sensors:* enter the MQTT broker WebSocket URL (`ws://` or `wss://`). The twin reads `coldtwin/<truck ID>/telemetry` (format in `docs/DATA_SCHEMA.md`) and sends setpoint advice to `coldtwin/<truck ID>/cmd`. A core probe is used if the messages carry `tCoreC`.
- **Add a cold store:** name, latitude and longitude. Live trucks are only offered stores entered here.
- **Add compartments:** product details in respective compartment along with the safe temperature range.
- **Alert webhook (optional):** posts JSON to your URL when an alert fires, while the dashboard is open.
- **Add a product:** setpoint, safe range, shelf life, Q10, respiration heat and optional chilling and freezing limits.

Trucks and products are saved in the browser and come back after a reload. Every screen works the same for live and simulated trucks, except fault injection and Validation, which need the simulator.

## Demo script

1. Control tower: three trucks, one with a failing compressor and one with a power cut.
2. Truck twin: press a fault button and watch the cause panel and timeline marker.
3. Sensors & equipment: air-probe drift detection and the compressor current spectrum.
4. What-if: compare recovery options and apply the pre-cool setpoint.
5. Passport: tamper with a record and watch verification fail.
6. Validation: run the stress test with model mismatch (start it early; it takes a minute or two).

## Folders

| Folder | What it holds |
|---|---|
| `src/twin/` | Cargo estimate, calibration, forecast, sensor and compressor health, shelf life |
| `src/decision/` | Root cause, what-if, alerts, trip passport |
| `src/sim/` | Simulator and fault injection |
| `src/sources/` | Simulated and live (MQTT) data sources |
| `src/ui/`, `src/store/` | Dashboard screens and state |
| `src/validation/` | Compares the estimate with the simulator's true values |
| `data/` | Parameters for trucks, products and trips |
| `tests/` | 47 automated tests |
| `scripts/`, `evidence/` | Alarm comparison and its results |
| `hardware/` | KiCad wiring diagram and parts list for the ESP32 sensor box |
| `docs/`, `screenshots/` | Design documents and dashboard pictures |

More in `docs/ARCHITECTURE.md`. `src/twin/` and `src/decision/` only see `SensorMessage` objects, so `MqttSource` (tested with a local broker, not yet with an ESP32) can replace `SyntheticSource`. Parameters are in `data/*.json`; assumptions are in `docs/DECISIONS.md`.

## Limits

- Parameters are engineering estimates, not measurements. Only the product temperature limits have been checked against a source (see `data/products.json`).
- The simulator and the twin share the same model structure. The stress test adds wrong starting values and imperfect sensors, but a real truck will still differ.
- Screenshots are in `screenshots/`. Photos are from Wikimedia Commons; credits are in the page footer.
