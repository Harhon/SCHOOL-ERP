import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Notice from '../../components/Notice';
import PageHeader from '../../components/PageHeader';
import { api, downloadFile } from '../../services/api';
import { useAuth } from '../auth/AuthProvider';

export default function BulkImportPage() {
  const { can } = useAuth();
  const isSuperadmin = can('branches:read');

  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [years, setYears] = useState([]);
  const [yearId, setYearId] = useState('');
  const [file, setFile] = useState(null);

  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isSuperadmin) return;
    api('/branches?page=1&limit=50')
      .then((body) => setBranches(body.data))
      .catch((err) => setError(err.message));
  }, [isSuperadmin]);

  useEffect(() => {
    if (isSuperadmin && !branchId) {
      setYears([]);
      setYearId('');
      return;
    }
    const params = new URLSearchParams({ page: '1', limit: '50' });
    if (branchId) params.set('branch_id', branchId);
    api(`/academic-years?${params.toString()}`)
      .then((body) => {
        setYears(body.data);
        const current = body.data.find((y) => y.is_current) || body.data[0];
        setYearId(current?.id || '');
      })
      .catch((err) => setError(err.message));
  }, [branchId, isSuperadmin]);

  async function onDownloadTemplate() {
    setError('');
    try {
      await downloadFile('/students/import/template', 'student-import-template.xlsx');
    } catch (err) {
      setError(err.message);
    }
  }

  function buildFormData() {
    const fd = new FormData();
    if (branchId) fd.append('branch_id', branchId);
    fd.append('academic_year_id', yearId);
    fd.append('file', file);
    return fd;
  }

  async function onPreview(event) {
    event.preventDefault();
    if (!file || !yearId) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const body = await api('/students/import/preview', {
        method: 'POST',
        body: buildFormData(),
      });
      setPreview(body);
    } catch (err) {
      setPreview(null);
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onCommit() {
    if (!file || !yearId) return;
    setBusy(true);
    setError('');
    try {
      const body = await api('/students/import', {
        method: 'POST',
        body: buildFormData(),
      });
      setResult(body);
      setPreview(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Bulk Excel upload"
        subtitle="Download the template, preview validation, and admit up to 1,000 students at once."
        action={
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" onClick={onDownloadTemplate}>
              Download .xlsx template
            </button>
            <Link to="/students" className="btn-secondary">Back to Students</Link>
          </div>
        }
      />

      <Notice>{error}</Notice>

      {result ? (
        <section className="card space-y-2 border-emerald-200 bg-emerald-50/50 p-5">
          <h2 className="text-base font-semibold text-emerald-900">Import completed</h2>
          <p className="text-sm text-emerald-800">
            Created <strong>{result.created_count}</strong> students (
            <span className="font-mono">{result.first_admission_no}</span> to{' '}
            <span className="font-mono">{result.last_admission_no}</span>).
            Parent accounts created: <strong>{result.new_parents_count}</strong>, linked existing:{' '}
            <strong>{result.reused_parents_count}</strong>.
          </p>
          <div className="pt-2">
            <Link to="/students" className="btn-primary">View Students</Link>
          </div>
        </section>
      ) : null}

      <form className="card grid gap-4 p-5 sm:grid-cols-3" onSubmit={onPreview}>
        {isSuperadmin ? (
          <label>
            <span className="label">Branch</span>
            <select
              className="input"
              value={branchId}
              onChange={(e) => {
                setBranchId(e.target.value);
                setPreview(null);
              }}
              required
            >
              <option value="">Select branch</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.code} · {b.name}</option>
              ))}
            </select>
          </label>
        ) : null}

        <label>
          <span className="label">Academic Year</span>
          <select
            className="input"
            value={yearId}
            onChange={(e) => {
              setYearId(e.target.value);
              setPreview(null);
            }}
            required
          >
            <option value="">Select year</option>
            {years.map((y) => (
              <option key={y.id} value={y.id}>{y.name}{y.is_current ? ' (current)' : ''}</option>
            ))}
          </select>
        </label>

        <label>
          <span className="label">Spreadsheet (.xlsx or .csv)</span>
          <input
            className="input"
            type="file"
            accept=".xlsx,.csv"
            onChange={(e) => {
              setFile(e.target.files?.[0] || null);
              setPreview(null);
              setResult(null);
            }}
            required
          />
        </label>

        <div className="flex flex-wrap items-center gap-2 sm:col-span-3">
          <button type="submit" className="btn-primary" disabled={busy || !file || !yearId}>
            {busy ? 'Checking…' : 'Preview & validate'}
          </button>
          {preview && preview.error_count === 0 && preview.valid_count > 0 ? (
            <button type="button" className="btn-primary bg-emerald-600 hover:bg-emerald-700" disabled={busy} onClick={onCommit}>
              {busy ? 'Importing…' : `Confirm & import ${preview.valid_count} students`}
            </button>
          ) : null}
        </div>
      </form>

      {preview ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="card p-4">
              <p className="text-xs font-medium uppercase text-slate-500">Total rows</p>
              <p className="mt-1 text-2xl font-semibold text-slate-900">{preview.total_rows}</p>
            </div>
            <div className="card p-4">
              <p className="text-xs font-medium uppercase text-emerald-600">Valid rows</p>
              <p className="mt-1 text-2xl font-semibold text-emerald-700">{preview.valid_count}</p>
            </div>
            <div className="card p-4">
              <p className="text-xs font-medium uppercase text-red-600">Errors</p>
              <p className="mt-1 text-2xl font-semibold text-red-700">{preview.error_count}</p>
            </div>
          </div>

          {preview.errors.length > 0 ? (
            <div className="card overflow-x-auto">
              <div className="border-b border-slate-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
                Fix these rows in your spreadsheet and re-upload before importing:
              </div>
              <table className="min-w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Row #</th>
                    <th className="px-4 py-2.5 font-medium">Student</th>
                    <th className="px-4 py-2.5 font-medium">Parent Mobile</th>
                    <th className="px-4 py-2.5 font-medium">Validation Error</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.errors.map((errItem, idx) => (
                    <tr key={`${errItem.row}-${idx}`} className="border-b border-slate-100 last:border-0">
                      <td className="px-4 py-2.5 font-mono text-xs">{errItem.row}</td>
                      <td className="px-4 py-2.5">{errItem.first_name || '—'}</td>
                      <td className="px-4 py-2.5 font-mono text-xs">{errItem.parent_mobile || '—'}</td>
                      <td className="px-4 py-2.5 text-red-700">{errItem.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {preview.preview_rows.length > 0 ? (
            <div className="card overflow-x-auto">
              <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700">
                Preview (showing up to first 100 valid rows)
              </div>
              <table className="min-w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Row</th>
                    <th className="px-4 py-2.5 font-medium">Student</th>
                    <th className="px-4 py-2.5 font-medium">Class / Sec</th>
                    <th className="px-4 py-2.5 font-medium">Roll</th>
                    <th className="px-4 py-2.5 font-medium">Parent</th>
                    <th className="px-4 py-2.5 font-medium">Mobile</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.preview_rows.map((row) => (
                    <tr key={row.rowNumber} className="border-b border-slate-100 last:border-0">
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{row.rowNumber}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{row.first_name} {row.last_name || ''}</td>
                      <td className="px-4 py-2.5">{row.class_name} · {row.section_name}</td>
                      <td className="px-4 py-2.5">{row.roll_no || '—'}</td>
                      <td className="px-4 py-2.5">{row.parent_name}</td>
                      <td className="px-4 py-2.5 font-mono text-xs">{row.parent_mobile}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
