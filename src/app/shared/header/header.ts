import { Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { SavedListings } from '../saved-listings';
import { RegistrationEntry } from '../profile/registration-entry';
import { MarketplaceClient } from '../marketplace-client';

@Component({
  imports: [RouterLink],
  selector: 'app-header',
  styleUrls: ['./header.css', './header-upper.css', './header-lower.css'],
  templateUrl: './header.html',
})
export class Header {
  private readonly router = inject(Router);
  protected readonly saved = inject(SavedListings);
  private readonly registration = inject(RegistrationEntry);
  private readonly api = inject(MarketplaceClient);
  protected readonly panels = [
    { id: 'cart', title: 'Cart', empty: 'Your cart is empty' },
    { id: 'favorites', title: 'Favorites', empty: 'Your favorites are empty' },
  ] as const;

  protected search(event: SubmitEvent, query: string): void {
    event.preventDefault();
    const q = query.trim();
    void this.router.navigate(['/allproducts'], { queryParams: q ? { q } : {} });
  }

  protected async openProfile(event: MouseEvent, mobileOpener?: HTMLElement): Promise<void> {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0)
      return;
    event.preventDefault();
    const opener = mobileOpener ?? (event.currentTarget as HTMLElement);
    await this.api.ready.catch(() => undefined);
    if (this.api.account()) await this.router.navigate(['/profile']);
    else this.registration.open({ opener });
  }
}
