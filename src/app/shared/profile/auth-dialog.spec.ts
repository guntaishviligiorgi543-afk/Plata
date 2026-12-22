import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { MarketplaceClient } from '../marketplace-client';
import { AuthDialog } from './auth-dialog';

describe('Optional registration details', () => {
  afterEach(() => vi.unstubAllGlobals());
  async function setup() {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const api = {
      clearRegistration: vi.fn(),
      clearPasswordRecovery: vi.fn(),
      completeRegistration: vi.fn(),
      registrationCities: async () => ['Batumi', 'Tbilisi'],
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: MarketplaceClient, useValue: api }],
    });
    const fixture = TestBed.createComponent(AuthDialog);
    const root: HTMLElement = fixture.nativeElement;
    const dialog = HTMLDialogElement.prototype;
    const original = Object.getOwnPropertyDescriptor(dialog, 'showModal');
    Object.defineProperty(dialog, 'showModal', { configurable: true, value: vi.fn() });
    try {
      fixture.componentInstance['step'].set('contact');
      fixture.detectChanges();
      await fixture.componentInstance['loadCities']();
      fixture.detectChanges();
    } finally {
      if (original) Object.defineProperty(dialog, 'showModal', original);
      else Reflect.deleteProperty(dialog, 'showModal');
    }
    const input = root.querySelector('input')!;
    input.value = '555 12 34 56';
    input.dispatchEvent(new Event('input'));
    root.querySelector('summary')!.click();
    root.querySelectorAll<HTMLButtonElement>('.cityList button')[1].click();
    fixture.detectChanges();
    return { api, root, fixture };
  }
  it('saves the selected city and a single Georgian prefix', async () => {
    const { api, root, fixture } = await setup();
    root.querySelector<HTMLButtonElement>('.contactActions .action')!.click();
    await fixture.whenStable();
    expect(api.completeRegistration).toHaveBeenCalledWith('Batumi', '+995555123456');
  });
  it('skips both fields even after typing', async () => {
    const { api, root, fixture } = await setup();
    root.querySelector<HTMLButtonElement>('.contactActions .textButton')!.click();
    await fixture.whenStable();
    expect(api.completeRegistration).toHaveBeenCalledWith(null, null);
  });
});


describe('Password recovery', () => {
  it('requires the recovery OTP, validates matching passwords, and returns to login', async () => {
    const api = {
      clearRegistration: vi.fn(),
      clearPasswordRecovery: vi.fn(),
      requestPasswordRecovery: vi.fn().mockResolvedValue(undefined),
      verifyPasswordRecovery: vi.fn().mockResolvedValue(undefined),
      saveRecoveredPassword: vi.fn().mockResolvedValue(undefined),
    };
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: MarketplaceClient, useValue: api }],
    });
    const fixture = TestBed.createComponent(AuthDialog);
    const component = fixture.componentInstance;
    const root: HTMLElement = fixture.nativeElement;
    const dialog = HTMLDialogElement.prototype;
    const original = Object.getOwnPropertyDescriptor(dialog, 'showModal');
    Object.defineProperty(dialog, 'showModal', { configurable: true, value: vi.fn() });
    try {
      component['step'].set('login');
      fixture.detectChanges();
      const password = root.querySelector<HTMLInputElement>('input[name=password]')!;
      root.querySelector<HTMLButtonElement>('.passwordToggle')!.click();
      fixture.detectChanges();
      expect(password.type).toBe('text');
      root.querySelector<HTMLButtonElement>('.passwordToggle')!.click();
      fixture.detectChanges();
      expect(password.type).toBe('password');

      root.querySelector<HTMLButtonElement>('.forgotLink')!.click();
      fixture.detectChanges();
      expect(component['step']()).toBe('resetEmail');
      component['edit']('email', 'member@example.com');
      await component['advance'](true);
      expect(api.requestPasswordRecovery).toHaveBeenCalledWith('member@example.com');
      expect(component['fieldStatus']().email).toBe('valid');
      expect(component['step']()).toBe('resetEmail');
      component['edit']('code', '12345678');
      api.verifyPasswordRecovery.mockRejectedValueOnce(new Error('Invalid code'));
      await component['advance'](true);
      expect(component['step']()).toBe('resetEmail');
      expect(api.saveRecoveredPassword).not.toHaveBeenCalled();
      expect(component['fieldStatus']().code).toBe('invalid');
      await component['advance'](true);
      expect(api.verifyPasswordRecovery).toHaveBeenCalledWith('member@example.com', '12345678');
      expect(component['step']()).toBe('resetPassword');
      expect(component['fieldStatus']().code).toBe('valid');
      component['edit']('password', 'NewPassword123!');
      component['edit']('confirmation', 'WrongPassword123!');
      await component['advance'](true);
      expect(api.saveRecoveredPassword).not.toHaveBeenCalled();
      expect(component['fieldStatus']().confirmation).toBe('invalid');
      component['edit']('confirmation', 'NewPassword123!');
      await component['advance'](true);
      expect(api.saveRecoveredPassword).toHaveBeenCalledWith('NewPassword123!');
      expect(component['step']()).toBe('resetSuccess');
      expect(component['fieldStatus']().password).toBe('valid');
      expect(component['fieldStatus']().confirmation).toBe('valid');
      fixture.detectChanges();
      expect(root.querySelector('.recoverySuccess')?.textContent).toContain('successfully');
      root.querySelector<HTMLButtonElement>('.recoveryLogin')!.click();
      fixture.detectChanges();
      expect(component['step']()).toBe('login');
      expect(component['fields'].password).toBe('');
    } finally {
      fixture.destroy();
      vi.unstubAllGlobals();
      if (original) Object.defineProperty(dialog, 'showModal', original);
      else Reflect.deleteProperty(dialog, 'showModal');
    }
  });
});
