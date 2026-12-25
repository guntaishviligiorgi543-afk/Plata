import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Chat } from './chat';

describe('Chat', () => {
  let component: Chat;
  let fixture: ComponentFixture<Chat>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Chat],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(Chat);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('keeps late receipt confirmation available until a problem is reported', async () => {
    const doneAt = Date.parse('2026-12-20T12:00:00Z');
    const trade = {
      id: 'offer',
      requested_id: 'requested',
      offered_id: 'offered',
      status: 'accepted',
      response_deadline: new Date(doneAt).toISOString(),
      cancel_requested_by: null,
      problem_reported_by: null,
      trade_confirmations: [{ user_id: 'peer', confirmed_at: new Date(doneAt).toISOString() }],
      trade_offer_revisions: [],
      reviews: [],
    };
    const thread = {
      id: 'thread',
      listing_id: 'requested',
      owner_id: 'peer',
      initiator_id: 'current',
      messages: [],
      trade_offers: [trade],
      buy_offers: [],
    };
    component['clock'].set(doneAt + 73 * 60 * 60 * 1000);
    component['thread'].set(thread);
    await fixture.whenStable();
    const details = () => (fixture.nativeElement as HTMLElement).querySelector('.trade')?.textContent;

    expect(details()).toContain('Confirmation Overdue');
    expect(details()).toContain('Confirm receipt');
    expect(details()).not.toContain('Request cancellation');

    component['thread'].set({
      ...thread,
      trade_offers: [{ ...trade, problem_reported_by: 'peer' }],
      buy_offers: [],
    });
    await fixture.whenStable();
    expect(details()).toContain('Both devices stay reserved');
    expect(details()).not.toContain('Confirm receipt');
  });
});
