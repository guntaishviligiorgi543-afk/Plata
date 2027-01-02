import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { vi } from 'vitest';
import { MarketplaceClient, ProfileSale, ProfileTrade } from '../marketplace-client';
import { SavedListings } from '../saved-listings';
import { Profile } from './profile';

describe('Profile flows', () => {
  const owner = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const listing = { id, title: 'Phone', type: 'Sale', price: 123, status: 'Available', photos: [] };
  async function setup(
    url: string,
    listings?: (typeof listing)[],
    trades?: ProfileTrade[],
    sales: ProfileSale[] = [],
  ) {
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
            ? (listings ?? [listing, { ...listing, id: 'draft-id', status: 'Draft' }])
            : [listing]
          : ids?.includes(id)
            ? [listing]
            : [],
      ),
      favoriteIds: async (user: string) => (user === owner ? [id, owner] : []),
      setFavorite: vi.fn(),
      manageListing: vi.fn().mockRejectedValue(new Error('Listing is unavailable for this action')),
      profileTrades: async () => trades ?? [
        {
          offer_id: 'offer',
          conversation_id: 'thread',
          partner_name: 'Partner',
          status: 'accepted',
          offered_device: { title: 'Mine' },
          received_device: { title: 'Theirs' },
        },
      ],
      profileSales: async () => sales,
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
    const dialog = harness.routeNativeElement!.querySelector('dialog')!;
    dialog.showModal = () => {
      dialog.open = true;
    };
    dialog.close = () => {
      dialog.open = false;
      dialog.dispatchEvent(new Event('close'));
    };
    return { api, settle, root: harness.routeNativeElement! };
  }
  it('combines listing type and status without mixing sale and trade listings', async () => {
    const { root, settle } = await setup('/profile', [
      listing,
      { ...listing, id: 'trade', type: 'Trade', title: 'Laptop' },
      { ...listing, id: 'both', type: 'Both', title: 'Tablet', status: 'Draft' },
    ]);
    const selectType = async (label: string) => {
      root.querySelector<HTMLButtonElement>('[aria-label^="Filter by type "]')!.click();
      await settle();
      Array.from(root.querySelectorAll<HTMLButtonElement>('.options button'))
        .find((b) => b.textContent.trim() === label)!
        .click();
      await settle();
    };
    const titles = () => Array.from(root.querySelectorAll('.productCard h2'), (h) => h.textContent);
    await selectType('Sale');
    expect(titles()).toEqual(['Phone']);
    await selectType('Trade');
    expect(titles()).toEqual(['Laptop']);
    await selectType('Trade & Sale');
    expect(titles()).toEqual(['Tablet']);
    root.querySelectorAll<HTMLButtonElement>('.filters > button')[1].click();
    await settle();
    expect(titles()).toEqual([]);
    await selectType('All types');
    expect(titles()).toHaveLength(2);
  });
  it('sorts before paging and resets the page on sort and filter changes', async () => {
    const listings = Array.from({ length: 13 }, (_, i) => ({
      ...listing,
      id: String(i),
      title: 'Phone ' + (13 - i),
      publishedAt: new Date(2026, 0, i + 1).toISOString(),
    }));
    const { root, settle } = await setup('/profile', listings);
    const scroll = vi.fn();
    root.querySelector('main > section')!.scrollIntoView = scroll;
    const titles = () => Array.from(root.querySelectorAll('.productCard h2'), (h) => h.textContent);
    const click = async (label: string) => {
      Array.from(root.querySelectorAll('button'))
        .find((b) => b.textContent.trim() === label)!
        .click();
      await settle();
    };
    expect(titles()).toHaveLength(12);
    expect(titles()[0]).toBe('Phone 1');
    await click('Next');
    expect(scroll).toHaveBeenCalledOnce();
    expect(titles()).toEqual(['Phone 13']);
    await click('Newest');
    await click('Oldest');
    expect(titles()[0]).toBe('Phone 13');
    await click('Oldest');
    await click('A-Z');
    expect(titles()[0]).toBe('Phone 1');
    await click('Next');
    await click('Active');
    expect(titles()).toHaveLength(12);
  });
  it('requires confirmation before irreversible deletion and keeps archived items separate', async () => {
    const { api, root, settle } = await setup('/profile', [
      listing,
      { ...listing, id: 'hidden', title: 'Hidden', status: 'Archived' },
    ]);
    expect(root.textContent).not.toContain('Hidden');
    const remove = root.querySelector<HTMLButtonElement>('.delete')!;
    const dialog = root.querySelector('dialog')!;
    remove.click();
    await settle();
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain('cannot be undone');
    dialog.querySelector('button')!.click();
    await settle();
    expect(dialog.open).toBe(false);
    expect(api.manageListing).not.toHaveBeenCalled();
    remove.click();
    await settle();
    dialog.querySelector<HTMLButtonElement>('.primary')!.click();
    await settle();
    expect(api.manageListing).toHaveBeenCalledWith(id, 'delete');
  });
  it('shows only unexpired archives and offers restoration', async () => {
    const trade = {
      ...listing,
      type: 'Trade',
      status: 'Archived',
      tradeExpiresAt: new Date(Date.now() + 60000).toISOString(),
    };
    const { root, api, settle } = await setup('/profile?tab=archived', [
      trade,
      { ...listing, id: 'other', title: 'Active item' },
      { ...trade, id: 'expired', title: 'Expired item', tradeExpiresAt: new Date(0).toISOString() },
    ]);
    expect(root.textContent).not.toMatch(/Active item|Expired item/);
    expect(root.querySelector('.expiry')).toBeTruthy();
    Array.from(root.querySelectorAll('button'))
      .find((b) => b.textContent.trim() === 'Restore')!
      .click();
    await settle();
    expect(api.manageListing).toHaveBeenCalledWith(id, 'restore');
  });
  it('explains the original trade deadline before archiving', async () => {
    const trade = {
      ...listing,
      type: 'Both',
      tradeExpiresAt: new Date(Date.now() + 60000).toISOString(),
    };
    const { api, root, settle } = await setup('/profile', [trade]);
    root.querySelector<HTMLButtonElement>('[aria-label="Archive"]')!.click();
    await settle();
    expect(root.querySelector('dialog')!.textContent).toContain('does not restart');
    expect(api.manageListing).not.toHaveBeenCalled();
  });
  it('shows expired trade-only listings in Archived without a restore button', async () => {
    const expired = {
      ...listing,
      id: 'expired-trade',
      title: 'Expired trade-only listing',
      type: 'Trade',
      tradeExpiresAt: new Date(Date.now() - 60000).toISOString(),
    };
    const archived = {
      ...expired, id: 'auto-archived', title: 'Automatically archived listing',
      status: 'Archived', archivedByTradeExpiry: true,
    };
    const { root, settle } = await setup('/profile', [
      expired,
      archived,
      { ...expired, id: 'both', title: 'Expired combined listing', type: 'Both' },
      { ...expired, id: 'sale', title: 'Expired sale listing', type: 'Sale' },
    ]);
    expect(root.textContent).not.toContain(expired.title);
    expect(root.textContent).not.toContain('Expired combined listing');
    expect(root.textContent).not.toContain('Expired sale listing');
    expect(root.querySelector('a[href="/profile?tab=archived"]')).not.toBeNull();
    await TestBed.inject(Router).navigateByUrl('/profile?tab=archived');
    await settle();
    expect(root.textContent).toContain(expired.title);
    expect(root.textContent).toContain('Automatically archived listing');
    expect(root.textContent).toContain('Expired combined listing');
    expect(root.textContent).toContain('Expired sale listing');
    expect(root.querySelectorAll('.productCard')).toHaveLength(4);
    expect(root.textContent).toContain('Listing period ended');
    expect(root.textContent).not.toMatch(/Restore|Auto-deletes/);
  });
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
    root.querySelector<HTMLButtonElement>('[aria-label="Archive"]')!.click();
    await settle();
    root.querySelector<HTMLButtonElement>('dialog .primary')!.click();
    await settle();
    expect(api.manageListing).toHaveBeenCalledWith(id, 'archive');
    expect(root.textContent).toContain('Listing is unavailable for this action');
    expect(root.querySelector('.status')?.textContent).toContain('Active');
  });
  it('links the participant’s devices to the returned conversation', async () => {
    const { root } = await setup('/profile?tab=trades');
    expect(root.querySelector('.devices')?.textContent).toMatch(
      /You offer.*Mine.*You receive.*Theirs/s,
    );
    expect(root.querySelector('a[href*="conversation"]')?.getAttribute('href')).toBe(
      '/chat?conversation=thread&offer=offer',
    );
  });
  it('expands confirmation and history independently across the trade page size', async () => {
    const createTrade = (status: string, index: number): ProfileTrade => ({
      offer_id: `${status}-${index}`,
      conversation_id: `thread-${status}-${index}`,
      partner_name: `Partner ${index}`,
      status,
      created_at: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
      accepted_at: null,
      response_deadline: new Date(Date.now() + 86400000).toISOString(),
      first_confirmed_at: null,
      confirmed_by_me: false,
      problem_reported: false,
      cancellation_requested: false,
      offered_device: { id: 'mine', title: 'Mine', photo_path: null },
      received_device: { id: 'theirs', title: 'Theirs', photo_path: null },
    });
    const { root, settle } = await setup('/profile?tab=trades', undefined, [
      createTrade('accepted', 0),
      createTrade('accepted', 1),
      createTrade('pending', 0),
      ...Array.from({ length: 13 }, (_, index) => createTrade('completed', index)),
    ]);
    const count = (section: string) => root.querySelectorAll(`#${section}-trades article`).length;
    const toggle = (section: string) =>
      root.querySelector<HTMLButtonElement>(`[aria-controls="${section}-trades"]`);
    expect(count('awaiting-confirmation')).toBe(1);
    expect(count('trade-history')).toBe(1);
    expect(toggle('open-offers')).toBeNull();
    expect(root.querySelector('#trade-history-trades h3')?.textContent).toContain('Partner 12');
    toggle('trade-history')!.click();
    await settle();
    expect(count('trade-history')).toBe(13);
    expect(toggle('trade-history')?.getAttribute('aria-expanded')).toBe('true');
    expect(count('awaiting-confirmation')).toBe(1);
    toggle('awaiting-confirmation')!.click();
    await settle();
    expect(count('awaiting-confirmation')).toBe(2);
    toggle('trade-history')!.click();
    await settle();
    expect(count('trade-history')).toBe(1);
    expect(count('awaiting-confirmation')).toBe(2);
  });
  it('shows purchases and sales in the renamed activity tab with independently expandable history', async () => {
    const sale: ProfileSale = {
      id: 'sale',
      conversationId: 'sale-chat',
      title: 'Test accessories',
      partner: 'Buyer',
      price: 45,
      role: 'seller',
      status: 'selected',
      createdAt: '2026-12-20T12:00Z',
      removeAt: null,
    };
    const { root, settle } = await setup('/profile?tab=trades', undefined, [], [
      sale,
      { ...sale, id: 'buy', conversationId: 'buy-chat', partner: 'Seller', role: 'buyer', status: 'completed' },
      { ...sale, id: 'other-sale', status: 'completed' },
    ]);
    expect(root.querySelector('nav a[aria-current="page"]')?.textContent).toContain('My Trades & Sales');
    expect(root.querySelector('#sale-confirmation-sales')?.textContent).toContain('Sale to Buyer');
    expect(root.querySelector('#sale-confirmation-sales')?.textContent).toContain('45 GEL');
    expect(root.querySelector('#sale-confirmation-sales a')?.getAttribute('href')).toBe('/chat?conversation=sale-chat');
    expect(root.querySelectorAll('#sale-history-sales article')).toHaveLength(1);
    expect(root.querySelector('#sale-history-sales')?.textContent).toContain('Purchase from Seller');
    root.querySelector<HTMLButtonElement>('[aria-controls="sale-history-sales"]')!.click();
    await settle();
    expect(root.querySelectorAll('#sale-history-sales article')).toHaveLength(2);
    const completed = Array.from(root.querySelectorAll<HTMLButtonElement>('.filters button'))
      .find((button) => button.textContent.trim() === 'Completed');
    completed!.click();
    await settle();
    expect(root.querySelector('#sale-confirmation-sales')).toBeNull();
    expect(root.querySelectorAll('#sale-history-sales article')).toHaveLength(2);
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
