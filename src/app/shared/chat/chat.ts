import { DatePipe, DecimalPipe, TitleCasePipe } from '@angular/common';
import {
  Component,
  computed,
  effect,
  inject,
  signal,
  ElementRef,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  isRemoteListing,
  MarketplaceClient,
  marketplaceError,
  TradeHandoverAction,
} from '../marketplace-client';
import { ListingImage } from '../listing-image';
import { MarketplaceListing } from '../listings';
import { priceInTetri } from '../price';
import { RegistrationEntry } from '../profile/registration-entry';
import { confirmationDeadline, confirmationTimeLeft, tradeDisplayStatus } from '../trade-handover';
import { content, encodeMessage, maps } from './content';

type Thread = Awaited<ReturnType<MarketplaceClient['thread']>>;
type Offer = Thread['trade_offers'][number];

@Component({
  imports: [FormsModule, DatePipe, DecimalPipe, TitleCasePipe, RouterLink, ListingImage],
  selector: 'app-chat',
  styleUrl: './chat.css',
  templateUrl: './chat.html',
})
export class Chat {
  private api = inject(MarketplaceClient);
  private readonly registration = inject(RegistrationEntry);
  private params = toSignal(inject(ActivatedRoute).queryParamMap, { requireSync: true });
  protected me = computed(() => this.api.account()?.user.id);
  protected id = computed(() => this.params().get('conversation'));
  protected thread = signal<Thread | null>(null);
  protected conversations = signal<Awaited<ReturnType<MarketplaceClient['conversations']>>>([]);
  protected peer = computed(
    () => this.conversations().find((c) => c.id === this.id())?.name ?? 'Plata member',
  );
  protected selected = signal('');
  protected offer = computed(() => {
    const list = this.thread()?.trade_offers ?? [];
    return (
      list.find((o) => o.id === this.selected()) ??
      list.find((o) => o.status === 'accepted') ??
      list[0]
    );
  });
  private readonly clock = signal(Date.now());
  private receiptDeadline(o: Offer) {
    return confirmationDeadline(
      Math.min(...o.trade_confirmations.map(({ confirmed_at }) => Date.parse(confirmed_at))),
    );
  }
  protected status(o: Offer) {
    return tradeDisplayStatus(o.status, o.response_deadline, this.receiptDeadline(o), this.clock());
  }
  protected receiptTimeLeft(o: Offer) {
    return confirmationTimeLeft(this.receiptDeadline(o), this.clock());
  }
  protected items = signal<Record<string, MarketplaceListing>>({});
  protected photos = signal<Record<string, string>>({});
  protected error = signal('');
  protected loading = signal(false);
  protected busy = signal(false);
  protected folded = false;
  protected address = '';
  protected draft = '';
  protected search = '';
  protected side = 'none';
  protected amount = '';
  protected panel: '' | 'counter' | 'spot' | 'review' | 'problem' = '';
  protected problemDescription = '';
  protected readonly reviewStars = [1, 2, 3, 4, 5];
  protected reviewRating = 0;
  protected reviewComment = '';
  protected content = content;
  protected maps = maps;
  private log = viewChild<ElementRef<HTMLElement>>('log');
  private reload = signal(0);
  private generation = 0;

  private readonly router = inject(Router);
  private readonly previous = this.router.currentNavigation()?.previousNavigation?.finalUrl;

  protected signIn(opener: HTMLElement): void {
    const current = this.id();
    this.registration.open({
      mode: 'signin',
      opener,
      conversation: isRemoteListing(current) ? current : undefined,
    });
  }

  protected back(): void {
    const showList = this.id() && window.matchMedia('(max-width: 760px)').matches;
    void this.router.navigateByUrl(showList ? '/chat' : (this.previous ?? '/home'), {
      replaceUrl: true,
    });
  }

