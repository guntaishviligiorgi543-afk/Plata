import {
  afterNextRender,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MarketplaceClient, marketplaceError } from '../marketplace-client';
import { RegistrationEntry } from './registration-entry';

type Step = 'name' | 'email' | 'password' | 'contact' | 'success' | 'login' | 'resetEmail' | 'resetPassword' | 'resetSuccess';
type Field = 'firstName' | 'lastName' | 'email' | 'code' | 'password' | 'confirmation';
type FieldStatus = 'checking' | 'valid' | 'invalid';
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const resendDelay = 60_000;

@Component({
  imports: [FormsModule, NgTemplateOutlet],
  selector: 'app-auth-dialog',
  styleUrls: ['./auth-dialog.css', './registration-contact.css'],
  templateUrl: './auth-dialog.html',
})
export class AuthDialog {
  private readonly api = inject(MarketplaceClient);
  private readonly router = inject(Router);
  private readonly entry = inject(RegistrationEntry);
  private readonly request = this.entry.request();
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly stepPanel = viewChild<ElementRef<HTMLElement>>('stepPanel');
  private active = true;
  private closing?: Promise<void>;
  private codeAttempted = false;
  private resendTimer?: ReturnType<typeof setTimeout>;
  private autoFillTimer?: ReturnType<typeof setTimeout>;

  protected readonly step = signal<Step>(
    this.request?.googleError || this.request?.mode === 'signin' ? 'login' : 'name',
  );
  protected readonly busy = signal(false);
  protected readonly sliding = signal(false);
  protected readonly error = signal(
    this.request?.googleError ? 'Google sign-in could not be completed.' : '',
  );
  protected readonly sentTo = signal('');
  protected readonly canResend = signal(false);
  protected readonly profilePending = signal(false);
  protected readonly otpLength = 8;
  protected readonly fieldStatus = signal<Partial<Record<Field, FieldStatus>>>({});
  private readonly fieldChecks: Partial<Record<Field, symbol>> = {};
  protected readonly fields: Record<Field, string> = {
    firstName: '',
    lastName: '',
    email: '',
    code: '',
    password: '',
    confirmation: '',
  };

  protected cities = signal<string[]>([]);
  protected cityStatus = signal<'loading' | 'ready' | 'failed'>('loading');
  protected city = '';
  protected phone = '';

  protected async loadCities() {
    this.cityStatus.set('loading');
    try {
      this.cities.set(await this.api.registrationCities());
      this.cityStatus.set('ready');
    } catch {
      this.cityStatus.set('failed');
    }
  }

