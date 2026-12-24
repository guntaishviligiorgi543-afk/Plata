-- Allow the chat client to supply its retry-safe ID and authenticated sender.
-- The existing INSERT policy checks sender identity and thread membership.
grant insert (id, sender_id) on public.messages to authenticated;
