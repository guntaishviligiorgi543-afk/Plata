import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { distinctUntilChanged, map, merge } from 'rxjs';
import { categories, listings } from '../listings';
import { ListingTypeBadge } from '../listing-type-badge';
import { isRemoteListing, MarketplaceClient, marketplaceError } from '../marketplace-client';
import { priceInTetri } from '../price';
import { readTradeDraft, writeTradeDraft } from '../trade/trade-draft';

type ListingMode = 'Sell' | 'Trade' | 'Both';

interface SelectedPhoto {
  id: number;
  objectName: string;
  stored?: boolean;
  file: File;
  url: string;
  outputFormat: 'webp' | 'png';
}

const photoTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const maxPhotos = 12;
const maxPhotoBytes = 8 * 1024 * 1024;
const required = (control: AbstractControl) =>
  String(control.value ?? '').trim() ? null : { required: true };

export { priceInTetri } from '../price';

@Component({
  imports: [ListingTypeBadge, ReactiveFormsModule, RouterLink],
  selector: 'app-add-product',
  styleUrls: [
    './add-product.css',
    '../catalog-card.css',
    '../allproducts/catalog-actions.css',
    './listing-preview.css',
  ],
  templateUrl: './add-product.html',
})
export class AddProduct {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly builder = inject(NonNullableFormBuilder);
  private readonly api = inject(MarketplaceClient);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  protected readonly offer = computed(() => {
    const id = this.query().get('offer');
    return isRemoteListing(id) ? id : null;
  });
  protected readonly publishing = signal(false);
  private publication?: { user: string; id: string };
  private nextPhotoId = 0;
  private titleEdited = false;

  protected readonly modes: readonly ListingMode[] = ['Sell', 'Trade', 'Both'];
  protected readonly categories = categories;
  protected readonly cities = [...new Set(listings.map(({ city }) => city))].sort();
  protected readonly cosmeticOptions = ['Like new', 'Good', 'Fair'];
  protected readonly functionalOptions = [
    'Fully working',
    'Partially working',
    'Not working / For parts',
    'Untested',
  ];
  protected readonly durations = [3, 7, 14, 30];
  protected readonly photos = signal<SelectedPhoto[]>([]);
  protected readonly photoErrors = signal<string[]>([]);
  protected readonly submitted = signal(false);
  protected readonly status = signal('');

