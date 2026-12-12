const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const pool = require('../../config/db');
const { requireAuth } = require('../../middlewares/auth');
const { requirePermission } = require('../../middlewares/rbac');
const { asyncHandler, httpError } = require('../../utils/http');
const { parsePagination, pageResult } = require('../../utils/pagination');
const { searchPattern } = require('../../utils/search');
const { resolveBranchId, assertOwnBranch } = require('../../utils/scope');
const {
  assertUuid,
  requiredText,
  optionalText,
  mobileNumber,
  coordinate,
  optionalCoordinate,
  optionalPositiveNumber,
  optionalTimeText,
} = require('../../utils/validate');

const router = express.Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function hashDeviceKey(key) {
  return crypto.createHash('sha256').update(String(key || '')).digest('hex');
}

function generateDeviceKey(busNumber) {
  const prefix = String(busNumber || 'BUS').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 6) || 'BUS';
  return `${prefix}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}

function isMatchingDeviceKey(providedKey, expectedHash) {
  if (!providedKey || !expectedHash) return false;
  const providedHash = hashDeviceKey(providedKey);
  const a = Buffer.from(providedHash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const deviceKeyLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many device key attempts. Try again in 5 minutes.' },
});

async function resolveBusByRef(client, busRef) {
  const ref = String(busRef || '').trim();
  if (!ref) throw httpError(400, 'Bus identifier is required');
  const byUuid = UUID_RE.test(ref);
  const { rows } = await client.query(
    `SELECT b.id, b.branch_id, b.route_id, b.bus_number, b.vehicle_number, b.capacity,
            b.driver_name, b.driver_mobile, b.conductor_name, b.device_key_hash, b.is_active,
            br.code AS branch_code, br.name AS branch_name,
            r.code AS route_code, r.route_name, r.start_point, r.end_point, r.end_lat, r.end_lng,
            r.distance_km, r.estimated_duration
     FROM buses b
     JOIN branches br ON br.id = b.branch_id
     LEFT JOIN transport_routes r ON r.id = b.route_id
     WHERE ${byUuid ? 'b.id = $1' : 'UPPER(b.bus_number) = UPPER($1)'}
     ORDER BY b.created_at ASC
     LIMIT 1`,
    [ref]
  );
  if (!rows[0]) throw httpError(404, 'Bus not found');
  return rows[0];
}

async function loadRouteStops(client, routeId) {
  if (!routeId) return [];
  const { rows } = await client.query(
    `SELECT id, route_id, stop_order, stop_name,
            lat::float8 AS lat, lng::float8 AS lng,
            pickup_time, drop_time
     FROM route_stops
     WHERE route_id = $1
     ORDER BY stop_order ASC`,
    [routeId]
  );
  return rows;
}

function tryReadJwt(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  try {
    return jwt.verify(token, process.env.JWT_ACCESS_SECRET);
  } catch {
    return null;
  }
}

// Public non-sensitive bus/route metadata for the driver kiosk page (/bus-track/:busId)
router.get('/driver-info/:busId', asyncHandler(async (req, res) => {
  const bus = await resolveBusByRef(pool, req.params.busId);
  const stops = await loadRouteStops(pool, bus.route_id);
  const locRes = await pool.query(
    `SELECT lat::float8 AS lat, lng::float8 AS lng, speed::float8 AS speed,
            heading::float8 AS heading, last_seen_at
     FROM bus_locations WHERE bus_id = $1`,
    [bus.id]
  );

  res.json({
    id: bus.id,
    bus_number: bus.bus_number,
    vehicle_number: bus.vehicle_number,
    is_active: bus.is_active,
    route_name: bus.route_name,
    start_point: bus.start_point,
    end_point: bus.end_point,
    stops,
    last_location: locRes.rows[0] || null,
  });
}));

// Verify bus device key before saving on driver phone
router.post('/verify-device-key', deviceKeyLimiter, asyncHandler(async (req, res) => {
  const busRef = req.body?.busId ?? req.body?.bus_id;
  const deviceKey = String(req.body?.deviceKey ?? req.body?.device_key ?? '').trim();
  if (!deviceKey) {
    throw httpError(400, 'Device key is required');
  }
  const bus = await resolveBusByRef(pool, busRef);
  if (!bus.is_active) {
    throw httpError(403, 'Bus is inactive');
  }
  if (!isMatchingDeviceKey(deviceKey, bus.device_key_hash)) {
    throw httpError(401, 'Invalid bus device key');
  }
  res.json({ ok: true, id: bus.id, bus_number: bus.bus_number });
}));

// GPS ingestion endpoint (deviceKey from bus phone, OR SUPERADMIN simulator JWT)
router.post('/gps', asyncHandler(async (req, res) => {
  const busRef = req.body?.busId ?? req.body?.bus_id;
  const deviceKey = String(req.body?.deviceKey ?? req.body?.device_key ?? req.headers['x-device-key'] ?? '').trim();
  const lat = coordinate(req.body?.lat, -90, 90, 'Latitude');
  const lng = coordinate(req.body?.lng, -180, 180, 'Longitude');
  const speed = optionalPositiveNumber(req.body?.speed, 200, 'Speed') ?? 0;
  const heading = optionalPositiveNumber(req.body?.heading, 360, 'Heading') ?? 0;
  const accuracy = optionalPositiveNumber(req.body?.accuracy, 50000, 'Accuracy');

  const bus = await resolveBusByRef(pool, busRef);
  if (!bus.is_active) {
    throw httpError(403, 'Bus is inactive');
  }

  const jwtUser = tryReadJwt(req);
  const isSuperadminSim = Boolean(jwtUser?.role === 'SUPERADMIN' && req.body?.simulate === true);

  if (!isSuperadminSim) {
    if (!deviceKey) {
      throw httpError(401, 'Device key is required');
    }
    if (!isMatchingDeviceKey(deviceKey, bus.device_key_hash)) {
      throw httpError(401, 'Invalid bus device key');
    }
  }

  // Only 1 latest row per bus; real device pings throttled to max 1 per 10 seconds
  const { rows } = await pool.query(
    `INSERT INTO bus_locations (bus_id, branch_id, lat, lng, speed, heading, accuracy, last_seen_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, now())
     ON CONFLICT (bus_id) DO UPDATE
     SET lat = EXCLUDED.lat,
         lng = EXCLUDED.lng,
         speed = EXCLUDED.speed,
         heading = EXCLUDED.heading,
         accuracy = EXCLUDED.accuracy,
         last_seen_at = now()
     WHERE $8::boolean = true
        OR bus_locations.last_seen_at <= now() - interval '10 seconds'
     RETURNING bus_id, lat::float8 AS lat, lng::float8 AS lng,
               speed::float8 AS speed, heading::float8 AS heading,
               accuracy::float8 AS accuracy, last_seen_at`,
    [bus.id, bus.branch_id, lat, lng, speed, heading, accuracy, isSuperadminSim]
  );

  if (!rows[0]) {
    res.json({ ok: true, throttled: true, bus_number: bus.bus_number });
    return;
  }

  res.json({ ok: true, throttled: false, bus_number: bus.bus_number, location: rows[0] });
}));

// All routes below require authenticated ERP user
router.use(requireAuth);

// --- Live Tracking Views ---

router.get('/live', requirePermission('transport:read'), asyncHandler(async (req, res) => {
  const params = [];
  const where = [];

  if (req.user.role === 'SUPERADMIN') {
    if (req.query.branch_id) {
      params.push(assertUuid(req.query.branch_id, 'branch id'));
      where.push(`b.branch_id = $${params.length}`);
    }
  } else {
    params.push(req.user.branch_id);
    where.push(`b.branch_id = $${params.length}`);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const { rows } = await pool.query(
    `SELECT b.id, b.branch_id, b.route_id, b.bus_number, b.vehicle_number, b.capacity,
            b.driver_name, b.driver_mobile, b.conductor_name, b.is_active,
            br.code AS branch_code, br.name AS branch_name,
            r.code AS route_code, r.route_name, r.start_point, r.end_point,
            r.end_lat::float8 AS end_lat, r.end_lng::float8 AS end_lng,
            bl.lat::float8 AS lat, bl.lng::float8 AS lng,
            bl.speed::float8 AS speed, bl.heading::float8 AS heading,
            bl.accuracy::float8 AS accuracy, bl.last_seen_at,
            CASE
              WHEN bl.last_seen_at IS NOT NULL AND bl.last_seen_at >= now() - interval '60 seconds' THEN true
              ELSE false
            END AS is_live,
            COALESCE(st.stops, '[]'::json) AS stops
     FROM buses b
     JOIN branches br ON br.id = b.branch_id
     LEFT JOIN transport_routes r ON r.id = b.route_id
     LEFT JOIN bus_locations bl ON bl.bus_id = b.id
     LEFT JOIN LATERAL (
       SELECT json_agg(
         json_build_object(
           'id', rs.id,
           'stop_order', rs.stop_order,
           'stop_name', rs.stop_name,
           'lat', rs.lat::float8,
           'lng', rs.lng::float8,
           'pickup_time', rs.pickup_time,
           'drop_time', rs.drop_time
         )
         ORDER BY rs.stop_order ASC
       ) AS stops
       FROM route_stops rs
       WHERE rs.route_id = b.route_id
     ) st ON true
     ${whereSql}
     ORDER BY b.bus_number ASC`,
    params
  );

  res.json({ data: rows });
}));

router.get('/live/:busId', asyncHandler(async (req, res) => {
  const canReadAny = req.user.permissions.includes('transport:read');
  const canReadOwn = req.user.permissions.includes('transport_own:read');
  if (!canReadAny && !canReadOwn) {
    throw httpError(403, 'Forbidden');
  }

  const bus = await resolveBusByRef(pool, req.params.busId);

  if (req.user.role === 'PARENT') {
    const { rows: linked } = await pool.query(
      `SELECT 1
       FROM student_parents sp
       JOIN student_transport st ON st.student_id = sp.student_id
       WHERE sp.parent_user_id = $1 AND st.bus_id = $2
       LIMIT 1`,
      [req.user.user_id, bus.id]
    );
    if (!linked[0]) {
      throw httpError(403, 'You can only track buses assigned to your children');
    }
  } else {
    assertOwnBranch(req, bus.branch_id);
  }

  const [stops, locRes] = await Promise.all([
    loadRouteStops(pool, bus.route_id),
    pool.query(
      `SELECT lat::float8 AS lat, lng::float8 AS lng,
              speed::float8 AS speed, heading::float8 AS heading,
              accuracy::float8 AS accuracy, last_seen_at,
              (last_seen_at >= now() - interval '60 seconds') AS is_live
       FROM bus_locations
       WHERE bus_id = $1`,
      [bus.id]
    ),
  ]);

  const location = locRes.rows[0] || null;
  res.json({
    bus: {
      id: bus.id,
      bus_number: bus.bus_number,
      vehicle_number: bus.vehicle_number,
      driver_name: bus.driver_name,
      driver_mobile: bus.driver_mobile,
      conductor_name: bus.conductor_name,
      route_id: bus.route_id,
      route_name: bus.route_name,
      start_point: bus.start_point,
      end_point: bus.end_point,
      end_lat: bus.end_lat !== null ? Number(bus.end_lat) : null,
      end_lng: bus.end_lng !== null ? Number(bus.end_lng) : null,
    },
    stops,
    location,
    is_live: Boolean(location?.is_live),
  });
}));

// --- Routes & Stops CRUD (SUPERADMIN write, others read) ---

router.get('/routes', requirePermission('transport:read'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const params = [];
  const where = [];

  if (req.user.role === 'SUPERADMIN') {
    if (req.query.branch_id) {
      params.push(assertUuid(req.query.branch_id, 'branch id'));
      where.push(`r.branch_id = $${params.length}`);
    }
  } else {
    params.push(req.user.branch_id);
    where.push(`r.branch_id = $${params.length}`);
  }

  const pattern = searchPattern(req.query.q);
  if (pattern) {
    params.push(pattern);
    where.push(
      `(r.route_name ILIKE $${params.length} ESCAPE '\\'
        OR COALESCE(r.code, '') ILIKE $${params.length} ESCAPE '\\'
        OR r.start_point ILIKE $${params.length} ESCAPE '\\'
        OR r.end_point ILIKE $${params.length} ESCAPE '\\')`
    );
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const totalRes = await pool.query(`SELECT COUNT(*)::int AS total FROM transport_routes r ${whereSql}`, params);
  const dataRes = await pool.query(
    `SELECT r.id, r.branch_id, r.code, r.route_name, r.start_point, r.end_point,
            r.end_lat::float8 AS end_lat, r.end_lng::float8 AS end_lng,
            r.distance_km::float8 AS distance_km, r.estimated_duration, r.is_active,
            r.created_at, b.code AS branch_code, b.name AS branch_name,
            COALESCE(st.stops, '[]'::json) AS stops
     FROM transport_routes r
     JOIN branches b ON b.id = r.branch_id
     LEFT JOIN LATERAL (
       SELECT json_agg(
         json_build_object(
           'id', rs.id,
           'stop_order', rs.stop_order,
           'stop_name', rs.stop_name,
           'lat', rs.lat::float8,
           'lng', rs.lng::float8,
           'pickup_time', rs.pickup_time,
           'drop_time', rs.drop_time
         )
         ORDER BY rs.stop_order ASC
       ) AS stops
       FROM route_stops rs
       WHERE rs.route_id = r.id
     ) st ON true
     ${whereSql}
     ORDER BY r.route_name ASC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );

  res.json(pageResult(dataRes.rows, page, limit, totalRes.rows[0].total));
}));

