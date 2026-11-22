import { apiFetch, RequestTimeoutError } from '../src/services/http';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  jest.useRealTimers();
});

const fakeResponse = (status: number, body: string) =>
  ({ ok: status >= 200 && status < 300, status, text: async () => body } as any);

test('normal JSON is returned as before', async () => {
  globalThis.fetch = jest.fn(async () => fakeResponse(200, '{"success":true,"data":{"x":1}}')) as any;
  const res = await apiFetch('https://api/x');
  expect(res.ok).toBe(true);
  expect(await res.json()).toEqual({ success: true, data: { x: 1 } });
});

test('HTML 502 page → readable server error instead of a JSON crash', async () => {
  globalThis.fetch = jest.fn(async () => fakeResponse(502, '<html><body>Bad Gateway</body></html>')) as any;
  const res = await apiFetch('https://api/x');
  const json = await res.json();
  expect(json.success).toBe(false);
  expect(json.status).toBe(502);
  expect(json.statusMessage).toMatch(/Server error \(502\)/);
});

test('a hanging request is aborted after the timeout', async () => {
  globalThis.fetch = jest.fn(
    (_url: string, init: any) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('Aborted')));
      }),
  ) as any;
  await expect(apiFetch('https://api/slow', {}, 50)).rejects.toBeInstanceOf(RequestTimeoutError);
});

test('a caller-provided signal is respected (no extra timer)', async () => {
  const controller = new AbortController();
  globalThis.fetch = jest.fn(async (_u: string, init: any) => {
    expect(init.signal).toBe(controller.signal);
    return fakeResponse(200, '{}');
  }) as any;
  await apiFetch('https://api/x', { signal: controller.signal });
});
