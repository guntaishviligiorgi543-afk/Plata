import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { vi } from 'vitest';
import { MarketplaceClient } from '../marketplace-client';
import { SavedListings } from '../saved-listings';
import { Profile } from './profile';

describe('Profile flows', () => {
  const owner = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const listing = { id, title: 'Phone', type: 'Sale', price: 123, status: 'Available', photos: [] };
  async function setup(url: string) {
    const account = signal({ user: { id: owner, email: 'owner@example.test' } });
    const api = {
      account,
      ready: Promise.resolve(),
      ensureProfile: vi.fn(),
      profile: async () => ({ name: 'Member', city: '', avatar: '' }),
      reviewSummary: async () => ({ review_count: 0, average_rating: null }),
      profileListings: vi.fn(async (user: string | null, ids: string[], own: boolean) =>
        user
          ? own
            ? [listing, { ...listing, id: 'draft-id', status: 'Draft' }]
            : [listing]
          : ids?.includes(id)
            ? [listing]
            : [],
      ),
      favoriteIds: async (user: string) => (user === owner ? [id, owner] : []),
      setFavorite: vi.fn(),
      manageListing: vi.fn().mockRejectedValue(new Error('Listing has an open trade offer')),
      profileTrades: async () => [
        {
          offer_id: 'offer',
          conversation_id: 'thread',
          partner_name: 'Partner',
          status: 'accepted',
          offered_device: { title: 'Mine' },
          received_device: { title: 'Theirs' },
        },
      ],
      updateProfile: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'profile', component: Profile },
          { path: 'profile/:id', component: Profile },
        ]),
        { provide: MarketplaceClient, useValue: api },
      ],
    });
    const harness = await RouterTestingHarness.create(url);
    const settle = async () => {
      await harness.fixture.whenStable();
      harness.detectChanges();
    };
    await settle();
    return { api, settle, root: harness.routeNativeElement! };
  }
  it('ignores private tab names even on the signed-in user’s public URL', async () => {
    const { api, root } = await setup('/profile/' + owner + '?tab=settings');
    expect(root.querySelectorAll('nav a')).toHaveLength(2);
    expect(root.textContent).not.toMatch(/owner@example|Archive|Settings|Draft/);
    expect(api.profileListings).toHaveBeenCalledWith(owner, undefined, false);
  });
  it('keeps the draft id and leaves the card active after a rejected archive', async () => {
    const { api, root, settle } = await setup('/profile');
    expect(root.querySelector('a[href*="draft="]')?.getAttribute('href')).toBe(
      '/add-product?draft=draft-id',
    );
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      Array.from(root.querySelectorAll('button'))
        .find((b) => b.textContent.trim() === 'Archive')!
        .click();
      await settle();
      expect(api.manageListing).toHaveBeenCalledWith(id, 'archive');
      expect(root.textContent).toContain('Listing has an open trade offer');
      expect(root.querySelector('.status')?.textContent).toContain('Active');
    } finally {
      confirm.mockRestore();
    }
  });
  it('links the participant’s devices to the returned conversation', async () => {
    const { root } = await setup('/profile?tab=trades');
    expect(root.querySelector('.devices')?.textContent).toMatch(
      /You offer.*Mine.*You receive.*Theirs/s,
    );
    expect(root.querySelector('a[href*="conversation"]')?.getAttribute('href')).toBe(
      '/chat?conversation=thread',
    );
  });
  it('removes an unavailable favorite and isolates sessions', async () => {
    const { api, root } = await setup('/profile?tab=favorites');
    const saved = TestBed.inject(SavedListings);
    expect(root.textContent).toContain('Listing unavailable');
    saved.remove('favorites', owner);
    expect(api.setFavorite).toHaveBeenCalledWith(owner, owner, false);
    expect(saved.favorites()).toHaveLength(1);
    api.account.set({ user: { id, email: 'other@example.test' } });
    expect(saved.favorites()).toEqual([]);
    expect(saved.unavailable()).toEqual([]);
  });
});
