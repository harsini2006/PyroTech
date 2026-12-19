import { useEffect, useMemo, useRef, useState } from 'react';
import { CircleMarker, MapContainer, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import type { LatLngExpression } from 'leaflet';
import { AlertTriangle, Crosshair, FileUp, LocateFixed, MapPin, RefreshCw, ShieldAlert } from 'lucide-react';
import { useSystem } from '../context/SystemContext';
import { pyrotechApi } from '../services/api';

const disasterOptions = [
  ['fire', 'Fire'], ['wildfire', 'Wildfire'], ['smoke', 'Smoke'], ['gas_leak', 'Gas leak'],
  ['hazmat', 'Hazardous materials'], ['explosion', 'Explosion'], ['road_accident', 'Road accident'],
  ['medical', 'Medical emergency'], ['flood', 'Flood'], ['earthquake', 'Earthquake'],
  ['landslide', 'Landslide'], ['structural_collapse', 'Structural collapse'], ['other', 'Other'],
] as const;

const facilityLabels: Record<string, string> = {
  fire_station: 'Fire station', hospital: 'Hospital', ambulance_station: 'Ambulance station',
  police: 'Police', disaster_response: 'Disaster response', hazmat_response: 'Hazmat response',
};

interface Facility {
  id: string;
  name: string;
  facilityType: string;
  latitude: number;
  longitude: number;
  address: string;
  phone: string;
  sourceName: string;
  attribution: string;
  sourceDate: string;
  distanceKm?: number;
}

interface DisasterEvent {
  id: string;
  type: string;
  title: string;
  latitude: number;
  longitude: number;
  notes: string;
  occurredAt: string;
  createdAt: string;
}

interface NearbyResult {
  method: string;
  radiusKm: number;
  facilities: Facility[];
}

interface MapConfig {
  dataSource: string;
  dataLicense: string;
  tileUrl: string;
  attribution: string;
  minZoom: number;
  maxZoom: number;
  initialCenter: [number, number];
  initialZoom: number;
}

const defaultMapConfig: MapConfig = {
  dataSource: 'OpenStreetMap',
  dataLicense: 'Open Database License (ODbL) 1.0',
  attribution: '© OpenStreetMap contributors',
  tileUrl: '/offline-map/tiles/{z}/{x}/{y}.png',
  minZoom: 1,
  maxZoom: 18,
  initialCenter: [20, 0],
  initialZoom: 2,
};

const osmStandardTileUrl = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

async function apiRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, options);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? `Request failed (${response.status}).`);
  return payload as T;
}

function formatCoordinate(value: number) {
  return value.toFixed(5);
}

function MapViewport({ center, zoom }: { center: LatLngExpression; zoom: number }) {
  const map = useMap();
  useEffect(() => {
    map.flyTo(center, zoom, { duration: 0.35 });
  }, [center, map, zoom]);
  return null;
}

function ClickToSetOrigin({ onSelect }: { onSelect: (latitude: number, longitude: number) => void }) {
  useMapEvents({ click: (event) => onSelect(event.latlng.lat, event.latlng.lng) });
  return null;
}

