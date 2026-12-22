import { createClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const supabasePublishableKey = (
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || ''
).trim();

const missing = [];
if (!supabaseUrl) missing.push('VITE_SUPABASE_URL');
if (!supabasePublishableKey) missing.push('VITE_SUPABASE_PUBLISHABLE_KEY');

export const supabaseConfigError =
  missing.length > 0
    ? `Missing required frontend environment variable(s): ${missing.join(', ')}. Check your root .env file.`
    : null;

export const supabase = supabaseConfigError
  ? null
  : createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
