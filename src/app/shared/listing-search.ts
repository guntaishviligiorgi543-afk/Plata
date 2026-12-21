import { MarketplaceListing } from './listings';
import { MarketplaceClient } from './marketplace-client';

const saleSearch = new Set(['sale', 'for sale', 'sell', 'იყიდება']);
const tradeSearch = new Set(['trade', 'for trade', 'swap', 'იცვლება']);
const combinedSearch = new Set(['both', 'sale & trade', 'sale and trade', 'იყიდება და იცვლება']);

// Home search matches device identity only; the Header retains its listing-type shortcuts.
export function findProductListings(listings: readonly MarketplaceListing[], input: string) {
  const query = input.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!query || saleSearch.has(query) || tradeSearch.has(query) || combinedSearch.has(query)) return [];
  const words = query.split(' ');
  return listings.filter((listing) => {
    const text = [listing.title, listing.brand, listing.model].join(' ').toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export function findListings(listings: readonly MarketplaceListing[], input: string) {
  const query = input.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!query) return [];
  const words = query.split(' ');
  return listings.filter((listing) => {
    if (saleSearch.has(query)) return listing.type !== 'Trade';
    if (tradeSearch.has(query)) return listing.type !== 'Sale';
    if (combinedSearch.has(query)) return listing.type === 'Both';
    const text = [listing.title, listing.brand, listing.model].join(' ').toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export async function loadSearchListings(api: MarketplaceClient) {
  await api.ready;
  const [sale, trade] = await Promise.allSettled([api.saleCatalog(), api.tradeListings()]);
  if (sale.status === 'rejected' && trade.status === 'rejected') {
    throw new Error('Listings could not be loaded.');
  }
  const listings = new Map<string, MarketplaceListing>();
  for (const result of [sale, trade]) {
    if (result.status === 'fulfilled') {
      for (const listing of result.value) listings.set(listing.id, listing);
    }
  }
  return {
    listings: [...listings.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)),
    partial: sale.status === 'rejected' || trade.status === 'rejected',
  };
}
