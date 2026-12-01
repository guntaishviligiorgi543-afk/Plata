import { DecimalPipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { categories, saleListings } from '../listings';

@Component({
  imports: [DecimalPipe, RouterLink],
  selector: 'app-allproducts',
  styleUrl: './allproducts.css',
  templateUrl: './allproducts.html',
})
export class Allproducts {
  private readonly route = inject(ActivatedRoute);
  private readonly params = toSignal(this.route.queryParamMap, { requireSync: true });
  protected readonly query = computed(() => this.params().get('q')?.trim() ?? '');
  protected readonly category = computed(() => this.params().get('category') ?? '');
  protected readonly categoryTitle = computed(
    () => categories.find(({ id }) => id === this.category())?.title ?? this.category(),
  );
  protected readonly results = computed(() => {
    const query = this.query().toLowerCase();
    const category = this.category();
    return saleListings.filter(
      (listing) =>
        (!category || listing.category === category) && listing.title.toLowerCase().includes(query),
    );
  });
}
