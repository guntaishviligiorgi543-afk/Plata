import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { computed, effect, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { MarketplaceListing } from '../listings';
import { ProfileTrade, Review, marketplaceError } from '../marketplace-client';
import { ListingImage } from '../listing-image';
import { ListingTypeBadge } from '../listing-type-badge';
import { SavedListings } from '../saved-listings';
import { priceInTetri } from '../price';
import { Component, afterNextRender, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { isRemoteListing, MarketplaceClient } from '../marketplace-client';
import { RegistrationEntry } from './registration-entry';

@Component({
  selector: 'app-profile',
  templateUrl: './profile.html',
  imports: [FormsModule, RouterLink, DatePipe, DecimalPipe, ListingImage, ListingTypeBadge],
  styleUrls: ['../catalog-card.css', './profile.css'],
})
export class Profile {
  protected readonly api = inject(MarketplaceClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly entry = inject(RegistrationEntry);
  protected readonly error = signal('');

  protected saved = inject(SavedListings);
  private params = toSignal(this.route.paramMap, { requireSync: true });
  private query = toSignal(this.route.queryParamMap, { requireSync: true });
  protected publicId = computed(() => this.params().get('id'));
  protected tabs = computed(() =>
    this.publicId()
      ? ['Listings', 'Reviews']
      : ['My Listings', 'My Trades', 'Favorites', 'Reviews', 'Settings'],
  );
  protected key = (label: string) => label.toLowerCase().replace('my ', '');
  protected tab = computed(
    () => this.tabs().find((t) => this.key(t) === this.query().get('tab')) ?? this.tabs()[0],
  );
  protected person = signal<{ name: string; city: string; avatar: string } | null>(null);
  protected summary = signal<{ review_count: number; average_rating: number | null } | null>(null);
  protected items = signal<MarketplaceListing[]>([]);
  protected trades = signal<ProfileTrade[]>([]);
  protected reviews = signal<Review[]>([]);
  protected filter = signal('All');
  protected loading = signal(true);
  protected saving = signal(false);
  protected notice = signal('');
  protected edit = signal<MarketplaceListing | null>(null);
  protected file?: File;
  protected name = '';
  protected city = '';
  protected password = '';
  protected title = '';
  protected description = '';
  protected price = '';
  private refresh = signal(0);
  private version = 0;
  protected user = computed(() => this.api.account()?.user.id);
  protected visibleItems = computed(() =>
    this.tab() === 'Favorites'
      ? this.saved.favorites()
      : this.items().filter(
          (i) =>
            this.filter() === 'All' ||
            i.status === (this.filter() === 'Active' ? 'Available' : 'Draft'),
        ),
  );
  protected visibleTrades = computed(() =>
    this.trades().filter(
      (t) =>
        this.filter() === 'All' ||
        (this.filter() === 'Completed'
          ? t.status === 'completed'
          : ['pending', 'accepted'].includes(t.status)),
    ),
  );
  protected retry() {
    this.refresh.update((n) => n + 1);
  }
  private async load(id: string | null | undefined, tab: string, own: boolean, version: number) {
    this.loading.set(true);
    this.error.set('');
    this.edit.set(null);
    this.password = '';
    this.file = undefined;
    this.filter.set('All');
    this.items.set([]);
    this.trades.set([]);
    this.reviews.set([]);
    this.summary.set(null);
    try {
      if (!id) {
        this.person.set(null);
        return;
      }
      if (own && tab === 'Favorites' && !this.saved.loading()) void this.saved.refreshFavorites(id);
      if (own && !this.person()) await this.api.ensureProfile(id);
      if (version !== this.version) return;
      const person = await this.api.profile(id);
      if (version !== this.version) return;
      this.person.set(person);
      this.name = person.name;
      this.city = person.city;
      if (!own || tab === 'Reviews') {
        const summary = await this.api.reviewSummary(id);
        if (version !== this.version) return;
        this.summary.set(summary);
      }
      if (tab.endsWith('Listings')) {
        const items = await this.api.profileListings(id, undefined, own);
        if (version === this.version) this.items.set(items);
      } else if (tab === 'My Trades') {
        const trades = await this.api.profileTrades();
        for (const t of trades)
          if (t.status === 'pending' && Date.parse(t.response_deadline) <= Date.now())
            t.status = 'expired';
        if (version === this.version) this.trades.set(trades);
      } else if (tab === 'Reviews') {
        const rows = await this.api.reviews(id);
        if (version === this.version) this.reviews.set(rows);
      }
    } catch (e) {
      if (version === this.version) this.error.set(marketplaceError(e, 'Could not load profile.'));
    } finally {
      if (version === this.version) this.loading.set(false);
    }
  }

  protected startEdit(item: MarketplaceListing) {
    this.title = item.title;
    this.description = item.description ?? '';
    this.price = item.type === 'Trade' ? '' : String(item.price);
    this.edit.set(item);
    this.notice.set('');
    this.error.set('');
  }

  protected async save(
    action: 'profile' | 'password' | 'archive' | 'edit',
    item?: MarketplaceListing,
  ) {
    const id = this.user();
    if (this.saving() || !id || this.publicId()) return;
    if (
      action === 'archive' &&
      !confirm('Archive this listing? It will no longer appear in the marketplace.')
    )
      return;
    const version = this.version;
    this.saving.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      if (action === 'profile') {
        if (!this.name.trim()) throw new Error('Enter your name.');
        await this.api.updateProfile(id, this.name.trim(), this.city.trim(), this.file);
      } else if (action === 'password') {
        if (!this.password) throw new Error('Enter a new password.');
        await this.api.changePassword(this.password);
        this.password = '';
      } else if (item) {
        const price = priceInTetri(this.price);
        if (
          action === 'edit' &&
          (!this.title.trim() || !this.description.trim() || (item.type !== 'Trade' && !price))
        )
          throw new Error('Check the title, description and price.');
        if (action === 'archive') await this.api.manageListing(item.id, action);
        else
          await this.api.manageListing(
            item.id,
            action,
            this.title.trim(),
            this.description.trim(),
            item.type === 'Trade' ? undefined : price!,
          );
        void this.saved.refreshFavorites();
      }
      if (version !== this.version) return;
      this.notice.set(
        action === 'archive'
          ? 'Listing archived.'
          : action === 'password'
            ? 'Password changed.'
            : 'Changes saved.',
      );
      if (action !== 'password') this.refresh.update((n) => n + 1);
    } catch (e) {
      if (version === this.version) this.error.set(marketplaceError(e, 'Could not save changes.'));
    } finally {
      this.saving.set(false);
    }
  }

  constructor() {
    let previous = '';
    let revision = 0;
    effect(() => {
      const user = this.user(),
        publicId = this.publicId(),
        tab = this.tab(),
        refresh = this.refresh();
      if (this.query().get('oauth') === 'google') return;
      untracked(() => {
        const identity = [user, publicId].join('/');
        if (previous !== identity) this.person.set(null);
        previous = identity;
        if (revision === refresh) this.notice.set('');
        revision = refresh;
        void this.load(publicId ?? user, tab, !publicId, ++this.version);
      });
    });
    afterNextRender(() => void this.initialize());
  }

  protected async signOut(): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    try {
      await this.api.signOut();
      await this.router.navigate(['/home']);
    } catch {
      this.error.set('Could not sign out. Try again.');
    } finally {
      this.saving.set(false);
    }
  }

  protected open(): void {
    this.entry.open();
  }

  private async initialize(): Promise<void> {
    const params = this.route.snapshot.queryParamMap;
    const target = params.get('tradeListing');
    const tradeListing = isRemoteListing(target) ? target : undefined;
    if (params.get('oauth') !== 'google') {
      await this.api.ready;
      if (!this.publicId() && !this.user() && this.router.url.startsWith('/profile')) this.open();
      return;
    }
    try {
      await this.api.ready;
      const user = this.api.account()?.user;
      if (!user || params.has('error') || this.api.oauthError())
        throw new Error('Google sign-in failed');
      await this.api.ensureProfile(user.id);
      await this.router.navigate(tradeListing ? ['/details', tradeListing] : ['/home'], {
        queryParams: tradeListing ? { offer: 'login' } : {},
        replaceUrl: true,
      });
    } catch {
      await this.router.navigate(['/home'], { replaceUrl: true });
      this.entry.open({ tradeListing, googleError: true });
    }
  }
}
