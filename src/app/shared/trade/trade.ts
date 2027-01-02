import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MarketplaceListing } from '../listings';
import { ListingImage } from '../listing-image';
import { ListingTypeBadge } from '../listing-type-badge';
import { MarketplaceClient } from '../marketplace-client';
import { liveTradeListings } from '../listing-deadline-clock';

@Component({
  imports: [ListingImage, ListingTypeBadge, RouterLink],
  selector: 'app-trade',
  styleUrl: './trade.css',
  templateUrl: './trade.html',
})
export class Trade {
  private readonly api = inject(MarketplaceClient);
  private readonly catalog = signal<MarketplaceListing[]>([]);
  protected readonly listings = liveTradeListings(this.catalog);
  protected readonly status = signal('Loading trade listings…');

  constructor() {
    void this.load();
  }

  protected async load(): Promise<void> {
    this.status.set('Loading trade listings…');
    try {
      await this.api.ready;
      this.catalog.set(await this.api.tradeListings());
      this.status.set('');
    } catch {
      this.status.set('Trade listings could not be loaded.');
    }
  }
}
