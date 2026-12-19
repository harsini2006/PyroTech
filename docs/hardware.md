# PyroTECH Hardware Overview

## Sensor Channels
1. Directional Flame IR Array (`flame_left`, `flame_center`, `flame_right`)
2. MQ-2 Smoke/Gas Sensor (`mq2`, raw uncalibrated reading)
3. DHT11 Ambient Temperature & Humidity (`dht_temperature`, `humidity`)
4. DS18B20 Temperature Probe (`ds18b20`)
5. Ultrasonic Distance (`ultrasonic_distance_cm`)
6. Water Tank Level (`water_tank_level_percent`) & Float Switch (`float_switch_state`)
7. Battery Voltage (`battery_voltage`)
8. Camera / YOLO Visual Detections (`detections`)

## Safety Policy
- Physical actuator endpoints (motors, water pump, emergency stop) are disabled in software (`physical_commands_enabled = false`).
- All simulated telemetry is explicitly labeled `dataOrigin: "SIMULATED"` and kept separate from `HARDWARE_REPORTED` records.
