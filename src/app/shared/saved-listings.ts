import { computed, Injectable, signal } from '@angular/core';
import { effect } from '@angular/core';
import { inject } from '@angular/core';
import { listings, MarketplaceListing } from './listings';
import { isRemoteListing, MarketplaceClient } from './marketplace-client';

export type Collection = 'cart' | 'favorites';

@Injectable({ providedIn: 'root' })
export class SavedListings {
  private readonly marketplace = inject(MarketplaceClient);
  private readonly cartIds = signal(this.read('cart'));
  private readonly favoriteIds = signal(this.read('favorites'));
  private readonly additionCounts = signal({ cart: 0, favorites: 0 });
  readonly additions = this.additionCounts.asReadonly();
  private readonly remote = signal<MarketplaceListing[]>([]);
  private readonly available = computed(() =>
    [...listings, ...this.remote()].filter(
      ({ status, readable }) => status === 'Available' && readable !== false,
    ),
  );

  readonly cart = computed(() => {
    if (!this.marketplace.account()) return [];
    return this.available().filter(
      (listing) => this.cartIds().includes(listing.id) && this.canAddToCart(listing),
    );
  });
  readonly favorites = computed(() => {
    if (!this.marketplace.account()) return [];
    return this.available().filter(({ id }) => this.favoriteIds().includes(id));
  });

  constructor() {
    let previousUserId: string | null = null;
    effect(() => {
      const userId = this.marketplace.account()?.user.id ?? null;
      if (previousUserId && !userId) {
        this.clear('cart');
        this.clear('favorites');
      }
      previousUserId = userId;
    });
    const ids = [...new Set([...this.cartIds(), ...this.favoriteIds()])].filter(isRemoteListing);
    if (!ids.length) return;
    void this.marketplace.ready
      .then(() => Promise.allSettled(ids.map((id) => this.marketplace.listing(id))))
      .then((results) => {
        for (const result of results) {
          if (result.status === 'fulfilled' && result.value) this.cacheListing(result.value);
        }
      })
      .catch(() => undefined);
  }

  toggle(collection: Collection, id: string, listing?: MarketplaceListing): boolean {
    if (this[collection]().some((item) => item.id === id)) {
      this.remove(collection, id);
      return false;
    }
    return this.add(collection, id, listing);
  }

  canAddToCart(listing: MarketplaceListing): boolean {
    return listing.status === 'Available' && listing.readable !== false;
  }

  add(collection: Collection, id: string, listing?: MarketplaceListing): boolean {
    if (!this.marketplace.account()) return false;
    if (listing?.id === id && !listings.some((item) => item.id === id)) {
      this.cacheListing(listing);
    }
    const eligible = this.available().find((candidate) => candidate.id === id);
    if (!eligible || (collection === 'cart' && !this.canAddToCart(eligible))) {
      return false;
    }
    const ids = this.ids(collection)();
    if (!ids.includes(id)) {
      this.save(collection, [...ids, id]);
      this.additionCounts.update((counts) => ({ ...counts, [collection]: counts[collection] + 1 }));
    }
    return true;
  }

  private cacheListing(listing: MarketplaceListing): void {
    this.remote.update((records) => [
      ...records.filter(({ id }) => id !== listing.id),
      listing,
    ]);
  }

  remove(collection: Collection, id: string): void {
    this.save(
      collection,
      this.ids(collection)().filter((savedId) => savedId !== id),
    );
  }

  clear(collection: Collection): void {
    this.save(collection, []);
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
