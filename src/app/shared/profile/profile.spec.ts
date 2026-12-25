import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Profile } from './profile';

describe('Profile', () => {
  let component: Profile;
  let fixture: ComponentFixture<Profile>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Profile],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(Profile);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('moves a reserved trade to history when the confirmation window ends', () => {
    const confirmationTime = Date.parse('2026-12-20T12:00:00Z');
    const deadline = confirmationTime + 72 * 60 * 60 * 1000;
    const trade = {
      offer_id: 'trade',
      conversation_id: 'conversation',
      partner_name: 'Trader',
      status: 'accepted',
      created_at: new Date(confirmationTime - 86400000).toISOString(),
      accepted_at: new Date(confirmationTime - 86400000).toISOString(),
      response_deadline: new Date(confirmationTime).toISOString(),
      first_confirmed_at: new Date(confirmationTime).toISOString(),
      confirmed_by_me: true,
      problem_reported: false,
      cancellation_requested: false,
      offered_device: { id: 'first', title: 'Phone', photo_path: null },
      received_device: { id: 'second', title: 'Laptop', photo_path: null },
    };
    component['trades'].set([trade]);
    component['tradeClock'].set(deadline - 60000);

    const [awaiting] = component['tradeSections']();
    expect(awaiting.heading).toBe('Awaiting confirmation');
    expect(awaiting.trades[0].timeLeft).toBe('1m');

    component['tradeClock'].set(deadline);
    const [history] = component['tradeSections']();
    expect(history.heading).toBe('Trade history');
    expect(history.trades[0].displayStatus).toBe('confirmation overdue');
    expect(history.trades[0].timeLeft).toBeNull();

    component['trades'].set([{ ...trade, status: 'completed' }]);
    expect(component['tradeSections']()[0].trades[0].displayStatus).toBe('completed');
  });
});
