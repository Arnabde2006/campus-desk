import { Link, NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import './Layout.css';

export default function Layout() {
  const { user, signOut, signingOut, authError } = useAuth();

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
