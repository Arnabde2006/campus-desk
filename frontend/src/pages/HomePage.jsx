import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AuthPanel from '../components/AuthPanel.jsx';
import { getBookingStatusInfo } from '../components/BookingStatusBadge.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { getMyActivity, listEvents, listNotices, listWorkshops } from '../lib/api.js';
import {
  firstAdminRoute,
  hasAnyAdminAccess,
  isHeadAdmin,
} from '../lib/permissions.js';
import { formatDateOnly, formatIstDateTime } from '../lib/time.js';
import usePageTitle from '../lib/usePageTitle.js';

const ACTIVE_BOOKING_STATUSES = new Set([
  'pending',
  'confirmed',
  'waitlisted',
  'attended',
]);

function buildUpcomingItems(activity, nowMs) {
  const items = [];

  for (const booking of activity.bookings || []) {
    const startMs = new Date(booking.starts_at).getTime();
    if (
      ['pending', 'confirmed', 'waitlisted'].includes(booking.status) &&
      startMs >= nowMs
    ) {
      const info = getBookingStatusInfo(booking.status);
      items.push({
        key: `b-${booking.booking_id}`,
        to: `/workshops/${booking.workshop_id}`,
        title: booking.workshop_title,
        kind: 'Workshop',
        statusLabel: info.headline,
        tone: info.tone,
        sortAt: startMs,
        timeLabel: `Starts ${formatIstDateTime(booking.starts_at)}`,
      });
    }
  }

  for (const app of activity.applications || []) {
    const closeMs = new Date(app.submissions_close_at).getTime();
    if (closeMs >= nowMs) {
      items.push({
        key: `a-${app.application_id}`,
        to: `/events/${app.event_id}`,
        title: app.event_title,
        kind: 'Event',
        statusLabel: app.has_submitted ? 'Submitted' : 'Applied',
        tone: app.has_submitted ? 'ok' : 'pending',
        sortAt: closeMs,
        timeLabel: `Closes ${formatIstDateTime(app.submissions_close_at)}`,
      });
    }
  }

  items.sort((a, b) => a.sortAt - b.sortAt);
  return items.slice(0, 3);
}

function buildClosingSoonItems(workshopsData, eventsData, nowMs) {
  const items = [];

  for (const ws of workshopsData?.upcoming || []) {
    const closeMs = new Date(ws.booking_closes_at).getTime();
    const alreadyBooked =
      ws.my_booking && ACTIVE_BOOKING_STATUSES.has(ws.my_booking.status);
    if (!alreadyBooked && ws.booking_open && closeMs >= nowMs) {
      items.push({
        key: `ws-${ws.id}`,
        to: `/workshops/${ws.id}`,
        title: ws.title,
        kind: 'Workshop',
        deadlinePrefix: 'Book by',
        deadlineIso: ws.booking_closes_at,
        sortAt: closeMs,
      });
    }
  }

  for (const ev of eventsData || []) {
    // Hide events already submitted.
    if (ev.submission) continue;

    const openMs = new Date(ev.submissions_open_at).getTime();
    const closeMs = new Date(ev.submissions_close_at).getTime();

    if (!ev.application) {
      // Not applied: show only before submissions_open_at, labelled "Apply by".
      if (nowMs < openMs) {
        items.push({
          key: `ev-apply-${ev.id}`,
          to: `/events/${ev.id}`,
          title: ev.title,
          kind: 'Event',
          deadlinePrefix: 'Apply by',
          deadlineIso: ev.submissions_open_at,
          sortAt: openMs,
        });
      }
    } else if (nowMs <= closeMs) {
      // Applied and not submitted: show "Submit by" with submissions_close_at.
      items.push({
        key: `ev-submit-${ev.id}`,
        to: `/events/${ev.id}`,
        title: ev.title,
        kind: 'Event',
        deadlinePrefix: 'Submit by',
        deadlineIso: ev.submissions_close_at,
        sortAt: closeMs,
      });
    }
  }

  items.sort((a, b) => a.sortAt - b.sortAt);
  return items.slice(0, 3);
}

