import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { categories, CategoryId, ListingPhoto, MarketplaceListing } from '../listings';
import { ListingImage } from '../listing-image';
import { liveListings } from '../listing-deadline-clock';
import { ListingTypeBadge } from '../listing-type-badge';
import { MarketplaceClient, MarketSnapshot } from '../marketplace-client';
import { findProductListings } from '../listing-search';

import { ScrollReveal } from './scroll-reveal';
import { loopSlides, ShelfScroll } from './shelf-scroll';

@Component({
  imports: [DatePipe, DecimalPipe, ListingImage, ListingTypeBadge, NgTemplateOutlet, RouterLink, ScrollReveal, ShelfScroll],
  selector: 'app-home',
  styleUrls: [
    './home.css',
    './hero-content.css',
    './shop-now.css',
    './search.css',
    './scroll-reveal.css',
    './categories.css',
    './featured.css',
    './market.css',
    './product-shelves.css',
    './home-loading.css',
  ],
  templateUrl: './home.html',
})
export class Home {
  private readonly api = inject(MarketplaceClient);
  private readonly saleCatalog = signal<MarketplaceListing[]>([]);
  private readonly liveSaleCatalog = liveListings(this.saleCatalog);
  protected readonly featuredListings = computed(() => this.liveSaleCatalog().slice(0, 4));
  private readonly tradeCatalog = signal<MarketplaceListing[]>([]);
  private readonly featuredTrades = liveListings(this.tradeCatalog);
  protected readonly featuredTradeSlides = computed(() => loopSlides(this.featuredTrades().slice(0, 10)));
  private readonly selectedTradePhotos = signal<Record<string, ListingPhoto>>({});

  protected activeTradePhoto(listing: MarketplaceListing): ListingPhoto | undefined {
    return this.selectedTradePhotos()[listing.id]
      ?? listing.photos?.find(({ isCover }) => isCover)
      ?? listing.photos?.[0];
  }

  protected selectTradePhoto(listing: MarketplaceListing, photo: ListingPhoto): void {
    this.selectedTradePhotos.update((photos) => ({ ...photos, [listing.id]: photo }));
  }
  protected readonly saleLoading = signal(true);
  protected readonly tradeLoading = signal(true);
  protected readonly saleStatus = signal('');
  protected readonly tradeStatus = signal('');
  protected readonly categories = categories;
  private readonly shelfCategories = [
    { id: 'laptops', title: 'Computers' },
    { id: 'accessories', title: 'Accessories' },
    { id: 'phones', title: 'Mobile Phones' },
    { id: 'home-appliances', title: 'Home Appliances' },
  ] satisfies { id: CategoryId; title: string }[];
  protected readonly productShelves = computed(() =>
    this.shelfCategories
      .map((shelf) => ({
        ...shelf,
        slides: this.shelfSlides(shelf.id),
      }))
      .filter(({ slides }) => this.saleLoading() || slides.length),
  );

  private shelfSlides(category: CategoryId) {
    const listings = this.liveSaleCatalog()
      .filter((listing) => listing.category === category)
      .sort((a, b) => (b.viewCount ?? 0) - (a.viewCount ?? 0))
      .slice(0, 3);
    return loopSlides(listings, true);
  }
  protected readonly markets = ['Georgia', 'Global'] as const;
  protected readonly market = signal<(typeof this.markets)[number]>('Georgia');
  protected readonly marketRegion = computed(() => this.market() === 'Georgia' ? 'georgia' : 'global');
  private readonly weeklyMarketRows = signal<MarketSnapshot[]>([]);
  protected readonly marketState = signal<'loading' | 'ready' | 'error'>('loading');
  private readonly marketFormat = new Intl.NumberFormat('en', {
    style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 1,
  });
  protected readonly marketSnapshot = computed(() => {
    const rows = this.weeklyMarketRows();
    const global = this.marketRegion() === 'global';
    const metric = global ? 'wikipedia_article_views'
      : rows.some(row => row.period_start === rows[0]?.period_start && row.metric === 'listing_views')
        ? 'listing_views' : 'new_listings';
    const label = {
      wikipedia_article_views: 'English Wikipedia article views',
      listing_views: 'Plata listing views',
      new_listings: 'New Plata listings',
    }[metric];
    const latest = rows[0];
    if (!latest) return { label, trends: [], end: null };
    const previousEnd = new Date(Date.parse(latest.period_start) - 86_400_000).toISOString().slice(0, 10);
    const trends = this.categories.flatMap(category => {
      const matches = (row: MarketSnapshot) => row.metric === metric && row.category_slug === category.id;
      const current = rows.find(row => matches(row) && row.period_start === latest.period_start)?.value;
      const previous = rows.find(row => matches(row) && row.period_end === previousEnd)?.value;
      if (current == null || !Number.isFinite(current) || current <= 0) return [];
      const change = previous != null && previous > 0
        ? this.marketFormat.format((current - previous) / previous) : '';
      return [{ category: category.title, value: current, change }];
    }).sort((a, b) => b.value - a.value).slice(0, 3);
    return { label, trends, end: latest.period_end };
  });

