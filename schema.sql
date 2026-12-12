-- School ERP Module 0. Applied automatically on backend startup.
-- Academic years, classes, and sections belong to one branch.
-- Requires PostgreSQL 13+ for gen_random_uuid().

CREATE TABLE IF NOT EXISTS branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(4) NOT NULL,
  name TEXT NOT NULL,
  city TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT branches_code_unique UNIQUE (code),
  CONSTRAINT branches_code_format CHECK (code ~ '^[A-Z]{4}$')
);

CREATE TABLE IF NOT EXISTS academic_years (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  is_current BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT academic_years_branch_name UNIQUE (branch_id, name),
  CONSTRAINT academic_years_dates CHECK (end_date > start_date)
);

CREATE UNIQUE INDEX IF NOT EXISTS academic_years_one_current_per_branch
  ON academic_years (branch_id)
  WHERE is_current;

CREATE INDEX IF NOT EXISTS academic_years_branch_id_idx ON academic_years (branch_id);

CREATE TABLE IF NOT EXISTS classes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches (id) ON DELETE CASCADE,
  academic_year_id UUID NOT NULL REFERENCES academic_years (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT classes_year_name UNIQUE (academic_year_id, name)
);

CREATE INDEX IF NOT EXISTS classes_branch_id_idx ON classes (branch_id);
CREATE INDEX IF NOT EXISTS classes_academic_year_id_idx ON classes (academic_year_id);

CREATE TABLE IF NOT EXISTS sections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id UUID NOT NULL REFERENCES classes (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT sections_class_name UNIQUE (class_id, name)
);

CREATE INDEX IF NOT EXISTS sections_class_id_idx ON sections (class_id);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mobile VARCHAR(10) NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  branch_id UUID REFERENCES branches (id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT users_mobile_unique UNIQUE (mobile),
  CONSTRAINT users_mobile_format CHECK (mobile ~ '^[0-9]{10}$'),
  CONSTRAINT users_role_check CHECK (role IN ('SUPERADMIN', 'BRANCH_ADMIN', 'SUB_ADMIN', 'PARENT')),
  CONSTRAINT users_branch_role CHECK (
    (role = 'SUPERADMIN' AND branch_id IS NULL)
    OR (role <> 'SUPERADMIN' AND branch_id IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS users_branch_id_idx ON users (branch_id);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT refresh_tokens_hash_unique UNIQUE (token_hash)
);

CREATE INDEX IF NOT EXISTS refresh_tokens_user_id_idx ON refresh_tokens (user_id);

-- Module 1: Students, Parents, Enrollments, and Admission Counters

CREATE TABLE IF NOT EXISTS admission_counters (
  branch_id UUID NOT NULL REFERENCES branches (id) ON DELETE CASCADE,
  year_yy CHAR(2) NOT NULL,
  last_seq INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (branch_id, year_yy),
  CONSTRAINT admission_counters_yy_format CHECK (year_yy ~ '^[0-9]{2}$'),
  CONSTRAINT admission_counters_seq_range CHECK (last_seq >= 0 AND last_seq <= 9999)
);

CREATE TABLE IF NOT EXISTS students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches (id) ON DELETE RESTRICT,
  admission_no VARCHAR(10) NOT NULL,
  admission_year_yy CHAR(2) NOT NULL,
  first_name TEXT NOT NULL,
  last_name TEXT,
  gender TEXT,
  date_of_birth DATE,
  blood_group TEXT,
  pen_no TEXT,
  address TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT students_admission_no_unique UNIQUE (admission_no),
  CONSTRAINT students_admission_no_format CHECK (admission_no ~ '^[A-Z]{4}[0-9]{6}$'),
  CONSTRAINT students_admission_yy_format CHECK (admission_year_yy ~ '^[0-9]{2}$'),
  CONSTRAINT students_gender_check CHECK (gender IS NULL OR gender IN ('MALE', 'FEMALE', 'OTHER')),
  CONSTRAINT students_status_check CHECK (status IN ('ACTIVE', 'INACTIVE', 'LEFT'))
);

CREATE INDEX IF NOT EXISTS students_branch_id_idx ON students (branch_id);
CREATE INDEX IF NOT EXISTS students_branch_status_idx ON students (branch_id, status);

CREATE TABLE IF NOT EXISTS student_enrollments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches (id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years (id) ON DELETE RESTRICT,
  class_id UUID NOT NULL REFERENCES classes (id) ON DELETE RESTRICT,
  section_id UUID NOT NULL REFERENCES sections (id) ON DELETE RESTRICT,
  roll_no TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT student_enrollments_student_year UNIQUE (student_id, academic_year_id)
);

CREATE INDEX IF NOT EXISTS student_enrollments_branch_id_idx ON student_enrollments (branch_id);
CREATE INDEX IF NOT EXISTS student_enrollments_year_id_idx ON student_enrollments (academic_year_id);
CREATE INDEX IF NOT EXISTS student_enrollments_student_id_idx ON student_enrollments (student_id);
CREATE INDEX IF NOT EXISTS student_enrollments_class_section_idx ON student_enrollments (class_id, section_id);

CREATE TABLE IF NOT EXISTS student_parents (
  student_id UUID NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  parent_user_id UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  relation TEXT NOT NULL DEFAULT 'GUARDIAN',
  is_primary BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (student_id, parent_user_id),
  CONSTRAINT student_parents_relation_check CHECK (relation IN ('FATHER', 'MOTHER', 'GUARDIAN'))
);

CREATE INDEX IF NOT EXISTS student_parents_parent_user_id_idx ON student_parents (parent_user_id);

-- Module 2: Transport Management & Live Bus Tracking (2A + 2B)

CREATE TABLE IF NOT EXISTS transport_routes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches (id) ON DELETE CASCADE,
  code TEXT,
  route_name TEXT NOT NULL,
  start_point TEXT NOT NULL,
  end_point TEXT NOT NULL,
  end_lat NUMERIC(9, 6),
  end_lng NUMERIC(9, 6),
  distance_km NUMERIC(6, 2),
  estimated_duration TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT transport_routes_branch_name_unique UNIQUE (branch_id, route_name)
);

