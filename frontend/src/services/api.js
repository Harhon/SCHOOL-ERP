const base = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');

let accessToken = null;
let onUnauthorized = () => {};
let refreshPromise = null;

export function setAccessToken(token) {
  accessToken = token;
}

export function setUnauthorizedHandler(handler) {
  onUnauthorized = handler;
}

export function refreshSession() {
  if (refreshPromise) return refreshPromise;
  refreshPromise = fetch(`${base}/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
  })
    .then(async (res) => {
      if (!res.ok) return null;
      return res.json();
    })
    .finally(() => {
      refreshPromise = null;
    });
  return refreshPromise;
}

export async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);

  let res;
  try {
    res = await fetch(`${base}${path}`, {
      method: options.method || 'GET',
      body: options.body,
      headers,
      credentials: 'include',
      signal: options.signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    const error = new Error('Cannot reach the server');
    error.status = 0;
    throw error;
  }

  if (
    res.status === 401
    && !options.retried
    && !options.skipAuthRefresh
    && path !== '/auth/login'
  ) {
    const refreshed = await refreshSession();
    if (refreshed?.access_token) {
      accessToken = refreshed.access_token;
      return api(path, { ...options, retried: true });
    }
    accessToken = null;
    onUnauthorized();
  }

  if (res.status === 204) return null;
  if (options.rawResponse) {
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const error = new Error(errBody.error || 'Download failed');
      error.status = res.status;
      throw error;
    }
    return res;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || 'Request failed');
    error.status = res.status;
    error.details = data.errors;
    throw error;
  }
  return data;
}

export async function downloadFile(path, filename) {
  const res = await api(path, { rawResponse: true });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
