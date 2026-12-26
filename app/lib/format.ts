// Formatting helpers tailored for Nigerian Osusu collectors (NGN ₦, WAT local dates)

const nairaFormatter = new Intl.NumberFormat('en-NG', {
  style: 'currency',
  currency: 'NGN',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const numberFormatter = new Intl.NumberFormat('en-NG', {
  maximumFractionDigits: 0,
});

/**
 * Formats an integer/number as Nigerian Naira, e.g., 2000 -> "₦2,000".
 */
export function formatNaira(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  // Normalize currency output to always use the ₦ symbol cleanly across browsers
  return nairaFormatter.format(safe).replace('NGN', '₦').replace(/\s+/g, '');
}

export function formatNumber(amount: number): string {
  return numberFormatter.format(Number.isFinite(amount) ? Math.round(amount) : 0);
}

/**
 * Returns local calendar date as YYYY-MM-DD (avoids UTC midnight rollover issues).
 */
export function toLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatShortDate(dateOrIso: string): string {
  if (!dateOrIso) return '';
  // Handle pure YYYY-MM-DD safely without timezone shift
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateOrIso)) {
    const [y, m, d] = dateOrIso.split('-').map(Number);
    const localDate = new Date(y, m - 1, d);
    return localDate.toLocaleDateString('en-NG', {
      day: 'numeric',
      month: 'short',
    });
  }
  const parsed = new Date(dateOrIso);
  if (Number.isNaN(parsed.getTime())) return dateOrIso;
  return parsed.toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
  });
}

export function formatTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleTimeString('en-NG', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatFullDateLabel(localDate: string): string {
  if (!localDate) return 'Today';
  const today = toLocalDateString();
  if (localDate === today) return 'Today';
  const [y, m, d] = localDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (localDate === toLocalDateString(yesterday)) return 'Yesterday';
  return dt.toLocaleDateString('en-NG', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'CU';
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback RFC4122-like v4 generator for older mobile WebViews
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
