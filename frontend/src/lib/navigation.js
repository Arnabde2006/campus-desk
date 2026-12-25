const RETURN_PATH_KEY = 'campus_desk_return_path';
export const RETURN_PATH_TTL_MS = 10 * 60 * 1000;

export function getSafeInternalPath(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return null;
  if (trimmed.startsWith('//')) return null;
  if (trimmed.includes('://')) return null;
  if (trimmed.includes('\\')) return null;
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return null;
    }
  }
  return trimmed;
}

export function clearReturnPath() {
  try {
    window.sessionStorage.removeItem(RETURN_PATH_KEY);
  } catch {
    // Ignore storage errors (e.g. restricted private mode).
  }
}

export function saveReturnPath(rawPath) {
  const safePath = getSafeInternalPath(rawPath);
  if (!safePath) return false;
  try {
    window.sessionStorage.setItem(
      RETURN_PATH_KEY,
      JSON.stringify({ path: safePath, savedAt: Date.now() })
    );
    return true;
  } catch {
    return false;
  }
}

export function peekReturnPath() {
  try {
    const raw = window.sessionStorage.getItem(RETURN_PATH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.savedAt !== 'number') {
      clearReturnPath();
      return null;
    }
    const age = Date.now() - parsed.savedAt;
    if (age < 0 || age > RETURN_PATH_TTL_MS) {
      clearReturnPath();
      return null;
    }
    const safePath = getSafeInternalPath(parsed.path);
    if (!safePath) {
      clearReturnPath();
      return null;
    }
    return safePath;
  } catch {
    clearReturnPath();
    return null;
  }
}

export function consumeReturnPath() {
  const path = peekReturnPath();
  clearReturnPath();
  return path;
}
