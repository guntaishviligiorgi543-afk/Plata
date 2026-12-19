alter policy listings_before_deletion on public.listings
  using (delete_at is null or delete_at > clock_timestamp());
