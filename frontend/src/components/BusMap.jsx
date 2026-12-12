import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const DEFAULT_CENTER = [13.6538, 79.4183]; // Tirupati, Andhra Pradesh

function createStopIcon(order, isHighlighted) {
  const bg = isHighlighted ? '#059669' : '#4F46E5';
  const ring = isHighlighted ? '0 0 0 4px rgba(5, 150, 105, 0.25)' : '0 2px 6px rgba(15, 23, 42, 0.25)';
  return L.divIcon({
    className: '',
    html: `<div style="width:26px;height:26px;border-radius:9999px;background:${bg};color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:${ring};">${order}</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

function createBusIcon(label, isLive) {
  const bg = isLive ? '#16A34A' : '#64748B';
  return L.divIcon({
    className: '',
    html: `<div style="display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border-radius:9999px;background:${bg};color:#fff;font-size:11px;font-weight:700;border:2px solid #fff;box-shadow:0 3px 10px rgba(15,23,42,0.3);white-space:nowrap;">🚌 ${label}</div>`,
    iconSize: [78, 28],
    iconAnchor: [39, 14],
  });
}

export default function BusMap({
  stops = [],
  buses = [],
  highlightStopId = null,
  heightClass = 'h-80',
  onPickLocation = null,
  fitKey = '',
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const pickHandlerRef = useRef(onPickLocation);
  const fittedKeyRef = useRef('');

  pickHandlerRef.current = onPickLocation;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;
    const map = L.map(containerRef.current, {
      center: DEFAULT_CENTER,
      zoom: 13,
      zoomControl: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);
    map.on('click', (event) => {
      if (pickHandlerRef.current) {
        pickHandlerRef.current({
          lat: Number(event.latlng.lat.toFixed(6)),
          lng: Number(event.latlng.lng.toFixed(6)),
        });
      }
    });

    mapRef.current = map;
    layerRef.current = layerGroup;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const bounds = [];

    if (stops.length > 0) {
      const latLngs = stops.map((s) => [Number(s.lat), Number(s.lng)]);
      L.polyline(latLngs, { color: '#4F46E5', weight: 4, opacity: 0.75 }).addTo(group);

      stops.forEach((stop, index) => {
        const pos = [Number(stop.lat), Number(stop.lng)];
        bounds.push(pos);
        const isHighlighted = Boolean(highlightStopId && stop.id === highlightStopId);
        const marker = L.marker(pos, {
          icon: createStopIcon(stop.stop_order || index + 1, isHighlighted),
        }).addTo(group);
        marker.bindPopup(
          `<strong>${stop.stop_name}</strong><br/>Pickup: ${stop.pickup_time || '—'} · Drop: ${stop.drop_time || '—'}`
        );
      });
    }

    buses.forEach((bus) => {
      if (bus.lat === null || bus.lat === undefined || bus.lng === null || bus.lng === undefined) return;
      const pos = [Number(bus.lat), Number(bus.lng)];
      bounds.push(pos);
      const marker = L.marker(pos, {
        icon: createBusIcon(bus.bus_number || 'BUS', Boolean(bus.is_live)),
        zIndexOffset: 500,
      }).addTo(group);
      marker.bindPopup(
        `<strong>${bus.bus_number}</strong> (${bus.vehicle_number || ''})<br/>Speed: ${Math.round(Number(bus.speed || 0))} km/h`
      );
    });

    if (bounds.length > 0 && fittedKeyRef.current !== fitKey) {
      fittedKeyRef.current = fitKey;
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
    }
  }, [stops, buses, highlightStopId, fitKey]);

  return (
    <div
      ref={containerRef}
      className={`w-full overflow-hidden rounded-xl border border-slate-200 ${heightClass} ${
        onPickLocation ? 'cursor-crosshair' : ''
      }`}
    />
  );
}
