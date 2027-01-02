import { TradeCountdown } from '../trade-countdown';
import { DecimalPipe, DOCUMENT, NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  Injector,
  linkedSignal,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Params, Router, RouterLink } from '@angular/router';
import { categories, MarketplaceListing } from '../listings';
import { ListingImage } from '../listing-image';
import { loadSearchListings } from '../listing-search';
import { ListingTypeBadge, listingTypeLabels } from '../listing-type-badge';
import { MarketplaceClient } from '../marketplace-client';
import { RegistrationEntry } from '../profile/registration-entry';
import { Collection, SavedListings } from '../saved-listings';

const labels = { laptops: 'Computers', phones: 'Mobile Phones' } as const;
const buyCategories = categories.map(({ id, title }) => ({
  id,
  title: id === 'laptops' || id === 'phones' ? labels[id] : title,
}));
const cosmeticOptions = ['Like new', 'Good', 'Fair'];
const functionalOptions = [
  'Fully working',
  'Partially working',
  'Not working / For parts',
  'Untested',
];

const sortOptions = [
  { value: 'latest', label: 'Newest' },
  { value: 'price-asc', label: 'Price: low to high' },
  { value: 'price-desc', label: 'Price: high to low' },
];
const batchSize = 12;
const listingTypes = ['All', 'Sale', 'Trade', 'Both'] as const;

const emptyFilters = {
  category: '',
  brand: '',
  minPrice: '',
  maxPrice: '',
  cosmetic: '',
  functional: '',
  city: '',
  trade: '',
};
type Filters = typeof emptyFilters;
type FilterKey = keyof Filters;

