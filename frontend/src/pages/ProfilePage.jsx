import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { createProfile, updateProfile } from '../lib/api.js';
import { validateProfileForm } from '../lib/validation.js';

const EMPTY_FORM = {
  name: '',
  roll_no: '',
  department: '',
  year: '',
  phone: '',
};

const YEAR_OPTIONS = [1, 2, 3, 4, 5, 6];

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
    signingIn,
    signInWithGoogle,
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
      <section className="card">
        <div className="card-header">
          <h1 className="card-title">Sign in required</h1>
        </div>
        <div className="card-body">
          <p style={{ marginTop: 0 }}>
            Sign in with Google to view or complete your student profile.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={signInWithGoogle}
            disabled={signingIn}
          >
            {signingIn ? 'Redirecting to Google...' : 'Continue with Google'}
          </button>
        </div>
      </section>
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
                  Email (from Google)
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
    </div>
  );
}
