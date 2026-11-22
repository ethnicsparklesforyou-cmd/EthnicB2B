import { API_BASE_URL } from './api';
import { apiFetch } from './http';

export async function updateUser(userId: number, payload: Record<string, unknown>) {
  const response = await apiFetch(`${API_BASE_URL}users/${userId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return response.json();
}

export async function resetPassword(userId: number, payload: { currentPassword: string; newPassword: string }) {
  const response = await apiFetch(`${API_BASE_URL}users/${userId}/reset-password`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return response.json();
}

export async function deleteAccount(userId: number) {
  const response = await apiFetch(`${API_BASE_URL}users/${userId}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
  });
  return response.json();
}

