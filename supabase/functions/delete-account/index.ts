import { createClient } from 'npm:@supabase/supabase-js@2.89.0';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
};
const answer = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers });
  if (req.method !== 'POST') return answer({ error: 'Method not allowed.' }, 405);
  try {
    const jwt = req.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1];
    if (!jwt) return answer({ error: 'Sign in to continue.' }, 401);
    const url = Deno.env.get('SUPABASE_URL')!;
    const publicKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
    const admin = createClient(url, secret, options);
    const { data: identity, error: identityError } = await admin.auth.getUser(jwt);
    if (identityError || !identity.user?.email) return answer({ error: 'Sign in to continue.' }, 401);
    const { password, confirmed } = await req.json();
    if (confirmed !== true || typeof password !== 'string' || !password || password.length > 4096)
      return answer({ error: 'Confirm the deletion and enter your current password.' });
    const check = createClient(url, publicKey, options);
    const { data: verified, error: passwordError } = await check.auth.signInWithPassword({
      email: identity.user.email, password,
    });
    if (passwordError || verified.user?.id !== identity.user.id || !verified.session)
      return answer({ error: 'Current password is incorrect or unavailable.' });
    // Revoke the temporary verification session; never use a client-supplied user ID.
    await check.auth.signOut({ scope: 'local' });
    // Do not delete shared orders, messages, listings or storage as a side effect.
    // Existing referential constraints intentionally prevent deletion when those records exist.
    const { error } = await admin.auth.admin.deleteUser(identity.user.id);
    if (error) return answer({ error: 'This account has linked marketplace records or uploaded files and cannot be safely deleted automatically. Contact support.' });
    return answer({ deleted: true });
  } catch {
    return answer({ error: 'Account deletion is unavailable. Try again later.' });
  }
});
