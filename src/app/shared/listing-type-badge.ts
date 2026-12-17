import { Component, input } from '@angular/core';
import { MarketplaceListing } from './listings';

export const listingTypeLabels = { Sale: 'For sale', Trade: 'For trade', Both: 'Sale & trade' };

@Component({
  selector: 'app-listing-type-badge',
  host: { '[attr.data-type]': 'type()' },
  template: `{{ labels[type()] }}`,
  styles: `
    :host {
      position: absolute;
      z-index: 3;
      inset-block-start: 10px;
      inset-inline-end: 10px;
      --badge-color: #136144;
      padding: 4px 8px;
      border-radius: 999px;
      background: #fff;
      box-shadow: 0 1px 6px rgb(35 33 65 / 12%);
      color: var(--badge-color);
      font: 700 0.75rem/1.2 system-ui, sans-serif;
      white-space: nowrap;
      pointer-events: none;
    }

    :host([data-type='Trade']) { --badge-color: #146680; }
    :host([data-type='Both']) { --badge-color: var(--market-accent); }
  `,
})
export class ListingTypeBadge {
  readonly type = input.required<MarketplaceListing['type']>();
  protected readonly labels = listingTypeLabels;
}
