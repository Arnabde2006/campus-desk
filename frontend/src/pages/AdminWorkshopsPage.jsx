import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import SeatProgressBar from '../components/SeatProgressBar.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  createAdminWorkshop,
  listAdminWorkshops,
  updateAdminWorkshop,
} from '../lib/api.js';
import { hasPermission } from '../lib/permissions.js';
import { formatIstDateTime, isoToIstInput } from '../lib/time.js';
import { validateWorkshopForm } from '../lib/validation.js';
import '../styles/workshops.css';

const EMPTY_FORM = {
  title: '',
  description: '',
  venue: '',
  starts_at: '',
  booking_closes_at: '',
  seats_total: '',
  approval_mode: 'auto',
};

export default function AdminWorkshopsPage() {
  const { accessToken, profile } = useAuth();
  const canManageWorkshops = hasPermission(profile, 'manage_workshops');
  const canManageBookings = hasPermission(profile, 'manage_bookings');
  const [workshops, setWorkshops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [editing, setEditing] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState(null);
  const [submitSuccess, setSubmitSuccess] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(
    async (signal) => {
      if (!accessToken) return;
      setLoading(true);
      setError(null);
      try {
        const result = await listAdminWorkshops(accessToken, signal);
        setWorkshops(Array.isArray(result) ? result : []);
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        setError(err?.message || 'Could not load workshops.');
      } finally {
        if (!signal || !signal.aborted) {
          setLoading(false);
        }
      }
    },
    [accessToken]
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setSubmitError(null);
    setSubmitSuccess(null);
    setFormOpen(true);
  }

  function openEdit(workshop) {
    setEditing(workshop);
    setForm({
      title: workshop.title || '',
      description: workshop.description || '',
      venue: workshop.venue || '',
      starts_at: isoToIstInput(workshop.starts_at),
      booking_closes_at: isoToIstInput(workshop.booking_closes_at),
      seats_total: String(workshop.seats_total),
      approval_mode: workshop.approval_mode || 'auto',
    });
    setFieldErrors({});
    setSubmitError(null);
    setSubmitSuccess(null);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditing(null);
    setFieldErrors({});
    setSubmitError(null);
  }

  function handleChange(event) {
    const { name, value } = event.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);

    const minSeats = editing ? Math.max(editing.seats_taken, 1) : 1;
    const approvalLocked = Boolean(editing && editing.total_bookings > 0);
    const result = validateWorkshopForm(form, {
      minSeats,
      approvalLocked,
      currentApprovalMode: editing ? editing.approval_mode : null,
    });

    if (!result.valid) {
      setFieldErrors(result.errors);
      return;
    }

    setFieldErrors({});
    setSaving(true);

    try {
      if (editing) {
        const patch = {};
        if (result.data.title !== editing.title) patch.title = result.data.title;
        if (result.data.description !== editing.description) {
          patch.description = result.data.description;
        }
        if (result.data.venue !== editing.venue) patch.venue = result.data.venue;
        if (
          new Date(result.data.starts_at).getTime() !==
          new Date(editing.starts_at).getTime()
        ) {
          patch.starts_at = result.data.starts_at;
        }
        if (
          new Date(result.data.booking_closes_at).getTime() !==
          new Date(editing.booking_closes_at).getTime()
        ) {
          patch.booking_closes_at = result.data.booking_closes_at;
        }
        if (result.data.seats_total !== editing.seats_total) {
          patch.seats_total = result.data.seats_total;
        }
        if (result.data.approval_mode !== editing.approval_mode) {
          patch.approval_mode = result.data.approval_mode;
        }

        if (Object.keys(patch).length === 0) {
          setSubmitSuccess('No changes to save.');
          setSaving(false);
          return;
        }

        const updated = await updateAdminWorkshop(accessToken, editing.id, patch);
        setWorkshops((prev) =>
          prev.map((w) => (w.id === updated.id ? updated : w))
        );
        setSubmitSuccess('Workshop updated.');
        setFormOpen(false);
        setEditing(null);
      } else {
        await createAdminWorkshop(accessToken, result.data);
        await load();
        setSubmitSuccess('Workshop created.');
        setFormOpen(false);
      }
    } catch (err) {
      const message = err?.message || 'Could not save workshop.';
      setSubmitError(message);
      if (err?.code === 'seats_below_taken') {
        setFieldErrors({ seats_total: message });
      } else if (err?.code === 'approval_mode_locked') {
        setFieldErrors({ approval_mode: message });
      } else if (err?.code === 'invalid_booking_window') {
        setFieldErrors({ booking_closes_at: message });
      }
    } finally {
      setSaving(false);
    }
  }

  const approvalLocked = Boolean(editing && editing.total_bookings > 0);

  return (
    <div className="stack">
      <div className="admin-header-row">
        <div>
          <h1 className="page-title">Admin: Workshops</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Create and edit workshops, track seat usage, and inspect bookings.
            All times are entered and shown in IST.
          </p>
        </div>
        {canManageWorkshops ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={openCreate}
          >
            New workshop
          </button>
        ) : null}
      </div>

      {submitSuccess ? (
        <div className="banner banner-ok" role="status" style={{ marginBottom: 0 }}>
          {submitSuccess}
        </div>
      ) : null}

      {canManageWorkshops && formOpen ? (
        <form className="card" onSubmit={handleSubmit} noValidate>
          <div className="card-header">
            <h2 className="card-title">
              {editing ? `Edit: ${editing.title}` : 'Create workshop'}
            </h2>
            <button
              type="button"
              className="btn btn-sm"
              onClick={closeForm}
              disabled={saving}
            >
              Cancel
            </button>
          </div>

          <div className="card-body">
            {submitError ? (
              <div className="banner banner-error" role="alert">
                {submitError}
              </div>
            ) : null}

            <div className="field-list">
              <div className="field">
                <label className="field-label" htmlFor="ws-title">
                  Title
                </label>
                <input
                  id="ws-title"
                  name="title"
                  type="text"
                  className={`input${fieldErrors.title ? ' input-error' : ''}`}
                  value={form.title}
                  onChange={handleChange}
                  disabled={saving}
                  required
                />
                {fieldErrors.title ? (
                  <span className="field-error">{fieldErrors.title}</span>
                ) : null}
              </div>

              <div className="field">
                <label className="field-label" htmlFor="ws-venue">
                  Venue
                </label>
                <input
                  id="ws-venue"
                  name="venue"
                  type="text"
                  className={`input${fieldErrors.venue ? ' input-error' : ''}`}
                  value={form.venue}
                  onChange={handleChange}
                  disabled={saving}
                  required
                />
                {fieldErrors.venue ? (
                  <span className="field-error">{fieldErrors.venue}</span>
                ) : null}
              </div>

              <div className="field">
                <label className="field-label" htmlFor="ws-description">
                  Description
                </label>
                <textarea
                  id="ws-description"
                  name="description"
                  className={`textarea${fieldErrors.description ? ' input-error' : ''}`}
                  value={form.description}
                  onChange={handleChange}
                  disabled={saving}
                />
                {fieldErrors.description ? (
                  <span className="field-error">{fieldErrors.description}</span>
                ) : null}
              </div>

              <div className="field-grid-2">
                <div className="field">
                  <label className="field-label" htmlFor="ws-starts-at">
                    Starts at (IST)
                  </label>
                  <input
                    id="ws-starts-at"
                    name="starts_at"
                    type="datetime-local"
                    className={`input mono${fieldErrors.starts_at ? ' input-error' : ''}`}
                    value={form.starts_at}
                    onChange={handleChange}
                    disabled={saving}
                    required
                  />
                  {fieldErrors.starts_at ? (
                    <span className="field-error">{fieldErrors.starts_at}</span>
                  ) : null}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="ws-closes-at">
                    Booking closes at (IST)
                  </label>
                  <input
                    id="ws-closes-at"
                    name="booking_closes_at"
                    type="datetime-local"
                    className={`input mono${fieldErrors.booking_closes_at ? ' input-error' : ''}`}
                    value={form.booking_closes_at}
                    onChange={handleChange}
                    disabled={saving}
                    required
                  />
                  {fieldErrors.booking_closes_at ? (
                    <span className="field-error">
                      {fieldErrors.booking_closes_at}
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="field-grid-2">
                <div className="field">
                  <label className="field-label" htmlFor="ws-seats-total">
                    Total seats
                  </label>
                  <input
                    id="ws-seats-total"
                    name="seats_total"
                    type="number"
                    min={editing ? Math.max(editing.seats_taken, 1) : 1}
                    step={1}
                    className={`input mono${fieldErrors.seats_total ? ' input-error' : ''}`}
                    value={form.seats_total}
                    onChange={handleChange}
                    disabled={saving}
                    required
                  />
                  {editing ? (
                    <span className="field-hint">
                      Seats already taken: {editing.seats_taken}
                    </span>
                  ) : null}
                  {fieldErrors.seats_total ? (
                    <span className="field-error">{fieldErrors.seats_total}</span>
                  ) : null}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="ws-approval-mode">
                    Approval mode
                  </label>
                  <select
                    id="ws-approval-mode"
                    name="approval_mode"
                    className={`select${fieldErrors.approval_mode ? ' input-error' : ''}`}
                    value={form.approval_mode}
                    onChange={handleChange}
                    disabled={saving || approvalLocked}
                  >
                    <option value="auto">Auto</option>
                    <option value="manual">Manual</option>
                  </select>
                  {approvalLocked ? (
                    <span className="field-hint">
                      Locked because this workshop already has bookings.
                    </span>
                  ) : null}
                  {fieldErrors.approval_mode ? (
                    <span className="field-error">
                      {fieldErrors.approval_mode}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          </div>

          <div className="card-footer">
            <div className="btn-row">
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving
                  ? 'Saving...'
                  : editing
                    ? 'Save changes'
                    : 'Create workshop'}
              </button>
              <button
                type="button"
                className="btn"
                onClick={closeForm}
                disabled={saving}
              >
                Cancel
              </button>
            </div>
          </div>
        </form>
      ) : null}

      {loading ? (
        <section className="card" aria-live="polite">
          <div className="card-header">
            <h2 className="card-title">Workshops</h2>
            <span className="status-badge status-pending">
              <span className="status-dot" aria-hidden="true" />
              Loading
            </span>
          </div>
          <div className="card-body">
            <p>Loading workshops.</p>
          </div>
        </section>
      ) : error ? (
        <section className="card" role="alert">
          <div className="card-header">
            <h2 className="card-title">Could not load workshops</h2>
            <span className="status-badge status-error">
              <span className="status-dot" aria-hidden="true" />
              Error
            </span>
          </div>
          <div className="card-body">
            <p>{error}</p>
          </div>
          <div className="card-footer">
            <button type="button" className="btn btn-primary" onClick={() => load()}>
              Retry
            </button>
          </div>
        </section>
      ) : workshops.length === 0 ? (
        <section className="card">
          <div className="card-body">
            <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
              No workshops created yet. Use &quot;New workshop&quot; to add one.
            </p>
          </div>
        </section>
      ) : (
        <>
          <div className="admin-workshop-cards">
            {workshops.map((workshop) => (
              <article key={workshop.id} className="card">
                <div className="card-header">
                  <div>
                    <h2 className="card-title">{workshop.title}</h2>
                    <div className="cell-sub">{workshop.venue}</div>
                  </div>
                  <span className="tag-plain">{workshop.approval_mode}</span>
                </div>
                <div className="card-body">
                  <div className="cell-sub mono" style={{ marginTop: 0, marginBottom: '10px' }}>
                    <div>Starts {formatIstDateTime(workshop.starts_at)}</div>
                    <div>Closes {formatIstDateTime(workshop.booking_closes_at)}</div>
                  </div>
                  <SeatProgressBar
                    taken={workshop.seats_taken}
                    total={workshop.seats_total}
                  />
                  <div className="cell-sub mono" style={{ marginTop: '10px' }}>
                    Pending: {workshop.pending_count} · Waitlisted:{' '}
                    {workshop.waitlisted_count}
                  </div>
                </div>
                <div className="card-footer">
                  <div className="btn-row" style={{ width: '100%' }}>
                    {canManageBookings ? (
                      <Link
                        to={`/admin/workshops/${workshop.id}/scan`}
                        className="btn btn-primary"
                        style={{ flex: '1 1 140px' }}
                      >
                        Scan passes
                      </Link>
                    ) : null}
                    {canManageBookings ? (
                      <Link
                        to={`/admin/workshops/${workshop.id}/bookings`}
                        className="btn"
                      >
                        Bookings
                      </Link>
                    ) : null}
                    {canManageWorkshops ? (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => openEdit(workshop)}
                      >
                        Edit
                      </button>
                    ) : null}
                  </div>
                </div>
              </article>
            ))}
          </div>

          <div className="table-wrap admin-workshop-table">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Workshop</th>
                  <th>Schedule (IST)</th>
                  <th>Mode</th>
                  <th>Seats</th>
                  <th>Queue</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {workshops.map((workshop) => (
                  <tr key={workshop.id}>
                    <td>
                      <div className="cell-title">{workshop.title}</div>
                      <div className="cell-sub">{workshop.venue}</div>
                    </td>
                    <td className="mono">
                      <div>{formatIstDateTime(workshop.starts_at)}</div>
                      <div className="cell-sub">
                        Closes {formatIstDateTime(workshop.booking_closes_at)}
                      </div>
                    </td>
                    <td>
                      <span className="tag-plain">{workshop.approval_mode}</span>
                    </td>
                    <td style={{ minWidth: '150px' }}>
                      <SeatProgressBar
                        taken={workshop.seats_taken}
                        total={workshop.seats_total}
                      />
                    </td>
                    <td className="mono">
                      <div>Pending: {workshop.pending_count}</div>
                      <div className="cell-sub">
                        Waitlisted: {workshop.waitlisted_count}
                      </div>
                    </td>
                    <td>
                      <div className="btn-row">
                        {canManageWorkshops ? (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => openEdit(workshop)}
                          >
                            Edit
                          </button>
                        ) : null}
                        {canManageBookings ? (
                          <Link
                            to={`/admin/workshops/${workshop.id}/bookings`}
                            className="btn btn-sm"
                          >
                            Bookings
                          </Link>
                        ) : null}
                        {canManageBookings ? (
                          <Link
                            to={`/admin/workshops/${workshop.id}/scan`}
                            className="btn btn-sm btn-primary"
                          >
                            Scan passes
                          </Link>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
