# School ERP Production Deployment

The frontend is deployed to Vercel, the API to Render, and PostgreSQL to Neon.
The repository has no Prisma schema or Prisma dependency. Database migrations are
run from `schema.sql` by the backend on startup.

## 1. Neon

1. Create a Neon project and database.
2. Copy the pooled connection string. It should look like:
   `postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require`
3. Keep this value private. It is the Render `DATABASE_URL`.

Neon's pooled connection string is suitable for the Node.js API. Render startup
runs `schema.sql` automatically, so do not run a separate Prisma migration.

## 2. Render API

1. Create a new Render Blueprint or Web Service from this repository.
2. If using `render.yaml`, use the repository root. It creates the free
   `school-erp-api` service with `backend` as `rootDir`.
3. Set these required environment variables:
   - `DATABASE_URL`: Neon connection string
   - `CORS_ORIGIN`: the Vercel frontend URL, for example
     `https://school-erp.vercel.app,https://*.vercel.app`
   - `SEED_MOBILE`: initial 10-digit super-admin mobile number
   - `SEED_PASSWORD`: strong initial super-admin password
4. Render's generated `JWT_ACCESS_SECRET` is sufficient.
5. Confirm the service uses:
   - Build: `npm install`
   - Start: `npm start`
   - Health check: `/health`

After deployment, verify `https://YOUR-RENDER-SERVICE.onrender.com/health`
returns `{"ok":true}`.

Important free-tier behavior: Render spins down inactive services. The first
request after inactivity can take longer while the service starts.

## 3. Vercel Frontend

Option A: set Vercel's Root Directory to `frontend`.

Option B: deploy the repository root using the included root `vercel.json`.

In Vercel Project Settings, add:

```text
VITE_API_URL=https://YOUR-RENDER-SERVICE.onrender.com/api
```

Redeploy after changing environment variables. `VITE_*` values are embedded in
the frontend build and cannot be changed by an already-built deployment.

The included `frontend/vercel.json` provides SPA routing when `frontend` is the
Vercel Root Directory. The root `vercel.json` does the equivalent for root-level
deployment.

## 4. Final Verification

1. Open the Vercel URL.
2. Confirm the login page loads.
3. Log in with `SEED_MOBILE` and `SEED_PASSWORD`.
4. Open browser developer tools and verify API requests go to the Render URL.
5. Verify `/health` and `/api/health` return an ok response.
6. Test a login in a fresh browser session. Because Vercel and Render are
   cross-site origins, the API uses a secure `None` refresh cookie.

If login refreshes do not persist, verify:

- `COOKIE_SECURE=true`
- `COOKIE_SAME_SITE=none`
- `CORS_ORIGIN` contains the exact Vercel origin
- Both deployments use HTTPS
