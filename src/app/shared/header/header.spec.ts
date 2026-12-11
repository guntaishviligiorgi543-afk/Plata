import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { MarketplaceClient } from '../marketplace-client';
import { RegistrationEntry } from '../profile/registration-entry';
import { Header } from './header';

describe('Header', () => {
  let component: Header;
  let fixture: ComponentFixture<Header>;
  const account = signal<{ user: { id: string } } | null>(null);
  const signOut = vi.fn(async () => account.set(null));

  beforeEach(async () => {
    account.set(null);
    signOut.mockClear();
    await TestBed.configureTestingModule({
      imports: [Header],
      providers: [
        provideRouter([]),
        { provide: MarketplaceClient, useValue: { account, signOut, ready: Promise.resolve() } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Header);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('allows the account disclosure to toggle and closes it on an outside click', () => {
    const menu: HTMLDetailsElement = fixture.nativeElement.querySelector('.headerAccount');
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    menu.querySelector('summary')!.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);

    menu.open = true;
    document.body.click();
    expect(menu.open).toBe(false);
  });

  it.each([
    ['Sign up', 'signup'],
    ['Sign in', 'signin'],
  ])('opens the matching auth dialog for %s', async (label, mode) => {
    const menu: HTMLDetailsElement = fixture.nativeElement.querySelector('.headerAccount');
    menu.open = true;
    const buttons = [...menu.querySelectorAll<HTMLButtonElement>('nav button')];
    expect(buttons.map((button) => button.textContent?.trim())).toEqual(['Sign up', 'Sign in']);
    buttons.find((button) => button.textContent?.trim() === label)!.click();
    await fixture.whenStable();

    expect(menu.open).toBe(false);
    expect(TestBed.inject(RegistrationEntry).request()).toEqual({
      mode,
      opener: menu.querySelector('summary'),
    });
  });

  it('offers profile and signs out when a session is present', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    account.set({ user: { id: 'test-user' } });
    await fixture.whenStable();
    const menu: HTMLDetailsElement = fixture.nativeElement.querySelector('.headerAccount');
    menu.open = true;
    const signOutButton = menu.querySelector<HTMLButtonElement>('nav button')!;
    expect(signOutButton.textContent?.trim()).toBe('Sign out');
    expect(menu.querySelector('nav a')?.getAttribute('href')).toBe('/profile');
    signOutButton.click();
    await fixture.whenStable();

    expect(signOut).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith(['/home']);
    expect(menu.open).toBe(false);
    expect(menu.querySelector('nav button')?.textContent?.trim()).toBe('Sign up');
  });
});
