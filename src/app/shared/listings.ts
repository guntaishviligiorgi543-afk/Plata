export const categories = [
  { id: 'laptops', title: 'Laptops', image: 'images/laptop.png', tint: '#e3d7ff' },
  { id: 'phones', title: 'Phones', image: 'images/phone.png', tint: '#d4ebff' },
  { id: 'accessories', title: 'Accessories', image: 'images/acss.png', tint: '#cceee7' },
  {
    id: 'home-appliances',
    title: 'Home Appliances',
    image: 'images/Philips coffee machine with latte cup.png',
    tint: '#f8dbe9',
  },
] as const;

export type CategoryId = (typeof categories)[number]['id'];

interface Listing {
  id: string;
  title: string;
  category: CategoryId;
  publishedAt: string;
  condition: string;
  city: string;
  status: 'Available' | 'Reserved' | 'Sold' | 'Completed';
}

type MarketplaceListing = Listing &
  (
    | { type: 'Sale'; price: number }
    | { type: 'Both'; price: number; wanted?: string }
    | { type: 'Trade'; wanted?: string }
  );

export const listings: readonly MarketplaceListing[] = [
  {
    id: 'iphone-13',
    title: 'iPhone 13',
    category: 'phones',
    price: 1050,
    condition: 'Good',
    city: 'Tbilisi',
    status: 'Available',
    type: 'Both',
    publishedAt: '2026-12-01',
    wanted: 'Galaxy S23',
  },
  {
    id: 'macbook-air',
    title: 'MacBook Air',
    category: 'laptops',
    price: 1650,
    condition: 'Very good',
    city: 'Tbilisi',
    status: 'Available',
    type: 'Both',
    publishedAt: '2026-11-30',
    wanted: 'iPad Air with keyboard',
  },
  {
    id: 'philips-coffee-machine',
    title: 'Philips coffee machine',
    category: 'home-appliances',
    price: 420,
    condition: 'Good',
    city: 'Batumi',
    status: 'Available',
    type: 'Sale',
    publishedAt: '2026-11-29',
  },
  {
    id: 'computer-accessories',
    title: 'Computer accessories',
    category: 'accessories',
    price: 120,
    condition: 'Good',
    city: 'Kutaisi',
    status: 'Available',
    type: 'Sale',
    publishedAt: '2026-11-28',
  },
];

const availableListings = listings
  .filter((listing) => listing.status === 'Available')
  .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));

export const saleListings = availableListings.filter((listing) => listing.type !== 'Trade');
export const tradeListings = availableListings.filter((listing) => listing.type !== 'Sale');