router.post('/routes', requirePermission('transport:write'), asyncHandler(async (req, res) => {
  const branchId = resolveBranchId(req, req.body?.branch_id);
  const code = optionalText(req.body?.code, 'Route code', 20);
  const routeName = requiredText(req.body?.route_name, 'Route name', 120);
  const startPoint = requiredText(req.body?.start_point, 'Start point', 120);
  const endPoint = requiredText(req.body?.end_point, 'End point', 120);
  const endLat = optionalCoordinate(req.body?.end_lat, -90, 90, 'End latitude');
  const endLng = optionalCoordinate(req.body?.end_lng, -180, 180, 'End longitude');
  const distanceKm = optionalPositiveNumber(req.body?.distance_km, 2000, 'Distance km');
  const estimatedDuration = optionalText(req.body?.estimated_duration, 'Estimated duration', 40);
  const stopsInput = Array.isArray(req.body?.stops) ? req.body.stops : [];

  const validatedStops = stopsInput.map((s, idx) => ({
    stop_order: Number.isInteger(Number(s.stop_order)) && Number(s.stop_order) > 0 ? Number(s.stop_order) : idx + 1,
    stop_name: requiredText(s.stop_name, `Stop ${idx + 1} name`, 120),
    lat: coordinate(s.lat, -90, 90, `Stop ${idx + 1} latitude`),
    lng: coordinate(s.lng, -180, 180, `Stop ${idx + 1} longitude`),
    pickup_time: optionalTimeText(s.pickup_time, `Stop ${idx + 1} pickup time`),
    drop_time: optionalTimeText(s.drop_time, `Stop ${idx + 1} drop time`),
  }));

  const client = await pool.connect();
  let routeId;
  try {
    await client.query('BEGIN');
    const inserted = await client.query(
      `INSERT INTO transport_routes (
         branch_id, code, route_name, start_point, end_point,
         end_lat, end_lng, distance_km, estimated_duration
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [branchId, code, routeName, startPoint, endPoint, endLat, endLng, distanceKm, estimatedDuration]
    );
    routeId = inserted.rows[0].id;

    for (const s of validatedStops) {
      await client.query(
        `INSERT INTO route_stops (route_id, branch_id, stop_order, stop_name, lat, lng, pickup_time, drop_time)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [routeId, branchId, s.stop_order, s.stop_name, s.lat, s.lng, s.pickup_time, s.drop_time]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  } finally {
    client.release();
  }

  const routeRes = await pool.query('SELECT * FROM transport_routes WHERE id = $1', [routeId]);
  const stops = await loadRouteStops(pool, routeId);
  res.status(201).json({ ...routeRes.rows[0], stops });
}));

router.patch('/routes/:routeId', requirePermission('transport:write'), asyncHandler(async (req, res) => {
  const routeId = assertUuid(req.params.routeId, 'route id');
  const existing = await pool.query('SELECT * FROM transport_routes WHERE id = $1', [routeId]);
  if (!existing.rows[0]) throw httpError(404, 'Route not found');
  assertOwnBranch(req, existing.rows[0].branch_id);

  const cur = existing.rows[0];
  const code = req.body?.code !== undefined ? optionalText(req.body.code, 'Route code', 20) : cur.code;
  const routeName = requiredText(req.body?.route_name ?? cur.route_name, 'Route name', 120);
  const startPoint = requiredText(req.body?.start_point ?? cur.start_point, 'Start point', 120);
  const endPoint = requiredText(req.body?.end_point ?? cur.end_point, 'End point', 120);
  const endLat = req.body?.end_lat !== undefined ? optionalCoordinate(req.body.end_lat, -90, 90, 'End latitude') : cur.end_lat;
  const endLng = req.body?.end_lng !== undefined ? optionalCoordinate(req.body.end_lng, -180, 180, 'End longitude') : cur.end_lng;
  const distanceKm = req.body?.distance_km !== undefined ? optionalPositiveNumber(req.body.distance_km, 2000, 'Distance km') : cur.distance_km;
  const estimatedDuration = req.body?.estimated_duration !== undefined ? optionalText(req.body.estimated_duration, 'Estimated duration', 40) : cur.estimated_duration;

  await pool.query(
    `UPDATE transport_routes
     SET code = $1, route_name = $2, start_point = $3, end_point = $4,
         end_lat = $5, end_lng = $6, distance_km = $7, estimated_duration = $8, updated_at = now()
     WHERE id = $9`,
    [code, routeName, startPoint, endPoint, endLat, endLng, distanceKm, estimatedDuration, routeId]
  );

  const updated = await pool.query('SELECT * FROM transport_routes WHERE id = $1', [routeId]);
  const stops = await loadRouteStops(pool, routeId);
  res.json({ ...updated.rows[0], stops });
}));

router.delete('/routes/:routeId', requirePermission('transport:write'), asyncHandler(async (req, res) => {
  const routeId = assertUuid(req.params.routeId, 'route id');
  const existing = await pool.query('SELECT branch_id FROM transport_routes WHERE id = $1', [routeId]);
  if (!existing.rows[0]) throw httpError(404, 'Route not found');
  assertOwnBranch(req, existing.rows[0].branch_id);
  await pool.query('DELETE FROM transport_routes WHERE id = $1', [routeId]);
  res.status(204).send();
}));

router.post('/routes/:routeId/stops', requirePermission('transport:write'), asyncHandler(async (req, res) => {
  const routeId = assertUuid(req.params.routeId, 'route id');
  const route = await pool.query('SELECT id, branch_id FROM transport_routes WHERE id = $1', [routeId]);
  if (!route.rows[0]) throw httpError(404, 'Route not found');
  assertOwnBranch(req, route.rows[0].branch_id);

  const stopName = requiredText(req.body?.stop_name, 'Stop name', 120);
  const lat = coordinate(req.body?.lat, -90, 90, 'Latitude');
  const lng = coordinate(req.body?.lng, -180, 180, 'Longitude');
  const pickupTime = optionalTimeText(req.body?.pickup_time, 'Pickup time');
  const dropTime = optionalTimeText(req.body?.drop_time, 'Drop time');

  let stopOrder = Number(req.body?.stop_order);
  if (!Number.isInteger(stopOrder) || stopOrder < 1) {
    const maxRes = await pool.query(
      'SELECT COALESCE(MAX(stop_order), 0)::int AS max_order FROM route_stops WHERE route_id = $1',
      [routeId]
    );
    stopOrder = maxRes.rows[0].max_order + 1;
  }

  const { rows } = await pool.query(
    `INSERT INTO route_stops (route_id, branch_id, stop_order, stop_name, lat, lng, pickup_time, drop_time)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, route_id, stop_order, stop_name, lat::float8 AS lat, lng::float8 AS lng, pickup_time, drop_time`,
    [routeId, route.rows[0].branch_id, stopOrder, stopName, lat, lng, pickupTime, dropTime]
  );
  res.status(201).json(rows[0]);
}));

router.delete('/routes/:routeId/stops/:stopId', requirePermission('transport:write'), asyncHandler(async (req, res) => {
  const routeId = assertUuid(req.params.routeId, 'route id');
  const stopId = assertUuid(req.params.stopId, 'stop id');
  const existing = await pool.query('SELECT branch_id FROM route_stops WHERE id = $1 AND route_id = $2', [stopId, routeId]);
  if (!existing.rows[0]) throw httpError(404, 'Stop not found');
  assertOwnBranch(req, existing.rows[0].branch_id);
  await pool.query('DELETE FROM route_stops WHERE id = $1', [stopId]);
  res.status(204).send();
}));

// --- Buses CRUD ---

router.get('/buses', requirePermission('transport:read'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const params = [];
  const where = [];

  if (req.user.role === 'SUPERADMIN') {
    if (req.query.branch_id) {
      params.push(assertUuid(req.query.branch_id, 'branch id'));
      where.push(`b.branch_id = $${params.length}`);
    }
  } else {
    params.push(req.user.branch_id);
    where.push(`b.branch_id = $${params.length}`);
  }

  const pattern = searchPattern(req.query.q);
  if (pattern) {
    params.push(pattern);
    where.push(
      `(b.bus_number ILIKE $${params.length} ESCAPE '\\'
        OR b.vehicle_number ILIKE $${params.length} ESCAPE '\\'
        OR b.driver_name ILIKE $${params.length} ESCAPE '\\')`
    );
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const totalRes = await pool.query(`SELECT COUNT(*)::int AS total FROM buses b ${whereSql}`, params);
  const dataRes = await pool.query(
    `SELECT b.id, b.branch_id, b.route_id, b.bus_number, b.vehicle_number, b.capacity,
            b.driver_name, b.driver_mobile, b.conductor_name, b.is_active, b.created_at,
            br.code AS branch_code, br.name AS branch_name,
            r.code AS route_code, r.route_name,
            (SELECT COUNT(*)::int FROM student_transport st WHERE st.bus_id = b.id) AS student_count
     FROM buses b
     JOIN branches br ON br.id = b.branch_id
     LEFT JOIN transport_routes r ON r.id = b.route_id
     ${whereSql}
     ORDER BY b.bus_number ASC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );

  res.json(pageResult(dataRes.rows, page, limit, totalRes.rows[0].total));
}));

router.post('/buses', requirePermission('transport:write'), asyncHandler(async (req, res) => {
  const branchId = resolveBranchId(req, req.body?.branch_id);
  const busNumber = requiredText(req.body?.bus_number, 'Bus number', 40).toUpperCase();
  const vehicleNumber = requiredText(req.body?.vehicle_number, 'Vehicle number', 40).toUpperCase();
  const capacity = Number(req.body?.capacity || 40);
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 200) {
    throw httpError(400, 'Capacity must be a whole number from 1 to 200');
  }
  const driverName = requiredText(req.body?.driver_name, 'Driver name', 100);
  const driverMobile = mobileNumber(req.body?.driver_mobile, 'Driver mobile');
  const conductorName = optionalText(req.body?.conductor_name, 'Conductor name', 100);
  const routeId = req.body?.route_id ? assertUuid(req.body.route_id, 'route id') : null;

  if (routeId) {
    const r = await pool.query('SELECT branch_id FROM transport_routes WHERE id = $1', [routeId]);
    if (!r.rows[0] || r.rows[0].branch_id !== branchId) {
      throw httpError(400, 'Selected route does not belong to this branch');
    }
  }

  const rawDeviceKey = optionalText(req.body?.device_key, 'Device key', 80) || generateDeviceKey(busNumber);
  const deviceKeyHash = hashDeviceKey(rawDeviceKey);

  const { rows } = await pool.query(
    `INSERT INTO buses (
       branch_id, route_id, bus_number, vehicle_number, capacity,
       driver_name, driver_mobile, conductor_name, device_key_hash
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id, branch_id, route_id, bus_number, vehicle_number, capacity,
               driver_name, driver_mobile, conductor_name, is_active, created_at`,
    [branchId, routeId, busNumber, vehicleNumber, capacity, driverName, driverMobile, conductorName, deviceKeyHash]
  );

  res.status(201).json({ ...rows[0], device_key_once: rawDeviceKey });
}));

router.patch('/buses/:busId', requirePermission('transport:write'), asyncHandler(async (req, res) => {
  const busId = assertUuid(req.params.busId, 'bus id');
  const existing = await pool.query('SELECT * FROM buses WHERE id = $1', [busId]);
  if (!existing.rows[0]) throw httpError(404, 'Bus not found');
  assertOwnBranch(req, existing.rows[0].branch_id);

  const cur = existing.rows[0];
  const busNumber = requiredText(req.body?.bus_number ?? cur.bus_number, 'Bus number', 40).toUpperCase();
  const vehicleNumber = requiredText(req.body?.vehicle_number ?? cur.vehicle_number, 'Vehicle number', 40).toUpperCase();
  const capacity = req.body?.capacity !== undefined ? Number(req.body.capacity) : cur.capacity;
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 200) {
    throw httpError(400, 'Capacity must be a whole number from 1 to 200');
  }
  const driverName = requiredText(req.body?.driver_name ?? cur.driver_name, 'Driver name', 100);
  const driverMobile = mobileNumber(req.body?.driver_mobile ?? cur.driver_mobile, 'Driver mobile');
  const conductorName = req.body?.conductor_name !== undefined
    ? optionalText(req.body.conductor_name, 'Conductor name', 100)
    : cur.conductor_name;
  const isActive = req.body?.is_active !== undefined ? Boolean(req.body.is_active) : cur.is_active;

  let routeId = cur.route_id;
  if (req.body?.route_id !== undefined) {
    routeId = req.body.route_id ? assertUuid(req.body.route_id, 'route id') : null;
    if (routeId) {
      const r = await pool.query('SELECT branch_id FROM transport_routes WHERE id = $1', [routeId]);
      if (!r.rows[0] || r.rows[0].branch_id !== cur.branch_id) {
        throw httpError(400, 'Selected route does not belong to this branch');
      }
    }
  }

  let newDeviceKey = null;
  let deviceKeyHash = cur.device_key_hash;
  if (req.body?.rotate_device_key || req.body?.device_key) {
    newDeviceKey = optionalText(req.body?.device_key, 'Device key', 80) || generateDeviceKey(busNumber);
    deviceKeyHash = hashDeviceKey(newDeviceKey);
  }

  const { rows } = await pool.query(
    `UPDATE buses
     SET route_id = $1, bus_number = $2, vehicle_number = $3, capacity = $4,
         driver_name = $5, driver_mobile = $6, conductor_name = $7,
         is_active = $8, device_key_hash = $9, updated_at = now()
     WHERE id = $10
     RETURNING id, branch_id, route_id, bus_number, vehicle_number, capacity,
               driver_name, driver_mobile, conductor_name, is_active, updated_at`,
    [routeId, busNumber, vehicleNumber, capacity, driverName, driverMobile, conductorName, isActive, deviceKeyHash, busId]
  );

  res.json(newDeviceKey ? { ...rows[0], device_key_once: newDeviceKey } : rows[0]);
}));

router.delete('/buses/:busId', requirePermission('transport:write'), asyncHandler(async (req, res) => {
  const busId = assertUuid(req.params.busId, 'bus id');
  const existing = await pool.query('SELECT branch_id FROM buses WHERE id = $1', [busId]);
  if (!existing.rows[0]) throw httpError(404, 'Bus not found');
  assertOwnBranch(req, existing.rows[0].branch_id);
  await pool.query('DELETE FROM buses WHERE id = $1', [busId]);
  res.status(204).send();
}));

// --- Student Transport Assignments ---

router.get('/assignments', requirePermission('transport:read'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const params = [];
  const where = [];

  if (req.user.role === 'SUPERADMIN') {
    if (req.query.branch_id) {
      params.push(assertUuid(req.query.branch_id, 'branch id'));
      where.push(`st.branch_id = $${params.length}`);
    }
  } else {
    params.push(req.user.branch_id);
    where.push(`st.branch_id = $${params.length}`);
  }

  if (req.query.bus_id) {
    params.push(assertUuid(req.query.bus_id, 'bus id'));
    where.push(`st.bus_id = $${params.length}`);
  }

  const pattern = searchPattern(req.query.q);
  if (pattern) {
    params.push(pattern);
    where.push(
      `(s.admission_no ILIKE $${params.length} ESCAPE '\\'
        OR (s.first_name || ' ' || COALESCE(s.last_name, '')) ILIKE $${params.length} ESCAPE '\\'
        OR b.bus_number ILIKE $${params.length} ESCAPE '\\'
        OR rs.stop_name ILIKE $${params.length} ESCAPE '\\')`
    );
  }

  const fromSql = `
    FROM student_transport st
    JOIN students s ON s.id = st.student_id
    JOIN buses b ON b.id = st.bus_id
    JOIN route_stops rs ON rs.id = st.stop_id
    LEFT JOIN transport_routes r ON r.id = b.route_id
    LEFT JOIN LATERAL (
      SELECT c.name AS class_name, sec.name AS section_name
      FROM student_enrollments e
      JOIN academic_years y ON y.id = e.academic_year_id
      JOIN classes c ON c.id = e.class_id
      JOIN sections sec ON sec.id = e.section_id
      WHERE e.student_id = s.id
      ORDER BY y.is_current DESC, y.start_date DESC
      LIMIT 1
    ) en ON true
  `;
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const totalRes = await pool.query(`SELECT COUNT(*)::int AS total ${fromSql} ${whereSql}`, params);
  const dataRes = await pool.query(
    `SELECT st.student_id, st.bus_id, st.stop_id,
            COALESCE(st.pickup_time, rs.pickup_time) AS pickup_time,
            COALESCE(st.drop_time, rs.drop_time) AS drop_time,
            s.admission_no, s.first_name, s.last_name,
            en.class_name, en.section_name,
            b.bus_number, b.vehicle_number, b.driver_name, b.driver_mobile,
            r.route_name, rs.stop_name
     ${fromSql}
     ${whereSql}
     ORDER BY b.bus_number ASC, rs.stop_order ASC, s.admission_no ASC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );

  res.json(pageResult(dataRes.rows, page, limit, totalRes.rows[0].total));
}));

router.put('/students/:studentId', requirePermission('transport:write'), asyncHandler(async (req, res) => {
  const studentId = assertUuid(req.params.studentId, 'student id');
  const busId = assertUuid(req.body?.bus_id, 'bus id');
  const stopId = assertUuid(req.body?.stop_id, 'stop id');

  const { rows: checkRows } = await pool.query(
    `SELECT s.id AS student_id, s.branch_id AS student_branch,
            b.id AS bus_id, b.branch_id AS bus_branch, b.route_id,
            rs.id AS stop_id, rs.route_id AS stop_route, rs.pickup_time AS stop_pickup, rs.drop_time AS stop_drop
     FROM students s
     JOIN buses b ON b.id = $2
     JOIN route_stops rs ON rs.id = $3
     WHERE s.id = $1`,
    [studentId, busId, stopId]
  );

  const ref = checkRows[0];
  if (!ref) throw httpError(404, 'Student, bus, or stop not found');
  assertOwnBranch(req, ref.student_branch);
  if (ref.student_branch !== ref.bus_branch) {
    throw httpError(400, 'Bus must belong to the same branch as the student');
  }
  if (!ref.route_id || ref.stop_route !== ref.route_id) {
    throw httpError(400, 'Selected stop does not belong to this bus route');
  }

  const pickupTime = req.body?.pickup_time !== undefined
    ? optionalTimeText(req.body.pickup_time, 'Pickup time')
    : ref.stop_pickup;
  const dropTime = req.body?.drop_time !== undefined
    ? optionalTimeText(req.body.drop_time, 'Drop time')
    : ref.stop_drop;

  const { rows } = await pool.query(
    `INSERT INTO student_transport (student_id, branch_id, bus_id, stop_id, pickup_time, drop_time)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (student_id) DO UPDATE
     SET bus_id = EXCLUDED.bus_id,
         stop_id = EXCLUDED.stop_id,
         pickup_time = EXCLUDED.pickup_time,
         drop_time = EXCLUDED.drop_time,
         updated_at = now()
     RETURNING *`,
    [studentId, ref.student_branch, busId, stopId, pickupTime, dropTime]
  );

  res.json(rows[0]);
}));

router.delete('/students/:studentId', requirePermission('transport:write'), asyncHandler(async (req, res) => {
  const studentId = assertUuid(req.params.studentId, 'student id');
  const existing = await pool.query('SELECT branch_id FROM student_transport WHERE student_id = $1', [studentId]);
  if (!existing.rows[0]) throw httpError(404, 'Transport assignment not found');
  assertOwnBranch(req, existing.rows[0].branch_id);
  await pool.query('DELETE FROM student_transport WHERE student_id = $1', [studentId]);
  res.status(204).send();
}));

module.exports = router;
