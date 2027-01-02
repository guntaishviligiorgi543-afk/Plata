import { DecimalPipe, DOCUMENT, Location, NgTemplateOutlet } from '@angular/common';
import {
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  InjectionToken,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { categories, ListingPhoto, listings, MarketplaceListing } from '../listings';
import { SavedListings } from '../saved-listings';
import { isRemoteListing, MarketplaceClient, marketplaceError } from '../marketplace-client';
import { RegistrationEntry } from '../profile/registration-entry';
import { TradeOffer } from './trade-offer';
import { ListingTypeBadge } from '../listing-type-badge';

export const DETAILS_LISTINGS = new InjectionToken<readonly MarketplaceListing[]>(
  'Details listings',
  {
    factory: () => listings,
  },
);

@Component({
  imports: [FormsModule, DecimalPipe, ListingTypeBadge, NgTemplateOutlet, RouterLink, TradeOffer],
  selector: 'app-details',
  styleUrls: ['./details.css', './details-gallery.css', './details-actions.css'],
  templateUrl: './details.html',
})
export class Details {
  protected readonly saved = inject(SavedListings);
  private readonly records = inject(DETAILS_LISTINGS);
  private readonly document = inject(DOCUMENT);
  private readonly title = inject(Title);
  private readonly location = inject(Location);
  private readonly router = inject(Router);
  private readonly api = inject(MarketplaceClient);
  private readonly registration = inject(RegistrationEntry);
  private readonly route = inject(ActivatedRoute);
  private readonly params = toSignal(this.route.paramMap, { requireSync: true });
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  protected readonly id = computed(() => this.params().get('id'));
  private readonly remote = signal<MarketplaceListing | undefined>(undefined);
  private readonly remoteRelated = linkedSignal<MarketplaceListing[] | undefined>(() => {
    this.id();
    return undefined;
  });
  private readonly loadedId = signal<string | null>(null);
  protected readonly offerOpen = signal(false);
  protected readonly listingLoading = signal(false);
  protected readonly listingPending = computed(() =>
    isRemoteListing(this.id()) && (this.listingLoading() || this.loadedId() !== this.id()),
  );
  protected readonly listingError = signal('');
  protected readonly tradeUnavailable = linkedSignal(() => {
    this.id();
    return false;
  });
  private readonly offerOpener = viewChild<ElementRef<HTMLButtonElement>>('offerOpener');
  private readonly fallbackFocus = viewChild<ElementRef<HTMLElement>>('fallbackFocus');
  private readonly photoDialog = viewChild<ElementRef<HTMLDialogElement>>('photoDialog');
  private readonly buyOrderDialog = viewChild<ElementRef<HTMLDialogElement>>('buyOrderDialog');
  private readonly relatedTrack = viewChild<ElementRef<HTMLElement>>('relatedTrack');
  private readonly thumbnailTrack = viewChild<ElementRef<HTMLElement>>('thumbnailTrack');
  private readonly opener = viewChild<ElementRef<HTMLButtonElement>>('photoOpener');
  private readonly clock = signal(Date.now());
  private photoSwipe?: { id: number; x: number; y: number };
  private readonly failedPhotos = linkedSignal(() => {
    this.id();
    return new Set<string>();
  });

  protected readonly listing = computed(() =>
    isRemoteListing(this.id())
      ? this.remote()?.id === this.id()
        ? this.remote()
        : undefined
      : this.records.find(({ id, readable }) => id === this.id() && readable !== false),
  );
  private readonly sellerId = computed(() => {
    const listing = this.listing();
    return listing?.seller ? listing.ownerId : undefined;
  });
  protected readonly sellerRating = linkedSignal({
    source: this.sellerId,
    computation: (): number | null => null,
  });
  protected readonly category = computed(() =>
    categories.find(({ id }) => id === this.listing()?.category),
  );
  protected readonly returnPath = computed(() => {
    const item = this.listing();
    const state = (this.router.currentNavigation()?.extras.state ?? this.location.getState()) as {
      returnTo?: unknown;
    } | null;
    const url = state?.returnTo;
    return typeof url === 'string' && /^\/(allproducts|trade|search)(\?|$)/.test(url)
      ? url
      : item?.type === 'Trade'
        ? '/trade'
        : '/allproducts';
  });
  protected readonly returnUrl = computed(() => this.router.parseUrl(this.returnPath()));
  protected readonly photos = computed(() =>
    (this.listing()?.photos ?? [])
      .filter((photo) => photo.gallery_path || photo.original_path || photo.thumbnail_path)
      .sort((a, b) => Number(!!b.isCover) - Number(!!a.isCover)),
  );
  protected readonly selectedIndex = linkedSignal(() => {
    this.listing();
    return 0;
  });
  protected readonly activePhoto = computed(() => this.photos()[this.selectedIndex()]);
  protected readonly isCoverPhoto = (photo: ListingPhoto) => !!photo.isCover;
  protected readonly cartError = linkedSignal(() => {
    this.id();
    return '';
  });
  protected readonly relatedPosition = signal({ previous: false, next: false });
  protected readonly relatedLoading = computed(
    () => isRemoteListing(this.id()) && this.remoteRelated() === undefined,
  );
  protected readonly related = computed(() => {
    const current = this.listing();
    if (!current) return [];
    if (isRemoteListing(current.id)) return this.remoteRelated() ?? [];
    return this.records.filter(
      ({ id, category, status, readable }) =>
        id !== current.id &&
        category === current.category &&
        status === 'Available' &&
        readable !== false,
    );
  });
  protected readonly trade = computed(() => {
    const item = this.listing();
    if (!item || item.type === 'Sale') return null;
    const expires = Date.parse(item.tradeExpiresAt ?? '');
    return {
      wanted: item.wanted?.trim(),
      expires: Number.isFinite(expires) ? expires : null,
      active: item.status === 'Available' && expires > Math.max(this.clock(), Date.now()),
    };
  });
  protected readonly ownListing = computed(() => {
    const listing = this.listing();
    return !!listing && this.saved.isOwned(listing);
  });
  protected readonly canBuy = computed(() => {
    const item = this.listing();
    return !!item && this.saved.canAddToCart(item);
  });
  protected readonly canTrade = computed(
    () => this.trade()?.active && !this.tradeUnavailable() && !this.ownListing(),
  );
  protected readonly inCart = computed(() => this.saved.cart().some(({ id }) => id === this.id()));
  protected readonly isFavorite = computed(() =>
    this.saved.favorites().some(({ id }) => id === this.id()),
  );

  constructor() {
    const initialTitle = this.title.getTitle();
    inject(DestroyRef).onDestroy(() => this.title.setTitle(initialTitle));
    effect(() => this.title.setTitle(
      `${this.listing()?.title ?? (this.listingPending() ? 'Product details' : 'Listing not found')} | Plata`,
    ));
    effect((onCleanup) => {
      const id = this.id();
      this.loadedId.set(null);
      this.remote.set(undefined);
      this.listingError.set('');
      this.offerOpen.set(false);
      this.listingLoading.set(isRemoteListing(id));
      if (!isRemoteListing(id)) return;
      let current = true;
      onCleanup(() => {
        current = false;
      });
      void this.api.ready
        .then(() => this.api.listing(id))
        .then((listing) => {
          if (!current) return;
          this.remote.set(listing?.status === 'Archived' ? undefined : listing);
          if (listing?.status === 'Available') void this.api.recordListingView(id);
        })
        .catch(() => {
          if (current) this.listingError.set('Could not load this listing.');
        })
        .finally(() => {
          if (current) {
            this.listingLoading.set(false);
            this.loadedId.set(id);
          }
        });
    });
    effect((onCleanup) => {
      const listing = this.listing();
      if (!listing || !isRemoteListing(listing.id)) return;
      const { id, category } = listing;
      let current = true;
      onCleanup(() => {
        current = false;
      });
      void this.api
        .relatedListings(id, category)
        .catch(() => [])
        .then((items) => {
          if (current && this.id() === id) this.remoteRelated.set(items);
        });
    });
    effect((onCleanup) => {
      const sellerId = this.sellerId();
      if (!sellerId) return;
      let current = true;
      onCleanup(() => {
        current = false;
      });
      void this.api
        .reviewSummary(sellerId)
        .then(({ review_count, average_rating }) => {
          if (current && this.sellerId() === sellerId && review_count > 0) {
            this.sellerRating.set(average_rating);
          }
        })
        .catch(() => {});
    });
    effect(() => {
      const intent = this.query().get('offer');
      if (
        this.listingLoading() ||
        this.loadedId() !== this.id() ||
        !this.api.account() ||
        !isRemoteListing(this.id())
      )
        return;
      if (intent === 'resume' || (intent === 'login' && this.canTrade())) this.offerOpen.set(true);
      if (intent === 'login' && !this.canTrade())
        this.listingError.set('This listing is no longer available for trade.');
    });
    effect(() => {
      const id = this.id();
      if (!id || this.query().get('save') !== 'login' || this.listingPending() ||
        !this.api.account() || this.saved.loading()) return;
      const save = this.registration.takeListingSave(id);
      if (!save) return;
      const item = this.listing();
      if (!item || (save.collection === 'favorites' && this.ownListing()) ||
        !this.saved.add(save.collection, id, item)) {
        this.cartError.set('This listing is no longer available to add.');
      }
      void this.router.navigate([], {
        relativeTo: this.route, queryParams: { save: null }, queryParamsHandling: 'merge', replaceUrl: true,
      });
    });
    effect((onCleanup) => {
      const expires = Date.parse(this.listing()?.tradeExpiresAt ?? '');
      const browser = this.document.defaultView;
      if (!expires || !browser || expires <= this.clock()) return;
      const timer = browser.setTimeout(
        () => this.clock.set(Date.now()),
        Math.max(0, Math.min(expires - Date.now() + 1, 2_147_483_647)),
      );
      onCleanup(() => browser.clearTimeout(timer));
    });
    afterRenderEffect(() => {
      this.id();
      const dialog = this.photoDialog()?.nativeElement;
      if (dialog?.open) dialog.close();
      const track = this.relatedTrack()?.nativeElement;
      if (track) track.scrollLeft = 0;
      const thumbnails = this.thumbnailTrack()?.nativeElement;
      if (thumbnails) thumbnails.scrollLeft = 0;
    });
    afterRenderEffect(() => {
      this.id();
      const browser = this.document.defaultView;
      if (browser?.scrollY) browser.scrollTo({ top: 0, behavior: 'instant' });
    });
    afterRenderEffect(() => {
      const dialog = this.buyOrderDialog()?.nativeElement;
      if (!dialog) return;
      const show = this.buyOpen() && this.canPlaceBuyOrder() && !!this.api.account();
      if (show && !dialog.open) dialog.showModal();
      if (!show && dialog.open) dialog.close();
    });
    afterRenderEffect((onCleanup) => {
      this.related();
      const track = this.relatedTrack()?.nativeElement;
      if (!track) return;
      this.updateRelatedPosition(track);
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => this.updateRelatedPosition(track));
      observer.observe(track);
      onCleanup(() => observer.disconnect());
    });
  }

  protected toggleFavorite(event: MouseEvent) {
    const item = this.listing();
    if (!item || this.ownListing()) return;
    if (!this.api.account()) {
      this.registration.open({
        mode: 'signin', opener: event.currentTarget as HTMLElement,
        listingSave: { id: item.id, collection: 'favorites' },
      });
      return;
    }
    this.saved.toggle('favorites', item.id, item);
  }

  protected addToCart(id: string, event: MouseEvent): void {
    if (!this.api.account()) {
      this.registration.open({
        mode: 'signin', opener: event.currentTarget as HTMLElement,
        listingSave: { id, collection: 'cart' },
      });
      return;
    }
    this.cartError.set(
      this.canBuy() && this.saved.add('cart', id, this.listing())
        ? ''
        : 'This listing is no longer available to add.',
    );
  }

  private readonly buyOpen = linkedSignal(() => {
    this.id();
    return this.query().get('buy') === '1';
  });
  protected readonly buyPrice = linkedSignal<number | null>(() => {
    const listing = this.listing();
    return listing && listing.type !== 'Trade' ? listing.price : null;
  });
  protected readonly buyNote = linkedSignal(() => {
    this.id();
    return '';
  });
  protected readonly buyBusy = signal(false);
  protected readonly buyError = linkedSignal(() => {
    this.id();
    return '';
  });
  protected readonly canPlaceBuyOrder = computed(() => {
    const item = this.listing();
    return !!item && isRemoteListing(item.id) && item.type !== 'Trade' &&
      item.status === 'Available' && !this.ownListing() &&
      !(Date.parse(item.tradeExpiresAt ?? '') <= Math.max(this.clock(), Date.now()));
  });

  protected openBuyOrder(event: MouseEvent): void {
    if (!this.canPlaceBuyOrder()) return;
    const id = this.id();
    if (!this.api.account() && id) {
      this.registration.open({ mode: 'signin', opener: event.currentTarget as HTMLElement, buyListing: id });
      return;
    }
    this.buyOpen.set(true);
  }

  protected async submitBuyOrder(): Promise<void> {
    const id = this.id();
    if (!id || !this.canPlaceBuyOrder() || !this.api.account() || this.buyBusy()) return;
    const price = Math.round(Number(this.buyPrice()) * 100);
    const note = this.buyNote().trim();
    if (!Number.isSafeInteger(price) || price < 1 || price > 1000000000 || note.length > 500) {
      this.buyError.set('Enter a valid price and a note of up to 500 characters.');
      return;
    }
    this.buyBusy.set(true);
    this.buyError.set('');
    try {
      const conversation = await this.api.placeBuyOffer(id, price, note);
      if (this.id() === id) await this.router.navigate(['/chat'], { queryParams: { conversation } });
    } catch (error) {
      if (this.id() === id) this.buyError.set(marketplaceError(error, 'Could not send the buy order.'));
    } finally {
      this.buyBusy.set(false);
    }
  }

  protected closeBuyOrder(): void {
    if (this.buyBusy()) return;
    this.buyError.set('');
    this.buyOpen.set(false);
  }

  protected async openOffer(): Promise<void> {
    const id = this.id();
    if (!isRemoteListing(id) || !this.canTrade()) return;
    await this.api.ready;
    if (id !== this.id() || !this.canTrade()) return;
    if (!this.api.account()) {
      this.registration.open({ opener: this.offerOpener()?.nativeElement, tradeListing: id });
    } else {
      this.offerOpen.set(true);
    }
  }

  protected closeOffer(): void {
    this.offerOpen.set(false);
    this.offerOpener()?.nativeElement.focus({ preventScroll: true });
    if (!this.offerOpener()) this.fallbackFocus()?.nativeElement.focus({ preventScroll: true });
    if (this.query().has('offer')) {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { offer: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    }
  }

  protected updateUnavailableListing(listing: MarketplaceListing | undefined): void {
    this.tradeUnavailable.set(true);
    if (!listing) {
      this.remote.set(undefined);
      this.listingError.set('This listing is no longer available.');
    } else {
      this.remote.set({ ...listing, photos: this.remote()?.photos });
    }
  }

  protected imageSource(...paths: (string | undefined)[]): string | undefined {
    return paths.find((path) => path && !this.failedPhotos().has(path));
  }

  protected rejectImage(path: string): void {
    this.failedPhotos.update((failed) => new Set(failed).add(path));
  }

  protected relatedTradeLabel(
    listing: Extract<MarketplaceListing, { type: 'Trade' | 'Both' }>,
  ): string {
    this.clock();
    const deadline = Date.parse(listing.tradeExpiresAt ?? '');
    if (!Number.isFinite(deadline)) return 'Trade deadline unavailable';
    if (deadline <= Date.now()) return 'Trade expired';
    return listing.wanted?.trim() ? `Looking for ${listing.wanted.trim()}` : 'Open to offers';
  }

  protected openPhoto(dialog: HTMLDialogElement): void {
    if (this.activePhoto() && !dialog.open) dialog.showModal();
  }

  protected restoreGalleryFocus(): void {
    this.photoSwipe = undefined;
    this.opener()?.nativeElement.focus({ preventScroll: true });
  }

  protected startPhotoSwipe(event: PointerEvent): void {
    if (!event.isPrimary || event.button !== 0 || this.photos().length < 2) return;
    this.photoSwipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  protected finishPhotoSwipe(event: PointerEvent): void {
    const start = this.photoSwipe;
    if (start?.id !== event.pointerId) return;
    this.photoSwipe = undefined;

    const x = event.clientX - start.x;
    const y = event.clientY - start.y;
    if (Math.abs(x) >= 36 && Math.abs(x) > Math.abs(y)) {
      this.stepPhoto(x < 0 ? 1 : -1);
    }
  }

  protected cancelPhotoSwipe(event: PointerEvent): void {
    if (this.photoSwipe?.id === event.pointerId) this.photoSwipe = undefined;
  }

  protected stepPhoto(direction: -1 | 1): void {
    const length = this.photos().length;
    if (length > 1) this.selectedIndex.update((index) => (index + direction + length) % length);
    const track = this.thumbnailTrack()?.nativeElement;
    const selected = track?.children.item(this.selectedIndex()) as HTMLElement | null;
    if (track && selected) {
      const offset = selected.getBoundingClientRect().left - track.getBoundingClientRect().left;
      track.scrollLeft +=
        offset < 0 ? offset : Math.max(0, offset + selected.offsetWidth - track.clientWidth);
    }
  }

  protected galleryKeys(event: KeyboardEvent): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    this.stepPhoto(event.key === 'ArrowLeft' ? -1 : 1);
  }

  protected updateRelatedPosition(track: HTMLElement): void {
    this.relatedPosition.set({
      previous: track.scrollLeft > 1,
      next: track.scrollLeft < track.scrollWidth - track.clientWidth - 1,
    });
  }

  protected relatedKeys(event: KeyboardEvent, track: HTMLElement): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    this.slideRelated(event.key === 'ArrowLeft' ? -1 : 1, track);
  }

  protected slideRelated(direction: -1 | 1, track: HTMLElement): void {
    const first = track.children.item(0)?.getBoundingClientRect();
    const second = track.children.item(1)?.getBoundingClientRect();
    if (!first || !second) return;
    track.scrollBy({
      left: (second.left - first.left) * direction,
      behavior: this.document.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    });
  }
}
