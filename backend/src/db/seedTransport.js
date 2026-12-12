require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { loadEnv } = require('../config/env');

loadEnv();

const pool = require('../config/db');
const { migrate } = require('./migrate');
const { seed } = require('./seed');
const { allocateAdmissionNumbers } = require('../modules/students/admissionNo');

function hashKey(key) {
  return crypto.createHash('sha256').update(key).digest('hex');
}

async function ensureBranch(client) {
  const { rows } = await client.query(
    `INSERT INTO branches (code, name, city)
     VALUES ('TPTB', 'Tirupati Main Campus', 'Tirupati')
     ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
     RETURNING id, code, name`
  );
  return rows[0];
}

async function ensureYear(client, branchId) {
  const existing = await client.query(
    `SELECT id, name, start_date FROM academic_years WHERE branch_id = $1 AND name = '2025-26'`,
    [branchId]
  );
  if (existing.rows[0]) return existing.rows[0];

  await client.query(
    'UPDATE academic_years SET is_current = false WHERE branch_id = $1 AND is_current = true',
    [branchId]
  );
  const { rows } = await client.query(
    `INSERT INTO academic_years (branch_id, name, start_date, end_date, is_current)
     VALUES ($1, '2025-26', '2025-06-01', '2026-04-30', true)
     RETURNING id, name, start_date`,
    [branchId]
  );
  return rows[0];
}

