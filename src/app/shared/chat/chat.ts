import { DecimalPipe, TitleCasePipe } from '@angular/common';
import { Component, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { isRemoteListing, MarketplaceClient, marketplaceError } from '../marketplace-client';

@Component({
  imports: [DecimalPipe, TitleCasePipe, RouterLink],
  selector: 'app-chat',
  styleUrl: './chat.css',
  templateUrl: './chat.html',
})
export class Chat {
  protected readonly api = inject(MarketplaceClient);
  protected readonly params = toSignal(inject(ActivatedRoute).queryParamMap, { requireSync: true });
  protected readonly thread = signal<Awaited<ReturnType<MarketplaceClient['thread']>> | null>(null);
  protected readonly conversations = signal<
    Awaited<ReturnType<MarketplaceClient['conversations']>>
  >([]);
  protected readonly error = signal('');
  protected readonly loading = signal(false);
  protected readonly accepting = signal(false);

  protected listingTitle(
    value: { title: string } | { title: string }[] | null,
  ): string | undefined {
    return Array.isArray(value) ? value[0]?.title : value?.title;
  }

  constructor() {
    effect((onCleanup) => {
      const id = this.params().get('conversation');
      let cancelled = false;
      onCleanup(() => {
        cancelled = true;
      });
      this.thread.set(null);
      this.error.set('');
      if (!isRemoteListing(id)) {
        this.loading.set(false);
        void this.api.ready
          .then(async () => {
            if (!cancelled && this.api.account()) {
              const threads = await this.api.conversations();
              if (!cancelled) this.conversations.set(threads);
            }
          })
          .catch(() => {
            if (!cancelled) this.error.set('Conversations could not be loaded.');
          });
        return;
      }
      this.loading.set(true);
      void this.api.ready
        .then(() => this.api.thread(id))
        .then((thread) => {
          if (!cancelled) this.thread.set(thread);
        })
        .catch(() => {
          if (!cancelled) this.error.set('This conversation could not be loaded.');
        })
        .finally(() => {
          if (!cancelled) this.loading.set(false);
        });
    });
  }

  protected async accept(id: string, revision: number): Promise<void> {
    const conversation = this.thread()?.id;
    if (!conversation || this.accepting()) return;
    this.accepting.set(true);
    this.error.set('');
    try {
      await this.api.acceptOffer(id, revision);
      if (this.params().get('conversation') === conversation) {
        this.thread.set(await this.api.thread(conversation));
      }
    } catch (error) {
      this.error.set(marketplaceError(error, 'Could not confirm acceptance.'));
    } finally {
      this.accepting.set(false);
    }
  }
}
