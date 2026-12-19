import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
if (existsSync(resolve(projectRoot, '.env')) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(resolve(projectRoot, '.env'));
}

const sensorKeys = new Set([
  'flameLeft', 'flameCenter', 'flameRight', 'mq2',
  'dhtTemperature', 'humidity', 'ds18b20',
]);
const maxBodyBytes = 64 * 1024;
const maxGeoJsonBytes = 5 * 1024 * 1024;
const facilityTypes = new Set([
  'fire_station', 'hospital', 'ambulance_station', 'police',
  'disaster_response', 'hazmat_response',
]);
const disasterTypes = new Set([
  'fire', 'wildfire', 'smoke', 'gas_leak', 'hazmat', 'explosion',
  'road_accident', 'medical', 'flood', 'earthquake', 'landslide',
  'structural_collapse', 'other',
]);
const facilityTypesByDisaster = {
  fire: ['fire_station'],
  wildfire: ['fire_station', 'disaster_response'],
  smoke: ['fire_station'],
  gas_leak: ['fire_station', 'hazmat_response'],
  hazmat: ['hazmat_response', 'fire_station'],
  explosion: ['fire_station', 'hazmat_response', 'hospital'],
  road_accident: ['ambulance_station', 'hospital', 'fire_station'],
  medical: ['ambulance_station', 'hospital'],
  flood: ['disaster_response', 'fire_station', 'hospital'],
  earthquake: ['disaster_response', 'fire_station', 'hospital'],
  landslide: ['disaster_response', 'fire_station', 'hospital'],
  structural_collapse: ['fire_station', 'disaster_response', 'hospital'],
  other: [...facilityTypes],
};

function sendJson(response, status, data) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(JSON.stringify(data));
}

function sameSecret(received, expected) {
  if (typeof received !== 'string' || typeof expected !== 'string' || !expected) return false;
  const receivedBytes = Buffer.from(received);
  const expectedBytes = Buffer.from(expected);
  return receivedBytes.length === expectedBytes.length && timingSafeEqual(receivedBytes, expectedBytes);
}

async function readJson(request, byteLimit = maxBodyBytes) {
  if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
    const error = new Error('Content-Type must be application/json.');
    error.status = 415;
    throw error;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > byteLimit) {
      const error = new Error('Request body is too large.');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const error = new Error('Request body must be valid JSON.');
    error.status = 400;
    throw error;
  }
}

function finiteCoordinate(value, minimum, maximum, fieldName) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum || value > maximum) {
    throw Object.assign(new Error(`${fieldName} must be a number from ${minimum} to ${maximum}.`), { status: 400 });
  }
  return value;
}

