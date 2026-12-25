import { Injectable, signal } from '@angular/core';

export type AuthMode = 'signup' | 'signin';

export interface ListingSave {
  id: string;
  collection: 'cart' | 'favorites';
}

const oauthSaveKey = 'plata:oauth-listing-save';

interface AuthEntry {
  opener?: HTMLElement;
  mode?: AuthMode;
  tradeListing?: string;
  buyListing?: string;
  conversation?: string;
  listingSave?: ListingSave;
  googleError?: boolean;
}

@Injectable({ providedIn: 'root' })
export class RegistrationEntry {
  private readonly current = signal<AuthEntry | null>(null);
  readonly request = this.current.asReadonly();

  private pendingSave: ListingSave | undefined;

  resumeListingSave(save: ListingSave): void {
    this.pendingSave = save;
  }

  takeListingSave(id: string): ListingSave | undefined {
    if (this.pendingSave?.id !== id) return undefined;
    const save = this.pendingSave;
    this.pendingSave = undefined;
    return save;
  }

  rememberOAuthSave(save: ListingSave | undefined): void {
    try {
      if (save) sessionStorage.setItem(oauthSaveKey, JSON.stringify(save));
      else sessionStorage.removeItem(oauthSaveKey);
    } catch {
      // Sign-in remains available when session storage is unavailable.
    }
  }

  takeOAuthSave(): ListingSave | undefined {
    try {
      const value = sessionStorage.getItem(oauthSaveKey);
      sessionStorage.removeItem(oauthSaveKey);
      const save = value ? JSON.parse(value) : undefined;
      if (typeof save?.id === 'string' && (save.collection === 'cart' || save.collection === 'favorites')) {
        return save;
      }
    } catch {
      return undefined;
    }
    return undefined;
  }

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
