# UI specification

Look: a real product, not a student project. Dark navy sidebar, white content, one accent (teal), status colours green/amber/red only for status. Font: Inter. Every chart shows time on x, °C on y, and a shaded ±2σ band.

## Layout
Top bar: truck selector, scenario picker, sim speed (1x, 10x, 60x, 600x), play/pause, "Synthetic data" badge.
Left nav: Control tower · Truck twin · Shelf life · What-if · Sensors & equipment · Passport · Validation.

## Screens
1. **Control tower (fleet):** cards per truck (3 synthetic trucks): status, top cause, worst RSL, ETA to excursion. Map (Leaflet) with route and position.
2. **Truck twin:** 2D compartment drawing (top view, 3×4 pallet grid) coloured by estimated temperature; door and compressor icons animate. Live chart: measured air, estimated core with band, setpoint, ambient. Forecast continues as a dashed line with a widening band. Cause panel: top cause, confidence bar, evidence list.
3. **Shelf life:** table per consignment: product, RSL days (range), quality risk (Low/Med/High), freeze or chill exposure minutes. Click → product curve.
4. **What-if:** ranked recovery options as cards: action, shelf life saved, extra minutes, predicted core curve overlay. Button "Apply" (sends setpoint command to the simulator).
5. **Sensors & equipment:** per probe status (ok/suspect/faulty) with residual chart; compressor health score, FFT spectrum bar chart (50/150/250 Hz), duty cycle; insulation index trend.
6. **Passport:** hash chain table, "Chain intact" badge, QR code, "Tamper a record" demo button.
7. **Validation:** twin core estimate vs hidden truth chart; MAE, max error, % inside band.

Fault-injection drawer (on Truck twin): buttons Door open 5 min · Compressor wear +0.3 · Power cut 10 min · Insulation +50% · Heatwave +8 °C · Air probe stuck · Air probe drift · Core probe dropout. Each injected fault shows on the timeline as a marker, so judges see the twin detect it.
