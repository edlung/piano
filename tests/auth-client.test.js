import assert from "node:assert/strict";

// ---------------------------------------------------------------------------
// Mock browser APIs before importing auth-client
// ---------------------------------------------------------------------------

// Mock localStorage
const store = new Map();
globalThis.localStorage = {
  getItem(key) {
    return store.has(key) ? store.get(key) : null;
  },
  setItem(key, value) {
    store.set(key, value);
  },
  removeItem(key) {
    store.delete(key);
  },
  clear() {
    store.clear();
  },
  get length() {
    return store.size;
  },
  key(index) {
    return [...store.keys()][index] ?? null;
  },
};

// Mock fetch
/** @type {any} */
let _fetchResponse = null;
let _fetchError = null;
let _lastFetchUrl = null;
/** @type {any} */
let _lastFetchOptions = null;
globalThis.fetch = /** @type {any} */ (async (url, options) => {
  _lastFetchUrl = url;
  _lastFetchOptions = options;
  if (_fetchError) throw _fetchError;
  return _fetchResponse;
});

function setFetchResponse(status, body, ok = true) {
  _fetchResponse = {
    ok,
    status,
    json: async () => body,
  };
  _fetchError = null;
}

function setFetchError(error) {
  _fetchError = error;
  _fetchResponse = null;
}

function clearFetchHistory() {
  _lastFetchUrl = null;
  _lastFetchOptions = null;
}

function resetAll() {
  store.clear();
  _fetchResponse = null;
  _fetchError = null;
  _lastFetchUrl = null;
  _lastFetchOptions = null;
}

// ---------------------------------------------------------------------------
// Import the module under test
// ---------------------------------------------------------------------------

import {
  getToken,
  getStoredUser,
  isAuthenticated,
  login,
  logout,
  register,
  authFetch,
  authFetchJson,
  onAuthChange,
} from "../apps/web/src/auth-client.js";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

// --- getToken / isAuthenticated ---

{
  resetAll();
  assert.equal(getToken(), null, "No token initially");
  assert.equal(isAuthenticated(), false, "Not authenticated initially");
  assert.equal(getStoredUser(), null, "No stored user initially");
}

// --- register ---

{
  resetAll();
  setFetchResponse(201, { id: "abc", username: "reguser", email: "reg@ex.com" });

  const result = await register("reguser", "secret123", "reg@ex.com");
  assert.equal(result.username, "reguser");
  assert.equal(result.id, "abc");
  assert.equal(_lastFetchUrl, "/api/auth/register", "register calls /api/auth/register");
  const reqBody = JSON.parse(_lastFetchOptions.body);
  assert.equal(reqBody.username, "reguser");
  assert.equal(reqBody.password, "secret123");
  assert.equal(reqBody.email, "reg@ex.com");
  // Token should NOT be set after register alone
  assert.equal(getToken(), null, "register does not set token");
}

// --- register failure ---

{
  resetAll();
  setFetchResponse(409, { detail: "Username already taken." }, false);

  try {
    await register("dup", "pass");
    assert.fail("Should have thrown");
  } catch (err) {
    assert.ok(err.message.includes("Username already taken"), "register error message");
  }
}

// --- login success ---

{
  resetAll();
  setFetchResponse(200, {
    access_token: "jwt-token-123",
    token_type: "bearer",
    user_id: "user-abc",
    username: "loginuser",
  });

  let authChangedCalled = false;
  onAuthChange((status) => { authChangedCalled = status; });

  const result = await login("loginuser", "password123");

  assert.equal(result.access_token, "jwt-token-123");
  assert.equal(result.username, "loginuser");
  assert.equal(result.user_id, "user-abc");
  assert.equal(_lastFetchUrl, "/api/auth/token");

  // Token stored
  assert.equal(getToken(), "jwt-token-123");
  assert.equal(isAuthenticated(), true, "Authenticated after login");

  // User stored
  const stored = getStoredUser();
  assert.equal(stored.user_id, "user-abc");
  assert.equal(stored.username, "loginuser");

  // Auth change callback fired
  assert.equal(authChangedCalled, true, "onAuthChange called with true");
}

