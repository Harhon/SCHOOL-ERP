import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Notice from '../../components/Notice';
import PageHeader from '../../components/PageHeader';
import Pagination from '../../components/Pagination';
import SearchField from '../../components/SearchField';
import Spinner from '../../components/Spinner';
import { usePagedQuery } from '../../hooks/usePagedQuery';
import { api } from '../../services/api';
import { useAuth } from '../auth/AuthProvider';
import StudentForm from './StudentForm';

export default function StudentsPage() {
  const { can } = useAuth();
  const writable = can('students:write');
  const isSuperadmin = can('branches:read');

  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [years, setYears] = useState([]);
  const [yearId, setYearId] = useState('');
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState('');
  const [sections, setSections] = useState([]);
  const [sectionId, setSectionId] = useState('');
  const [status, setStatus] = useState('ACTIVE');

  const [showForm, setShowForm] = useState(false);
  const [editingStudent, setEditingStudent] = useState(null);
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');

  const list = usePagedQuery('/students', {
    branch_id: branchId,
    academic_year_id: yearId,
    class_id: classId,
    section_id: sectionId,
    status,
  });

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
        setYearId((current) => {
          if (current && body.data.some((y) => y.id === current)) return current;
          const active = body.data.find((y) => y.is_current) || body.data[0];
          return active?.id || '';
        });
      })
      .catch((err) => setError(err.message));
  }, [branchId, isSuperadmin]);

  useEffect(() => {
    if (!yearId) {
      setClasses([]);
      setClassId('');
      return;
    }
    const params = new URLSearchParams({ page: '1', limit: '50', academic_year_id: yearId });
    if (branchId) params.set('branch_id', branchId);
    api(`/classes?${params.toString()}`)
      .then((body) => setClasses(body.data))
      .catch((err) => setError(err.message));
  }, [branchId, yearId]);

  useEffect(() => {
    if (!classId) {
      setSections([]);
      setSectionId('');
      return;
    }
    api(`/classes/${classId}/sections`)
      .then((body) => setSections(body.data))
      .catch((err) => setError(err.message));
  }, [classId]);

  async function onEdit(studentId) {
    setError('');
    setBanner('');
    try {
      const full = await api(`/students/${studentId}`);
      setEditingStudent(full);
      setShowForm(true);
    } catch (err) {
      setError(err.message);
    }
  }

  function onSaved(saved) {
    const wasEdit = Boolean(editingStudent);
    setShowForm(false);
    setEditingStudent(null);
    setBanner(
      wasEdit
        ? `Updated student ${saved.admission_no}.`
        : `Admitted ${saved.first_name} with Admission No ${saved.admission_no}${
          saved.parent_account_created ? ' (new parent login created).' : ' (linked to existing parent login).'
        }`
    );
    list.reload();
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Students"
        subtitle="Admissions, class placement, and linked parent mobiles."
        action={writable ? (
          <div className="flex flex-wrap gap-2">
            <Link to="/students/import" className="btn-secondary">Bulk Excel Upload</Link>
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                setError('');
                setBanner('');
                setEditingStudent(null);
                setShowForm(true);
              }}
            >
              Admit student
            </button>
          </div>
        ) : null}
      />

      <Notice>{error || list.error}</Notice>
      {banner ? <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{banner}</p> : null}

      {showForm ? (
        <StudentForm
          branches={branches}
          isSuperadmin={isSuperadmin}
          initialBranchId={branchId}
          initialYearId={yearId}
          editingStudent={editingStudent}
          onSaved={onSaved}
          onCancel={() => {
            setShowForm(false);
            setEditingStudent(null);
          }}
        />
      ) : null}

      <div className="flex flex-wrap gap-3">
        {isSuperadmin ? (
          <select
            className="input sm:max-w-[200px]"
            value={branchId}
            onChange={(e) => {
              setBranchId(e.target.value);
              setYearId('');
              setClassId('');
              setSectionId('');
            }}
          >
            <option value="">All branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.code} · {b.name}</option>
            ))}
          </select>
        ) : null}

        <select
          className="input sm:max-w-[180px]"
          value={yearId}
          onChange={(e) => {
            setYearId(e.target.value);
            setClassId('');
            setSectionId('');
          }}
          disabled={isSuperadmin && !branchId}
        >
          <option value="">All years</option>
          {years.map((y) => (
            <option key={y.id} value={y.id}>{y.name}{y.is_current ? ' (current)' : ''}</option>
          ))}
        </select>

        <select
          className="input sm:max-w-[170px]"
          value={classId}
          onChange={(e) => {
            setClassId(e.target.value);
            setSectionId('');
          }}
          disabled={!yearId}
        >
          <option value="">All classes</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>

        <select
          className="input sm:max-w-[150px]"
          value={sectionId}
          onChange={(e) => setSectionId(e.target.value)}
          disabled={!classId}
        >
          <option value="">All sections</option>
          {sections.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>

        <select className="input sm:max-w-[140px]" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="ACTIVE">ACTIVE</option>
          <option value="INACTIVE">INACTIVE</option>
          <option value="LEFT">LEFT</option>
        </select>

        <SearchField value={list.query} onChange={list.setQuery} placeholder="Search adm no, name, roll, mobile" />
      </div>

      <div className="card overflow-x-auto">
        {list.loading ? <div className="p-4"><Spinner /></div> : (
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Admission No</th>
                <th className="px-4 py-3 font-medium">Student</th>
                <th className="px-4 py-3 font-medium">Class / Sec</th>
                <th className="px-4 py-3 font-medium">Roll</th>
                <th className="px-4 py-3 font-medium">Parent</th>
                <th className="px-4 py-3 font-medium">Status</th>
                {writable ? <th className="px-4 py-3 font-medium text-right">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {list.data.length === 0 ? (
                <tr>
                  <td className="px-4 py-6 text-slate-500" colSpan={writable ? 7 : 6}>
                    No students match the selected filters.
                  </td>
                </tr>
              ) : list.data.map((student) => (
                <tr key={student.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-3">
                    <span className="rounded-md bg-indigo-50 px-2 py-1 font-mono text-xs font-semibold text-primary">
                      {student.admission_no}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">{student.first_name} {student.last_name || ''}</p>
                    <p className="text-xs text-slate-500">{student.branch_code}{student.gender ? ` · ${student.gender}` : ''}</p>
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {student.class_name ? `${student.class_name} · ${student.section_name}` : '—'}
                    {student.academic_year_name ? (
                      <span className="block text-xs text-slate-500">{student.academic_year_name}</span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{student.roll_no || '—'}</td>
                  <td className="px-4 py-3">
                    <p className="text-slate-800">{student.parent_name || '—'}</p>
                    <p className="font-mono text-xs text-slate-500">{student.parent_mobile || ''}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      student.status === 'ACTIVE'
                        ? 'bg-emerald-50 text-emerald-700'
                        : student.status === 'LEFT'
                          ? 'bg-red-50 text-red-700'
                          : 'bg-slate-100 text-slate-600'
                    }`}
                    >
                      {student.status}
                    </span>
                  </td>
                  {writable ? (
                    <td className="px-4 py-3 text-right">
                      <button type="button" className="btn-secondary" onClick={() => onEdit(student.id)}>
                        Edit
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
