import { useEffect, useState } from 'react';
import Notice from '../../components/Notice';
import { api } from '../../services/api';

const EMPTY_FORM = {
  branch_id: '',
  academic_year_id: '',
  class_id: '',
  section_id: '',
  roll_no: '',
  first_name: '',
  last_name: '',
  gender: '',
  date_of_birth: '',
  blood_group: '',
  pen_no: '',
  address: '',
  status: 'ACTIVE',
  parent_name: '',
  parent_mobile: '',
  relation: 'FATHER',
  parent_password: '',
};

export default function StudentForm({
  branches,
  isSuperadmin,
  initialBranchId,
  initialYearId,
  editingStudent,
  onSaved,
  onCancel,
}) {
  const [form, setForm] = useState(() => {
    if (editingStudent) {
      const en = editingStudent.current_enrollment || {};
      return {
        ...EMPTY_FORM,
        branch_id: editingStudent.branch_id || '',
        academic_year_id: en.academic_year_id || '',
        class_id: en.class_id || '',
        section_id: en.section_id || '',
        roll_no: en.roll_no || '',
        first_name: editingStudent.first_name || '',
        last_name: editingStudent.last_name || '',
        gender: editingStudent.gender || '',
        date_of_birth: editingStudent.date_of_birth || '',
        blood_group: editingStudent.blood_group || '',
        pen_no: editingStudent.pen_no || '',
        address: editingStudent.address || '',
        status: editingStudent.status || 'ACTIVE',
      };
    }
    return {
      ...EMPTY_FORM,
      branch_id: initialBranchId || '',
      academic_year_id: initialYearId || '',
    };
  });

  const [years, setYears] = useState([]);
  const [classes, setClasses] = useState([]);
  const [sections, setSections] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const isEdit = Boolean(editingStudent?.id);

  useEffect(() => {
    if (isSuperadmin && !form.branch_id) {
      setYears([]);
      return;
    }
    const params = new URLSearchParams({ page: '1', limit: '50' });
    if (form.branch_id) params.set('branch_id', form.branch_id);
    api(`/academic-years?${params.toString()}`)
      .then((body) => {
        setYears(body.data);
        setForm((current) => {
          if (current.academic_year_id && body.data.some((y) => y.id === current.academic_year_id)) {
            return current;
          }
          const currentYear = body.data.find((y) => y.is_current) || body.data[0];
          return {
            ...current,
            academic_year_id: currentYear?.id || '',
            class_id: '',
            section_id: '',
          };
        });
      })
      .catch((err) => setError(err.message));
  }, [form.branch_id, isSuperadmin]);

  useEffect(() => {
    if (!form.academic_year_id) {
      setClasses([]);
      return;
    }
    const params = new URLSearchParams({ page: '1', limit: '50', academic_year_id: form.academic_year_id });
    if (form.branch_id) params.set('branch_id', form.branch_id);
    api(`/classes?${params.toString()}`)
      .then((body) => {
        setClasses(body.data);
        setForm((current) => {
          if (current.class_id && body.data.some((c) => c.id === current.class_id)) {
            return current;
          }
          return { ...current, class_id: '', section_id: '' };
        });
      })
      .catch((err) => setError(err.message));
  }, [form.branch_id, form.academic_year_id]);

  useEffect(() => {
    if (!form.class_id) {
      setSections([]);
      return;
    }
    api(`/classes/${form.class_id}/sections`)
      .then((body) => {
        setSections(body.data);
        setForm((current) => {
          if (current.section_id && body.data.some((s) => s.id === current.section_id)) {
            return current;
          }
          return { ...current, section_id: body.data[0]?.id || '' };
        });
      })
      .catch((err) => setError(err.message));
  }, [form.class_id]);

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function onSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const payload = {
        first_name: form.first_name,
        last_name: form.last_name,
        gender: form.gender || null,
        date_of_birth: form.date_of_birth || null,
        blood_group: form.blood_group || null,
        pen_no: form.pen_no || null,
        address: form.address || null,
        academic_year_id: form.academic_year_id,
        class_id: form.class_id,
        section_id: form.section_id,
        roll_no: form.roll_no || null,
      };

      let saved;
      if (isEdit) {
        payload.status = form.status;
        saved = await api(`/students/${editingStudent.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        if (form.branch_id) payload.branch_id = form.branch_id;
        payload.parent_name = form.parent_name;
        payload.parent_mobile = form.parent_mobile;
        payload.relation = form.relation;
        if (form.parent_password.trim()) payload.parent_password = form.parent_password.trim();
        saved = await api('/students', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      onSaved(saved);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card space-y-4 p-5" onSubmit={onSubmit}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            {isEdit ? `Edit ${editingStudent.admission_no}` : 'New student admission'}
          </h2>
          <p className="text-xs text-slate-500">
            {isEdit
              ? 'Update student details or current academic year placement.'
              : 'Admission No (BBBBYYNNNN) is generated automatically on save.'}
          </p>
        </div>
      </div>

      <Notice>{error}</Notice>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {isSuperadmin && !isEdit ? (
          <label>
            <span className="label">Branch</span>
            <select
              className="input"
              value={form.branch_id}
              onChange={(e) => setForm((c) => ({ ...c, branch_id: e.target.value, academic_year_id: '', class_id: '', section_id: '' }))}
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
            value={form.academic_year_id}
            onChange={(e) => setForm((c) => ({ ...c, academic_year_id: e.target.value, class_id: '', section_id: '' }))}
            required
          >
            <option value="">Select year</option>
            {years.map((y) => (
              <option key={y.id} value={y.id}>{y.name}{y.is_current ? ' (current)' : ''}</option>
            ))}
          </select>
        </label>

        <label>
          <span className="label">Class</span>
          <select
            className="input"
            value={form.class_id}
            onChange={(e) => setForm((c) => ({ ...c, class_id: e.target.value, section_id: '' }))}
            required
          >
            <option value="">Select class</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>

        <label>
          <span className="label">Section</span>
          <select
            className="input"
            value={form.section_id}
            onChange={(e) => update('section_id', e.target.value)}
            required
          >
            <option value="">Select section</option>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>

        <label>
          <span className="label">Roll No</span>
          <input className="input" value={form.roll_no} onChange={(e) => update('roll_no', e.target.value)} placeholder="Optional" />
        </label>
      </div>

      <div className="grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-4">
        <label>
          <span className="label">First Name</span>
          <input className="input" value={form.first_name} onChange={(e) => update('first_name', e.target.value)} required />
        </label>
        <label>
          <span className="label">Last Name</span>
          <input className="input" value={form.last_name} onChange={(e) => update('last_name', e.target.value)} />
        </label>
        <label>
          <span className="label">Gender</span>
          <select className="input" value={form.gender} onChange={(e) => update('gender', e.target.value)}>
            <option value="">Not specified</option>
            <option value="MALE">Male</option>
            <option value="FEMALE">Female</option>
            <option value="OTHER">Other</option>
          </select>
        </label>
        <label>
          <span className="label">Date of Birth</span>
          <input className="input" type="date" value={form.date_of_birth} onChange={(e) => update('date_of_birth', e.target.value)} />
        </label>
        <label>
          <span className="label">Blood Group</span>
          <input className="input" value={form.blood_group} onChange={(e) => update('blood_group', e.target.value)} placeholder="O+, A+" />
        </label>
        <label>
          <span className="label">PEN No (UDISE+)</span>
          <input className="input" value={form.pen_no} onChange={(e) => update('pen_no', e.target.value)} placeholder="Optional" />
        </label>
        {isEdit ? (
          <label>
            <span className="label">Status</span>
            <select className="input" value={form.status} onChange={(e) => update('status', e.target.value)}>
              <option value="ACTIVE">ACTIVE</option>
              <option value="INACTIVE">INACTIVE</option>
              <option value="LEFT">LEFT</option>
            </select>
          </label>
        ) : null}
        <label className="sm:col-span-2">
          <span className="label">Address</span>
          <input className="input" value={form.address} onChange={(e) => update('address', e.target.value)} placeholder="Door no, street, town/city" />
        </label>
      </div>

      {!isEdit ? (
        <div className="grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-4">
          <label>
            <span className="label">Parent / Guardian Name</span>
            <input className="input" value={form.parent_name} onChange={(e) => update('parent_name', e.target.value)} required />
          </label>
          <label>
            <span className="label">Parent Mobile (10 digits)</span>
            <input
              className="input"
              inputMode="numeric"
              maxLength={10}
              value={form.parent_mobile}
              onChange={(e) => update('parent_mobile', e.target.value.replace(/\D/g, '').slice(0, 10))}
              placeholder="Reused automatically for siblings"
              required
            />
          </label>
          <label>
            <span className="label">Relation</span>
            <select className="input" value={form.relation} onChange={(e) => update('relation', e.target.value)}>
              <option value="FATHER">Father</option>
              <option value="MOTHER">Mother</option>
              <option value="GUARDIAN">Guardian</option>
            </select>
          </label>
          <label>
            <span className="label">Parent Password (Optional)</span>
            <input
              className="input"
              type="password"
              value={form.parent_password}
              onChange={(e) => update('parent_password', e.target.value)}
              placeholder="Blank = DOB (DDMMYYYY) or Parent@123"
            />
          </label>
        </div>
      ) : editingStudent.parents?.length ? (
        <div className="border-t border-slate-100 pt-3 text-sm text-slate-600">
          Linked Parent:{' '}
          {editingStudent.parents.map((p) => `${p.name} (${p.mobile} · ${p.relation})`).join(', ')}
        </div>
      ) : null}

      <div className="flex gap-2">
        <button className="btn-primary" type="submit" disabled={busy}>
          {busy ? 'Saving…' : isEdit ? 'Save changes' : 'Admit student'}
        </button>
        <button className="btn-secondary" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
