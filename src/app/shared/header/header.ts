import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MarketplaceListing } from '../listings';
import { ListingImage } from '../listing-image';
import { findListings, loadSearchListings } from '../listing-search';
import { listingTypeLabels } from '../listing-type-badge';
import { Cart } from '../cart/cart';
import { type AuthMode, RegistrationEntry } from '../profile/registration-entry';
import { MarketplaceClient } from '../marketplace-client';
import { SavedListings } from '../saved-listings';

@Component({
  imports: [Cart, DecimalPipe, ListingImage, RouterLink],
  selector: 'app-header',
  styleUrls: ['./header.css', './header-upper.css', './header-lower.css'],
  templateUrl: './header.html',
})
export class Header {
  private readonly router = inject(Router);
  private readonly registration = inject(RegistrationEntry);
  private readonly api = inject(MarketplaceClient);
  protected readonly saved = inject(SavedListings);
  protected readonly savedAdditions = this.saved.additions;
  protected readonly account = this.api.account;
  protected readonly signingOut = signal(false);
  protected readonly signOutError = signal('');
  protected readonly searchQuery = signal('');
  protected readonly searchOpen = signal(false);
  protected readonly searchLoading = signal(false);
  protected readonly searchError = signal('');
  protected readonly listingTypeLabels = listingTypeLabels;
  private readonly searchListings = signal<MarketplaceListing[] | null>(null);
  protected readonly searchResults = computed(() =>
    findListings(this.searchListings() ?? [], this.searchQuery()),
  );
  protected readonly searchPreview = computed(() => this.searchResults().slice(0, 10));
  protected readonly panels = [
    { id: 'cart', title: 'Cart' },
    { id: 'favorites', title: 'Favorites' },
  ] as const;

  protected openOnHover(event: PointerEvent, menu: HTMLDetailsElement): void {
    if (event.pointerType === 'mouse') menu.open = true;
  }

  protected closeOnHoverLeave(event: PointerEvent, menu: HTMLDetailsElement): void {
    if (event.pointerType === 'mouse' && !menu.querySelector('nav :focus-visible')) {
      menu.open = false;
    }
  }

  protected closeOnFocusLeave(event: FocusEvent, menu: HTMLDetailsElement): void {
    if (!menu.contains(event.relatedTarget as Node | null)) menu.open = false;
  }

  protected closeOnOutsideClick(event: MouseEvent, menu: HTMLDetailsElement): void {
    if (!event.composedPath().includes(menu)) menu.open = false;
  }

  protected search(event: SubmitEvent, query: string): void {
    event.preventDefault();
    this.updateSearch(query);
  }

  protected updateSearch(query: string): void {
    const wasOpen = this.searchOpen();
    this.searchQuery.set(query);
    this.searchOpen.set(!!query.trim());
    if (this.searchOpen() && (!wasOpen || !this.searchListings()) && !this.searchLoading()) {
      void this.loadSearchListings();
    }
  }

  protected closeSearchOnBlur(event: FocusEvent, search: HTMLElement): void {
    if (!search.contains(event.relatedTarget as Node | null)) this.searchOpen.set(false);
  }

  private async loadSearchListings(): Promise<void> {
    this.searchLoading.set(true);
    this.searchError.set('');
    try {
      const { listings, partial } = await loadSearchListings(this.api);
      this.searchListings.set(listings);
      if (partial) this.searchError.set('Some listings could not be loaded.');
    } catch {
      this.searchError.set('Listings could not be loaded. Try searching again.');
    } finally {
      this.searchLoading.set(false);
    }
  }

  protected async openAuth(mode: AuthMode, opener: HTMLElement): Promise<void> {
    await this.api.ready.catch(() => undefined);
    if (!this.account()) this.registration.open({ mode, opener });
  }

  protected async signOut(menu: HTMLDetailsElement, opener: HTMLElement): Promise<void> {
    if (this.signingOut()) return;
    this.signingOut.set(true);
    this.signOutError.set('');
    try {
      await this.api.signOut();
      if (menu.open) {
        opener.focus();
        menu.open = false;
      }
      await this.router.navigate(['/home']);
    } catch {
      this.signOutError.set('Could not sign out. Try again.');
    } finally {
      this.signingOut.set(false);
    }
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
