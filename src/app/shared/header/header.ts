import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { SavedListings } from '../saved-listings';
import { type AuthMode, RegistrationEntry } from '../profile/registration-entry';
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
  protected readonly account = this.api.account;
  protected readonly signingOut = signal(false);
  protected readonly signOutError = signal('');
  protected readonly panels = [
    { id: 'cart', title: 'Cart', empty: 'Your cart is empty' },
    { id: 'favorites', title: 'Favorites', empty: 'Your favorites are empty' },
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
    const q = query.trim();
    void this.router.navigate(['/allproducts'], { queryParams: q ? { q } : {} });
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
