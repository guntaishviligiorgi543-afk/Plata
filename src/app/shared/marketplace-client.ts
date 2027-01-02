import { Injectable, signal } from '@angular/core';
import type { Session } from '@supabase/supabase-js';
import { CategoryId, MarketplaceListing } from './listings';

const projectUrl = 'https://mggrqoqjtrcwvsmtmmjt.supabase.co';
const publishableKey = 'sb_publishable_LGGrqQ0tQzhulvWerAo0uw_2OCS1ueB';
const connect = async (registration = false) =>
  (await import('@supabase/supabase-js')).createClient(
    projectUrl,
    publishableKey,
    registration
      ? {
          auth: {
            storageKey: `plata-registration-${crypto.randomUUID()}`,
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        }
      : undefined,
  );
const bucket = 'listing-images';
const selection = '*, profiles!listings_owner_id_fkey(display_name), listing_images(*), buy_offer_prices(last_price_tetri)';
const statuses = {
  draft: 'Draft',
  active: 'Available',
  reserved: 'Reserved',
  sold: 'Sold',
  traded: 'Traded',
  archived: 'Archived',
} as const;
const labels: Record<string, string> = {
  like_new: 'Like new',
  good: 'Good',
  fair: 'Fair',
  fully_working: 'Fully working',
  partially_working: 'Partially working',
  for_parts: 'Not working / For parts',
  untested: 'Untested',
};

export interface ListingInput {
  category_slug: string | null;
  title: string;
  brand: string;
  model: string;
  city: string;
  cosmetic_condition: string;
  functional_condition: string;
  defect_notes: string | null;
  description: string;
  listing_type: string;
  price_tetri: number | null;
  wanted_device: string | null;
  trade_duration_days: number | null;
}

interface Device {
  id: string;
  title: string;
  photo_path: string | null;
  url?: string;
}
export interface ProfileTrade {
  offer_id: string;
  conversation_id: string;
  partner_name: string;
  status: string;
  created_at: string;
  accepted_at: string | null;
  response_deadline: string;
  first_confirmed_at: string | null;
  confirmed_by_me: boolean;
  problem_reported: boolean;
  cancellation_requested: boolean;
  offered_device: Device;
  received_device: Device;
}
export interface ProfileSale {
  id: string;
  conversationId: string;
  role: 'buyer' | 'seller';
  partner: string;
  title: string;
  price: number;
  status: 'pending' | 'selected' | 'declined' | 'completed';
  createdAt: string;
  removeAt: string | null;
  photoUrl?: string;
}
interface ProfileSaleRow {
  id: string;
  conversation_id: string;
  seller_id: string;
  price_tetri: number;
  status: ProfileSale['status'];
  created_at: string;
  remove_at: string | null;
  buyer: { display_name: string } | null;
  seller: { display_name: string } | null;
  listing: { title: string; listing_images: ListingRow['listing_images'] } | null;
  purchase: { order_items: { title: string }[] } | null;
}
export type TradeHandoverAction = 'cancel' | 'keep_trade' | 'resolve_problem';

export interface Review {
  id: string;
  rating: number;
  comment: string | null;
  created_at: string;
  author: { display_name: string } | null;
}
interface ListingRow extends ListingInput {
  id: string;
  owner_id: string;
  status: keyof typeof statuses;
  published_at: string;
  created_at: string;
  buy_offer_prices?: { last_price_tetri: number } | null;
  listing_view_totals?: { view_count: number } | null;
  trade_expires_at: string | null;
  trade_expiry_archived_at?: string | null;
  profiles: { display_name: string } | null;
  listing_images: {
    output_format: string;
    position: number;
    object_path: string;
    gallery_path: string | null;
    thumbnail_path: string | null;
  }[];
}

export type SnapshotPeriod = 'day' | 'week' | 'month';

export interface MarketSnapshot {
  period: string;
  id: string;
  period_start: string;
  period_end: string;
  metric: string;
  category_slug: string | null;
  value: number | null;
  source_name: string;
  source_url: string | null;
  summary: string | null;
  refreshed_at: string;
}

export interface OfferReceipt {
  id: string;
  conversation: string;
}

export function marketplaceError(error: unknown, fallback: string): string {
  return error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string'
    ? error.message
    : fallback;
}

export function isRemoteListing(id: string | null): id is string {
  return !!id && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id);
}

