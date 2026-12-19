// PyroTECH Sensor Acquisition Node (Skeleton)
// Target: Arduino UNO R4 WiFi
// Safety: Physical actuator outputs remain disabled by default.

#include <Arduino.h>

static const unsigned long SAMPLE_INTERVAL_MS = 1000;
unsigned long lastSampleMs = 0;
unsigned long sequenceNumber = 0;

void setup() {
  Serial.begin(115200);
  // Configure sensor pins and hardware interlocks here before deployment.
}

void loop() {
  unsigned long now = millis();
  if (now - lastSampleMs < SAMPLE_INTERVAL_MS) {
    return;
  }
  lastSampleMs = now;

  // Placeholder acquisition frame matching backend TelemetryIn schema.
  // Replace analog/digital reads with calibrated hardware drivers.
  Serial.print("{\"deviceId\":\"UNO-R4-01\",\"sequence\":");
  Serial.print(sequenceNumber++);
  Serial.println(",\"sensors\":{\"flameLeft\":0.0,\"flameCenter\":0.0,\"flameRight\":0.0}}");
}
