import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { categories } from '../listings';
import { MarketplaceClient, MarketSnapshot, SnapshotPeriod } from '../marketplace-client';

const markets = [{ id: 'georgia', label: 'Georgia' }, { id: 'global', label: 'Global' }] as const;
const periods = [{ id: 'day', label: 'Day' }, { id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }] as const;
const metrics = [
  { id: 'listing_views', label: 'Listing views' },
  { id: 'new_listings', label: 'New listings' },
  { id: 'trade_offers', label: 'Trade offers' },
] as const;

const day = 86_400_000;
const timestamp = (date: string) => Date.parse(date.slice(0, 10));
const wholeMarket = (row: MarketSnapshot) => !row.category_slug || row.category_slug === 'all';
const sameWindow = (a: MarketSnapshot, b: MarketSnapshot) =>
  a.period_start === b.period_start && a.period_end === b.period_end;
const measurement = (row?: MarketSnapshot) =>
  row?.value != null && Number.isFinite(row.value) ? row.value : null;

@Component({
  imports: [RouterLink],
  selector: 'app-analytics',
  styleUrl: './analytics.css',
  templateUrl: './analytics.html',
})
export class Analytics implements OnInit, OnDestroy {
  private readonly api = inject(MarketplaceClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly params = this.route.queryParamMap.pipe(takeUntilDestroyed());
  private request = 0;
  private readonly rows = signal<MarketSnapshot[]>([]);
  protected readonly markets = markets;
  protected readonly periods = periods;
  protected readonly categories = categories;
  protected readonly metrics = metrics;
  protected readonly market = signal<'georgia' | 'global'>('georgia');
  protected readonly period = signal<SnapshotPeriod>('week');
  protected readonly category = signal('');
  protected readonly metric = signal<(typeof metrics)[number]>(metrics[0]);
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly number = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
  private readonly dates = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'Asia/Tbilisi' });

  private readonly periodRows = computed(() => this.rows().filter(row => row.period === this.period()));
  protected readonly window = computed(() => this.periodRows()[0]);
  private readonly current = computed(() => {
    const window = this.window();
    return window ? this.periodRows().filter(row => sameWindow(row, window)) : [];
  });
  private readonly previous = computed(() => {
    const window = this.window();
    if (!window) return [];
    const start = timestamp(window.period_start);
    const end = timestamp(window.period_end);
    const duration = end - start + day;
    return this.periodRows().filter(row =>
      timestamp(row.period_start) === start - duration && timestamp(row.period_end) === start - day);
  });
  protected readonly kpis = computed(() => metrics.map(metric => ({
    ...metric,
    ...this.compare(metric.id, this.category()),
  })));
  protected readonly trending = computed(() => this.selectedCategories().flatMap(category => {
    const result = this.compare(this.metric().id, category.id);
    return result.value === null ? [] : [{ ...category, ...result, value: result.value }];
  }).sort((a, b) => b.value - a.value));
  protected readonly prices = computed(() => this.selectedCategories().flatMap(category => {
    const price = this.find(this.current(), 'median_asking_price_gel', category.id);
    const count = this.find(this.current(), 'median_asking_price_sample_count', category.id);
    return price === null || count === null || count <= 0 ? [] : [{ ...category, price, count }];
  }));
  protected readonly chart = computed(() => {
    const window = this.window();
    if (!window) return null;
    const start = timestamp(window.period_start);
    const end = timestamp(window.period_end);
    const points = new Map<number, number>();
    for (const row of this.rows()) {
      const date = timestamp(row.period_start);
      const value = measurement(row);
      if (row.period !== 'day' || row.metric !== this.metric().id || value === null ||
          date < start || timestamp(row.period_end) > end || points.has(date) ||
          !this.matchesCategory(row, this.category())) continue;
      points.set(date, value);
    }
    if (points.size < 2) return null;
    const max = Math.max(1, ...points.values());
    const series = [...points].sort(([a], [b]) => a - b).map(([date, value]) => ({
      date, value, x: 54 + 622 * (date - start) / (end - start), y: 160 - 136 * value / max,
    }));
    return { series, max, line: series.map(({ x, y }) => x + ',' + y).join(' ') };
  });
  protected readonly research = computed(() => {
    const latest = new Map<string, MarketSnapshot>();
    for (const row of this.periodRows()) {
      if (this.category() && row.category_slug !== this.category()) continue;
      const key = JSON.stringify([row.metric, row.source_name, wholeMarket(row) ? '' : row.category_slug]);
      if (!latest.has(key)) latest.set(key, row);
    }
    return [...latest.values()];
  });
  protected readonly summary = computed(() => {
    if (this.market() === 'global') return this.research().find(row => row.summary);
    return this.current().find(row => row.summary && this.matchesCategory(row, this.category()));
  });
  protected readonly hasData = computed(() => this.market() === 'global'
    ? this.research().length > 0
    : this.kpis().some(row => row.value !== null) || !!this.chart() ||
      !!this.trending().length || !!this.prices().length || !!this.summary());

  ngOnInit(): void {
    this.params.subscribe(params => {
      const market = markets.find(option => option.id === params.get('market'))?.id ?? 'georgia';
      const period = periods.find(option => option.id === params.get('period'))?.id ?? 'week';
      const category = categories.find(option => option.id === params.get('category'))?.id ?? '';
      const reload = !this.request || market !== this.market() || period !== this.period();
      this.market.set(market);
      this.period.set(period);
      this.category.set(category);

      if (reload) void this.load();

      const queryParams = { market, period, category: category || 'all' };
      if (Object.entries(queryParams).some(([key, value]) => params.has(key) && params.get(key) !== value)) {
        void this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge', replaceUrl: true });
      }
    });
  }

  ngOnDestroy(): void { this.request++; }

  protected change(key: 'market' | 'period' | 'category', event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { market: this.market(), period: this.period(), category: this.category() || 'all', [key]: value },
      queryParamsHandling: 'merge',
    });
  }

  protected chooseMetric(value: string): void {
    this.metric.set(metrics.find(metric => metric.id === value) ?? metrics[0]);
  }

  protected async load(): Promise<void> {
    const request = ++this.request;
    this.state.set('loading');
    this.rows.set([]);
    try {
      const rows = await this.api.marketSnapshots(this.market(), this.period());
      if (request !== this.request) return;
      this.rows.set(rows);
      this.state.set('ready');
    } catch {
      if (request === this.request) this.state.set('error');
    }
  }

  private selectedCategories() {
    return this.categories.filter(category => !this.category() || category.id === this.category());
  }

  private matchesCategory(row: MarketSnapshot, category: string): boolean {
    return category ? row.category_slug === category : wholeMarket(row);
  }

  private find(rows: MarketSnapshot[], metric: string, category: string): number | null {
    return measurement(rows.find(row => row.metric === metric && this.matchesCategory(row, category)));
  }

  private compare(metric: string, category: string) {
    const value = this.find(this.current(), metric, category);
    const previous = this.find(this.previous(), metric, category);
    let change = previous === null ? 'No previous data' : '';
    if (previous !== null && value !== null) {
      if (previous === 0) change = value > 0 ? 'New' : '0%';
      else {
        const percentage = (value - previous) / previous;
        change = new Intl.NumberFormat('en', {
          style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 1,
        }).format(percentage);
      }
    }
    return { value, change };
  }

  protected metricLabel(metric: string): string {
    if (metric === 'wikipedia_article_views') return 'Wikipedia article views';
    return metric.replace(/_(pct|gel|index|units)$/, '').replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase());
  }

  protected valueLabel(row: MarketSnapshot): string {
    const value = measurement(row);
    if (value === null) return '—';
    const unit = row.metric.endsWith('_pct') ? '%' :
      row.metric.endsWith('_gel') ? ' GEL' :
      row.metric.endsWith('_index') || row.metric === 'search_interest' ? ' (index)' :
      row.metric.endsWith('_units') || ['smartphone_sales', 'device_shipments'].includes(row.metric) ? ' units' : '';
    return this.number.format(value) + unit;
  }

  protected categoryLabel(row: MarketSnapshot): string | undefined {
    return this.categories.find(category => category.id === row.category_slug)?.title;
  }

  protected dateLabel(date: string | number): string { return this.dates.format(new Date(date)); }

  protected periodLabel = computed(() => ({ day: 'Daily', week: 'Weekly', month: 'Monthly' })[this.period()]);

  protected dateRange(row: MarketSnapshot): string {
    const start = this.dateLabel(row.period_start);
    const end = this.dateLabel(row.period_end);
    return start === end ? start : start + ' – ' + end;
  }

  protected sourceLink(value: string | null): string | null {
    if (!value) return null;
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
    } catch { return null; }
  }
}
