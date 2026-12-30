import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import {
  createAdminNotice,
  deleteAdminNotice,
  listAdminNotices,
  updateAdminNotice,
} from '../lib/api.js';
import {
  formatDateOnly,
  formatIstDateTime,
  isoToIstInput,
  istInputToIso,
} from '../lib/time.js';
import usePageTitle from '../lib/usePageTitle.js';
import '../styles/workshops.css';

const EMPTY_FORM = {
  title: '',
  body: '',
  event_date: '',
  show_until: '',
};

function validateNoticeForm(form, { isEditing }) {
  const errors = {};
  const title = String(form.title || '').trim();
  const body = String(form.body || '').trim();
  const eventDate = String(form.event_date || '').trim();
  const showUntilIso = istInputToIso(form.show_until);

  if (title.length < 1 || title.length > 100) {
    errors.title = 'Title must be between 1 and 100 characters.';
  }
  if (body.length < 1 || body.length > 500) {
    errors.body = 'Body must be between 1 and 500 characters.';
  }
  if (eventDate && !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
    errors.event_date = 'Enter a valid date.';
  }
  if (!showUntilIso) {
    errors.show_until = 'Enter a valid date and time in IST.';
  } else if (!isEditing && new Date(showUntilIso).getTime() <= Date.now()) {
    errors.show_until = 'Show until time must be in the future.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: {
      title,
      body,
      event_date: eventDate || null,
      show_until: showUntilIso,
    },
  };
}

