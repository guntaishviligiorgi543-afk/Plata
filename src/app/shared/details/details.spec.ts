import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { listings } from '../listings';
import { MarketplaceClient } from '../marketplace-client';
import { Details } from './details';

describe('Details', () => {
  let component: Details;
  let fixture: ComponentFixture<Details>;
  const remote = {
    ...listings[0],
    id: '11111111-1111-1111-1111-111111111111',
    ownerId: '33333333-3333-3333-3333-333333333333',
    seller: { name: 'Rated seller' },
    photos: [{ original_path: '/front.webp' }, { original_path: '/back.webp' }],
  };
  const match = {
    ...remote,
    id: '22222222-2222-2222-2222-222222222222',
    title: 'Related phone',
    ownerId: '44444444-4444-4444-4444-444444444444',
    seller: { name: 'New seller' },
  };
  const relatedListings = vi.fn(async () => [match]);
  const reviewSummary = vi.fn(async (id: string) =>
    id === remote.ownerId
      ? { review_count: 3, average_rating: 4.7 }
      : { review_count: 0, average_rating: null },
  );

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Details],
      providers: [
        provideRouter([{ path: 'details/:id', component: Details }]),
        {
          provide: MarketplaceClient,
          useValue: {
            account: signal(null),
            ready: Promise.resolve(),
            listing: async (id: string) => (id === match.id ? match : remote),
            relatedListings,
            reviewSummary,
            recordListingView: vi.fn(async () => undefined),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Details);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('keeps the related section visible when a listing has no matches', async () => {
    const harness = await RouterTestingHarness.create('/details/iphone-13');
    const section = harness.routeNativeElement?.querySelector('.relatedPanel');
    expect(section?.textContent).toContain('No related listings to show.');
  });

  it('loads same-category matches into the slider for a marketplace listing', async () => {
    const harness = await RouterTestingHarness.create('/details/' + remote.id);
    await vi.waitFor(() => {
      const card = harness.routeNativeElement?.querySelector('.relatedTrack .relatedCard');
      expect(relatedListings).toHaveBeenCalledWith(remote.id, remote.category);
      expect(card?.textContent).toContain(match.title);
      expect(card?.getAttribute('href')).toBe('/details/' + match.id);
    });
  });

  it('links the seller average to reviews and clears it for an unrated seller', async () => {
    const harness = await RouterTestingHarness.create('/details/' + remote.id);
    await vi.waitFor(() => {
      const card = harness.routeNativeElement?.querySelector('.sellerCard');
      const rating = card?.querySelector('.sellerRating');
      expect(reviewSummary).toHaveBeenCalledWith(remote.ownerId);
      expect(card?.textContent).toContain(remote.seller.name);
      expect(rating?.textContent).toContain('4.7/5');
      expect(rating?.getAttribute('href')).toBe('/profile/' + remote.ownerId + '?tab=reviews');
    });

    await harness.navigateByUrl('/details/' + match.id);
    await vi.waitFor(() => {
      const card = harness.routeNativeElement?.querySelector('.sellerCard');
      expect(reviewSummary).toHaveBeenCalledWith(match.ownerId);
      expect(card?.textContent).toContain(match.seller.name);
      expect(card?.querySelector('.sellerRating')).toBeNull();
    });
  });

  it('moves between enlarged photos on horizontal gestures and ignores cancelled gestures', async () => {
    const harness = await RouterTestingHarness.create('/details/' + remote.id);
    const dialog = await vi.waitFor(() => {
      const element = harness.routeNativeElement?.querySelector<HTMLDialogElement>('.photoDialog');
      expect(element).toBeTruthy();
      return element!;
    });
    Object.defineProperty(dialog, 'showModal', {
      value: () => dialog.setAttribute('open', ''),
    });
    harness.routeNativeElement!.querySelector<HTMLButtonElement>('.photoButton')!.click();
    await harness.fixture.whenStable();
    const image = dialog.querySelector('img')!;
    Object.defineProperty(image, 'setPointerCapture', { value: vi.fn() });
    const pointer = (type: string, clientX: number, clientY = 50) =>
      image.dispatchEvent(Object.assign(new MouseEvent(type, { clientX, clientY }), {
        pointerId: 1,
        isPrimary: true,
      }));

    pointer('pointerdown', 150);
    pointer('pointerup', 60);
    await harness.fixture.whenStable();
    expect(image.getAttribute('src')).toBe('/back.webp');

    pointer('pointerdown', 60);
    pointer('pointercancel', 60);
    pointer('pointerup', 150);
    await harness.fixture.whenStable();
    expect(image.getAttribute('src')).toBe('/back.webp');

    pointer('pointerdown', 60);
    pointer('pointerup', 150);
    await harness.fixture.whenStable();
    expect(image.getAttribute('src')).toBe('/front.webp');
  });
});
