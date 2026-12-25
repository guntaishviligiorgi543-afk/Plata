const confirmationWindow = 72 * 60 * 60 * 1000;

export function confirmationDeadline(firstConfirmedAt: number): number | null {
  return Number.isFinite(firstConfirmedAt) ? firstConfirmedAt + confirmationWindow : null;
}

export function tradeDisplayStatus(
  status: string,
  responseDeadline: string,
  receiptDeadline: number | null,
  now: number,
): string {
  if (status === 'pending' && Date.parse(responseDeadline) <= now) return 'expired';
  if (status !== 'accepted') return status;
  return receiptDeadline !== null && receiptDeadline <= now
    ? 'confirmation overdue'
    : 'awaiting confirmation';
}

export function confirmationTimeLeft(deadline: number | null, now: number): string | null {
  if (deadline === null || deadline <= now) return null;
  const minutes = Math.ceil((deadline - now) / 60000);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}
