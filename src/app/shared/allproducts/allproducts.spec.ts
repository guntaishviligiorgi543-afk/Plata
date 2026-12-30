import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Allproducts } from './allproducts';
import { listings, MarketplaceListing } from '../listings';
import { MarketplaceClient } from '../marketplace-client';
import { RegistrationEntry } from '../profile/registration-entry';
import { signal } from '@angular/core';

describe('Allproducts', () => {
  let component: Allproducts;
  let fixture: ComponentFixture<Allproducts>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Allproducts],
      providers: [
        provideRouter([]),
        {
          provide: MarketplaceClient,
          useValue: {
            account: signal(null),
            ready: Promise.resolve(),
            saleCatalog: async () => [],
            tradeListings: async () => [],
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Allproducts);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

describe('Catalog interactions', () => {
  const saleCatalog = vi.fn(async () => listings);
  const tradeListings = vi.fn(async (): Promise<MarketplaceListing[]> => []);
  const account = signal<{ user: { id: string } } | null>(null);

  beforeEach(() => {
    account.set({ user: { id: 'buyer' } });
    localStorage.removeItem('plata:cart');
    localStorage.removeItem('plata:favorites');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'allproducts', component: Allproducts }]),
        {
          provide: MarketplaceClient,
          useValue: { account, ready: Promise.resolve(), saleCatalog, tradeListings },
        },
      ],
    });
  });

  it('updates the Shop heading and breadcrumb with the active listing type', async () => {
    const tradeExpiresAt = new Date(Date.now() + 86_400_000).toISOString();
    saleCatalog.mockResolvedValueOnce(listings.map((listing) =>
      listing.type === 'Both' ? { ...listing, tradeExpiresAt } : listing,
    ));
    tradeListings.mockResolvedValueOnce([{
      ...listings[0],
      id: 'trade-only',
      type: 'Trade',
      tradeExpiresAt,
    }]);
    const harness = await RouterTestingHarness.create('/allproducts');
    const root = harness.routeNativeElement!;
    const cards = () => Array.from(root.querySelectorAll('.productCard'));
    await vi.waitFor(() => expect(cards()).toHaveLength(5));
    const [all, sale, trade, both] = root.querySelectorAll<HTMLButtonElement>('.catalogTypes button');
    expect(all.getAttribute('aria-pressed')).toBe('true');

    for (const [button, count, label] of [
      [sale, 2, 'For sale'],
      [trade, 1, 'For trade'],
      [both, 2, 'Sale & trade'],
    ] as const) {
      button.click();
      await harness.fixture.whenStable();
      expect(button.getAttribute('aria-pressed')).toBe('true');
      expect(root.querySelector('h1')?.textContent).toBe(label);
      expect(root.querySelector('.breadcrumbs [aria-current="page"]')?.textContent).toBe(label);
      expect(cards()).toHaveLength(count);
      expect(cards().every((card) =>
        card.querySelector('app-listing-type-badge')?.textContent?.trim() === label,
      )).toBe(true);
      const action = root.querySelector('.catalogListingAction');
      if (button === trade) {
        expect(action?.getAttribute('href')).toBe('/details/trade-only');
        expect(action?.textContent).toContain('Offer trade');
      } else if (button === sale) {
        expect(action?.textContent).toContain('Buy');
        expect(action?.querySelectorAll('svg')).toHaveLength(1);
      } else {
        expect(action?.textContent).toContain('Make an offer to the owner');
        expect(action?.querySelectorAll('svg')).toHaveLength(2);
      }
    }

    all.click();
    await harness.fixture.whenStable();
    expect(cards()).toHaveLength(5);
    expect(root.querySelector('h1')?.textContent).toBe('All Products');
    expect(all.getAttribute('aria-pressed')).toBe('true');
    expect(TestBed.inject(Router).url).toBe('/allproducts');
  });

  it('appends batches of twelve, shows the final partial batch and collapses to twelve', async () => {
    saleCatalog.mockResolvedValueOnce(
      Array.from({ length: 27 }, (_, index) => ({
        ...listings[0],
        id: 'phone-' + index,
        title: 'Test phone ' + index,
        price: index + 1,
      })),
    );
    const harness = await RouterTestingHarness.create('/allproducts?q=Test');
    const root = harness.routeNativeElement!;
    const cards = () => root.querySelectorAll('.productCard');
    const more = () => root.querySelector<HTMLButtonElement>('.catalogMore button')!;
    await vi.waitFor(() => expect(cards()).toHaveLength(12));
    expect(root.querySelector('.resultCount')?.textContent).toContain('27 products');

    more().click();
    await harness.fixture.whenStable();
    expect(cards()).toHaveLength(24);
    expect(more().textContent).toContain('See more');

    more().click();
    await harness.fixture.whenStable();
    expect(cards()).toHaveLength(27);
    expect(more().textContent).toContain('See less');
    expect(TestBed.inject(Router).url).toBe('/allproducts?q=Test');

    more().click();
    await harness.fixture.whenStable();
    expect(cards()).toHaveLength(12);
    expect(more().textContent).toContain('See more');

    more().click();
    await harness.fixture.whenStable();
    const sort = root.querySelector<HTMLSelectElement>('[name=sort]')!;
    sort.value = 'price-desc';
    sort.dispatchEvent(new Event('change', { bubbles: true }));
    await harness.fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/allproducts?q=Test&sort=price-desc');
    expect(cards()).toHaveLength(12);
    expect(cards()[0].textContent).toContain('Test phone 26');
  });

  it('filters by the slider maximum and resets the price and sorting', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(
      '/allproducts?category=phones&minPrice=1000&sort=price-desc',
      Allproducts,
    );
    const root = harness.routeNativeElement!;
    const links = () =>
      Array.from(root.querySelectorAll('a.productLink'), (link) => link.getAttribute('href'));
    const max = root.querySelector<HTMLInputElement>('#catalog-max-price')!;
    const enterMax = async (value: string) => {
      max.value = value;
      max.dispatchEvent(new Event('input', { bubbles: true }));
      max.dispatchEvent(new Event('change', { bubbles: true }));
      await harness.fixture.whenStable();
    };

    expect(root.querySelector('h1')?.textContent).toBe('Mobile Phones');
    expect(root.querySelector<HTMLSelectElement>('[name=category]')?.value).toBe('phones');
    await vi.waitFor(() => expect(links()).toEqual(['/details/iphone-13']));

    await enterMax('900');
    expect(root.querySelector('.priceValue')?.textContent).toContain('900 GEL');
    expect(root.querySelector('.emptyCatalog h2')?.textContent).toBe('No listings found');

    await enterMax('1100');
    expect(links()).toEqual(['/details/iphone-13']);

    const clear = Array.from(root.querySelectorAll<HTMLButtonElement>('#catalog-filters button'))
      .find((button) => button.textContent.trim() === 'Clear filters');
    expect(clear).toBeDefined();
    clear!.click();
    await harness.fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/allproducts');
    expect(root.querySelector('h1')?.textContent).toBe('All Products');
    expect(root.querySelector<HTMLSelectElement>('[name=category]')?.value).toBe('');
    expect(max.value).toBe(max.max);
    expect(root.querySelector<HTMLSelectElement>('[name=sort]')?.value).toBe('latest');
    expect(links()).toHaveLength(4);

    const sort = root.querySelector<HTMLSelectElement>('[name=sort]')!;
    sort.value = 'price-asc';
    sort.dispatchEvent(new Event('change', { bubbles: true }));
    await harness.fixture.whenStable();
    expect(links()[0]).toBe('/details/computer-accessories');
  });

  it('keeps filters when the mobile panel is closed and clears them only with Clear filters', async () => {
    const url = '/allproducts?category=phones&q=iPhone&type=both&maxPrice=1200&sort=price-desc';
    const harness = await RouterTestingHarness.create(url);
    const root = harness.routeNativeElement!;
    const toggle = root.querySelector<HTMLButtonElement>('.filterToggle')!;
    const button = (label: string) =>
      Array.from(root.querySelectorAll<HTMLButtonElement>('#catalog-filters button'))
        .find((control) => control.textContent.trim() === label)!;
    const router = TestBed.inject(Router);
    const focus = vi.spyOn(toggle, 'focus').mockImplementation(() => {
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(toggle.hasAttribute('aria-hidden')).toBe(false);
    });
    await vi.waitFor(() => expect(root.querySelector('a.productLink')).toBeTruthy());

    toggle.click();
    await harness.fixture.whenStable();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    button('Close filters').click();
    await harness.fixture.whenStable();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(router.url).toBe(url);
    expect(root.querySelector('h1')?.textContent).toContain('Mobile Phones');
    expect(focus).toHaveBeenCalledTimes(1);

    toggle.click();
    await harness.fixture.whenStable();
    button('Clear filters').click();
    await harness.fixture.whenStable();
    expect(router.url).toBe('/allproducts');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(focus).toHaveBeenCalledTimes(2);
    expect(root.querySelector('h1')?.textContent).toBe('All Products');
    expect(root.querySelector<HTMLSelectElement>('[name=category]')?.value).toBe('');
    expect(root.querySelector<HTMLSelectElement>('[name=sort]')?.value).toBe('latest');
    expect(root.querySelector('[aria-label="Active filters"]')).toBeNull();
  });

  it('opens the sign-in form for guests from either save button', async () => {
    account.set(null);
    const harness = await RouterTestingHarness.create('/allproducts');
    const buttons = await vi.waitFor(() => {
      const actions = harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('.productCard:first-child .productActions button');
      expect(actions).toHaveLength(2);
      return actions;
    });
    const registration = TestBed.inject(RegistrationEntry);
    for (const button of buttons) {
      button.click();
      expect(registration.request()).toEqual({ mode: 'signin', opener: button });
      expect(button.getAttribute('aria-pressed')).toBe('false');
      registration.close();
    }
  });

  it('marks the signed-in account’s listing and disables its purchase and save actions', async () => {
    const owned = {
      ...listings[0],
      id: '11111111-1111-1111-1111-111111111111',
      title: 'Owned test phone',
      ownerId: 'buyer',
      photos: [{ thumbnail_path: '/phone.webp' }],
      tradeExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    };
    saleCatalog.mockResolvedValueOnce([owned]);
    const harness = await RouterTestingHarness.create('/allproducts');
    const card = await vi.waitFor(() => {
      const element = harness.routeNativeElement!.querySelector('.productCard.isOwned');
      expect(element).toBeTruthy();
      return element!;
    });
    expect(card.querySelector('app-listing-image .ownedListingLabel')?.textContent).toBe('Owned');
    const actions = [...card.querySelectorAll<HTMLButtonElement>('.productActions button')];
    expect(actions).toHaveLength(2);
    expect(actions.every((button) => button.disabled)).toBe(true);
    const purchase = card.querySelector('.catalogListingAction');
    expect(purchase?.getAttribute('aria-disabled')).toBe('true');
    expect(purchase?.hasAttribute('href')).toBe(false);
    expect(card.querySelector('.productLink')?.getAttribute('href')).toContain(owned.id);
  });

  it('toggles saved states without following the product Details link', async () => {
    const published = {
      ...listings[0],
      id: '11111111-1111-1111-1111-111111111111',
      title: 'Published phone',
      ownerId: 'seller',
      isOwnListing: true,
      photos: [{ thumbnail_path: '/phone.webp' }],
    };
    saleCatalog.mockResolvedValueOnce([published]);
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/allproducts', Allproducts);
    const card = await vi.waitFor(() => {
      const product = harness.routeNativeElement!.querySelector('.productCard');
      expect(product?.textContent).toContain(published.title);
      return product!;
    });
    const [cart, favorite] = card.querySelectorAll('button');

    expect(card.querySelector('a')?.getAttribute('href')).toBe('/details/' + published.id);
    expect(card.querySelector('img')?.getAttribute('src')).toBe('/phone.webp');
    expect(card.querySelector('app-listing-type-badge')?.textContent?.trim()).toBe('Sale & trade');
    expect(card.querySelector('.productDetails')?.textContent).not.toContain('Sale & trade');
    expect(cart.getAttribute('aria-disabled')).toBe('false');
    cart.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    await harness.fixture.whenStable();
    expect(card.classList.contains('showConfirmation')).toBe(true);
    expect(card.classList.contains('isSaved')).toBe(true);
    expect(cart.querySelector('svg')?.getAttribute('fill')).toBe('currentColor');
    expect(card.querySelector('[role=status]')?.textContent).toContain('Added to cart');

    card.dispatchEvent(new Event('pointerleave'));
    await harness.fixture.whenStable();
    expect(card.classList.contains('showConfirmation')).toBe(false);

    favorite.click();
    await harness.fixture.whenStable();

    expect(cart.getAttribute('aria-pressed')).toBe('true');
    expect(favorite.getAttribute('aria-pressed')).toBe('true');
    expect(card.classList.contains('isSaved')).toBe(true);
    expect(card.classList.contains('showConfirmation')).toBe(true);
    expect(card.querySelector('[role=status]')?.textContent).toContain(
      'Added to cart and favorites',
    );
    expect(cart.textContent).toContain('Remove from cart');
    expect(favorite.textContent).toContain('Remove from fav');
    expect(favorite.querySelector('svg')?.getAttribute('fill')).toBe('currentColor');
    expect(TestBed.inject(Router).url).toBe('/allproducts');

    cart.click();
    favorite.click();
    await harness.fixture.whenStable();
    expect(cart.getAttribute('aria-pressed')).toBe('false');
    expect(favorite.getAttribute('aria-pressed')).toBe('false');
    expect(card.classList.contains('isSaved')).toBe(false);
    expect(card.querySelector('[role=status]')?.textContent?.trim()).toBe('');

    account.set({ user: { id: 'seller' } });
    await harness.fixture.whenStable();
    expect(cart.getAttribute('aria-disabled')).toBe('true');
    expect(favorite.disabled).toBe(true);
    expect(card.querySelector('.ownedListingLabel')?.textContent).toBe('Owned');
    cart.click();
    expect(cart.getAttribute('aria-pressed')).toBe('false');

    account.set({ user: { id: 'buyer' } });
    await harness.fixture.whenStable();
    expect(cart.getAttribute('aria-disabled')).toBe('false');
    expect(cart.textContent).toContain('Add to cart');
    cart.click();
    await harness.fixture.whenStable();
    expect(cart.getAttribute('aria-pressed')).toBe('true');
  });

  it('adds every eligible catalog card, including listings outside the local fixtures', async () => {
    saleCatalog.mockResolvedValueOnce([
      ...listings,
      { ...listings[0], id: 'new-phone', title: 'New phone' },
    ]);
    tradeListings.mockResolvedValueOnce([{ ...listings[0], id: 'trade-phone', type: 'Trade' }]);
    const harness = await RouterTestingHarness.create('/allproducts');
    const root = harness.routeNativeElement!;
    await vi.waitFor(() => expect(root.querySelectorAll('.productCard')).toHaveLength(6));
    for (const card of Array.from(root.querySelectorAll('.productCard'))) {
      const button = card.querySelector<HTMLButtonElement>('.productActions button')!;
      expect(button.getAttribute('aria-disabled')).toBe('false');
      button.click();
      await harness.fixture.whenStable();
      expect(button.getAttribute('aria-pressed')).toBe('true');
      expect(card.classList.contains('showConfirmation')).toBe(true);
    }
    expect(JSON.parse(localStorage.getItem('plata:cart')!)).toHaveLength(6);
  });

  it('updates brands with the category and removes only the requested active chip', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/allproducts?brand=Apple&minPrice=400', Allproducts);
    const root = harness.routeNativeElement!;
    const category = root.querySelector<HTMLSelectElement>('[name=category]')!;
    const brand = root.querySelector<HTMLSelectElement>('[name=brand]')!;
    await vi.waitFor(() => expect(brand.value).toBe('Apple'));
    category.value = 'home-appliances';
    category.dispatchEvent(new Event('change', { bubbles: true }));
    await harness.fixture.whenStable();

    expect(Array.from(brand.options, ({ value }) => value)).toEqual(['', 'Philips']);
    expect(brand.value).toBe('');
    expect(TestBed.inject(Router).url).toContain('minPrice=400');
    expect(TestBed.inject(Router).url).not.toContain('brand=');

    root.querySelector<HTMLButtonElement>('button[aria-label="Remove Min 400 GEL"]')!.click();
    await harness.fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/allproducts?category=home-appliances');
    expect(root.querySelector('a.productLink')?.getAttribute('href')).toBe(
      '/details/philips-coffee-machine',
    );
  });
});
