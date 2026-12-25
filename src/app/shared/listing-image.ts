import { Component, computed, inject, input, linkedSignal } from '@angular/core';
import { listingOwnedBy, ListingPhoto, MarketplaceListing } from './listings';
import { MarketplaceClient } from './marketplace-client';

@Component({
  selector: 'app-listing-image',
  template: `
    @if (source(); as image) {
      <img [src]="image" alt="" loading="lazy" (error)="reject(image)" />
    } @else if (!owned()) {
      <span>No photo</span>
    }
    @if (owned()) {
      <span class="ownedListingLabel">Owned</span>
    }
  `,
  host: { '[class.ownedListingPhoto]': 'owned()' },
  styles: `
    :host { display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; overflow: hidden; }
    img { display: block; width: 100%; height: 100%; min-height: 0; object-fit: contain; }
    span:not(.ownedListingLabel) { font-size: 0.875rem; }
  `,
})
export class ListingImage {
  readonly listing = input.required<MarketplaceListing>();
  readonly photo = input<ListingPhoto>();
  readonly preferGallery = input(false);
  readonly showOwnership = input(true);
  private readonly marketplace = inject(MarketplaceClient);
  protected readonly owned = computed(() =>
    this.showOwnership() && listingOwnedBy(this.listing(), this.marketplace.account()?.user.id),
  );
  private readonly failed = linkedSignal(() => {
    this.listing().id;
    return new Set<string>();
  });
  protected readonly source = computed(() => {
    const photos = this.listing().photos;
    const photo = this.photo() ?? photos?.find(({ isCover }) => isCover) ?? photos?.[0];
    const paths = this.preferGallery()
      ? [photo?.gallery_path, photo?.original_path, photo?.thumbnail_path]
      : [photo?.thumbnail_path, photo?.gallery_path, photo?.original_path];
    return paths.find((url) => url && !this.failed().has(url));
  });

  protected reject(url: string): void {
    this.failed.update((failed) => new Set(failed).add(url));
  }
}
