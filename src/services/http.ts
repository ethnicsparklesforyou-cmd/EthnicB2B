/**
 * fetch() with a timeout and safe JSON parsing, used by every API service.
 *
 * - Requests that hang are aborted after `timeoutMs`, so spinners never run forever.
 * - When the server answers with something that is not JSON (e.g. an HTML 502 page from the proxy),
 *   `response.json()` returns `{ success: false, status, statusMessage }` instead of throwing, so the
 *   screen shows "Server error (502)…" rather than a misleading "Network error".
 */
export const DEFAULT_TIMEOUT_MS = 20000;

export class RequestTimeoutError extends Error {
  constructor() {
    super('The server is taking too long to respond. Please check your internet connection and try again.');
    this.name = 'RequestTimeoutError';
  }
}

export async function apiFetch(input: string, init: RequestInit = {}, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<Response> {
  const controller = !init.signal && typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timedOut = false;
  const timer = controller
    ? setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs)
    : null;

  let response: Response;
  try {
    response = await fetch(input, controller ? { ...init, signal: controller.signal } : init);
  } catch (err) {
    if (timedOut) throw new RequestTimeoutError();
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }

  const readText = response.text.bind(response);
  (response as any).json = async () => {
    const text = await readText();
    try {
      return JSON.parse(text);
    } catch {
      return {
        success: false,
        status: response.status,
        statusMessage: response.ok
          ? 'Unexpected response from the server. Please try again.'
          : `Server error (${response.status}). Please try again in a moment.`,
        data: null,
      };
    }
  };
  return response;
}
