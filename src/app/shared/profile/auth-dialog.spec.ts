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
