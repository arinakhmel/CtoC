import { apiPost } from '../../../lib/api';

/** POST /api/auth/forgot-password (api.md §4.6a). Answers 202 with no body, the same for a known and an unknown email. */
export const requestPasswordReset = (email: string) => apiPost<void>('/auth/forgot-password', { email });

/** POST /api/auth/reset-password (api.md §4.6a). Answers 204 with no body; no session is created. */
export const resetPassword = (token: string, password: string) => apiPost<void>('/auth/reset-password', { token, password });
