import { useEffect, useState } from 'react';
import Notice from '../../components/Notice';
import PageHeader from '../../components/PageHeader';
import Pagination from '../../components/Pagination';
import SearchField from '../../components/SearchField';
import Spinner from '../../components/Spinner';
import { usePagedQuery } from '../../hooks/usePagedQuery';
import { api } from '../../services/api';
import { useAuth } from '../auth/AuthProvider';

const emptyForm = { name: '', start_date: '', end_date: '', is_current: false, branch_id: '' };

export default function AcademicYearsPage() {
  const { can } = useAuth();
  const writable = can('academic_years:write');
  const isSuperadmin = can('branches:read');
  const [branchFilter, setBranchFilter] = useState('');
  const [branches, setBranches] = useState([]);
  const list = usePagedQuery('/academic-years', branchFilter ? { branch_id: branchFilter } : {});
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isSuperadmin) return;
    api('/branches?page=1&limit=50')
      .then((body) => setBranches(body.data))
      .catch((err) => setError(err.message));
  }, [isSuperadmin]);

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function onSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = JSON.stringify({
        branch_id: form.branch_id || undefined,
        name: form.name,
        start_date: form.start_date,
        end_date: form.end_date,
        is_current: form.is_current,
      });
      if (form.id) {
        await api(`/academic-years/${form.id}`, { method: 'PATCH', body });
      } else {
        await api('/academic-years', { method: 'POST', body });
      }
      setForm(null);
      list.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(year) {
    if (!window.confirm(`Delete ${year.name}? Classes in this year will also be removed.`)) return;
    setError('');
    try {
      await api(`/academic-years/${year.id}`, { method: 'DELETE' });
      list.reload();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Academic years"
        subtitle="Each branch keeps its own years. Only one year can be current."
        action={writable ? (
          <button type="button" className="btn-primary" onClick={() => { setError(''); setForm({ ...emptyForm, branch_id: branchFilter }); }}>
            Add year
          </button>
        ) : null}
      />
      <Notice>{error || list.error}</Notice>
      <div className="flex flex-wrap gap-3">
        {isSuperadmin ? (
          <select className="input sm:max-w-xs" value={branchFilter} onChange={(event) => setBranchFilter(event.target.value)}>
            <option value="">All branches</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>{branch.code} · {branch.name}</option>
            ))}
          </select>
        ) : null}
        <SearchField value={list.query} onChange={list.setQuery} placeholder="Search year or branch" />
      </div>

      {form ? (
        <form className="card grid gap-3 p-4 sm:grid-cols-2" onSubmit={onSubmit}>
          {isSuperadmin && !form.id ? (
            <label className="sm:col-span-2">
              <span className="label">Branch</span>
              <select className="input" value={form.branch_id} onChange={(event) => update('branch_id', event.target.value)} required>
                <option value="">Select a branch</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>{branch.code} · {branch.name}</option>
                ))}
              </select>
            </label>
          ) : null}
          <label>
            <span className="label">Name</span>
            <input className="input" value={form.name} onChange={(event) => update('name', event.target.value)} placeholder="2025-26" required />
          </label>
          <label className="flex items-end gap-2 pb-2">
            <input type="checkbox" checked={form.is_current} onChange={(event) => update('is_current', event.target.checked)} />
            <span className="text-sm text-slate-700">Current year for this branch</span>
          </label>
          <label>
            <span className="label">Start date</span>
            <input className="input" type="date" value={form.start_date} onChange={(event) => update('start_date', event.target.value)} required />
          </label>
          <label>
            <span className="label">End date</span>
            <input className="input" type="date" value={form.end_date} onChange={(event) => update('end_date', event.target.value)} required />
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <button className="btn-primary" type="submit" disabled={busy}>{form.id ? 'Save' : 'Create'}</button>
            <button className="btn-secondary" type="button" onClick={() => setForm(null)}>Cancel</button>
          </div>
        </form>
      ) : null}

      <div className="card overflow-x-auto">
        {list.loading ? <div className="p-4"><Spinner /></div> : (
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Year</th>
                <th className="px-4 py-3 font-medium">Branch</th>
                <th className="px-4 py-3 font-medium">Dates</th>
                <th className="px-4 py-3 font-medium">Status</th>
                {writable ? <th className="px-4 py-3 font-medium">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {list.data.length === 0 ? (
                <tr><td className="px-4 py-6 text-slate-500" colSpan={5}>No academic years yet.</td></tr>
              ) : list.data.map((year) => (
                <tr key={year.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-3 font-medium text-slate-900">{year.name}</td>
                  <td className="px-4 py-3">{year.branch_code} · {year.branch_name}</td>
                  <td className="px-4 py-3 text-slate-600">{year.start_date} to {year.end_date}</td>
                  <td className="px-4 py-3">{year.is_current ? <span className="rounded-full bg-indigo-50 px-2 py-1 text-xs font-medium text-primary">Current</span> : '—'}</td>
                  {writable ? (
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        className="btn-secondary mr-2"
                        onClick={() => {
                          setError('');
                          setForm({
                            id: year.id,
                            name: year.name,
                            start_date: year.start_date,
                            end_date: year.end_date,
                            is_current: year.is_current,
                            branch_id: year.branch_id,
                          });
                        }}
                      >
                        Edit
                      </button>
                      <button type="button" className="btn-danger" onClick={() => onDelete(year)}>Delete</button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <Pagination page={list.page} limit={list.limit} total={list.total} onPage={list.setPage} />
    </div>
  );
}
