import { computed, Injectable, signal } from '@angular/core';
import { effect } from '@angular/core';
import { inject } from '@angular/core';
import { listingOwnedBy, listings, MarketplaceListing } from './listings';
import { isRemoteListing, MarketplaceClient } from './marketplace-client';

export type Collection = 'cart' | 'favorites';

@Injectable({ providedIn: 'root' })
export class SavedListings {
  private readonly marketplace = inject(MarketplaceClient);
  private readonly cartIds = signal(this.read('cart'));
  private readonly favoriteIds = signal<string[]>([]);
  readonly loading = signal(false);
  readonly failure = signal('');
  private owner = signal<string | null>(null);
  private generation = 0;
  private pending = new Set<string>();
  readonly unavailable = computed(() =>
    this.owner() === this.marketplace.account()?.user.id
      ? this.favoriteIds().filter((id) => !this.available().some((l) => l.id === id))
      : [],
  );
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
    if (!this.owner() || this.owner() !== this.marketplace.account()?.user.id) return [];
    return this.available().filter((listing) => this.favoriteIds().includes(listing.id) && !this.isOwned(listing));
  });

  constructor() {
    let previousUserId: string | null = null;
    effect(() => {
      const userId = this.marketplace.account()?.user.id ?? null;
      if (previousUserId === userId) return;
      if (previousUserId) this.clear('cart');
      previousUserId = userId;
      this.owner.set(userId);
      this.favoriteIds.set([]);
      this.failure.set('');
      this.pending = new Set();
      this.generation++;
      this.loading.set(false);
      if (userId && isRemoteListing(userId)) void this.refreshFavorites(userId);
    });
    const ids = [...new Set([...this.cartIds()])].filter(isRemoteListing);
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

  async refreshFavorites(user = this.marketplace.account()?.user.id) {
    if (!user || this.pending.size) return;
    const generation = ++this.generation;
    this.loading.set(true);
    this.failure.set('');
    try {
      const ids = await this.marketplace.favoriteIds(user);
      const items = await this.marketplace.profileListings(null, ids);
      if (generation !== this.generation) return;
      this.remote.update((rows) => [...rows.filter((r) => !ids.includes(r.id)), ...items]);
      this.favoriteIds.set(ids);
    } catch {
      if (generation === this.generation) this.failure.set('Could not load favorites.');
    } finally {
      if (generation === this.generation) this.loading.set(false);
    }
  }

  private async persist(user: string, id: string, add: boolean) {
    const pending = this.pending;
    pending.add(id);
    this.failure.set('');
    try {
      await this.marketplace.setFavorite(user, id, add);
    } catch {
      if (this.pending !== pending) return;
      this.favoriteIds.update((ids) => (add ? ids.filter((key) => key !== id) : [...ids, id]));
      this.failure.set('Could not update favorites. Try again.');
    } finally {
      pending.delete(id);
    }
  }

  toggle(collection: Collection, id: string, listing?: MarketplaceListing): boolean {
    if (this[collection]().some((item) => item.id === id)) {
      this.remove(collection, id);
      return false;
    }
    return this.add(collection, id, listing);
  }

  canAddToCart(listing: MarketplaceListing): boolean {
    return listing.status === 'Available' && listing.readable !== false && !this.isOwned(listing);
  }

  isOwned(listing: MarketplaceListing): boolean {
    return listingOwnedBy(listing, this.marketplace.account()?.user.id);
  }

  add(collection: Collection, id: string, listing?: MarketplaceListing): boolean {
    if (!this.marketplace.account()) return false;
    if (listing?.id === id && !listings.some((item) => item.id === id)) {
      this.cacheListing(listing);
    }
    const eligible = this.available().find((candidate) => candidate.id === id);
    if (!eligible || this.isOwned(eligible)) {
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
    this.remote.update((records) => [...records.filter(({ id }) => id !== listing.id), listing]);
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
    if (collection === 'favorites') {
      const user = this.marketplace.account()?.user.id;
      if (!user || this.loading()) return;
      const before = this.favoriteIds();
      const changes = [...before, ...ids].filter((id) => before.includes(id) !== ids.includes(id));
      if (changes.some((id) => this.pending.has(id))) return;
      this.favoriteIds.set(ids);
      for (const id of changes)
        if (isRemoteListing(id) && isRemoteListing(user))
          void this.persist(user, id, ids.includes(id));
      return;
    }
    this.ids(collection).set(ids);
    try {
      localStorage.setItem('plata:' + collection, JSON.stringify(ids));
    } catch {
      // Keep the collection usable in memory if storage is unavailable.
    }
  }
}
