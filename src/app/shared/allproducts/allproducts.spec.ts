import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Allproducts } from './allproducts';
import { listings } from '../listings';
import { MarketplaceClient } from '../marketplace-client';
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
          useValue: { account: signal(null), ready: Promise.resolve(), saleCatalog: async () => [] },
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
  const account = signal<{ user: { id: string } } | null>(null);

  beforeEach(() => {
    account.set(null);
    localStorage.removeItem('plata:cart');
    localStorage.removeItem('plata:favorites');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'allproducts', component: Allproducts }]),
        { provide: MarketplaceClient, useValue: { account, ready: Promise.resolve(), saleCatalog } },
      ],
    });
  });

  it('keeps the last valid price results and clears all filters and sorting', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(
      '/allproducts?category=phones&minPrice=1000&sort=price-desc',
      Allproducts,
    );
    const root = harness.routeNativeElement!;
    const links = () =>
      Array.from(root.querySelectorAll('a.productLink'), (link) => link.getAttribute('href'));
    const max = root.querySelector<HTMLInputElement>('[name=maxPrice]')!;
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
    expect(root.querySelector('#catalog-max-error')).not.toBeNull();
    expect(links()).toEqual(['/details/iphone-13']);

    await enterMax('1025');
    expect(root.querySelector('.emptyCatalog h2')?.textContent).toBe('No listings found');

    root.querySelector<HTMLButtonElement>('#catalog-filters button[type=button]')!.click();
    await harness.fixture.whenStable();
    expect(root.querySelector('h1')?.textContent).toBe('All Products');
    expect(max.value).toBe('');
    expect(root.querySelector<HTMLSelectElement>('[name=sort]')?.value).toBe('latest');
    expect(links()).toHaveLength(4);

    const sort = root.querySelector<HTMLSelectElement>('[name=sort]')!;
    sort.value = 'price-asc';
    sort.dispatchEvent(new Event('change', { bubbles: true }));
    await harness.fixture.whenStable();
    expect(links()[0]).toBe('/details/computer-accessories');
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
    expect(cart.disabled).toBe(false);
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
    expect(cart.disabled).toBe(true);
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
