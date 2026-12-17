import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Cart } from './cart';
import { SavedListings } from '../saved-listings';

describe('Cart', () => {
  let component: Cart;
  let fixture: ComponentFixture<Cart>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Cart],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(Cart);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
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
        expect(!!root.querySelector('.primary')).toBe(kind === 'cart');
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