function unique(values: (string | undefined)[]): string[] {
  const names = new Map<string, string>();
  for (const value of values) {
    const name = value?.trim();
    if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

function brandsFor(category: string, listings: readonly MarketplaceListing[]): string[] {
  return unique(
    listings
      .filter((listing) => !category || listing.category === category)
      .map(({ brand }) => brand),
  );
}

function option(value: string | null, choices: readonly string[]): string {
  const normalized = value?.trim().toLowerCase();
  return choices.find((choice) => choice.toLowerCase() === normalized) ?? '';
}

function readPrice(value: string): number | null {
  const input = value.trim();
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(input)) return null;
  const price = Number(input);
  return Number.isFinite(price) ? price : null;
}

function activeTradeDeadline(listing: MarketplaceListing): number {
  return listing.type !== 'Sale' && listing.status === 'Available'
    ? Date.parse(listing.tradeExpiresAt ?? '')
    : NaN;
}

@Component({
  imports: [DecimalPipe, FormsModule, ListingImage, ListingTypeBadge, TradeCountdown, NgTemplateOutlet, RouterLink],
  selector: 'app-allproducts',
  styleUrls: [
    './allproducts.css',
    '../catalog-card.css',
    './catalog-filters.css',
    './catalog-actions.css',
  ],
  templateUrl: './allproducts.html',
})
export class Allproducts {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly marketplace = inject(MarketplaceClient);
  private readonly params = toSignal(this.route.queryParamMap, { requireSync: true });
  private readonly clock = signal(Date.now());
  protected readonly saved = inject(SavedListings);
  protected readonly cartIds = computed(() => new Set(this.saved.cart().map(({ id }) => id)));
  protected readonly favoriteIds = computed(
    () => new Set(this.saved.favorites().map(({ id }) => id)),
  );
  private readonly registration = inject(RegistrationEntry);
  protected readonly filtersOpen = signal(false);
  protected readonly showBackToTop = signal(false);
  protected readonly confirmationId = signal<string | null>(null);
  private confirmationTimer?: ReturnType<typeof setTimeout>;
  protected readonly headerHeight = signal(0);
  protected readonly categories = buyCategories;
  protected readonly cosmeticOptions = cosmeticOptions;
  protected readonly functionalOptions = functionalOptions;
  private readonly source = signal<MarketplaceListing[]>([]);
  protected readonly cityOptions = computed(() => unique(this.source().map(({ city }) => city)));
  protected readonly catalogStatus = signal('Loading listings…');
  protected readonly sortOptions = sortOptions;
  protected readonly listingTypes = listingTypes;
  protected readonly listingType = computed(() => {
    const requested = this.params().get('type')?.trim().toLowerCase();
    return listingTypes.find((type) => type.toLowerCase() === requested) ?? 'All';
  });

  protected readonly query = computed(() => this.params().get('q')?.trim() ?? '');
  protected readonly sort = computed(
    () =>
      option(
        this.params().get('sort'),
        sortOptions.map(({ value }) => value),
      ) || 'latest',
  );
  private readonly applied = computed<Filters>(() => {
    const params = this.params();
    const category = option(
      params.get('category'),
      buyCategories.map(({ id }) => id),
    );
    const min = readPrice(params.get('minPrice') ?? '');
    const max = readPrice(params.get('maxPrice') ?? '');
    const inverted = min !== null && max !== null && min > max;
    return {
      category,
      brand: option(params.get('brand'), brandsFor(category, this.source())),
      minPrice: min === null || inverted ? '' : String(min),
      maxPrice: max === null || inverted ? '' : String(max),
      cosmetic: option(params.get('cosmetic'), cosmeticOptions),
      functional: option(params.get('functional'), functionalOptions),
      city: option(params.get('city'), this.cityOptions()),
      trade: params.get('trade') === '1' ? '1' : '',
    };
  });
  protected readonly draft = linkedSignal(() => ({ ...this.applied() }));
  protected readonly brandOptions = computed(() => brandsFor(this.draft().category, this.source()));
  protected readonly category = computed(() =>
    buyCategories.find(({ id }) => id === this.applied().category),
  );
  protected readonly catalogTitle = computed(() => {
    const category = this.category()?.title;
    const type = this.listingType();
    if (type === 'All') return category ?? 'All Products';
    const label = listingTypeLabels[type];
    return category ? `${category} · ${label}` : label;
  });
  protected readonly priceCeiling = computed(() =>
    this.source().reduce(
      (ceiling, listing) =>
        listing.type === 'Trade' ? ceiling : Math.max(ceiling, Math.ceil(listing.price)),
      Math.max(1, Math.ceil(readPrice(this.applied().maxPrice) ?? 0)),
    ),
  );
  protected readonly priceValue = computed(
    () => readPrice(this.draft().maxPrice) ?? this.priceCeiling(),
  );

  protected readonly chips = computed(() => {
    const f = this.applied();
    const chips: { key: FilterKey | 'q'; label: string }[] = [];
    if (this.query()) chips.push({ key: 'q', label: 'Search: ' + this.query() });
    if (this.category()) chips.push({ key: 'category', label: this.category()!.title });
    if (f.brand) chips.push({ key: 'brand', label: f.brand });
    if (f.minPrice) chips.push({ key: 'minPrice', label: 'Min ' + f.minPrice + ' GEL' });
    if (f.maxPrice) chips.push({ key: 'maxPrice', label: 'Max ' + f.maxPrice + ' GEL' });
    if (f.cosmetic) chips.push({ key: 'cosmetic', label: f.cosmetic });
    if (f.functional) chips.push({ key: 'functional', label: f.functional });
    if (f.city) chips.push({ key: 'city', label: f.city });
    if (f.trade) chips.push({ key: 'trade', label: 'Also open to trade' });
    return chips;
  });

  protected readonly results = computed(() => {
    const f = this.applied();
    const query = this.query().toLowerCase();
    const min = readPrice(f.minPrice);
    const max = readPrice(f.maxPrice);
    const type = this.listingType();
    const now = Math.max(this.clock(), Date.now());
    const results = this.source().filter(
      (listing) =>
        (type === 'All' || listing.type === type) &&
        (listing.type !== 'Trade' || !(activeTradeDeadline(listing) <= now)) &&
        (!f.category || listing.category === f.category) &&
        (!f.brand || listing.brand?.trim().toLowerCase() === f.brand.toLowerCase()) &&
        (!f.cosmetic || listing.cosmeticCondition === f.cosmetic) &&
        (!f.functional || listing.functionalCondition === f.functional) &&
        (!f.city || listing.city.trim().toLowerCase() === f.city.toLowerCase()) &&
        (!f.trade || (listing.type === 'Both' && activeTradeDeadline(listing) > now)) &&
        (listing.type === 'Trade'
          ? min === null && max === null
          : listing.price >= (min ?? 0) && listing.price <= (max ?? Infinity)) &&
        [listing.brand, listing.model, listing.title]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(query),
    );
    const sort = this.sort();
    if (sort !== 'latest') {
      const direction = sort === 'price-asc' ? 1 : -1;
      results.sort((a, b) => {
        if (a.type === 'Trade') return b.type === 'Trade' ? 0 : 1;
        if (b.type === 'Trade') return -1;
        return direction * (a.price - b.price);
      });
    }
    return results;
  });

  protected readonly visibleLimit = linkedSignal({
    source: this.params,
    computation: () => batchSize,
  });
  protected readonly visibleResults = computed(() => this.results().slice(0, this.visibleLimit()));
  protected readonly hasMoreResults = computed(() => this.visibleLimit() < this.results().length);
  protected readonly hasExtraResults = computed(() => this.results().length > batchSize);

  protected toggleVisibleResults(): void {
    this.visibleLimit.set(
      this.hasMoreResults()
        ? Math.min(this.visibleLimit() + batchSize, this.results().length)
        : batchSize,
    );
  }

  constructor() {
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => clearTimeout(this.confirmationTimer));
    const marketplace = inject(MarketplaceClient);
    void loadSearchListings(marketplace).then(
      ({ listings, partial }) => {
        this.source.set(listings);
        this.catalogStatus.set(partial ? 'Some listings could not be loaded.' : '');
      },
      () => this.catalogStatus.set('Listings could not be loaded.'),
    );
    afterNextRender(() => {
      const header = this.document.querySelector('app-header');
      if (!header) return;
      const measureHeader = () => this.headerHeight.set(header.getBoundingClientRect().height);
      measureHeader();
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(measureHeader);
      observer.observe(header);
      destroyRef.onDestroy(() => observer.disconnect());
    });
    afterNextRender(() => {
      const browser = this.document.defaultView;
      if (!browser) return;
      const updateBackToTop = () => {
        this.showBackToTop.set(browser.scrollY > browser.innerHeight);
      };
      browser.addEventListener('scroll', updateBackToTop, { passive: true });
      browser.addEventListener('resize', updateBackToTop);
      updateBackToTop();
      destroyRef.onDestroy(() => {
        browser.removeEventListener('scroll', updateBackToTop);
        browser.removeEventListener('resize', updateBackToTop);
      });
    });

    effect((onCleanup) => {
      const browser = this.document.defaultView;
      if (!browser) return;
      const now = Math.max(this.clock(), Date.now());
      const next = Math.min(
        ...this.source()
          .map(activeTradeDeadline)
          .filter((deadline) => deadline > now),
      );
      if (!Number.isFinite(next)) return;
      const timer = browser.setTimeout(
        () => this.clock.set(Date.now()),
        Math.min(next - now + 1, 2_147_483_647),
      );
      onCleanup(() => browser.clearTimeout(timer));
    });
  }

  protected catalogUrl(): string {
    return this.router.url;
  }

  protected scrollToTop(heading: HTMLElement): void {
    const browser = this.document.defaultView;
    heading.focus({ preventScroll: true });
    browser?.scrollTo({
      top: 0,
      behavior: browser.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }

  protected canOfferTrade(listing: MarketplaceListing): boolean {
    return activeTradeDeadline(listing) > Math.max(this.clock(), Date.now());
  }

  protected toggleSaved(
    collection: Collection,
    listing: MarketplaceListing,
    event: MouseEvent,
  ): void {
    if (this.saved.isOwned(listing) || (collection === 'cart' && !this.saved.canAddToCart(listing))) return;
    if (!this.marketplace.account()) {
      this.registration.open({ mode: 'signin', opener: event.currentTarget as HTMLElement });
      return;
    }
    const added = this.saved.toggle(collection, listing.id, listing);
    clearTimeout(this.confirmationTimer);
    this.confirmationId.set(added ? listing.id : null);
    const desktopHover = this.document.defaultView?.matchMedia?.(
      '(hover: hover) and (pointer: fine)',
    ).matches;
    if (added && !(event.detail > 0 && desktopHover)) {
      this.confirmationTimer = setTimeout(() => this.confirmationId.set(null), 900);
    }
  }

  protected dismissConfirmationOnBlur(event: FocusEvent, card: HTMLElement): void {
    const next = event.relatedTarget as Node | null;
    if (next && !card.contains(next)) this.confirmationId.set(null);
  }

  protected toggleFilters(button: HTMLButtonElement): void {
    if (this.filtersOpen()) {
      this.closeFilters(button);
      return;
    }
    this.draft.set({ ...this.applied() });
    this.filtersOpen.set(true);
  }

  protected closeFilters(button: HTMLButtonElement): void {
    if (!this.filtersOpen()) return;
    this.draft.set({ ...this.applied() });
    this.dismissFilters(button);
  }

  private dismissFilters(button: HTMLButtonElement): void {
    this.filtersOpen.set(false);
    afterNextRender(() => {
      if (!this.filtersOpen() && button.isConnected) button.focus();
    }, { injector: this.injector });
  }

  protected editFilter(key: FilterKey, value: string, commit = true): void {
    const next = { ...this.draft(), [key]: value };
    if (key === 'category') next.brand = option(next.brand, brandsFor(value, this.source()));
    this.draft.set(next);
    if (commit) this.commitDesktop();
  }

  protected commitDesktop(): void {
    if (!this.document.defaultView?.matchMedia?.('(max-width: 720px)').matches) {
      void this.applyFilters();
    }
  }

  protected setPriceLimit(price: number): void {
    this.draft.update((draft) => ({
      ...draft,
      minPrice: '',
      maxPrice: price >= this.priceCeiling() ? '' : String(price),
    }));
  }

  protected async applyFilters(button?: HTMLButtonElement): Promise<void> {
    const f = this.draft();
    await this.navigate({
      ...f,
      minPrice: readPrice(f.minPrice),
      maxPrice: readPrice(f.maxPrice),
    });
    if (button) this.closeFilters(button);
  }

  protected clearFilters(button?: HTMLButtonElement): void {
    this.draft.set({ ...emptyFilters });
    if (button && this.filtersOpen()) {
      this.dismissFilters(button);
    }
    void this.router.navigate(['/allproducts']);
  }

  protected setSort(sort: string): void {
    void this.navigate({ sort: sort === 'latest' ? null : sort });
  }

  protected toggleListingType(type: (typeof listingTypes)[number]): void {
    const selected = type === 'All' || this.listingType() === type ? null : type.toLowerCase();
    void this.navigate({
      type: selected,
      trade: selected === 'sale' || selected === 'trade' ? null : this.applied().trade,
    });
  }

  protected removeChip(key: FilterKey | 'q'): void {
    void this.navigate({ [key]: null });
  }

  private navigate(changes: Params): Promise<boolean> {
    const queryParams: Params = {
      ...this.applied(),
      q: this.query(),
      type: this.listingType() === 'All' ? null : this.listingType().toLowerCase(),
      sort: this.sort() === 'latest' ? null : this.sort(),
      ...changes,
    };
    for (const key of Object.keys(queryParams)) {
      if (queryParams[key] === '') queryParams[key] = null;
    }
    return this.router.navigate([], { relativeTo: this.route, queryParams });
  }
}
