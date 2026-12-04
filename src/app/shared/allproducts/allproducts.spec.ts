import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Allproducts } from './allproducts';

describe('Allproducts', () => {
  let component: Allproducts;
  let fixture: ComponentFixture<Allproducts>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Allproducts],
      providers: [provideRouter([])],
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
  beforeEach(() => {
    localStorage.removeItem('plata:cart');
    localStorage.removeItem('plata:favorites');
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'allproducts', component: Allproducts }])],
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
    expect(links()).toEqual(['/details/iphone-13']);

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
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/allproducts', Allproducts);
    const card = harness.routeNativeElement!.querySelector('.productCard')!;
    const [cart, favorite] = card.querySelectorAll('button');

    expect(card.querySelector('a')?.getAttribute('href')).toBe('/details/iphone-13');
    cart.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    await harness.fixture.whenStable();
    expect(card.classList.contains('showConfirmation')).toBe(true);
    expect(card.querySelector('[role=status]')?.textContent).toContain('Added to cart');

    card.dispatchEvent(new Event('pointerleave'));
    await harness.fixture.whenStable();
    expect(card.classList.contains('showConfirmation')).toBe(false);

    favorite.click();
    await harness.fixture.whenStable();

    expect(cart.getAttribute('aria-pressed')).toBe('true');
    expect(favorite.getAttribute('aria-pressed')).toBe('true');
    expect(card.classList.contains('isSaved')).toBe(true);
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
  });

  it('updates brands with the category and removes only the requested active chip', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/allproducts?brand=Apple&minPrice=400', Allproducts);
    const root = harness.routeNativeElement!;
    const category = root.querySelector<HTMLSelectElement>('[name=category]')!;
    const brand = root.querySelector<HTMLSelectElement>('[name=brand]')!;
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
