import { API_BASE_URL } from './api';
import { apiFetch } from './http';

export async function fetchWishlist(userId: number) {
  const response = await apiFetch(`${API_BASE_URL}wishlist/fetch/${userId}`);
  return response.json();
}

export async function addToWishlist(payload: { userId: number; productId: number }) {
  const response = await apiFetch(`${API_BASE_URL}wishlist/add`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return response.json();
}

export async function removeFromWishlist(payload: { userId: number; productId: number }) {
  const response = await apiFetch(`${API_BASE_URL}wishlist/remove`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return response.json();
}
