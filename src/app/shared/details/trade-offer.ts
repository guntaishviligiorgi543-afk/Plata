import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { priceInTetri } from '../price';
import { MarketplaceListing } from '../listings';
import { MarketplaceClient, marketplaceError, OfferReceipt } from '../marketplace-client';
import {
  clearTradeDraft,
  emptyTradeDraft,
  readTradeDraft,
  TradeDraft,
  tradeOpen,
  writeTradeDraft,
} from '../trade/trade-draft';

@Component({
  selector: 'app-trade-offer',
  imports: [FormsModule, RouterLink],
  templateUrl: './trade-offer.html',
  styleUrl: './trade-offer.css',
})
export class TradeOffer {
  readonly targetId = input.required<string>();
  readonly target = input<MarketplaceListing>();
  readonly dismissed = output<void>();
  readonly targetUnavailable = output<MarketplaceListing | undefined>();

  private readonly api = inject(MarketplaceClient);
  private readonly router = inject(Router);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly destroy = inject(DestroyRef);
  private readonly user = computed(() => this.api.account()?.user.id);
  private readonly messageId = crypto.randomUUID();
  private current = true;
  private checking = false;

  protected readonly draft = signal<TradeDraft>({ ...emptyTradeDraft });
  protected readonly displayTarget = linkedSignal<MarketplaceListing | undefined, MarketplaceListing | undefined>({
    source: this.target,
    computation: (listing, previous) => listing ?? previous?.value,
  });
  protected readonly devices = signal<MarketplaceListing[]>([]);
  protected readonly offered = computed(() =>
    this.devices().find(({ id }) => id === this.draft().offered),
  );
  protected readonly cash = computed(() =>
    this.draft().cashSide === 'none' ? 0 : priceInTetri(this.draft().amount),
  );
  protected readonly summary = computed(() => {
    const offered = this.offered();
    if (!offered) return 'Choose a device to see your offer.';
    const requested = this.displayTarget()?.title ?? 'the requested device';
    const cash = this.cash();
    const side = this.draft().cashSide;
    const adjustment = cash
      ? ` + ${(cash / 100).toLocaleString('en', { maximumFractionDigits: 2 })} GEL`
      : '';
    return `You offer ${offered.title}${side === 'mine' ? adjustment : ''}. You receive ${requested}${side === 'theirs' ? adjustment : ''}.`;
  });
  protected readonly available = signal(false);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly availabilityError = signal('');
  protected readonly receipt = signal<OfferReceipt | null>(null);
  protected readonly canSend = computed(
    () =>
      this.available() && !!this.user() && !!this.offered() && this.cash() !== null && !this.busy(),
  );

  constructor() {
    afterNextRender(() => {
      this.dialog().nativeElement.showModal();
      void this.load();
      const timer = setInterval(() => {
        if (!this.busy() && !this.receipt()) void this.refreshAvailability();
      }, 4_000);
      this.destroy.onDestroy(() => clearInterval(timer));
    });
    this.destroy.onDestroy(() => {
      this.current = false;
    });
  }

  protected edit<K extends keyof TradeDraft>(key: K, value: TradeDraft[K]): void {
    this.draft.update((draft) => ({ ...draft, [key]: value }));
  }

  protected close(event?: Event): void {
    event?.preventDefault();
    if (!this.busy()) this.dialog().nativeElement.close();
  }

  protected async addDevice(): Promise<void> {
    const user = this.user();
    if (!user || this.busy()) return;
    try {
      writeTradeDraft(user, this.targetId(), this.draft());
      await this.router.navigate(['/add-product'], {
        queryParams: { offer: this.targetId(), mode: 'trade' },
      });
    } catch {
      this.error.set('Could not save your offer before opening Add Product.');
    }
  }

  protected async send(): Promise<void> {
    const user = this.user();
    const offered = this.offered();
    const cash = this.cash();
    if (!user || !offered || cash === null || !this.canSend() || this.receipt()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const requested = await this.api.listing(this.targetId(), false);
      if (!requested?.ownerId || requested.ownerId === user || !tradeOpen(requested)) {
        this.available.set(false);
        this.availabilityError.set('This listing is no longer available for trade.');
        this.targetUnavailable.emit(requested);
        return;
      }
      const conversation = await this.api.conversation(requested.id, user, requested.ownerId);
      const payer = cash === 0 ? null : this.draft().cashSide === 'mine' ? user : requested.ownerId;
      this.receipt.set(await this.api.sendOffer(conversation, offered.id, cash, payer));
      await this.finish(user);
    } catch (error) {
      this.error.set(marketplaceError(error, 'The offer could not be confirmed. Try again.'));
    } finally {
      this.busy.set(false);
      if (!this.receipt() && this.current) void this.refreshAvailability();
    }
  }

  protected async retryMessage(): Promise<void> {
    const user = this.user();
    if (!user || !this.receipt() || this.busy()) return;
    this.busy.set(true);
    try {
      await this.finish(user);
    } finally {
      this.busy.set(false);
    }
  }

  private async finish(user: string): Promise<void> {
    const receipt = this.receipt();
    if (!receipt) return;
    const message = this.draft().message.trim();
    if (message) {
      try {
        await this.api.sendMessage(this.messageId, receipt.conversation, user, message);
      } catch {
        this.error.set('Offer sent. Your message could not be confirmed.');
        return;
      }
    }
    clearTradeDraft(user, this.targetId());
    await this.router.navigate(['/chat'], {
      queryParams: { conversation: receipt.conversation, offer: receipt.id },
    });
  }

  private async load(): Promise<void> {
    const user = this.user();
    if (!user) {
      this.loading.set(false);
      return;
    }
    this.draft.set(readTradeDraft(user, this.targetId()));
    try {
      const [devices] = await Promise.all([
        this.api.eligibleDevices(user),
        this.refreshAvailability(),
      ]);
      if (this.current && this.user() === user) this.devices.set(devices);
    } catch {
      this.error.set('Could not load your devices. Reopen the offer to try again.');
    } finally {
      this.loading.set(false);
    }
  }

  private async refreshAvailability(): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    try {
      const listing = await this.api.listing(this.targetId(), false);
      const available = tradeOpen(listing) && !!listing?.ownerId && listing.ownerId !== this.user();
      this.available.set(available);
      this.availabilityError.set(available ? '' : 'This listing is no longer available for trade.');
      if (!available && this.current) this.targetUnavailable.emit(listing);
    } catch {
      this.available.set(false);
      this.availabilityError.set('Could not verify availability. Checking again shortly.');
    } finally {
      this.checking = false;
    }
  }
}
