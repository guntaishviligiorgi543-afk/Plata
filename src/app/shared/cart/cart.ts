import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ListingImage } from '../listing-image';
import { categories, MarketplaceListing } from '../listings';
import { MarketplaceClient } from '../marketplace-client';
import { RegistrationEntry } from '../profile/registration-entry';
import { Collection, SavedListings } from '../saved-listings';

@Component({
  imports: [DecimalPipe, ListingImage, RouterLink],
  selector: 'app-cart',
  styleUrl: './cart.css',
  templateUrl: './cart.html',
  host: { '[class.standalone]': '!collection()' },
})
export class Cart {
  readonly collection = input<Collection>();
  readonly dismissed = output<void>();
  private readonly routeCollection: Collection = inject(ActivatedRoute).snapshot.data['collection'] === 'favorites'
    ? 'favorites'
    : 'cart';
  protected readonly kind = computed(() => this.collection() ?? this.routeCollection);
  protected readonly saved = inject(SavedListings);
  protected readonly items = computed(() => this.saved[this.kind()]());
  protected readonly categories = new Map(categories.map((c) => [c.id, c]));
  protected readonly contacting = signal('');
  protected readonly failed = signal('');
  private readonly api = inject(MarketplaceClient);
  private readonly registration = inject(RegistrationEntry);
  private readonly router = inject(Router);

  protected continueShopping(): void {
    this.dismissed.emit();
    void this.router.navigate(['/allproducts']);
  }

  protected canContact(item: MarketplaceListing): boolean {
    return !!item.ownerId && item.ownerId !== this.api.account()?.user.id;
  }

  protected async contact(item: MarketplaceListing, opener: HTMLElement) {
    if (!item.ownerId || !this.canContact(item) || this.contacting()) return;
    if (item.type !== 'Trade') {
      await this.router.navigate(['/details', item.id], { queryParams: { buy: '1' } });
      return;
    }
    this.contacting.set(item.id);
    this.failed.set('');
    try {
      await this.api.ready;
      const user = this.api.account()?.user.id;
      if (!user) {
        this.registration.open({ mode: 'signin', opener });
        return;
      }
      if (user === item.ownerId) return;
      const conversation = await this.api.conversation(item.id, user, item.ownerId);
      await this.router.navigate(['/chat'], { queryParams: { conversation } });
    } catch {
      this.failed.set(item.id);
    } finally {
      this.contacting.set('');
    }
  }
}
