import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApiServer } from './index.js';

async function startTestServer(t, options = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'pyrotech-api-'));
  const server = createApiServer({ dbPath: join(directory, 'test.sqlite'), deviceToken: 'test-device-secret', mapAdminToken: 'test-map-secret', ...options });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(directory, { recursive: true, force: true });
  });
  return `http://127.0.0.1:${server.address().port}`;
}

test('health and latest telemetry are empty before a device posts data', async (t) => {
  const baseUrl = await startTestServer(t);
  const health = await fetch(`${baseUrl}/api/health`).then((response) => response.json());
  const latest = await fetch(`${baseUrl}/api/telemetry/latest`).then((response) => response.json());
  assert.equal(health.ok, true);
  assert.equal(health.telemetryCount, 0);
  assert.equal(latest.telemetry, null);
});

test('device token protects ingestion and accepted telemetry persists', async (t) => {
  const baseUrl = await startTestServer(t);
  const payload = {
    deviceId: 'PYR-UNIT-01',
    capturedAt: '2026-12-19T10:30:00.000Z',
    sensors: { flameLeft: 0.1, flameCenter: 0.4, mq2: 312, dhtTemperature: 26.5 },
    detections: [{ className: 'fire', modelConfidence: 0.72 }],
  };
  const denied = await fetch(`${baseUrl}/api/telemetry`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
  });
  assert.equal(denied.status, 401);

  const accepted = await fetch(`${baseUrl}/api/telemetry`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-device-token': 'test-device-secret' },
    body: JSON.stringify(payload),
  });
  assert.equal(accepted.status, 201);
  const latest = await fetch(`${baseUrl}/api/telemetry/latest`).then((response) => response.json());
  assert.equal(latest.telemetry.deviceId, 'PYR-UNIT-01');
  assert.equal(latest.telemetry.sensors.flameCenter, 0.4);
  assert.equal(latest.telemetry.detections[0].modelConfidence, 0.72);
});

test('ingestion rejects unknown sensor fields and invalid model confidence', async (t) => {
  const baseUrl = await startTestServer(t);
  const response = await fetch(`${baseUrl}/api/telemetry`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-device-token': 'test-device-secret' },
    body: JSON.stringify({ deviceId: 'PYR-UNIT-01', sensors: { madeUpSensor: 100 } }),
  });
  assert.equal(response.status, 400);

  const invalidConfidence = await fetch(`${baseUrl}/api/telemetry`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-device-token': 'test-device-secret' },
    body: JSON.stringify({ deviceId: 'PYR-UNIT-01', sensors: { flameLeft: 0.2 }, detections: [{ className: 'fire', modelConfidence: 2 }] }),
  });
  assert.equal(invalidConfidence.status, 400);
});

test('incidents are accepted as explicit device events without a server-side confidence formula', async (t) => {
  const baseUrl = await startTestServer(t);
  const response = await fetch(`${baseUrl}/api/incidents`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-device-token': 'test-device-secret' },
    body: JSON.stringify({
      deviceId: 'PYR-UNIT-01',
      type: 'multi-sensor-review',
      reason: 'Device-reported event; operator review required.',
      evidence: { source: 'embedded-controller' },
    }),
  });
  assert.equal(response.status, 201);
  const list = await fetch(`${baseUrl}/api/incidents`).then((result) => result.json());
  assert.equal(list.incidents.length, 1);
  assert.equal(list.incidents[0].type, 'multi-sensor-review');
});

test('facility imports require map-admin auth and nearby fire results are distance ordered', async (t) => {
  const baseUrl = await startTestServer(t);
  const dataset = {
    type: 'FeatureCollection',
    sourceName: 'test facilities',
    attribution: 'Test fixture only',
    sourceDate: '2026-12-19',
    features: [
      { type: 'Feature', id: 'station-near', properties: { name: 'Near fire station', facilityType: 'fire_station' }, geometry: { type: 'Point', coordinates: [0.01, 0] } },
      { type: 'Feature', id: 'station-far', properties: { name: 'Far fire station', facilityType: 'fire_station' }, geometry: { type: 'Point', coordinates: [0.15, 0] } },
      { type: 'Feature', id: 'hospital-near', properties: { name: 'Nearby hospital', facilityType: 'hospital' }, geometry: { type: 'Point', coordinates: [0.001, 0] } },
    ],
  };
  const denied = await fetch(`${baseUrl}/api/map/facilities/import`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(dataset),
  });
  assert.equal(denied.status, 401);

  const imported = await fetch(`${baseUrl}/api/map/facilities/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-map-admin-token': 'test-map-secret' },
    body: JSON.stringify(dataset),
  });
  assert.equal(imported.status, 201);
  const nearby = await fetch(`${baseUrl}/api/map/nearby?latitude=0&longitude=0&disasterType=fire&radiusKm=25`).then((response) => response.json());
  assert.equal(nearby.facilities.length, 2);
  assert.equal(nearby.facilities[0].name, 'Near fire station');
  assert.match(nearby.method, /straight-line distance/);
});

test('map incidents validate coordinates and persist their disaster category', async (t) => {
  const baseUrl = await startTestServer(t);
  const response = await fetch(`${baseUrl}/api/map/incidents`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-map-admin-token': 'test-map-secret' },
    body: JSON.stringify({ type: 'flood', title: 'Rising water report', latitude: 23.7, longitude: 90.4, notes: 'Operator reported' }),
  });
  assert.equal(response.status, 201);
  const listed = await fetch(`${baseUrl}/api/map/incidents`).then((result) => result.json());
  assert.equal(listed.incidents[0].type, 'flood');
  assert.equal(listed.incidents[0].latitude, 23.7);
});
