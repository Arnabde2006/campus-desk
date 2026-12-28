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
    let message =
      payload?.error?.message || `Request failed with HTTP ${response.status}.`;
    if (response.status === 429) {
      const retryAfterHeader = response.headers.get('Retry-After');
      const parsedSeconds = Number.parseInt(String(retryAfterHeader || ''), 10);
      if (Number.isFinite(parsedSeconds) && parsedSeconds > 0) {
        message = `Too many attempts. Try again in ${parsedSeconds} seconds.`;
      } else if (!payload?.error?.message) {
        message = 'Too many attempts. Try again in 60 seconds.';
      }
    }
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

export function getAdminBookingForCheckin(accessToken, bookingId, signal) {
  return request(`/api/admin/bookings/${bookingId}`, {
    method: 'GET',
    accessToken,
    signal,
  });
}

export function markBookingAttended(accessToken, bookingId) {
  return request(`/api/admin/bookings/${bookingId}/attend`, {
    method: 'POST',
    accessToken,
  });
}

// Student activity
export function getMyActivity(accessToken, signal) {
  return request('/api/me/activity', { method: 'GET', accessToken, signal });
}

// Student events & submissions
export function listEvents(accessToken, signal) {
  return request('/api/events', { method: 'GET', accessToken, signal });
}

export function getEvent(accessToken, eventId, signal) {
  return request(`/api/events/${eventId}`, {
    method: 'GET',
    accessToken,
    signal,
  });
}

export function applyToEvent(accessToken, eventId) {
  return request(`/api/events/${eventId}/apply`, {
    method: 'POST',
    accessToken,
  });
}

export function requestSubmissionUploadUrl(accessToken, eventId, data) {
  return request(`/api/events/${eventId}/submission/upload-url`, {
    method: 'POST',
    accessToken,
    body: data,
  });
}

export async function uploadFileToSignedUrl(signedUrl, file) {
  let response;
  try {
    response = await fetch(signedUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': file.type,
      },
      body: file,
    });
  } catch {
    throw new ApiError(
      0,
      'upload_network_error',
      'File upload failed due to a network error. Please try again.'
    );
  }

  if (!response.ok) {
    throw new ApiError(
      response.status,
      'upload_failed',
      `File upload failed (HTTP ${response.status}). Check file type (PDF/PNG/JPG/WebP) and size (max 2 MB).`
    );
  }
}

export function finalizeSubmission(accessToken, eventId, data) {
  return request(`/api/events/${eventId}/submission`, {
    method: 'POST',
    accessToken,
    body: data,
  });
}

export function getOwnSubmissionFileUrl(accessToken, eventId) {
  return request(`/api/events/${eventId}/submission/file-url`, {
    method: 'GET',
    accessToken,
  });
}

export function getEventResults(accessToken, eventId, signal) {
  return request(`/api/events/${eventId}/results`, {
    method: 'GET',
    accessToken,
    signal,
  });
}

// Admin events, applicants, judging & publishing
export function listAdminEvents(accessToken, signal) {
  return request('/api/admin/events', { method: 'GET', accessToken, signal });
}

export function createAdminEvent(accessToken, data) {
  return request('/api/admin/events', {
    method: 'POST',
    accessToken,
    body: data,
  });
}

export function updateAdminEvent(accessToken, eventId, data) {
  return request(`/api/admin/events/${eventId}`, {
    method: 'PATCH',
    accessToken,
    body: data,
  });
}

export function listAdminEventApplicants(accessToken, eventId, signal) {
  return request(`/api/admin/events/${eventId}/applicants`, {
    method: 'GET',
    accessToken,
    signal,
  });
}

export function getAdminEventJudging(accessToken, eventId, signal) {
  return request(`/api/admin/events/${eventId}/judging`, {
    method: 'GET',
    accessToken,
    signal,
  });
}

export function getAdminSubmissionFileUrl(accessToken, submissionId) {
  return request(`/api/admin/submissions/${submissionId}/file-url`, {
    method: 'GET',
    accessToken,
  });
}

export function upsertSubmissionScore(accessToken, submissionId, score) {
  return request(`/api/admin/submissions/${submissionId}/score`, {
    method: 'PUT',
    accessToken,
    body: { score },
  });
}

export function publishEventResults(accessToken, eventId) {
  return request(`/api/admin/events/${eventId}/publish`, {
    method: 'POST',
    accessToken,
  });
}

// Head-admin team management
export function listAdminTeam(accessToken, signal) {
  return request('/api/admin/team', { method: 'GET', accessToken, signal });
}

export function lookupTeamUser(accessToken, email) {
  const query = encodeURIComponent(email.trim().toLowerCase());
  return request(`/api/admin/team/lookup?email=${query}`, {
    method: 'GET',
    accessToken,
  });
}

export function addCoordinator(accessToken, data) {
  return request('/api/admin/team/coordinators', {
    method: 'POST',
    accessToken,
    body: data,
  });
}

export function updateCoordinatorPermissions(accessToken, userId, permissions) {
  return request(`/api/admin/team/coordinators/${userId}`, {
    method: 'PATCH',
    accessToken,
    body: { permissions },
  });
}

export function removeCoordinator(accessToken, userId) {
  return request(`/api/admin/team/coordinators/${userId}`, {
    method: 'DELETE',
    accessToken,
  });
}

// Notices
export function listNotices(accessToken, signal) {
  return request('/api/notices', { method: 'GET', accessToken, signal });
}

export function listAdminNotices(accessToken, signal) {
  return request('/api/admin/notices', { method: 'GET', accessToken, signal });
}

export function createAdminNotice(accessToken, data) {
  return request('/api/admin/notices', {
    method: 'POST',
    accessToken,
    body: data,
  });
}

export function updateAdminNotice(accessToken, noticeId, data) {
  return request(`/api/admin/notices/${noticeId}`, {
    method: 'PATCH',
    accessToken,
    body: data,
  });
}

export function deleteAdminNotice(accessToken, noticeId) {
  return request(`/api/admin/notices/${noticeId}`, {
    method: 'DELETE',
    accessToken,
  });
}