export default function AdminNoticesPage() {
  usePageTitle('Admin: Notices');
  const { accessToken } = useAuth();

  const [notices, setNotices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState(null);
  const [actionNotice, setActionNotice] = useState(null);
  const [saving, setSaving] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const load = useCallback(
    async (signal) => {
      if (!accessToken) return;
      setLoading(true);
      setError(null);
      try {
        const result = await listAdminNotices(accessToken, signal);
        setNotices(Array.isArray(result) ? result : []);
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        setError(err?.message || 'Could not load notices.');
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
    setActionNotice(null);
    setFormOpen(true);
  }

  function openEdit(notice) {
    setEditing(notice);
    setForm({
      title: notice.title || '',
      body: notice.body || '',
      event_date: notice.event_date || '',
      show_until: isoToIstInput(notice.show_until),
    });
    setFieldErrors({});
    setSubmitError(null);
    setActionNotice(null);
    setConfirmDeleteId(null);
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
    setActionNotice(null);

    const result = validateNoticeForm(form, { isEditing: Boolean(editing) });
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
        if (result.data.body !== editing.body) patch.body = result.data.body;
        if (result.data.event_date !== (editing.event_date || null)) {
          patch.event_date = result.data.event_date;
        }
        if (
          new Date(result.data.show_until).getTime() !==
          new Date(editing.show_until).getTime()
        ) {
          patch.show_until = result.data.show_until;
        }

        if (Object.keys(patch).length === 0) {
          setActionNotice({ tone: 'ok', message: 'No changes to save.' });
          setSaving(false);
          return;
        }

        const updated = await updateAdminNotice(accessToken, editing.id, patch);
        setNotices((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        );
        setActionNotice({ tone: 'ok', message: 'Notice updated.' });
        setFormOpen(false);
        setEditing(null);
      } else {
        const created = await createAdminNotice(accessToken, result.data);
        setNotices((prev) => [created, ...prev]);
        setActionNotice({ tone: 'ok', message: 'Notice published.' });
        setFormOpen(false);
        setForm(EMPTY_FORM);
      }
    } catch (err) {
      const message = err?.message || 'Could not save notice.';
      setSubmitError(message);
      if (err?.code === 'invalid_show_until') {
        setFieldErrors({ show_until: message });
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(noticeId) {
    setDeletingId(noticeId);
    setActionNotice(null);
    try {
      await deleteAdminNotice(accessToken, noticeId);
      setNotices((prev) => prev.filter((item) => item.id !== noticeId));
      setConfirmDeleteId(null);
      if (editing && editing.id === noticeId) {
        closeForm();
      }
      setActionNotice({ tone: 'ok', message: 'Notice deleted.' });
    } catch (err) {
      setConfirmDeleteId(null);
      setActionNotice({
        tone: 'error',
        message: err?.message || 'Could not delete notice.',
      });
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="stack">
      <div className="admin-header-row">
        <div>
          <h1 className="page-title">Admin: Notices</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Post announcements for students and coordinators. The newest 3 active
            notices appear on the home page. Times are in IST.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={openCreate}>
          New notice
        </button>
      </div>

      {actionNotice ? (
        <div
          className={`banner banner-${actionNotice.tone}`}
          role="status"
          style={{ marginBottom: 0 }}
        >
          {actionNotice.message}
        </div>
      ) : null}

      {formOpen ? (
        <form className="card" onSubmit={handleSubmit} noValidate>
          <div className="card-header">
            <h2 className="card-title">
              {editing ? `Edit: ${editing.title}` : 'Create notice'}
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
                <label className="field-label" htmlFor="notice-title">
                  Title
                </label>
                <input
                  id="notice-title"
                  name="title"
                  type="text"
                  maxLength={100}
                  aria-invalid={fieldErrors.title ? true : undefined}
                  aria-describedby={fieldErrors.title ? 'notice-title-error' : undefined}
                  className={`input${fieldErrors.title ? ' input-error' : ''}`}
                  value={form.title}
                  onChange={handleChange}
                  disabled={saving}
                  required
                />
                <span className="field-hint mono">
                  {form.title.length}/100 characters
                </span>
                {fieldErrors.title ? (
                  <span id="notice-title-error" className="field-error" role="alert">
                    {fieldErrors.title}
                  </span>
                ) : null}
              </div>

              <div className="field">
                <label className="field-label" htmlFor="notice-body">
                  Body
                </label>
                <textarea
                  id="notice-body"
                  name="body"
                  maxLength={500}
                  aria-invalid={fieldErrors.body ? true : undefined}
                  aria-describedby={fieldErrors.body ? 'notice-body-error' : undefined}
                  className={`textarea${fieldErrors.body ? ' input-error' : ''}`}
                  value={form.body}
                  onChange={handleChange}
                  disabled={saving}
                  required
                />
                <span className="field-hint mono">
                  {form.body.length}/500 characters (shown as plain text)
                </span>
                {fieldErrors.body ? (
                  <span id="notice-body-error" className="field-error" role="alert">
                    {fieldErrors.body}
                  </span>
                ) : null}
              </div>

              <div className="field-grid-2">
                <div className="field">
                  <label className="field-label" htmlFor="notice-event-date">
                    Event date (optional)
                  </label>
                  <input
                    id="notice-event-date"
                    name="event_date"
                    type="date"
                    aria-invalid={fieldErrors.event_date ? true : undefined}
                    aria-describedby={fieldErrors.event_date ? 'notice-event-date-error' : undefined}
                    className={`input mono${fieldErrors.event_date ? ' input-error' : ''}`}
                    value={form.event_date}
                    onChange={handleChange}
                    disabled={saving}
                  />
                  {fieldErrors.event_date ? (
                    <span id="notice-event-date-error" className="field-error" role="alert">
                      {fieldErrors.event_date}
                    </span>
                  ) : null}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="notice-show-until">
                    Show until (IST)
                  </label>
                  <input
                    id="notice-show-until"
                    name="show_until"
                    type="datetime-local"
                    aria-invalid={fieldErrors.show_until ? true : undefined}
                    aria-describedby={fieldErrors.show_until ? 'notice-show-until-error' : undefined}
                    className={`input mono${fieldErrors.show_until ? ' input-error' : ''}`}
                    value={form.show_until}
                    onChange={handleChange}
                    disabled={saving}
                    required
                  />
                  <span className="field-hint">
                    {editing
                      ? 'Set a past time to expire and hide this notice.'
                      : 'Must be in the future.'}
                  </span>
                  {fieldErrors.show_until ? (
                    <span id="notice-show-until-error" className="field-error" role="alert">
                      {fieldErrors.show_until}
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
                    : 'Publish notice'}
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
            <h2 className="card-title">Notices</h2>
            <span className="status-badge status-pending">Loading</span>
          </div>
          <div className="card-body">
            <p style={{ margin: 0 }}>Loading notices.</p>
          </div>
        </section>
      ) : error ? (
        <section className="card" role="alert">
          <div className="card-header">
            <h2 className="card-title">Could not load notices</h2>
            <span className="status-badge status-error">Error</span>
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
      ) : notices.length === 0 ? (
        <section className="card">
          <div className="card-body">
            <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
              No notices yet. Use “New notice” to post one.
            </p>
          </div>
        </section>
      ) : (
        <div className="stack">
          {notices.map((notice) => (
            <article key={notice.id} className="card">
              <div className="card-header">
                <h2 className="card-title">{notice.title}</h2>
                <span
                  className={`status-badge ${
                    notice.is_active ? 'status-ok' : 'status-error'
                  }`}
                >
                  {notice.is_active ? 'Active' : 'Expired'}
                </span>
              </div>
              <div className="card-body">
                <p
                  style={{
                    margin: '0 0 12px',
                    fontSize: '14px',
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'break-word',
                  }}
                >
                  {notice.body}
                </p>
                <div className="ticket-meta mono">
                  {notice.event_date ? (
                    <span>Event date: {formatDateOnly(notice.event_date)}</span>
                  ) : null}
                  <span>Show until: {formatIstDateTime(notice.show_until)}</span>
                  <span>Posted: {formatIstDateTime(notice.created_at)}</span>
                </div>
              </div>
              <div className="card-footer">
                {confirmDeleteId === notice.id ? (
                  <div className="btn-row" role="group" aria-label="Confirm delete">
                    <span style={{ fontSize: '13px', color: 'var(--ink)' }}>
                      Delete this notice?
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={deletingId === notice.id}
                      onClick={() => handleDelete(notice.id)}
                    >
                      {deletingId === notice.id ? 'Deleting...' : 'Confirm delete'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={deletingId === notice.id}
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <div className="btn-row">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => openEdit(notice)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setActionNotice(null);
                        setConfirmDeleteId(notice.id);
                      }}
                    >
                      Delete
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
