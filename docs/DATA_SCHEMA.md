# Sensor message schema

The simulator and the real ESP32 send the same JSON. MQTT topic (later): `coldtwin/<truckId>/telemetry`. Commands: `coldtwin/<truckId>/cmd`.

```json
{
  "v": 1,
  "truckId": "TN-01-RF-0001",
  "ts": 1765990000,
  "tAirC": 4.31,
  "tCoreC": 5.12,
  "tAmbC": 36.5,
  "rhPct": 82,
  "door": 0,
  "compressorOn": 1,
  "currentRmsA": 6.4,
  "currentBurst": null,
  "lat": 13.0827,
  "lon": 80.2707,
  "speedKmh": 42,
  "setpointC": 4.0,
  "source": "synthetic"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| v | int | schema version |
| ts | int | Unix seconds (sim time for synthetic) |
| tAirC, tCoreC, tAmbC | number or null | null = no reading; tCoreC may be absent if no core probe |
| rhPct | number or null | relative humidity; logged only, not used by the twin |
| door | 0/1 | reed switch |
| compressorOn | 0/1 | from current > threshold on hardware |
| currentRmsA | number | clamp-on sensor |
| currentBurst | number[] or null | 1024 samples at 1 kHz, sent once per minute |
| lat, lon, speedKmh | number or null | GPS or simulated route |
| source | "synthetic" or "esp32" | UI shows a badge |

Command message:
```json
{ "v": 1, "type": "setpoint", "valueC": 2.5, "reason": "pre-cool before predicted heat load" }
```

Validation-only (simulator only, never sent by hardware): `truth: { tAirC, tCoreC, tCoreDoorEndC, wear, uaWall }`.
