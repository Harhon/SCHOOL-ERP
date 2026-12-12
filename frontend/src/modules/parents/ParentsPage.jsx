import { useEffect, useState } from 'react';
import Notice from '../../components/Notice';
import PageHeader from '../../components/PageHeader';
import Pagination from '../../components/Pagination';
import SearchField from '../../components/SearchField';
import Spinner from '../../components/Spinner';
import { usePagedQuery } from '../../hooks/usePagedQuery';
import { api } from '../../services/api';
import { useAuth } from '../auth/AuthProvider';

export default function ParentsPage() {
  const { can } = useAuth();
  const writable = can('parents:write');
  const isSuperadmin = can('branches:read');

  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');
  const [busy, setBusy] = useState(false);

  const list = usePagedQuery('/parents', branchId ? { branch_id: branchId } : {});

  useEffect(() => {
    if (!isSuperadmin) return;
    api('/branches?page=1&limit=50')
      .then((body) => setBranches(body.data))
      .catch((err) => setError(err.message));
  }, [isSuperadmin]);

  async function onSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setBanner('');
    try {
      const payload = {
        name: form.name,
        is_active: form.is_active,
      };
      if (form.new_password.trim()) {
        payload.new_password = form.new_password.trim();
      }
      await api(`/parents/${form.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setBanner(`Updated parent ${form.name} (${form.mobile}).`);
      setForm(null);
      list.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Parents"
        subtitle="Mobile-based parent logins linked to one or more children."
      />
      <Notice>{error || list.error}</Notice>
      {banner ? <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{banner}</p> : null}

      <div className="flex flex-wrap gap-3">
        {isSuperadmin ? (
          <select className="input sm:max-w-xs" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
            <option value="">All branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.code} · {b.name}</option>
            ))}
          </select>
        ) : null}
        <SearchField value={list.query} onChange={list.setQuery} placeholder="Search parent name, mobile, or adm no" />
      </div>

      {form ? (
        <form className="card grid gap-3 p-4 sm:grid-cols-3" onSubmit={onSubmit}>
          <label>
            <span className="label">Parent Name ({form.mobile})</span>
            <input
              className="input"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
            />
          </label>
          <label>
            <span className="label">Reset Password (Optional)</span>
            <input
              className="input"
              type="password"
              value={form.new_password}
              onChange={(e) => setForm({ ...form, new_password: e.target.value })}
              placeholder="Leave blank to keep current"
            />
          </label>
          <label className="flex items-end gap-2 pb-2">
            <input
              type="checkbox"
              checked={form.is_active}
              onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
            />
            <span className="text-sm text-slate-700">Account active (can log in)</span>
          </label>
          <div className="flex gap-2 sm:col-span-3">
            <button className="btn-primary" type="submit" disabled={busy}>Save</button>
            <button className="btn-secondary" type="button" onClick={() => setForm(null)}>Cancel</button>
          </div>
        </form>
      ) : null}

      <div className="card overflow-x-auto">
        {list.loading ? <div className="p-4"><Spinner /></div> : (
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Parent</th>
                <th className="px-4 py-3 font-medium">Mobile</th>
                <th className="px-4 py-3 font-medium">Children</th>
                <th className="px-4 py-3 font-medium">Status</th>
                {writable ? <th className="px-4 py-3 font-medium text-right">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {list.data.length === 0 ? (
                <tr>
                  <td className="px-4 py-6 text-slate-500" colSpan={writable ? 5 : 4}>
                    No parent accounts yet.
                  </td>
                </tr>
              ) : list.data.map((parent) => (
                <tr key={parent.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-3 font-medium text-slate-900">{parent.name}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-700">{parent.mobile}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {(parent.children || []).map((child) => (
                        <span
                          key={child.id}
                          className="rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-700"
                        >
                          <span className="font-mono font-semibold text-primary">{child.admission_no}</span>{' '}
                          · {child.first_name} {child.last_name || ''}
                          {child.class_name ? ` (${child.class_name}-${child.section_name})` : ''}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      parent.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                    }`}
                    >
                      {parent.is_active ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                  {writable ? (
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => {
                          setError('');
                          setForm({
                            id: parent.id,
                            name: parent.name,
                            mobile: parent.mobile,
                            is_active: parent.is_active,
                            new_password: '',
                          });
                        }}
                      >
                        Edit / Reset
                      </button>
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
