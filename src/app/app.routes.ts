import { Routes } from '@angular/router';
import { Home } from './shared/home/home';
import { About } from './shared/about/about';
import { Allproducts } from './shared/allproducts/allproducts';
import { Analytics } from './shared/analytics/analytics';
import { Cart } from './shared/cart/cart';
import { Checkout } from './shared/checkout/checkout';
import { Contact } from './shared/contact/contact';

export const routes: Routes = [
  { path: '', redirectTo: 'home', pathMatch: 'full' },
  { path: 'home', component: Home },
  { path: 'about', component: About },
  {
    path: 'add-product',
    loadComponent: () =>
      import('./shared/add-product/add-product').then(({ AddProduct }) => AddProduct),
  },
  { path: 'allproducts', component: Allproducts },
  { path: 'analytics', component: Analytics },
  { path: 'cart', component: Cart },
  { path: 'favorites', component: Cart, data: { collection: 'favorites' } },
  { path: 'chat', loadComponent: () => import('./shared/chat/chat').then(({ Chat }) => Chat) },
  { path: 'checkout', component: Checkout },
  { path: 'contact', component: Contact },
  {
    path: 'details/:id',
    loadComponent: () => import('./shared/details/details').then(({ Details }) => Details),
  },
  {
    path: 'details',
    loadComponent: () => import('./shared/details/details').then(({ Details }) => Details),
  },
  {
    path: 'profile/:id',
    loadComponent: () => import('./shared/profile/profile').then(({ Profile }) => Profile),
  },
  {
    path: 'profile',
    loadComponent: () => import('./shared/profile/profile').then(({ Profile }) => Profile),
  },
  {
    path: 'search',
    loadComponent: () =>
      import('./shared/search-results').then(({ SearchResults }) => SearchResults),
  },
  { path: 'trade', loadComponent: () => import('./shared/trade/trade').then(({ Trade }) => Trade) },
];
