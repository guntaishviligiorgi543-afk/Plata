import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AddProduct, priceInTetri } from './add-product';

describe('AddProduct', () => {
  let component: AddProduct;
  let fixture: ComponentFixture<AddProduct>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AddProduct],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(AddProduct);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('keeps the preview visible and updates it as the form and listing type change', async () => {
    const root: HTMLElement = fixture.nativeElement;
    const preview = root.querySelector('.previewPanel')!;
    const enter = (name: string, value: string) => {
      const field = root.querySelector<HTMLInputElement>(`[formControlName="${name}"]`)!;
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const chooseMode = async (mode: string) => {
      const label = Array.from(root.querySelectorAll('.modes label')).find(
        (option) => option.textContent?.trim() === mode,
      );
      label!.querySelector('input')!.click();
      await fixture.whenStable();
    };

    expect(preview.textContent).toContain('Device title');
    enter('brand', 'Apple');
    enter('model', 'iPhone 13');
    enter('description', 'Includes a charger.');
    enter('defects', 'Scratch on the back');
    enter('price', '125.50');
    await fixture.whenStable();
    expect(preview.querySelector('h3')?.textContent).toBe('Apple iPhone 13');
    expect(preview.textContent).toContain('Includes a charger.');
    expect(preview.textContent).toContain('Scratch on the back');
    expect(preview.querySelector('.previewPrice')?.textContent).toContain('125.50 GEL');

    const duration = root.querySelector<HTMLSelectElement>('#listing-duration')!;
    expect(Array.from(duration.options, option => option.textContent?.trim())).toEqual([
      'Select a duration', '3 days', '7 days', '14 days', '30 days',
    ]);
    expect(preview.querySelector('.previewDuration')).toBeNull();
    root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    expect(root.querySelector('#duration-error')?.textContent).toContain('Choose a listing duration');

    duration.selectedIndex = 2;
    duration.dispatchEvent(new Event('change', { bubbles: true }));
    await fixture.whenStable();
    expect(preview.querySelector('.previewDuration')?.textContent).toBe('7 days');
    expect(root.querySelector('#duration-error')).toBeNull();

    await chooseMode('Both');
    enter('wanted', 'Pixel 8');
    await fixture.whenStable();
    expect(preview.textContent).toContain('Sale & trade');
    expect(preview.textContent).toContain('Looking for Pixel 8');
    expect(preview.textContent).toContain('7 days');

    await chooseMode('Trade');
    expect(preview.querySelector('.previewPrice')).toBeNull();
    expect(preview.textContent).toContain('For trade');
    expect(preview.querySelector('.previewDuration')?.textContent).toBe('7 days');
    root.querySelector<HTMLInputElement>('[formControlName="openToOffers"]')!.click();
    await fixture.whenStable();
    expect(preview.textContent).toContain('Open to offers');
    expect(preview.textContent).not.toContain('Pixel 8');
  });
});

describe('priceInTetri', () => {
  it('converts GEL to integer tetri without rounding', () => {
    expect(priceInTetri('1,050.50')).toBe(105050);
    expect(priceInTetri('0.01')).toBe(1);
    expect(priceInTetri('12.3')).toBe(1230);
  });

  it('rejects invalid, nonpositive and overprecise prices', () => {
    for (const value of ['', '0', '-5', '12.345', '1,05', 'Infinity']) {
      expect(priceInTetri(value)).toBeNull();
    }
  });
});
