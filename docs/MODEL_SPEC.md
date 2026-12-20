# Model specification

All parameter values come from `data/truck_params.json` and `data/products.json`. Starting values are engineering estimates and should be tuned; they are not measured data.

## 1. Simulator "true" model (src/sim)

Two thermal nodes: compartment air `Ta` and cargo core `Tc`. Integrate with RK4 or explicit Euler at dt = 1 s.

```
Ca · dTa/dt = UAwall·(Tamb − Ta) + UAdoor·door·(Tamb − Ta) + hA·(Tc − Ta) − Qcool + Qsolar
Cc · dTc/dt = hA·(Ta − Tc) + Qresp
```
- `Ca` = air + inner wall thermal mass (J/K); `Cc` = cargo mass × cp.
- `door` = 0/1. Door adds infiltration `UAdoor` (much larger than UAwall).
- `Qsolar` = solarGain × sunFactor(time of day), 0 at night.
- `Qresp` = product respiration heat (W/kg) × cargo mass; grows with Q10 of the product: `Qresp = q0·Q10^((Tc − Tref)/10)`.
- Insulation ageing: `UAwall = UAwall0 · (1 + insulationDegradation)`.

### Refrigeration unit
- Thermostat on air temperature with hysteresis: ON if `Ta > setpoint + band`, OFF if `Ta < setpoint − band`.
- `Qcool = compressorOn · QcoolNom · (1 − 0.6·wear) · capacityDerate(Tamb)`, with `capacityDerate = 1 − 0.01·max(0, Tamb − 30)`.
- Power cut fault: `Qcool = 0`, current = 0.
- Compressor current (sampled at 1 kHz in bursts of 1024 samples every 60 s, for FFT):
  `i(t) = Irms·√2·sin(2π·50t) + h3·sin(2π·150t) + h5·sin(2π·250t) + noise`
  with `Irms = Inom·(1 + 0.25·wear)`, `h3 = 0.03·Irms·(1 + 8·wear)`, `h5 = 0.02·Irms·(1 + 5·wear)`, plus a startup surge of 4×Inom for 0.5 s at each start.
  Also emit `currentRmsA` every tick.

### Ambient
`Tamb(t)` = scenario profile (piecewise linear, °C), plus optional heatwave segments.

## 2. Sensor model and faults (src/sim)
Each probe: `meas = true + bias + driftRate·t + N(0, σnoise)`, rounded to 0.0625 °C (DS18B20 resolution).
Faults (injectable from scenarios or UI buttons):
- `stuck`: value frozen at last reading
- `drift`: driftRate set (e.g. 0.5 °C/h)
- `bias`: constant offset
- `dropout`: value `null`
- `spike`: random ±10 °C for single samples
Probes: `airProbe` (return air), `coreProbe` (one pallet centre, optional), `ambientProbe`. The simulator also keeps a **hidden** true core temperature for the door-end pallet for validation.

## 3. Estimator (src/twin/estimator.ts)
Linear Kalman filter on the discretised model.
- State `x = [Ta, Tc]ᵀ` (optionally augmented with `bAir`, the air probe bias, as a random walk).
- Inputs `u = [Tamb, door, compressorOn]`; Qcool and UA use the **twin's own calibrated values**, not the simulator's.
- `A = I + dt·[[−(UA+UAdoor·door+hA)/Ca, hA/Ca],[hA/Cc, −hA/Cc]]`.
- Process noise `Q = diag(qa, qc)`; measurement noise `R` per probe from params.
- Measurements available: air always; core if a core probe exists.
- Output: `tAir, tCore, σAir, σCore` (σ = √P diagonal). The UI shows `±2σ` bands.
- When a sensor is flagged faulty (section 6), multiply its R by 100 for that update.

## 4. Online calibration (src/twin/calibration.ts)
- Every 60 s, fit `UAwall` and `QcoolEff` with recursive least squares on the air-node equation using the last 30 min (only when the door is closed).
- `insulationIndex = UAwall_est / UAwall_baseline` (baseline = first healthy trip). > 1.3 = degraded.
- `coolingEfficiency = QcoolEff_est / QcoolNom`. < 0.7 = cooling problem.