function distanceKm(lat1, lon1, lat2, lon2) {
  const radians = (degrees) => degrees * Math.PI / 180;
  const deltaLat = radians(lat2 - lat1);
  const deltaLon = radians(lon2 - lon1);
  const a = Math.sin(deltaLat / 2) ** 2
    + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(deltaLon / 2) ** 2;
  return 6371.0088 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function validateGeoJsonImport(body) {
  if (!body || body.type !== 'FeatureCollection' || !Array.isArray(body.features) || body.features.length < 1 || body.features.length > 50000) {
    throw Object.assign(new Error('Upload a GeoJSON FeatureCollection with 1 to 50,000 Point features.'), { status: 400 });
  }
  const sourceName = typeof body.sourceName === 'string' ? body.sourceName.trim() : '';
  const attribution = typeof body.attribution === 'string' ? body.attribution.trim() : '';
  if (!sourceName || sourceName.length > 160 || !attribution || attribution.length > 500) {
    throw Object.assign(new Error('sourceName and attribution are required (160 and 500 characters maximum).'), { status: 400 });
  }
  if (typeof body.sourceDate !== 'string' || !Number.isFinite(Date.parse(body.sourceDate))) {
    throw Object.assign(new Error('sourceDate is required as a valid date.'), { status: 400 });
  }

  const seen = new Set();
  const features = body.features.map((feature, index) => {
    const properties = feature?.properties;
    const coordinates = feature?.geometry?.coordinates;
    if (feature?.type !== 'Feature' || feature.geometry?.type !== 'Point' || !Array.isArray(coordinates) || coordinates.length < 2) {
      throw Object.assign(new Error(`Feature ${index + 1} must be a GeoJSON Point.`), { status: 400 });
    }
    const [longitude, latitude] = coordinates;
    finiteCoordinate(longitude, -180, 180, `Feature ${index + 1} longitude`);
    finiteCoordinate(latitude, -90, 90, `Feature ${index + 1} latitude`);
    if (!properties || typeof properties !== 'object') {
      throw Object.assign(new Error(`Feature ${index + 1} requires properties.`), { status: 400 });
    }
    const sourceId = String(feature.id ?? properties.id ?? '').trim();
    const name = typeof properties.name === 'string' ? properties.name.trim() : '';
    const facilityType = properties.facilityType;
    if (!sourceId || sourceId.length > 128 || !name || name.length > 180 || !facilityTypes.has(facilityType)) {
      throw Object.assign(new Error(`Feature ${index + 1} requires a stable id, name, and supported facilityType.`), { status: 400 });
    }
    const id = `${sourceName}:${sourceId}`;
    if (seen.has(id)) throw Object.assign(new Error(`Duplicate facility id: ${sourceId}.`), { status: 400 });
    seen.add(id);
    const address = typeof properties.address === 'string' ? properties.address.trim().slice(0, 300) : '';
    const phone = typeof properties.phone === 'string' ? properties.phone.trim().slice(0, 80) : '';
    return { id, name, facilityType, latitude, longitude, address, phone };
  });
  return { sourceName, attribution, sourceDate: new Date(body.sourceDate).toISOString().slice(0, 10), features };
}

function validateMapIncident(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw Object.assign(new Error('Body must be a JSON object.'), { status: 400 });
  }
  if (!disasterTypes.has(body.type)) {
    throw Object.assign(new Error('Select a supported incident type.'), { status: 400 });
  }
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!title || title.length > 160) {
    throw Object.assign(new Error('title is required and must be at most 160 characters.'), { status: 400 });
  }
  const latitude = finiteCoordinate(body.latitude, -90, 90, 'latitude');
  const longitude = finiteCoordinate(body.longitude, -180, 180, 'longitude');
  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 1000) : '';
  return { id: randomUUID(), type: body.type, title, latitude, longitude, notes, occurredAt: validateTimestamp(body.occurredAt, 'occurredAt') };
}

function validateTimestamp(value, fieldName) {
  if (value === undefined) return new Date().toISOString();
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    throw Object.assign(new Error(`${fieldName} must be a valid ISO date-time.`), { status: 400 });
  }
  return new Date(value).toISOString();
}

function validateTelemetry(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw Object.assign(new Error('Body must be a JSON object.'), { status: 400 });
  }
  if (typeof body.deviceId !== 'string' || body.deviceId.trim().length < 1 || body.deviceId.length > 64) {
    throw Object.assign(new Error('deviceId is required and must be at most 64 characters.'), { status: 400 });
  }
  if (!body.sensors || typeof body.sensors !== 'object' || Array.isArray(body.sensors)) {
    throw Object.assign(new Error('sensors must be an object containing numeric sensor readings.'), { status: 400 });
  }
  const sensors = {};
  for (const [key, value] of Object.entries(body.sensors)) {
    if (!sensorKeys.has(key)) {
      throw Object.assign(new Error(`Unknown sensor field: ${key}.`), { status: 400 });
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw Object.assign(new Error(`${key} must be a finite number.`), { status: 400 });
    }
    sensors[key] = value;
  }
  if (Object.keys(sensors).length === 0) {
    throw Object.assign(new Error('At least one sensor reading is required.'), { status: 400 });
  }

  let detections = [];
  if (body.detections !== undefined) {
    if (!Array.isArray(body.detections) || body.detections.length > 32) {
      throw Object.assign(new Error('detections must be an array of at most 32 entries.'), { status: 400 });
    }
    detections = body.detections.map((detection) => {
      if (!detection || typeof detection.className !== 'string' || detection.className.length > 64) {
        throw Object.assign(new Error('Each detection requires a className of at most 64 characters.'), { status: 400 });
      }
      if (typeof detection.modelConfidence !== 'number' || !Number.isFinite(detection.modelConfidence) || detection.modelConfidence < 0 || detection.modelConfidence > 1) {
        throw Object.assign(new Error('modelConfidence must be a number from 0 to 1.'), { status: 400 });
      }
      return { className: detection.className, modelConfidence: detection.modelConfidence };
    });
  }

  return {
    deviceId: body.deviceId.trim(),
    capturedAt: validateTimestamp(body.capturedAt, 'capturedAt'),
    sensors,
    detections,
  };
}

