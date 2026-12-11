import { Injectable, signal } from '@angular/core';

export type AuthMode = 'signup' | 'signin';

interface AuthEntry {
  opener?: HTMLElement;
  mode?: AuthMode;
  tradeListing?: string;
  googleError?: boolean;
}

@Injectable({ providedIn: 'root' })
export class RegistrationEntry {
  private readonly current = signal<AuthEntry | null>(null);
  readonly request = this.current.asReadonly();

  open(entry: AuthEntry = {}): void {
    if (!this.current()) this.current.set(entry);
  }

  close(): void {
    const opener = this.current()?.opener;
    this.current.set(null);
    queueMicrotask(() => {
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    });
  }
}
