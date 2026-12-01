import { DecimalPipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { listings } from '../listings';
import { SavedListings } from '../saved-listings';

@Component({
  imports: [DecimalPipe, RouterLink],
  selector: 'app-details',
  styleUrl: './details.css',
  templateUrl: './details.html',
})
export class Details {
  protected readonly saved = inject(SavedListings);
  private readonly params = toSignal(inject(ActivatedRoute).paramMap, { requireSync: true });
  protected readonly id = computed(() => this.params().get('id'));
  protected readonly listing = computed(() => listings.find(({ id }) => id === this.id()));
  protected readonly inCart = computed(() => this.saved.cart().some(({ id }) => id === this.id()));
  protected readonly isFavorite = computed(() =>
    this.saved.favorites().some(({ id }) => id === this.id()),
  );
}
