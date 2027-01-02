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

export interface ListingPhoto {
  isCover?: boolean;
  original_path?: string;
  thumbnail_path?: string;
  gallery_path?: string;
  alt?: string;
}

interface ListingSeller {
  name: string;
  avatar?: string;
  profilePath?: string;
  rating?: number;
  reviewCount?: number;
}

interface Listing {
  id: string;
  ownerId?: string;
  archivedByTradeExpiry?: boolean;
  lastBuyPrice?: number;
  title: string;
  brand?: string;
  model?: string;
  category: CategoryId;
  publishedAt: string;
  createdAt?: string;
  viewCount?: number;
  condition?: string;
  cosmeticCondition?: string;
  functionalCondition?: string;
  defects?: readonly string[];
  description?: string;
  photos?: readonly ListingPhoto[];
  seller?: ListingSeller;
  isOwnListing?: boolean;
  readable?: boolean;
  city: string;
  status: 'Draft' | 'Available' | 'Reserved' | 'Sold' | 'Completed' | 'Traded' | 'Archived';
}

export type MarketplaceListing = Listing &
  (
    | { type: 'Sale'; price: number }
    | { type: 'Both'; price: number; wanted?: string; tradeExpiresAt?: string }
    | { type: 'Trade'; wanted?: string; tradeExpiresAt?: string }
  );

export function listingOwnedBy(listing: MarketplaceListing, userId: string | undefined): boolean {
  return !!userId && (listing.ownerId ? listing.ownerId === userId : listing.isOwnListing === true);
}

export const listings: readonly MarketplaceListing[] = [
  {
    id: 'iphone-13',
    title: 'iPhone 13',
    brand: 'Apple',
    cosmeticCondition: 'Good',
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
    brand: 'Apple',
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
    brand: 'Philips',
    cosmeticCondition: 'Good',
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
