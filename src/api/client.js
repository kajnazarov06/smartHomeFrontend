import axios from 'axios';
import { connection } from '../lib/connection';

// Same-origin Sanctum SPA session: cookies + X-XSRF-TOKEN (axios reads the XSRF-TOKEN cookie).
export const http = axios.create({
  baseURL: '/',
  withCredentials: true,
  withXSRFToken: true,
  headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
  timeout: 15000,
});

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
  PRESS_EXPIRED: 'press_expired',
  INVALID_PAIRING_CODE: 'invalid_pairing_code',
  PAIRING_LOCKED: 'pairing_locked',
  UNSUPPORTED_DEVICE_TYPE: 'unsupported_device_type',
  INVITATION_INVALID: 'invitation_invalid',
  DEVICE_CONFLICT: 'device_conflict',
  DRIVER_TEST_RUNNING: 'driver_test_running',
  DRIVER_TEST_NOT_FOUND: 'driver_test_not_found',
  DRIVER_STREAM_UNAVAILABLE: 'driver_stream_unavailable',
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
  if (status === 403) return "You don't have permission to do that";
  if (status === 404) return 'Not found';
  if (status === 429) return 'Too many attempts';
  if (status >= 500) return 'The server had a problem';
  return 'Something went wrong';
}

/** Laravel 422 `errors` → `{field: first message}`; `{}` for any other error. */
export function fieldErrors(err) {
  return Object.fromEntries(Object.entries(err?.errors ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
}

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Clock didn't respond" / "Switch didn't respond": the text for `device_unreachable`. */
export const noResponseText = (noun = 'clock') => `${capitalize(noun)} didn't respond`;

/**
 * Human message for a device/backend error, tuned for the codes the backend returns. `noun` names the device in
 * device errors (`deviceNoun(device)`); it defaults to "clock".
 */
export function describeError(err, fallback = 'Something went wrong', noun = 'clock') {
  if (!err) return fallback;
  switch (err.code) {
    case ERR.NETWORK_ERROR:
      return "Can't reach the local server";
    case ERR.DEVICE_UNREACHABLE:
      return noResponseText(noun);
    case ERR.DEVICE_UNAUTHORIZED:
      return `${capitalize(noun)} rejected the app — pair it again`;
    case ERR.DEVICE_REJECTED:
      return err.message || `${capitalize(noun)} rejected the change`;
    case ERR.PRESS_EXPIRED:
      return `${capitalize(noun)} was busy, try again`;
    case ERR.UNSUPPORTED_DEVICE_TYPE:
      return 'This device type is not supported';
    case ERR.PAIRING_LOCKED:
      return 'Too many attempts';
    case ERR.DRIVER_TEST_RUNNING:
      return 'Another test is running on this device';
    case ERR.DEVICE_CONFLICT:
      return err.message || `${capitalize(noun)} is busy`;
    case ERR.INVITATION_INVALID:
      return 'This invitation link is invalid, expired or already used';
    default:
      return err.message || fallback;
  }
}