  protected readonly homeSearchQuery = signal('');
  protected readonly homeSearchOpen = signal(false);
  protected readonly homeSearchPending = computed(() => this.saleLoading() || this.tradeLoading());
  protected readonly homeSearchResults = computed(() => {
    const products = new Map<string, MarketplaceListing>();
    for (const listing of [...this.liveSaleCatalog(), ...this.featuredTrades()]) {
      products.set(listing.id, listing);
    }
    return findProductListings([...products.values()], this.homeSearchQuery())
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  });

  protected updateHomeSearch(value: string): void {
    this.homeSearchQuery.set(value);
    this.homeSearchOpen.set(!!value.trim());
  }

  protected search(event: SubmitEvent, value: string): void {
    event.preventDefault();
    this.updateHomeSearch(value);
  }

  protected closeHomeSearchOutside(event: Event, form: HTMLElement): void {
    if (!event.composedPath().includes(form)) this.homeSearchOpen.set(false);
  }

  protected closeHomeSearchBlur(event: FocusEvent, form: HTMLElement): void {
    if (event.relatedTarget && !form.contains(event.relatedTarget as Node)) {
      this.homeSearchOpen.set(false);
    }
  }

  protected readonly categoriesPaused = signal(false);

  protected readonly slides = [
    {
      image: 'images/slide1.avif',
      title: 'Sell it',
      description: 'List your device and set your price.',
      action: 'Sell',
      route: '/add-product',
      color: '#6243b8',
    },
    {
      image: 'images/slide2.jpg',
      title: 'or get your own',
      description: 'make wishes come true and get your dream products.',
      action: 'Find',
      route: '/allproducts',
      color: '#126b63',
    },
    {
      image: 'images/slide3.jpg',
      title: 'trade it',
      description: 'you can offer anyting and wait',
      action: 'Trade',
      route: '/trade',
      color: '#a53950',
    },
  ];

  protected readonly activeSlide = signal(0);
  protected readonly showBackToTop = signal(false);
  private readonly hero = viewChild.required<ElementRef<HTMLElement>>('hero');
  protected readonly cometSegments = Array.from({ length: 18 }, (_, index) => index);
  private drag?: { pointerId: number; startX: number; startY: number };

  private autoplayTimer?: number;
  private lastWheelTime = -Infinity;
  private wheelDistance = 0;
  private wheelHandled = false;