  protected async finish(skip = false) {
    if (!this.active || this.busy() || this.sliding() || this.step() !== 'contact') return;
    const number = skip
      ? ''
      : this.phone
          .trim()
          .replace(/^\+995/, '')
          .replace(/[ ()-]/g, '');
    if (!skip && this.phone.trim() && !/^[0-9]{9}$/.test(number)) {
      this.error.set('Enter 9 digits after +995 or leave the phone number blank.');
      return;
    }
    await this.run(async () => {
      await this.api.completeRegistration(
        skip ? null : this.city || null,
        number ? '+995' + number : null,
      );
      if (this.active) await this.slideTo('success');
    }, 'Could not complete registration.');
  }

  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const dialog = this.dialog().nativeElement;
      const viewport = dialog.ownerDocument.defaultView?.visualViewport;
      if (viewport) {
        let frame = 0;
        const fit = () => {
          dialog.style.setProperty('--auth-viewport-height', `${viewport.height}px`);
          dialog.style.setProperty('--auth-viewport-top', `${viewport.offsetTop}px`);

          const field = dialog.ownerDocument.activeElement;
          if (!dialog.open || !field?.matches('input, select, textarea') || !dialog.contains(field)) return;
          const bounds = dialog.getBoundingClientRect();
          const target = field.getBoundingClientRect();
          const inset = 12;
          if (target.bottom > bounds.bottom - inset) {
            dialog.scrollTop += target.bottom - bounds.bottom + inset;
          } else if (target.top < bounds.top + inset) {
            dialog.scrollTop -= bounds.top + inset - target.top;
          }
        };
        const scheduleFit = () => {
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(fit);
        };
        fit();
        viewport.addEventListener('resize', scheduleFit);
        viewport.addEventListener('scroll', scheduleFit);
        dialog.addEventListener('focusin', scheduleFit);
        destroy.onDestroy(() => {
          cancelAnimationFrame(frame);
          viewport.removeEventListener('resize', scheduleFit);
          viewport.removeEventListener('scroll', scheduleFit);
          dialog.removeEventListener('focusin', scheduleFit);
        });
      }
      dialog.showModal();
      this.focusStage();
    });
    destroy.onDestroy(() => {
      this.active = false;
      clearTimeout(this.resendTimer);
      clearTimeout(this.autoFillTimer);
      this.api.clearRegistration();
      this.api.clearPasswordRecovery();
    });
  }

  protected close(): Promise<void> {
    return (this.closing ??= this.foldClosed());
  }

  private async foldClosed(): Promise<void> {
    const dialog = this.dialog().nativeElement;
    const reducedMotion = dialog.ownerDocument.defaultView?.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    this.active = false;
    this.api.clearPasswordRecovery();
    if (!reducedMotion && typeof dialog.animate === 'function') {
      dialog.classList.add('closing');
      await dialog
        .animate(
          [
            { opacity: 1, transform: 'none', clipPath: 'inset(0 round 24px)' },
            {
              opacity: 0,
              transform: 'translateY(-0.6rem) scaleY(0.82)',
              clipPath: 'inset(0 0 100% round 24px)',
            },
          ],
          { duration: 220, easing: 'cubic-bezier(0.4, 0, 0.55, 1)', fill: 'forwards' },
        )
        .finished.catch(() => undefined);
    }
    dialog.close();
    this.entry.close();
  }

  protected forgotPassword(): void {
    if (this.busy() || this.sliding()) return;
    this.resetRecoveryState();
    void this.slideTo('resetEmail');
  }

  protected leaveRecovery(): void {
    if (this.busy() || this.sliding()) return;
    this.resetRecoveryState();
    void this.slideTo('login', -1);
  }

  private resetRecoveryState(): void {
    this.api.clearPasswordRecovery();
    clearTimeout(this.resendTimer);
    this.fields.code = this.fields.password = this.fields.confirmation = '';
    this.sentTo.set('');
    this.canResend.set(false);
    this.codeAttempted = false;
    this.error.set('');
    this.fieldStatus.set({});
  }

  protected openLogin(): void {
    if (this.busy() || this.sliding()) return;
    this.error.set('');
    this.fieldStatus.set({});
    void this.slideTo('login');
  }

  protected backToRegister(): void {
    if (this.busy() || this.sliding()) return;
    clearTimeout(this.resendTimer);
    clearTimeout(this.autoFillTimer);
    this.api.clearRegistration();
    this.fields.email = this.fields.code = this.fields.password = this.fields.confirmation = '';
    this.sentTo.set('');
    this.canResend.set(false);
    this.profilePending.set(false);
    this.codeAttempted = false;
    this.error.set('');
    this.fieldStatus.set({});
    void this.slideTo('name', -1);
  }

  protected edit(field: Field, value: string): void {
    if (this.busy() || this.sliding() || this.fields[field] === value) return;
    this.fields[field] = value;
    delete this.fieldChecks[field];
    this.fieldStatus.update((current) => ({
      ...current,
      [field]: undefined,
      ...(field === 'email' ? { code: undefined } : {}),
      ...(field === 'password' ? { confirmation: undefined } : {}),
      ...(this.step() === 'login' ? { email: undefined, password: undefined } : {}),
    }));
    this.error.set('');
    if (field === 'code') this.codeAttempted = false;
    if ((this.step() === 'email' || this.step() === 'resetEmail') && field === 'email' && this.sentTo() !== this.email()) {
      this.sentTo.set('');
      this.fields.code = '';
      this.canResend.set(false);
      clearTimeout(this.resendTimer);
      if (this.step() === 'resetEmail') this.api.clearPasswordRecovery();
      else this.api.clearRegistration();
    }
    if (this.step() === 'email' && field === 'code' && /^\d+$/.test(value.trim()) && value.trim().length === this.otpLength) {
      void this.advance();
    }
  }

  protected autofill(event: AnimationEvent): void {
    if (this.step() === 'contact' || event.animationName !== 'plataAuthAutofill') return;
    clearTimeout(this.autoFillTimer);
    this.autoFillTimer = setTimeout(() => {
      if (!this.active || this.busy() || this.step() === 'contact') return;
      const inputs = this.dialog().nativeElement.querySelectorAll<HTMLInputElement>('input[name]');
      for (const input of inputs) this.edit(input.name as Field, input.value);
      if (this.step() !== 'login' && !this.step().startsWith('reset')) void this.advance();
    }, 100);
  }

  protected enter(event: Event): void {
    if (!(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    void this.advance(true);
  }

  protected finishOnBlur(event: FocusEvent): void {
    const next = event.relatedTarget;
    if (next instanceof HTMLElement && next.closest('.closeButton, .loginLink, .registerLink, .passwordToggle'))
      return;
    if (this.busy() || !this.active || !(event.target instanceof HTMLInputElement)) return;
    const field = event.target.name as Field;
    if (field === 'firstName' || (field === 'lastName' && !this.fields.firstName.trim())) {
      void this.check([field], () => !!this.fields[field].trim(), false);
      return;
    }
    if (field === 'password' && this.step() === 'password' && !this.fields.confirmation) {
      void this.check(['password'], () => this.fields.password.length >= 8, false);
      return;
    }
    if (
      field === 'code' &&
      this.fields.code &&
      !this.codeAttempted &&
      !new RegExp(`^\\d{${this.otpLength}}$`).test(this.fields.code.trim())
    ) {
      void this.check(['code'], () => false, false);
      return;
    }
    void this.advance();
  }

  protected async advance(explicit = false): Promise<void> {
    if (this.busy() || this.sliding() || !this.active) return;
    const email = this.email();
    switch (this.step()) {
      case 'name': {
        const { firstName, lastName } = this.fields;
        if (firstName.trim() && lastName.trim()) {
          this.fields.firstName = firstName.trim();
          this.fields.lastName = lastName.trim();
          await this.check(['firstName', 'lastName'], () => true);
          if (!this.active) return;
          await this.slideTo('email');
        } else if (explicit) {
          await this.check([firstName.trim() ? 'lastName' : 'firstName'], () => false);
        }
        return;
      }
      case 'email': {
        if (!emailPattern.test(email)) {
          if (explicit || email) {
            await this.check(['email'], () => false);
            if (this.active) this.error.set('Enter a valid email address.');
          }
          return;
        }
        if (this.sentTo() !== email) {
          await this.run(async () => {
            await this.check(['email'], () =>
              this.api.startRegistration(email, this.fields.firstName, this.fields.lastName),
            );
            if (!this.active) return;
            this.sentTo.set(email);
            this.waitToResend();
            this.focusStage('input[name=code]');
          }, 'Could not request a code. If you already have an account, sign in.');
        } else if (
          !this.codeAttempted &&
          /^\d+$/.test(this.fields.code.trim()) &&
          this.fields.code.trim().length === this.otpLength
        ) {
          this.codeAttempted = true;
          await this.run(async () => {
            await this.check(['code'], () =>
              this.api.verifyRegistration(email, this.fields.code.trim()),
            );
            if (!this.active) return;
            this.fields.code = '';
            await this.slideTo('password');
          }, 'The code is invalid or expired. Try again or request another code.');
        }
        return;
      }
      case 'password': {
        const { password, confirmation } = this.fields;
        if (!this.profilePending()) {
          if (!confirmation) return;
          if (password.length < 8) {
            await this.check(['password'], () => false);
            if (this.active) this.error.set('Use at least 8 characters.');
            return;
          }
          if (password !== confirmation) {
            await this.check(['confirmation'], () => false);
            if (this.active) this.error.set('Passwords do not match.');
            return;
          }
        }
        await this.run(async () => {
          if (!this.profilePending()) {
            await this.check(['password', 'confirmation'], () =>
              this.api.saveRegistrationPassword(password),
            );
            if (!this.active) return;
            this.profilePending.set(true);
            this.fields.password = this.fields.confirmation = '';
          }
          void this.loadCities();
          await this.slideTo('contact');
        }, 'Could not complete registration.');
        return;
      }
      case 'contact':
        if (explicit) await this.finish();
        return;
      case 'resetEmail': {
        if (!explicit) return;
        if (!emailPattern.test(email)) {
          await this.check(['email'], () => false);
          if (this.active) this.error.set('Enter a valid email address.');
          return;
        }
        if (this.sentTo() !== email) {
          await this.run(async () => {
            await this.check(['email'], () => this.api.requestPasswordRecovery(email));
            if (!this.active) return;
            this.sentTo.set(email);
            this.waitToResend();
            this.focusStage('input[name=code]');
          }, 'Could not request a recovery code. Try again.');
        } else {
          if (!new RegExp(`^\\d{${this.otpLength}}$`).test(this.fields.code.trim())) {
            await this.check(['code'], () => false);
            if (this.active) this.error.set(`Enter the ${this.otpLength}-digit verification code.`);
            return;
          }
          await this.run(async () => {
            await this.check(['code'], () =>
              this.api.verifyPasswordRecovery(email, this.fields.code.trim()),
            );
            if (!this.active) return;
            clearTimeout(this.resendTimer);
            this.fields.code = '';
            await this.slideTo('resetPassword');
          }, 'The code is invalid or expired. Try again or request another code.');
        }
        return;
      }
      case 'resetPassword': {
        if (!explicit) return;
        const { password, confirmation } = this.fields;
        if (password.length < 8) {
          await this.check(['password'], () => false);
          if (this.active) this.error.set('Use at least 8 characters.');
          return;
        }
        if (password !== confirmation) {
          await this.check(['confirmation'], () => false);
          if (this.active) this.error.set('Passwords do not match.');
          return;
        }
        await this.run(async () => {
          await this.check(['password', 'confirmation'], () =>
            this.api.saveRecoveredPassword(password),
          );
          if (!this.active) return;
          this.fields.password = this.fields.confirmation = '';
          await this.slideTo('resetSuccess');
        }, 'Could not reset your password. Try again.');
        return;
      }
      case 'login': {
        if (!explicit) return;
        const invalid: Field[] = [];
        if (!emailPattern.test(email)) invalid.push('email');
        if (!this.fields.password) invalid.push('password');
        if (invalid.length) {
          await this.check(invalid, () => false);
          if (this.active) {
            this.error.set(
              invalid.includes('email') ? 'Enter a valid email address.' : 'Enter your password.',
            );
          }
          return;
        }
        await this.run(
          async () => {
            await this.check(['email', 'password'], () =>
              this.api.signIn(email, this.fields.password),
            );
            if (this.active) await this.goHome(true);
          },
          'Could not connect. Try again.',
          true,
        );
      }
    }
  }

  protected async resend(): Promise<void> {
    if (!this.canResend() || this.busy() || !this.sentTo()) return;
    this.fields.code = '';
    this.fieldStatus.update((current) => ({ ...current, code: undefined }));
    this.codeAttempted = false;
    this.waitToResend();
    await this.run(
      () => this.step() === 'resetEmail'
        ? this.check(['email'], () => this.api.requestPasswordRecovery(this.sentTo()))
        : this.api.resendRegistrationCode(this.sentTo()),
      'Could not resend the code.',
    );
  }

  protected async google(): Promise<void> {
    if (this.busy()) return;
    const url = new URL('/profile', location.origin);
    url.searchParams.set('oauth', 'google');
    if (this.request?.tradeListing) url.searchParams.set('tradeListing', this.request.tradeListing);
    if (this.request?.buyListing) url.searchParams.set('buyListing', this.request.buyListing);
    if (this.request?.conversation) url.searchParams.set('conversation', this.request.conversation);
    this.entry.rememberOAuthSave(this.request?.listingSave);
    await this.run(() => this.api.signInWithGoogle(url.href), 'Google sign-in is unavailable.');
  }

  protected async goHome(resumeTrade = false): Promise<void> {
    if (this.closing) return;
    const target = resumeTrade ? this.request?.tradeListing : undefined;
    const buy = resumeTrade ? this.request?.buyListing : undefined;
    const conversation = resumeTrade ? this.request?.conversation : undefined;
    const save = resumeTrade ? this.request?.listingSave : undefined;
    await this.close();
    if (conversation) {
      await this.router.navigate(['/chat'], { queryParams: { conversation } });
      return;
    }
    if (buy) {
      await this.router.navigate(['/details', buy], { queryParams: { buy: '1' } });
      return;
    }
    if (save) {
      this.entry.resumeListingSave(save);
      await this.router.navigate(['/details', save.id], { queryParams: { save: 'login' } });
      return;
    }
    await this.router.navigate(target ? ['/details', target] : ['/home'], {
      queryParams: target ? { offer: 'login' } : {},
    });
  }

  private email(): string {
    return this.fields.email.trim().toLowerCase();
  }

  private async check(
    fields: readonly Field[],
    validate: () => boolean | Promise<void>,
    block = true,
  ): Promise<void> {
    const ownsBusy = block && !this.busy();
    if (ownsBusy) this.busy.set(true);
    const ticket = Symbol();
    for (const field of fields) this.fieldChecks[field] = ticket;
    const mark = (status: FieldStatus) =>
      this.fieldStatus.update((current) => ({
        ...current,
        ...Object.fromEntries(
          fields
            .filter((field) => this.fieldChecks[field] === ticket)
            .map((field) => [field, status]),
        ),
      }));
    const reduced = this.dialog().nativeElement.ownerDocument.defaultView?.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
    mark('checking');
    const minimum = pause(reduced ? 0 : 850);
    let valid = false;
    try {
      valid = (await validate()) !== false;
    } finally {
      await minimum;
      if (this.active) {
        mark(valid ? 'valid' : 'invalid');
        if (valid && !reduced) await pause(450);
        if (ownsBusy && this.active) this.busy.set(false);
      }
    }
  }

  private async slideTo(step: Step, direction = 1): Promise<void> {
    if (!this.active || this.sliding()) return;
    const panel = this.stepPanel()?.nativeElement;
    const reduced = panel?.ownerDocument.defaultView?.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    if (!panel || reduced || typeof panel.animate !== 'function') {
      this.step.set(step);
      this.focusStage();
      return;
    }

    this.sliding.set(true);
    const offset = direction * 16;
    const outgoing = panel.animate(
      [
        { opacity: 1, transform: 'translateX(0)' },
        { opacity: 0, transform: `translateX(${-offset}px)` },
      ],
      { duration: 145, easing: 'ease-in', fill: 'forwards' },
    );
    await outgoing.finished.catch(() => undefined);
    if (!this.active) return;
    this.step.set(step);
    afterNextRender(
      () => {
        if (!this.active) return;
        const incoming = this.stepPanel()?.nativeElement.animate(
          [
            { opacity: 0, transform: `translateX(${offset}px)` },
            { opacity: 1, transform: 'translateX(0)' },
          ],
          { duration: 245, easing: 'cubic-bezier(0.2, 0.75, 0.3, 1)' },
        );
        outgoing.cancel();
        this.sliding.set(false);
        this.focusStage();
        // Observe cancellation if the dialog closes during the slide.
        void incoming?.finished.catch(() => undefined);
      },
      { injector: this.injector },
    );
  }

  private waitToResend(): void {
    this.canResend.set(false);
    clearTimeout(this.resendTimer);
    this.resendTimer = setTimeout(() => this.canResend.set(true), resendDelay);
  }

  private async run(
    action: () => Promise<unknown>,
    fallback: string,
    credentialAttempt = false,
  ): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      await action();
    } catch (error) {
      if (!this.active) return;
      const code = error && typeof error === 'object' && 'code' in error ? error.code : '';
      if (
        this.step() === 'login' &&
        (code === 'invalid_credentials' || code === 'email_not_confirmed')
      ) {
        this.error.set('Email or password is incorrect.');
      } else if (credentialAttempt) {
        this.error.set('Could not sign in. Check your connection and try again.');
      } else if (this.profilePending()) {
        this.error.set('Your password was saved. Your profile could not be saved. Try again.');
      } else if ((this.step() === 'email' || this.step() === 'resetEmail') && code !== 'over_email_send_rate_limit') {
        this.error.set(fallback);
      } else {
        this.error.set(marketplaceError(error, fallback));
      }
    } finally {
      if (this.active) this.busy.set(false);
    }
  }

  private focusStage(selector = '[data-stage-focus]'): void {
    setTimeout(() => {
      if (this.active) this.dialog().nativeElement.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
    });
  }
}

