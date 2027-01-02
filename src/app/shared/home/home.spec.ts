import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Home } from './home';
import { listings } from '../listings';
import { MarketplaceClient } from '../marketplace-client';

describe('Home', () => {
  let component: Home;
  let fixture: ComponentFixture<Home>;
  const listing = { ...listings[0], title: 'Published phone', photos: [{ thumbnail_path: '/phone.webp' }] };
  const saleCatalog = vi.fn(async () => [listing]);
  const tradeListings = vi.fn(async () => [listing]);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Home],
      providers: [
        provideRouter([]),
        {
          provide: MarketplaceClient,
          useValue: {
            account: () => null,
            ready: Promise.resolve(),
            marketSnapshots: async () => [],
            saleCatalog,
            tradeListings,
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

  it('keeps the three most viewed listings and puts the first slide after the last', async () => {
    saleCatalog.mockResolvedValueOnce(
      [2, 12, 5, 9].map((viewCount) => ({
        ...listing,
        id: 'phone-' + viewCount,
        viewCount,
      })),
    );
    const rankedFixture = TestBed.createComponent(Home);
    await rankedFixture.whenStable();

    const root: HTMLElement = rankedFixture.nativeElement;
    const links = (selector: string) =>
      Array.from(root.querySelectorAll(selector), (card) => card.getAttribute('href'));
    expect(links('.shelfCard:not([data-shelf-copy])')).toEqual([
      '/details/phone-12',
      '/details/phone-9',
      '/details/phone-5',
    ]);
    expect(links('.shelfCard[data-shelf-copy="1"]')).toEqual(['/details/phone-12']);
  });

  it('shows the ten latest trade offers and loops from the last to the first', async () => {
    tradeListings.mockResolvedValueOnce(
      Array.from({ length: 11 }, (_, index) => ({
        ...listing,
        id: 'trade-' + index,
        photos: [
          { thumbnail_path: '/phone.webp' },
          { thumbnail_path: '/side-thumb.webp', gallery_path: '/side.webp' },
        ],
      })),
    );
    const carouselFixture = TestBed.createComponent(Home);
    await carouselFixture.whenStable();

    const carousel: HTMLElement = carouselFixture.nativeElement.querySelector('.tradeCarousel');
    const cards = carousel.querySelectorAll('.tradeCard:not([data-shelf-copy])');
    expect(cards).toHaveLength(10);
    expect(cards[0].querySelector('a')?.getAttribute('href')).toBe('/details/trade-0');
    expect(cards[9].querySelector('a')?.getAttribute('href')).toBe('/details/trade-9');
    expect(cards[9].nextElementSibling?.querySelector('a')?.getAttribute('href')).toBe(
      '/details/trade-0',
    );
    expect(cards[9].nextElementSibling?.getAttribute('aria-hidden')).toBe('true');
    const secondPhoto = cards[0].querySelectorAll<HTMLButtonElement>('.tradeThumbnails button')[1];
    secondPhoto.click();
    await carouselFixture.whenStable();
    expect(secondPhoto.getAttribute('aria-pressed')).toBe('true');
    expect(cards[0].querySelector('.tradePhoto img')?.getAttribute('src')).toBe('/side.webp');
  });
});