  constructor() {
    effect(() => {
      const user = this.me();
      this.selected.set(this.params().get('offer') ?? '');
      this.generation++;
      this.thread.set(null);
      this.conversations.set([]);
      this.items.set({});
      this.photos.set({});
      this.error.set('');
      this.busy.set(false);
      this.loading.set(!!user);
      this.panel = '';
      this.draft = this.address = this.search = this.problemDescription = '';
      this.folded = false;
    });
    effect((cleanup) => {
      const user = this.me(),
        id = this.params().get('conversation');
      this.reload();
      if (!user) return;
      let stale = false;
      let timer: ReturnType<typeof setTimeout>;
      cleanup(() => {
        stale = true;
        clearTimeout(timer);
      });
      const refresh = async () => {
        this.clock.set(Date.now());
        try {
          await this.api.ready;
          if (stale) return;
          const [list, row] = await Promise.all([
            this.api.conversations(),
            isRemoteListing(id) ? this.api.thread(id) : null,
          ]);
          if (stale) return;
          if (this.error() === 'Could not refresh conversations. Retrying…') this.error.set('');
          this.conversations.set(list);
          if (!row) return;
          const log = this.log()?.nativeElement;
          const scroll =
            !log ||
            log.scrollHeight - log.scrollTop - log.clientHeight < 80 ||
            row.messages.at(-1)?.sender_id === user;
          const changed = this.thread()?.messages.at(-1)?.id !== row.messages.at(-1)?.id;
          const previous = this.offer();
          this.thread.set(row);
          const current = this.offer();
          if (
            previous?.id !== current?.id ||
            previous?.status !== current?.status ||
            previous?.problem_reported_by !== current?.problem_reported_by ||
            previous?.trade_offer_revisions.at(-1)?.revision !==
              current?.trade_offer_revisions.at(-1)?.revision
          )
            this.panel = '';
          if (changed && scroll) requestAnimationFrame(() => this.bottom());
          const ids = new Set(row.trade_offers.flatMap((o) => [o.requested_id, o.offered_id]));
          await Promise.all(
            [...ids]
              .filter((key) => !this.items()[key])
              .map(async (key) => {
                const item = await this.api.listing(key);
                if (item && !stale) this.items.update((old) => ({ ...old, [key]: item }));
              }),
          );
          await Promise.all(
            row.messages.map(async (message) => {
              const key = content(message.body).photoId;
              if (!key || key !== message.id || this.photos()[key]) return;
              const url = await this.api.chatPhoto([row.id, message.sender_id, key].join('/'));
              if (!stale && url) this.photos.update((old) => ({ ...old, [key]: url }));
            }),
          );
        } catch {
          if (!stale) this.error.set('Could not refresh conversations. Retrying…');
        } finally {
          if (!stale) {
            this.loading.set(false);
            timer = setTimeout(refresh, 10000);
          }
        }
      };
      void refresh();
    });
  }
  private bottom() {
    const log = this.log()?.nativeElement;
    if (log) log.scrollTop = log.scrollHeight;
  }
  protected toggle(panel: 'counter' | 'spot' | 'problem') {
    this.panel = this.panel === panel ? '' : panel;
    this.amount = this.address = this.problemDescription = '';
    this.side = 'none';
    this.error.set('');
  }
  private async run(work: () => Promise<void>) {
    if (this.busy()) return;
    const generation = this.generation;
    this.busy.set(true);
    this.error.set('');
    try {
      await work();
      if (generation !== this.generation) return;
      this.panel = '';
      this.reload.update((n) => n + 1);
      this.bottom();
    } catch (error) {
      if (generation === this.generation)
        this.error.set(marketplaceError(error, 'Please try again.'));
    } finally {
      if (generation === this.generation) this.busy.set(false);
    }
  }
  protected act(action: 'accept' | 'decline' | 'withdraw' | 'counter', offer: Offer) {
    const terms = offer.trade_offer_revisions.at(-1),
      row = this.thread(),
      me = this.me();
    if (!row || !terms || !me || this.status(offer) !== 'pending') return;
    if (action === 'accept' || action === 'decline') {
      if (!confirm(action === 'accept' ? 'Accept this trade offer?' : 'Decline this trade offer?'))
        return;
    }
    const cash = action === 'counter' && this.side !== 'none' ? priceInTetri(this.amount) : 0;
    if (cash === null) return this.error.set('Enter a positive amount in GEL.');
    const other = row.owner_id === me ? row.initiator_id : row.owner_id;
    const payer = cash ? (this.side === 'mine' ? me : other) : null;
    return this.run(() =>
      action === 'accept'
        ? this.api.acceptOffer(offer.id, terms.revision)
        : this.api.chatAction(action, offer.id, terms.revision, cash, payer),
    );
  }
  protected updateBuyOffer(id: string, action: 'select' | 'confirm_receipt' | 'remove_listing') {
    if (this.busy()) return;
    const prompt = {
      select: 'Select this buyer and reserve the listing?',
      confirm_receipt: 'Confirm only after inspecting and receiving the item. Continue?',
      remove_listing: 'Remove the sold listing now?',
    }[action];
    if (window.confirm(prompt)) void this.run(() => this.api.actOnBuyOffer(id, action));
  }

