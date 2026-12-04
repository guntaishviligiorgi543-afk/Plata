import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SavedListings } from '../saved-listings';

@Component({
  imports: [RouterLink],
  selector: 'app-cart',
  styleUrl: './cart.css',
  templateUrl: './cart.html',
})
export class Cart {
  protected readonly saved = inject(SavedListings);
}
