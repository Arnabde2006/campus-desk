import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { fetchMe } from '../lib/api.js';
import { supabase, supabaseConfigError } from '../lib/supabase.js';

const AuthContext = createContext(null);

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
      signInWithGoogle,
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
      signInWithGoogle,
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
