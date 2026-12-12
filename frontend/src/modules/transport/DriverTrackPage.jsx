import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';

const API_BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');

const FALLBACK_TIRUPATI_POINTS = [
  { lat: 13.6833, lng: 79.4250, stop_name: 'Tirumala Bus Stand' },
  { lat: 13.6283, lng: 79.4208, stop_name: 'Tirupati Railway Station' },
  { lat: 13.6333, lng: 79.4167, stop_name: 'Alipiri' },
  { lat: 13.6538, lng: 79.4183, stop_name: 'School Campus' },
];

export default function DriverTrackPage() {
  const { busId } = useParams();
  const normalizedRef = decodeURIComponent(busId || '').trim();
  const keyStorage = `bus_device_key_${normalizedRef}`;
  const liveStorage = `bus_tracking_live_${normalizedRef}`;
  const dummyStorage = `bus_tracking_dummy_${normalizedRef}`;

  const [busInfo, setBusInfo] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [deviceKey, setDeviceKey] = useState(() => localStorage.getItem(keyStorage) || '');
  const [keyDraft, setKeyDraft] = useState(() => localStorage.getItem(keyStorage) || '');
  const [verifyingKey, setVerifyingKey] = useState(false);
  const [keyError, setKeyError] = useState('');

  const [isLive, setIsLive] = useState(() => (
    Boolean(localStorage.getItem(keyStorage)) && localStorage.getItem(liveStorage) === 'true'
  ));
  const [dummyMode, setDummyMode] = useState(() => localStorage.getItem(dummyStorage) === 'true');
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [statusError, setStatusError] = useState('');

  const [lastSentAt, setLastSentAt] = useState(null);
  const [secondsSinceSent, setSecondsSinceSent] = useState(null);
  const [speedKmh, setSpeedKmh] = useState(0);
  const [accuracyM, setAccuracyM] = useState(null);
  const [currentCoords, setCurrentCoords] = useState(null);

  const watchIdRef = useRef(null);
  const timerRef = useRef(null);
  const wakeLockRef = useRef(null);
  const lastPingMsRef = useRef(0);
  const dummyIdxRef = useRef(0);
  const latestCoordsRef = useRef(null);

  useEffect(() => {
    fetch(`${API_BASE}/transport/driver-info/${encodeURIComponent(normalizedRef)}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Bus not found');
        setBusInfo(data);
        setLoadError('');
      })
      .catch((err) => setLoadError(err.message));
  }, [normalizedRef]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!lastSentAt) {
      setSecondsSinceSent(null);
      return undefined;
    }
    const updateTicker = () => {
      setSecondsSinceSent(Math.max(0, Math.floor((Date.now() - lastSentAt) / 1000)));
    };
    updateTicker();
    const id = setInterval(updateTicker, 1000);
    return () => clearInterval(id);
  }, [lastSentAt]);

  const acquireWakeLock = useCallback(async () => {
    try {
      if ('wakeLock' in navigator && !wakeLockRef.current) {
        wakeLockRef.current = await navigator.wakeLock.request('screen');
        wakeLockRef.current.addEventListener('release', () => {
          wakeLockRef.current = null;
        });
      }
    } catch {
      /* Wake Lock optional on unsupported browsers */
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    try {
      if (wakeLockRef.current) {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
      }
    } catch {
      /* ignore */
    }
  }, []);

  const rejectInvalidKey = useCallback((message) => {
    localStorage.removeItem(keyStorage);
    localStorage.removeItem(liveStorage);
    setDeviceKey('');
    setIsLive(false);
    setDummyMode(false);
    setKeyError(message || 'Invalid bus device key. Location sharing blocked.');
    setStatusError('');
  }, [keyStorage, liveStorage]);

  const sendGpsPing = useCallback(async (coords) => {
    if (!deviceKey) return;
    if (!navigator.onLine) {
      setStatusError('No Internet - Retrying...');
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/transport/gps`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          busId: busInfo?.id || normalizedRef,
          deviceKey,
          lat: coords.lat,
          lng: coords.lng,
          speed: coords.speed ?? 0,
          heading: coords.heading ?? 0,
          accuracy: coords.accuracy ?? null,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403) {
        rejectInvalidKey(body.error || 'Invalid bus device key — location sharing stopped');
        return;
      }
      if (!res.ok) {
        setStatusError(body.error || 'Failed to send GPS');
        return;
      }
      setStatusError('');
      setLastSentAt(Date.now());
    } catch {
      setStatusError('No Internet - Retrying...');
    }
  }, [busInfo?.id, deviceKey, normalizedRef, rejectInvalidKey]);

  const stopTrackingCleanup = useCallback(() => {
    if (watchIdRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    releaseWakeLock();
  }, [releaseWakeLock]);

  useEffect(() => {
    if (!isLive || !deviceKey) {
      stopTrackingCleanup();
      return undefined;
    }

    localStorage.setItem(liveStorage, 'true');
    localStorage.setItem(dummyStorage, dummyMode ? 'true' : 'false');
    acquireWakeLock();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') acquireWakeLock();
    };
    document.addEventListener('visibilitychange', onVisibility);

    if (dummyMode) {
      const points = busInfo?.stops?.length ? busInfo.stops : FALLBACK_TIRUPATI_POINTS;
      const emitDummy = () => {
        const stop = points[dummyIdxRef.current % points.length];
        dummyIdxRef.current += 1;
        const speed = 34;
        const coords = { lat: Number(stop.lat), lng: Number(stop.lng), speed, heading: 0, accuracy: 8 };
        latestCoordsRef.current = coords;
        setCurrentCoords(coords);
        setSpeedKmh(speed);
        setAccuracyM(8);
        lastPingMsRef.current = Date.now();
        sendGpsPing(coords);
      };
      emitDummy();
      timerRef.current = setInterval(emitDummy, 10500);
    } else if ('geolocation' in navigator) {
      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          const speedVal = pos.coords.speed !== null && pos.coords.speed >= 0
            ? Math.round(pos.coords.speed * 3.6)
            : 0;
          const coords = {
            lat: Number(pos.coords.latitude.toFixed(6)),
            lng: Number(pos.coords.longitude.toFixed(6)),
            speed: speedVal,
            heading: pos.coords.heading ?? 0,
            accuracy: pos.coords.accuracy ? Math.round(pos.coords.accuracy) : null,
          };
          latestCoordsRef.current = coords;
          setCurrentCoords(coords);
          setSpeedKmh(speedVal);
          setAccuracyM(coords.accuracy);

          const now = Date.now();
          if (now - lastPingMsRef.current >= 10000) {
            lastPingMsRef.current = now;
            sendGpsPing(coords);
          }
        },
        (err) => {
          setStatusError(err.message || 'Location permission denied');
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
      );

      timerRef.current = setInterval(() => {
        if (latestCoordsRef.current && Date.now() - lastPingMsRef.current >= 10000) {
          lastPingMsRef.current = Date.now();
          sendGpsPing(latestCoordsRef.current);
        }
      }, 10500);
    } else {
      setStatusError('GPS is not supported in this browser. Use Dummy Location for testing.');
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stopTrackingCleanup();
    };
  }, [
    isLive,
    dummyMode,
    deviceKey,
    busInfo?.stops,
    liveStorage,
    dummyStorage,
    acquireWakeLock,
    sendGpsPing,
    stopTrackingCleanup,
  ]);

  // Prevent accidental exit / back button while LIVE
  useEffect(() => {
    if (!isLive) return undefined;
    const onBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = 'Are you sure to stop tracking?';
    };
    window.history.pushState(null, '', window.location.href);
    const onPopState = () => {
      const ok = window.confirm('Are you sure to stop tracking?');
      if (ok) {
        localStorage.removeItem(liveStorage);
        setIsLive(false);
      } else {
        window.history.pushState(null, '', window.location.href);
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('popstate', onPopState);
    };
  }, [isLive, liveStorage]);

  async function onSaveDeviceKey(event) {
    event.preventDefault();
    const cleaned = keyDraft.trim();
    if (!cleaned) return;
    setVerifyingKey(true);
    setKeyError('');
    try {
      const res = await fetch(`${API_BASE}/transport/verify-device-key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          busId: busInfo?.id || normalizedRef,
          deviceKey: cleaned,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        localStorage.removeItem(keyStorage);
        setKeyError(body.error || 'Invalid bus device key. Cannot share location.');
        return;
      }
      localStorage.setItem(keyStorage, cleaned);
      setDeviceKey(cleaned);
      setKeyError('');
    } catch {
      setKeyError('Cannot reach server to verify device key.');
    } finally {
      setVerifyingKey(false);
    }
  }

  function onToggleTracking() {
    if (!deviceKey) return;
    if (isLive) {
      if (!window.confirm('Are you sure to stop tracking?')) return;
      localStorage.removeItem(liveStorage);
      setIsLive(false);
    } else {
      setStatusError('');
      lastPingMsRef.current = 0;
      setIsLive(true);
    }
  }

  function onStartDummy() {
    if (!deviceKey) return;
    setDummyMode(true);
    setStatusError('');
    lastPingMsRef.current = 0;
    setIsLive(true);
  }

  const displayBusNumber = busInfo?.bus_number || normalizedRef.toUpperCase();

  return (
    <div className="flex min-h-screen flex-col items-center justify-between bg-slate-950 px-5 py-8 text-white select-none">
      <div className="w-full max-w-md text-center">
        <p className="text-xs font-semibold uppercase tracking-widest text-slate-400">Driver GPS Kiosk</p>
        <h1 className="mt-2 text-5xl font-bold tracking-tight text-white">{displayBusNumber}</h1>
        {busInfo ? (
          <p className="mt-1 text-sm text-slate-400">
            {busInfo.vehicle_number}{busInfo.route_name ? ` · ${busInfo.route_name}` : ''}
          </p>
        ) : null}
        {loadError ? (
          <p className="mt-3 rounded-xl bg-red-500/20 px-4 py-2 text-sm text-red-200">{loadError}</p>
        ) : null}

        <div className="mt-6 flex items-center justify-center">
          <span className={`inline-flex items-center gap-2.5 rounded-full px-6 py-2 text-base font-bold tracking-wide ${
            isLive ? 'bg-emerald-500/20 text-emerald-300 ring-2 ring-emerald-400' : 'bg-red-500/20 text-red-300 ring-2 ring-red-500/60'
          }`}
          >
            <span className={`h-3.5 w-3.5 rounded-full ${isLive ? 'animate-pulse bg-emerald-400' : 'bg-red-500'}`} />
            {isLive ? 'LIVE' : 'STOPPED'}
          </span>
        </div>

        {isLive ? (
          <p className="mt-3 text-sm font-medium text-amber-300">Keep this page open while driving</p>
        ) : null}

        {!isOnline || statusError ? (
          <p className="mt-3 rounded-xl bg-amber-500/20 px-4 py-2 text-sm font-medium text-amber-200">
            {!isOnline ? 'No Internet - Retrying...' : statusError}
          </p>
        ) : null}
      </div>

      <div className="my-6 w-full max-w-md space-y-4">
        {!deviceKey ? (
          <form className="space-y-3 rounded-2xl bg-slate-900 p-5 ring-1 ring-slate-800" onSubmit={onSaveDeviceKey}>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-slate-300">
                Enter Bus Device Key (required before sharing location)
              </span>
              <input
                className="w-full rounded-xl border border-slate-700 bg-slate-800 px-4 py-3 text-base text-white outline-none focus:border-indigo-400"
                value={keyDraft}
                onChange={(e) => {
                  setKeyDraft(e.target.value);
                  setKeyError('');
                }}
                placeholder="Enter key given by school admin"
                required
              />
            </label>
            {keyError ? (
              <p className="rounded-xl bg-red-500/20 px-3 py-2 text-sm font-medium text-red-200">{keyError}</p>
            ) : null}
            <button
              type="submit"
              disabled={verifyingKey || Boolean(loadError)}
              className="w-full rounded-xl bg-primary py-3.5 text-base font-semibold text-white disabled:opacity-60"
            >
              {verifyingKey ? 'Verifying Key…' : 'Verify & Save Device Key'}
            </button>
          </form>
        ) : (
          <>
            <button
              type="button"
              onClick={onToggleTracking}
              className={`w-full rounded-3xl py-8 text-2xl font-extrabold tracking-wide shadow-lg transition active:scale-[0.98] ${
                isLive
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'bg-emerald-600 text-white hover:bg-emerald-700'
              }`}
            >
              {isLive ? 'STOP TRACKING' : 'START TRACKING'}
            </button>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onStartDummy}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm font-semibold text-slate-200 hover:bg-slate-800"
              >
                {dummyMode && isLive ? 'Dummy Location Active' : 'Use Dummy Location'}
              </button>
              {!isLive ? (
                <button
                  type="button"
                  onClick={() => {
                    localStorage.removeItem(keyStorage);
                    setDeviceKey('');
                    setKeyDraft('');
                    setKeyError('');
                  }}
                  className="rounded-xl border border-slate-800 px-3 py-3 text-xs text-slate-400 hover:text-white"
                >
                  Change Key
                </button>
              ) : null}
            </div>
          </>
        )}
      </div>

      <div className="grid w-full max-w-md grid-cols-3 gap-3 rounded-2xl bg-slate-900 p-4 text-center ring-1 ring-slate-800">
        <div>
          <p className="text-[11px] uppercase tracking-wide text-slate-400">Last Sent</p>
          <p className="mt-1 text-base font-bold text-white">
            {secondsSinceSent === null ? '—' : `${secondsSinceSent}s ago`}
          </p>
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-wide text-slate-400">Speed</p>
          <p className="mt-1 text-base font-bold text-white">{speedKmh} km/h</p>
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-wide text-slate-400">GPS Signal</p>
          <p className="mt-1 text-base font-bold text-white">
            {dummyMode && isLive ? 'Simulated' : accuracyM ? `±${accuracyM}m` : currentCoords ? 'Locked' : 'Waiting'}
          </p>
        </div>
      </div>
    </div>
  );
}
