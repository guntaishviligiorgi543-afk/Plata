import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { listings, MarketplaceListing } from '../listings';
import { MarketplaceClient } from '../marketplace-client';
import { RegistrationEntry } from '../profile/registration-entry';
import { SavedListings } from '../saved-listings';
import { Header } from './header';

describe('Header', () => {
  let component: Header;
  let fixture: ComponentFixture<Header>;
  const account = signal<{ user: { id: string } } | null>(null);
  const signOut = vi.fn(async () => account.set(null));
  const sale = { ...listings[0], type: 'Sale', id: 'sale-phone', price: 120 } as const;
  const trade = { ...listings[0], type: 'Trade', id: 'trade-phone', title: 'Pixel' } as const;
  const saleCatalog = vi.fn(async (): Promise<MarketplaceListing[]> => [sale, listings[0]]);
  const tradeListings = async (): Promise<MarketplaceListing[]> => [trade, listings[0]];

  beforeEach(async () => {
    account.set(null);
    signOut.mockClear();
    await TestBed.configureTestingModule({
      imports: [Header],
      providers: [
        provideRouter([]),
        {
          provide: MarketplaceClient,
          useValue: { account, signOut, saleCatalog, tradeListings, ready: Promise.resolve() },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Header);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('replays the matching icon border only when an item is added', async () => {
    account.set({ user: { id: 'buyer' } });
    const saved = TestBed.inject(SavedListings);
    saved.clear('cart');
    saved.clear('favorites');
    const root: HTMLElement = fixture.nativeElement;
    const pulse = (target: string) =>
      root.querySelector(`[popovertarget="header-${target}"] .savedBorderPulse`);
    const id = listings[0].id;

    expect(pulse('cart')).toBeNull();
    expect(pulse('favorites')).toBeNull();
    try {
      expect(saved.add('cart', id)).toBe(true);
      await fixture.whenStable();
      const first = pulse('cart');
      expect(first).not.toBeNull();
      expect(pulse('favorites')).toBeNull();

      saved.add('cart', id);
      saved.remove('cart', id);
      await fixture.whenStable();
      expect(pulse('cart')).toBe(first);

      saved.add('cart', id);
      saved.add('favorites', id);
      await fixture.whenStable();
      expect(pulse('cart')).not.toBe(first);
      expect(pulse('favorites')).not.toBeNull();
    } finally {
      saved.clear('cart');
      saved.clear('favorites');
    }
  });

  it('shows product and type matches in place with links to listing details', async () => {
    const root: HTMLElement = fixture.nativeElement;
    const input = root.querySelector<HTMLInputElement>('input[type=search]')!;
    const hrefs = () =>
      Array.from(root.querySelectorAll('.headerSearchCard'), (link) => link.getAttribute('href'));
    const search = async (query: string) => {
      input.value = query;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await fixture.whenStable();
    };

    await search('sale');
    expect(hrefs()).toEqual(['/details/sale-phone', '/details/iphone-13']);
    expect(root.querySelector('.headerSearchCard')?.textContent).toContain('120 GEL');
    await search('trade');
    expect(hrefs()).toEqual(['/details/iphone-13', '/details/trade-phone']);
    await search('sale & trade');
    expect(hrefs()).toEqual(['/details/iphone-13']);
    await search('Pixel');
    expect(hrefs()).toEqual(['/details/trade-phone']);

    const submit = new SubmitEvent('submit', { bubbles: true, cancelable: true });
    input.form!.dispatchEvent(submit);
    expect(submit.defaultPrevented).toBe(true);
    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('shows a link to all results only when the preview limit is exceeded', async () => {
    saleCatalog.mockResolvedValueOnce(
      Array.from({ length: 11 }, (_, index) => ({
        ...sale,
        id: 'sale-' + index,
        title: index === 10 ? 'Test laptop' : 'Test phone ' + index,
      })),
    );
    const root: HTMLElement = fixture.nativeElement;
    const input = root.querySelector<HTMLInputElement>('input[type=search]')!;
    const search = async (query: string) => {
      input.value = query;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await fixture.whenStable();
    };

    await search('Test phone');
    expect(root.querySelectorAll('.headerSearchCard')).toHaveLength(10);
    expect(root.querySelector('.headerSearchFooter a')).toBeNull();

    await search('Test');
    expect(root.querySelectorAll('.headerSearchCard')).toHaveLength(10);
    expect(root.querySelector('.headerSearchFooter a')?.getAttribute('href')).toBe(
      '/search?q=Test',
    );
  });

  it('allows the account disclosure to toggle and closes it on an outside click', () => {
    const menu: HTMLDetailsElement = fixture.nativeElement.querySelector('.headerAccount');
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    menu.querySelector('summary')!.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);

    menu.open = true;
    document.body.click();
    expect(menu.open).toBe(false);
  });

  it.each([
    ['Sign up', 'signup'],
    ['Sign in', 'signin'],
  ])('opens the matching auth dialog for %s', async (label, mode) => {
    const menu: HTMLDetailsElement = fixture.nativeElement.querySelector('.headerAccount');
    menu.open = true;
    const buttons = [...menu.querySelectorAll<HTMLButtonElement>('nav button')];
    expect(buttons.map((button) => button.textContent?.trim())).toEqual(['Sign up', 'Sign in']);
    buttons.find((button) => button.textContent?.trim() === label)!.click();
    await fixture.whenStable();

    expect(menu.open).toBe(false);
    expect(TestBed.inject(RegistrationEntry).request()).toEqual({
      mode,
      opener: menu.querySelector('summary'),
    });
  });

  it('offers profile and signs out when a session is present', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    account.set({ user: { id: 'test-user' } });
    await fixture.whenStable();
    const menu: HTMLDetailsElement = fixture.nativeElement.querySelector('.headerAccount');
    menu.open = true;
    const signOutButton = menu.querySelector<HTMLButtonElement>('nav button')!;
    expect(signOutButton.textContent?.trim()).toBe('Sign out');
    expect(menu.querySelector('nav a')?.getAttribute('href')).toBe('/profile');
    signOutButton.click();
    await fixture.whenStable();

    expect(signOut).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith(['/home']);
    expect(menu.open).toBe(false);
    expect(menu.querySelector('nav button')?.textContent?.trim()).toBe('Sign up');
  });
});
