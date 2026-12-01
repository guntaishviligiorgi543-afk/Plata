import { computed, Injectable, signal } from '@angular/core';
import { listings, saleListings } from './listings';

export type Collection = 'cart' | 'favorites';

@Injectable({ providedIn: 'root' })
export class SavedListings {
  private readonly cartIds = signal(this.read('cart'));
  private readonly favoriteIds = signal(this.read('favorites'));

  readonly cart = computed(() => saleListings.filter(({ id }) => this.cartIds().includes(id)));
  readonly favorites = computed(() =>
    listings.filter(({ id, status }) => status === 'Available' && this.favoriteIds().includes(id)),
  );

  toggle(collection: Collection, id: string): void {
    if (this[collection]().some((listing) => listing.id === id)) {
      this.remove(collection, id);
      return;
    }
    const eligible = collection === 'cart' ? saleListings : listings;
    if (eligible.some((listing) => listing.id === id && listing.status === 'Available')) {
      this.save(collection, [...this.ids(collection)(), id]);
    }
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
