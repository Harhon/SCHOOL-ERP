# School ERP — Module 0, 1 & 2 (Transport)

Multi-branch school ERP for Andhra Pradesh, Play School through 12th. Covers Foundation (auth, branches, academic years, classes, sections), Module 1 (students with `BBBBYYNNNN` admission numbers, mobile-based parent accounts with multi-child support, bulk Excel `.xlsx`/`.csv` upload), and Module 2 Transport (routes, stops, buses, student transport, Leaflet map, driver GPS kiosk, and live bus tracking). Attendance, fees, and exams come in later modules.

## Run

PostgreSQL 13 or newer must already be running. Create an empty database named `school_erp`.

```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
npm install
npm run seed:transport
npm run dev
```

Edit `backend/.env` if your Postgres user, password, or port differ from the example. Set a long `JWT_ACCESS_SECRET` before any real use, and change `SEED_PASSWORD`.

- App: http://localhost:5173
- API: http://localhost:4000
- Dev login (only until you change the seed): mobile `9999999999`, password `Admin@12345`
- Tirupati Transport Parent demo login (after `npm run seed:transport`): mobile `9999999988`, password `Parent@123`
- Driver GPS Kiosk demo URL: `http://localhost:5173/bus-track/BUS-01` (auto-fills DeviceKey `BUS01-TPT-123`)

The seed user is created once, the first time the API starts and `users` is empty. `npm run dev` starts the API and the web app together. Stop both with Ctrl+C.

## What is included

- One PostgreSQL pool in `backend/src/config/db.js` (20–30 connections). Queries use that pool.
- Tables for branches, academic years, classes, sections, users, and refresh tokens. `schema.sql` is applied on startup.
- `POST /api/auth/login` looks up the user with one indexed query on mobile and allows 5 attempts per 5 minutes. Access token lasts 15 minutes. Refresh token lasts 7 days in an HttpOnly cookie. `POST /api/auth/refresh` rotates it. `POST /api/auth/logout` revokes it.
- JWT carries `user_id`, `role`, `branch_id`, and `permissions`. Protected routes read that token and do not load the user again.
- Roles: `SUPERADMIN` (all branches), `BRANCH_ADMIN` (own branch), `SUB_ADMIN` (read-only setup + student admissions & parent directory, no financial totals), `PARENT` (mobile login, sees only their linked children).
- Branch code is 4 letters, for example `KAKD`. Academic years, classes, and sections belong to one branch.
- Student Admission No format: `BBBBYYNNNN` (e.g., `KAKD250001`), generated atomically per branch and academic year.
- Bulk Excel Upload: downloadable `.xlsx` template, dry-run validation preview, and transactional import (up to 1,000 rows).
- Lists are paginated 20–50 rows. Search boxes wait 300ms before calling the API. Pages load with `React.lazy`.

Passwords are hashed with bcrypt cost 10.

## Layout

```
schema.sql
package.json
backend/src/index.js
backend/src/app.js
backend/src/config/db.js
backend/src/config/env.js
backend/src/config/permissions.js
backend/src/db/migrate.js
backend/src/db/seed.js
backend/src/middlewares/auth.js
backend/src/middlewares/rbac.js
backend/src/middlewares/error.js
backend/src/utils/http.js
backend/src/utils/pagination.js
backend/src/utils/scope.js
backend/src/utils/search.js
backend/src/utils/validate.js
backend/src/modules/auth/auth.routes.js
backend/src/modules/auth/tokens.js
backend/src/modules/me/me.routes.js
backend/src/modules/branches/branches.routes.js
backend/src/modules/academic-years/academicYears.routes.js
backend/src/modules/classes/classes.routes.js
frontend/src/main.jsx
frontend/src/App.jsx
frontend/src/index.css
frontend/src/services/api.js
frontend/src/hooks/useDebouncedValue.js
frontend/src/hooks/usePagedQuery.js
frontend/src/components/Notice.jsx
frontend/src/components/PageHeader.jsx
frontend/src/components/Pagination.jsx
frontend/src/components/SearchField.jsx
frontend/src/components/Spinner.jsx
frontend/src/layouts/AppLayout.jsx
frontend/src/modules/auth/AuthProvider.jsx
frontend/src/modules/auth/LoginPage.jsx
frontend/src/modules/dashboard/DashboardPage.jsx
frontend/src/modules/branches/BranchesPage.jsx
frontend/src/modules/academic-years/AcademicYearsPage.jsx
frontend/src/modules/classes/ClassesPage.jsx
```