function validateIncident(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw Object.assign(new Error('Body must be a JSON object.'), { status: 400 });
  }
  if (typeof body.deviceId !== 'string' || body.deviceId.trim().length < 1 || body.deviceId.length > 64) {
    throw Object.assign(new Error('deviceId is required and must be at most 64 characters.'), { status: 400 });
  }
  if (typeof body.type !== 'string' || body.type.trim().length < 1 || body.type.length > 100) {
    throw Object.assign(new Error('type is required and must be at most 100 characters.'), { status: 400 });
  }
  if (typeof body.reason !== 'string' || body.reason.trim().length < 1 || body.reason.length > 2000) {
    throw Object.assign(new Error('reason is required and must be at most 2000 characters.'), { status: 400 });
  }
  return {
    id: randomUUID(),
    deviceId: body.deviceId.trim(),
    occurredAt: validateTimestamp(body.occurredAt, 'occurredAt'),
    type: body.type.trim(),
    reason: body.reason.trim(),
    evidence: body.evidence && typeof body.evidence === 'object' && !Array.isArray(body.evidence) ? body.evidence : {},
  };
}

function createDatabase(dbPath) {
  mkdirSync(dirname(dbPath), { recursive: true });
  const database = new DatabaseSync(dbPath);
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS telemetry (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id TEXT NOT NULL,
      captured_at TEXT NOT NULL,
      received_at TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS telemetry_received_idx ON telemetry(received_at DESC);
    CREATE TABLE IF NOT EXISTS incidents (
      id TEXT PRIMARY KEY,
      device_id TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      received_at TEXT NOT NULL,
      type TEXT NOT NULL,
      reason TEXT NOT NULL,
      evidence_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS incidents_occurred_idx ON incidents(occurred_at DESC);
    CREATE TABLE IF NOT EXISTS map_facilities (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      facility_type TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      source_name TEXT NOT NULL,
      source_attribution TEXT NOT NULL,
      source_date TEXT NOT NULL,
      imported_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS map_facilities_type_idx ON map_facilities(facility_type);
    CREATE INDEX IF NOT EXISTS map_facilities_location_idx ON map_facilities(latitude, longitude);
    CREATE TABLE IF NOT EXISTS map_incidents (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      occurred_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS map_incidents_created_idx ON map_incidents(created_at DESC);
  `);
  try { chmodSync(dbPath, 0o600); } catch { /* File permissions vary by platform. */ }
  return database;
}

function decodeTelemetry(row) {
  return row ? {
    id: row.id,
    deviceId: row.device_id,
    capturedAt: row.captured_at,
    receivedAt: row.received_at,
    ...JSON.parse(row.payload_json),
  } : null;
}

function decodeIncident(row) {
  return row ? {
    id: row.id,
    deviceId: row.device_id,
    occurredAt: row.occurred_at,
    receivedAt: row.received_at,
    type: row.type,
    reason: row.reason,
    evidence: JSON.parse(row.evidence_json),
  } : null;
}

function decodeFacility(row) {
  return {
    id: row.id,
    name: row.name,
    facilityType: row.facility_type,
    latitude: row.latitude,
    longitude: row.longitude,
    address: row.address,
    phone: row.phone,
    sourceName: row.source_name,
    attribution: row.source_attribution,
    sourceDate: row.source_date,
    importedAt: row.imported_at,
  };
}

function decodeMapIncident(row) {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    latitude: row.latitude,
    longitude: row.longitude,
    notes: row.notes,
    occurredAt: row.occurred_at,
    createdAt: row.created_at,
  };
}

export function createApiServer({
  dbPath = resolve(projectRoot, 'data/pyrotech.sqlite'),
  deviceToken = process.env.PYROTECH_DEVICE_TOKEN,
  mapAdminToken = process.env.PYROTECH_MAP_ADMIN_TOKEN,
} = {}) {
  const database = createDatabase(dbPath);
  const insertTelemetry = database.prepare('INSERT INTO telemetry (device_id, captured_at, received_at, payload_json) VALUES (?, ?, ?, ?)');
  const latestTelemetry = database.prepare('SELECT * FROM telemetry ORDER BY id DESC LIMIT 1');
  const insertIncident = database.prepare('INSERT INTO incidents (id, device_id, occurred_at, received_at, type, reason, evidence_json) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const latestIncidents = database.prepare('SELECT * FROM incidents ORDER BY occurred_at DESC, received_at DESC LIMIT ?');
  const countTelemetry = database.prepare('SELECT COUNT(*) AS count FROM telemetry');
  const countFacilities = database.prepare('SELECT COUNT(*) AS count FROM map_facilities');
  const facilitiesByType = database.prepare('SELECT * FROM map_facilities WHERE facility_type = ? ORDER BY name LIMIT ?');
  const allFacilities = database.prepare('SELECT * FROM map_facilities ORDER BY facility_type, name LIMIT ?');
  const upsertFacility = database.prepare(`
    INSERT INTO map_facilities (id, name, facility_type, latitude, longitude, address, phone, source_name, source_attribution, source_date, imported_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name, facility_type = excluded.facility_type,
      latitude = excluded.latitude, longitude = excluded.longitude,
      address = excluded.address, phone = excluded.phone,
      source_name = excluded.source_name, source_attribution = excluded.source_attribution,
      source_date = excluded.source_date, imported_at = excluded.imported_at
  `);
  const clearFacilitySource = database.prepare('DELETE FROM map_facilities WHERE source_name = ?');
  const insertMapIncident = database.prepare('INSERT INTO map_incidents (id, type, title, latitude, longitude, notes, occurred_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const listMapIncidents = database.prepare('SELECT * FROM map_incidents ORDER BY occurred_at DESC, created_at DESC LIMIT ?');

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    try {
      if (request.method === 'GET' && url.pathname === '/api/health') {
        const latest = latestTelemetry.get();
        return sendJson(response, 200, {
          ok: true,
          service: 'pyrotech-api',
          telemetryCount: countTelemetry.get().count,
          latestTelemetryAt: latest?.received_at ?? null,
          timestamp: new Date().toISOString(),
        });
      }

      if (request.method === 'GET' && url.pathname === '/api/telemetry/latest') {
        return sendJson(response, 200, { telemetry: decodeTelemetry(latestTelemetry.get()) });
      }

      if (request.method === 'GET' && url.pathname === '/api/telemetry/history') {
        const requestedLimit = Number(url.searchParams.get('limit') ?? 50);
        const limit = Number.isFinite(requestedLimit) ? Math.min(200, Math.max(1, Math.trunc(requestedLimit))) : 50;
        const rows = database.prepare('SELECT * FROM telemetry ORDER BY id DESC LIMIT ?').all(limit);
        return sendJson(response, 200, { telemetry: rows.map(decodeTelemetry) });
      }

      if (request.method === 'GET' && url.pathname === '/api/incidents') {
        const rows = latestIncidents.all(100);
        return sendJson(response, 200, { incidents: rows.map(decodeIncident) });
      }

      if (request.method === 'GET' && url.pathname === '/api/map/status') {
        return sendJson(response, 200, {
          facilitiesCount: countFacilities.get().count,
          offlineTilesUrl: '/offline-map/tiles/{z}/{x}/{y}.png',
          importEnabled: Boolean(mapAdminToken),
        });
      }

      if (request.method === 'GET' && url.pathname === '/api/map/facilities') {
        const type = url.searchParams.get('type');
        const limitValue = Number(url.searchParams.get('limit') ?? 5000);
        const limit = Number.isFinite(limitValue) ? Math.min(5000, Math.max(1, Math.trunc(limitValue))) : 5000;
        if (type && !facilityTypes.has(type)) return sendJson(response, 400, { error: 'Unsupported facility type.' });
        const rows = type ? facilitiesByType.all(type, limit) : allFacilities.all(limit);
        return sendJson(response, 200, { facilities: rows.map(decodeFacility) });
      }

      if (request.method === 'GET' && url.pathname === '/api/map/nearby') {
        const latitude = Number(url.searchParams.get('latitude'));
        const longitude = Number(url.searchParams.get('longitude'));
        const type = url.searchParams.get('disasterType');
        const radiusKm = Number(url.searchParams.get('radiusKm') ?? 25);
        const limitValue = Number(url.searchParams.get('limit') ?? 5);
        if (!disasterTypes.has(type)) return sendJson(response, 400, { error: 'Select a supported incident type.' });
        try {
          finiteCoordinate(latitude, -90, 90, 'latitude');
          finiteCoordinate(longitude, -180, 180, 'longitude');
          finiteCoordinate(radiusKm, 1, 500, 'radiusKm');
        } catch (error) {
          return sendJson(response, 400, { error: error.message });
        }
        const limit = Number.isFinite(limitValue) ? Math.min(20, Math.max(1, Math.trunc(limitValue))) : 5;
        const allowedTypes = facilityTypesByDisaster[type];
        const candidates = [];
        for (const facilityType of allowedTypes) {
          for (const row of facilitiesByType.all(facilityType, 50000)) {
            const facility = decodeFacility(row);
            const distance = distanceKm(latitude, longitude, facility.latitude, facility.longitude);
            if (distance <= radiusKm) candidates.push({ ...facility, distanceKm: Math.round(distance * 100) / 100 });
          }
        }
        candidates.sort((a, b) => a.distanceKm - b.distanceKm);
        return sendJson(response, 200, {
          origin: { latitude, longitude },
          disasterType: type,
          radiusKm,
          method: 'straight-line distance (Haversine); not road travel time or dispatch availability',
          facilities: candidates.slice(0, limit),
        });
      }

      if (request.method === 'GET' && url.pathname === '/api/map/incidents') {
        const rows = listMapIncidents.all(200);
        return sendJson(response, 200, { incidents: rows.map(decodeMapIncident) });
      }

      if (request.method === 'POST' && url.pathname === '/api/map/facilities/import') {
        if (!mapAdminToken) return sendJson(response, 503, { error: 'Facility import is disabled. Configure PYROTECH_MAP_ADMIN_TOKEN on the server.' });
        if (!sameSecret(request.headers['x-map-admin-token'], mapAdminToken)) {
          return sendJson(response, 401, { error: 'Map administrator authentication failed.' });
        }
        const dataset = validateGeoJsonImport(await readJson(request, maxGeoJsonBytes));
        const importedAt = new Date().toISOString();
        database.exec('BEGIN IMMEDIATE');
        try {
          clearFacilitySource.run(dataset.sourceName);
          for (const feature of dataset.features) {
            upsertFacility.run(
              feature.id, feature.name, feature.facilityType, feature.latitude,
              feature.longitude, feature.address, feature.phone, dataset.sourceName,
              dataset.attribution, dataset.sourceDate, importedAt,
            );
          }
          database.exec('COMMIT');
        } catch (error) {
          database.exec('ROLLBACK');
          throw error;
        }
        return sendJson(response, 201, { imported: dataset.features.length, sourceName: dataset.sourceName, sourceDate: dataset.sourceDate });
      }

      if (request.method === 'POST' && url.pathname === '/api/map/incidents') {
        if (!mapAdminToken) return sendJson(response, 503, { error: 'Manual map incident entry is disabled. Configure PYROTECH_MAP_ADMIN_TOKEN on the server.' });
        if (!sameSecret(request.headers['x-map-admin-token'], mapAdminToken)) {
          return sendJson(response, 401, { error: 'Map administrator authentication failed.' });
        }
        const incident = validateMapIncident(await readJson(request));
        const createdAt = new Date().toISOString();
        insertMapIncident.run(incident.id, incident.type, incident.title, incident.latitude, incident.longitude, incident.notes, incident.occurredAt, createdAt);
        return sendJson(response, 201, { incident: { ...incident, createdAt } });
      }

      if (request.method === 'POST' && (url.pathname === '/api/telemetry' || url.pathname === '/api/incidents')) {
        if (!deviceToken) return sendJson(response, 503, { error: 'Device ingestion is disabled. Configure PYROTECH_DEVICE_TOKEN on the server.' });
        if (!sameSecret(request.headers['x-device-token'], deviceToken)) {
          return sendJson(response, 401, { error: 'Device authentication failed.' });
        }
        const body = await readJson(request);
        const receivedAt = new Date().toISOString();
        if (url.pathname === '/api/telemetry') {
          const telemetry = validateTelemetry(body);
          const result = insertTelemetry.run(telemetry.deviceId, telemetry.capturedAt, receivedAt, JSON.stringify({ sensors: telemetry.sensors, detections: telemetry.detections }));
          return sendJson(response, 201, { accepted: true, id: Number(result.lastInsertRowid), receivedAt });
        }
        const incident = validateIncident(body);
        insertIncident.run(incident.id, incident.deviceId, incident.occurredAt, receivedAt, incident.type, incident.reason, JSON.stringify(incident.evidence));
        return sendJson(response, 201, { accepted: true, incident });
      }

      return sendJson(response, 404, { error: 'Route not found.' });
    } catch (error) {
      if (response.headersSent) return response.destroy();
      const status = Number.isInteger(error?.status) ? error.status : 500;
      if (status >= 500) console.error('PyroTECH API request failed:', error.message);
      return sendJson(response, status, { error: status >= 500 ? 'Internal server error.' : error.message });
    }
  });

  server.on('close', () => database.close());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PYROTECH_PORT ?? 3001);
  const host = process.env.PYROTECH_HOST ?? '127.0.0.1';
  const server = createApiServer();
  server.listen(port, host, () => {
    console.log(`PyroTECH API listening on http://${host}:${port}`);
    console.log('Telemetry and incidents are persisted locally; actuator commands are not exposed.');
  });
}
