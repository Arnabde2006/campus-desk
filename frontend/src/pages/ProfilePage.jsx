import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AuthPanel from '../components/AuthPanel.jsx';
import PasswordInput from '../components/PasswordInput.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { createProfile, updateProfile } from '../lib/api.js';
import { isDemoAccount } from '../lib/demoAccounts.js';
import { validateProfileForm } from '../lib/validation.js';

const EMPTY_FORM = {
  name: '',
  roll_no: '',
  department: '',
  year: '',
  phone: '',
};

const YEAR_OPTIONS = [1, 2, 3, 4, 5, 6];

function hasEmailProvider(user) {
  if (!user) return false;
  if (user.app_metadata?.provider === 'email') return true;
  if (
    Array.isArray(user.app_metadata?.providers) &&
    user.app_metadata.providers.includes('email')
  ) {
    return true;
  }
  if (
    Array.isArray(user.identities) &&
    user.identities.some((identity) => identity.provider === 'email')
  ) {
    return true;
  }
  return false;
}

function ChangePasswordCard({ changePassword }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [saving, setSaving] = useState(false);

  function clearError(name) {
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
    setError(null);
    setSuccess(null);

    const errors = {};
    if (!currentPassword) {
      errors.currentPassword = 'Enter your current password.';
    }
    if (newPassword.length < 8) {
      errors.newPassword = 'New password must be at least 8 characters.';
    } else if (currentPassword && newPassword === currentPassword) {
      errors.newPassword = 'New password must be different from your current password.';
    }
    if (confirmPassword !== newPassword) {
      errors.confirmPassword = 'Passwords do not match.';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setSaving(true);
    try {
      const result = await changePassword(currentPassword, newPassword);
      if (!result.ok) {
        setError(result.error || 'Could not update your password.');
      } else {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setSuccess('Password updated.');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="card" onSubmit={handleSubmit} noValidate>
      <div className="card-header">
        <h2 className="card-title">Change password</h2>
      </div>
      <div className="card-body">
        {error ? (
          <div className="banner banner-error" role="alert">
            {error}
          </div>
        ) : null}
        {success ? (
          <div className="banner banner-ok" role="status">
            {success}
          </div>
        ) : null}

        <div className="field-list">
          <div className="field">
            <label className="field-label" htmlFor="current-password">
              Current password
            </label>
            <PasswordInput
              id="current-password"
              name="currentPassword"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => {
                setCurrentPassword(e.target.value);
                clearError('currentPassword');
                setSuccess(null);
              }}
              disabled={saving}
              required
              hasError={Boolean(fieldErrors.currentPassword)}
            />
            {fieldErrors.currentPassword ? (
              <span className="field-error">{fieldErrors.currentPassword}</span>
            ) : null}
          </div>

          <div className="field-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="new-password">
                New password
              </label>
              <PasswordInput
                id="new-password"
                name="newPassword"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  clearError('newPassword');
                  setSuccess(null);
                }}
                disabled={saving}
                required
                hasError={Boolean(fieldErrors.newPassword)}
              />
              <span className="field-hint">Minimum 8 characters.</span>
              {fieldErrors.newPassword ? (
                <span className="field-error">{fieldErrors.newPassword}</span>
              ) : null}
            </div>

            <div className="field">
              <label className="field-label" htmlFor="confirm-new-password">
                Confirm new password
              </label>
              <PasswordInput
                id="confirm-new-password"
                name="confirmPassword"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  clearError('confirmPassword');
                  setSuccess(null);
                }}
                disabled={saving}
                required
                hasError={Boolean(fieldErrors.confirmPassword)}
              />
              {fieldErrors.confirmPassword ? (
                <span className="field-error">{fieldErrors.confirmPassword}</span>
              ) : null}
            </div>
          </div>
        </div>
      </div>
      <div className="card-footer">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Updating password...' : 'Update password'}
        </button>
      </div>
    </form>
  );
}

