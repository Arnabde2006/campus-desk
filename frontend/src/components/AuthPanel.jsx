import { useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { DEMO_ACCOUNTS } from '../lib/demoAccounts.js';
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

  return (
    <section className="card auth-card">
      <div className="card-header">
        <h2 className="card-title">{title}</h2>
        <div className="auth-tabs" role="tablist" aria-label="Authentication mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signin'}
            className={mode === 'signin' ? 'nav-link active' : 'nav-link'}
            onClick={() => switchMode('signin')}
            disabled={busy}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signup'}
            className={mode === 'signup' ? 'nav-link active' : 'nav-link'}
            onClick={() => switchMode('signup')}
            disabled={busy}
          >
            Create account
          </button>
        </div>
      </div>

      <div className="card-body">
        {subtitle ? (
          <p style={{ marginTop: 0, marginBottom: mode === 'signin' ? '10px' : '16px', color: 'var(--ink-muted)', fontSize: '14px' }}>
            {subtitle}
          </p>
        ) : null}

        {mode === 'signin' ? (
          <p style={{ marginTop: 0, marginBottom: '16px', fontSize: '13px' }}>
            <button
              type="button"
              className="text-link-button"
              onClick={() => {
                demoBoxRef.current?.scrollIntoView({
                  behavior: 'smooth',
                  block: 'center',
                });
                demoBoxRef.current?.focus({ preventScroll: true });
              }}
            >
              Reviewing? Use a demo account
            </button>
          </p>
        ) : null}

        {formError ? (
          <div className="banner banner-error" role="alert">
            {formError}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} noValidate>
          <div className="field-list">
            <div className="field">
              <label className="field-label" htmlFor={`auth-email-${mode}`}>
                Email
              </label>
              <input
                id={`auth-email-${mode}`}
                name="email"
                type="email"
                autoComplete="email"
                className={`input${fieldErrors.email ? ' input-error' : ''}`}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  clearFieldError('email');
                }}
                disabled={busy}
                required
              />
              {fieldErrors.email ? (
                <span className="field-error">{fieldErrors.email}</span>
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
                <span className="field-error">{fieldErrors.password}</span>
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
                  <span className="field-error">
                    {fieldErrors.confirmPassword}
                  </span>
                ) : null}
              </div>
            ) : null}

            <div className="auth-actions">
              <button
                type="submit"
                className="btn btn-primary auth-submit"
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
                <button
                  type="button"
                  className="text-link-button"
                  onClick={() => setShowForgotNote((prev) => !prev)}
                  disabled={busy}
                >
                  Forgot password?
                </button>
              ) : null}
            </div>

            {mode === 'signin' && showForgotNote ? (
              <div className="banner banner-pending" role="status" style={{ marginBottom: 0 }}>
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
          className="btn auth-google"
          onClick={signInWithGoogle}
          disabled={busy}
        >
          {signingIn ? 'Redirecting to Google...' : 'Continue with Google'}
        </button>

        {mode === 'signin' ? (
          <div
            id="demo-accounts"
            ref={demoBoxRef}
            tabIndex={-1}
            className="demo-box"
            aria-label="Demo accounts for testing"
          >
            <h3 className="demo-box-title">Demo accounts for testing</h3>
            <ul className="demo-list">
              {DEMO_ACCOUNTS.map((account) => (
                <li key={account.email} className="demo-row">
                  <div className="demo-info">
                    <span className="demo-role">{account.role}</span>
                    <span className="demo-cred mono">{account.email}</span>
                    <span className="demo-cred mono">{account.password}</span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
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
          </div>
        ) : null}
      </div>
    </section>
  );
}
