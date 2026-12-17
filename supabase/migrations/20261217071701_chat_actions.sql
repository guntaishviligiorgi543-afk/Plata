-- Meeting spots are versioned message bodies. Preserve existing message policies
-- and additionally restrict reads, including older messages, to the two participants.
alter table public.messages enable row level security;
create policy chat_participant_read on public.messages as restrictive for select
using (exists (select from public.conversations c where c.id = conversation_id
  and (select auth.uid()) in (c.owner_id,c.initiator_id)));

create policy chat_meeting_insert on public.messages as restrictive for insert
with check (body not like '[plata:meeting:v1]%' or (
  sender_id = (select auth.uid()) and exists (
    select from public.trade_offers o join public.conversations c on c.id=o.conversation_id
    where c.id=messages.conversation_id and o.status='accepted'
      and (select auth.uid()) in (c.owner_id,c.initiator_id))));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('chat-photos','chat-photos',false,5242880,array['image/jpeg','image/png','image/webp']);

create policy chat_photo_insert on storage.objects for insert to authenticated
with check (bucket_id='chat-photos' and (storage.foldername(name))[2]=(select auth.uid())::text
  and exists (select from public.conversations c where c.id::text=(storage.foldername(name))[1]
   and (select auth.uid()) in (c.owner_id,c.initiator_id)));

create policy chat_photo_select on storage.objects for select to authenticated
using (bucket_id='chat-photos' and exists (
  select from public.messages m join public.conversations c on m.conversation_id=c.id
  where storage.objects.name=c.id::text||'/'||m.sender_id::text||'/'||m.id::text
    and m.body='[plata:photo:v1]'||m.id::text
    and (select auth.uid()) in (c.owner_id,c.initiator_id)));

-- Serialize responses to the same revision. Acceptance still uses accept_trade_offer.
create schema if not exists chat_private;
revoke all on schema chat_private from public;
grant usage on schema chat_private to authenticated;

create function chat_private.respond(p_action text,p_offer uuid,p_revision int,p_cash bigint,p_payer uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  offer public.trade_offers%rowtype;
  participants public.conversations%rowtype;
  terms public.trade_offer_revisions%rowtype;
begin
  select * into offer from public.trade_offers where id=p_offer for update;
  select * into participants from public.conversations where id=offer.conversation_id;
  if actor is null or (actor is distinct from participants.owner_id and actor is distinct from participants.initiator_id)
    then raise exception 'Conversation unavailable'; end if;
  select * into terms from public.trade_offer_revisions where offer_id=p_offer order by revision desc limit 1;
  if not found or offer.status is distinct from 'pending' or offer.response_deadline<=now()
     or terms.revision is distinct from p_revision then raise exception 'This offer has changed'; end if;
  if p_action='withdraw' and actor=terms.author_id then
    update public.trade_offers set status='withdrawn' where id=p_offer;
  elsif p_action='decline' and actor<>terms.author_id then
    update public.trade_offers set status='declined' where id=p_offer;
  elsif p_action='counter' and actor<>terms.author_id then
    if p_cash is null or p_cash<0 or (p_cash=0)<>(p_payer is null)
      or (p_cash>0 and p_payer not in (participants.owner_id,participants.initiator_id))
      or (p_cash=terms.cash_tetri and p_payer is not distinct from terms.cash_payer_id)
      then raise exception 'Choose different cash terms'; end if;
    insert into public.trade_offer_revisions(offer_id,revision,author_id,cash_tetri,cash_payer_id)
    values(p_offer,p_revision+1,actor,p_cash,p_payer);
    if to_jsonb(offer) ? 'current_revision' then
      update public.trade_offers set current_revision=p_revision+1 where id=p_offer;
    end if;
  else raise exception 'Action unavailable';
  end if;
end $$;
revoke all on function chat_private.respond from public,anon;
grant execute on function chat_private.respond to authenticated;

create function public.chat_trade_action(p_action text,p_offer uuid,p_revision int,p_cash bigint,p_payer uuid)
returns void language sql security invoker set search_path='' as $$
  select chat_private.respond(p_action,p_offer,p_revision,p_cash,p_payer);
$$;
revoke all on function public.chat_trade_action from public,anon;
grant execute on function public.chat_trade_action to authenticated;
