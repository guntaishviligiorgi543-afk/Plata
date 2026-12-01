import { Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { SavedListings } from '../saved-listings';

@Component({
  imports: [RouterLink],
  selector: 'app-header',
  styleUrls: ['./header.css', './header-upper.css', './header-lower.css'],
  templateUrl: './header.html',
})
export class Header {
  private readonly router = inject(Router);
  protected readonly saved = inject(SavedListings);
  protected readonly panels = [
    { id: 'cart', title: 'Cart', empty: 'Your cart is empty' },
    { id: 'favorites', title: 'Favorites', empty: 'Your favorites are empty' },
  ] as const;

  protected search(event: SubmitEvent, query: string): void {
    event.preventDefault();
    const q = query.trim();
    void this.router.navigate(['/allproducts'], { queryParams: q ? { q } : {} });
  }
}
