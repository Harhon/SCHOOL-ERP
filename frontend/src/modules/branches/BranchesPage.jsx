import { useState } from 'react';
import Notice from '../../components/Notice';
import PageHeader from '../../components/PageHeader';
import Pagination from '../../components/Pagination';
import SearchField from '../../components/SearchField';
import Spinner from '../../components/Spinner';
import { usePagedQuery } from '../../hooks/usePagedQuery';
import { api } from '../../services/api';
import { useAuth } from '../auth/AuthProvider';

const emptyForm = { code: '', name: '', city: '' };

export default function BranchesPage() {
  const { can } = useAuth();
  const writable = can('branches:write');
  const list = usePagedQuery('/branches');
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function onSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = JSON.stringify({
        code: form.code,
        name: form.name,
        city: form.city,
      });
      if (form.id) {
        await api(`/branches/${form.id}`, { method: 'PATCH', body });
      } else {
        await api('/branches', { method: 'POST', body });
      }
      setForm(null);
      list.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(branch) {
    if (!window.confirm(`Delete branch ${branch.code}? Academic years and classes in this branch will also be removed.`)) return;
    setError('');
    try {
      await api(`/branches/${branch.id}`, { method: 'DELETE' });
      list.reload();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Branches"
        subtitle="Four-letter codes such as KAKD. Superadmin only."
        action={writable ? (
          <button type="button" className="btn-primary" onClick={() => { setError(''); setForm(emptyForm); }}>
            Add branch
          </button>
        ) : null}
      />
      <Notice>{error || list.error}</Notice>
      <SearchField value={list.query} onChange={list.setQuery} placeholder="Search code, name, or city" />

      {form ? (
        <form className="card grid gap-3 p-4 sm:grid-cols-3" onSubmit={onSubmit}>
          <label>
            <span className="label">Code</span>
            <input className="input uppercase" maxLength={4} value={form.code} onChange={(event) => update('code', event.target.value.toUpperCase())} required />
          </label>
          <label>
            <span className="label">Name</span>
            <input className="input" value={form.name} onChange={(event) => update('name', event.target.value)} required />
          </label>
          <label>
            <span className="label">City</span>
            <input className="input" value={form.city} onChange={(event) => update('city', event.target.value)} />
          </label>
          <div className="flex gap-2 sm:col-span-3">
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
                <th className="px-4 py-3 font-medium">Code</th>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">City</th>
                {writable ? <th className="px-4 py-3 font-medium">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {list.data.length === 0 ? (
                <tr><td className="px-4 py-6 text-slate-500" colSpan={4}>No branches yet.</td></tr>
              ) : list.data.map((branch) => (
                <tr key={branch.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-3 font-medium text-slate-900">{branch.code}</td>
                  <td className="px-4 py-3">{branch.name}</td>
                  <td className="px-4 py-3 text-slate-600">{branch.city || '—'}</td>
                  {writable ? (
                    <td className="px-4 py-3">
                      <button type="button" className="btn-secondary mr-2" onClick={() => { setError(''); setForm({ id: branch.id, code: branch.code, name: branch.name, city: branch.city || '' }); }}>Edit</button>
                      <button type="button" className="btn-danger" onClick={() => onDelete(branch)}>Delete</button>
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
