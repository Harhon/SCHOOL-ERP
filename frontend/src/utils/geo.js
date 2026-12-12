export function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = (
    Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  );
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function calculateEtaText(busLat, busLng, stopLat, stopLng, speedKmh) {
  if (
    busLat === null || busLat === undefined
    || busLng === null || busLng === undefined
    || stopLat === null || stopLat === undefined
    || stopLng === null || stopLng === undefined
  ) {
    return 'Waiting for live GPS signal';
  }
  const distKm = haversineKm(Number(busLat), Number(busLng), Number(stopLat), Number(stopLng));
  if (distKm < 0.15) return 'Bus is at your stop';
  const effectiveSpeed = Number(speedKmh) >= 10 ? Number(speedKmh) : 28;
  const mins = Math.max(1, Math.round((distKm / effectiveSpeed) * 60));
  return `Bus is ~${mins} min${mins === 1 ? '' : 's'} away (${distKm.toFixed(1)} km)`;
}

export function formatSecondsAgo(isoTime) {
  if (!isoTime) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoTime).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
}