@Injectable({ providedIn: 'root' })
export class MarketplaceClient {
  private readonly client = connect();
  private readonly viewedListings = new Set<string>();
  private registration?: ReturnType<typeof connect>;
  private recovery?: { email: string; client: ReturnType<typeof connect>; verified: boolean };
  private pendingRegistration?: { email: string; userId: string };
  private readonly session = signal<Session | null>(null);
  readonly account = this.session.asReadonly();
  readonly oauthError = signal(
    new URLSearchParams(globalThis.location?.hash.slice(1)).has('error'),
  );
  readonly ready = this.client.then(async (client) => {
    client.auth.onAuthStateChange((_event, session) => this.session.set(session));
    const { data } = await client.auth.getSession();
    this.session.set(data.session);
  });

  async marketSnapshots(
    market: 'georgia' | 'global',
    period: SnapshotPeriod,
    includeDaily = true,
  ): Promise<MarketSnapshot[]> {
    const client = await this.client;
    const rows: MarketSnapshot[] = [];
    const pageSize = 200;
    const periods = includeDaily && market === 'georgia' && period !== 'day' ? [period, 'day'] : [period];
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await client
        .from('market_snapshots')
        .select(
          'id, period, period_start, period_end, metric, category_slug, value, source_name, source_url, summary, refreshed_at',
        )
        .eq('market', market)
        .in('period', periods)
        .order('period_start', { ascending: false })
        .order('period_end', { ascending: false })
        .order('refreshed_at', { ascending: false })
        .order('id')
        .range(offset, offset + pageSize - 1)
        .returns<MarketSnapshot[]>();
      if (error) throw error;
      rows.push(...(data ?? []));
      if (!data || data.length < pageSize) return rows;
    }
  }

  async signIn(email: string, password: string): Promise<void> {
    const client = await connect(true);
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    const completion = await client.rpc('complete_registration');
    if (completion.error) throw completion.error;
    await this.useSession(data.session);
  }

  async requestPasswordRecovery(email: string): Promise<void> {
    this.clearPasswordRecovery();
    const recovery = { email, client: connect(true), verified: false };
    this.recovery = recovery;
    const client = await recovery.client;
    const { error } = await client.auth.resetPasswordForEmail(email);
    if (error) {
      if (this.recovery === recovery) this.clearPasswordRecovery();
      throw error;
    }
  }

  async verifyPasswordRecovery(email: string, code: string): Promise<void> {
    const recovery = this.recovery;
    if (!recovery || recovery.email !== email) throw new Error('Request a recovery code first.');
    const client = await recovery.client;
    const { data, error } = await client.auth.verifyOtp({ email, token: code, type: 'recovery' });
    if (error) throw error;
    if (this.recovery !== recovery) {
      await client.auth.signOut({ scope: 'local' });
      throw new Error('Recovery was cancelled.');
    }
    if (!data.session || data.user?.email?.toLowerCase() !== email)
      throw new Error('Verify your email to continue.');
    recovery.verified = true;
  }

  async saveRecoveredPassword(password: string): Promise<void> {
    const recovery = this.recovery;
    if (!recovery?.verified) throw new Error('Verify your recovery code first.');
    const client = await recovery.client;
    const { error } = await client.auth.updateUser({ password });
    if (error) throw error;
    if (this.recovery === recovery) this.clearPasswordRecovery();
  }

  clearPasswordRecovery(): void {
    const recovery = this.recovery;
    this.recovery = undefined;
    // Recovery uses an isolated in-memory client, never the normal signed-in session.
    if (recovery?.verified) {
      void recovery.client.then(client => client.auth.signOut({ scope: 'local' })).catch(() => undefined);
    }
  }

  async startRegistration(email: string, firstName: string, lastName: string): Promise<void> {
    const client = await (this.registration ??= connect(true));
    const { data, error } = await client.auth.signUp({
      email,
      password: `Aa1!${crypto.randomUUID()}`,
      options: {
        data: {
          first_name: firstName,
          last_name: lastName,
          full_name: `${firstName} ${lastName}`,
          plata_pending_registration: true,
        },
      },
    });
    if (error) {
      if (
        error.code === 'user_already_exists' ||
        error.code === 'email_exists' ||
        error.message === 'User already registered'
      ) {
        throw new Error('This email is already registered. Sign in to continue.');
      }

      throw error;
    }
    if (data.session || !data.user) throw new Error('Email verification is unavailable right now.');
    if (data.user.identities?.length === 0) {
      throw new Error('This email is already registered. Sign in to continue.');
    }
    if (client === (await this.registration))
      this.pendingRegistration = { email, userId: data.user.id };
  }

  async resendRegistrationCode(email: string): Promise<void> {
    const client = await (this.registration ??= connect(true));
    const { error } = await client.auth.resend({ type: 'signup', email });
    if (error) throw error;
  }

  async verifyRegistration(email: string, code: string): Promise<void> {
    const pending = this.pendingRegistration;
    if (pending?.email !== email) throw new Error('Request a verification code first.');
    const client = await (this.registration ??= connect(true));
    const { data, error } = await client.auth.verifyOtp({ email, token: code, type: 'signup' });
    if (error) throw error;
    if (!data.session || data.user?.id !== pending.userId)
      throw new Error('This code cannot be used to register.');
  }

  async saveRegistrationPassword(password: string): Promise<void> {
    const client = await this.registrationClient();
    const { error } = await client.auth.updateUser({ password });
    if (error) {
      const saved = await client.rpc('registration_password_saved');
      if (saved.data !== true) throw error;
    }
  }

  async registrationCities(): Promise<string[]> {
    const client = await this.registrationClient();
    const {data,error}=await client.from('cities').select('name').order('name');
    if(error) throw error;
    return data.map(row=>String(row.name));
  }

  async completeRegistration(city: string | null = null, phone: string | null = null): Promise<void> {
    const client = await this.registrationClient();
    const { error } = city || phone
      ? await client.rpc('finish_registration', {p_city:city,p_phone:phone})
      : await client.rpc('complete_registration');
    if (error) throw error;
    const { data } = await client.auth.getSession();
    await this.useSession(data.session);
    if (client === (await this.registration)) this.clearRegistration();
  }

  clearRegistration(): void {
    this.registration = undefined;
    this.pendingRegistration = undefined;
  }

  private async registrationClient() {
    const pending = this.pendingRegistration;
    const client = await this.registration;
    if (!client || !pending) throw new Error('Verify your email to continue.');
    const { data } = await client.auth.getSession();
    if (data.session?.user.id !== pending.userId) throw new Error('Verify your email to continue.');
    return client;
  }

  private async useSession(session: Session | null): Promise<void> {
    if (!session) throw new Error('Could not start your session.');
    const client = await this.client;
    const { error } = await client.auth.setSession({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
    });
    if (error) throw error;
  }

  async signInWithGoogle(redirectTo: string): Promise<void> {
    const settings = await fetch(`${projectUrl}/auth/v1/settings`, {
      headers: { apikey: publishableKey },
    });
    if (!settings.ok) throw new Error('Google sign-in is unavailable right now.');
    const { external } = await settings.json();
    if (external?.google !== true) throw new Error('Google sign-in is currently unavailable.');
    const client = await this.client;
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo },
    });
    if (error) throw error;
  }

  async signOut(): Promise<void> {
    const client = await this.client;
    const { error } = await client.auth.signOut();
    if (error) throw error;
  }

  async listing(id: string, includePhotos = true): Promise<MarketplaceListing | undefined> {
    const client = await this.client;
    const { data, error } = await client
      .from('listings')
      .select(selection)
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return data?.published_at
      ? (await this.mapListings([data as ListingRow], includePhotos))[0]
      : undefined;
  }

  async relatedListings(id: string, category: CategoryId): Promise<MarketplaceListing[]> {
    const client = await this.client;
    const { data, error } = await client
      .from('listings')
      .select(selection)
      .eq('category_slug', category)
      .eq('status', 'active')
      .not('published_at', 'is', null)
      .neq('id', id)
      .order('published_at', { ascending: false })
      .limit(12);
    if (error) throw error;
    return this.mapListings(data as ListingRow[]);
  }

  async tradeListings(): Promise<MarketplaceListing[]> {
    const client = await this.client;
    const { data, error } = await client
      .from('listings')
      .select(selection)
      .eq('status', 'active')
      .in('listing_type', ['trade', 'both'])
      .gt('trade_expires_at', new Date().toISOString())
      .order('published_at', { ascending: false });
    if (error) throw error;
    return this.mapListings(data as ListingRow[]);
  }

  async eligibleDevices(user: string): Promise<MarketplaceListing[]> {
    const client = await this.client;
    const { data, error } = await client
      .from('listings')
      .select(selection)
      .eq('owner_id', user)
      .eq('status', 'active')
      .not('published_at', 'is', null)
      .order('published_at', { ascending: false });
    if (error) throw error;
    return this.mapListings(data as ListingRow[], false);
  }

  async saleCatalog(includeViews = false): Promise<MarketplaceListing[]> {
    const client = await this.client;
    const columns = includeViews ? selection + ', listing_view_totals(view_count)' : selection;
    const { data, error } = await client
      .from('listings')
      .select(columns)
      .eq('status', 'active')
      .in('listing_type', ['sale', 'both'])
      .or('trade_expires_at.is.null,trade_expires_at.gt.' + new Date().toISOString())
      .order('published_at', { ascending: false });
    if (includeViews && error?.code === 'PGRST200') return this.saleCatalog();
    if (error) throw error;
    return this.mapListings(data as unknown as ListingRow[]);
  }

  async recordListingView(id: string): Promise<void> {
    if (this.viewedListings.has(id)) return;
    this.viewedListings.add(id);
    try {
      const client = await this.client;
      const { error } = await client.from('listing_view_events').insert({ listing_id: id });
      if (error) this.viewedListings.delete(id);
    } catch {
      this.viewedListings.delete(id);
    }
  }

  async stageListing(
    id: string | undefined,
    user: string,
    input: ListingInput,
  ): Promise<{ id: string; staged: boolean }> {
    const client = await this.client;
    await this.ensureProfile(user);
    if (!id) {
      const { data, error } = await client.from('listings').insert(input).select('id').single();
      if (error) throw error;
      return { id: data.id, staged: true };
    }
    const existing = await client
      .from('listings')
      .select('status')
      .eq('id', id)
      .eq('owner_id', user)
      .single();
    if (existing.error) throw existing.error;
    if (existing.data.status === 'active') return { id, staged: false };
    const { error } = await client
      .from('listings')
      .update(input)
      .eq('id', id)
      .eq('owner_id', user)
      .eq('status', 'draft')
      .select('id')
      .single();
    if (error) throw error;
    return { id, staged: true };
  }

  async saveDraftPhotos(
    id: string,
    user: string,
    photos: readonly { file: File; objectName: string; outputFormat: string; stored?: boolean }[],
  ): Promise<void> {
    const client = await this.client;
    const storage = client.storage.from(bucket);
    const images = [];
    for (const [position, photo] of photos.entries()) {
      const object_path = `${user}/${id}/${photo.objectName}`;
      if (!photo.stored) {
        const { error } = await storage.upload(object_path, photo.file, {
          contentType: photo.file.type,
        });
        if (error && !(await storage.exists(object_path)).data) throw error;
      }
      images.push({ listing_id: id, position, object_path, output_format: photo.outputFormat });
    }
    const removed = await client.from('listing_images').delete().eq('listing_id', id);
    if (removed.error) throw removed.error;
    if (!images.length) return;
    const inserted = await client.from('listing_images').insert(images);
    if (inserted.error) throw inserted.error;
  }

  async publish(
    id: string,
    user: string,
    photos: readonly { file: File; objectName: string; outputFormat: string; stored?: boolean }[],
  ) {
    await this.saveDraftPhotos(id, user, photos);
    const client = await this.client;
    const { data, error } = await client.rpc('publish_listing', { p_listing_id: id });
    if (error) throw error;
    if (data?.id !== id) throw new Error('Publishing could not be confirmed.');
  }

  async conversation(listing: string, user: string, owner: string): Promise<string> {
    const client = await this.client;
    await this.ensureProfile(user);
    const lookup = () =>
      client
        .from('conversations')
        .select('id')
        .eq('listing_id', listing)
        .eq('initiator_id', user)
        .maybeSingle();
    const existing = await lookup();
    if (existing.error) throw existing.error;
    if (existing.data) return existing.data.id;
    const created = await client
      .from('conversations')
      .insert({ listing_id: listing, owner_id: owner })
      .select('id')
      .single();
    if (!created.error) return created.data.id;
    const recovered = await lookup();
    if (recovered.data) return recovered.data.id;
    throw created.error;
  }

  async sendOffer(
    conversation: string,
    offered: string,
    cash: number,
    payer: string | null,
  ): Promise<OfferReceipt> {
    const client = await this.client;
    const recover = async (): Promise<OfferReceipt | undefined> => {
      const { data, error } = await client
        .from('trade_offers')
        .select('id, trade_offer_revisions(revision, cash_tetri, cash_payer_id)')
        .eq('conversation_id', conversation)
        .eq('offered_id', offered)
        .eq('status', 'pending')
        .gt('response_deadline', new Date().toISOString());
      if (error) throw error;
      for (const offer of data) {
        const terms = offer.trade_offer_revisions;
        if (
          terms.length === 1 &&
          terms[0].revision === 1 &&
          Number(terms[0].cash_tetri) === cash &&
          terms[0].cash_payer_id === payer
        ) {
          return { id: offer.id, conversation };
        }
      }
      return undefined;
    };
    const existing = await recover();
    if (existing) return existing;
    const { data, error } = await client.rpc('send_trade_offer', {
      p_conversation: conversation,
      p_offered: offered,
      p_cash: cash,
      p_payer: payer,
    });
    if (typeof data === 'string' && isRemoteListing(data)) return { id: data, conversation };
    const confirmed = await recover();
    if (confirmed) return confirmed;
    throw error ?? new Error('The server did not confirm the offer.');
  }

  async sendMessage(id: string, conversation: string, user: string, body: string): Promise<void> {
    const client = await this.client;
    const previous = await client.from('messages').select('id').eq('id', id).maybeSingle();
    if (previous.error) throw previous.error;
    if (previous.data) return;
    const { error } = await client.from('messages').insert({
      id,
      conversation_id: conversation,
      sender_id: user,
      body,
    });
    if (error && error.code !== '23505') throw error;
  }

  async thread(id: string) {
    const client = await this.client;
    const result = await client
      .from('conversations')
      .select(
        `
      id, listing_id, owner_id, initiator_id,
      trade_offers(id, requested_id, offered_id, status, response_deadline,
        cancel_requested_by, problem_reported_by,
        trade_confirmations(user_id, confirmed_at),
        reviews(author_id),
        trade_offer_revisions(revision, cash_tetri, cash_payer_id, author_id)),
      buy_offers(id,buyer_id,seller_id,price_tetri,note,status,remove_at),
      messages(id,sender_id,body,created_at)
    `,
      )
      .eq('id', id)
      .order('revision', { referencedTable: 'trade_offers.trade_offer_revisions' })
      .order('response_deadline', { referencedTable: 'trade_offers', ascending: false })
      .order('created_at', { referencedTable: 'messages', ascending: false })
      .single();
    if (result.error) throw result.error;
    const row = result.data;
    const messages = row.messages.reverse();
    return { ...row, messages };
  }

  async conversations() {
    const client = await this.client;
    const me = this.account()?.user.id;
    if (!me) return [];
    const { data, error } = await client
      .from('conversations')
      .select(
        'id, created_at, owner_id, initiator_id, messages(*), trade_offers(status,response_deadline)',
      )
      .or(`owner_id.eq.${me},initiator_id.eq.${me}`)
      .order('created_at', { referencedTable: 'messages', ascending: false })
      .order('response_deadline', { referencedTable: 'trade_offers', ascending: false })
      .limit(1, { referencedTable: 'trade_offers' });
    if (error) throw error;
    if (!data.length) return [];
    const peer = (row: (typeof data)[number]) =>
      row.owner_id === me ? row.initiator_id : row.owner_id;
    const profiles = await client
      .from('profiles')
      .select('id,display_name')
      .in('id', [...new Set(data.map(peer))]);
    if (profiles.error) throw profiles.error;
    const names = new Map(profiles.data.map((p) => [p.id, p.display_name]));
    return data
      .map((row) => {
        const messages = row.messages as {
          body: string;
          sender_id: string;
          created_at: string;
          read_at?: string | null;
        }[];
        const last = messages[0];
        return {
          id: row.id,
          name: String(names.get(peer(row)) || 'Plata member'),
          time: last?.created_at ?? row.created_at,
          body: last?.body,
          status: row.trade_offers[0]?.status,
          unread: messages.filter((m) => m.sender_id !== me && m.read_at === null).length,
        };
      })
      .sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  }

  async chatAction(
    action: 'withdraw' | 'decline' | 'counter',
    id: string,
    revision: number,
    cash: number,
    payer: string | null,
  ) {
    const { error } = await (
      await this.client
    ).rpc('chat_trade_action', {
      p_action: action,
      p_offer: id,
      p_revision: revision,
      p_cash: cash,
      p_payer: payer,
    });
    if (error) throw error;
  }

  async uploadChatPhoto(conversation: string, user: string, id: string, file: File) {
    const { error } = await (
      await this.client
    ).storage
      .from('chat-photos')
      .upload([conversation, user, id].join('/'), file);
    if (error) throw error;
  }

  async chatPhoto(path: string) {
    const { data } = await (
      await this.client
    ).storage
      .from('chat-photos')
      .createSignedUrl(path, 3600);
    return data?.signedUrl;
  }

  async acceptOffer(id: string, revision: number): Promise<void> {
    const client = await this.client;
    const { error } = await client.rpc('accept_trade_offer', { p_offer: id, p_revision: revision });
    if (error) throw error;
  }

  async placeBuyOffer(listing: string, price: number, note: string): Promise<string> {
    const { data, error } = await (await this.client).rpc('place_buy_offer', {
      p_listing: listing,
      p_price: price,
      p_note: note,
    });
    if (error) throw error;
    if (typeof data !== 'string') throw new Error('Could not open the order conversation.');
    return data;
  }

  async actOnBuyOffer(id: string, action: 'select' | 'confirm_receipt' | 'remove_listing'): Promise<void> {
    const { error } = await (await this.client).rpc('act_on_buy_offer', {
      p_offer: id,
      p_action: action,
    });
    if (error) throw error;
  }

  async confirmTradeReceipt(id: string): Promise<void> {
    const client = await this.client;
    const { error } = await client.rpc('confirm_trade_receipt', { p_offer: id });
    if (error) throw error;
  }

  async updateTradeHandover(id: string, action: TradeHandoverAction): Promise<void> {
    const client = await this.client;
    const { error } =
      action === 'cancel'
        ? await client.rpc('cancel_trade', { p_offer: id, p_handover_started: false })
        : await client.rpc('update_trade_handover', { p_offer: id, p_action: action });
    if (error) throw error;
  }

  async reportTradeProblem(id: string, description: string): Promise<void> {
    const client = await this.client;
    const { error } = await client.rpc('report_trade_problem', {
      p_trade_id: id,
      p_description: description,
    });
    if (error) throw error;
  }

  async leaveTradeReview(id: string, rating: number, comment: string): Promise<void> {
    const client = await this.client;
    const { error } = await client.rpc('leave_review', {
      p_kind: 'trade',
      p_id: id,
      p_rating: rating,
      p_comment: comment.trim() || null,
    });
    if (error) throw error;
  }

  async ensureProfile(user: string): Promise<void> {
    const client = await this.client;
    const account = this.account()?.user;
    if (account?.id !== user) throw new Error('Sign in again to continue.');
    const { error } = await client.from('profiles').upsert(
      {
        id: user,
        display_name: (
          (typeof account.user_metadata['full_name'] === 'string' &&
            account.user_metadata['full_name'].trim()) ||
          account.email?.split('@')[0] ||
          'Plata member'
        ).slice(0, 80),
      },
      { ignoreDuplicates: true },
    );
    if (error) throw error;
  }

  async profile(id: string) {
    const client = await this.client;
    const { data, error } = await client
      .from('profiles')
      .select('display_name,city,avatar_path')
      .eq('id', id)
      .single();
    if (error) throw new Error('Profile unavailable.');
    let avatar = '';
    if (data.avatar_path) {
      const signed = await client.storage
        .from('profile-avatars')
        .createSignedUrl(data.avatar_path, 3600);
      avatar = signed.data?.signedUrl ?? '';
    }
    return { name: String(data.display_name), city: String(data.city ?? ''), avatar };
  }

  async updateProfile(id: string, display_name: string, city: string, file?: File) {
    const client = await this.client;
    let avatar_path: string | undefined;
    if (file) {
      const ext = new Map([
        ['image/png', 'png'],
        ['image/jpeg', 'jpg'],
        ['image/webp', 'webp'],
      ]).get(file.type);
      if (!ext || !file.size || file.size > 5 * 1024 ** 2)
        throw new Error('Choose a PNG, JPEG or WebP image up to 5 MB.');
      avatar_path = id + '/' + crypto.randomUUID() + '.' + ext;
      const storage = client.storage.from('profile-avatars');
      const upload = await storage.upload(avatar_path, file);
      if (upload.error) throw upload.error;
      const signed = await storage.createSignedUrl(avatar_path, 3600);
      if (signed.error) throw signed.error;
    }
    const { error } = await client
      .from('profiles')
      .update({ display_name, city: city || null, avatar_path })
      .eq('id', id)
      .select('id')
      .single();
    if (error) throw error;
  }

  async verifyCurrentPassword(password: string): Promise<void> {
    const user = this.account()?.user;
    if (!user?.email || !password) throw new Error('Enter your current password.');
    const check = await connect(true);
    const { data, error } = await check.auth.signInWithPassword({ email: user.email, password });
    if (error || data.user?.id !== user.id || !data.session)
      throw new Error('Current password is incorrect or unavailable.');
    if (this.account()?.user.id !== user.id) throw new Error('Your session changed. Sign in again.');
    await this.useSession(data.session);
  }

  async requestEmailChange(email: string): Promise<void> {
    const client = await this.client;
    const { error } = await client.auth.updateUser({ email });
    if (error) throw error;
  }

  async confirmEmailChange(email: string, token: string, expectedEmail: string): Promise<boolean> {
    if (!/^\d{6,10}$/.test(token)) throw new Error('Enter the full verification code.');
    const client = await this.client;
    const { error } = await client.auth.verifyOtp({ email, token, type: 'email_change' });
    if (error) throw error;
    const { data, error: userError } = await client.auth.getUser();
    if (userError) throw userError;
    if (data.user?.email?.toLowerCase() !== expectedEmail.toLowerCase()) return false;
    const refreshed = await client.auth.refreshSession();
    if (refreshed.error) throw refreshed.error;
    return true;
  }

  async deleteAccount(password: string): Promise<void> {
    const client = await this.client;
    const { data, error } = await client.functions.invoke<{ deleted?: boolean; error?: string }>(
      'delete-account', { body: { password, confirmed: true } },
    );
    if (error) throw new Error('Account deletion is unavailable. Try again later.');
    if (!data?.deleted) throw new Error(data?.error || 'Could not delete the account.');
    await client.auth.signOut({ scope: 'local' });
    this.session.set(null);
  }

  async changePassword(password: string) {
    const { error } = await (await this.client).auth.updateUser({ password });
    if (error) throw error;
  }

  async profileListings(owner: string | null, ids?: string[], privateView = false) {
    if (ids && !ids.length) return [];
    let q = (await this.client)
      .from('listings')
      .select(selection)
      .order('created_at', { ascending: false });
    if (owner) q = q.eq('owner_id', owner);
    if (ids) q = q.in('id', ids);
    if (!privateView)
      q = q
        .eq('status', 'active')
        .or('trade_expires_at.is.null,trade_expires_at.gt.' + new Date().toISOString());
    const { data, error } = await q;
    if (error) throw error;
    return this.mapListings(data as ListingRow[]);
  }

  async draft(id: string, user: string) {
    const client = await this.client;
    const { data, error } = await client
      .from('listings')
      .select(selection)
      .eq('id', id)
      .eq('owner_id', user)
      .eq('status', 'draft')
      .single();
    if (error) throw error;
    const row = data as ListingRow;
    const photos = await Promise.all(
      row.listing_images
        .sort((a, b) => a.position - b.position)
        .map(async (photo) => {
          const { data, error } = await client.storage.from(bucket).download(photo.object_path);
          if (error) throw error;
          const objectName = photo.object_path.split('/').pop()!;
          return {
            stored: true,
            objectName,
            file: new File([data], objectName, { type: data.type }),
            outputFormat: (photo.output_format === 'png' ? 'png' : 'webp') as 'png' | 'webp',
          };
        }),
    );
    return {
      row,
      photos,
      cosmetic: labels[row.cosmetic_condition],
      functional: labels[row.functional_condition],
    };
  }

  async manageListing(
    p_listing_id: string,
    p_action: 'edit' | 'archive' | 'delete' | 'restore',
    p_title?: string,
    p_description?: string,
    p_price_tetri?: number,
  ) {
    const { error } = await (
      await this.client
    ).rpc('manage_profile_listing', {
      p_listing_id,
      p_action,
      p_title,
      p_description,
      p_price_tetri,
    });
    if (error) throw error;
  }

  async profileTrades() {
    const client = await this.client;
    const { data, error } = await client.rpc('my_profile_trades_with_handover');
    if (error) throw error;
    const trades = data as ProfileTrade[];
    const devices = trades.flatMap((t) => [t.offered_device, t.received_device]);
    const paths = devices.flatMap((d) => (d.photo_path ? [d.photo_path] : []));
    if (paths.length) {
      const { data } = await client.storage.from(bucket).createSignedUrls(paths, 3600);
      for (const d of devices)
        d.url = data?.find((p) => p.path === d.photo_path)?.signedUrl ?? undefined;
    }
    return trades;
  }

  async profileSales(): Promise<ProfileSale[]> {
    const user = this.account()?.user.id;
    if (!user) return [];
    const client = await this.client;
    const { data, error } = await client.from('buy_offers').select(`
      id, conversation_id, seller_id, price_tetri, status, created_at, remove_at,
      buyer:profiles!buy_offers_buyer_id_fkey(display_name),
      seller:profiles!buy_offers_seller_id_fkey(display_name),
      listing:listings!buy_offers_listing_id_fkey(title, listing_images(position, thumbnail_path, gallery_path, object_path)),
      purchase:orders!buy_offers_order_id_fkey(order_items(title))
    `).order('created_at', { ascending: false });
    if (error) throw error;

    const withPhoto = (data as unknown as ProfileSaleRow[]).map((row) => {
      const photos = row.listing?.listing_images ?? [];
      const photo = photos.reduce<(typeof photos)[number] | undefined>(
        (cover, image) => (!cover || image.position < cover.position ? image : cover),
        undefined,
      );
      return { row, path: photo?.thumbnail_path || photo?.gallery_path || photo?.object_path };
    });
    const paths = [...new Set(withPhoto.flatMap(({ path }) => path ? [path] : []))];
    const urls = new Map<string, string>();
    if (paths.length) {
      const { data: signed } = await client.storage.from(bucket).createSignedUrls(paths, 3600);
      for (const { path, signedUrl } of signed ?? []) {
        if (path && signedUrl) urls.set(path, signedUrl);
      }
    }
    return withPhoto.map(({ row, path }) => {
      const role = row.seller_id === user ? 'seller' : 'buyer';
      return {
        id: row.id,
        conversationId: row.conversation_id,
        role,
        partner: (role === 'seller' ? row.buyer : row.seller)?.display_name || 'Plata member',
        title: row.purchase?.order_items[0]?.title || row.listing?.title || 'Listing unavailable',
        price: Number(row.price_tetri) / 100,
        status: row.status,
        createdAt: row.created_at,
        removeAt: row.remove_at,
        photoUrl: path ? urls.get(path) : undefined,
      };
    });
  }

  async reviewSummary(p_profile_id: string) {
    const { data, error } = await (
      await this.client
    )
      .rpc('profile_review_summary', { p_profile_id })
      .single();
    if (error) throw error;
    return data as { review_count: number; average_rating: number | null };
  }

  async reviews(id: string) {
    const { data, error } = await (
      await this.client
    )
      .from('reviews')
      .select('id,rating,comment,created_at,author:profiles!reviews_author_id_fkey(display_name)')
      .eq('subject_id', id)
      .lte('visible_at', new Date().toISOString())
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data as unknown as Review[];
  }

  async favoriteIds(user: string) {
    const { data, error } = await (
      await this.client
    )
      .from('favorite_listings')
      .select('listing_id')
      .eq('user_id', user);
    if (error) throw error;
    return data.map((r) => String(r.listing_id));
  }

  async setFavorite(user_id: string, listing_id: string, add: boolean) {
    const table = (await this.client).from('favorite_listings');
    const { error } = await (add
      ? table.upsert({ listing_id }, { ignoreDuplicates: true })
      : table.delete().match({ user_id, listing_id }));
    if (error) throw error;
  }

  private async mapListings(
    rows: ListingRow[],
    includePhotos = true,
  ): Promise<MarketplaceListing[]> {
    const paths = includePhotos
      ? [
          ...new Set(
            rows.flatMap(({ listing_images }) =>
              listing_images.flatMap((photo) =>
                [photo.object_path, photo.gallery_path, photo.thumbnail_path].filter(
                  (path): path is string => !!path,
                ),
              ),
            ),
          ),
        ]
      : [];
    const urls = new Map<string, string>();
    if (paths.length) {
      const client = await this.client;
      const { data } = await client.storage.from(bucket).createSignedUrls(paths, 3600);
      for (const photo of data ?? []) {
        if (photo.path && photo.signedUrl) urls.set(photo.path, photo.signedUrl);
      }
    }
    return rows.map((row): MarketplaceListing => {
      const listing = {
        id: row.id,
        ownerId: row.owner_id,
        isOwnListing: row.owner_id === this.account()?.user.id,
        title: row.title,
        brand: row.brand,
        model: row.model,
        city: row.city,
        category: row.category_slug as CategoryId,
        publishedAt: row.published_at,
        createdAt: row.created_at,
        viewCount: row.listing_view_totals?.view_count,
        lastBuyPrice: row.buy_offer_prices ? Number(row.buy_offer_prices.last_price_tetri) / 100 : undefined,
        status: statuses[row.status],
        tradeExpiresAt: row.trade_expires_at ?? undefined,
        archivedByTradeExpiry: row.status === 'archived' && !!row.trade_expiry_archived_at,
        description: row.description,
        condition: labels[row.cosmetic_condition],
        cosmeticCondition: labels[row.cosmetic_condition],
        functionalCondition: labels[row.functional_condition],
        defects: row.defect_notes ? [row.defect_notes] : [],
        seller: row.profiles ? { name: row.profiles.display_name } : undefined,
        photos: includePhotos
          ? [...row.listing_images]
              .sort((a, b) => a.position - b.position)
              .map((photo) => ({
                isCover: photo.position === 0,
                original_path: urls.get(photo.object_path),
                gallery_path: urls.get(photo.gallery_path ?? ''),
                thumbnail_path: urls.get(photo.thumbnail_path ?? ''),
              }))
          : [],
      };
      const price = Number(row.price_tetri) / 100;
      const trade = {
        wanted: row.wanted_device ?? undefined,
      };
      if (row.listing_type === 'trade') return { ...listing, ...trade, type: 'Trade' };
      if (row.listing_type === 'both') return { ...listing, ...trade, type: 'Both', price };
      return { ...listing, type: 'Sale', price };
    });
  }
}

