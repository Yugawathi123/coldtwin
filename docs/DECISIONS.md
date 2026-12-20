# Decisions and assumptions

## Data and layering
- The project was scaffolded by hand in the kit folder (`create-vite` expects an empty one).
- Values the specs mention but the kit's JSON lacked were added to `data/truck_params.json`.
- Formulas both sides know by design (capacity derate, solar gain, respiration) live in `src/physics.ts`.
- `src/decision/pipeline.ts` joins the layers in the order given in ARCHITECTURE.md.
- The twin receives the trip manifest (cargo, planned stops) and a mocked weather forecast (the scenario's ambient profile). It never sees faults.

## Twin
- "Baseline" insulation is `uaWall0WPerK`, not a learned first trip.
- Air-probe drift is found at thermostat switches: the unit cuts in and out on its own sensor at setpoint ± band, so the difference at a switch is our probe's bias. Kalman innovations alone follow a slow drift and miss it. On real hardware this needs the unit's thermostat to be independent of our probe.
- A detected drift stays flagged until the trip is restarted.
- Compressor health below `healthWatch` (0.85) warns of early wear; below `healthLow` (0.6) is failing, as the spec says.
- A unit is called "off" only when air is above setpoint + 2 × band, because a normal off phase reaches setpoint + band.
- FFT amplitudes use a Hann window. Bursts that contain the start-up surge are ignored.

## Decisions layer
- "Re-order drops" hands the consignment with the least life left over at the next stop. It needs two or more consignments.
- A diverted truck is held at setpoint once it reaches the (mocked) cold store.
- Only pre-cool can be applied; the other options are advice.

## Passport
- The QR link carries the trip ID, latest hash, record count and data source, so its size does not grow with the trip. The reader compares the hash with the operator's copy. It is tamper-evident; it does not prove who made the record. Sign the hash before treating it as evidence.

## Validation
- `src/validation/` is the only app code that sees both the simulator and the twin. It runs in its own worker.
- Uncertainty settings (`estimator`, `sensorHealth.switchSigmaC`) were tuned on random seeds from 20000 up and are reported on seeds from 5000 up.
- A constant probe bias is invisible to a Kalman filter, so `probeBiasSigmaC` is added to the reported σ. The two-node model itself is unchanged.
- The stress test also loads cargo off its setpoint (`stress.loadSigmaC`); set it to 0 to remove that.
- "Calibrated from data" means the trip has cut a parameter's starting uncertainty by at least a quarter.

## Dashboard look
- Layout follows the reference sites (TagBox, Tessol, Sensitech): a utility strip with the simulation controls, a header with top navigation, and a photo banner with key figures on every screen.
- Photos come from Wikimedia Commons under CC0 or CC BY / BY-SA licences, not from Google Images, whose results are mostly copyrighted. They are stored in `public/img/` and credited in the page footer (`src/ui/photos.ts`).
- Every animation stops when the operating system asks for reduced motion.

## Fleet setup
- Trucks, cargo and custom products are entered on the Fleet setup screen and saved in the browser's localStorage. The three demo trucks are only the first-run default. Saved setups are checked again when the app loads.
- Built-in products come from `data/products.json` and cannot be edited there; custom products are added alongside them. A custom product still on a truck cannot be deleted.
- A setpoint outside a product's safe range is a warning, not an error, because mixed loads are a real compromise.
- Live (MQTT) trucks have no stop plan or weather feed yet, so their forecasts hold the measured ambient temperature. Fault injection and Validation are simulator-only.
- One browser tab runs the whole fleet. A shared fleet across users needs a server (see ARCHITECTURE.md).

## Submission evidence (19 December 2026)

- The power cut lasts 120 minutes instead of 40, so one built-in trip really leaves its safe range and the early warning can be shown.
- Mature-green tomato is now 13 to 15 °C with a 13.5 °C setpoint. It was 10 to 15 °C, but USDA Handbook 66 (p. 583) reports chilling injury below 13 °C.
- The compressor cause no longer says "divert": What-if ranks the options, and the two could contradict each other.
- `scripts/evidence.ts` uses seeds 90000 to 90019, separate from tuning (20000+) and the stress test (5000+).
