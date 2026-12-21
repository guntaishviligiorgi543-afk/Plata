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
  styleUrls: ['./header.css', './header-upper.css', './header-lower.css', './header-loading.css'],
  templateUrl: './header.html',
})
export class Header {
  private readonly router = inject(Router);
  private readonly registration = inject(RegistrationEntry);
  private readonly api = inject(MarketplaceClient);
  protected readonly saved = inject(SavedListings);
  protected readonly savedAdditions = this.saved.additions;
  protected readonly account = this.api.account;
  protected readonly headerLoading = signal(true);

  constructor() {
    void this.api.ready.then(
      () => this.headerLoading.set(false),
      () => this.headerLoading.set(false),
    );
  }
  protected readonly signingOut = signal(false);
  protected readonly signOutError = signal('');
  protected readonly searchQuery = signal('');
  protected readonly searchOpen = signal(false);
  protected readonly searchLoading = signal(false);
  protected readonly searchError = signal('');
  private readonly shopAuthOpener = signal<HTMLElement | null>(null);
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

  protected openShopAuth(event: MouseEvent, dialog: HTMLDialogElement, opener = event.currentTarget as HTMLElement): void {
    event.preventDefault();
    if (this.account()) {
      void this.router.navigate(['/chat']);
      return;
    }
    this.shopAuthOpener.set(opener);
    if (!dialog.open) dialog.showModal();
  }

  protected closeShopAuth(dialog: HTMLDialogElement): void {
    if (dialog.open) dialog.close();
    this.shopAuthOpener()?.focus({ preventScroll: true });
  }

  protected async cancelShopAuth(dialog: HTMLDialogElement): Promise<void> {
    if (!dialog.open || dialog.classList.contains('isClosing')) return;
    const reducedMotion = dialog.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reducedMotion && typeof dialog.animate === 'function') {
      dialog.classList.add('isClosing');
      await dialog.animate(
        [{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(36px)' }],
        { duration: 300, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' },
      ).finished.catch(() => undefined);
      dialog.classList.remove('isClosing');
    }
    this.closeShopAuth(dialog);
  }

  protected loginFromShopAuth(dialog: HTMLDialogElement): void {
    const opener = this.shopAuthOpener();
    this.closeShopAuth(dialog);
    if (opener) void this.openAuth('signin', opener);
  }

  protected closeShopAuthOnBackdrop(event: MouseEvent, dialog: HTMLDialogElement): void {
    if (event.target === dialog) void this.cancelShopAuth(dialog);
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

  protected openAuth(mode: AuthMode, opener: HTMLElement, menu?: HTMLElement): void {
    if (this.account()) return;
    this.registration.open({ mode, opener });
    menu?.hidePopover?.();
  }

  protected async signOut(menu: HTMLElement, opener: HTMLElement): Promise<void> {
    if (this.signingOut()) return;
    this.signingOut.set(true);
    this.signOutError.set('');
    try {
      await this.api.signOut();
      if (menu instanceof HTMLDetailsElement) {
        if (menu.open) {
          opener.focus();
          menu.open = false;
        }
      } else {
        menu.hidePopover();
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
