// Browser sessions authenticate exclusively via the server-managed HttpOnly
// session cookie sent automatically with credentials: 'same-origin'.
// Custom X-Requested-With header reinforces same-origin CSRF protection.
export const applyAuth = (): Record<string, string> => ({
  'X-Requested-With': 'ignis',
});

// Remove any legacy pre-v1.1.0 tokens left in localStorage.
export const clearLegacyAuthStorage = (): void => {
  try {
    localStorage.removeItem('token');
    localStorage.removeItem('refreshToken');
  } catch {
    // Ignore storage access errors in restricted browsing contexts.
  }
};
