import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { routes } from './app.routes';
import { App } from './app';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes)],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render the home route between the header and footer', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(router.url).toBe('/home');
    expect(compiled.querySelector('app-header + router-outlet + app-home > main')).toBeTruthy();
    expect(compiled.querySelector('app-home + app-footer')).toBeTruthy();
  });

  it('shows just the back control for site navigation in chat', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/home');
    await router.navigateByUrl('/chat');
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('app-header, app-footer')).toBeNull();
    root.querySelector<HTMLButtonElement>('app-chat .back')!.click();
    await fixture.whenStable();
    expect(router.url).toBe('/home');
    expect(root.querySelectorAll('app-header, app-footer')).toHaveLength(2);
  });
});
