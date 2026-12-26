import { generateId } from './format';

const DEVICE_ID_KEY = 'sogo_osusu_device_id';
const DEVICE_NAME_KEY = 'sogo_osusu_device_name';

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return '';
  let id = window.localStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    id = generateId();
    window.localStorage.setItem(DEVICE_ID_KEY, id);
  }
  return id;
}

export function getDeviceName(): string {
  if (typeof window === 'undefined') return 'Unknown Device';
  const stored = window.localStorage.getItem(DEVICE_NAME_KEY);
  if (stored) return stored;

  const ua = window.navigator.userAgent || '';
  let os = 'Phone';
  if (/android/i.test(ua)) os = 'Android';
  else if (/iphone|ipad|ipod/i.test(ua)) os = 'iPhone';
  else if (/macintosh/i.test(ua)) os = 'Mac';
  else if (/windows/i.test(ua)) os = 'Windows';

  let browser = 'Browser';
  if (/edg/i.test(ua)) browser = 'Edge';
  else if (/chrome/i.test(ua) && !/edg/i.test(ua)) browser = 'Chrome';
  else if (/safari/i.test(ua) && !/chrome/i.test(ua)) browser = 'Safari';
  else if (/firefox/i.test(ua)) browser = 'Firefox';

  const name = `${os} • ${browser}`;
  window.localStorage.setItem(DEVICE_NAME_KEY, name);
  return name;
}

export function setCustomDeviceName(name: string): void {
  if (typeof window === 'undefined') return;
  const trimmed = name.trim();
  if (trimmed) {
    window.localStorage.setItem(DEVICE_NAME_KEY, trimmed);
  }
}
