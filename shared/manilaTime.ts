import type { ExpirationStatus } from './types';

export const MANILA_TIMEZONE = 'Asia/Manila';

export function getManilaToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: MANILA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function isValidYYYYMMDD(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function diffDaysYYYYMMDD(targetDateStr: string, referenceDateStr: string): number {
  const [ty, tm, td] = targetDateStr.split('-').map(Number);
  const [ry, rm, rd] = referenceDateStr.split('-').map(Number);
  const targetUtc = Date.UTC(ty, tm - 1, td);
  const refUtc = Date.UTC(ry, rm - 1, rd);
  return Math.round((targetUtc - refUtc) / 86_400_000);
}

export function computeExpirationState(
  expirationDateStr: string,
  quantity: number,
  referenceDateStr: string = getManilaToday()
): {
  daysRemaining: number;
  expirationStatus: ExpirationStatus;
  isAvailable: boolean;
  productStatus: string;
} {
  const daysRemaining = diffDaysYYYYMMDD(expirationDateStr, referenceDateStr);

  if (daysRemaining <= 0) {
    return {
      daysRemaining,
      expirationStatus: 'EXPIRED',
      isAvailable: false,
      productStatus: 'Expired',
    };
  }

  if (daysRemaining <= 10) {
    return {
      daysRemaining,
      expirationStatus: 'EXPIRING_SOON',
      isAvailable: quantity > 0,
      productStatus: quantity > 0 ? 'Expiring Soon' : 'Out of Stock',
    };
  }

  return {
    daysRemaining,
    expirationStatus: 'AVAILABLE',
    isAvailable: quantity > 0,
    productStatus: quantity > 0 ? 'Available' : 'Out of Stock',
  };
}

export function getManilaWeekRange(todayStr: string = getManilaToday()): {
  start: string;
  end: string;
} {
  const [y, m, d] = todayStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayOfWeek = dt.getUTCDay(); // 0=Sun, 1=Mon, ...
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(dt.getTime() + diffToMonday * 86_400_000);
  const sunday = new Date(monday.getTime() + 6 * 86_400_000);
  return {
    start: monday.toISOString().slice(0, 10),
    end: sunday.toISOString().slice(0, 10),
  };
}

export function getManilaMonthRange(todayStr: string = getManilaToday()): {
  start: string;
  end: string;
} {
  const [y, m] = todayStr.split('-').map(Number);
  const start = `${y}-${String(m).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { start, end };
}

export function getLast12MonthsManila(
  todayStr: string = getManilaToday()
): Array<{ monthKey: string; label: string }> {
  const [y, m] = todayStr.split('-').map(Number);
  const months: Array<{ monthKey: string; label: string }> = [];
  const monthNames = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];

  for (let i = 11; i >= 0; i--) {
    const dt = new Date(Date.UTC(y, m - 1 - i, 1));
    const yy = dt.getUTCFullYear();
    const mm = dt.getUTCMonth();
    months.push({
      monthKey: `${yy}-${String(mm + 1).padStart(2, '0')}`,
      label: `${monthNames[mm]} ${yy}`,
    });
  }
  return months;
}

export function formatPHP(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatManilaDate(dateStr: string): string {
  if (!isValidYYYYMMDD(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: MANILA_TIMEZONE,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(dt);
}

export function formatManilaTimestamp(epochMs: number): {
  date: string;
  time: string;
  dateKey: string;
} {
  const dt = new Date(epochMs);
  const date = new Intl.DateTimeFormat('en-PH', {
    timeZone: MANILA_TIMEZONE,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(dt);
  const time = new Intl.DateTimeFormat('en-PH', {
    timeZone: MANILA_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(dt);
  const dateKey = new Intl.DateTimeFormat('en-CA', {
    timeZone: MANILA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt);
  return { date, time, dateKey };
}
