import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import FilePreviewDialog from '../components/FilePreviewDialog.jsx';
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
import usePageTitle from '../lib/usePageTitle.js';
import '../styles/workshops.css';

function normalizeScoreValue(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return trimmed;
  return String(Math.round(num * 100) / 100);
}

export default function AdminEventJudgingPage() {
  const { eventId } = useParams();
  const { accessToken, profile } = useAuth();
  const canJudge = hasPermission(profile, 'judge_entries');
  const canPublish = hasPermission(profile, 'publish_results');

  const [eventData, setEventData] = useState(null);
  const [entries, setEntries] = useState([]);
  const [scoreDrafts, setScoreDrafts] = useState({});
  const [savedScores, setSavedScores] = useState({});
  const [rowStatus, setRowStatus] = useState({});
  const [loading, setLoading] = useState(true);

  usePageTitle(
    eventData?.title ? `${eventData.title} Judging` : 'Event Judging'
  );
  const [error, setError] = useState(null);

  const [notice, setNotice] = useState(null);
  const [savingId, setSavingId] = useState(null);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const [activeIndex, setActiveIndex] = useState(null);
  const [pendingAction, setPendingAction] = useState(null);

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
        setSavedScores(drafts);
        setRowStatus({});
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

  function isEntryDirty(submissionId) {
    if (!submissionId) return false;
    return (
      normalizeScoreValue(scoreDrafts[submissionId]) !==
      normalizeScoreValue(savedScores[submissionId])
    );
  }

  function handleDraftChange(submissionId, value) {
    setScoreDrafts((prev) => ({
      ...prev,
      [submissionId]: value,
    }));
    setRowStatus((prev) => {
      if (!prev[submissionId]) return prev;
      const next = { ...prev };
      delete next[submissionId];
      return next;
    });
  }

  async function handleSaveScore(submissionId) {
    setNotice(null);
    const check = validateScoreInput(scoreDrafts[submissionId]);
    if (!check.valid) {
      setRowStatus((prev) => ({
        ...prev,
        [submissionId]: { tone: 'error', message: check.error },
      }));
      return false;
    }

    const previousEntry = entries.find((e) => e.submission_id === submissionId);
    const hadMyScore =
      previousEntry?.my_score !== null &&
      previousEntry?.my_score !== undefined;
    const wasUnscored = (previousEntry?.score_count ?? 0) === 0;

    setSavingId(submissionId);
    setRowStatus((prev) => ({
      ...prev,
      [submissionId]: { tone: 'pending', message: 'Saving...' },
    }));

    try {
      const saved = await upsertSubmissionScore(
        accessToken,
        submissionId,
        check.value
      );
      const savedScoreNum =
        typeof saved?.score === 'number' ? saved.score : check.value;
      const savedStr = String(savedScoreNum);

      // Update in place so both list and dialog stay synced with zero page reload.
      setSavedScores((prev) => ({ ...prev, [submissionId]: savedStr }));
      setScoreDrafts((prev) => ({ ...prev, [submissionId]: savedStr }));
      setEntries((prev) =>
        prev.map((entry) => {
          if (entry.submission_id !== submissionId) return entry;
          return {
            ...entry,
            my_score: savedScoreNum,
            score_count: hadMyScore
              ? entry.score_count
              : (entry.score_count || 0) + 1,
          };
        })
      );
      if (wasUnscored) {
        setEventData((prev) =>
          prev
            ? {
                ...prev,
                unscored_count: Math.max((prev.unscored_count || 0) - 1, 0),
              }
            : prev
        );
      }
      setRowStatus((prev) => ({
        ...prev,
        [submissionId]: { tone: 'ok', message: 'Saved.' },
      }));
      return true;
    } catch (err) {
      const msg = err?.message || 'Could not save score.';
      setRowStatus((prev) => ({
        ...prev,
        [submissionId]: { tone: 'error', message: msg },
      }));
      if (err?.code === 'results_published') {
        setNotice({ tone: 'error', message: msg });
        setEventData((prev) =>
          prev ? { ...prev, results_published: true } : prev
        );
      }
      return false;
    } finally {
      setSavingId(null);
    }
  }

  function runAction(action) {
    setPendingAction(null);
    if (action.type === 'close') {
      setActiveIndex(null);
    } else if (action.type === 'go') {
      setActiveIndex(action.index);
    }
  }

  function requestDialogAction(action) {
    if (savingId !== null) return;
    const activeEntry = activeIndex !== null ? entries[activeIndex] : null;
    if (
      canJudge &&
      !eventData?.results_published &&
      activeEntry &&
      isEntryDirty(activeEntry.submission_id)
    ) {
      setPendingAction(action);
      return;
    }
    runAction(action);
  }

  async function handleConfirmSaveThenProceed() {
    const activeEntry = activeIndex !== null ? entries[activeIndex] : null;
    const action = pendingAction;
    if (!activeEntry || !action) return;
    const ok = await handleSaveScore(activeEntry.submission_id);
    if (ok) {
      runAction(action);
    } else {
      setPendingAction(null);
    }
  }

  function handleDiscardThenProceed() {
    const activeEntry = activeIndex !== null ? entries[activeIndex] : null;
    const action = pendingAction;
    if (!activeEntry || !action) return;
    const id = activeEntry.submission_id;
    setScoreDrafts((prev) => ({ ...prev, [id]: savedScores[id] ?? '' }));
    setRowStatus((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    runAction(action);
  }

  async function handlePublish() {
    if (!eventData) return;
    setPublishing(true);
    setNotice(null);
    try {
      await publishEventResults(accessToken, eventData.id);
      setConfirmPublish(false);
      setActiveIndex(null);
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
  const activeEntry = activeIndex !== null ? entries[activeIndex] || null : null;
  const isSavingAny = savingId !== null;
  const activeStatus = activeEntry
    ? rowStatus[activeEntry.submission_id] || null
    : null;
  const canGoPrev = activeIndex !== null && activeIndex > 0;
  const canGoNext =
    activeIndex !== null && activeIndex < entries.length - 1;

  const dialogFooter = activeEntry ? (
    <div className="stack" style={{ gap: '10px' }}>
      {pendingAction ? (
        <div className="banner banner-pending" role="alert" style={{ marginBottom: 0 }}>
          <p style={{ margin: '0 0 8px' }}>
            You have an unsaved score for {activeEntry.entry_label}.
          </p>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={isSavingAny}
              onClick={handleConfirmSaveThenProceed}
            >
              {isSavingAny ? 'Saving...' : 'Save'}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={isSavingAny}
              onClick={handleDiscardThenProceed}
            >
              Discard
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={isSavingAny}
              onClick={() => setPendingAction(null)}
            >
              Keep editing
            </button>
          </div>
        </div>
      ) : null}

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
        }}
      >
        {published ? (
          <div className="mono" style={{ fontSize: '13px' }}>
            Score (locked):{' '}
            <strong>
              {activeEntry.my_score === null ||
              activeEntry.my_score === undefined
                ? '-'
                : `${activeEntry.my_score} / 10`}
            </strong>
            {activeEntry.average_score !== null &&
            activeEntry.average_score !== undefined
              ? ` · Avg ${activeEntry.average_score} / 10`
              : ''}
          </div>
        ) : canJudge ? (
          <div className="btn-row">
            <label
              htmlFor="dialog-score-input"
              className="field-label"
              style={{ margin: 0 }}
            >
              Score (0-10)
            </label>
            <input
              id="dialog-score-input"
              type="number"
              min={0}
              max={10}
              step={0.01}
              className="input mono"
              style={{ width: '92px', padding: '6px 8px', fontSize: '14px' }}
              value={scoreDrafts[activeEntry.submission_id] ?? ''}
              onChange={(e) =>
                handleDraftChange(activeEntry.submission_id, e.target.value)
              }
              disabled={isSavingAny}
            />
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={isSavingAny}
              onClick={() => handleSaveScore(activeEntry.submission_id)}
            >
              {savingId === activeEntry.submission_id ? 'Saving...' : 'Save'}
            </button>
            {activeStatus ? (
              <span
                className="mono"
                style={{
                  fontSize: '12px',
                  color:
                    activeStatus.tone === 'error'
                      ? 'var(--status-error)'
                      : activeStatus.tone === 'ok'
                        ? 'var(--status-ok)'
                        : 'var(--status-pending)',
                }}
              >
                {activeStatus.message}
              </span>
            ) : null}
          </div>
        ) : (
          <span className="cell-sub mono">
            {activeEntry.score_count} judge(s)
          </span>
        )}

        <div className="btn-row">
          <button
            type="button"
            className="btn btn-sm"
            disabled={!canGoPrev || isSavingAny}
            onClick={() =>
              requestDialogAction({ type: 'go', index: activeIndex - 1 })
            }
          >
            Previous
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={!canGoNext || isSavingAny}
            onClick={() =>
              requestDialogAction({ type: 'go', index: activeIndex + 1 })
            }
          >
            Next
          </button>
        </div>
      </div>
    </div>
  ) : null;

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
        <>
          <div className="responsive-cards">
            {entries.map((entry, idx) => {
              const statusInfo = rowStatus[entry.submission_id] || null;
              const statusId = `score-status-m-${entry.submission_id}`;
              return (
                <article key={entry.submission_id} className="card">
                  <div className="card-header">
                    <div>
                      <h2 className="card-title mono">{entry.entry_label}</h2>
                      {published && entry.rank ? (
                        <div className="cell-sub mono">Rank #{entry.rank}</div>
                      ) : null}
                    </div>
                    {canJudge ? (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setPendingAction(null);
                          setActiveIndex(idx);
                        }}
                      >
                        View file
                      </button>
                    ) : null}
                  </div>
                  <div className="card-body">
                    {published ? (
                      <div style={{ marginBottom: '10px' }}>
                        <div className="cell-title">{entry.student_name}</div>
                        <div className="cell-sub mono">{entry.roll_no || '-'}</div>
                      </div>
                    ) : null}
                    <p
                      style={{
                        margin: '0 0 12px',
                        fontSize: '14px',
                        overflowWrap: 'break-word',
                      }}
                    >
                      {entry.caption || (
                        <span style={{ color: 'var(--ink-muted)' }}>
                          No caption
                        </span>
                      )}
                    </p>
                    {published ? (
                      <div className="mono" style={{ fontSize: '13px' }}>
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
                      <div>
                        <div className="btn-row">
                          <input
                            type="number"
                            min={0}
                            max={10}
                            step={0.01}
                            aria-label={`Score for ${entry.entry_label}`}
                            aria-invalid={statusInfo?.tone === 'error' ? true : undefined}
                            aria-describedby={statusInfo ? statusId : undefined}
                            className={`input mono${statusInfo?.tone === 'error' ? ' input-error' : ''}`}
                            style={{
                              width: '96px',
                              padding: '7px 10px',
                              fontSize: '14px',
                            }}
                            value={scoreDrafts[entry.submission_id] ?? ''}
                            onChange={(e) =>
                              handleDraftChange(
                                entry.submission_id,
                                e.target.value
                              )
                            }
                            disabled={isSavingAny}
                          />
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={isSavingAny}
                            onClick={() => handleSaveScore(entry.submission_id)}
                          >
                            {savingId === entry.submission_id
                              ? 'Saving...'
                              : 'Save'}
                          </button>
                          <span className="cell-sub mono">
                            {entry.score_count} judge(s)
                          </span>
                        </div>
                        {statusInfo ? (
                          <div
                            id={statusId}
                            className="cell-sub mono"
                            role={statusInfo.tone === 'error' ? 'alert' : 'status'}
                            style={{
                              color:
                                statusInfo.tone === 'error'
                                  ? 'var(--status-error)'
                                  : statusInfo.tone === 'ok'
                                    ? 'var(--status-ok)'
                                    : 'var(--status-pending)',
                            }}
                          >
                            {statusInfo.message}
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <span className="cell-sub mono">
                        {entry.score_count} judge(s)
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          <div className="table-wrap responsive-table">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Entry</th>
                  {published ? <th>Student</th> : null}
                  <th>Caption</th>
                  {canJudge ? <th>File</th> : null}
                  <th>
                    {published
                      ? 'Scores'
                      : canJudge
                        ? 'Your score (0-10)'
                        : 'Score status'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry, idx) => {
                  const statusInfo = rowStatus[entry.submission_id] || null;
                  const statusId = `score-status-${entry.submission_id}`;
                  return (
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
                          <span style={{ color: 'var(--ink-muted)' }}>
                            No caption
                          </span>
                        )}
                      </td>
                      {canJudge ? (
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => {
                              setPendingAction(null);
                              setActiveIndex(idx);
                            }}
                          >
                            View file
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
                          <div>
                            <div className="btn-row">
                              <input
                                type="number"
                                min={0}
                                max={10}
                                step={0.01}
                                aria-label={`Score for ${entry.entry_label}`}
                                aria-invalid={statusInfo?.tone === 'error' ? true : undefined}
                                aria-describedby={statusInfo ? statusId : undefined}
                                className={`input mono${statusInfo?.tone === 'error' ? ' input-error' : ''}`}
                                style={{
                                  width: '88px',
                                  padding: '5px 8px',
                                  fontSize: '13px',
                                }}
                                value={scoreDrafts[entry.submission_id] ?? ''}
                                onChange={(e) =>
                                  handleDraftChange(
                                    entry.submission_id,
                                    e.target.value
                                  )
                                }
                                disabled={isSavingAny}
                              />
                              <button
                                type="button"
                                className="btn btn-sm"
                                disabled={isSavingAny}
                                onClick={() => handleSaveScore(entry.submission_id)}
                              >
                                {savingId === entry.submission_id
                                  ? 'Saving...'
                                  : 'Save'}
                              </button>
                              <span className="cell-sub mono">
                                {entry.score_count} judge(s)
                              </span>
                            </div>
                            {statusInfo ? (
                              <div
                                id={statusId}
                                className="cell-sub mono"
                                role={statusInfo.tone === 'error' ? 'alert' : 'status'}
                                style={{
                                  color:
                                    statusInfo.tone === 'error'
                                      ? 'var(--status-error)'
                                      : statusInfo.tone === 'ok'
                                        ? 'var(--status-ok)'
                                        : 'var(--status-pending)',
                                }}
                              >
                                {statusInfo.message}
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <span className="cell-sub mono">
                            {entry.score_count} judge(s)
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {canJudge ? (
        <FilePreviewDialog
          open={Boolean(activeEntry)}
          itemKey={activeEntry ? activeEntry.submission_id : null}
          title={activeEntry ? activeEntry.entry_label : ''}
          subtitle={
            activeEntry && activeIndex !== null
              ? `Entry ${activeIndex + 1} of ${entries.length}`
              : null
          }
          caption={activeEntry?.caption || ''}
          fetchUrl={() =>
            getAdminSubmissionFileUrl(accessToken, activeEntry.submission_id)
          }
          closeDisabled={isSavingAny}
          onRequestClose={() => requestDialogAction({ type: 'close' })}
          footer={dialogFooter}
        />
      ) : null}
    </div>
  );
}
