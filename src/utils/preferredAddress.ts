import AsyncStorage from '@react-native-async-storage/async-storage';
import { LOCATION_STORAGE_KEY } from '../components/common/LocationSelectModal';

/**
 * The delivery address the customer picked (Home "location" selector or Checkout).
 * Saved on the phone as { label, addressId } — the server has no "default address" field,
 * so Cart / Checkout / Home all read this to stay on the same address.
 */
export async function getPreferredAddressId(): Promise<number | null> {
  try {
    const raw = await AsyncStorage.getItem(LOCATION_STORAGE_KEY);
    const id = raw ? Number(JSON.parse(raw)?.addressId) : NaN;
    return Number.isFinite(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

/** Same label format as the Home location selector. */
export function addressLabel(item: any): string {
  const line1 = String(item?.line1 || '').trim();
  const city = String(item?.cityName || '').trim();
  const state = String(item?.stateName || '').trim();
  const postal = String(item?.postal_code || '').trim();
  if (line1 && city) return `${line1}, ${city}`;
  if (line1 && postal) return `${line1}, ${postal}`;
  if (city && state) return `${city}, ${state}`;
  if (city && postal) return `${city} - ${postal}`;
  if (city) return city;
  if (postal) return `PIN ${postal}`;
  return 'Select Location';
}

export async function setPreferredAddress(item: any): Promise<void> {
  if (!item?.id) return;
  await AsyncStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify({ label: addressLabel(item), addressId: item.id })).catch(() => {});
}

/** The picked address when it still exists, else the first one. */
export function pickPreferredAddress<T extends { id?: any; isDefault?: any }>(list: T[], preferredId: number | null): T | undefined {
  if (!Array.isArray(list) || !list.length) return undefined;
  return (
    (preferredId ? list.find(a => Number(a.id) === preferredId) : undefined) ||
    list.find(a => a.isDefault) ||
    list[0]
  );
}