function NoticesSection({ accessToken }) {
  const [notices, setNotices] = useState([]);

  useEffect(() => {
    if (!accessToken) {
      setNotices([]);
      return undefined;
    }

    const controller = new AbortController();
    listNotices(accessToken, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setNotices(Array.isArray(result) ? result : []);
        }
      })
      .catch(() => {
        // Hide notices quietly if loading fails so the rest of the page works.
        if (!controller.signal.aborted) {
          setNotices([]);
        }
      });

    return () => controller.abort();
  }, [accessToken]);

  if (notices.length === 0) {
    return null;
  }

  return (
    <section className="card" aria-label="Notices" style={{ marginBottom: '16px' }}>
      <div className="card-header">
        <h2 className="card-title">Notices</h2>
      </div>
      <div className="card-body">
        <ul className="home-feed-list" style={{ borderTop: 'none' }}>
          {notices.map((notice, index) => (
            <li
              key={notice.id}
              style={{
                paddingTop: index === 0 ? 0 : '12px',
                paddingBottom: index === notices.length - 1 ? 0 : '12px',
                borderBottom:
                  index === notices.length - 1 ? 'none' : '1px solid var(--border)',
              }}
            >
              <div className="home-feed-main" style={{ gap: '4px' }}>
                <span className="home-feed-title">{notice.title}</span>
                <p
                  style={{
                    margin: 0,
                    fontSize: '14px',
                    color: 'var(--ink)',
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'break-word',
                  }}
                >
                  {notice.body}
                </p>
                {notice.event_date ? (
                  <span className="home-feed-meta mono">
                    Date: {formatDateOnly(notice.event_date)}
                  </span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function StudentHomeSections({ accessToken }) {
  const [loading, setLoading] = useState(true);
  const [upcoming, setUpcoming] = useState([]);
  const [upcomingError, setUpcomingError] = useState(null);
  const [closingSoon, setClosingSoon] = useState([]);
  const [closingError, setClosingError] = useState(null);

  const load = useCallback(
    async (signal) => {
      if (!accessToken) return;
      setLoading(true);
      setUpcomingError(null);
      setClosingError(null);

      const [activityRes, workshopsRes, eventsRes] = await Promise.allSettled([
        getMyActivity(accessToken, signal),
        listWorkshops(accessToken, signal),
        listEvents(accessToken, signal),
      ]);

      if (signal?.aborted) return;

      const nowMs = Date.now();

      if (activityRes.status === 'fulfilled') {
        setUpcoming(buildUpcomingItems(activityRes.value, nowMs));
      } else if (activityRes.reason?.name !== 'AbortError') {
        setUpcoming([]);
        setUpcomingError(
          activityRes.reason?.message || 'Could not load your upcoming items.'
        );
      }

      const wsOk = workshopsRes.status === 'fulfilled';
      const evOk = eventsRes.status === 'fulfilled';
      if (wsOk || evOk) {
        setClosingSoon(
          buildClosingSoonItems(
            wsOk ? workshopsRes.value : { upcoming: [] },
            evOk ? eventsRes.value : [],
            nowMs
          )
        );
      } else {
        setClosingSoon([]);
      }

      if (!wsOk && !evOk) {
        setClosingError('Could not load workshops and events closing soon.');
      } else if (!wsOk && workshopsRes.reason?.name !== 'AbortError') {
        setClosingError(
          workshopsRes.reason?.message || 'Could not load workshops closing soon.'
        );
      } else if (!evOk && eventsRes.reason?.name !== 'AbortError') {
        setClosingError(
          eventsRes.reason?.message || 'Could not load events closing soon.'
        );
      }

      setLoading(false);
    },
    [accessToken]
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  return (
    <div className="stack">
      <section className="card" aria-live="polite">
        <div className="card-header">
          <h2 className="card-title">Your upcoming</h2>
          <Link to="/activity" className="footer-link" style={{ fontSize: '13px' }}>
            View all
          </Link>
        </div>
        <div className="card-body">
          {loading ? (
            <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
              Loading your upcoming bookings and applications...
            </p>
          ) : upcomingError ? (
            <div className="btn-row">
              <span style={{ color: 'var(--status-error)', fontSize: '14px' }}>
                {upcomingError}
              </span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => load()}
              >
                Retry
              </button>
            </div>
          ) : upcoming.length === 0 ? (
            <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
              You have no upcoming bookings or event applications yet.
            </p>
          ) : (
            <ul className="home-feed-list">
              {upcoming.map((item) => (
                <li key={item.key}>
                  <Link to={item.to} className="home-feed-item">
                    <div className="home-feed-main">
                      <span className="home-feed-title">{item.title}</span>
                      <span className="home-feed-meta mono">
                        {item.kind} · {item.timeLabel}
                      </span>
                    </div>
                    <span className={`status-badge status-${item.tone}`}>
                      {item.statusLabel}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="card" aria-live="polite">
        <div className="card-header">
          <h2 className="card-title">Closing soon</h2>
          <div className="btn-row" style={{ gap: '12px' }}>
            <Link to="/workshops" className="footer-link" style={{ fontSize: '13px' }}>
              View all workshops
            </Link>
            <Link to="/events" className="footer-link" style={{ fontSize: '13px' }}>
              Events
            </Link>
          </div>
        </div>
        <div className="card-body">
          {loading ? (
            <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
              Loading deadlines...
            </p>
          ) : (
            <div className="stack" style={{ gap: '10px' }}>
              {closingError ? (
                <div className="btn-row">
                  <span style={{ color: 'var(--status-error)', fontSize: '13px' }}>
                    {closingError}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => load()}
                  >
                    Retry
                  </button>
                </div>
              ) : null}

              {closingSoon.length === 0 ? (
                !closingError ? (
                  <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
                    Nothing new is closing soon.
                  </p>
                ) : null
              ) : (
                <ul className="home-feed-list">
                  {closingSoon.map((item) => (
                    <li key={item.key}>
                      <Link to={item.to} className="home-feed-item">
                        <div className="home-feed-main">
                          <span className="home-feed-title">{item.title}</span>
                          <span className="home-feed-meta mono">
                            {item.kind}
                          </span>
                        </div>
                        <span className="tag-plain">
                          {item.deadlinePrefix} {formatIstDateTime(item.deadlineIso)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

export default function HomePage() {
  const {
    user,
    accessToken,
    authLoading,
    profile,
    profileLoading,
    profileError,
    refreshProfile,
    studentPreview,
  } = useAuth();

  const isAdminUser = isHeadAdmin(profile) && !studentPreview;
  const isCoordinator = profile?.role === 'coordinator';
  const isTeamMember = isAdminUser || isCoordinator;
  const showAdminButton = isTeamMember && hasAnyAdminAccess(profile);

  usePageTitle(user ? 'Home' : 'Sign in');

  if (authLoading || (user && profileLoading)) {
    return (
      <section className="card" aria-live="polite">
        <div className="card-header">
          <h1 className="card-title">Campus Desk</h1>
          <span className="status-badge status-pending">
            Loading
          </span>
        </div>
        <div className="card-body">
          <p>Checking your session.</p>
        </div>
      </section>
    );
  }

  if (!user) {
    return <AuthPanel />;
  }

  return (
    <div className="stack">
      <section>
        {!isAdminUser && profile ? (
          <NoticesSection accessToken={accessToken} />
        ) : null}

        <h1 className="page-title">Campus Desk</h1>
        <p className="page-lead">
          One place for college workshop seat booking and event submissions.
        </p>

        {profileError ? (
          <div className="card" role="alert">
            <div className="card-header">
              <h2 className="card-title">Could not load your profile</h2>
              <span className="status-badge status-error">
                Error
              </span>
            </div>
            <div className="card-body">
              <p>{profileError}</p>
            </div>
            <div className="card-footer">
              <button
                type="button"
                className="btn btn-primary"
                onClick={refreshProfile}
              >
                Retry
              </button>
            </div>
          </div>
        ) : profile ? (
          isTeamMember ? (
            <div className="card">
              <div className="card-header">
                <h2 className="card-title">Welcome back, {profile.name}</h2>
              </div>
              <div className="card-body">
                <dl className="kv-grid">
                  <div className="kv-row">
                    <dt className="kv-label">Role</dt>
                    <dd className="kv-value">
                      {isAdminUser ? 'Head admin' : 'Coordinator'}
                    </dd>
                  </div>
                </dl>
              </div>
              <div className="card-footer">
                <div className="btn-row">
                  {showAdminButton ? (
                    <>
                      <Link
                        to={firstAdminRoute(profile)}
                        className="btn btn-primary"
                      >
                        Open admin panel
                      </Link>
                      <Link to="/workshops" className="btn">
                        Browse workshops
                      </Link>
                    </>
                  ) : (
                    <Link to="/workshops" className="btn btn-primary">
                      Browse workshops
                    </Link>
                  )}
                  <Link to="/events" className="btn">
                    Browse events
                  </Link>
                  <Link to="/activity" className="btn">
                    My activity
                  </Link>
                </div>
              </div>
            </div>
          ) : (
            <div className="stack">
              <div className="card">
                <div className="card-header">
                  <h2 className="card-title">Welcome back, {profile.name}</h2>
                </div>
                <div className="card-footer">
                  <div className="btn-row">
                    <Link to="/workshops" className="btn btn-primary">
                      Browse workshops
                    </Link>
                    <Link to="/events" className="btn">
                      Browse events
                    </Link>
                    <Link to="/activity" className="btn">
                      My activity
                    </Link>
                  </div>
                </div>
              </div>

              <StudentHomeSections accessToken={accessToken} />
            </div>
          )
        ) : null}
      </section>

      <section className="feature-list" aria-label="Campus Desk modules">
        <Link to="/workshops" className="feature-item feature-link">
          <h2>Workshops</h2>
          <p>
            Browse upcoming workshops, check seat availability in IST, and track
            your booking status.
          </p>
          <span className="feature-cta">View</span>
        </Link>
        <Link to="/events" className="feature-item feature-link">
          <h2>Event submissions</h2>
          <p>
            Apply before submissions open, upload entries for blind judging, and
            check published results.
          </p>
          <span className="feature-cta">View</span>
        </Link>
      </section>
    </div>
  );
}
