import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import BusMap from '../../components/BusMap';
import Notice from '../../components/Notice';
import PageHeader from '../../components/PageHeader';
import Spinner from '../../components/Spinner';
import { api } from '../../services/api';
import { formatSecondsAgo } from '../../utils/geo';
import { useAuth } from '../auth/AuthProvider';

function buildInterpolatedPath(stops) {
  if (!stops || stops.length === 0) return [];
  if (stops.length === 1) return [{ lat: stops[0].lat, lng: stops[0].lng }];
  const points = [];
  for (let i = 0; i < stops.length - 1; i += 1) {
    const a = stops[i];
    const b = stops[i + 1];
    const steps = 3;
    for (let s = 0; s < steps; s += 1) {
      const t = s / steps;
      points.push({
        lat: Number((Number(a.lat) + (Number(b.lat) - Number(a.lat)) * t).toFixed(6)),
        lng: Number((Number(a.lng) + (Number(b.lng) - Number(a.lng)) * t).toFixed(6)),
      });
    }
  }
  const last = stops[stops.length - 1];
  points.push({ lat: Number(last.lat), lng: Number(last.lng) });
  return points;
}

export default function TransportLivePage() {
  const { can } = useAuth();
  const isSuperadmin = can('branches:read');
  const canSimulate = can('transport:write');

  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [buses, setBuses] = useState([]);
  const [selectedBusId, setSelectedBusId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [simulatingIds, setSimulatingIds] = useState([]);
  const [, setTick] = useState(0);

  const simTimersRef = useRef(new Map());

  useEffect(() => {
    if (!isSuperadmin) return;
    api('/branches?page=1&limit=50')
      .then((body) => setBranches(body.data))
      .catch((err) => setError(err.message));
  }, [isSuperadmin]);

  const fetchLive = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (branchId) params.set('branch_id', branchId);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const body = await api(`/transport/live${qs}`);
      setBuses(body.data || []);
      setSelectedBusId((current) => {
        if (current && body.data.some((b) => b.id === current)) return current;
        return body.data[0]?.id || '';
      });
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [branchId]);

  useEffect(() => {
    setLoading(true);
    fetchLive();
  }, [fetchLive]);

  useEffect(() => {
    const intervalMs = simulatingIds.length > 0 ? 5000 : 15000;
    const poll = setInterval(fetchLive, intervalMs);
    const ticker = setInterval(() => setTick((t) => t + 1), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(ticker);
    };
  }, [fetchLive, simulatingIds.length]);

  useEffect(() => {
    const timers = simTimersRef.current;
    return () => {
      for (const timer of timers.values()) clearInterval(timer);
      timers.clear();
    };
  }, []);

  function stopSimulation(busId) {
    const existing = simTimersRef.current.get(busId);
    if (existing) {
      clearInterval(existing);
      simTimersRef.current.delete(busId);
    }
    setSimulatingIds((prev) => prev.filter((id) => id !== busId));
  }

  function startSimulation(bus) {
    if (simTimersRef.current.has(bus.id)) return;
    const path = buildInterpolatedPath(bus.stops);
    if (path.length === 0) {
      setError(`Assign a route with stops to ${bus.bus_number} before simulating.`);
      return;
    }

    setSelectedBusId(bus.id);
    let step = 0;

    const sendStep = async () => {
      const pt = path[step % path.length];
      step += 1;
      const speed = 30 + (step % 11); // 30-40 km/h
      try {
        await api('/transport/gps', {
          method: 'POST',
          body: JSON.stringify({
            busId: bus.id,
            lat: pt.lat,
            lng: pt.lng,
            speed,
            heading: 0,
            accuracy: 6,
            simulate: true,
          }),
        });
        fetchLive();
      } catch (err) {
        setError(err.message);
        stopSimulation(bus.id);
      }
    };

    sendStep();
    const timerId = setInterval(sendStep, 5000);
    simTimersRef.current.set(bus.id, timerId);
    setSimulatingIds((prev) => [...prev, bus.id]);
  }

  const selectedBus = buses.find((b) => b.id === selectedBusId) || buses[0] || null;
  const mapStops = selectedBus?.stops || [];
  const mapBuses = selectedBus ? [selectedBus] : buses;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Live Bus Tracking"
        subtitle="Real-time GPS status (updates every 15s) and built-in route simulation."
        action={
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" onClick={fetchLive}>Refresh now</button>
            <Link to="/transport" className="btn-primary">Routes & Buses</Link>
          </div>
        }
      />

      <Notice>{error}</Notice>

      {isSuperadmin ? (
        <div className="flex flex-wrap gap-3">
          <select className="input sm:max-w-xs" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
            <option value="">All branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.code} · {b.name}</option>
            ))}
          </select>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <section className="card p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {selectedBus ? `${selectedBus.bus_number} · ${selectedBus.route_name || 'No route'}` : 'Fleet Map'}
              </h2>
              <p className="text-xs text-slate-500">
                {selectedBus?.last_seen_at
                  ? `Last ping ${formatSecondsAgo(selectedBus.last_seen_at)} · ${Math.round(selectedBus.speed || 0)} km/h`
                  : 'Waiting for GPS ping from bus phone or simulator'}
              </p>
            </div>
            {selectedBus ? (
              <Link
                to={`/bus-track/${encodeURIComponent(selectedBus.bus_number)}`}
                target="_blank"
                rel="noreferrer"
                className="btn-secondary text-xs"
              >
                Open Driver Kiosk ↗
              </Link>
            ) : null}
          </div>
          <BusMap
            stops={mapStops}
            buses={mapBuses}
            heightClass="h-96"
            fitKey={`${selectedBus?.id || 'all'}-${mapStops.length}`}
          />
        </section>

        <section className="card overflow-x-auto">
          <div className="border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Buses ({buses.length})</h2>
          </div>
          {loading ? <div className="p-4"><Spinner /></div> : buses.length === 0 ? (
            <p className="p-4 text-sm text-slate-500">No buses configured yet.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {buses.map((bus) => {
                const isSimulating = simulatingIds.includes(bus.id);
                const selected = bus.id === selectedBus?.id;
                return (
                  <div
                    key={bus.id}
                    className={`space-y-2 p-4 ${selected ? 'bg-indigo-50/40' : ''}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-slate-900">
                          {bus.bus_number}{' '}
                          <span className="text-xs font-normal text-slate-500">({bus.vehicle_number})</span>
                        </p>
                        <p className="text-xs text-slate-500">
                          {bus.route_name || 'Unassigned route'} · Driver: {bus.driver_name} ({bus.driver_mobile})
                        </p>
                      </div>
                      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        bus.is_live ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'
                      }`}
                      >
                        <span className={`h-2 w-2 rounded-full ${bus.is_live ? 'animate-pulse bg-emerald-600' : 'bg-red-500'}`} />
                        {bus.is_live ? 'LIVE' : 'STOPPED'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                      <span>
                        Last Seen: <strong>{formatSecondsAgo(bus.last_seen_at)}</strong> · Speed:{' '}
                        <strong>{Math.round(bus.speed || 0)} km/h</strong>
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          className="btn-secondary px-2.5 py-1 text-xs"
                          onClick={() => setSelectedBusId(bus.id)}
                        >
                          View on Map
                        </button>
                        {canSimulate ? (
                          isSimulating ? (
                            <button
                              type="button"
                              className="btn-danger border border-red-200 bg-red-50 px-2.5 py-1 text-xs"
                              onClick={() => stopSimulation(bus.id)}
                            >
                              Stop Simulation
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn-primary px-2.5 py-1 text-xs"
                              onClick={() => startSimulation(bus)}
                            >
                              Start Dummy Simulation
                            </button>
                          )
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