CREATE INDEX IF NOT EXISTS transport_routes_branch_id_idx ON transport_routes (branch_id);

CREATE TABLE IF NOT EXISTS route_stops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id UUID NOT NULL REFERENCES transport_routes (id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches (id) ON DELETE CASCADE,
  stop_order INTEGER NOT NULL,
  stop_name TEXT NOT NULL,
  lat NUMERIC(9, 6) NOT NULL,
  lng NUMERIC(9, 6) NOT NULL,
  pickup_time TEXT,
  drop_time TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT route_stops_order_unique UNIQUE (route_id, stop_order)
);

CREATE INDEX IF NOT EXISTS route_stops_route_id_idx ON route_stops (route_id);
CREATE INDEX IF NOT EXISTS route_stops_branch_id_idx ON route_stops (branch_id);

CREATE TABLE IF NOT EXISTS buses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches (id) ON DELETE CASCADE,
  route_id UUID REFERENCES transport_routes (id) ON DELETE SET NULL,
  bus_number TEXT NOT NULL,
  vehicle_number TEXT NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 40,
  driver_name TEXT NOT NULL,
  driver_mobile VARCHAR(10) NOT NULL,
  conductor_name TEXT,
  device_key_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT buses_branch_number_unique UNIQUE (branch_id, bus_number),
  CONSTRAINT buses_branch_vehicle_unique UNIQUE (branch_id, vehicle_number),
  CONSTRAINT buses_capacity_check CHECK (capacity > 0 AND capacity <= 200),
  CONSTRAINT buses_driver_mobile_format CHECK (driver_mobile ~ '^[0-9]{10}$')
);

CREATE INDEX IF NOT EXISTS buses_branch_id_idx ON buses (branch_id);
CREATE INDEX IF NOT EXISTS buses_route_id_idx ON buses (route_id);
CREATE INDEX IF NOT EXISTS buses_number_idx ON buses (bus_number);

CREATE TABLE IF NOT EXISTS bus_locations (
  bus_id UUID PRIMARY KEY REFERENCES buses (id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches (id) ON DELETE CASCADE,
  lat NUMERIC(9, 6) NOT NULL,
  lng NUMERIC(9, 6) NOT NULL,
  speed NUMERIC(6, 2) NOT NULL DEFAULT 0,
  heading NUMERIC(6, 2) NOT NULL DEFAULT 0,
  accuracy NUMERIC(7, 2),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS bus_locations_branch_id_idx ON bus_locations (branch_id);

CREATE TABLE IF NOT EXISTS student_transport (
  student_id UUID PRIMARY KEY REFERENCES students (id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches (id) ON DELETE CASCADE,
  bus_id UUID NOT NULL REFERENCES buses (id) ON DELETE RESTRICT,
  stop_id UUID NOT NULL REFERENCES route_stops (id) ON DELETE RESTRICT,
  pickup_time TEXT,
  drop_time TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS student_transport_branch_id_idx ON student_transport (branch_id);
CREATE INDEX IF NOT EXISTS student_transport_bus_id_idx ON student_transport (bus_id);
CREATE INDEX IF NOT EXISTS student_transport_stop_id_idx ON student_transport (stop_id);
