import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AllProducuts } from './all-producuts';

describe('AllProducuts', () => {
  let component: AllProducuts;
  let fixture: ComponentFixture<AllProducuts>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AllProducuts],
    }).compileComponents();

    fixture = TestBed.createComponent(AllProducuts);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
