import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { fetchMe } from '../lib/api.js';
import { clearReturnPath } from '../lib/navigation.js';
import { supabase, supabaseConfigError } from '../lib/supabase.js';

const AuthContext = createContext(null);
const STUDENT_PREVIEW_KEY = 'campus_desk_student_preview';

export function readStudentPreviewStorage() {
  try {
    return window.sessionStorage.getItem(STUDENT_PREVIEW_KEY) === '1';
  } catch {
    return false;
  }
}

function writeStudentPreviewStorage(enabled) {
  try {
    if (enabled) {
      window.sessionStorage.setItem(STUDENT_PREVIEW_KEY, '1');
    } else {
      window.sessionStorage.removeItem(STUDENT_PREVIEW_KEY);
    }
  } catch {
    // Ignore storage errors (e.g. restricted private mode).
  }
}

function friendlyAuthError(error, fallback) {
  const msg = String(error?.message || '').toLowerCase();
  if (msg.includes('invalid login credentials') || msg.includes('invalid credentials')) {
    return 'Incorrect email or password.';
  }
  if (msg.includes('already registered') || msg.includes('already exists')) {
    return 'An account with this email already exists. Try signing in instead.';
  }
  if (msg.includes('password') && msg.includes('8')) {
    return 'Password must be at least 8 characters.';
  }
  if (msg.includes('rate limit') || msg.includes('too many requests')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (msg.includes('network') || msg.includes('fetch')) {
    return 'Network error. Check your connection and try again.';
  }
  return error?.message || fallback;
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(!supabaseConfigError);
  const [authError, setAuthError] = useState(null);
  const [signingIn, setSigningIn] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const [profile, setProfile] = useState(null);
  const [profileEmail, setProfileEmail] = useState(null);
  const [profileComplete, setProfileComplete] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState(null);
  const [studentPreview, setStudentPreview] = useState(() =>
    readStudentPreviewStorage()
  );

  const accessToken = session?.access_token || null;
  const userId = session?.user?.id || null;
  const tokenRef = useRef(null);
  tokenRef.current = accessToken;

  useEffect(() => {
    if (!supabase) {
      return undefined;
    }

    let active = true;

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setAuthError('Could not restore your session. Please sign in again.');
          setSession(null);
          clearReturnPath();
        } else {
          setSession(data.session || null);
        }
        setAuthLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setAuthError('Could not restore your session. Please sign in again.');
        setSession(null);
        setAuthLoading(false);
      });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        if (!active) return;
        setSession(nextSession || null);
        setAuthLoading(false);
        if (!nextSession) {
          setProfile(null);
          setProfileEmail(null);
          setProfileComplete(null);
          setProfileError(null);
          setProfileLoading(false);
          writeStudentPreviewStorage(false);
          setStudentPreview(false);
          clearReturnPath();
        }
      }
    );

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const loadProfile = useCallback(async (token, signal) => {
    if (!token) {
      setProfile(null);
      setProfileEmail(null);
      setProfileComplete(null);
      setProfileError(null);
      setProfileLoading(false);
      return;
    }

    setProfileLoading(true);
    setProfileError(null);

    try {
      const result = await fetchMe(token, signal);
      setProfile(result.profile || null);
      setProfileEmail(result.email || null);
      setProfileComplete(Boolean(result.profile_complete));
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return;
      }
      setProfile(null);
      setProfileComplete(null);
      setProfileError(
        err?.message || 'Unable to load your profile right now.'
      );
    } finally {
      if (!signal || !signal.aborted) {
        setProfileLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!userId) {
      return undefined;
    }

    const controller = new AbortController();
    loadProfile(tokenRef.current, controller.signal);
    return () => controller.abort();
  }, [userId, loadProfile]);

  const signInWithGoogle = useCallback(async () => {
    if (!supabase) {
      setAuthError(supabaseConfigError);
      return;
    }

    setAuthError(null);
    setSigningIn(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (error) {
        setAuthError(error.message || 'Could not start Google sign-in.');
        setSigningIn(false);
      }
    } catch {
      setAuthError('Could not start Google sign-in. Please try again.');
      setSigningIn(false);
    }
  }, []);

  const signInWithEmail = useCallback(async (email, password) => {
    if (!supabase) {
      return { ok: false, error: supabaseConfigError };
    }

    setAuthError(null);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (error) {
        return {
          ok: false,
          error: friendlyAuthError(error, 'Could not sign in.'),
        };
      }
      return { ok: true, error: null };
    } catch {
      return {
        ok: false,
        error: 'Network error. Check your connection and try again.',
      };
    }
  }, []);

  const signUpWithEmail = useCallback(async (email, password) => {
    if (!supabase) {
      return { ok: false, error: supabaseConfigError };
    }

    setAuthError(null);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
      });
      if (error) {
        return {
          ok: false,
          error: friendlyAuthError(error, 'Could not create your account.'),
        };
      }
      if (!data?.session) {
        return {
          ok: false,
          error:
            'Account could not be signed in automatically. Make sure email confirmation is turned off in Supabase Auth.',
        };
      }
      return { ok: true, error: null };
    } catch {
      return {
        ok: false,
        error: 'Network error. Check your connection and try again.',
      };
    }
  }, []);

  const changePassword = useCallback(
    async (currentPassword, newPassword) => {
      if (!supabase) {
        return { ok: false, error: supabaseConfigError };
      }
      const email = session?.user?.email;
      if (!email) {
        return { ok: false, error: 'You must be signed in to change your password.' };
      }

      try {
        const { error: verifyError } = await supabase.auth.signInWithPassword({
          email,
          password: currentPassword,
        });
        if (verifyError) {
          const msg = String(verifyError.message || '').toLowerCase();
          if (msg.includes('rate limit') || msg.includes('too many requests')) {
            return {
              ok: false,
              error: 'Too many attempts. Please wait a moment and try again.',
            };
          }
          return { ok: false, error: 'Current password is incorrect.' };
        }

        const { error: updateError } = await supabase.auth.updateUser({
          password: newPassword,
        });
        if (updateError) {
          return {
            ok: false,
            error: friendlyAuthError(updateError, 'Could not update your password.'),
          };
        }

        return { ok: true, error: null };
      } catch {
        return {
          ok: false,
          error: 'Network error. Check your connection and try again.',
        };
      }
    },
    [session?.user?.email]
  );

  const signOut = useCallback(async () => {
    if (!supabase) {
      return;
    }

    setAuthError(null);
    setSigningOut(true);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        setAuthError(error.message || 'Could not sign out cleanly.');
      } else {
        setSession(null);
        setProfile(null);
        setProfileEmail(null);
        setProfileComplete(null);
        setProfileError(null);
        writeStudentPreviewStorage(false);
        setStudentPreview(false);
        clearReturnPath();
      }
    } catch {
      setAuthError('Could not sign out cleanly. Please try again.');
    } finally {
      setSigningOut(false);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    await loadProfile(accessToken);
  }, [accessToken, loadProfile]);

  const applyProfileResult = useCallback((result) => {
    setProfile(result.profile || null);
    setProfileEmail(result.email || null);
    setProfileComplete(Boolean(result.profile_complete));
    setProfileError(null);
  }, []);

  const enterStudentPreview = useCallback(() => {
    writeStudentPreviewStorage(true);
    flushSync(() => {
      setStudentPreview(true);
    });
  }, []);

  const exitStudentPreview = useCallback(() => {
    writeStudentPreviewStorage(false);
    flushSync(() => {
      setStudentPreview(false);
    });
  }, []);

  const value = useMemo(
    () => ({
      session,
      user: session?.user || null,
      accessToken,
      authLoading,
      authError,
      configError: supabaseConfigError,
      signingIn,
      signingOut,
      profile,
      profileEmail: profileEmail || session?.user?.email || null,
      profileComplete,
      profileLoading,
      profileError,
      studentPreview,
      enterStudentPreview,
      exitStudentPreview,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      changePassword,
      signOut,
      refreshProfile,
      applyProfileResult,
    }),
    [
      session,
      accessToken,
      authLoading,
      authError,
      signingIn,
      signingOut,
      profile,
      profileEmail,
      profileComplete,
      profileLoading,
      profileError,
      studentPreview,
      enterStudentPreview,
      exitStudentPreview,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      changePassword,
      signOut,
      refreshProfile,
      applyProfileResult,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider.');
  }
  return ctx;
}
