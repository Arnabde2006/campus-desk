import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import FilePreviewDialog from '../components/FilePreviewDialog.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  applyToEvent,
  finalizeSubmission,
  getEvent,
  getEventResults,
  getOwnSubmissionFileUrl,
  requestSubmissionUploadUrl,
  uploadFileToSignedUrl,
} from '../lib/api.js';
import { formatIstDateTime } from '../lib/time.js';
import { validateSubmissionFile } from '../lib/validation.js';
import '../styles/workshops.css';

const PHASE_BADGE = {
  upcoming: { label: 'Upcoming', tone: 'pending' },
  open: { label: 'Submissions open', tone: 'ok' },
  closed: { label: 'Closed', tone: 'error' },
  published: { label: 'Results published', tone: 'ok' },
};

export default function EventDetailPage() {
  const { eventId } = useParams();
  const { accessToken } = useAuth();

  const [eventData, setEventData] = useState(null);
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [notice, setNotice] = useState(null);
  const [applying, setApplying] = useState(false);

  const [selectedFile, setSelectedFile] = useState(null);
  const [caption, setCaption] = useState('');
  const [uploadStage, setUploadStage] = useState('');
  const [fileError, setFileError] = useState(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  const load = useCallback(
    async (signal) => {
      if (!accessToken || !eventId) return;
      setLoading(true);
      setError(null);
      try {
        const detail = await getEvent(accessToken, eventId, signal);
        setEventData(detail);
        setCaption(detail.submission?.caption || '');
        if (detail.results_published) {
          const res = await getEventResults(accessToken, eventId, signal);
          setResults(res);
        } else {
          setResults(null);
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        setError(err?.message || 'Could not load event.');
      } finally {
        if (!signal || !signal.aborted) {
          setLoading(false);
        }
      }
    },
    [accessToken, eventId]
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function handleApply() {
    if (!eventData) return;
    setApplying(true);
    setNotice(null);
    try {
      await applyToEvent(accessToken, eventData.id);
      setNotice({ tone: 'ok', message: 'Application submitted.' });
      await load();
    } catch (err) {
      setNotice({
        tone: 'error',
        message: err?.message || 'Could not apply to this event.',
      });
      await load();
    } finally {
      setApplying(false);
    }
  }

  function handleFileChange(e) {
    const file = e.target.files?.[0] || null;
    setSelectedFile(file);
    setFileError(file ? validateSubmissionFile(file) : null);
  }

  async function handleUploadSubmit(e) {
    e.preventDefault();
    if (!eventData) return;
    setNotice(null);

    const validationErr = validateSubmissionFile(selectedFile);
    if (validationErr) {
      setFileError(validationErr);
      return;
    }

    const trimmedCaption = caption.trim();
    if (trimmedCaption.length > 500) {
      setNotice({
        tone: 'error',
        message: 'Caption cannot exceed 500 characters.',
      });
      return;
    }

    setFileError(null);
    try {
      setUploadStage('Preparing upload...');
      const uploadTicket = await requestSubmissionUploadUrl(
        accessToken,
        eventData.id,
        {
          content_type: selectedFile.type,
          file_size: selectedFile.size,
        }
      );

      setUploadStage('Uploading file...');
      await uploadFileToSignedUrl(uploadTicket.signed_url, selectedFile);

      setUploadStage('Saving entry...');
      await finalizeSubmission(accessToken, eventData.id, {
        file_path: uploadTicket.path,
        caption: trimmedCaption,
      });

      setSelectedFile(null);
      setNotice({
        tone: 'ok',
        message: eventData.submission
          ? 'Entry replaced successfully.'
          : 'Entry submitted successfully.',
      });
      await load();
    } catch (err) {
      setNotice({
        tone: 'error',
        message: err?.message || 'Could not upload your entry.',
      });
    } finally {
      setUploadStage('');
    }
  }

  function handleViewOwnFile() {
    if (!eventData?.submission) return;
    setNotice(null);
    setPreviewOpen(true);
  }

  if (loading) {
    return (
      <section className="card" aria-live="polite">
        <div className="card-header">
          <h1 className="card-title">Loading event</h1>
          <span className="status-badge status-pending">
            <span className="status-dot" aria-hidden="true" />
            Loading
          </span>
        </div>
        <div className="card-body">
          <p>Fetching event rules and submission status.</p>
        </div>
      </section>
    );
  }

  if (error || !eventData) {
    return (
      <div>
        <Link to="/events" className="back-link">
          Back to events
        </Link>
        <section className="card" role="alert">
          <div className="card-header">
            <h1 className="card-title">Event unavailable</h1>
            <span className="status-badge status-error">
              <span className="status-dot" aria-hidden="true" />
              Error
            </span>
          </div>
          <div className="card-body">
            <p>{error || 'Event not found.'}</p>
          </div>
          <div className="card-footer">
            <button type="button" className="btn btn-primary" onClick={() => load()}>
              Retry
            </button>
          </div>
        </section>
      </div>
    );
  }

  const phaseMeta = PHASE_BADGE[eventData.phase] || {
    label: eventData.phase,
    tone: 'pending',
  };
  const uploading = Boolean(uploadStage);

  return (
    <div className="stack">
      <div>
        <Link to="/events" className="back-link">
          Back to events
        </Link>
        <h1 className="page-title">{eventData.title}</h1>
        <div className="ticket-badges" style={{ marginBottom: '16px' }}>
          <span className={`status-badge status-${phaseMeta.tone}`}>
            <span className="status-dot" aria-hidden="true" />
            {phaseMeta.label}
          </span>
          {eventData.submission ? (
            <span className="tag-plain">Entry submitted</span>
          ) : eventData.application ? (
            <span className="tag-plain">Applied</span>
          ) : null}
        </div>

        {notice ? (
          <div className={`banner banner-${notice.tone}`} role="status">
            {notice.message}
          </div>
        ) : null}

        <article className="card">
          <div className="card-header">
            <h2 className="card-title">Event details</h2>
          </div>
          <div className="card-body">
            {eventData.rules ? (
              <p className="workshop-description" style={{ marginBottom: '18px' }}>
                {eventData.rules}
              </p>
            ) : null}

            <dl className="kv-grid">
              <div className="kv-row">
                <dt className="kv-label">Submissions open (IST)</dt>
                <dd className="kv-value mono">
                  {formatIstDateTime(eventData.submissions_open_at)}
                </dd>
              </div>
              <div className="kv-row">
                <dt className="kv-label">Submissions close (IST)</dt>
                <dd className="kv-value mono">
                  {formatIstDateTime(eventData.submissions_close_at)}
                </dd>
              </div>
              {eventData.application ? (
                <div className="kv-row">
                  <dt className="kv-label">Applied (IST)</dt>
                  <dd className="kv-value mono">
                    {formatIstDateTime(eventData.application.created_at)}
                  </dd>
                </div>
              ) : null}
              {eventData.submission ? (
                <div className="kv-row">
                  <dt className="kv-label">Last submitted (IST)</dt>
                  <dd className="kv-value mono">
                    {formatIstDateTime(eventData.submission.updated_at)}
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>

          {eventData.can_apply ? (
            <div className="card-footer">
              <button
                type="button"
                className="btn btn-primary"
                disabled={applying}
                onClick={handleApply}
              >
                {applying ? 'Applying...' : 'Apply to event'}
              </button>
            </div>
          ) : null}
        </article>
      </div>

      {eventData.submission ? (
        <section className="card" aria-label="Submission receipt">
          <div className="card-header">
            <h2 className="card-title">Submitted</h2>
            <span className="status-badge status-ok">
              <span className="status-dot" aria-hidden="true" />
              Received
            </span>
          </div>
          <div className="card-body">
            <dl className="kv-grid">
              <div className="kv-row">
                <dt className="kv-label">Submitted at (IST)</dt>
                <dd className="kv-value mono">
                  {formatIstDateTime(eventData.submission.updated_at)}
                </dd>
              </div>
              <div className="kv-row">
                <dt className="kv-label">Caption</dt>
                <dd className="kv-value">
                  {eventData.submission.caption || (
                    <span style={{ color: 'var(--ink-muted)' }}>No caption</span>
                  )}
                </dd>
              </div>
            </dl>
            <p
              style={{
                margin: '12px 0 0',
                fontSize: '13px',
                color: 'var(--ink-muted)',
              }}
            >
              {eventData.can_submit
                ? `You can replace it until ${formatIstDateTime(eventData.submissions_close_at)}.`
                : 'Submissions are closed.'}
            </p>
          </div>
          <div className="card-footer">
            <button
              type="button"
              className="btn"
              onClick={handleViewOwnFile}
            >
              View submitted file
            </button>
          </div>
        </section>
      ) : null}

      {!eventData.application && eventData.phase !== 'upcoming' ? (
        <div className="banner banner-error" role="status" style={{ marginBottom: 0 }}>
          Applications closed when submissions opened. Only applicants can submit entries.
        </div>
      ) : null}

      {eventData.can_submit ? (
        <form className="card" onSubmit={handleUploadSubmit} noValidate>
          <div className="card-header">
            <h2 className="card-title">
              {eventData.submission ? 'Replace entry' : 'Upload entry'}
            </h2>
          </div>
          <div className="card-body">
            <div className="banner banner-pending" role="note">
              Judging is blind. Do not put your name, email, or roll number in
              the file or caption.
            </div>

            <div className="field-list">
              <div className="field">
                <label className="field-label" htmlFor="entry-file">
                  Entry file (PDF, PNG, JPG, or WebP, max 2 MB)
                </label>
                <input
                  id="entry-file"
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
                  className={`input${fileError ? ' input-error' : ''}`}
                  onChange={handleFileChange}
                  disabled={uploading}
                />
                {fileError ? (
                  <span className="field-error">{fileError}</span>
                ) : null}
              </div>

              <div className="field">
                <label className="field-label" htmlFor="entry-caption">
                  Caption
                </label>
                <textarea
                  id="entry-caption"
                  className="textarea"
                  maxLength={500}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  disabled={uploading}
                  placeholder="Describe your entry without identifying details."
                />
                <span className="field-hint mono">{caption.length}/500</span>
              </div>
            </div>
          </div>

          <div className="card-footer">
            <button type="submit" className="btn btn-primary" disabled={uploading}>
              {uploading
                ? uploadStage
                : eventData.submission
                  ? 'Replace submission'
                  : 'Submit entry'}
            </button>
          </div>
        </form>
      ) : null}

      {eventData.results_published && results ? (
        <section className="card">
          <div className="card-header">
            <h2 className="card-title">Results</h2>
            <span className="status-badge status-ok">
              <span className="status-dot" aria-hidden="true" />
              Published
            </span>
          </div>
          <div className="card-body">
            {results.my_result ? (
              <dl className="kv-grid" style={{ marginBottom: '16px' }}>
                <div className="kv-row">
                  <dt className="kv-label">Your rank</dt>
                  <dd className="kv-value mono">#{results.my_result.rank}</dd>
                </div>
                <div className="kv-row">
                  <dt className="kv-label">Your average score</dt>
                  <dd className="kv-value mono">
                    {results.my_result.average_score} / 10
                  </dd>
                </div>
              </dl>
            ) : (
              <p style={{ marginTop: 0, color: 'var(--ink-muted)' }}>
                You do not have a scored submission for this event.
              </p>
            )}

            <h3 className="section-heading">Top 3</h3>
            {results.top_three.length === 0 ? (
              <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
                No scored entries were recorded.
              </p>
            ) : (
              <div className="table-wrap">
                <table className="data-table" style={{ minWidth: '300px' }}>
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>Name</th>
                      <th>Average</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.top_three.map((entry, idx) => (
                      <tr key={`${entry.rank}-${entry.name}-${idx}`}>
                        <td className="mono">#{entry.rank}</td>
                        <td className="cell-title">{entry.name}</td>
                        <td className="mono">{entry.average_score} / 10</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      ) : null}

      <FilePreviewDialog
        open={previewOpen && Boolean(eventData.submission)}
        itemKey={eventData.submission ? `${eventData.id}:${eventData.submission.updated_at}` : null}
        title="Submitted entry"
        subtitle={
          eventData.submission
            ? `Submitted ${formatIstDateTime(eventData.submission.updated_at)}`
            : null
        }
        caption={eventData.submission?.caption || ''}
        fetchUrl={() => getOwnSubmissionFileUrl(accessToken, eventData.id)}
        onRequestClose={() => setPreviewOpen(false)}
      />
    </div>
  );
}
