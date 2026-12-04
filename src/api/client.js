import axios from 'axios';
import { connection } from '../lib/connection';
import { installMockSwitches, mockSwitchesEnabled } from './mockSwitches';

// Same-origin Sanctum SPA session: cookies + X-XSRF-TOKEN (axios reads the XSRF-TOKEN cookie).
export const http = axios.create({
  baseURL: '/',
  withCredentials: true,
  withXSRFToken: true,
  headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
  timeout: 15000,
});

// Test data for smart switches until the backend has them (MOCK_SWITCHES=true).
if (mockSwitchesEnabled()) installMockSwitches(http);

let unauthorizedHandler = () => {};
export function onUnauthorized(fn) {
  unauthorizedHandler = fn;
}

export function csrfCookie() {
  return http.get('/sanctum/csrf-cookie');
}

http.interceptors.response.use(
  (res) => {
    connection.reportServer(true);
    return res;
  },
  async (error) => {
    const status = error.response?.status;
    const config = error.config ?? {};

    // No response, or the proxy answered for a backend that is down.
    if (!error.response || [502, 504].includes(status) && !error.response.data?.code) {
      connection.reportServer(false);
    } else {
      connection.reportServer(true);
    }

    // CSRF token expired: fetch a fresh cookie and retry once.
    if (status === 419 && !config._csrfRetried) {
      config._csrfRetried = true;
      await csrfCookie();
      return http(config);
    }

    if (status === 401 && !config.skipAuthRedirect) {
      unauthorizedHandler();
    }

    return Promise.reject(toApiError(error));
  },
);

/** `err.code` values: the backend's error codes, plus `NETWORK_ERROR` set by this client. */
export const ERR = Object.freeze({
  NETWORK_ERROR: 'network_error',
  DEVICE_UNREACHABLE: 'device_unreachable',
  DEVICE_UNAUTHORIZED: 'device_unauthorized',
  DEVICE_REJECTED: 'device_rejected',
  DEVICE_NOT_FOUND: 'device_not_found',
  INVALID_PAIRING_CODE: 'invalid_pairing_code',
  PAIRING_LOCKED: 'pairing_locked',
  UNSUPPORTED_DEVICE_TYPE: 'unsupported_device_type',
});

export class ApiError extends Error {
  constructor({ message, status, code, errors, data, retryAfter }) {
    super(message);
    this.status = status;
    this.code = code;
    this.errors = errors ?? {};
    this.data = data ?? {};
    this.retryAfter = retryAfter;
  }
}

function toApiError(error) {
  if (!error.response) {
    return new ApiError({
      message: "Can't reach the local server",
      status: 0,
      code: ERR.NETWORK_ERROR,
    });
  }
  const { status, data = {}, headers = {} } = error.response;
  const retryHeader = Number(headers['retry-after']);
  return new ApiError({
    message: data.message || defaultMessage(status),
    status,
    code: data.code,
    errors: data.errors,
    data,
    retryAfter: data.retry_after ?? (Number.isFinite(retryHeader) ? retryHeader : undefined),
  });
}

function defaultMessage(status) {
  if (status === 404) return 'Not found';
  if (status === 429) return 'Too many attempts';
  if (status >= 500) return 'The server had a problem';
  return 'Something went wrong';
}

/** Laravel 422 `errors` → `{field: first message}`; `{}` for any other error. */
export function fieldErrors(err) {
  return Object.fromEntries(Object.entries(err?.errors ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
}

/** Human message for a device/backend error, tuned for the codes the backend returns. */
export function describeError(err, fallback = 'Something went wrong') {
  if (!err) return fallback;
  switch (err.code) {
    case ERR.NETWORK_ERROR:
      return "Can't reach the local server";
    case ERR.DEVICE_UNREACHABLE:
      return "Clock didn't respond";
    case ERR.DEVICE_UNAUTHORIZED:
      return 'Clock rejected the app — pair it again';
    case ERR.DEVICE_REJECTED:
      return err.message || 'Clock rejected the change';
    case ERR.UNSUPPORTED_DEVICE_TYPE:
      return 'This device type is not supported';
    case ERR.PAIRING_LOCKED:
      return 'Too many attempts';
    default:
      return err.message || fallback;
  }
}
