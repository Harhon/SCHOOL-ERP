import { useEffect, useState } from 'react';
import Notice from '../../components/Notice';
import PageHeader from '../../components/PageHeader';
import Pagination from '../../components/Pagination';
import SearchField from '../../components/SearchField';
import Spinner from '../../components/Spinner';
import { usePagedQuery } from '../../hooks/usePagedQuery';
import { api } from '../../services/api';
import { useAuth } from '../auth/AuthProvider';

export default function ClassesPage() {
  const { can } = useAuth();
  const writable = can('classes:write');
  const canEditSections = can('sections:write');
  const isSuperadmin = can('branches:read');
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [years, setYears] = useState([]);
  const [yearId, setYearId] = useState('');
  const list = usePagedQuery('/classes', {
    branch_id: branchId,
    academic_year_id: yearId,
  });
  const [form, setForm] = useState(null);
  const [selected, setSelected] = useState(null);
  const [sections, setSections] = useState([]);
  const [sectionName, setSectionName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isSuperadmin) return;
    api('/branches?page=1&limit=50')
      .then((body) => setBranches(body.data))
      .catch((err) => setError(err.message));
  }, [isSuperadmin]);

  useEffect(() => {
    const params = new URLSearchParams({ page: '1', limit: '50' });
    if (branchId) params.set('branch_id', branchId);
    if (isSuperadmin && !branchId) {
      setYears([]);
      setYearId('');
      return;
    }
    api(`/academic-years?${params.toString()}`)
      .then((body) => {
        setYears(body.data);
        setYearId((current) => {
          if (current && body.data.some((year) => year.id === current)) return current;
          const currentYear = body.data.find((year) => year.is_current);
          return currentYear?.id || body.data[0]?.id || '';
        });
      })
      .catch((err) => setError(err.message));
  }, [branchId, isSuperadmin]);

  useEffect(() => {
    if (!selected) {
      setSections([]);
      return;
    }
    let cancelled = false;
    api(`/classes/${selected.id}/sections`)
      .then((body) => {
        if (!cancelled) setSections(body.data);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [selected]);

  async function onCreateClass(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = JSON.stringify({
        academic_year_id: yearId,
        name: form.name,
        sort_order: Number(form.sort_order || 0),
      });
      if (form.id) await api(`/classes/${form.id}`, { method: 'PATCH', body });
      else await api('/classes', { method: 'POST', body });
      setForm(null);
      list.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onDeleteClass(schoolClass) {
    if (!window.confirm(`Delete class ${schoolClass.name}? Its sections will also be removed.`)) return;
    setError('');
    try {
      await api(`/classes/${schoolClass.id}`, { method: 'DELETE' });
      if (selected?.id === schoolClass.id) setSelected(null);
      list.reload();
    } catch (err) {
      setError(err.message);
    }
  }

  async function onAddSection(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/classes/${selected.id}/sections`, {
        method: 'POST',
        body: JSON.stringify({ name: sectionName }),
      });
      setSectionName('');
      const body = await api(`/classes/${selected.id}/sections`);
      setSections(body.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onDeleteSection(section) {
    if (!window.confirm(`Delete section ${section.name}?`)) return;
    setError('');
    try {
      await api(`/classes/${selected.id}/sections/${section.id}`, { method: 'DELETE' });
      setSections((current) => current.filter((item) => item.id !== section.id));
    } catch (err) {
      setError(err.message);
    }
  }

  async function onRenameSection(section) {
    const name = window.prompt('Section name', section.name);
    if (name === null) return;
    setError('');
    try {
      const updated = await api(`/classes/${selected.id}/sections/${section.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name }),
      });
      setSections((current) => current.map((item) => (item.id === section.id ? updated : item)));
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Classes and sections"
        subtitle="Classes belong to one branch and one academic year."
        action={writable && yearId ? (
          <button type="button" className="btn-primary" onClick={() => { setError(''); setForm({ name: '', sort_order: 0 }); }}>
            Add class
          </button>
        ) : null}
      />
      <Notice>{error || list.error}</Notice>
      <div className="flex flex-wrap gap-3">
        {isSuperadmin ? (
          <select className="input sm:max-w-xs" value={branchId} onChange={(event) => { setBranchId(event.target.value); setSelected(null); }}>
            <option value="">Select a branch</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>{branch.code} · {branch.name}</option>
            ))}
          </select>
        ) : null}
        <select className="input sm:max-w-xs" value={yearId} onChange={(event) => { setYearId(event.target.value); setSelected(null); }} disabled={isSuperadmin && !branchId}>
          <option value="">Select a year</option>
          {years.map((year) => (
            <option key={year.id} value={year.id}>{year.name}{year.is_current ? ' (current)' : ''}</option>
          ))}
        </select>
        <SearchField value={list.query} onChange={list.setQuery} placeholder="Search class name" />
      </div>

      {form ? (
        <form className="card grid gap-3 p-4 sm:grid-cols-2" onSubmit={onCreateClass}>
          <label>
            <span className="label">Class name</span>
            <input className="input" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Nursery, LKG, Class 1" required />
          </label>
          <label>
            <span className="label">Sort order</span>
            <input className="input" type="number" min="0" max="1000" value={form.sort_order} onChange={(event) => setForm({ ...form, sort_order: event.target.value })} />
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <button className="btn-primary" type="submit" disabled={busy || !yearId}>{form.id ? 'Save' : 'Create'}</button>
            <button className="btn-secondary" type="button" onClick={() => setForm(null)}>Cancel</button>
          </div>
        </form>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="card overflow-x-auto">
          {list.loading ? <div className="p-4"><Spinner /></div> : (
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Class</th>
                  <th className="px-4 py-3 font-medium">Year</th>
                  <th className="px-4 py-3 font-medium">Order</th>
                  <th className="px-4 py-3 font-medium" />
                </tr>
              </thead>
              <tbody>
                {list.data.length === 0 ? (
                  <tr><td className="px-4 py-6 text-slate-500" colSpan={4}>{yearId ? 'No classes in this year.' : 'Choose a branch and academic year.'}</td></tr>
                ) : list.data.map((schoolClass) => (
                  <tr key={schoolClass.id} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-3 font-medium text-slate-900">{schoolClass.name}</td>
                    <td className="px-4 py-3 text-slate-600">{schoolClass.academic_year_name}</td>
                    <td className="px-4 py-3">{schoolClass.sort_order}</td>
                    <td className="px-4 py-3 text-right">
                      <button type="button" className="btn-secondary mr-2" onClick={() => setSelected(schoolClass)}>Sections</button>
                      {writable ? (
                        <>
                          <button type="button" className="btn-secondary mr-2" onClick={() => setForm({ id: schoolClass.id, name: schoolClass.name, sort_order: schoolClass.sort_order })}>Edit</button>
                          <button type="button" className="btn-danger" onClick={() => onDeleteClass(schoolClass)}>Delete</button>
                        </>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <aside className="card h-fit p-4">
          <h2 className="text-sm font-semibold text-slate-900">{selected ? `${selected.name} sections` : 'Sections'}</h2>
          {!selected ? <p className="mt-3 text-sm text-slate-500">Select a class to view its sections.</p> : (
            <div className="mt-3 space-y-3">
              {sections.length === 0 ? <p className="text-sm text-slate-500">No sections yet.</p> : (
                <ul className="space-y-2">
                  {sections.map((section) => (
                    <li key={section.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm">
                      <span>{section.name}</span>
                      {canEditSections ? (
                        <span className="flex gap-1">
                          <button type="button" className="btn-secondary" onClick={() => onRenameSection(section)}>Rename</button>
                          <button type="button" className="btn-danger" onClick={() => onDeleteSection(section)}>Delete</button>
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              {canEditSections ? (
                <form className="flex gap-2" onSubmit={onAddSection}>
                  <input className="input" value={sectionName} onChange={(event) => setSectionName(event.target.value)} placeholder="A" required />
                  <button className="btn-primary" type="submit" disabled={busy}>Add</button>
                </form>
              ) : null}
            </div>
          )}
        </aside>
      </div>
      <Pagination page={list.page} limit={list.limit} total={list.total} onPage={list.setPage} />
    </div>
  );
}
