export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request(path, { method = 'GET', accessToken, body, signal } = {}) {
  const headers = {
    Accept: 'application/json',
  };

  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  let encodedBody;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    encodedBody = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: encodedBody,
      signal,
    });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw err;
    }
    throw new ApiError(
      0,
      'network_error',
      'Could not reach the server. Check your connection and try again.'
    );
  }

  let payload = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    payload = await response.json();
  }

  if (!response.ok) {
    const code = payload?.error?.code || 'request_failed';
    const message =
      payload?.error?.message || `Request failed with HTTP ${response.status}.`;
    throw new ApiError(response.status, code, message);
  }

  return payload;
}

export function fetchMe(accessToken, signal) {
  return request('/api/me', { method: 'GET', accessToken, signal });
}

export function createProfile(accessToken, data) {
  return request('/api/me', { method: 'POST', accessToken, body: data });
}

export function updateProfile(accessToken, data) {
  return request('/api/me', { method: 'PATCH', accessToken, body: data });
}

// Student workshops & booking stubs
export function listWorkshops(accessToken, signal) {
  return request('/api/workshops', { method: 'GET', accessToken, signal });
}

export function getWorkshop(accessToken, workshopId, signal) {
  return request(`/api/workshops/${workshopId}`, {
    method: 'GET',
    accessToken,
    signal,
  });
}

export function bookWorkshopSeat(accessToken, workshopId) {
  return request(`/api/workshops/${workshopId}/book`, {
    method: 'POST',
    accessToken,
  });
}

export function cancelWorkshopBooking(accessToken, workshopId) {
  return request(`/api/workshops/${workshopId}/cancel`, {
    method: 'POST',
    accessToken,
  });
}

// Admin workshops & bookings
export function listAdminWorkshops(accessToken, signal) {
  return request('/api/admin/workshops', { method: 'GET', accessToken, signal });
}

export function createAdminWorkshop(accessToken, data) {
  return request('/api/admin/workshops', {
    method: 'POST',
    accessToken,
    body: data,
  });
}

export function updateAdminWorkshop(accessToken, workshopId, data) {
  return request(`/api/admin/workshops/${workshopId}`, {
    method: 'PATCH',
    accessToken,
    body: data,
  });
}

export function listAdminWorkshopBookings(accessToken, workshopId, signal) {
  return request(`/api/admin/workshops/${workshopId}/bookings`, {
    method: 'GET',
    accessToken,
    signal,
  });
}

export function approveAdminBooking(accessToken, bookingId) {
  return request(`/api/admin/bookings/${bookingId}/approve`, {
    method: 'POST',
    accessToken,
  });
}

export function rejectAdminBooking(accessToken, bookingId) {
  return request(`/api/admin/bookings/${bookingId}/reject`, {
    method: 'POST',
    accessToken,
  });
}
