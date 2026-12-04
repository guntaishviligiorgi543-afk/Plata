import { Injectable, signal } from '@angular/core';

interface AuthEntry {
  opener?: HTMLElement;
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