  protected hasConfirmedReceipt(offer: Offer): boolean {
    return offer.trade_confirmations.some(({ user_id }) => user_id === this.me());
  }

  protected canCancelTrade(offer: Offer): boolean {
    return (
      offer.status === 'accepted' &&
      !offer.problem_reported_by &&
      offer.trade_confirmations.length === 0
    );
  }

  protected changeHandover(offer: Offer, action: TradeHandoverAction) {
    if (offer.status !== 'accepted' || this.busy()) return;
    if (
      action === 'cancel' &&
      (!this.canCancelTrade(offer) ||
        !window.confirm('Cancel only if neither member has handed over a device. Continue?'))
    ) return;
    if (
      action === 'resolve_problem' &&
      (offer.problem_reported_by !== this.me() ||
        !window.confirm('Mark the reported problem as resolved?'))
    ) return;
    return this.run(() => this.api.updateTradeHandover(offer.id, action));
  }

  protected reportProblem(offer: Offer) {
    const description = this.problemDescription.trim();
    if (
      offer.status !== 'accepted' || offer.problem_reported_by ||
      !description || description.length > 3800
    ) return;
    return this.run(() => this.api.reportTradeProblem(offer.id, description));
  }

  protected confirmReceipt(offer: Offer) {
    const user = this.me();
    const generation = this.generation;
    if (
      !user || this.busy() || offer.status !== 'accepted' ||
      offer.problem_reported_by || this.hasConfirmedReceipt(offer)
    )
      return;
    if (!window.confirm('Confirm only after you have received and inspected the device. Continue?'))
      return;

    return this.run(async () => {
      await this.api.confirmTradeReceipt(offer.id);
      if (generation !== this.generation) return;
      this.thread.update(
        (thread) =>
          thread && {
            ...thread,
            trade_offers: thread.trade_offers.map((current) =>
              current.id === offer.id && !this.hasConfirmedReceipt(current)
                ? {
                    ...current,
                    cancel_requested_by: null,
                    trade_confirmations: [
                      ...current.trade_confirmations,
                      { user_id: user, confirmed_at: new Date().toISOString() },
                    ],
                  }
                : current,
            ),
          },
      );
    });
  }

  protected hasReviewed(offer: Offer): boolean {
    return offer.reviews.some(({ author_id }) => author_id === this.me());
  }

  protected canReview(offer: Offer): boolean {
    const lastConfirmation = Math.max(
      ...offer.trade_confirmations.map(({ confirmed_at }) => Date.parse(confirmed_at)),
    );
    return (
      offer.status === 'completed' &&
      !this.hasReviewed(offer) &&
      Date.now() < lastConfirmation + 14 * 24 * 60 * 60 * 1000
    );
  }

  protected openReview(): void {
    this.reviewRating = 0;
    this.reviewComment = '';
    this.error.set('');
    this.panel = 'review';
  }

  protected submitReview(offer: Offer) {
    const user = this.me();
    const generation = this.generation;
    const rating = this.reviewRating;
    const comment = this.reviewComment;
    if (
      !user ||
      !this.canReview(offer) ||
      !this.reviewStars.includes(rating) ||
      comment.length > 1500
    )
      return;

    return this.run(async () => {
      await this.api.leaveTradeReview(offer.id, rating, comment);
      if (generation !== this.generation) return;
      this.thread.update(
        (thread) =>
          thread && {
            ...thread,
            trade_offers: thread.trade_offers.map((current) =>
              current.id === offer.id && !this.hasReviewed(current)
                ? { ...current, reviews: [...current.reviews, { author_id: user }] }
                : current,
            ),
          },
      );
    });
  }

  protected send(kind: 'text' | 'spot' | 'photo', file?: File) {
    const row = this.thread(),
      me = this.me(),
      id = crypto.randomUUID();
    if (!row || !me) return;
    if (kind === 'spot' && this.offer()?.status !== 'accepted') return;
    if (
      kind === 'photo' &&
      (!file ||
        !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
        file.size > 5242880)
    )
      return this.error.set('Choose a JPEG, PNG or WebP up to 5 MB.');
    const value = kind === 'spot' ? this.address.trim() : kind === 'photo' ? id : this.draft.trim();
    if (!value) return;
    return this.run(async () => {
      if (file) await this.api.uploadChatPhoto(row.id, me, id, file);
      await this.api.sendMessage(id, row.id, me, encodeMessage(value, kind));
      if (this.thread()?.id === row.id && kind === 'text' && this.draft.trim() === value)
        this.draft = '';
    });
  }
}
