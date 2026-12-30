import { useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { DEMO_ACCOUNTS } from '../lib/demoAccounts.js';
import usePageTitle from '../lib/usePageTitle.js';
import PasswordInput from './PasswordInput.jsx';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function AuthPanel({
  title = 'Sign in',
  subtitle = 'Use your email and password or continue with Google.',
}) {
  const { signInWithGoogle, signInWithEmail, signUpWithEmail, signingIn } =
    useAuth();
  const demoBoxRef = useRef(null);

  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [showForgotNote, setShowForgotNote] = useState(false);

  function switchMode(nextMode) {
    setMode(nextMode);
    setFormError(null);
    setFieldErrors({});
    setShowForgotNote(false);
    setPassword('');
    setConfirmPassword('');
  }

  function clearFieldError(name) {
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
    setFormError(null);

    const errors = {};
    const trimmedEmail = email.trim();
    if (!EMAIL_RE.test(trimmedEmail)) {
      errors.email = 'Enter a valid email address.';
    }

    if (mode === 'signin') {
      if (!password) {
        errors.password = 'Enter your password.';
      }
    } else {
      if (password.length < 8) {
        errors.password = 'Password must be at least 8 characters.';
      }
      if (confirmPassword !== password) {
        errors.confirmPassword = 'Passwords do not match.';
      }
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const result =
        mode === 'signin'
          ? await signInWithEmail(trimmedEmail, password)
          : await signUpWithEmail(trimmedEmail, password);

      if (!result.ok) {
        setFormError(result.error || 'Authentication failed.');
      } else {
        setPassword('');
        setConfirmPassword('');
      }
    } finally {
      setSubmitting(false);
    }
  }

  const busy = submitting || signingIn;
  const headingText = mode === 'signin' ? title : 'Create account';

  usePageTitle(headingText);

  return (
    <div className="auth-shell">
      <section className="auth-panel auth-panel-form" aria-labelledby="auth-heading">
        <h1 id="auth-heading" className="auth-heading">
          {headingText}
        </h1>

        {subtitle ? (
          <p className="auth-subtitle">{subtitle}</p>
        ) : null}

        <p className="auth-jump">
          <button
            type="button"
            className="text-link-button"
            onClick={() => {
              const prefersReduced =
                typeof window.matchMedia === 'function' &&
                window.matchMedia('(prefers-reduced-motion: reduce)').matches;
              demoBoxRef.current?.scrollIntoView({
                behavior: prefersReduced ? 'auto' : 'smooth',
                block: 'start',
              });
              demoBoxRef.current?.focus({ preventScroll: true });
            }}
          >
            Reviewing? Use a demo account
          </button>
        </p>

        {formError ? (
          <div className="banner banner-error auth-banner" role="alert">
            {formError}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} noValidate>
          <div className="auth-field-list">
            <div className="field">
              <label className="field-label" htmlFor={`auth-email-${mode}`}>
                Email
              </label>
              <input
                id={`auth-email-${mode}`}
                name="email"
                type="email"
                autoComplete="email"
                aria-invalid={fieldErrors.email ? true : undefined}
                aria-describedby={fieldErrors.email ? `auth-email-error-${mode}` : undefined}
                className={`input auth-input${fieldErrors.email ? ' input-error' : ''}`}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  clearFieldError('email');
                }}
                disabled={busy}
                required
              />
              {fieldErrors.email ? (
                <span id={`auth-email-error-${mode}`} className="field-error" role="alert">
                  {fieldErrors.email}
                </span>
              ) : null}
            </div>

            <div className="field">
              <label className="field-label" htmlFor={`auth-password-${mode}`}>
                Password
              </label>
              <PasswordInput
                id={`auth-password-${mode}`}
                name="password"
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  clearFieldError('password');
                }}
                disabled={busy}
                required
                hasError={Boolean(fieldErrors.password)}
              />
              {mode === 'signup' ? (
                <span className="field-hint">Minimum 8 characters.</span>
              ) : null}
              {fieldErrors.password ? (
                <span className="field-error" role="alert">{fieldErrors.password}</span>
              ) : null}
            </div>

            {mode === 'signup' ? (
              <div className="field">
                <label className="field-label" htmlFor="auth-confirm-password">
                  Confirm password
                </label>
                <PasswordInput
                  id="auth-confirm-password"
                  name="confirmPassword"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    clearFieldError('confirmPassword');
                  }}
                  disabled={busy}
                  required
                  hasError={Boolean(fieldErrors.confirmPassword)}
                />
                {fieldErrors.confirmPassword ? (
                  <span className="field-error" role="alert">
                    {fieldErrors.confirmPassword}
                  </span>
                ) : null}
              </div>
            ) : null}

            <button
              type="submit"
              className="btn btn-primary auth-full-btn"
              disabled={busy}
            >
              {submitting
                ? mode === 'signin'
                  ? 'Signing in...'
                  : 'Creating account...'
                : mode === 'signin'
                  ? 'Sign in'
                  : 'Create account'}
            </button>

            {mode === 'signin' ? (
              <div className="auth-forgot-row">
                <button
                  type="button"
                  className="text-link-button"
                  onClick={() => setShowForgotNote((prev) => !prev)}
                  disabled={busy}
                >
                  Forgot password?
                </button>
              </div>
            ) : null}

            {mode === 'signin' && showForgotNote ? (
              <div className="banner banner-pending auth-banner" role="status">
                Email arnabde085@gmail.com from your registered address to reset it.
              </div>
            ) : null}
          </div>
        </form>

        <div className="auth-divider" role="separator">
          <span>or</span>
        </div>

        <button
          type="button"
          className="btn auth-full-btn"
          onClick={signInWithGoogle}
          disabled={busy}
        >
          {signingIn ? 'Redirecting to Google...' : 'Continue with Google'}
        </button>

        <p className="auth-mode-switch">
          {mode === 'signin' ? (
            <button
              type="button"
              className="text-link-button"
              onClick={() => switchMode('signup')}
              disabled={busy}
            >
              New here? Create an account
            </button>
          ) : (
            <button
              type="button"
              className="text-link-button"
              onClick={() => switchMode('signin')}
              disabled={busy}
            >
              Already have an account? Sign in
            </button>
          )}
        </p>
      </section>

      <aside
        id="demo-accounts"
        ref={demoBoxRef}
        tabIndex={-1}
        className="auth-panel auth-panel-side"
        aria-label="Demo accounts and how Campus Desk works"
      >
        <h2 className="auth-side-heading">Demo accounts for testing</h2>
        <ul className="demo-plain-list">
          {DEMO_ACCOUNTS.map((account) => (
            <li key={account.email} className="demo-plain-row">
              <div className="demo-info">
                <span className="demo-role">{account.role}</span>
                <span className="demo-cred mono">{account.email}</span>
                <span className="demo-cred mono">{account.password}</span>
              </div>
              <button
                type="button"
                className="demo-use-link"
                disabled={busy}
                onClick={() => {
                  setEmail(account.email);
                  setPassword(account.password);
                  setFormError(null);
                  setFieldErrors({});
                }}
              >
                Use
              </button>
            </li>
          ))}
        </ul>

        <hr className="auth-side-divider" />

        <h2 className="auth-side-heading">How it works</h2>
        <ol className="how-it-works-list">
          <li>Sign in and complete your profile.</li>
          <li>Book a workshop seat or apply for an event.</li>
          <li>Show your pass, or submit your entry before the deadline.</li>
        </ol>
      </aside>
    </div>
  );
}