  constructor() {
    effect((onCleanup) => {
      const region = this.marketRegion();
      let active = true;
      onCleanup(() => { active = false; });
      this.weeklyMarketRows.set([]);
      this.marketState.set('loading');
      void this.api.marketSnapshots(region, 'week', false).then(
        rows => {
          if (!active) return;
          this.weeklyMarketRows.set(rows);
          this.marketState.set('ready');
        },
        () => { if (active) this.marketState.set('error'); },
      );
    });
    void this.api.ready.then(() => this.api.saleCatalog(true)).then(
      (listings) => {
        this.saleCatalog.set(listings);
        this.saleStatus.set('');
      },
      () => this.saleStatus.set('Listings could not be loaded.'),
    ).finally(() => this.saleLoading.set(false));
    void this.api.ready.then(() => this.api.tradeListings()).then(
      (listings) => {
        this.tradeCatalog.set(listings);
        this.tradeStatus.set('');
      },
      () => this.tradeStatus.set('Trade offers could not be loaded.'),
    ).finally(() => this.tradeLoading.set(false));
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      this.scheduleAutoplay();
      destroyRef.onDestroy(() => window.clearTimeout(this.autoplayTimer));

      const hero = this.hero().nativeElement;
      const updateBackToTop = () => {
        this.showBackToTop.set(hero.getBoundingClientRect().bottom < 0);
      };
      window.addEventListener('scroll', updateBackToTop, { passive: true });
      window.addEventListener('resize', updateBackToTop);
      updateBackToTop();
      destroyRef.onDestroy(() => {
        window.removeEventListener('scroll', updateBackToTop);
        window.removeEventListener('resize', updateBackToTop);
      });
    });
  }

  protected scrollToTop(heading: HTMLElement): void {
    heading.focus({ preventScroll: true });
    window.scrollTo({
      top: 0,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }

  protected selectSlide(index: number): void {
    this.activeSlide.set(index);
    this.scheduleAutoplay();
  }

  protected onSliderWheel(event: WheelEvent): void {
    if (event.ctrlKey) return;
    const shiftScroll = event.shiftKey && event.deltaX === 0;
    const horizontal = shiftScroll ? event.deltaY : event.deltaX;
    if (!horizontal || (!shiftScroll && Math.abs(horizontal) <= Math.abs(event.deltaY))) return;

    if (event.cancelable) event.preventDefault();
    if (event.timeStamp - this.lastWheelTime > 200) {
      this.wheelDistance = 0;
      this.wheelHandled = false;
    }
    this.lastWheelTime = event.timeStamp;
    if (this.wheelHandled) return;

    this.wheelDistance += horizontal * (event.deltaMode === 0 ? 1 : 40);
    if (Math.abs(this.wheelDistance) >= 40) {
      this.wheelHandled = true;
      this.stepSlide(this.wheelDistance > 0 ? 1 : -1);
    }
  }

  protected stepSlide(direction: -1 | 1): void {
    const count = this.slides.length;
    this.selectSlide((this.activeSlide() + direction + count) % count);
  }

  protected onSliderKeydown(event: KeyboardEvent, slider: HTMLElement): void {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;

    event.preventDefault();
    if (event.target instanceof Element && event.target.closest('.slideOverlay')) {
      slider.focus({ preventScroll: true });
    }
    this.stepSlide(event.key === 'ArrowRight' ? 1 : -1);
  }

  protected startDrag(event: PointerEvent, slider: HTMLElement): void {
    if (!event.isPrimary || event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest('a, button')) return;

    this.drag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY };
    slider.setPointerCapture(event.pointerId);
  }

  protected endDrag(event: PointerEvent, slider: HTMLElement): void {
    const drag = this.drag;
    if (drag?.pointerId !== event.pointerId) return;

    this.drag = undefined;
    const distance = drag.startX - event.clientX;
    const verticalDistance = Math.abs(drag.startY - event.clientY);
    const threshold = Math.min(64, slider.clientWidth * 0.15);
    if (Math.abs(distance) >= threshold && Math.abs(distance) > verticalDistance) {
      this.stepSlide(distance > 0 ? 1 : -1);
    }
  }

  private scheduleAutoplay(): void {
    window.clearTimeout(this.autoplayTimer);
    this.autoplayTimer = window.setTimeout(() => {
      if (!this.drag && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        this.stepSlide(1);
      } else {
        this.scheduleAutoplay();
      }
    }, 7000);
  }

  protected moveShopHighlight(event: PointerEvent): void {
    const link = event.currentTarget as HTMLElement;
    const bounds = link.getBoundingClientRect();
    link.style.setProperty('--shop-pointer-x', event.clientX - bounds.left + 'px');
    link.style.setProperty('--shop-pointer-y', event.clientY - bounds.top + 'px');
  }

  protected cancelDrag(event: PointerEvent): void {
    if (this.drag?.pointerId === event.pointerId) this.drag = undefined;
  }
}