export default function ProfilePage() {
  const {
    user,
    accessToken,
    authLoading,
    profile,
    profileEmail,
    profileComplete,
    profileLoading,
    profileError,
    changePassword,
    refreshProfile,
    applyProfileResult,
  } = useAuth();

  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState(null);
  const [submitSuccess, setSubmitSuccess] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile) {
      setForm({
        name: profile.name || '',
        roll_no: profile.roll_no || '',
        department: profile.department || '',
        year: profile.year === null || profile.year === undefined ? '' : String(profile.year),
        phone: profile.phone || '',
      });
    } else if (user) {
      const suggestedName =
        user.user_metadata?.full_name || user.user_metadata?.name || '';
      setForm({
        ...EMPTY_FORM,
        name: suggestedName,
      });
    }
  }, [profile, user?.id]);

  if (authLoading || (user && profileLoading)) {
    return (
      <section className="card" aria-live="polite">
        <div className="card-header">
          <h1 className="card-title">Loading profile</h1>
          <span className="status-badge status-pending">
            <span className="status-dot" aria-hidden="true" />
            Loading
          </span>
        </div>
        <div className="card-body">
          <p>Fetching your Campus Desk student profile.</p>
        </div>
      </section>
    );
  }

  if (!user) {
    return (
      <AuthPanel
        title="Sign in required"
        subtitle="Sign in or create an account to view or complete your student profile."
      />
    );
  }

  if (profileError) {
    return (
      <section className="card" role="alert">
        <div className="card-header">
          <h1 className="card-title">Could not load profile</h1>
          <span className="status-badge status-error">
            <span className="status-dot" aria-hidden="true" />
            Error
          </span>
        </div>
        <div className="card-body">
          <p>{profileError}</p>
        </div>
        <div className="card-footer">
          <button type="button" className="btn btn-primary" onClick={refreshProfile}>
            Retry
          </button>
        </div>
      </section>
    );
  }

  const isEditingExisting = Boolean(profile);

  function handleChange(event) {
    const { name, value } = event.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    setSubmitSuccess(null);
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
    setSubmitError(null);
    setSubmitSuccess(null);

    const result = validateProfileForm(form);
    if (!result.valid) {
      setFieldErrors(result.errors);
      return;
    }

    setFieldErrors({});
    setSaving(true);

    try {
      let response;
      if (isEditingExisting) {
        const patch = {};
        for (const key of ['name', 'roll_no', 'department', 'year', 'phone']) {
          if (result.data[key] !== profile[key]) {
            patch[key] = result.data[key];
          }
        }

        if (Object.keys(patch).length === 0) {
          setSubmitSuccess('No changes to save.');
          setSaving(false);
          return;
        }

        response = await updateProfile(accessToken, patch);
      } else {
        response = await createProfile(accessToken, result.data);
      }

      applyProfileResult(response);
      setSubmitSuccess(
        isEditingExisting
          ? 'Profile updated.'
          : 'Profile completed. You can now return to Home.'
      );
    } catch (err) {
      const message = err?.message || 'Could not save your profile.';
      setSubmitError(message);
      if (err?.code === 'duplicate_roll_no') {
        setFieldErrors({ roll_no: message });
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="stack">
      <section>
        <h1 className="page-title">
          {profileComplete ? 'Student profile' : 'Complete your profile'}
        </h1>
        <p className="page-lead">
          {profileComplete
            ? 'Review or update your student details below.'
            : 'Finish adding your student details before using Campus Desk.'}
        </p>

        {!profileComplete ? (
          <div className="banner banner-pending" role="status">
            Your profile is incomplete. Save all fields below to continue.
          </div>
        ) : null}

        {submitError ? (
          <div className="banner banner-error" role="alert">
            {submitError}
          </div>
        ) : null}

        {submitSuccess ? (
          <div className="banner banner-ok" role="status">
            {submitSuccess}
          </div>
        ) : null}

        <form className="card" onSubmit={handleSubmit} noValidate>
          <div className="card-header">
            <h2 className="card-title">
              {profileComplete ? 'Edit details' : 'Student details'}
            </h2>
            {profileComplete ? (
              <span className="status-badge status-ok">
                <span className="status-dot" aria-hidden="true" />
                Complete
              </span>
            ) : (
              <span className="status-badge status-pending">
                <span className="status-dot" aria-hidden="true" />
                Required
              </span>
            )}
          </div>

          <div className="card-body">
            <div className="field-list">
              <div className="field">
                <label className="field-label" htmlFor="profile-email">
                  Email
                </label>
                <input
                  id="profile-email"
                  className="input mono"
                  type="email"
                  value={profileEmail || ''}
                  disabled
                  readOnly
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="profile-name">
                  Full name
                </label>
                <input
                  id="profile-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  className={`input${fieldErrors.name ? ' input-error' : ''}`}
                  value={form.name}
                  onChange={handleChange}
                  disabled={saving}
                  required
                />
                {fieldErrors.name ? (
                  <span className="field-error">{fieldErrors.name}</span>
                ) : null}
              </div>

              <div className="field-grid-2">
                <div className="field">
                  <label className="field-label" htmlFor="profile-roll-no">
                    Roll number
                  </label>
                  <input
                    id="profile-roll-no"
                    name="roll_no"
                    type="text"
                    placeholder="e.g. 23CS045"
                    className={`input mono${fieldErrors.roll_no ? ' input-error' : ''}`}
                    value={form.roll_no}
                    onChange={handleChange}
                    disabled={saving}
                    required
                  />
                  {fieldErrors.roll_no ? (
                    <span className="field-error">{fieldErrors.roll_no}</span>
                  ) : null}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="profile-year">
                    Year
                  </label>
                  <select
                    id="profile-year"
                    name="year"
                    className={`select${fieldErrors.year ? ' input-error' : ''}`}
                    value={form.year}
                    onChange={handleChange}
                    disabled={saving}
                    required
                  >
                    <option value="">Select year</option>
                    {YEAR_OPTIONS.map((yr) => (
                      <option key={yr} value={String(yr)}>
                        Year {yr}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.year ? (
                    <span className="field-error">{fieldErrors.year}</span>
                  ) : null}
                </div>
              </div>

              <div className="field-grid-2">
                <div className="field">
                  <label className="field-label" htmlFor="profile-department">
                    Department
                  </label>
                  <input
                    id="profile-department"
                    name="department"
                    type="text"
                    placeholder="e.g. Computer Science"
                    className={`input${fieldErrors.department ? ' input-error' : ''}`}
                    value={form.department}
                    onChange={handleChange}
                    disabled={saving}
                    required
                  />
                  {fieldErrors.department ? (
                    <span className="field-error">{fieldErrors.department}</span>
                  ) : null}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="profile-phone">
                    Phone number
                  </label>
                  <input
                    id="profile-phone"
                    name="phone"
                    type="tel"
                    autoComplete="tel"
                    placeholder="e.g. 9876543210"
                    className={`input mono${fieldErrors.phone ? ' input-error' : ''}`}
                    value={form.phone}
                    onChange={handleChange}
                    disabled={saving}
                    required
                  />
                  {fieldErrors.phone ? (
                    <span className="field-error">{fieldErrors.phone}</span>
                  ) : null}
                </div>
              </div>

              {profile?.role ? (
                <div className="field">
                  <span className="field-label">Account role</span>
                  <span className="field-hint mono">{profile.role}</span>
                </div>
              ) : null}
            </div>
          </div>

          <div className="card-footer">
            <div className="btn-row">
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving
                  ? 'Saving...'
                  : isEditingExisting
                    ? 'Save changes'
                    : 'Complete profile'}
              </button>
              {profileComplete ? (
                <Link to="/" className="btn">
                  Go to home
                </Link>
              ) : null}
            </div>
          </div>
        </form>
      </section>

      {hasEmailProvider(user) && !isDemoAccount(user?.email || profileEmail) ? (
        <ChangePasswordCard changePassword={changePassword} />
      ) : null}
    </div>
  );
}