export default function IncidentMapPage() {
  const { writeToken, refreshIncidents, notify } = useSystem();
  const [config, setConfig] = useState(defaultMapConfig);
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [events, setEvents] = useState<DisasterEvent[]>([]);
  const [nearby, setNearby] = useState<NearbyResult | null>(null);
  const [tileError, setTileError] = useState(false);
  const [onlineTilesEnabled, setOnlineTilesEnabled] = useState(false);
  const [apiError, setApiError] = useState('');
  const [busy, setBusy] = useState(false);
  const [adminToken, setAdminToken] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sourceName, setSourceName] = useState('');
  const [attribution, setAttribution] = useState('');
  const [sourceDate, setSourceDate] = useState(new Date().toISOString().slice(0, 10));
  const [disasterType, setDisasterType] = useState('fire');
  const [radiusKm, setRadiusKm] = useState('25');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [notice, setNotice] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const hasCoordinates = Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude)) && latitude !== '' && longitude !== '';
  const origin: LatLngExpression = hasCoordinates ? [Number(latitude), Number(longitude)] : config.initialCenter;
  const nearestIds = useMemo(() => new Set(nearby?.facilities.map((facility) => facility.id) ?? []), [nearby]);

  const refreshData = async () => {
    setApiError('');
    try {
      const [mapFacilitiesResult, mapIncidentsResult, fastapiIncidentsResult] = await Promise.allSettled([
        apiRequest<{ facilities: Facility[] }>('/api/map/facilities?limit=5000'),
        apiRequest<{ incidents: DisasterEvent[] }>('/api/map/incidents'),
        pyrotechApi.listIncidents(),
      ]);
      if (mapFacilitiesResult.status === 'fulfilled') {
        setFacilities(mapFacilitiesResult.value.facilities);
      }
      const combinedEvents: DisasterEvent[] = [];
      if (mapIncidentsResult.status === 'fulfilled') {
        combinedEvents.push(...mapIncidentsResult.value.incidents);
      }
      if (fastapiIncidentsResult.status === 'fulfilled') {
        for (const inc of fastapiIncidentsResult.value.incidents) {
          if (typeof inc.latitude === 'number' && typeof inc.longitude === 'number') {
            combinedEvents.push({
              id: inc.incidentId,
              type: inc.category,
              title: inc.title,
              latitude: inc.latitude,
              longitude: inc.longitude,
              notes: inc.description ?? '',
              occurredAt: inc.occurredAt,
              createdAt: inc.recordedAt,
            });
          }
        }
      }
      setEvents(combinedEvents);
      if (
        mapFacilitiesResult.status === 'rejected' &&
        mapIncidentsResult.status === 'rejected' &&
        fastapiIncidentsResult.status === 'rejected'
      ) {
        setApiError('Map and incident APIs are unavailable.');
      }
    } catch (error) {
      setApiError(error instanceof Error ? error.message : 'Map API is unavailable.');
    }
  };

  useEffect(() => {
    let active = true;
    fetch('/offline-map/config.json').then((response) => {
      if (!response.ok) throw new Error('No local map config.');
      return response.json() as Promise<MapConfig>;
    }).then((mapConfig) => {
      if (active && typeof mapConfig.tileUrl === 'string' && mapConfig.tileUrl.startsWith('/')) setConfig(mapConfig);
    }).catch(() => undefined);
    void refreshData();
    return () => { active = false; };
  }, []);

  const getNearby = async (lat = Number(latitude), lon = Number(longitude), kind = disasterType) => {
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
      setApiError('Enter valid WGS84 latitude and longitude coordinates first.');
      return;
    }
    setBusy(true);
    setApiError('');
    setLatitude(String(lat));
    setLongitude(String(lon));
    try {
      const result = await apiRequest<NearbyResult>(`/api/map/nearby?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&disasterType=${encodeURIComponent(kind)}&radiusKm=${encodeURIComponent(radiusKm)}&limit=10`);
      setNearby(result);
      setNotice(result.facilities.length ? `Found ${result.facilities.length} listed resource(s) within ${radiusKm} km.` : `No matching facilities in the imported dataset within ${radiusKm} km.`);
    } catch (error) {
      setApiError(error instanceof Error ? error.message : 'Could not search nearby facilities.');
    } finally {
      setBusy(false);
    }
  };

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setApiError('This browser does not provide location access. Enter the incident coordinates manually.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => { void getNearby(position.coords.latitude, position.coords.longitude); },
      () => setApiError('Location access failed. Enter the incident coordinates manually.'),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  };

  const handleGeoJsonImport = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedFile || !adminToken || !sourceName.trim() || !attribution.trim()) {
      setApiError('Choose a GeoJSON file, enter the map administrator token, dataset name, and attribution.');
      return;
    }
    setBusy(true);
    setApiError('');
    try {
      const geoJson = JSON.parse(await selectedFile.text());
      if (geoJson?.type !== 'FeatureCollection' || !Array.isArray(geoJson.features)) throw new Error('The selected file is not a GeoJSON FeatureCollection.');
      const result = await apiRequest<{ imported: number; sourceName: string }>('/api/map/facilities/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-map-admin-token': adminToken },
        body: JSON.stringify({ ...geoJson, sourceName, attribution, sourceDate }),
      });
      setNotice(`${result.imported} facilities imported from ${result.sourceName}.`);
      setSelectedFile(null);
      if (fileInput.current) fileInput.current.value = '';
      await refreshData();
    } catch (error) {
      setApiError(error instanceof Error ? error.message : 'Facility import failed.');
    } finally {
      setBusy(false);
    }
  };

  const recordIncident = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const token = adminToken.trim() || writeToken.trim();
    if (!token) { setApiError('Enter the API write token (or map admin token) to save an incident location.'); return; }
    if (!title.trim()) { setApiError('Enter an incident title.'); return; }
    const lat = Number(latitude);
    const lon = Number(longitude);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
      setApiError('Enter a valid WGS84 latitude and longitude.');
      return;
    }
    setBusy(true);
    setApiError('');
    try {
      await pyrotechApi.createIncident(
        {
          category: disasterType,
          title: title.trim(),
          description: notes.trim() || undefined,
          latitude: lat,
          longitude: lon,
        },
        token,
      );
      // Also forward to optional offline map store if present
      await apiRequest('/api/map/incidents', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-map-admin-token': token },
        body: JSON.stringify({ type: disasterType, title: title.trim(), latitude: lat, longitude: lon, notes: notes.trim() }),
      }).catch(() => undefined);

      setNotice('Incident location saved to FastAPI backend. This is a record, not a dispatch or emergency call.');
      notify('Incident location saved.', 'success');
      setTitle('');
      await Promise.all([refreshData(), refreshIncidents()]);
      await getNearby(lat, lon, disasterType).catch(() => undefined);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Incident could not be saved.';
      setApiError(msg);
      notify(`Failed to save incident: ${msg}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const selectEvent = (incident: DisasterEvent) => {
    setDisasterType(incident.type);
    setLatitude(String(incident.latitude));
    setLongitude(String(incident.longitude));
    setTitle(incident.title);
    void getNearby(incident.latitude, incident.longitude, incident.type);
  };

  return (
    <>
      <div className="page-heading map-page-heading">
        <div><div className="eyebrow">OPENSTREETMAP · {onlineTilesEnabled ? 'ONLINE PREVIEW' : 'LOCAL OFFLINE TILES'}</div><h1>Incident map</h1><p>Locate an event and find the nearest listed response facilities by straight-line distance.</p></div>
        <div className="heading-actions"><span className={`badge ${onlineTilesEnabled ? 'badge-amber' : 'badge-neutral'}`}><span className="badge-dot" /> OSM · {onlineTilesEnabled ? 'ONLINE' : 'OFFLINE'}</span></div>
      </div>
      <div className="map-safety-note"><ShieldAlert size={16} /><span><b>Situational aid only.</b> This map does not contact emergency services, confirm facility availability, estimate road travel time, or replace local dispatch. Call the local emergency number using your established procedure.</span></div>
      {onlineTilesEnabled && <div className="map-message map-online-warning" role="status"><AlertTriangle size={15} /><span>Online OpenStreetMap standard tiles are a best-effort preview, not offline data or a dispatch-grade service. Only tiles currently viewed are requested; do not bulk-download them.</span></div>}
      {apiError && <div className="map-message map-error" role="alert"><AlertTriangle size={15} />{apiError}</div>}
      {notice && <div className="map-message map-notice" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Dismiss message">×</button></div>}

      <div className="incident-map-layout">
        <section className="panel map-panel">
          <div className="panel-title-row"><div><h2>{onlineTilesEnabled ? 'OpenStreetMap preview' : 'Offline OpenStreetMap'}</h2><p>{facilities.length} imported facilities · {events.length} recorded locations</p></div><div className="map-header-actions"><button className="button-secondary compact" onClick={() => { setOnlineTilesEnabled((enabled) => !enabled); setTileError(false); }}>{onlineTilesEnabled ? 'Use offline tiles' : 'Preview online OSM'}</button><button className="button-secondary compact" onClick={() => { setTileError(false); void refreshData(); }}><RefreshCw size={14} /> Refresh data</button></div></div>
          <div className="map-wrap">
            <MapContainer center={config.initialCenter} zoom={config.initialZoom} minZoom={config.minZoom} maxZoom={config.maxZoom} scrollWheelZoom className="offline-leaflet-map" aria-label="Offline incident and facility map">
              <TileLayer url={onlineTilesEnabled ? osmStandardTileUrl : config.tileUrl} attribution={'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'} eventHandlers={{ tileerror: () => setTileError(true), tileload: () => setTileError(false) }} />
              <MapViewport center={origin} zoom={hasCoordinates ? 12 : config.initialZoom} />
              <ClickToSetOrigin onSelect={(lat, lon) => { setLatitude(lat.toFixed(6)); setLongitude(lon.toFixed(6)); setNearby(null); }} />
              {hasCoordinates && <CircleMarker center={[Number(latitude), Number(longitude)]} radius={9} pathOptions={{ color: '#b42318', fillColor: '#b42318', fillOpacity: 0.82, weight: 2 }}><Popup><b>{title || disasterOptions.find(([value]) => value === disasterType)?.[1]} location</b><br />Operator/device supplied coordinates<br />{formatCoordinate(Number(latitude))}, {formatCoordinate(Number(longitude))}</Popup></CircleMarker>}
              {facilities.map((facility) => <CircleMarker key={facility.id} center={[facility.latitude, facility.longitude]} radius={nearestIds.has(facility.id) ? 8 : 5} pathOptions={{ color: facilityColor(facility.facilityType), fillColor: facilityColor(facility.facilityType), fillOpacity: nearestIds.has(facility.id) ? 0.9 : 0.58, weight: nearestIds.has(facility.id) ? 2 : 1 }}><Popup><b>{facility.name}</b><br />{facilityLabels[facility.facilityType] ?? facility.facilityType}{facility.distanceKm !== undefined && <><br />{facility.distanceKm.toFixed(2)} km straight-line</>}<br />Source: {facility.sourceName} ({facility.sourceDate})<br />{facility.attribution}</Popup></CircleMarker>)}
              {events.map((incident) => <CircleMarker key={incident.id} center={[incident.latitude, incident.longitude]} radius={6} pathOptions={{ color: '#8355a0', fillColor: '#8355a0', fillOpacity: 0.75, weight: 1 }}><Popup><b>{incident.title}</b><br />{disasterOptions.find(([value]) => value === incident.type)?.[1] ?? incident.type}<br />{formatCoordinate(incident.latitude)}, {formatCoordinate(incident.longitude)}</Popup></CircleMarker>)}
            </MapContainer>
            {tileError && <div className="tile-warning" role="status"><MapPin size={16} /><span><b>{onlineTilesEnabled ? 'Online OSM tiles are unavailable.' : 'OpenStreetMap offline tiles are not installed for this view.'}</b><small>{onlineTilesEnabled ? 'Check internet access or return to offline mode.' : 'Place a licensed, locally rendered OSM tile package in public/offline-map/tiles. Facility markers and coordinate lookup still work.'}</small></span></div>}
            {facilities.length === 0 && !tileError && <div className="map-overlay-note">No facility dataset loaded. Import an attributed GeoJSON dataset below.</div>}
            <div className="map-legend"><span><i className="legend-incident" /> Selected location</span><span><i className="legend-facility" /> Facility</span><span><i className="legend-event" /> Saved event</span></div>
          </div>
          <div className="map-attribution">{config.attribution} · {config.dataLicense}. {onlineTilesEnabled ? 'Online preview: standard OSM raster tiles (best effort; internet required).' : 'Tile source: locally hosted OSM-derived data; no OSM tile server requests are made.'}</div>
          {nearby && <div className="nearby-method"><Crosshair size={13} /> {nearby.method}. Facility hours, capability, and availability are not verified.</div>}
        </section>

        <aside className="map-sidebar">
          <section className="panel map-search-panel">
            <div className="panel-title-row"><div><h2>Incident location</h2><p>Enter coordinates or select a point on the map.</p></div></div>
            <form className="map-form" onSubmit={(event) => { event.preventDefault(); void getNearby(); }}>
              <label>DISASTER TYPE<select value={disasterType} onChange={(event) => { setDisasterType(event.target.value); setNearby(null); }}>{disasterOptions.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
              <div className="coordinate-fields"><label>LATITUDE<input inputMode="decimal" value={latitude} onChange={(event) => setLatitude(event.target.value)} placeholder="e.g. 23.7806" /></label><label>LONGITUDE<input inputMode="decimal" value={longitude} onChange={(event) => setLongitude(event.target.value)} placeholder="e.g. 90.4071" /></label></div>
              <label>SEARCH RADIUS<select value={radiusKm} onChange={(event) => setRadiusKm(event.target.value)}><option value="5">5 km</option><option value="10">10 km</option><option value="25">25 km</option><option value="50">50 km</option><option value="100">100 km</option></select></label>
              <div className="map-form-actions"><button className="button-secondary" type="button" onClick={useMyLocation}><LocateFixed size={14} /> Use my location</button><button className="button-primary" type="submit" disabled={busy || !hasCoordinates}>Find nearby</button></div>
              <p className="map-form-hint">Location access requires browser permission. Manual coordinate entry works offline.</p>
            </form>
          </section>

          <section className="panel nearby-panel">
            <div className="panel-title-row"><div><h2>Nearest response resources</h2><p>{nearby ? `${nearby.facilities.length} matches · within ${nearby.radiusKm ?? radiusKm} km` : 'Run a search to see dataset matches.'}</p></div></div>
            {nearby?.facilities.length ? <div className="nearby-list">{nearby.facilities.map((facility, index) => <div className="nearby-row" key={facility.id}><span className="nearby-rank">{index + 1}</span><div><b>{facility.name}</b><small>{facilityLabels[facility.facilityType] ?? facility.facilityType}{facility.address ? ` · ${facility.address}` : ''}</small><small>Source: {facility.sourceName} · {facility.sourceDate}</small></div><strong>{facility.distanceKm?.toFixed(2)}<small>km</small></strong></div>)}</div> : <div className="nearby-empty">{nearby ? 'No matching facilities found in this radius. Check the imported coverage or expand the search radius.' : 'No nearest-facility claim is shown until an incident location and facility dataset are available.'}</div>}
          </section>

          <section className="panel incident-location-panel">
            <div className="panel-title-row"><div><h2>Save incident location</h2><p>Requires map administrator token; saved locally.</p></div></div>
            <form className="map-form" onSubmit={recordIncident}>
              <label>INCIDENT LABEL<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} placeholder="Operator-entered incident label" /></label>
              <label>NOTES <textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1000} rows={2} placeholder="Optional context; no automatic diagnosis" /></label>
              <button className="button-secondary full-width" type="submit" disabled={busy || !hasCoordinates}><MapPin size={14} /> Save location record</button>
            </form>
          </section>
        </aside>
      </div>

      <div className="map-bottom-grid">
        <section className="panel event-register-panel"><div className="panel-title-row"><div><h2>Saved disaster locations</h2><p>Operator-entered map records; select one to inspect nearest facilities.</p></div></div>{events.length ? <div className="event-register">{events.map((incident) => <button key={incident.id} onClick={() => selectEvent(incident)}><span className="event-type-label">{disasterOptions.find(([value]) => value === incident.type)?.[1] ?? incident.type}</span><b>{incident.title}</b><span>{formatCoordinate(incident.latitude)}, {formatCoordinate(incident.longitude)}</span><time>{new Date(incident.occurredAt).toLocaleString()}</time></button>)}</div> : <div className="map-empty-line">No saved event locations in the local database.</div>}</section>
        <section className="panel facility-import-panel"><div className="panel-title-row"><div><h2>Offline data setup</h2><p>Import facilities and prepare local map tiles.</p></div></div><form className="map-form import-form" onSubmit={handleGeoJsonImport}>
          <label>FACILITY DATASET (.GEOJSON)<input ref={fileInput} type="file" accept=".json,.geojson,application/geo+json,application/json" onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)} /></label>
          <label>DATASET NAME<input value={sourceName} onChange={(event) => setSourceName(event.target.value)} placeholder="e.g. City facility register" maxLength={160} /></label>
          <label>REQUIRED ATTRIBUTION<input value={attribution} onChange={(event) => setAttribution(event.target.value)} placeholder="Attribution and license notice" maxLength={500} /></label>
          <label>SOURCE DATE<input type="date" value={sourceDate} onChange={(event) => setSourceDate(event.target.value)} /></label>
          <label>MAP ADMIN TOKEN<input type="password" autoComplete="off" value={adminToken} onChange={(event) => setAdminToken(event.target.value)} placeholder="Used for this session only" /></label>
          <button className="button-primary" type="submit" disabled={busy || !selectedFile}><FileUp size={14} /> Import facilities</button>
          <small className="import-disclaimer">The token is sent only to this API request and is not saved by the UI. Do not import data unless its source, coordinate system, and license are known.</small>
        </form></section>
      </div>
      <div className="map-integration-note"><AlertTriangle size={14} /><span>Nearest facilities are selected by incident-type mapping and straight-line distance, not routed ETA or dispatch authority. Confirm the location, facility source date, and response capability with local emergency services.</span></div>
    </>
  );
}

function facilityColor(type: string) {
  if (type === 'fire_station') return '#b42318';
  if (type === 'hospital' || type === 'ambulance_station') return '#087c91';
  if (type === 'hazmat_response') return '#996000';
  return '#28678d';
}