// --- login failure ---

{
  resetAll();
  setFetchResponse(401, { detail: "Invalid username or password." }, false);

  try {
    await login("bad", "wrong");
    assert.fail("Should have thrown");
  } catch (err) {
    assert.ok(err.message.includes("Invalid"), "login error message");
  }
  assert.equal(getToken(), null, "Token not set on failed login");
  assert.equal(isAuthenticated(), false, "Not authenticated on failed login");
}

// --- logout ---

{
  resetAll();
  // Login first
  setFetchResponse(200, { access_token: "tok", token_type: "bearer", user_id: "u", username: "x" });
  await login("x", "y");

  // Now logout
  let authChangedCalled = false;
  onAuthChange((status) => { authChangedCalled = status; });
  logout();

  assert.equal(getToken(), null, "Token cleared after logout");
  assert.equal(getStoredUser(), null, "User cleared after logout");
  assert.equal(isAuthenticated(), false, "Not authenticated after logout");
  assert.equal(authChangedCalled, false, "onAuthChange called with false");
}

// --- authFetch adds Authorization header ---

{
  resetAll();
  // Set token
  setFetchResponse(200, { access_token: "my-token", token_type: "bearer", user_id: "u", username: "x" });
  await login("x", "y");
  clearFetchHistory();

  setFetchResponse(200, { ok: true });

  await authFetch("/api/projects");
  assert.equal(_lastFetchOptions.headers["Authorization"], "Bearer my-token",
    "authFetch adds Bearer token header");
}

// --- authFetch without token ---

{
  resetAll();
  setFetchResponse(200, { ok: true });
  clearFetchHistory();

  await authFetch("/api/health");
  assert.equal(_lastFetchOptions.headers["Authorization"] || null, null,
    "authFetch does not add Authorization when not authenticated");
}

// --- authFetch clears token on 401 ---

{
  resetAll();
  // Login
  setFetchResponse(200, { access_token: "expired-token", token_type: "bearer", user_id: "u", username: "x" });
  await login("x", "y");
  clearFetchHistory();

  // Server returns 401
  setFetchResponse(401, { detail: "Token expired" }, false);

  let authChangedCalled = false;
  onAuthChange((status) => { authChangedCalled = status; });

  await authFetch("/api/projects");

  assert.equal(getToken(), null, "Token cleared on 401");
  assert.equal(authChangedCalled, false, "onAuthChange called with false on 401");
}

// --- authFetchJson ---

{
  resetAll();
  setFetchResponse(200, [{ id: "p1", title: "Song 1" }]);

  const data = await authFetchJson("/api/projects");
  assert.deepEqual(data, [{ id: "p1", title: "Song 1" }]);
}

// --- authFetchJson throws on error ---

{
  resetAll();
  setFetchResponse(500, { detail: "Server error" }, false);

  try {
    await authFetchJson("/api/projects");
    assert.fail("Should have thrown");
  } catch (err) {
    assert.ok(err.message.includes("Server error"), "authFetchJson error message");
  }
}

// --- onAuthChange callback management ---

{
  resetAll();
  let callCount = 0;
  let lastStatus = null;
  const unsub = onAuthChange((status) => {
    callCount++;
    lastStatus = status;
  });

  // It's just a setter, no unsubscribe. But verify it works.
  setFetchResponse(200, { access_token: "t", token_type: "bearer", user_id: "u", username: "x" });
  await login("x", "y");
  assert.equal(callCount, 1, "onAuthChange called once after login");
  assert.equal(lastStatus, true, "onAuthChange received true");

  logout();
  assert.equal(callCount, 2, "onAuthChange called again after logout");
  assert.equal(lastStatus, false, "onAuthChange received false");
}

console.log("Auth client tests passed.");
