import { useEffect, useRef, useState } from 'react';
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

  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainerRef = useRef(null);
  const menuButtonRef = useRef(null);

  // Close mobile menu after navigating.
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // Close on Escape (returning focus to trigger) and outside click.
  useEffect(() => {
    if (!menuOpen) return undefined;

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    }

    function handlePointerDown(event) {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target)
      ) {
        setMenuOpen(false);
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [menuOpen]);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand">
            <span className="brand-mark" aria-hidden="true" />
            <span>Campus Desk</span>
          </Link>

          <nav className="nav nav-desktop" aria-label="Primary navigation">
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

          <nav
            className="nav-mobile"
            aria-label="Mobile navigation"
            ref={menuContainerRef}
          >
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
                <button
                  ref={menuButtonRef}
                  type="button"
                  className="nav-button"
                  aria-expanded={menuOpen}
                  aria-controls="mobile-nav-menu"
                  onClick={() => setMenuOpen((prev) => !prev)}
                >
                  {menuOpen ? 'Close' : 'Menu'}
                </button>

                {menuOpen ? (
                  <div
                    id="mobile-nav-menu"
                    className="mobile-menu-panel"
                    role="menu"
                  >
                    <NavLink
                      to="/"
                      end
                      role="menuitem"
                      className={({ isActive }) =>
                        isActive ? 'mobile-menu-item active' : 'mobile-menu-item'
                      }
                    >
                      Home
                    </NavLink>
                    {showAdmin ? (
                      <NavLink
                        to={firstAdminRoute(profile)}
                        role="menuitem"
                        className={() =>
                          inAdminArea ? 'mobile-menu-item active' : 'mobile-menu-item'
                        }
                      >
                        Admin
                      </NavLink>
                    ) : null}
                    <NavLink
                      to="/profile"
                      role="menuitem"
                      className={({ isActive }) =>
                        isActive ? 'mobile-menu-item active' : 'mobile-menu-item'
                      }
                    >
                      Profile
                    </NavLink>
                    <button
                      type="button"
                      role="menuitem"
                      className="mobile-menu-item mobile-menu-logout"
                      onClick={() => {
                        setMenuOpen(false);
                        signOut();
                      }}
                      disabled={signingOut}
                    >
                      {signingOut ? 'Signing out...' : 'Log out'}
                    </button>
                  </div>
                ) : null}
              </>
            ) : (
              <NavLink
                to="/"
                end
                className={({ isActive }) =>
                  isActive ? 'nav-link active' : 'nav-link'
                }
              >
                Home
              </NavLink>
            )}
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
