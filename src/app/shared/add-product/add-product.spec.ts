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
