import { provideRouter } from '@angular/router';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Allproducts } from './allproducts';

describe('Allproducts', () => {
  let component: Allproducts;
  let fixture: ComponentFixture<Allproducts>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Allproducts],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(Allproducts);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