async function ensureClassAndSection(client, branchId, yearId, className, sortOrder, sectionName) {
  const clsRes = await client.query(
    `INSERT INTO classes (branch_id, academic_year_id, name, sort_order)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (academic_year_id, name) DO UPDATE SET sort_order = EXCLUDED.sort_order
     RETURNING id`,
    [branchId, yearId, className, sortOrder]
  );
  const classId = clsRes.rows[0].id;
  const secRes = await client.query(
    `INSERT INTO sections (class_id, name)
     VALUES ($1, $2)
     ON CONFLICT (class_id, name) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [classId, sectionName]
  );
  return { classId, sectionId: secRes.rows[0].id };
}

async function upsertRouteWithStops(client, branchId, routeSpec, stopsSpec) {
  const routeRes = await client.query(
    `INSERT INTO transport_routes (
       branch_id, code, route_name, start_point, end_point,
       end_lat, end_lng, distance_km, estimated_duration
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (branch_id, route_name) DO UPDATE
     SET code = EXCLUDED.code,
         start_point = EXCLUDED.start_point,
         end_point = EXCLUDED.end_point,
         end_lat = EXCLUDED.end_lat,
         end_lng = EXCLUDED.end_lng,
         distance_km = EXCLUDED.distance_km,
         estimated_duration = EXCLUDED.estimated_duration,
         updated_at = now()
     RETURNING id`,
    [
      branchId,
      routeSpec.code,
      routeSpec.route_name,
      routeSpec.start_point,
      routeSpec.end_point,
      routeSpec.end_lat,
      routeSpec.end_lng,
      routeSpec.distance_km,
      routeSpec.estimated_duration,
    ]
  );
  const routeId = routeRes.rows[0].id;

  const stopMap = new Map();
  for (let i = 0; i < stopsSpec.length; i += 1) {
    const s = stopsSpec[i];
    const stopRes = await client.query(
      `INSERT INTO route_stops (route_id, branch_id, stop_order, stop_name, lat, lng, pickup_time, drop_time)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (route_id, stop_order) DO UPDATE
       SET stop_name = EXCLUDED.stop_name,
           lat = EXCLUDED.lat,
           lng = EXCLUDED.lng,
           pickup_time = EXCLUDED.pickup_time,
           drop_time = EXCLUDED.drop_time,
           updated_at = now()
       RETURNING id, stop_name, pickup_time, drop_time`,
      [routeId, branchId, i + 1, s.stop_name, s.lat, s.lng, s.pickup_time, s.drop_time]
    );
    stopMap.set(s.stop_name, stopRes.rows[0]);
  }

  return { routeId, stopMap };
}

async function upsertBus(client, branchId, routeId, busSpec) {
  const { rows } = await client.query(
    `INSERT INTO buses (
       branch_id, route_id, bus_number, vehicle_number, capacity,
       driver_name, driver_mobile, conductor_name, device_key_hash
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (branch_id, bus_number) DO UPDATE
     SET route_id = EXCLUDED.route_id,
         vehicle_number = EXCLUDED.vehicle_number,
         capacity = EXCLUDED.capacity,
         driver_name = EXCLUDED.driver_name,
         driver_mobile = EXCLUDED.driver_mobile,
         conductor_name = EXCLUDED.conductor_name,
         device_key_hash = EXCLUDED.device_key_hash,
         is_active = true,
         updated_at = now()
     RETURNING id, bus_number`,
    [
      branchId,
      routeId,
      busSpec.bus_number,
      busSpec.vehicle_number,
      busSpec.capacity,
      busSpec.driver_name,
      busSpec.driver_mobile,
      busSpec.conductor_name,
      hashKey(busSpec.device_key),
    ]
  );
  return rows[0];
}

async function ensureTestParent(client, branchId) {
  const existing = await client.query(
    "SELECT id FROM users WHERE mobile = '9999999988'"
  );
  const hash = await bcrypt.hash('Parent@123', 10);
  if (existing.rows[0]) {
    await client.query(
      "UPDATE users SET password_hash = $1, is_active = true WHERE id = $2",
      [hash, existing.rows[0].id]
    );
    return existing.rows[0].id;
  }
  const { rows } = await client.query(
    `INSERT INTO users (mobile, password_hash, role, branch_id, name)
     VALUES ('9999999988', $1, 'PARENT', $2, 'Test Parent (Tirupati)')
     RETURNING id`,
    [hash, branchId]
  );
  return rows[0].id;
}

async function ensureStudent(client, branch, yearId, classId, sectionId, parentId, firstName, rollNo) {
  const existing = await client.query(
    `SELECT s.id, s.admission_no
     FROM students s
     JOIN student_parents sp ON sp.student_id = s.id
     WHERE s.branch_id = $1 AND sp.parent_user_id = $2 AND s.first_name = $3
     LIMIT 1`,
    [branch.id, parentId, firstName]
  );
  if (existing.rows[0]) return existing.rows[0];

  const [admissionNo] = await allocateAdmissionNumbers(client, branch.id, branch.code, '25', 1);
  const stRes = await client.query(
    `INSERT INTO students (branch_id, admission_no, admission_year_yy, first_name, last_name, gender, address)
     VALUES ($1, $2, '25', $3, 'Tirupati', 'OTHER', 'Tirupati, Andhra Pradesh')
     RETURNING id, admission_no`,
    [branch.id, admissionNo, firstName]
  );
  const student = stRes.rows[0];

  await client.query(
    `INSERT INTO student_enrollments (student_id, branch_id, academic_year_id, class_id, section_id, roll_no)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [student.id, branch.id, yearId, classId, sectionId, rollNo]
  );
  await client.query(
    `INSERT INTO student_parents (student_id, parent_user_id, relation, is_primary)
     VALUES ($1, $2, 'FATHER', true)`,
    [student.id, parentId]
  );
  return student;
}

async function seedTransport() {
  await migrate(pool);
  await seed(pool);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const branch = await ensureBranch(client);
    const year = await ensureYear(client, branch.id);
    const class5A = await ensureClassAndSection(client, branch.id, year.id, 'Class 5', 5, 'A');
    const class3B = await ensureClassAndSection(client, branch.id, year.id, 'Class 3', 3, 'B');

    const r1 = await upsertRouteWithStops(
      client,
      branch.id,
      {
        code: 'R1',
        route_name: 'Tirupati Main Route',
        start_point: 'Tirumala Bus Stand',
        end_point: 'School Campus',
        end_lat: 13.6538,
        end_lng: 79.4183,
        distance_km: 18.5,
        estimated_duration: '45 mins',
      },
      [
        { stop_name: 'Tirumala Bus Stand', lat: 13.6833, lng: 79.4250, pickup_time: '07:45', drop_time: '16:45' },
        { stop_name: 'Tirupati Railway Station', lat: 13.6283, lng: 79.4208, pickup_time: '08:00', drop_time: '16:30' },
        { stop_name: 'Venkateswara Nagar', lat: 13.6310, lng: 79.4190, pickup_time: '08:10', drop_time: '16:20' },
        { stop_name: 'Alipiri', lat: 13.6333, lng: 79.4167, pickup_time: '08:20', drop_time: '16:10' },
        { stop_name: 'Chandragiri', lat: 13.6420, lng: 79.4175, pickup_time: '08:30', drop_time: '16:00' },
        { stop_name: 'School Campus', lat: 13.6538, lng: 79.4183, pickup_time: '08:40', drop_time: '15:50' },
      ]
    );

    const r2 = await upsertRouteWithStops(
      client,
      branch.id,
      {
        code: 'R2',
        route_name: 'Renigunta Route',
        start_point: 'Renigunta Junction',
        end_point: 'School Campus',
        end_lat: 13.6538,
        end_lng: 79.4183,
        distance_km: 22.0,
        estimated_duration: '50 mins',
      },
      [
        { stop_name: 'Renigunta Junction', lat: 13.6467, lng: 79.3850, pickup_time: '07:35', drop_time: '16:40' },
        { stop_name: 'Tirupati Airport', lat: 13.6389, lng: 79.5433, pickup_time: '07:50', drop_time: '16:25' },
        { stop_name: 'Mangalam', lat: 13.6455, lng: 79.4800, pickup_time: '08:05', drop_time: '16:10' },
        { stop_name: 'Avilala', lat: 13.6495, lng: 79.4420, pickup_time: '08:15', drop_time: '16:00' },
        { stop_name: 'School Campus', lat: 13.6538, lng: 79.4183, pickup_time: '08:30', drop_time: '15:50' },
      ]
    );

    const bus1 = await upsertBus(client, branch.id, r1.routeId, {
      bus_number: 'BUS-01',
      vehicle_number: 'AP03-TA-9012',
      capacity: 40,
      driver_name: 'Kumar',
      driver_mobile: '9876543298',
      conductor_name: 'Raju',
      device_key: 'BUS01-TPT-123',
    });

    const bus2 = await upsertBus(client, branch.id, r2.routeId, {
      bus_number: 'BUS-02',
      vehicle_number: 'AP03-TA-4567',
      capacity: 35,
      driver_name: 'Rajesh',
      driver_mobile: '9876543299',
      conductor_name: 'Venkat',
      device_key: 'BUS02-TPT-456',
    });

    const parentId = await ensureTestParent(client, branch.id);
    const rohan = await ensureStudent(client, branch, year.id, class5A.classId, class5A.sectionId, parentId, 'Rohan', '1');
    const priya = await ensureStudent(client, branch, year.id, class3B.classId, class3B.sectionId, parentId, 'Priya', '1');

    const r1Stop = r1.stopMap.get('Tirupati Railway Station');
    const r2Stop = r2.stopMap.get('Avilala');

    await client.query(
      `INSERT INTO student_transport (student_id, branch_id, bus_id, stop_id, pickup_time, drop_time)
       VALUES ($1, $2, $3, $4, '08:00', $5)
       ON CONFLICT (student_id) DO UPDATE
       SET bus_id = EXCLUDED.bus_id, stop_id = EXCLUDED.stop_id,
           pickup_time = EXCLUDED.pickup_time, drop_time = EXCLUDED.drop_time, updated_at = now()`,
      [rohan.id, branch.id, bus1.id, r1Stop.id, r1Stop.drop_time]
    );

    await client.query(
      `INSERT INTO student_transport (student_id, branch_id, bus_id, stop_id, pickup_time, drop_time)
       VALUES ($1, $2, $3, $4, '08:15', $5)
       ON CONFLICT (student_id) DO UPDATE
       SET bus_id = EXCLUDED.bus_id, stop_id = EXCLUDED.stop_id,
           pickup_time = EXCLUDED.pickup_time, drop_time = EXCLUDED.drop_time, updated_at = now()`,
      [priya.id, branch.id, bus2.id, r2Stop.id, r2Stop.drop_time]
    );

    await client.query('COMMIT');
    console.log('Seeded Tirupati Transport demo data:');
    console.log(`- Branch: ${branch.code} (${branch.name})`);
    console.log(`- Buses: BUS-01 (DeviceKey: BUS01-TPT-123), BUS-02 (DeviceKey: BUS02-TPT-456)`);
    console.log(`- Students: Rohan (${rohan.admission_no} -> BUS-01 @ Tirupati Railway Station 08:00), Priya (${priya.admission_no} -> BUS-02 @ Avilala 08:15)`);
    console.log('- Parent Login: 9999999988 / Parent@123');
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seedTransport().catch((err) => {
  console.error(err);
  process.exit(1);
});
