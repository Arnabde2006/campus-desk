import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import {
  getAdminEventJudging,
  getAdminSubmissionFileUrl,
  publishEventResults,
  upsertSubmissionScore,
} from '../lib/api.js';
import { hasPermission } from '../lib/permissions.js';
import { formatIstDateTime } from '../lib/time.js';
import { validateScoreInput } from '../lib/validation.js';
import '../styles/workshops.css';

export default function AdminEventJudgingPage() {
  const { eventId } = useParams();
  const { accessToken, profile } = useAuth();
  const canJudge = hasPermission(profile, 'judge_entries');
  const canPublish = hasPermission(profile, 'publish_results');

  const [eventData, setEventData] = useState(null);
  const [entries, setEntries] = useState([]);
  const [scoreDrafts, setScoreDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [notice, setNotice] = useState(null);
  const [savingId, setSavingId] = useState(null);
  const [openingId, setOpeningId] = useState(null);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const load = useCallback(
    async (signal) => {
      if (!accessToken || !eventId) return;
      setLoading(true);
      setError(null);
      try {
        const result = await getAdminEventJudging(accessToken, eventId, signal);
        setEventData(result.event || null);
        const list = result.entries || [];
        setEntries(list);
        const drafts = {};
        for (const entry of list) {
          drafts[entry.submission_id] =
            entry.my_score === null || entry.my_score === undefined
              ? ''
              : String(entry.my_score);
        }
        setScoreDrafts(drafts);
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        setError(err?.message || 'Could not load judging entries.');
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

  async function handleViewFile(submissionId) {
    setOpeningId(submissionId);
    setNotice(null);
    try {
      const { signed_url: signedUrl } = await getAdminSubmissionFileUrl(
        accessToken,
        submissionId
      );
      window.open(signedUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setNotice({
        tone: 'error',
        message: err?.message || 'Could not open file.',
      });
    } finally {
      setOpeningId(null);
    }
  }

  async function handleSaveScore(submissionId) {
    setNotice(null);
    const check = validateScoreInput(scoreDrafts[submissionId]);
    if (!check.valid) {
      setNotice({ tone: 'error', message: check.error });
      return;
    }

    setSavingId(submissionId);
    try {
      await upsertSubmissionScore(accessToken, submissionId, check.value);
      setNotice({ tone: 'ok', message: 'Score saved.' });
      await load();
    } catch (err) {
      setNotice({
        tone: 'error',
        message: err?.message || 'Could not save score.',
      });
      await load();
    } finally {
      setSavingId(null);
    }
  }

  async function handlePublish() {
    if (!eventData) return;
    setPublishing(true);
    setNotice(null);
    try {
      await publishEventResults(accessToken, eventData.id);
      setConfirmPublish(false);
      setNotice({
        tone: 'ok',
        message: 'Results published. Scores are now locked.',
      });
      await load();
    } catch (err) {
      setConfirmPublish(false);
      setNotice({
        tone: 'error',
        message: err?.message || 'Could not publish results.',
      });
      await load();
    } finally {
      setPublishing(false);
    }
  }

  if (loading) {
    return (
      <section className="card" aria-live="polite">
        <div className="card-header">
          <h1 className="card-title">Loading judging</h1>
          <span className="status-badge status-pending">
            <span className="status-dot" aria-hidden="true" />
            Loading
          </span>
        </div>
        <div className="card-body">
          <p>Loading entries for judging.</p>
        </div>
      </section>
    );
  }

  if (error || !eventData) {
    return (
      <div>
        <Link to="/admin/events" className="back-link">
          Back to admin events
        </Link>
        <section className="card" role="alert">
          <div className="card-header">
            <h1 className="card-title">Could not load judging</h1>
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

  const published = eventData.results_published;

  return (
    <div className="stack">
      <div>
        <Link to="/admin/events" className="back-link">
          Back to admin events
        </Link>
        <div className="admin-header-row">
          <div>
            <h1 className="page-title">{eventData.title} — Judging</h1>
            <p className="page-lead" style={{ marginBottom: 0 }}>
              Closes {formatIstDateTime(eventData.submissions_close_at)}.
            </p>
          </div>
          {!published ? (
            canPublish ? (
              confirmPublish ? (
                <div className="btn-row" role="group" aria-label="Confirm publish">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={publishing}
                    onClick={handlePublish}
                  >
                    {publishing ? 'Publishing...' : 'Confirm publish'}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={publishing}
                    onClick={() => setConfirmPublish(false)}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setNotice(null);
                    setConfirmPublish(true);
                  }}
                >
                  Publish results
                </button>
              )
            ) : null
          ) : (
            <span className="status-badge status-ok">
              <span className="status-dot" aria-hidden="true" />
              Published (locked)
            </span>
          )}
        </div>
      </div>

      {!published ? (
        <div className="banner banner-pending" role="note" style={{ marginBottom: 0 }}>
          Blind judging is active. Student names, emails, roll numbers, and
          original filenames are hidden until results are published. Unscored
          entries: {eventData.unscored_count}.
        </div>
      ) : null}

      {notice ? (
        <div
          className={`banner banner-${notice.tone}`}
          role="status"
          style={{ marginBottom: 0 }}
        >
          {notice.message}
        </div>
      ) : null}

      {entries.length === 0 ? (
        <section className="card">
          <div className="card-body">
            <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
              No submissions have been received for this event yet.
            </p>
          </div>
        </section>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Entry</th>
                {published ? <th>Student</th> : null}
                <th>Caption</th>
                {canJudge ? <th>File</th> : null}
                <th>{published ? 'Scores' : canJudge ? 'Your score (0-10)' : 'Score status'}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.submission_id}>
                  <td className="mono">
                    <div className="cell-title">{entry.entry_label}</div>
                    {published && entry.rank ? (
                      <div className="cell-sub">Rank #{entry.rank}</div>
                    ) : null}
                  </td>
                  {published ? (
                    <td>
                      <div className="cell-title">{entry.student_name}</div>
                      <div className="cell-sub mono">{entry.roll_no || '-'}</div>
                    </td>
                  ) : null}
                  <td style={{ maxWidth: '240px' }}>
                    {entry.caption || (
                      <span style={{ color: 'var(--ink-muted)' }}>No caption</span>
                    )}
                  </td>
                  {canJudge ? (
                    <td>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={openingId === entry.submission_id}
                        onClick={() => handleViewFile(entry.submission_id)}
                      >
                        {openingId === entry.submission_id ? 'Opening...' : 'View file'}
                      </button>
                    </td>
                  ) : null}
                  <td>
                    {published ? (
                      <div className="mono">
                        <div>
                          Avg:{' '}
                          {entry.average_score === null
                            ? '-'
                            : `${entry.average_score} / 10`}
                        </div>
                        <div className="cell-sub">
                          Your score:{' '}
                          {entry.my_score === null ? '-' : entry.my_score} (
                          {entry.score_count} total)
                        </div>
                      </div>
                    ) : canJudge ? (
                      <div className="btn-row">
                        <input
                          type="number"
                          min={0}
                          max={10}
                          step={0.01}
                          aria-label={`Score for ${entry.entry_label}`}
                          className="input mono"
                          style={{ width: '88px', padding: '5px 8px', fontSize: '13px' }}
                          value={scoreDrafts[entry.submission_id] ?? ''}
                          onChange={(e) =>
                            setScoreDrafts((prev) => ({
                              ...prev,
                              [entry.submission_id]: e.target.value,
                            }))
                          }
                          disabled={savingId === entry.submission_id}
                        />
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={savingId === entry.submission_id}
                          onClick={() => handleSaveScore(entry.submission_id)}
                        >
                          {savingId === entry.submission_id ? 'Saving...' : 'Save'}
                        </button>
                        <span className="cell-sub mono">
                          {entry.score_count} judge(s)
                        </span>
                      </div>
                    ) : (
                      <span className="cell-sub mono">
                        {entry.score_count} judge(s)
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
