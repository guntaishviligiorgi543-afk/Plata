import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Home } from './home';
import { listings } from '../listings';
import { MarketplaceClient } from '../marketplace-client';

describe('Home', () => {
  let component: Home;
  let fixture: ComponentFixture<Home>;
  const listing = { ...listings[0], title: 'Published phone', photos: [{ thumbnail_path: '/phone.webp' }] };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Home],
      providers: [
        provideRouter([]),
        {
          provide: MarketplaceClient,
          useValue: {
            ready: Promise.resolve(),
            saleCatalog: async () => [listing],
            tradeListings: async () => [listing],
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Home);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('renders published card content in the latest sections and matching category shelf', async () => {
    const root: HTMLElement = fixture.nativeElement;
    await vi.waitFor(() => {
      for (const selector of ['.listingCard', '.tradeCard', '.shelfCard']) {
        const cards = root.querySelectorAll(selector);
        expect(cards).toHaveLength(1);
        expect(cards[0].textContent).toContain(listing.title);
        expect(cards[0].querySelector('img')?.getAttribute('src')).toBe('/phone.webp');
      }
      expect(root.querySelectorAll('.productShelf')).toHaveLength(1);
    });
  });
});
