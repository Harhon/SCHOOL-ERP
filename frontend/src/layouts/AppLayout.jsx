import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { useAuth } from '../modules/auth/AuthProvider';

const links = [
  { to: '/', label: 'Dashboard', end: true, icon: DashboardIcon },
  { to: '/branches', label: 'Branches', permission: 'branches:read', icon: BranchIcon },
  { to: '/academic-years', label: 'Years', permission: 'academic_years:read', icon: YearIcon },
  { to: '/classes', label: 'Classes', permission: 'classes:read', icon: ClassIcon },
  { to: '/students', label: 'Students', permission: 'students:read', icon: StudentIcon },
  { to: '/parents', label: 'Parents', permission: 'parents:read', icon: ParentIcon },
  { to: '/transport/live', label: 'Live Bus', permission: 'transport:read', icon: BusIcon },
  { to: '/transport', label: 'Transport', end: true, permission: 'transport:read', icon: RouteIcon },
];

export default function AppLayout() {
  const { user, logout, can } = useAuth();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const visible = links.filter((link) => !link.permission || can(link.permission));

  async function onLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="flex min-h-screen bg-canvas">
      <aside className={`hidden shrink-0 flex-col border-r border-slate-200 bg-white md:flex ${collapsed ? 'w-[72px]' : 'w-60'}`}>
        <div className="flex h-14 items-center gap-3 px-4">
          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary text-sm font-semibold text-white">S</div>
          {collapsed ? null : <span className="truncate font-semibold text-slate-900">School ERP</span>}
        </div>
        <nav className="flex flex-1 flex-col gap-1 px-2">
          {visible.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.end}
              title={link.label}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${
                  isActive ? 'bg-indigo-50 text-primary' : 'text-slate-600 hover:bg-slate-50'
                }`
              }
            >
              <link.icon />
              {collapsed ? null : link.label}
            </NavLink>
          ))}
        </nav>
        <button
          type="button"
          className="m-2 rounded-lg px-3 py-2 text-left text-sm text-slate-500 hover:bg-slate-50"
          onClick={() => setCollapsed((value) => !value)}
        >
          {collapsed ? '»' : '« Collapse'}
        </button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-slate-900">{user?.branch_name}</p>
            <p className="truncate text-xs text-slate-500">{user?.role}</p>
          </div>
          <button type="button" className="btn-secondary" onClick={onLogout}>
            Log out
          </button>
        </header>
        <main className="flex-1 overflow-auto p-4 pb-24 md:p-6">
          <Outlet />
        </main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-20 flex overflow-x-auto border-t border-slate-200 bg-white md:hidden">
        {visible.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            end={link.end}
            className={({ isActive }) =>
              `flex min-w-[64px] flex-1 flex-col items-center gap-1 py-2 text-[11px] font-medium ${
                isActive ? 'text-primary' : 'text-slate-500'
              }`
            }
          >
            <link.icon />
            {link.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

function DashboardIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </svg>
  );
}

function BranchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M4 20V6.5A1.5 1.5 0 0 1 5.5 5H11v15" />
      <path d="M11 9h7.5A1.5 1.5 0 0 1 20 10.5V20" />
      <path d="M3 20h18" />
    </svg>
  );
}

function YearIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M8 3v4M16 3v4M4 10h16" />
    </svg>
  );
}

function ClassIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M4 6.5 12 3l8 3.5L12 10 4 6.5Z" />
      <path d="M8 8.2V13c0 1.2 1.8 2.5 4 2.5s4-1.3 4-2.5V8.2" />
      <path d="M20 7.5V14" />
    </svg>
  );
}

function StudentIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </svg>
  );
}

function ParentIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="9" cy="8" r="3" />
      <path d="M3 19a6 6 0 0 1 12 0" />
      <circle cx="17" cy="9.5" r="2.2" />
      <path d="M16 19h5a4 4 0 0 0-4-4" />
    </svg>
  );
}

function BusIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="4" y="4" width="16" height="13" rx="2" />
      <path d="M4 11h16M8 17v2M16 17v2M7 14h.01M17 14h.01" />
    </svg>
  );
}

function RouteIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="6" cy="18" r="2.5" />
      <circle cx="18" cy="6" r="2.5" />
      <path d="M8.5 18H13a3 3 0 0 0 0-6h-2a3 3 0 0 1 0-6h4.5" />
    </svg>
  );
}
