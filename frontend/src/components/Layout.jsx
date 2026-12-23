import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import {
  canAccessEventsAdmin,
  canAccessWorkshopsAdmin,
  firstAdminRoute,
  hasAnyAdminAccess,
  isHeadAdmin,
} from '../lib/permissions.js';
import './Layout.css';

export default function Layout() {
  const { user, profile, signOut, signingOut, authError } = useAuth();
  const location = useLocation();
  const showAdmin = hasAnyAdminAccess(profile);
  const showWorkshopsAdmin = canAccessWorkshopsAdmin(profile);
  const showEventsAdmin = canAccessEventsAdmin(profile);
  const showTeamAdmin = isHeadAdmin(profile);
  const inAdminArea = location.pathname.startsWith('/admin');

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand">
            <span className="brand-mark" aria-hidden="true" />
            <span>Campus Desk</span>
          </Link>

          <nav className="nav" aria-label="Primary navigation">
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                isActive ? 'nav-link active' : 'nav-link'
              }
            >
              Home
            </NavLink>
            {user ? (
              <>
                <NavLink
                  to="/workshops"
                  className={({ isActive }) =>
                    isActive ? 'nav-link active' : 'nav-link'
                  }
                >
                  Workshops
                </NavLink>
                <NavLink
                  to="/events"
                  className={({ isActive }) =>
                    isActive ? 'nav-link active' : 'nav-link'
                  }
                >
                  Events
                </NavLink>
                <NavLink
                  to="/activity"
                  className={({ isActive }) =>
                    isActive ? 'nav-link active' : 'nav-link'
                  }
                >
                  Activity
                </NavLink>
                {showAdmin ? (
                  <NavLink
                    to={firstAdminRoute(profile)}
                    className={() =>
                      inAdminArea ? 'nav-link active' : 'nav-link'
                    }
                  >
                    Admin
                  </NavLink>
                ) : null}
                <NavLink
                  to="/profile"
                  className={({ isActive }) =>
                    isActive ? 'nav-link active' : 'nav-link'
                  }
                >
                  Profile
                </NavLink>
                <button
                  type="button"
                  className="nav-button"
                  onClick={signOut}
                  disabled={signingOut}
                >
                  {signingOut ? 'Signing out...' : 'Log out'}
                </button>
              </>
            ) : null}
          </nav>
        </div>
      </header>

      <main className="main">
        {showAdmin && inAdminArea ? (
          <nav
            className="nav"
            aria-label="Admin sections"
            style={{ marginBottom: '20px' }}
          >
            {showWorkshopsAdmin ? (
              <NavLink
                to="/admin/workshops"
                className={() =>
                  location.pathname.startsWith('/admin/workshops')
                    ? 'nav-link active'
                    : 'nav-link'
                }
              >
                Workshops
              </NavLink>
            ) : null}
            {showEventsAdmin ? (
              <NavLink
                to="/admin/events"
                className={() =>
                  location.pathname.startsWith('/admin/events')
                    ? 'nav-link active'
                    : 'nav-link'
                }
              >
                Events
              </NavLink>
            ) : null}
            {showTeamAdmin ? (
              <NavLink
                to="/admin/team"
                className={() =>
                  location.pathname.startsWith('/admin/team')
                    ? 'nav-link active'
                    : 'nav-link'
                }
              >
                Team
              </NavLink>
            ) : null}
          </nav>
        ) : null}
        {authError ? (
          <div className="banner banner-error" role="alert">
            {authError}
          </div>
        ) : null}
        <Outlet />
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span>Campus Desk</span>
          <Link to="/privacy" className="footer-link">
            Privacy
          </Link>
        </div>
      </footer>
    </div>
  );
}
