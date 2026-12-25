import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Cart } from './cart';
import { SavedListings } from '../saved-listings';
import { MarketplaceClient } from '../marketplace-client';
import { signal } from '@angular/core';

describe('Cart', () => {
  let component: Cart;
  let fixture: ComponentFixture<Cart>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Cart],
      providers: [
        provideRouter([]),
        { provide: MarketplaceClient, useValue: { account: signal({ user: { id: 'buyer' } }), ready: Promise.resolve() } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Cart);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it.each(['cart', 'favorites'] as const)('closes an empty %s drawer and opens Shop', (kind) => {
    const saved = TestBed.inject(SavedListings);
    const key = 'plata:' + kind;
    const original = localStorage.getItem(key);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const dismiss = vi.fn();
    component.dismissed.subscribe(dismiss);
    try {
      saved.clear(kind);
      fixture.componentRef.setInput('collection', kind);
      fixture.detectChanges();
      const button: HTMLButtonElement = fixture.nativeElement.querySelector('.empty button');
      button.click();
      expect(dismiss).toHaveBeenCalledOnce();
      expect(navigate).toHaveBeenCalledWith(['/allproducts']);
    } finally {
      if (original === null) localStorage.removeItem(key);
      else localStorage.setItem(key, original);
    }
  });

  it.each([
    ['cart', 'View Cart'],
    ['favorites', 'View Favs'],
  ] as const)('keeps the %s page link in the drawer footer', (kind, label) => {
    const saved = TestBed.inject(SavedListings);
    const key = 'plata:' + kind;
    const original = localStorage.getItem(key);
    const dismiss = vi.fn();
    component.dismissed.subscribe(dismiss);

    try {
      fixture.componentRef.setInput('collection', kind);
      saved.clear(kind);
      fixture.detectChanges();

      const root: HTMLElement = fixture.nativeElement;
      const link = root.querySelector<HTMLAnchorElement>('footer a')!;
      expect(link.textContent?.trim()).toBe(label);
      expect(link.getAttribute('href')).toBe('/' + kind);
      expect(root.querySelector('footer button')).toBeNull();
      const click = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
      click.preventDefault();
      link.dispatchEvent(click);
      expect(dismiss).toHaveBeenCalledOnce();

      saved.add(kind, 'iphone-13');
      fixture.detectChanges();

      const controls = root.querySelectorAll('footer a, footer button');
      expect(Array.from(controls, (control) => control.textContent?.trim())).toEqual([
        label,
        kind === 'cart' ? 'Clear cart' : 'Clear favorites',
      ]);
    } finally {
      if (original === null) localStorage.removeItem(key);
      else localStorage.setItem(key, original);
    }
  });

  it('links the whole product to its details and keeps collection actions separate', () => {
    const saved = TestBed.inject(SavedListings);
    const root: HTMLElement = fixture.nativeElement;
    const original = ['cart', 'favorites'].map(key => localStorage.getItem('plata:' + key));
    try {
      for (const kind of ['cart', 'favorites'] as const) {
        saved.clear(kind);
        saved.add(kind, 'iphone-13');
        fixture.componentRef.setInput('collection', kind);
        fixture.detectChanges();
        const link = root.querySelector('a.product')!;
        expect(link.getAttribute('href')).toBe('/details/iphone-13');
        expect(link.querySelector('.category')?.textContent).toContain('Phones');
        expect(link.querySelector('.price')?.textContent).toContain('GEL');
        expect(link.querySelector('button')).toBeNull();
        expect(!!root.querySelector('.actions .primary')).toBe(kind === 'cart');
      }
      root.querySelector<HTMLButtonElement>('footer button')!.click();
      expect(saved.favorites()).toHaveLength(0);
      expect(saved.cart()).toHaveLength(1);
    } finally {
      original.forEach((value, i) => {
        const key = i ? 'plata:favorites' : 'plata:cart';
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      });
    }
  });
});
