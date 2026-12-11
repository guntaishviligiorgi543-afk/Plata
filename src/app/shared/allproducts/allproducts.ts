import { DecimalPipe, DOCUMENT, NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Params, Router, RouterLink } from '@angular/router';
import { categories, MarketplaceListing } from '../listings';
import { ListingImage } from '../listing-image';
import { ListingTypeBadge } from '../listing-type-badge';
import { MarketplaceClient } from '../marketplace-client';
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
type SaleListing = Exclude<MarketplaceListing, { type: 'Trade' }>;

function unique(values: (string | undefined)[]): string[] {
  const names = new Map<string, string>();
  for (const value of values) {
    const name = value?.trim();
    if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

function brandsFor(category: string, listings: readonly SaleListing[]): string[] {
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

function activeTradeDeadline(listing: SaleListing): number {
  return listing.type === 'Both' ? Date.parse(listing.tradeExpiresAt ?? '') : NaN;
}

@Component({
  imports: [DecimalPipe, FormsModule, ListingImage, ListingTypeBadge, NgTemplateOutlet, RouterLink],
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
  private readonly params = toSignal(this.route.queryParamMap, { requireSync: true });
  private readonly clock = signal(Date.now());
  protected readonly saved = inject(SavedListings);
  protected readonly cartIds = computed(() => new Set(this.saved.cart().map(({ id }) => id)));
  protected readonly favoriteIds = computed(
    () => new Set(this.saved.favorites().map(({ id }) => id)),
  );
  protected readonly filtersOpen = signal(false);
  protected readonly confirmationId = signal<string | null>(null);
  protected readonly headerHeight = signal(0);
  protected readonly categories = buyCategories;
  protected readonly cosmeticOptions = cosmeticOptions;
  protected readonly functionalOptions = functionalOptions;
  private readonly source = signal<SaleListing[]>([]);
  protected readonly cityOptions = computed(() => unique(this.source().map(({ city }) => city)));
  protected readonly catalogStatus = signal('Loading listings…');
  protected readonly sortOptions = sortOptions;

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
  protected readonly priceErrors = computed(() => {
    const { minPrice, maxPrice } = this.draft();
    const min = readPrice(minPrice);
    const max = readPrice(maxPrice);
    const invalid = 'Enter a non-negative price in GEL.';
    return {
      min: minPrice.trim() && min === null ? invalid : '',
      max:
        maxPrice.trim() && max === null
          ? invalid
          : min !== null && max !== null && min > max
            ? 'Max price must be at least the min price.'
            : '',
    };
  });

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
    const min = readPrice(f.minPrice) ?? 0;
    const max = readPrice(f.maxPrice) ?? Infinity;
    const now = Math.max(this.clock(), Date.now());
    const results = this.source().filter(
      (listing) =>
        (!f.category || listing.category === f.category) &&
        (!f.brand || listing.brand?.trim().toLowerCase() === f.brand.toLowerCase()) &&
        (!f.cosmetic || listing.cosmeticCondition === f.cosmetic) &&
        (!f.functional || listing.functionalCondition === f.functional) &&
        (!f.city || listing.city.trim().toLowerCase() === f.city.toLowerCase()) &&
        (!f.trade || activeTradeDeadline(listing) > now) &&
        listing.price >= min &&
        listing.price <= max &&
        [listing.brand, listing.model, listing.title]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(query),
    );
    const sort = this.sort();
    if (sort === 'price-asc') results.sort((a, b) => a.price - b.price);
    if (sort === 'price-desc') results.sort((a, b) => b.price - a.price);
    return results;
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    const marketplace = inject(MarketplaceClient);
    void marketplace.ready.then(() => marketplace.saleCatalog()).then(
      (listings) => {
        this.source.set(listings.filter((item): item is SaleListing => item.type !== 'Trade'));
        this.catalogStatus.set('');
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

    effect((onCleanup) => {
      if (!this.applied().trade) return;
      const browser = this.document.defaultView;
      if (!browser) return;
      const now = Math.max(this.clock(), Date.now());
      const next = Math.min(
        ...this.source().map(activeTradeDeadline).filter((deadline) => deadline > now),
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

  protected toggleSaved(collection: Collection, listing: SaleListing): void {
    const added = this.saved.toggle(collection, listing.id, listing);
    this.confirmationId.set(added ? listing.id : null);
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
    this.filtersOpen.set(false);
    button.focus();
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

  protected async applyFilters(button?: HTMLButtonElement): Promise<void> {
    const error = this.priceErrors();
    if (error.min || error.max) return;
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
      this.filtersOpen.set(false);
      button.focus();
    }
    void this.router.navigate(['/allproducts']);
  }

  protected setSort(sort: string): void {
    void this.navigate({ sort: sort === 'latest' ? null : sort });
  }

  protected removeChip(key: FilterKey | 'q'): void {
    void this.navigate({ [key]: null });
  }

  private navigate(changes: Params): Promise<boolean> {
    const queryParams: Params = {
      ...this.applied(),
      q: this.query(),
      sort: this.sort() === 'latest' ? null : this.sort(),
      ...changes,
    };
    for (const key of Object.keys(queryParams)) {
      if (queryParams[key] === '') queryParams[key] = null;
    }
    return this.router.navigate([], { relativeTo: this.route, queryParams });
  }
}
