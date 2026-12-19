/**
 * Auth client for Piano Trainer MVP.
 *
 * Token storage: localStorage (note XSS risk — document in security notes).
 * Backend expects Bearer JWT obtained via POST /api/auth/token.
 */

const TOKEN_KEY = "piano_auth_token";
const USER_KEY = "piano_auth_user";

const authListeners = new Set();
const EXPIRED_OWNER="piano:expired-owner";
export const expiredOwner=()=>localStorage.getItem(EXPIRED_OWNER);
export function localProfile() {
  return isAuthenticated()?getStoredUser()?.user_id??"unknown":expiredOwner()??"local";
}

// ---------------------------------------------------------------------------
// Token management
// ---------------------------------------------------------------------------

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || null;
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function isAuthenticated() {
  return Boolean(getToken());
}

function saveToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

function saveUser(user) {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

function clearStorage() {
  globalThis.navigator?.serviceWorker?.controller?.postMessage({type:"PIANO_SYNC_END"});
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

// ---------------------------------------------------------------------------
// Auth change callback
// ---------------------------------------------------------------------------

export function onAuthChange(callback) {
  authListeners.add(callback);
  return ()=>authListeners.delete(callback);
}

function notifyAuthChange() {
  for (const listener of authListeners) listener(isAuthenticated());
}

// ---------------------------------------------------------------------------
// API calls
// ---------------------------------------------------------------------------

/**
 * Register a new user account.
 * @param {string} username
 * @param {string} password
 * @param {string} [email]
 * @returns {Promise<{id: string, username: string, email: string}>}
 */
export async function register(username, password, email = "") {
  const response = await fetch("/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password, email }),
  });
  const payload = await response.json();
  if (!response.ok) {
    if (response.status === 429) {
      throw new Error("Слишком много попыток регистрации. Подождите и попробуйте снова.");
    }
    throw new Error(payload.detail || `Ошибка регистрации: HTTP ${response.status}`);
  }
  return payload;
}

/**
 * Login and store the JWT token.
 * @param {string} username
 * @param {string} password
 * @returns {Promise<{access_token: string, token_type: string, user_id: string, username: string}>}
 */
export async function login(username, password) {
  const response = await fetch("/api/auth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  const payload = await response.json();
  if (!response.ok) {
    if (response.status === 429) {
      throw new Error("Слишком много попыток входа. Подождите и попробуйте снова.");
    }
    throw new Error(payload.detail || `Ошибка входа: HTTP ${response.status}`);
  }
  localStorage.removeItem(EXPIRED_OWNER);
  saveToken(payload.access_token);
  saveUser({ user_id: payload.user_id, username: payload.username });
  notifyAuthChange();
  return payload;
}

/**
 * Logout — clears stored token and user info.
 */
export function logout() {
  localStorage.removeItem(EXPIRED_OWNER);
  clearStorage();
  notifyAuthChange();
}

/**
 * Fetch wrapper that adds the Authorization header when authenticated.
 * On 401, clears the stored token so the UI can react.
 *
 * @param {string|Request} url
 * @param {RequestInit} [options]
 * @returns {Promise<Response>}
 */
export async function authFetch(url, options = {}) {
  const token = getToken();
  const headers = { ...(options.headers || {}) };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const response = await fetch(url, { ...options, headers });

  // If the server rejects our token, clear it so the UI can prompt re-login
  if (response.status === 401 && token && token===getToken()) {
    // Only clear if we sent a token — avoids clearing on public endpoints
    // that happen to return 401 for other reasons.
    // Keep local work in the same profile until re-login or explicit sign-out.
    const id=getStoredUser()?.user_id;
    if(id)localStorage.setItem(EXPIRED_OWNER,id);
    clearStorage();
    notifyAuthChange();
  }

  return response;
}

/**
 * Convenience: authFetch + JSON parse + error throw.
 */
export async function authFetchJson(url, options = {}) {
  const response = await authFetch(url, options);
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    throw Object.assign(new Error(`API: HTTP ${response.status}`), {status:response.status});
  }
  if (!response.ok) {
    if (response.status === 429) {
      throw Object.assign(new Error("Слишком много запросов. Подождите и попробуйте снова."), {status:429});
    }
    throw Object.assign(new Error(payload?.detail ?? payload?.error ?? `Ошибка API: HTTP ${response.status}`), {status:response.status});
  }
  return payload;
}
