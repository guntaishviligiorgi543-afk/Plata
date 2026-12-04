import { computed, Injectable, signal } from '@angular/core';
import { inject } from '@angular/core';
import { catalogTemplates, listings, MarketplaceListing, saleListings } from './listings';
import { isRemoteListing, MarketplaceClient } from './marketplace-client';

export type Collection = 'cart' | 'favorites';

const cartListings = [...saleListings, ...catalogTemplates];
const favoriteListings = [...listings, ...catalogTemplates];

@Injectable({ providedIn: 'root' })
export class SavedListings {
  private readonly cartIds = signal(this.read('cart'));
  private readonly favoriteIds = signal(this.read('favorites'));
  private readonly remoteCart = signal<MarketplaceListing[]>([]);

  readonly cart = computed(() =>
    [...cartListings, ...this.remoteCart()].filter(({ id }) => this.cartIds().includes(id)),
  );
  readonly favorites = computed(() =>
    favoriteListings.filter(
      ({ id, status }) => status === 'Available' && this.favoriteIds().includes(id),
    ),
  );

  constructor() {
    const ids = this.cartIds().filter(isRemoteListing);
    if (!ids.length) return;
    const marketplace = inject(MarketplaceClient);
    void marketplace.ready
      .then(() => Promise.allSettled(ids.map((id) => marketplace.listing(id))))
      .then((results) => {
        for (const result of results) {
          if (result.status === 'fulfilled' && result.value) this.cacheCartListing(result.value);
        }
      });
  }

  toggle(collection: Collection, id: string): void {
    if (this[collection]().some((listing) => listing.id === id)) {
      this.remove(collection, id);
      return;
    }
    this.add(collection, id);
  }

  add(collection: Collection, id: string, listing?: MarketplaceListing): boolean {
    if (collection === 'cart' && listing?.id === id) this.cacheCartListing(listing);
    const eligible =
      collection === 'cart' ? [...cartListings, ...this.remoteCart()] : favoriteListings;
    if (!eligible.some((listing) => listing.id === id && listing.status === 'Available'))
      return false;
    const ids = this.ids(collection)();
    if (!ids.includes(id)) this.save(collection, [...ids, id]);
    return true;
  }

  private cacheCartListing(listing: MarketplaceListing): void {
    this.remoteCart.update((records) => [
      ...records.filter(({ id }) => id !== listing.id),
      ...(listing.type !== 'Trade' && listing.status === 'Available' && !listing.isOwnListing
        ? [listing]
        : []),
    ]);
  }

  remove(collection: Collection, id: string): void {
    this.save(
      collection,
      this.ids(collection)().filter((savedId) => savedId !== id),
    );
  }

  private ids(collection: Collection) {
    return collection === 'cart' ? this.cartIds : this.favoriteIds;
  }

  private read(collection: Collection): string[] {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem('plata:' + collection) ?? '[]');
      return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  }

  private save(collection: Collection, ids: string[]): void {
    this.ids(collection).set(ids);
    try {
      localStorage.setItem('plata:' + collection, JSON.stringify(ids));
    } catch {
      // Keep the collection usable in memory if storage is unavailable.
    }
  }
}
