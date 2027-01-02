import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, PLATFORM_ID, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map, share, timer } from 'rxjs';
import type { MarketplaceListing } from './listings';

const secondsPerDay = 86_400;
const clock = timer(0, 1000).pipe(map(() => Date.now()), share());

@Component({
  selector: 'app-trade-countdown',
  host: { '[class.ending]': 'countdown()?.ending', '[class.compact]': 'compact()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (countdown(); as remaining) {
      @if (compact()) {
        <button type="button" class="clock" [attr.aria-label]="(listing().type === 'Trade' ? 'Trade ends in ' : 'Listing ends in ') + remaining.label"
          #trigger (click)="trigger.focus()" (keydown.escape)="trigger.blur()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9"/>
            <path d="M12 6.5V12l3.5 2"/>
          </svg>
        </button>
      }
      <div class="countdown">
        <span>{{ listing().type === 'Trade' ? 'Trade ends in' : 'Listing ends in' }}</span>
        <time [attr.datetime]="remaining.deadline">{{ remaining.label }}</time>
      </div>
    }
  `,
  styles: `
    :host { display: contents; }

    .countdown {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 0.25rem 0.75rem;
      margin: 0.5rem 0.75rem 0.75rem;
      padding: 0.4rem 0.65rem;
      border: 1px solid #15803d;
      border-radius: 0.65rem;
      font-size: 0.8rem;
    }

    :host(.compact) {
      display: flex;
      position: absolute;
      z-index: 4;
      top: 10px;
      left: 10px;
      max-width: calc(100% - 20px);
      align-items: flex-start;
      gap: 6px;
      pointer-events: none;
    }

    .clock {
      display: grid;
      place-items: center;
      flex: none;
      width: 34px;
      height: 34px;
      padding: 0;
      border-radius: 50%;
      border: 0;
      color: #136144;
      background: white;
      cursor: pointer;
      pointer-events: auto;
    }
    .clock svg { width: 20px; }
    :host(.ending) .clock { color: #be2435; }
    :host(.ending) .clock svg { filter: drop-shadow(0 0 2px #ef444480); }
    :host(.compact) .countdown {
      display: none;
      margin: 0;
      padding: 5px 9px;
      border-color: var(--market-border);
      background: white;
      color: var(--market-ink);
      font: 500 0.75rem/1.35 system-ui, sans-serif;
      overflow-wrap: anywhere;
    }
    :host(.compact) .clock:is(:hover, :focus) + .countdown {
      display: grid;
      gap: 1px;
    }
    :host(.compact) time { font-weight: 750; }

    :host(.ending:not(.compact)) .countdown {
      border-color: #ef4444;
      box-shadow: var(--countdown-glow, 0 0 7px #ef444455, inset 0 0 4px #ef44441f);
    }

    time {
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class TradeCountdown {
  readonly compact = input(false);
  readonly listing = input.required<MarketplaceListing>();
  private readonly now = isPlatformBrowser(inject(PLATFORM_ID))
    ? toSignal(clock, { initialValue: Date.now() })
    : () => Date.now();

  protected readonly countdown = computed(() => {
    const listing = this.listing();
    if (listing.status !== 'Available' || !listing.tradeExpiresAt) {
      return null;
    }

    const milliseconds = Date.parse(listing.tradeExpiresAt) - this.now();
    if (!Number.isFinite(milliseconds) || milliseconds <= 0) return null;

    const seconds = Math.ceil(milliseconds / 1000);
    const days = Math.floor(seconds / secondsPerDay);
    const hours = Math.floor(seconds / 3600) % 24;
    const minutes = Math.floor(seconds / 60) % 60;
    const label = days ? `${days}d ${hours}h ${minutes}m` : `${hours}h ${minutes}m ${seconds % 60}s`;

    return { label, deadline: listing.tradeExpiresAt, ending: milliseconds <= 3 * secondsPerDay * 1000 };
  });
}
