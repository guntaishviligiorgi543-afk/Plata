import { computed, effect, signal } from '@angular/core';
import type { MarketplaceListing } from './listings';

export function listingDeadlineClock(deadlines: () => readonly number[]) {
  const clock = signal(Date.now());
  effect((onCleanup) => {
    const now = Math.max(clock(), Date.now());
    const next = deadlines().reduce(
      (nearest, deadline) => deadline > now ? Math.min(nearest, deadline) : nearest,
      Infinity,
    );
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(
      () => clock.set(Date.now()),
      Math.min(2_147_483_647, Math.max(0, next - Date.now() + 1)),
    );
    onCleanup(() => clearTimeout(timer));
  });
  return clock.asReadonly();
}

export function liveTradeListings(listings: () => readonly MarketplaceListing[]) {
  const deadline = (listing: MarketplaceListing) =>
    listing.type === 'Sale' ? NaN : Date.parse(listing.tradeExpiresAt ?? '');
  const clock = listingDeadlineClock(() => listings().map(deadline));
  return computed(() => {
    const now = Math.max(clock(), Date.now());
    return listings().filter(listing => !(deadline(listing) <= now));
  });
}
