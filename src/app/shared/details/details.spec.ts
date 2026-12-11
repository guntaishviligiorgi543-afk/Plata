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
  const remote = { ...listings[0], id: '11111111-1111-1111-1111-111111111111' };
  const match = { ...remote, id: '22222222-2222-2222-2222-222222222222', title: 'Related phone' };
  const relatedListings = vi.fn(async () => [match]);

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
            listing: async () => remote,
            relatedListings,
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
});
