import { Component, afterNextRender, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { isRemoteListing, MarketplaceClient } from '../marketplace-client';
import { RegistrationEntry } from './registration-entry';

@Component({
  selector: 'app-profile',
  templateUrl: './profile.html',
  styleUrl: './profile.css',
})
export class Profile {
  protected readonly api = inject(MarketplaceClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly entry = inject(RegistrationEntry);
  protected readonly error = signal('');

  constructor() {
    afterNextRender(() => void this.initialize());
  }

  protected async signOut(): Promise<void> {
    try {
      await this.api.signOut();
      await this.router.navigate(['/home']);
    } catch {
      this.error.set('Could not sign out. Try again.');
    }
  }

  protected open(): void {
    this.entry.open();
  }

  private async initialize(): Promise<void> {
    const params = this.route.snapshot.queryParamMap;
    const target = params.get('tradeListing');
    const tradeListing = isRemoteListing(target) ? target : undefined;
    if (params.get('oauth') !== 'google') return;
    try {
      await this.api.ready;
      const user = this.api.account()?.user;
      if (!user || params.has('error') || this.api.oauthError())
        throw new Error('Google sign-in failed');
      await this.api.ensureProfile(user.id);
      await this.router.navigate(tradeListing ? ['/details', tradeListing] : ['/home'], {
        queryParams: tradeListing ? { offer: 'login' } : {},
        replaceUrl: true,
      });
    } catch {
      await this.router.navigate(['/home'], { replaceUrl: true });
      this.entry.open({ tradeListing, googleError: true });
    }
  }
}
