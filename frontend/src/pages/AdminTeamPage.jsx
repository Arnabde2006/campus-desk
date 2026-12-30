import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import {
  addCoordinator,
  listAdminTeam,
  lookupTeamUser,
  removeCoordinator,
  updateCoordinatorPermissions,
} from '../lib/api.js';
import { PERMISSION_OPTIONS, hasBlindConflict } from '../lib/permissions.js';
import usePageTitle from '../lib/usePageTitle.js';
import '../styles/workshops.css';

function togglePermission(list, key) {
  if (list.includes(key)) {
    return list.filter((item) => item !== key);
  }
  return [...list, key];
}

function BlindConflictWarning() {
  return (
    <div className="banner banner-pending" role="status" style={{ marginBottom: 0 }}>
      Warning: granting both Manage events and Judge entries lets this
      coordinator view applicants and judge entries, which can break blind
      judging. You can still save this if intended.
    </div>
  );
}

export default function AdminTeamPage() {
  usePageTitle('Admin: Team');
  const { accessToken } = useAuth();
  const [coordinators, setCoordinators] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [lookupEmail, setLookupEmail] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [candidate, setCandidate] = useState(null);
  const [candidatePerms, setCandidatePerms] = useState([]);
  const [adding, setAdding] = useState(false);

  const [savingId, setSavingId] = useState(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState(null);
  const [notice, setNotice] = useState(null);

  const load = useCallback(
    async (signal) => {
      if (!accessToken) return;
      setLoading(true);
      setError(null);
      try {
        const result = await listAdminTeam(accessToken, signal);
        const list = result.coordinators || [];
        setCoordinators(list);
        const nextDrafts = {};
        for (const member of list) {
          nextDrafts[member.id] = Array.isArray(member.permissions)
            ? [...member.permissions]
            : [];
        }
        setDrafts(nextDrafts);
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        setError(err?.message || 'Could not load team members.');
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

  async function handleLookup(e) {
    e.preventDefault();
    setNotice(null);
    setCandidate(null);
    setCandidatePerms([]);

    const trimmed = lookupEmail.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setNotice({ tone: 'error', message: 'Enter a valid email address.' });
      return;
    }

    setLookingUp(true);
    try {
      const found = await lookupTeamUser(accessToken, trimmed);
      setCandidate(found);
    } catch (err) {
      setNotice({
        tone: 'error',
        message: err?.message || 'Could not look up that user.',
      });
    } finally {
      setLookingUp(false);
    }
  }

  async function handleAddCoordinator() {
    if (!candidate) return;
    if (candidatePerms.length === 0) {
      setNotice({
        tone: 'error',
        message: 'Select at least one permission before adding.',
      });
      return;
    }

    setAdding(true);
    setNotice(null);
    try {
      await addCoordinator(accessToken, {
        email: candidate.email,
        permissions: candidatePerms,
      });
      setCandidate(null);
      setCandidatePerms([]);
      setLookupEmail('');
      setNotice({ tone: 'ok', message: 'Coordinator added.' });
      await load();
    } catch (err) {
      setNotice({
        tone: 'error',
        message: err?.message || 'Could not add coordinator.',
      });
    } finally {
      setAdding(false);
    }
  }

  async function handleSavePermissions(memberId) {
    const perms = drafts[memberId] || [];
    if (perms.length === 0) {
      setNotice({
        tone: 'error',
        message: 'A coordinator must keep at least one permission. Use Remove instead.',
      });
      return;
    }

    setSavingId(memberId);
    setNotice(null);
    try {
      await updateCoordinatorPermissions(accessToken, memberId, perms);
      setNotice({ tone: 'ok', message: 'Permissions updated.' });
      await load();
    } catch (err) {
      setNotice({
        tone: 'error',
        message: err?.message || 'Could not update permissions.',
      });
      await load();
    } finally {
      setSavingId(null);
    }
  }

  async function handleRemoveCoordinator(memberId) {
    setSavingId(memberId);
    setNotice(null);
    try {
      await removeCoordinator(accessToken, memberId);
      setConfirmRemoveId(null);
      setNotice({ tone: 'ok', message: 'Coordinator removed and returned to student role.' });
      await load();
    } catch (err) {
      setConfirmRemoveId(null);
      setNotice({
        tone: 'error',
        message: err?.message || 'Could not remove coordinator.',
      });
      await load();
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Admin: Team</h1>
        <p className="page-lead" style={{ marginBottom: 0 }}>
          Add coordinators by email (completed profile required), update their
          permissions, or remove them. Admin accounts cannot be created or
          changed from the site.
        </p>
      </div>

      {notice ? (
        <div
          className={`banner banner-${notice.tone}`}
          role="status"
          style={{ marginBottom: 0 }}
        >
          {notice.message}
        </div>
      ) : null}

      <section className="card">
        <div className="card-header">
          <h2 className="card-title">Add coordinator</h2>
        </div>
        <div className="card-body">
          <form onSubmit={handleLookup} className="btn-row" noValidate>
            <input
              type="email"
              aria-label="Student email"
              placeholder="student@college.edu"
              className="input mono"
              style={{ flex: 1, minWidth: '220px' }}
              value={lookupEmail}
              onChange={(e) => {
                setLookupEmail(e.target.value);
                setCandidate(null);
                setCandidatePerms([]);
              }}
              disabled={lookingUp || adding}
              required
            />
            <button
              type="submit"
              className="btn"
              disabled={lookingUp || adding}
            >
              {lookingUp ? 'Looking up...' : 'Look up user'}
            </button>
          </form>

          {candidate ? (
            <div className="stack" style={{ marginTop: '16px' }}>
              <dl className="kv-grid">
                <div className="kv-row">
                  <dt className="kv-label">Name</dt>
                  <dd className="kv-value">{candidate.name}</dd>
                </div>
                <div className="kv-row">
                  <dt className="kv-label">Roll number</dt>
                  <dd className="kv-value mono">{candidate.roll_no}</dd>
                </div>
                <div className="kv-row">
                  <dt className="kv-label">Email</dt>
                  <dd className="kv-value mono">{candidate.email}</dd>
                </div>
                <div className="kv-row">
                  <dt className="kv-label">Department / Year</dt>
                  <dd className="kv-value">
                    {candidate.department} · Year {candidate.year}
                  </dd>
                </div>
              </dl>

              <div className="field-list">
                <span className="field-label">Assign permissions</span>
                {PERMISSION_OPTIONS.map((opt) => (
                  <label
                    key={opt.key}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '10px',
                      fontSize: '14px',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={candidatePerms.includes(opt.key)}
                      onChange={() =>
                        setCandidatePerms((prev) =>
                          togglePermission(prev, opt.key)
                        )
                      }
                      disabled={adding}
                    />
                    <span>
                      <strong>{opt.label}</strong>
                      <span className="cell-sub" style={{ display: 'block' }}>
                        {opt.description}
                      </span>
                    </span>
                  </label>
                ))}
              </div>

              {hasBlindConflict(candidatePerms) ? <BlindConflictWarning /> : null}

              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={adding}
                  onClick={handleAddCoordinator}
                >
                  {adding ? 'Adding...' : 'Confirm add coordinator'}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={adding}
                  onClick={() => {
                    setCandidate(null);
                    setCandidatePerms([]);
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </section>

      <section>
        <h2 className="section-heading">Coordinators</h2>
        {loading ? (
          <div className="card" aria-live="polite">
            <div className="card-body">
              <p style={{ margin: 0 }}>Loading coordinators.</p>
            </div>
          </div>
        ) : error ? (
          <div className="card" role="alert">
            <div className="card-body">
              <p style={{ marginTop: 0 }}>{error}</p>
              <button type="button" className="btn btn-primary" onClick={() => load()}>
                Retry
              </button>
            </div>
          </div>
        ) : coordinators.length === 0 ? (
          <div className="card">
            <div className="card-body">
              <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
                No coordinators added yet.
              </p>
            </div>
          </div>
        ) : (
          <div className="stack">
            {coordinators.map((member) => {
              const memberPerms = drafts[member.id] || [];
              const busy = savingId === member.id;
              return (
                <article key={member.id} className="card">
                  <div className="card-header">
                    <div>
                      <h3 className="card-title">{member.name}</h3>
                      <div className="cell-sub mono">
                        {member.roll_no} · {member.email}
                      </div>
                    </div>
                    <span className="tag-plain">coordinator</span>
                  </div>
                  <div className="card-body">
                    <div className="field-list">
                      {PERMISSION_OPTIONS.map((opt) => (
                        <label
                          key={opt.key}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            fontSize: '14px',
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={memberPerms.includes(opt.key)}
                            onChange={() =>
                              setDrafts((prev) => ({
                                ...prev,
                                [member.id]: togglePermission(
                                  prev[member.id] || [],
                                  opt.key
                                ),
                              }))
                            }
                            disabled={busy}
                          />
                          <span>{opt.label}</span>
                        </label>
                      ))}
                      {hasBlindConflict(memberPerms) ? (
                        <BlindConflictWarning />
                      ) : null}
                    </div>
                  </div>
                  <div className="card-footer">
                    {confirmRemoveId === member.id ? (
                      <div className="btn-row" role="group" aria-label="Confirm removal">
                        <span style={{ fontSize: '13px' }}>
                          Remove coordinator access?
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={busy}
                          onClick={() => handleRemoveCoordinator(member.id)}
                        >
                          {busy ? 'Removing...' : 'Confirm remove'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={busy}
                          onClick={() => setConfirmRemoveId(null)}
                        >
                          Keep
                        </button>
                      </div>
                    ) : (
                      <div className="btn-row">
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={busy}
                          onClick={() => handleSavePermissions(member.id)}
                        >
                          {busy ? 'Saving...' : 'Save permissions'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={busy}
                          onClick={() => setConfirmRemoveId(member.id)}
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
