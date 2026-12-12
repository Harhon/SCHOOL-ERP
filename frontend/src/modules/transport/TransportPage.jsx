import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import BusMap from '../../components/BusMap';
import Notice from '../../components/Notice';
import PageHeader from '../../components/PageHeader';
import Pagination from '../../components/Pagination';
import SearchField from '../../components/SearchField';
import Spinner from '../../components/Spinner';
import { usePagedQuery } from '../../hooks/usePagedQuery';
import { api } from '../../services/api';
import { useAuth } from '../auth/AuthProvider';

export default function TransportPage() {
  const { can } = useAuth();
  const writable = can('transport:write');
  const isSuperadmin = can('branches:read');

  const [tab, setTab] = useState('routes');
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  // Shared lookup lists for dropdowns
  const [routesList, setRoutesList] = useState([]);
  const [busesList, setBusesList] = useState([]);

  // Paged queries
  const routesQuery = usePagedQuery('/transport/routes', branchId ? { branch_id: branchId } : {});
  const busesQuery = usePagedQuery('/transport/buses', branchId ? { branch_id: branchId } : {});
  const assignQuery = usePagedQuery('/transport/assignments', branchId ? { branch_id: branchId } : {});

  // Route & Stops state
  const [routeForm, setRouteForm] = useState(null);
  const [selectedRoute, setSelectedRoute] = useState(null);
  const [stopForm, setStopForm] = useState({ stop_name: '', lat: '', lng: '', pickup_time: '', drop_time: '' });

  // Bus state
  const [busForm, setBusForm] = useState(null);
  const [issuedKeyBanner, setIssuedKeyBanner] = useState('');

  // Student assignment state
  const [studentsOptions, setStudentsOptions] = useState([]);
  const [assignForm, setAssignForm] = useState(null);

  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isSuperadmin) return;
    api('/branches?page=1&limit=50')
      .then((body) => setBranches(body.data))
      .catch((err) => setError(err.message));
  }, [isSuperadmin]);

  useEffect(() => {
    const params = new URLSearchParams({ page: '1', limit: '50' });
    if (branchId) params.set('branch_id', branchId);
    api(`/transport/routes?${params.toString()}`)
      .then((body) => setRoutesList(body.data || []))
      .catch(() => {});
    api(`/transport/buses?${params.toString()}`)
      .then((body) => setBusesList(body.data || []))
      .catch(() => {});
  }, [branchId, routesQuery.data, busesQuery.data]);

  useEffect(() => {
    if (!writable || tab !== 'assignments') return;
    const params = new URLSearchParams({ page: '1', limit: '50', status: 'ACTIVE' });
    if (branchId) params.set('branch_id', branchId);
    api(`/students?${params.toString()}`)
      .then((body) => setStudentsOptions(body.data || []))
      .catch(() => {});
  }, [writable, tab, branchId]);

  async function onSaveRoute(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setBanner('');
    try {
      const payload = {
        branch_id: routeForm.branch_id || branchId || undefined,
        code: routeForm.code || null,
        route_name: routeForm.route_name,
        start_point: routeForm.start_point,
        end_point: routeForm.end_point,
        distance_km: routeForm.distance_km ? Number(routeForm.distance_km) : null,
        estimated_duration: routeForm.estimated_duration || null,
      };
      if (routeForm.id) {
        await api(`/transport/routes/${routeForm.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
        setBanner(`Updated route ${routeForm.route_name}.`);
      } else {
        await api('/transport/routes', { method: 'POST', body: JSON.stringify(payload) });
        setBanner(`Created route ${routeForm.route_name}.`);
      }
      setRouteForm(null);
      routesQuery.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onDeleteRoute(route) {
    if (!window.confirm(`Delete route ${route.route_name}?`)) return;
    setError('');
    try {
      await api(`/transport/routes/${route.id}`, { method: 'DELETE' });
      if (selectedRoute?.id === route.id) setSelectedRoute(null);
      routesQuery.reload();
    } catch (err) {
      setError(err.message);
    }
  }

  async function onAddStop(event) {
    event.preventDefault();
    if (!selectedRoute) return;
    setBusy(true);
    setError('');
    try {
      const created = await api(`/transport/routes/${selectedRoute.id}/stops`, {
        method: 'POST',
        body: JSON.stringify(stopForm),
      });
      setStopForm({ stop_name: '', lat: '', lng: '', pickup_time: '', drop_time: '' });
      setSelectedRoute((cur) => (cur ? { ...cur, stops: [...(cur.stops || []), created] } : cur));
      routesQuery.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onDeleteStop(stopId) {
    if (!selectedRoute || !window.confirm('Delete this stop?')) return;
    setError('');
    try {
      await api(`/transport/routes/${selectedRoute.id}/stops/${stopId}`, { method: 'DELETE' });
      setSelectedRoute((cur) => (
        cur ? { ...cur, stops: (cur.stops || []).filter((s) => s.id !== stopId) } : cur
      ));
      routesQuery.reload();
    } catch (err) {
      setError(err.message);
    }
  }

  async function onSaveBus(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setIssuedKeyBanner('');
    try {
      const payload = {
        branch_id: busForm.branch_id || branchId || undefined,
        bus_number: busForm.bus_number,
        vehicle_number: busForm.vehicle_number,
        capacity: Number(busForm.capacity || 40),
        driver_name: busForm.driver_name,
        driver_mobile: busForm.driver_mobile,
        conductor_name: busForm.conductor_name || null,
        route_id: busForm.route_id || null,
      };
      if (busForm.device_key?.trim()) payload.device_key = busForm.device_key.trim();

      let saved;
      if (busForm.id) {
        saved = await api(`/transport/buses/${busForm.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
        setBanner(`Updated ${saved.bus_number}.`);
      } else {
        saved = await api('/transport/buses', { method: 'POST', body: JSON.stringify(payload) });
        setBanner(`Created ${saved.bus_number}.`);
      }
      if (saved.device_key_once) {
        setIssuedKeyBanner(`Device Key for ${saved.bus_number}: ${saved.device_key_once} (save this on the bus phone)`);
      }
      setBusForm(null);
      busesQuery.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onDeleteBus(bus) {
    if (!window.confirm(`Delete bus ${bus.bus_number}?`)) return;
    setError('');
    try {
      await api(`/transport/buses/${bus.id}`, { method: 'DELETE' });
      busesQuery.reload();
    } catch (err) {
      setError(err.message);
    }
  }

  async function onSaveAssignment(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setBanner('');
    try {
      await api(`/transport/students/${assignForm.student_id}`, {
        method: 'PUT',
        body: JSON.stringify({
          bus_id: assignForm.bus_id,
          stop_id: assignForm.stop_id,
          pickup_time: assignForm.pickup_time || null,
          drop_time: assignForm.drop_time || null,
        }),
      });
      setBanner('Student transport assignment saved.');
      setAssignForm(null);
      assignQuery.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onRemoveAssignment(studentId) {
    if (!window.confirm('Remove student from this bus?')) return;
    setError('');
    try {
      await api(`/transport/students/${studentId}`, { method: 'DELETE' });
      assignQuery.reload();
    } catch (err) {
      setError(err.message);
    }
  }

  const selectedAssignBus = busesList.find((b) => b.id === assignForm?.bus_id);
  const selectedAssignRoute = routesList.find((r) => r.id === selectedAssignBus?.route_id);
  const assignStops = selectedAssignRoute?.stops || [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Transport Management"
        subtitle={writable ? 'Manage routes, stops, buses, and student transport.' : 'Read-only view of routes, buses, and student assignments.'}
        action={
          <div className="flex flex-wrap gap-2">
            <Link to="/transport/live" className="btn-primary">Open Live Map</Link>
          </div>
        }
      />

      <Notice>{error}</Notice>
      {banner ? <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{banner}</p> : null}
      {issuedKeyBanner ? (
        <p className="rounded-lg bg-indigo-50 px-3 py-2 font-mono text-sm font-semibold text-primary">
          {issuedKeyBanner}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-xl border border-slate-200 bg-white p-1">
          {[
            { id: 'routes', label: 'Routes & Stops' },
            { id: 'buses', label: 'Buses' },
            { id: 'assignments', label: 'Student Assignments' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                tab === item.id ? 'bg-primary text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {isSuperadmin ? (
          <select className="input sm:max-w-xs" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
            <option value="">All branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.code} · {b.name}</option>
            ))}
          </select>
        ) : null}
      </div>

      {tab === 'routes' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SearchField value={routesQuery.query} onChange={routesQuery.setQuery} placeholder="Search routes" />
            {writable ? (
              <button
                type="button"
                className="btn-primary"
                onClick={() => setRouteForm({
                  branch_id: branchId,
                  code: '',
                  route_name: '',
                  start_point: '',
                  end_point: 'School Campus',
                  distance_km: '',
                  estimated_duration: '',
                })}
              >
                Add route
              </button>
            ) : null}
          </div>

          {routeForm ? (
            <form className="card grid gap-3 p-4 sm:grid-cols-3" onSubmit={onSaveRoute}>
              {isSuperadmin && !routeForm.id ? (
                <label>
                  <span className="label">Branch</span>
                  <select
                    className="input"
                    value={routeForm.branch_id}
                    onChange={(e) => setRouteForm({ ...routeForm, branch_id: e.target.value })}
                    required
                  >
                    <option value="">Select branch</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>{b.code} · {b.name}</option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label>
                <span className="label">Code</span>
                <input className="input" value={routeForm.code} onChange={(e) => setRouteForm({ ...routeForm, code: e.target.value })} placeholder="R1" />
              </label>
              <label>
                <span className="label">Route Name</span>
                <input className="input" value={routeForm.route_name} onChange={(e) => setRouteForm({ ...routeForm, route_name: e.target.value })} required />
              </label>
              <label>
                <span className="label">Start Point</span>
                <input className="input" value={routeForm.start_point} onChange={(e) => setRouteForm({ ...routeForm, start_point: e.target.value })} required />
              </label>
              <label>
                <span className="label">End Point</span>
                <input className="input" value={routeForm.end_point} onChange={(e) => setRouteForm({ ...routeForm, end_point: e.target.value })} required />
              </label>
              <label>
                <span className="label">Distance (km)</span>
                <input className="input" type="number" step="0.1" value={routeForm.distance_km} onChange={(e) => setRouteForm({ ...routeForm, distance_km: e.target.value })} />
              </label>
              <label>
                <span className="label">Est. Duration</span>
                <input className="input" value={routeForm.estimated_duration} onChange={(e) => setRouteForm({ ...routeForm, estimated_duration: e.target.value })} placeholder="45 mins" />
              </label>
              <div className="flex gap-2 sm:col-span-3">
                <button className="btn-primary" type="submit" disabled={busy}>{routeForm.id ? 'Save' : 'Create route'}</button>
                <button className="btn-secondary" type="button" onClick={() => setRouteForm(null)}>Cancel</button>
              </div>
            </form>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
            <div className="card overflow-x-auto">
              {routesQuery.loading ? <div className="p-4"><Spinner /></div> : (
                <table className="min-w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">Route</th>
                      <th className="px-4 py-3 font-medium">Path</th>
                      <th className="px-4 py-3 font-medium">Stops</th>
                      <th className="px-4 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {routesQuery.data.length === 0 ? (
                      <tr><td className="px-4 py-6 text-slate-500" colSpan={4}>No routes yet.</td></tr>
                    ) : routesQuery.data.map((route) => (
                      <tr key={route.id} className="border-b border-slate-100 last:border-0">
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900">{route.code ? `${route.code} · ` : ''}{route.route_name}</p>
                          <p className="text-xs text-slate-500">{route.branch_code}{route.distance_km ? ` · ${route.distance_km} km` : ''}</p>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">{route.start_point} → {route.end_point}</td>
                        <td className="px-4 py-3">{(route.stops || []).length}</td>
                        <td className="px-4 py-3 text-right">
                          <button type="button" className="btn-secondary mr-1.5" onClick={() => setSelectedRoute(route)}>Stops & Map</button>
                          {writable ? (
                            <>
                              <button
                                type="button"
                                className="btn-secondary mr-1.5"
                                onClick={() => setRouteForm({
                                  id: route.id,
                                  code: route.code || '',
                                  route_name: route.route_name,
                                  start_point: route.start_point,
                                  end_point: route.end_point,
                                  distance_km: route.distance_km || '',
                                  estimated_duration: route.estimated_duration || '',
                                })}
                              >
                                Edit
                              </button>
                              <button type="button" className="btn-danger" onClick={() => onDeleteRoute(route)}>Delete</button>
                            </>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <aside className="card space-y-3 p-4">
              <h2 className="text-sm font-semibold text-slate-900">
                {selectedRoute ? `${selectedRoute.route_name} — Stops` : 'Route Map & Stops'}
              </h2>
              {!selectedRoute ? (
                <p className="text-sm text-slate-500">Click "Stops & Map" on any route to view or add stops.</p>
              ) : (
                <>
                  <BusMap
                    stops={selectedRoute.stops || []}
                    heightClass="h-56"
                    fitKey={`route-${selectedRoute.id}-${(selectedRoute.stops || []).length}`}
                    onPickLocation={writable ? ({ lat, lng }) => setStopForm((f) => ({ ...f, lat: String(lat), lng: String(lng) })) : null}
                  />
                  {writable ? (
                    <p className="text-xs text-slate-500">Tip: Click anywhere on the map to fill Latitude & Longitude.</p>
                  ) : null}

                  <ul className="max-h-48 space-y-1.5 overflow-y-auto">
                    {(selectedRoute.stops || []).map((stop) => (
                      <li key={stop.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs">
                        <div>
                          <span className="font-semibold text-slate-900">{stop.stop_order}. {stop.stop_name}</span>
                          <span className="ml-2 text-slate-500">{stop.pickup_time || '—'} / {stop.drop_time || '—'}</span>
                        </div>
                        {writable ? (
                          <button type="button" className="btn-danger px-2 py-0.5 text-xs" onClick={() => onDeleteStop(stop.id)}>
                            Remove
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ul>

                  {writable ? (
                    <form className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3" onSubmit={onAddStop}>
                      <input
                        className="input col-span-2"
                        placeholder="Stop name"
                        value={stopForm.stop_name}
                        onChange={(e) => setStopForm({ ...stopForm, stop_name: e.target.value })}
                        required
                      />
                      <input
                        className="input"
                        placeholder="Latitude"
                        value={stopForm.lat}
                        onChange={(e) => setStopForm({ ...stopForm, lat: e.target.value })}
                        required
                      />
                      <input
                        className="input"
                        placeholder="Longitude"
                        value={stopForm.lng}
                        onChange={(e) => setStopForm({ ...stopForm, lng: e.target.value })}
                        required
                      />
                      <input
                        className="input"
                        placeholder="Pickup HH:MM"
                        value={stopForm.pickup_time}
                        onChange={(e) => setStopForm({ ...stopForm, pickup_time: e.target.value })}
                      />
                      <input
                        className="input"
                        placeholder="Drop HH:MM"
                        value={stopForm.drop_time}
                        onChange={(e) => setStopForm({ ...stopForm, drop_time: e.target.value })}
                      />
                      <button className="btn-primary col-span-2" type="submit" disabled={busy}>Add stop</button>
                    </form>
                  ) : null}
                </>
              )}
            </aside>
          </div>
          <Pagination page={routesQuery.page} limit={routesQuery.limit} total={routesQuery.total} onPage={routesQuery.setPage} />
        </div>
      ) : null}

      {tab === 'buses' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SearchField value={busesQuery.query} onChange={busesQuery.setQuery} placeholder="Search bus, vehicle, driver" />
            {writable ? (
              <button
                type="button"
                className="btn-primary"
                onClick={() => setBusForm({
                  branch_id: branchId,
                  bus_number: '',
                  vehicle_number: '',
                  capacity: 40,
                  driver_name: '',
                  driver_mobile: '',
                  conductor_name: '',
                  route_id: '',
                  device_key: '',
                })}
              >
                Add bus
              </button>
            ) : null}
          </div>

          {busForm ? (
            <form className="card grid gap-3 p-4 sm:grid-cols-4" onSubmit={onSaveBus}>
              {isSuperadmin && !busForm.id ? (
                <label>
                  <span className="label">Branch</span>
                  <select className="input" value={busForm.branch_id} onChange={(e) => setBusForm({ ...busForm, branch_id: e.target.value })} required>
                    <option value="">Select branch</option>
                    {branches.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}
                  </select>
                </label>
              ) : null}
              <label>
                <span className="label">Bus Number</span>
                <input className="input uppercase" value={busForm.bus_number} onChange={(e) => setBusForm({ ...busForm, bus_number: e.target.value.toUpperCase() })} placeholder="BUS-01" required />
              </label>
              <label>
                <span className="label">Vehicle Number</span>
                <input className="input uppercase" value={busForm.vehicle_number} onChange={(e) => setBusForm({ ...busForm, vehicle_number: e.target.value.toUpperCase() })} placeholder="AP03-TA-9012" required />
              </label>
              <label>
                <span className="label">Capacity</span>
                <input className="input" type="number" min="1" max="200" value={busForm.capacity} onChange={(e) => setBusForm({ ...busForm, capacity: e.target.value })} required />
              </label>
              <label>
                <span className="label">Assigned Route</span>
                <select className="input" value={busForm.route_id} onChange={(e) => setBusForm({ ...busForm, route_id: e.target.value })}>
                  <option value="">Unassigned</option>
                  {routesList.map((r) => <option key={r.id} value={r.id}>{r.code ? `${r.code} · ` : ''}{r.route_name}</option>)}
                </select>
              </label>
              <label>
                <span className="label">Driver Name</span>
                <input className="input" value={busForm.driver_name} onChange={(e) => setBusForm({ ...busForm, driver_name: e.target.value })} required />
              </label>
              <label>
                <span className="label">Driver Mobile</span>
                <input className="input" maxLength={10} value={busForm.driver_mobile} onChange={(e) => setBusForm({ ...busForm, driver_mobile: e.target.value.replace(/\D/g, '').slice(0, 10) })} required />
              </label>
              <label>
                <span className="label">Conductor Name</span>
                <input className="input" value={busForm.conductor_name} onChange={(e) => setBusForm({ ...busForm, conductor_name: e.target.value })} />
              </label>
              <label>
                <span className="label">Device Key {busForm.id ? '(optional reset)' : '(optional)'}</span>
                <input className="input" value={busForm.device_key} onChange={(e) => setBusForm({ ...busForm, device_key: e.target.value })} placeholder="Auto-generated if blank" />
              </label>
              <div className="flex gap-2 sm:col-span-4">
                <button className="btn-primary" type="submit" disabled={busy}>{busForm.id ? 'Save' : 'Create bus'}</button>
                <button className="btn-secondary" type="button" onClick={() => setBusForm(null)}>Cancel</button>
              </div>
            </form>
          ) : null}

          <div className="card overflow-x-auto">
            {busesQuery.loading ? <div className="p-4"><Spinner /></div> : (
              <table className="min-w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Bus</th>
                    <th className="px-4 py-3 font-medium">Route</th>
                    <th className="px-4 py-3 font-medium">Driver</th>
                    <th className="px-4 py-3 font-medium">Students</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {busesQuery.data.length === 0 ? (
                    <tr><td className="px-4 py-6 text-slate-500" colSpan={5}>No buses yet.</td></tr>
                  ) : busesQuery.data.map((bus) => (
                    <tr key={bus.id} className="border-b border-slate-100 last:border-0">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{bus.bus_number}</p>
                        <p className="text-xs text-slate-500">{bus.vehicle_number} · Cap {bus.capacity}</p>
                      </td>
                      <td className="px-4 py-3">{bus.route_name || '—'}</td>
                      <td className="px-4 py-3">
                        <p>{bus.driver_name}</p>
                        <p className="font-mono text-xs text-slate-500">{bus.driver_mobile}</p>
                      </td>
                      <td className="px-4 py-3">{bus.student_count}</td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          to={`/bus-track/${encodeURIComponent(bus.bus_number)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="btn-secondary mr-1.5"
                        >
                          Driver Page ↗
                        </Link>
                        {writable ? (
                          <>
                            <button
                              type="button"
                              className="btn-secondary mr-1.5"
                              onClick={() => setBusForm({
                                id: bus.id,
                                bus_number: bus.bus_number,
                                vehicle_number: bus.vehicle_number,
                                capacity: bus.capacity,
                                driver_name: bus.driver_name,
                                driver_mobile: bus.driver_mobile,
                                conductor_name: bus.conductor_name || '',
                                route_id: bus.route_id || '',
                                device_key: '',
                              })}
                            >
                              Edit
                            </button>
                            <button type="button" className="btn-danger" onClick={() => onDeleteBus(bus)}>Delete</button>
                          </>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <Pagination page={busesQuery.page} limit={busesQuery.limit} total={busesQuery.total} onPage={busesQuery.setPage} />
        </div>
      ) : null}

      {tab === 'assignments' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SearchField value={assignQuery.query} onChange={assignQuery.setQuery} placeholder="Search student, bus, or stop" />
            {writable ? (
              <button
                type="button"
                className="btn-primary"
                onClick={() => setAssignForm({ student_id: '', bus_id: '', stop_id: '', pickup_time: '', drop_time: '' })}
              >
                Assign student to bus
              </button>
            ) : null}
          </div>

          {assignForm ? (
            <form className="card grid gap-3 p-4 sm:grid-cols-3" onSubmit={onSaveAssignment}>
              <label>
                <span className="label">Student</span>
                <select className="input" value={assignForm.student_id} onChange={(e) => setAssignForm({ ...assignForm, student_id: e.target.value })} required>
                  <option value="">Select student</option>
                  {studentsOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.admission_no} · {s.first_name} {s.last_name || ''} ({s.class_name || ''})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="label">Bus</span>
                <select className="input" value={assignForm.bus_id} onChange={(e) => setAssignForm({ ...assignForm, bus_id: e.target.value, stop_id: '' })} required>
                  <option value="">Select bus</option>
                  {busesList.map((b) => (
                    <option key={b.id} value={b.id}>{b.bus_number} · {b.route_name || 'No route'}</option>
                  ))}
                </select>
              </label>
              <label>
                <span className="label">Boarding Stop</span>
                <select
                  className="input"
                  value={assignForm.stop_id}
                  onChange={(e) => {
                    const stop = assignStops.find((s) => s.id === e.target.value);
                    setAssignForm({
                      ...assignForm,
                      stop_id: e.target.value,
                      pickup_time: stop?.pickup_time || '',
                      drop_time: stop?.drop_time || '',
                    });
                  }}
                  required
                  disabled={!assignForm.bus_id}
                >
                  <option value="">Select stop</option>
                  {assignStops.map((st) => (
                    <option key={st.id} value={st.id}>{st.stop_order}. {st.stop_name} ({st.pickup_time || '—'})</option>
                  ))}
                </select>
              </label>
              <label>
                <span className="label">Pickup Time (HH:MM)</span>
                <input className="input" value={assignForm.pickup_time} onChange={(e) => setAssignForm({ ...assignForm, pickup_time: e.target.value })} placeholder="08:00" />
              </label>
              <label>
                <span className="label">Drop Time (HH:MM)</span>
                <input className="input" value={assignForm.drop_time} onChange={(e) => setAssignForm({ ...assignForm, drop_time: e.target.value })} placeholder="16:30" />
              </label>
              <div className="flex items-end gap-2">
                <button className="btn-primary" type="submit" disabled={busy}>Save</button>
                <button className="btn-secondary" type="button" onClick={() => setAssignForm(null)}>Cancel</button>
              </div>
            </form>
          ) : null}

          <div className="card overflow-x-auto">
            {assignQuery.loading ? <div className="p-4"><Spinner /></div> : (
              <table className="min-w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Student</th>
                    <th className="px-4 py-3 font-medium">Bus</th>
                    <th className="px-4 py-3 font-medium">Stop</th>
                    <th className="px-4 py-3 font-medium">Pickup / Drop</th>
                    {writable ? <th className="px-4 py-3 font-medium text-right">Actions</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {assignQuery.data.length === 0 ? (
                    <tr><td className="px-4 py-6 text-slate-500" colSpan={writable ? 5 : 4}>No student transport assignments yet.</td></tr>
                  ) : assignQuery.data.map((row) => (
                    <tr key={row.student_id} className="border-b border-slate-100 last:border-0">
                      <td className="px-4 py-3">
                        <span className="font-mono text-xs font-semibold text-primary">{row.admission_no}</span>{' '}
                        <span className="font-medium text-slate-900">{row.first_name} {row.last_name || ''}</span>
                        <span className="block text-xs text-slate-500">{row.class_name ? `${row.class_name} · ${row.section_name}` : ''}</span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{row.bus_number}</p>
                        <p className="text-xs text-slate-500">{row.route_name || ''}</p>
                      </td>
                      <td className="px-4 py-3">{row.stop_name}</td>
                      <td className="px-4 py-3 text-slate-600">{row.pickup_time || '—'} / {row.drop_time || '—'}</td>
                      {writable ? (
                        <td className="px-4 py-3 text-right">
                          <button type="button" className="btn-danger" onClick={() => onRemoveAssignment(row.student_id)}>Remove</button>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <Pagination page={assignQuery.page} limit={assignQuery.limit} total={assignQuery.total} onPage={assignQuery.setPage} />
        </div>
      ) : null}
    </div>
  );
}
