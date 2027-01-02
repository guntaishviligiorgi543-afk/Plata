import { TradeCountdown } from '../trade-countdown';
import { DatePipe, DecimalPipe, NgTemplateOutlet, TitleCasePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { computed, effect, untracked, ElementRef, linkedSignal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { MarketplaceListing } from '../listings';
import { listingDeadlineClock } from '../listing-deadline-clock';
import { ProfileSale, ProfileTrade, Review, marketplaceError } from '../marketplace-client';
import { ListingImage } from '../listing-image';
import { ListingTypeBadge } from '../listing-type-badge';
import { SavedListings } from '../saved-listings';
import { priceInTetri } from '../price';
import { confirmationDeadline, confirmationTimeLeft, tradeDisplayStatus } from '../trade-handover';
import { Component, afterNextRender, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { isRemoteListing, MarketplaceClient } from '../marketplace-client';
import { RegistrationEntry } from './registration-entry';

@Component({
  selector: 'app-profile',
  templateUrl: './profile.html',
  imports: [
    NgTemplateOutlet,
    FormsModule,
    RouterLink,
    DatePipe,
    DecimalPipe,
    TitleCasePipe,
    ListingImage,
    ListingTypeBadge,
    TradeCountdown,
  ],
  styleUrls: ['../catalog-card.css', './profile.css', './profile-password.css', './listing-dialog.css'],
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
  protected readonly activityTab = 'My Trades & Sales';
  protected tabs = computed(() =>
    this.publicId()
      ? ['Listings', 'Reviews']
      : ['My Listings', 'Archived', this.activityTab, 'Favorites', 'Reviews', 'Settings'],
  );
  protected key = (label: string) =>
    label === this.activityTab ? 'trades' : label.toLowerCase().replace('my ', '');
  protected selectedTab = computed(() =>
    this.tabs().find((label) => this.key(label) === this.query().get('tab')),
  );
  protected tab = computed(() => this.selectedTab() ?? this.tabs()[0]);

  protected scrollMobileProfileTop(): void {
    if (globalThis.window?.matchMedia('(max-width: 780px)').matches) {
      globalThis.window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }
  protected person = signal<{ name: string; city: string; avatar: string } | null>(null);
  protected summary = signal<{ review_count: number; average_rating: number | null } | null>(null);
  protected items = signal<MarketplaceListing[]>([]);
  protected trades = signal<ProfileTrade[]>([]);
  private readonly sales = signal<ProfileSale[]>([]);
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
  protected settingsPage = signal<'menu' | 'profile' | 'email' | 'password' | 'delete'>('menu');
  protected securityStep = signal<'current' | 'email' | 'otp' | 'oldOtp' | 'newPassword' | 'confirm'>('current');
  protected currentPassword = '';
  protected newEmail = '';
  protected emailCode = '';
  protected newPassword = '';
  protected confirmPassword = '';
  protected settingsError = signal('');

  protected openSettings(page: 'menu' | 'profile' | 'email' | 'password' | 'delete'): void {
    if (this.saving()) return;
    this.resetSettings(page);
    this.scrollMobileProfileTop();
  }

  private resetSettings(page: 'menu' | 'profile' | 'email' | 'password' | 'delete' = 'menu'): void {
    this.settingsPage.set(page);
    this.securityStep.set('current');
    this.currentPassword = this.newEmail = this.emailCode = this.newPassword = this.confirmPassword = '';
    this.settingsError.set('');
    this.notice.set('');
    this.file = undefined;
    const person = this.person();
    if (person) {
      this.name = person.name;
      this.city = person.city;
    }
  }

  protected async advanceSecurity(): Promise<void> {
    if (this.saving() || !this.user() || this.publicId()) return;
    const page = this.settingsPage();
    const step = this.securityStep();
    const version = this.version;
    this.saving.set(true);
    this.settingsError.set('');
    try {
      if (step === 'current') {
        await this.api.verifyCurrentPassword(this.currentPassword);
        if (version !== this.version || this.settingsPage() !== page) return;
        if (page !== 'delete') this.currentPassword = '';
        this.securityStep.set(page === 'email' ? 'email' : page === 'password' ? 'newPassword' : 'confirm');
      } else if (step === 'email') {
        const email = this.newEmail.trim().toLowerCase();
        if (!email || email === this.api.account()?.user.email?.toLowerCase())
          throw new Error('Enter a different email address.');
        await this.api.requestEmailChange(email);
        if (version !== this.version) return;
        this.newEmail = email;
        this.emailCode = '';
        this.securityStep.set('otp');
      } else if (step === 'otp' || step === 'oldOtp') {
        const email = step === 'otp' ? this.newEmail : this.api.account()?.user.email;
        if (!email) throw new Error('Your session expired. Sign in again.');
        const confirmed = await this.api.confirmEmailChange(email, this.emailCode.trim(), this.newEmail);
        if (version !== this.version) return;
        this.emailCode = '';
        if (confirmed) {
          this.resetSettings();
          this.notice.set('Email changed.');
        } else {
          this.securityStep.set('oldOtp');
        }
      } else if (step === 'newPassword') {
        if (this.newPassword.length < 8) throw new Error('Use at least 8 characters.');
        if (this.newPassword !== this.confirmPassword) throw new Error('Passwords do not match.');
        await this.api.changePassword(this.newPassword);
        if (version !== this.version) return;
        this.resetSettings();
        this.notice.set('Password changed.');
      } else if (step === 'confirm' && page === 'delete') {
        await this.api.deleteAccount(this.currentPassword);
        this.resetSettings();
        await this.router.navigate(['/home']);
      }
    } catch (e) {
      if (version === this.version) this.settingsError.set(marketplaceError(e, 'Could not complete this action. Try again.'));
    } finally {
      this.saving.set(false);
      if (page === 'delete' && step === 'confirm' && this.settingsPage() === 'delete') {
        this.currentPassword = '';
        this.securityStep.set('current');
      }
    }
  }

  protected title = '';
  protected description = '';
  protected price = '';
  private refresh = signal(0);
  private version = 0;
  protected user = computed(() => this.api.account()?.user.id);
  private readonly listingClock = listingDeadlineClock(() =>
    this.items().flatMap(item =>
      item.status === 'Archived' || (item.type === 'Trade' && item.status === 'Available')
        ? [Date.parse(this.deadline(item) ?? '')] : [],
    ),
  );
  private readonly profileListings = computed(() => {
    const now = Math.max(this.listingClock(), Date.now());
    const archived = this.tab() === 'Archived';
    return this.items().map((item): MarketplaceListing => {
      if (item.type === 'Trade' && item.status === 'Available' &&
          Date.parse(item.tradeExpiresAt ?? '') <= now) {
        return { ...item, status: 'Archived', archivedByTradeExpiry: true };
      }
      return item;
    }).filter(item => archived
      ? item.status === 'Archived' && (!this.deadline(item) || Date.parse(this.deadline(item)!) > now)
      : item.status !== 'Archived');
  });
  protected visibleItems = computed(() =>
    this.tab() === 'Favorites'
      ? this.saved.favorites()
      : this.profileListings().filter(
          (i) =>
            (this.filter() === 'All' ||
              i.status === (this.filter() === 'Active' ? 'Available' : 'Draft')) &&
            (this.tab() !== 'My Listings' ||
              this.typeMenu.value() === 'All types' ||
              this.typeMenu.value() === (i.type === 'Both' ? 'Trade & Sale' : i.type)),
        ),
  );
  private readonly tradeClock = signal(Date.now());
  private readonly tradesWithStatus = computed(() => {
    const now = this.tradeClock();
    return this.trades().map((trade) => {
      const deadline = confirmationDeadline(Date.parse(trade.first_confirmed_at ?? ''));
      return {
        ...trade,
        displayStatus: tradeDisplayStatus(trade.status, trade.response_deadline, deadline, now),
        timeLeft: confirmationTimeLeft(deadline, now),
      };
    });
  });
  protected visibleTrades = computed(() =>
    this.tradesWithStatus().filter(
      (t) =>
        this.filter() === 'All' ||
        (this.filter() === 'Completed'
          ? t.displayStatus === 'completed'
          : ['pending', 'awaiting confirmation'].includes(t.displayStatus)),
    ),
  );
  protected readonly orders = ['Newest', 'Oldest', 'A-Z', 'Z-A'] as const;
  protected order = signal<(typeof this.orders)[number]>('Newest');
  protected readonly sortMenu = {
    label: 'Sort by',
    options: this.orders,
    value: this.order,
    open: signal(false),
  };
  protected readonly typeMenu = {
    label: 'Filter by type',
    options: ['All types', 'Trade', 'Sale', 'Trade & Sale'],
    value: signal('All types'),
    open: signal(false),
  };
  private readonly pageSize = 12;
  private requestedPage = signal(1);
  private readonly collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

  private sorted<T>(rows: readonly T[], name: (row: T) => string, date: (row: T) => string) {
    const order = this.order();
    const direction = order === 'Newest' || order === 'Z-A' ? -1 : 1;
    return [...rows].sort(
      (a, b) =>
        direction *
        (order === 'Newest' || order === 'Oldest'
          ? (Date.parse(date(a)) || 0) - (Date.parse(date(b)) || 0)
          : this.collator.compare(name(a), name(b))),
    );
  }
  private sortedItems = computed(() =>
    this.sorted(
      this.visibleItems(),
      (i) => i.title || 'Untitled draft',
      (i) => i.publishedAt || i.createdAt || '',
    ),
  );
  private sortedTrades = computed(() =>
    this.sorted(
      this.visibleTrades(),
      (t) => t.partner_name,
      (t) => t.created_at,
    ),
  );
  private openOffers = computed(() => this.sortedTrades().filter((t) => t.displayStatus === 'pending'));
  private sortedReviews = computed(() =>
    this.sorted(
      this.reviews(),
      (r) => r.author?.display_name || 'Plata member',
      (r) => r.created_at,
    ),
  );
  protected pages = computed(() => {
    const count =
      this.tab() === 'Reviews'
        ? this.reviews().length
        : this.tab() === this.activityTab
          ? this.openOffers().length
          : this.visibleItems().length +
            (this.tab() === 'Favorites' ? this.saved.unavailable().length : 0);
    return Math.max(1, Math.ceil(count / this.pageSize));
  });
  protected page = computed(() => Math.min(this.requestedPage(), this.pages()));
  private pageOf<T>(rows: readonly T[], offset = 0) {
    const start = (this.page() - 1) * this.pageSize - offset;
    return rows.slice(Math.max(0, start), Math.max(0, start + this.pageSize));
  }
  protected pageItems = computed(() => this.pageOf(this.sortedItems()));
  protected tradeSections = computed(() => {
    const trades = this.sortedTrades();
    return [
      {
        id: 'awaiting-confirmation',
        heading: 'Awaiting confirmation',
        collapsible: true,
        trades: trades.filter((t) => t.displayStatus === 'awaiting confirmation'),
      },
      {
        id: 'open-offers',
        heading: 'Open offers',
        collapsible: false,
        trades: this.pageOf(this.openOffers()),
      },
      {
        id: 'trade-history',
        heading: 'Trade history',
        collapsible: true,
        trades: trades.filter((t) => !['awaiting confirmation', 'pending'].includes(t.displayStatus)),
      },
    ].filter((section) => section.trades.length);
  });
  protected saleSections = computed(() => {
    const rows = this.sorted(this.sales(), (sale) => sale.partner, (sale) => sale.createdAt);
    const filter = this.filter();
    const active = filter !== 'Completed';
    return [
      {
        id: 'sale-confirmation',
        heading: 'Awaiting sale confirmation',
        sales: active ? rows.filter((sale) => sale.status === 'selected') : [],
      },
      {
        id: 'open-buy-orders',
        heading: 'Open buy orders',
        sales: active ? rows.filter((sale) => sale.status === 'pending') : [],
      },
      {
        id: 'sale-history',
        heading: 'Sales history',
        sales: rows.filter((sale) =>
          (filter !== 'In progress' && sale.status === 'completed') ||
          (filter === 'All' && sale.status === 'declined'),
        ),
      },
    ].filter((section) => section.sales.length);
  });
  protected readonly expandedActivitySections = linkedSignal(() => {
    this.tab();
    this.user();
    return new Set<string>();
  });
  protected toggleActivitySection(id: string): void {
    this.expandedActivitySections.update((current) => {
      const expanded = new Set(current);
      if (expanded.has(id)) expanded.delete(id);
      else expanded.add(id);
      return expanded;
    });
  }
  protected pageReviews = computed(() => this.pageOf(this.sortedReviews()));
  protected pageUnavailable = computed(() =>
    this.pageOf(this.saved.unavailable(), this.visibleItems().length),
  );
  protected changePage(page: number) {
    this.requestedPage.set(page);
    this.edit.set(null);
    this.sortMenu.open.set(false);
    this.typeMenu.open.set(false);
  }
  protected retry() {
    this.refresh.update((n) => n + 1);
  }
  private async load(id: string | null | undefined, tab: string, own: boolean, version: number) {
    if (this.pending()) {
      this.dialog().nativeElement.close();
      this.pending.set(null);
    }
    this.loading.set(true);
    this.error.set('');
    this.edit.set(null);
    this.password = '';
    this.file = undefined;
    this.filter.set('All');
    this.typeMenu.value.set('All types');
    this.changePage(1);
    this.order.set('Newest');
    this.items.set([]);
    this.trades.set([]);
    this.sales.set([]);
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
      if (tab.endsWith('Listings') || tab === 'Archived') {
        const items = await this.api.profileListings(id, undefined, own);
        if (version === this.version) this.items.set(items);
      } else if (tab === this.activityTab) {
        const [trades, sales] = await Promise.allSettled([this.api.profileTrades(), this.api.profileSales()]);
        if (version === this.version) {
          this.tradeClock.set(Date.now());
          if (trades.status === 'fulfilled') this.trades.set(trades.value);
          if (sales.status === 'fulfilled') this.sales.set(sales.value);
          if (trades.status === 'rejected' || sales.status === 'rejected') {
            const missing = trades.status === 'rejected'
              ? (sales.status === 'rejected' ? 'trades and sales' : 'trades')
              : 'sales';
            this.error.set(`Could not load ${missing}.`);
          }
        }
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

  private dialog = viewChild.required<ElementRef<HTMLDialogElement>>('listingDialog');
  protected pending = signal<{ action: 'delete' | 'archive'; item: MarketplaceListing } | null>(
    null,
  );

  protected ask(action: 'delete' | 'archive', item: MarketplaceListing) {
    this.pending.set({ action, item });
    this.dialog().nativeElement.showModal();
  }

  protected async save(
    action: 'profile' | 'password' | 'archive' | 'edit' | 'delete' | 'restore',
    item?: MarketplaceListing,
  ) {
    const id = this.user();
    if (this.saving() || !id || this.publicId()) return;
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
        if (action !== 'edit') await this.api.manageListing(item.id, action);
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
        {
          archive: 'Listing archived.',
          restore: 'Listing restored.',
          delete: 'Listing deleted.',
          password: 'Password changed.',
          profile: 'Changes saved.',
          edit: 'Changes saved.',
        }[action],
      );
      if (action !== 'password') this.refresh.update((n) => n + 1);
    } catch (e) {
      if (version === this.version) this.error.set(marketplaceError(e, 'Could not save changes.'));
    } finally {
      this.saving.set(false);
    }
  }

  protected deadline(item: MarketplaceListing) {
    return item.type === 'Sale' || item.archivedByTradeExpiry ? undefined : item.tradeExpiresAt;
  }

  constructor() {
    effect((onCleanup) => {
      if (this.tab() !== this.activityTab) return;
      const timer = setInterval(() => this.tradeClock.set(Date.now()), 10000);
      onCleanup(() => clearInterval(timer));
    });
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
        if (previous !== identity || (tab !== 'Settings' && this.settingsPage() !== 'menu')) this.resetSettings();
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
    const buyTarget = params.get('buyListing');
    const buyListing = isRemoteListing(buyTarget) ? buyTarget : undefined;
    const chatTarget = params.get('conversation');
    const conversation = isRemoteListing(chatTarget) ? chatTarget : undefined;
    if (params.get('oauth') !== 'google') {
      await this.api.ready;
      if (!this.publicId() && !this.user() && this.router.url.startsWith('/profile')) this.open();
      return;
    }
    const listingSave = this.entry.takeOAuthSave();
    try {
      await this.api.ready;
      const user = this.api.account()?.user;
      if (!user || params.has('error') || this.api.oauthError())
        throw new Error('Google sign-in failed');
      await this.api.ensureProfile(user.id);
      if (conversation) {
        await this.router.navigate(['/chat'], { queryParams: { conversation }, replaceUrl: true });
        return;
      }
      if (buyListing) {
        await this.router.navigate(['/details', buyListing], { queryParams: { buy: '1' }, replaceUrl: true });
        return;
      }
      if (listingSave) {
        this.entry.resumeListingSave(listingSave);
        await this.router.navigate(['/details', listingSave.id], {
          queryParams: { save: 'login' }, replaceUrl: true,
        });
        return;
      }
      await this.router.navigate(tradeListing ? ['/details', tradeListing] : ['/home'], {
        queryParams: tradeListing ? { offer: 'login' } : {},
        replaceUrl: true,
      });
    } catch {
      await this.router.navigate(['/home'], { replaceUrl: true });
      this.entry.open({ tradeListing, buyListing, conversation, listingSave, googleError: true });
    }
  }
}

