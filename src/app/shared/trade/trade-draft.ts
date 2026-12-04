export interface TradeDraft {
  offered: string;
  cashSide: 'none' | 'mine' | 'theirs';
  amount: string;
  message: string;
}

export const emptyTradeDraft: TradeDraft = {
  offered: '',
  cashSide: 'none',
  amount: '',
  message: '',
};

const key = (user: string, listing: string) => `plata:trade-offer:${user}:${listing}`;

export function readTradeDraft(user: string, listing: string): TradeDraft {
  try {
    return (
      JSON.parse(sessionStorage.getItem(key(user, listing)) ?? 'null') ?? { ...emptyTradeDraft }
    );
  } catch {
    return { ...emptyTradeDraft };
  }
}

export function writeTradeDraft(user: string, listing: string, draft: TradeDraft): void {
  sessionStorage.setItem(key(user, listing), JSON.stringify(draft));
}

export function clearTradeDraft(user: string, listing: string): void {
  try {
    sessionStorage.removeItem(key(user, listing));
  } catch {
    // Storage access can change after the offer has already been sent.
  }
}

export function tradeOpen(
  listing: { type: string; status: string; tradeExpiresAt?: string } | undefined,
): boolean {
  return (
    !!listing &&
    listing.type !== 'Sale' &&
    listing.status === 'Available' &&
    Date.parse(listing.tradeExpiresAt ?? '') > Date.now()
  );
}
