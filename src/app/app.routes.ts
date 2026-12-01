import { Routes } from '@angular/router';
import { Home } from './shared/home/home';
import { About } from './shared/about/about';
import { AddProduct } from './shared/add-product/add-product';
import { Allproducts } from './shared/allproducts/allproducts';
import { Analytics } from './shared/analytics/analytics';
import { Cart } from './shared/cart/cart';
import { Chat } from './shared/chat/chat';
import { Checkout } from './shared/checkout/checkout';
import { Contact } from './shared/contact/contact';
import { Details } from './shared/details/details';
import { Profile } from './shared/profile/profile';
import { Trade } from './shared/trade/trade';

export const routes: Routes = [
  { path: '', redirectTo: 'home', pathMatch: 'full' },
  { path: 'home', component: Home },
  { path: 'about', component: About },
  { path: 'add-product', component: AddProduct },
  { path: 'allproducts', component: Allproducts },
  { path: 'analytics', component: Analytics },
  { path: 'cart', component: Cart },
  { path: 'chat', component: Chat },
  { path: 'checkout', component: Checkout },
  { path: 'contact', component: Contact },
  { path: 'details/:id', component: Details },
  { path: 'details', component: Details },
  { path: 'profile', component: Profile },
  { path: 'trade', component: Trade },
];