## 5. Forecaster (src/twin/forecast.ts)
Run the twin model forward 60 min from the current state using the ambient forecast and door plan (scheduled stops from the route). Propagate covariance with the same A, Q to get a growing band. Output arrays every 1 min: `tAir, tCore, σ`. Flag `excursionEtaMin` = first time `tCore` crosses the product limit.

## 6. Sensor health (src/twin/sensorHealth.ts)
For each probe, residual `r = measured − predicted` (innovation) and normalised `z = r/√S`.
- `spike`: |z| > 6 for one sample
- `stuck`: variance of the last 20 readings = 0 while the predicted temperature changes > 0.5 °C
- `drift`: CUSUM on z exceeds threshold h = 8 over ≥ 20 min, with the other probe consistent with the model
- `dropout`: null for > 3 samples
Output per probe: `status ∈ {ok, suspect, faulty}`, `type`, `confidence`.

## 7. Compressor health (src/twin/compressorHealth.ts)
On each 1024-sample burst: FFT (radix-2), take magnitudes at 50/150/250 Hz.
- `thd = √(h3² + h5²)/h1`
- `healthScore = clamp(1 − (thd − thdBaseline)/0.25, 0, 1)` combined with `Irms` rise vs baseline.
- Also compute duty cycle over last 60 min. Duty > 0.9 with `Ta` above setpoint = overloaded or failing.

## 8. Shelf life (src/twin/shelfLife.ts)
Per product in `products.json`:
- Rate relative to reference: `k = Q10^((Tcore − Tref)/10)` for `Tcore ≥ Tref`; below the chilling limit, add a chilling penalty `k += chillPenalty·(chillLimit − Tcore)`.
- Consumed life: `used += k · dt / (shelfLifeRefDays·86400)`; `RSLdays = (1 − used)·shelfLifeRefDays / k_now_avg`.
- Vaccines: `freezeExposureMin` counts minutes with `Tcore < freezeLimit`; any > `freezeToleranceMin` = "potency at risk".
- Uncertainty: propagate ±2σ core temperature → RSL range (run the calc at Tcore ± 2σ).

## 9. Root cause (src/decision/rootCause.ts)
Each cause gets a score 0–1 from evidence; normalise with softmax (temperature 0.3) to a confidence. Show top cause, its confidence and the evidence list.

| Cause | Evidence |
| --- | --- |
| Door open | door = 1, dTa/dt > 0.5 °C/min, current normal |
| Compressor failing | healthScore < 0.6 or coolingEfficiency < 0.7, duty > 0.9, Ta rising with compressor ON |
| Power cut / unit off | currentRms ≈ 0 for > 2 min while Ta > setpoint + band |
| Insulation degraded | insulationIndex > 1.3, door closed, compressor healthy |
| High ambient load | Tamb > designAmbient, duty > 0.9, healthScore ok |
| Sensor fault | sensorHealth = faulty on the probe driving the alarm |
| Overloaded / warm loading | Tc estimate far above Ta at trip start, decaying |

## 10. What-if recovery (src/decision/whatIf.ts)
From the current twin state, simulate 4 h for each option and compare:
1. Continue as planned
2. Pre-cool: setpoint −1.5 °C (within product minimum) before predicted heat load
3. Re-order drops: highest-risk consignment first
4. Divert to nearest cold store (mocked list in scenarios.json, with extra travel minutes)
5. Keep doors shut / minimise stop time
Score = shelf-life days saved (sum over consignments) − cost penalty (detour minutes × costPerMin). Show ranked options with predicted core curve and RSL for each.

## 11. Alerts (src/decision/alerts.ts)
Raise an alert only if forecast core temperature crosses the product limit within 60 min **with ≥ 70% probability** (using σ), or a sensor/compressor fault is detected. Door blips that do not move core temperature do not alert. Each alert: cause, confidence, recommended action, ETA.

## 12. Freshness Passport (src/decision/passport.ts)
Every 15 min: record `{t, tCore, σ, rsl, alerts, source}`; `hash = SHA-256(prevHash + JSON(record))`. At trip end: final hash + QR code (use `qrcode` npm package) linking to a passport summary (trip ID, latest hash, record count, source). Show "Chain intact" if the chain re-computes correctly; editing any record breaks it (demo button "Tamper a record").
