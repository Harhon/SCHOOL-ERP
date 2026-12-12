import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import BusMap from '../../components/BusMap';
import Notice from '../../components/Notice';
import Spinner from '../../components/Spinner';
import { api } from '../../services/api';
import { calculateEtaText, formatSecondsAgo } from '../../utils/geo';
import { useAuth } from '../auth/AuthProvider';

export default function DashboardPage() {
  const { user, can } = useAuth();
  const isParent = user?.role === 'PARENT';
  const [children, setChildren] = useState([]);
  const [loadingChildren, setLoadingChildren] = useState(false);
  const [error, setError] = useState('');

  // Parent live bus tracking modal/panel state
  const [trackingChild, setTrackingChild] = useState(null);
  const [liveBusData, setLiveBusData] = useState(null);
  const [liveError, setLiveError] = useState('');

  const loadChildren = useCallback(() => {
    if (!isParent) return;
    api('/parents/me/children')
      .then((body) => {
        setChildren(body.data || []);
        setError('');
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoadingChildren(false));
  }, [isParent]);

  useEffect(() => {
    if (!isParent) return;
    setLoadingChildren(true);
    loadChildren();
  }, [isParent, loadChildren]);

  const fetchTrackedBus = useCallback(async (busId) => {
    try {
      const body = await api(`/transport/live/${busId}`);
      setLiveBusData(body);
      setLiveError('');
    } catch (err) {
      setLiveError(err.message);
    }
  }, []);

  useEffect(() => {
    if (!trackingChild?.transport?.bus_id) {
      setLiveBusData(null);
      return undefined;
    }
    fetchTrackedBus(trackingChild.transport.bus_id);
    const timer = setInterval(() => {
      fetchTrackedBus(trackingChild.transport.bus_id);
      loadChildren();
    }, 15000);
    return () => clearInterval(timer);
  }, [trackingChild, fetchTrackedBus, loadChildren]);

  const activeBusForMap = liveBusData?.location
    ? [{
      id: liveBusData.bus.id,
      bus_number: liveBusData.bus.bus_number,
      vehicle_number: liveBusData.bus.vehicle_number,
      lat: liveBusData.location.lat,
      lng: liveBusData.location.lng,
      speed: liveBusData.location.speed,
      is_live: liveBusData.is_live,
    }]
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Dashboard</h1>
        <p className="mt-1 text-sm text-slate-500">Multi-branch School ERP · Play School to 12th, Andhra Pradesh.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <section className="card p-5">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Branch</p>
          <p className="mt-2 text-lg font-semibold text-slate-900">{user.branch_name}</p>
          {user.branch_code ? <p className="text-sm text-slate-500">{user.branch_code}</p> : null}
        </section>
        <section className="card p-5">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Role</p>
          <p className="mt-2 text-lg font-semibold text-slate-900">{user.role}</p>
        </section>
      </div>

      {isParent ? (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold text-slate-900">My Children</h2>
          <Notice>{error}</Notice>

          {trackingChild?.transport ? (
            <section className="card space-y-3 border-indigo-200 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold text-slate-900">
                      Live Bus · {trackingChild.transport.bus_number}
                    </h3>
                    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      liveBusData?.is_live ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'
                    }`}
                    >
                      <span className={`h-2 w-2 rounded-full ${liveBusData?.is_live ? 'animate-pulse bg-emerald-600' : 'bg-red-500'}`} />
                      {liveBusData?.is_live ? 'LIVE' : 'STOPPED'}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-medium text-primary">
                    {calculateEtaText(
                      liveBusData?.location?.lat,
                      liveBusData?.location?.lng,
                      trackingChild.transport.stop_lat,
                      trackingChild.transport.stop_lng,
                      liveBusData?.location?.speed
                    )}
                  </p>
                  <p className="text-xs text-slate-500">
                    Stop: {trackingChild.transport.stop_name} · Last updated:{' '}
                    {formatSecondsAgo(liveBusData?.location?.last_seen_at)} · Auto-refreshes every 15s
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn-secondary text-xs"
                    onClick={() => fetchTrackedBus(trackingChild.transport.bus_id)}
                  >
                    Refresh
                  </button>
                  <button
                    type="button"
                    className="btn-secondary text-xs"
                    onClick={() => setTrackingChild(null)}
                  >
                    Close Map
                  </button>
                </div>
              </div>
              <Notice>{liveError}</Notice>
              <BusMap
                stops={liveBusData?.stops || []}
                buses={activeBusForMap}
                highlightStopId={trackingChild.transport.stop_id}
                heightClass="h-80"
                fitKey={`parent-${trackingChild.id}-${trackingChild.transport.bus_id}-${(liveBusData?.stops || []).length}`}
              />
            </section>
          ) : null}

          {loadingChildren ? (
            <div className="card p-5"><Spinner label="Loading children" /></div>
          ) : children.length === 0 ? (
            <div className="card p-5 text-sm text-slate-600">No students are linked to this mobile number yet.</div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {children.map((child) => (
                <article key={child.id} className="card space-y-4 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="inline-block rounded-md bg-indigo-50 px-2.5 py-1 font-mono text-xs font-semibold text-primary">
                        {child.admission_no}
                      </span>
                      <h3 className="mt-2 text-base font-semibold text-slate-900">
                        {child.first_name} {child.last_name || ''}
                      </h3>
                    </div>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                      child.status === 'ACTIVE' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                    }`}
                    >
                      {child.status}
                    </span>
                  </div>

                  <dl className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <dt className="text-xs text-slate-500">Branch</dt>
                      <dd className="font-medium text-slate-800">{child.branch_code} · {child.branch_name}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Class & Section</dt>
                      <dd className="font-medium text-slate-800">
                        {child.class_name ? `${child.class_name} · ${child.section_name}` : '—'}
                      </dd>
                    </div>
                  </dl>

                  {child.transport ? (
                    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">School Bus</p>
                          <p className="text-sm font-semibold text-slate-900">
                            {child.transport.bus_number} · {child.transport.vehicle_number}
                          </p>
                        </div>
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          child.transport.is_live ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'
                        }`}
                        >
                          <span className={`h-2 w-2 rounded-full ${child.transport.is_live ? 'animate-pulse bg-emerald-600' : 'bg-red-500'}`} />
                          {child.transport.is_live ? 'LIVE' : 'STOPPED'}
                        </span>
                      </div>

                      <dl className="grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <dt className="text-slate-500">Stop</dt>
                          <dd className="font-medium text-slate-800">{child.transport.stop_name}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500">Pickup Time</dt>
                          <dd className="font-medium text-slate-800">{child.transport.pickup_time || '—'}</dd>
                        </div>
                        <div className="col-span-2">
                          <dt className="text-slate-500">Driver</dt>
                          <dd className="font-medium text-slate-800">
                            {child.transport.driver_name} · {child.transport.driver_mobile}
                          </dd>
                        </div>
                      </dl>

                      <button
                        type="button"
                        className="btn-primary w-full"
                        onClick={() => setTrackingChild(child)}
                      >
                        Track Live Bus
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">No school bus assigned.</p>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="card p-5">
          <h2 className="text-sm font-semibold text-slate-900">Active Modules: Students, Parents & Live Bus Tracking</h2>
          <p className="mt-1 text-sm text-slate-600">
            Manage admissions, mobile parent logins, routes/stops, and real-time 15s bus GPS tracking.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {can('students:read') ? <Link className="btn-primary" to="/students">Open Students</Link> : null}
            {can('transport:read') ? <Link className="btn-secondary" to="/transport/live">Live Bus Map</Link> : null}
            {can('transport:read') ? <Link className="btn-secondary" to="/transport">Routes & Buses</Link> : null}
            {can('parents:read') ? <Link className="btn-secondary" to="/parents">View Parents</Link> : null}
          </div>
        </section>
      )}
    </div>
  );
}
