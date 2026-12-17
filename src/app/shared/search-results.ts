import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ListingImage } from './listing-image';
import { findListings, loadSearchListings } from './listing-search';
import { ListingTypeBadge } from './listing-type-badge';
import { MarketplaceListing } from './listings';
import { MarketplaceClient } from './marketplace-client';

@Component({
  selector: 'app-search-results',
  imports: [DecimalPipe, ListingImage, ListingTypeBadge, RouterLink],
  styleUrl: './catalog-card.css',
  styles: `
    main { width: min(92%, 1200px); min-height: 55vh; margin: 12px auto 48px; color: var(--market-ink); }
    h1 { font-family: 'Luckiest Guy', cursive; font-weight: 400; }
    ul {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 210px), 1fr));
      gap: 16px;
      padding: 0;
      list-style: none;
    }
    .productCard { position: relative; }
    .productDetails { grid-template-columns: minmax(0, 1fr); }
  `,
  template: `
    <main>
      <h1>Search results</h1>
      @if (loading()) {
        <p role="status">Searching listings…</p>
      } @else {
        @if (message()) {
          <p role="status">{{ message() }}</p>
        }
        @if (results().length) {
          <p>{{ results().length }} results for “{{ query() }}”</p>
          <ul>
            @for (listing of results(); track listing.id) {
              <li class="productCard">
                <app-listing-type-badge [type]="listing.type" />
                <a class="productLink" [routerLink]="['/details', listing.id]" [state]="{ returnTo: router.url }">
                  <app-listing-image class="productImage" [listing]="listing" />
                  <div class="productDetails productNamePrice">
                    <h2>{{ listing.title }}</h2>
                    @if (listing.type !== 'Trade') {
                      <strong>{{ listing.price | number: '1.0-2' }} GEL</strong>
                    }
                  </div>
                </a>
              </li>
            }
          </ul>
        } @else if (!message()) {
          <p>{{ query() ? 'No listings found.' : 'Enter a product name or type in the search bar.' }}</p>
        }
      }
    </main>
  `,
})
export class SearchResults {
  protected readonly router = inject(Router);
  private readonly params = toSignal(inject(ActivatedRoute).queryParamMap, { requireSync: true });
  private readonly listings = signal<MarketplaceListing[]>([]);
  protected readonly query = computed(() => this.params().get('q')?.trim() ?? '');
  protected readonly results = computed(() => findListings(this.listings(), this.query()));
  protected readonly loading = signal(true);
  protected readonly message = signal('');

  constructor() {
    void loadSearchListings(inject(MarketplaceClient))
      .then(({ listings, partial }) => {
        this.listings.set(listings);
        if (partial) this.message.set('Some listings could not be loaded.');
      })
      .catch(() => this.message.set('Listings could not be loaded.'))
      .finally(() => this.loading.set(false));
  }
}
