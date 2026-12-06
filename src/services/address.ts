import { API_BASE_URL } from './api';
import { apiFetch } from './http';

export async function fetchAddresses(userId: number) {
  const response = await apiFetch(`${API_BASE_URL}addresses/fetch?userId=${userId}`);
  return response.json();
}

export async function fetchStates() {
  const response = await apiFetch(`${API_BASE_URL}addresses/states`);
  return response.json();
}

export async function createAddress(payload: Record<string, unknown>) {
  const response = await apiFetch(`${API_BASE_URL}addresses/add`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return response.json();
}

/** Throws when the server reports failure, so screens show an error instead of a false success. */
async function jsonOrThrow(response: Response) {
  const json = await response.json();
  if (!response.ok || json?.success === false) {
    throw new Error(json?.statusMessage || `Request failed (${response.status})`);
  }
  return json;
}

export async function updateAddress(addressId: number, payload: Record<string, unknown>) {
  const response = await apiFetch(`${API_BASE_URL}addresses/update/${addressId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return jsonOrThrow(response);
}

export async function deleteAddress(addressId: number, updatedBy?: number) {
  const response = await apiFetch(`${API_BASE_URL}addresses/delete/${addressId}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ updatedBy: updatedBy ?? null }),
  });
  return jsonOrThrow(response);
}

/** All countries `{ code, name, id }` (India first). */
export async function fetchCountries() {
  const response = await apiFetch(`${API_BASE_URL}addresses/countries`);
  return response.json();
}

/** States of a country by ISO code (empty when the country has none on record). */
export async function fetchStatesByCountry(countryCode: string) {
  const response = await apiFetch(`${API_BASE_URL}addresses/states?countryCode=${encodeURIComponent(countryCode)}`);
  return response.json();
}

/** PIN / postal code → `{ matches: [{ countryCode, countryName, stateId, stateName, city }] }`, best match first. */
export async function lookupPostalCode(code: string, countryCode?: string) {
  const qs = `code=${encodeURIComponent(code)}${countryCode ? `&country=${encodeURIComponent(countryCode)}` : ''}`;
  const response = await apiFetch(`${API_BASE_URL}addresses/lookup-postal?${qs}`);
  return response.json();
}
