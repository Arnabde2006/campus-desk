import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import {
  createAdminEvent,
  listAdminEvents,
  updateAdminEvent,
} from '../lib/api.js';
import { hasAnyPermission, hasPermission } from '../lib/permissions.js';
import { formatIstDateTime, isoToIstInput } from '../lib/time.js';
import { validateEventForm } from '../lib/validation.js';
import usePageTitle from '../lib/usePageTitle.js';
import '../styles/workshops.css';

const EMPTY_FORM = {
  title: '',
  rules: '',
  submissions_open_at: '',
  submissions_close_at: '',
};

const PHASE_BADGE = {
  upcoming: { label: 'Upcoming', tone: 'pending' },
  open: { label: 'Open', tone: 'ok' },
  closed: { label: 'Closed', tone: 'error' },
  published: { label: 'Published', tone: 'ok' },
};

export default function AdminEventsPage() {
  usePageTitle('Admin: Events');
  const { accessToken, profile } = useAuth();
  const canManageEvents = hasPermission(profile, 'manage_events');
  const canJudgeOrPublish = hasAnyPermission(profile, [
    'judge_entries',
    'publish_results',
  ]);
  const [events, setEvents] = useState([]);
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
        const result = await listAdminEvents(accessToken, signal);
        setEvents(Array.isArray(result) ? result : []);
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        setError(err?.message || 'Could not load events.');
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

  function openEdit(eventItem) {
    setEditing(eventItem);
    setForm({
      title: eventItem.title || '',
      rules: eventItem.rules || '',
      submissions_open_at: isoToIstInput(eventItem.submissions_open_at),
      submissions_close_at: isoToIstInput(eventItem.submissions_close_at),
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

  function handleChange(e) {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);

    const datesLocked = Boolean(editing && editing.results_published);
    const result = validateEventForm(form, { datesLocked });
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
        if (result.data.rules !== editing.rules) patch.rules = result.data.rules;
        if (!datesLocked) {
          if (
            new Date(result.data.submissions_open_at).getTime() !==
            new Date(editing.submissions_open_at).getTime()
          ) {
            patch.submissions_open_at = result.data.submissions_open_at;
          }
          if (
            new Date(result.data.submissions_close_at).getTime() !==
            new Date(editing.submissions_close_at).getTime()
          ) {
            patch.submissions_close_at = result.data.submissions_close_at;
          }
        }

        if (Object.keys(patch).length === 0) {
          setSubmitSuccess('No changes to save.');
          setSaving(false);
          return;
        }

        const updated = await updateAdminEvent(accessToken, editing.id, patch);
        setEvents((prev) => prev.map((ev) => (ev.id === updated.id ? updated : ev)));
        setSubmitSuccess('Event updated.');
        setFormOpen(false);
        setEditing(null);
      } else {
        await createAdminEvent(accessToken, result.data);
        await load();
        setSubmitSuccess('Event created.');
        setFormOpen(false);
      }
    } catch (err) {
      setSubmitError(err?.message || 'Could not save event.');
    } finally {
      setSaving(false);
    }
  }

  const datesLocked = Boolean(editing && editing.results_published);

  return (
    <div className="stack">
      <div className="admin-header-row">
        <div>
          <h1 className="page-title">Admin: Events</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Create and edit events, view applicants, judge entries blindly, and
            publish results. All times are in IST.
          </p>
        </div>
        {canManageEvents ? (
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            New event
          </button>
        ) : null}
      </div>

      {submitSuccess ? (
        <div className="banner banner-ok" role="status" style={{ marginBottom: 0 }}>
          {submitSuccess}
        </div>
      ) : null}

      {canManageEvents && formOpen ? (
        <form className="card" onSubmit={handleSubmit} noValidate>
          <div className="card-header">
            <h2 className="card-title">
              {editing ? `Edit: ${editing.title}` : 'Create event'}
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
                <label className="field-label" htmlFor="ev-title">
                  Title
                </label>
                <input
                  id="ev-title"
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
                <label className="field-label" htmlFor="ev-rules">
                  Rules
                </label>
                <textarea
                  id="ev-rules"
                  name="rules"
                  className={`textarea${fieldErrors.rules ? ' input-error' : ''}`}
                  value={form.rules}
                  onChange={handleChange}
                  disabled={saving}
                />
                {fieldErrors.rules ? (
                  <span className="field-error">{fieldErrors.rules}</span>
                ) : null}
              </div>

              <div className="field-grid-2">
                <div className="field">
                  <label className="field-label" htmlFor="ev-open">
                    Submissions open (IST)
                  </label>
                  <input
                    id="ev-open"
                    name="submissions_open_at"
                    type="datetime-local"
                    className={`input mono${fieldErrors.submissions_open_at ? ' input-error' : ''}`}
                    value={form.submissions_open_at}
                    onChange={handleChange}
                    disabled={saving || datesLocked}
                    required
                  />
                  {fieldErrors.submissions_open_at ? (
                    <span className="field-error">
                      {fieldErrors.submissions_open_at}
                    </span>
                  ) : null}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="ev-close">
                    Submissions close (IST)
                  </label>
                  <input
                    id="ev-close"
                    name="submissions_close_at"
                    type="datetime-local"
                    className={`input mono${fieldErrors.submissions_close_at ? ' input-error' : ''}`}
                    value={form.submissions_close_at}
                    onChange={handleChange}
                    disabled={saving || datesLocked}
                    required
                  />
                  {fieldErrors.submissions_close_at ? (
                    <span className="field-error">
                      {fieldErrors.submissions_close_at}
                    </span>
                  ) : null}
                </div>
              </div>
              {datesLocked ? (
                <span className="field-hint">
                  Dates are locked because results have been published.
                </span>
              ) : null}
            </div>
          </div>

          <div className="card-footer">
            <div className="btn-row">
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving
                  ? 'Saving...'
                  : editing
                    ? 'Save changes'
                    : 'Create event'}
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
            <h2 className="card-title">Events</h2>
            <span className="status-badge status-pending">
              Loading
            </span>
          </div>
          <div className="card-body">
            <p>Loading events.</p>
          </div>
        </section>
      ) : error ? (
        <section className="card" role="alert">
          <div className="card-header">
            <h2 className="card-title">Could not load events</h2>
            <span className="status-badge status-error">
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
      ) : events.length === 0 ? (
        <section className="card">
          <div className="card-body">
            <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
              No events created yet. Use &quot;New event&quot; to add one.
            </p>
          </div>
        </section>
      ) : (
        <>
          <div className="responsive-cards">
            {events.map((eventItem) => {
              const phaseMeta = PHASE_BADGE[eventItem.phase] || {
                label: eventItem.phase,
                tone: 'pending',
              };
              return (
                <article key={eventItem.id} className="card">
                  <div className="card-header">
                    <h2 className="card-title">{eventItem.title}</h2>
                    <span className={`status-badge status-${phaseMeta.tone}`}>
                      {phaseMeta.label}
                    </span>
                  </div>
                  <div className="card-body">
                    <div className="cell-sub mono" style={{ marginTop: 0 }}>
                      <div>
                        Open: {formatIstDateTime(eventItem.submissions_open_at)}
                      </div>
                      <div>
                        Close: {formatIstDateTime(eventItem.submissions_close_at)}
                      </div>
                      <div style={{ marginTop: '6px' }}>
                        Applicants: {eventItem.applicant_count} · Entries:{' '}
                        {eventItem.submission_count} (Unscored:{' '}
                        {eventItem.unscored_count})
                      </div>
                    </div>
                  </div>
                  <div className="card-footer">
                    <div className="btn-row">
                      {canManageEvents ? (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => openEdit(eventItem)}
                        >
                          Edit
                        </button>
                      ) : null}
                      {canManageEvents ? (
                        <Link
                          to={`/admin/events/${eventItem.id}/applicants`}
                          className="btn btn-sm"
                        >
                          Applicants
                        </Link>
                      ) : null}
                      {canJudgeOrPublish ? (
                        <Link
                          to={`/admin/events/${eventItem.id}/judging`}
                          className="btn btn-sm"
                        >
                          Judging
                        </Link>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="table-wrap responsive-table">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Window (IST)</th>
                  <th>Status</th>
                  <th>Counts</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {events.map((eventItem) => {
                  const phaseMeta = PHASE_BADGE[eventItem.phase] || {
                    label: eventItem.phase,
                    tone: 'pending',
                  };
                  return (
                    <tr key={eventItem.id}>
                      <td className="cell-title">{eventItem.title}</td>
                      <td className="mono">
                        <div>Open: {formatIstDateTime(eventItem.submissions_open_at)}</div>
                        <div className="cell-sub">
                          Close: {formatIstDateTime(eventItem.submissions_close_at)}
                        </div>
                      </td>
                      <td>
                        <span className={`status-badge status-${phaseMeta.tone}`}>
                          {phaseMeta.label}
                        </span>
                      </td>
                      <td className="mono">
                        <div>Applicants: {eventItem.applicant_count}</div>
                        <div className="cell-sub">
                          Entries: {eventItem.submission_count} (Unscored:{' '}
                          {eventItem.unscored_count})
                        </div>
                      </td>
                      <td>
                        <div className="btn-row">
                          {canManageEvents ? (
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => openEdit(eventItem)}
                            >
                              Edit
                            </button>
                          ) : null}
                          {canManageEvents ? (
                            <Link
                              to={`/admin/events/${eventItem.id}/applicants`}
                              className="btn btn-sm"
                            >
                              Applicants
                            </Link>
                          ) : null}
                          {canJudgeOrPublish ? (
                            <Link
                              to={`/admin/events/${eventItem.id}/judging`}
                              className="btn btn-sm"
                            >
                              Judging
                            </Link>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
