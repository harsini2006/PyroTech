# PyroTECH Arduino Sensor Node

Firmware workspace for the Arduino UNO R4 WiFi sensor acquisition bridge.

## Responsibilities
- Sample flame IR (left, centre, right), MQ-2 smoke/gas, DHT11 temperature/humidity, DS18B20 temperature, ultrasonic distance, water tank level, float switch, and battery voltage.
- Emit structured JSON frames over serial/HTTP to the Raspberry Pi or FastAPI backend (`POST /api/sensors/telemetry`).
- Maintain hardware safety interlocks: physical actuators (motors and water pump) remain disabled until explicit hardware verification and interlocks are configured.

## Files
- `src/pyrotech_sensor_node.ino`: Sensor acquisition and JSON telemetry frame skeleton.
