// Web map: Leaflet + OpenStreetMap tiles, price pills as markers.
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { useEffect, useMemo, useRef } from 'react';
import { Circle, MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { View } from 'react-native';
import { php, phpShort } from '../lib/format';
import { C } from '../theme';
import { aria } from './ui';
import type { StayMapProps } from './StayMap.types';

export type { StayMapProps } from './StayMap.types';

function pill(label: string, on: boolean) {
  return L.divIcon({
    className: '',
    html: `<div style="transform:translate(-50%,-50%);display:inline-block;white-space:nowrap;padding:4px 9px;border-radius:999px;
      font:700 13px system-ui,sans-serif;box-shadow:0 1px 4px rgba(0,0,0,.25);
      background:${on ? C.text : C.card};color:${on ? C.bg : C.text};border:1px solid ${C.line}">${label}</div>`,
  });
}

function pin() {
  return L.divIcon({
    className: '',
    html: `<div style="transform:translate(-50%,-100%);width:22px;height:22px;border-radius:50% 50% 50% 0;rotate:-45deg;
      background:${C.primary};border:3px solid white;box-shadow:0 1px 4px rgba(0,0,0,.35)"></div>`,
  });
}

function Bounds({ onBounds, fitTo }: { onBounds?: StayMapProps['onBounds']; fitTo?: [number, number][] }) {
  const map = useMap();
  const fitted = useRef('');
  useEffect(() => {
    const key = JSON.stringify(fitTo);
    if (!fitTo?.length || key === fitted.current) return;
    fitted.current = key;
    if (fitTo.length === 1) map.setView(fitTo[0], 15);
    else map.fitBounds(L.latLngBounds(fitTo), { padding: [32, 32], maxZoom: 15 });
  }, [fitTo, map]);
  useMapEvents({
    moveend: () => {
      const b = map.getBounds();
      onBounds?.({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() });
    },
  });
  return null;
}

function Clicks({ onPick }: { onPick?: (lat: number, lng: number) => void }) {
  const map = useMapEvents({
    click: (e) => onPick?.(e.latlng.lat, e.latlng.lng),
    // Arrow keys already move the map; Enter then puts the pin in the middle of it.
    keydown: ({ originalEvent: e }) => {
      if (!onPick || e.key !== 'Enter' || e.target !== map.getContainer()) return;
      e.preventDefault();
      const { lat, lng } = map.getCenter();
      onPick(lat, lng);
    },
  });
  return null;
}

export function StayMap({ stays = [], selectedId, onSelect, center, zoom = 13, onBounds, height = 420, pinAt, area, onPick, fit = true, label = 'Map' }: StayMapProps) {
  // Refit only when the set of stays (or the pin or area) changes, not on hover.
  const at = pinAt ?? area;
  const points = fit && stays.length ? stays.map((s) => `${s.lat},${s.lng}`).join(';') : at ? `${at.lat},${at.lng}` : '';
  const fitTo = useMemo<[number, number][] | undefined>(
    () => (points ? points.split(';').map((p) => p.split(',').map(Number) as [number, number]) : undefined),
    [points],
  );
  const start: [number, number] = center ? [center.lat, center.lng] : at ? [at.lat, at.lng] : [14.5547, 121.0244];
  return (
    <View {...aria({ role: 'region', 'aria-label': label })} style={{ height, borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: C.line }}>
      <MapContainer center={start} zoom={zoom} style={{ height: '100%', width: '100%' }} scrollWheelZoom>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Bounds onBounds={onBounds} fitTo={fitTo} />
        <Clicks onPick={onPick} />
        {stays.map((s) => (
          <Marker
            key={s.id}
            position={[s.lat, s.lng]}
            icon={pill(phpShort(s.nightly_php), s.id === selectedId)}
            zIndexOffset={s.id === selectedId ? 1000 : 0}
            eventHandlers={{
              // The pill shows only a price, so name it here. Set as an attribute: titles are typed by hosts, never put them in the html.
              add: (e) => (e.target as L.Marker).getElement()?.setAttribute('aria-label', [s.title, `${php(s.nightly_php)} a night`].filter(Boolean).join(', ')),
              click: () => onSelect?.(s.id),
              // Leaflet makes markers focusable buttons but doesn't act on Enter or Space.
              keydown: ({ originalEvent: e }) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                onSelect?.(s.id);
              },
            }}
          />
        ))}
        {area ? (
          <Circle center={[area.lat, area.lng]} radius={area.metres} interactive={false}
            pathOptions={{ color: C.primary, weight: 2, fillColor: C.primary, fillOpacity: 0.15 }} />
        ) : null}
        {pinAt ? <Marker position={[pinAt.lat, pinAt.lng]} icon={pin()} interactive={false} keyboard={false} /> : null}
      </MapContainer>
    </View>
  );
}