  protected readonly form = this.builder.group({
    mode: this.builder.control<ListingMode>('Sell'),
    category: ['', Validators.required],
    brand: ['', required],
    model: ['', required],
    title: ['', [required, Validators.maxLength(160)]],
    city: ['', Validators.required],
    cosmetic: ['', Validators.required],
    functional: ['', Validators.required],
    defects: [''],
    description: ['', required],
    price: [''],
    wanted: [''],
    openToOffers: [false],
    duration: new FormControl<number | null>(null),
  });
  protected readonly values = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });
  protected readonly saleEnabled = computed(() => this.values().mode !== 'Trade');
  protected readonly tradeEnabled = computed(() => this.values().mode !== 'Sell');
  protected readonly needsDefects = computed(() =>
    ['Partially working', 'Not working / For parts'].includes(this.values().functional ?? ''),
  );
  protected readonly categoryName = computed(
    () => categories.find(({ id }) => id === this.values().category)?.title,
  );
  protected readonly terms = computed(() => {
    const values = this.values();
    return {
      price_tetri: this.saleEnabled() ? priceInTetri(values.price ?? '') : null,
      wanted_device:
        this.tradeEnabled() && !values.openToOffers ? values.wanted?.trim() || null : null,
      trade_duration_days: values.duration ?? null,
    };
  });

  protected readonly headerHeight = signal(0);
  protected readonly headingHeight = signal(0);
  protected readonly formScroll = signal({ above: false, below: false });

  constructor() {
    const document = inject(DOCUMENT);
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const header = document.querySelector('app-header');
      const heading = this.host.nativeElement.querySelector('.editorHeading');
      const form = this.host.nativeElement.querySelector('form');
      const content = form?.firstElementChild;
      if (!heading || !form || !content) return;

      const measure = () => {
        this.headerHeight.set(header?.getBoundingClientRect().height ?? 0);
        this.headingHeight.set(heading.getBoundingClientRect().height);
        this.updateFormScroll(form);
      };
      measure();
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(measure);
      if (header) observer.observe(header);
      observer.observe(heading);
      observer.observe(form);
      observer.observe(content);
      destroyRef.onDestroy(() => observer.disconnect());
    });

    const { brand, model, title, mode, functional, openToOffers } = this.form.controls;
    merge(brand.valueChanges, model.valueChanges)
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        if (!this.titleEdited)
          title.setValue([brand.value.trim(), model.value.trim()].filter(Boolean).join(' '));
      });
    merge(mode.valueChanges, functional.valueChanges, openToOffers.valueChanges)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.updateValidators());
    this.route.queryParamMap
      .pipe(
        map((params) =>
          params.get('mode') === 'trade' || isRemoteListing(params.get('offer')) ? 'Trade' : 'Sell',
        ),
        distinctUntilChanged(),
        takeUntilDestroyed(),
      )
      .subscribe((requestedMode) => mode.setValue(requestedMode));
    this.updateValidators();
    this.route.queryParamMap
      .pipe(
        map((params) => params.get('draft')),
        distinctUntilChanged(),
        takeUntilDestroyed(),
      )
      .subscribe((id) => {
        if (id !== null || this.publication || this.resuming()) void this.resume(id);
      });
    destroyRef.onDestroy(() => {
      for (const photo of this.photos()) URL.revokeObjectURL(photo.url);
    });
  }

  protected updateFormScroll(form: HTMLFormElement): void {
    const above = form.scrollTop > 1;
    const below = form.scrollHeight - form.clientHeight - form.scrollTop > 1;
    const current = this.formScroll();
    if (current.above !== above || current.below !== below) {
      this.formScroll.set({ above, below });
    }
  }

  protected markTitleEdited(): void {
    this.titleEdited = true;
  }

  protected error(name: keyof typeof this.form.controls): string {
    const control = this.form.controls[name];
    if (control.valid || (!control.touched && !this.submitted())) return '';
    if (name === 'price') return 'Enter a positive price with up to two decimal places.';
    if (name === 'title' && control.hasError('maxlength')) return 'Use at most 160 characters.';
    if (name === 'wanted') return 'Enter a device or choose Open to offers.';
    if (name === 'defects') return 'Describe the known defects.';
    return 'This field is required.';
  }

  protected selectPhotos(input: HTMLInputElement): void {
    const photos = [...this.photos()];
    const errors: string[] = [];
    for (const file of Array.from(input.files ?? [])) {
      if (!photoTypes.has(file.type) || file.size === 0 || file.size > maxPhotoBytes) {
        errors.push(`${file.name}: choose a JPEG, PNG, or WebP image up to 8 MiB.`);
      } else if (photos.length === maxPhotos) {
        errors.push(`${file.name}: the 12-photo limit has been reached.`);
      } else {
        photos.push({
          id: this.nextPhotoId++,
          objectName:
            crypto.randomUUID() +
            (file.type === 'image/png' ? '.png' : file.type === 'image/webp' ? '.webp' : '.jpg'),
          file,
          url: URL.createObjectURL(file),
          outputFormat: 'webp',
        });
      }
    }
    this.photos.set(photos);
    this.photoErrors.set(errors);
    input.value = '';
  }

  protected movePhoto(index: number, position: number): void {
    this.photos.update((photos) => {
      const next = [...photos];
      const [photo] = next.splice(index, 1);
      next.splice(position, 0, photo);
      return next;
    });
  }

  protected removePhoto(photo: SelectedPhoto): void {
    URL.revokeObjectURL(photo.url);
    this.photos.update((photos) => photos.filter(({ id }) => id !== photo.id));
  }

  protected keepPng(photo: SelectedPhoto, keep: boolean): void {
    this.photos.update((photos) =>
      photos.map((item) =>
        item.id === photo.id ? { ...item, outputFormat: keep ? 'png' : 'webp' } : item,
      ),
    );
  }

  protected resuming = signal(false);
  private async resume(id: string | null) {
    this.resuming.set(true);
    this.publication = undefined;
    this.status.set('Loading draft?');
    for (const p of this.photos()) URL.revokeObjectURL(p.url);
    this.photos.set([]);
    this.form.reset();
    if (!id) {
      this.status.set('');
      this.resuming.set(false);
      return;
    }
    try {
      await this.api.ready;
      const user = this.api.account()?.user.id;
      if (!user || !isRemoteListing(id)) throw new Error();
      const { row, photos, cosmetic, functional } = await this.api.draft(id, user);
      if (this.query().get('draft') !== id || this.api.account()?.user.id !== user) return;
      this.titleEdited = true;
      this.form.patchValue({
        mode: row.listing_type === 'sale' ? 'Sell' : row.listing_type === 'both' ? 'Both' : 'Trade',
        category: row.category_slug ?? '',
        brand: row.brand ?? '',
        model: row.model ?? '',
        title: row.title ?? '',
        city: row.city ?? '',
        cosmetic: cosmetic ?? '',
        functional: functional ?? '',
        defects: row.defect_notes ?? '',
        description: row.description ?? '',
        price: row.price_tetri ? String(row.price_tetri / 100) : '',
        wanted: row.wanted_device ?? '',
        openToOffers: !row.wanted_device,
        duration: row.trade_duration_days,
      });
      this.photos.set(
        photos.map((p) => ({ ...p, id: this.nextPhotoId++, url: URL.createObjectURL(p.file) })),
      );
      this.publication = { user, id };
      this.status.set('');
      this.resuming.set(false);
    } catch {
      if (this.query().get('draft') === id)
        this.status.set('Draft unavailable. Return to My Listings and try again.');
    }
  }

  protected async publish(draftOnly = false): Promise<void> {
    if (this.publishing() || this.resuming()) return;
    this.submitted.set(!draftOnly);
    this.form.markAllAsTouched();
    const durationMissing = !draftOnly && !this.durations.includes(this.form.controls.duration.value ?? 0);
    if (this.form.invalid || durationMissing || (!draftOnly && this.photos().length < 2)) {
      this.status.set(draftOnly ? 'Complete the required fields before saving.' : '');
      const fields = Array.from(
        this.host.nativeElement.querySelectorAll<HTMLElement>('[formControlName]'),
      );
      const firstInvalid = fields.find(
        (field) => this.form.get(field.getAttribute('formControlName') ?? '')?.invalid ||
          (durationMissing && field.id === 'listing-duration'),
      );
      (
        firstInvalid ?? this.host.nativeElement.querySelector<HTMLElement>('#add-listing-photos')
      )?.focus();
      return;
    }
    this.publishing.set(true);
    this.status.set('');
    const target = this.offer();
    const values = this.form.getRawValue();
    const photos = this.photos();
    const terms = this.terms();
    try {
      await this.api.ready;
      const user = this.api.account()?.user.id;
      if (!user) {
        this.status.set('Sign in to publish your listing.');
        return;
      }
      if (
        this.query().has('draft') &&
        (this.publication?.user !== user || this.publication.id !== this.query().get('draft'))
      )
        throw new Error('Draft unavailable.');
      const draftId = this.publication?.user === user ? this.publication.id : undefined;
      const { id, staged } = await this.api.stageListing(draftId, user, {
        category_slug: values.category,
        title: values.title.trim(),
        brand: values.brand.trim(),
        model: values.model.trim(),
        city: values.city,
        cosmetic_condition: values.cosmetic.toLowerCase().replaceAll(' ', '_'),
        functional_condition:
          values.functional === 'Not working / For parts'
            ? 'for_parts'
            : values.functional.toLowerCase().replaceAll(' ', '_'),
        description: values.description.trim(),
        defect_notes: values.defects.trim() || null,
        listing_type: values.mode === 'Sell' ? 'sale' : values.mode.toLowerCase(),
        ...terms,
      });
      this.publication = { user, id };
      if (draftOnly) {
        if (!staged) throw new Error('This listing has already been published.');
        await this.api.saveDraftPhotos(id, user, photos);
        this.status.set('Draft saved.');
        this.submitted.set(false);
        return;
      }
      if (staged) await this.api.publish(id, user, photos);
      if (target) {
        writeTradeDraft(user, target, { ...readTradeDraft(user, target), offered: id });
        await this.router.navigate(['/details', target], { queryParams: { offer: 'resume' } });
      } else {
        await this.router.navigate(['/details', id]);
      }
    } catch (error) {
      this.status.set(marketplaceError(error, 'Publishing could not be confirmed. Try again.'));
    } finally {
      this.publishing.set(false);
    }
  }

  private updateValidators(): void {
    const { mode, price, wanted, openToOffers, functional, defects } = this.form.controls;
    price.setValidators(
      mode.value === 'Trade'
        ? []
        : [(control) => (priceInTetri(control.value) === null ? { price: true } : null)],
    );
    wanted.setValidators(mode.value !== 'Sell' && !openToOffers.value ? [required] : []);
    defects.setValidators(
      ['Partially working', 'Not working / For parts'].includes(functional.value) ? [required] : [],
    );
    for (const control of [price, wanted, defects])
      control.updateValueAndValidity({ emitEvent: false });
  }
}
