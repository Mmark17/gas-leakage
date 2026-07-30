import { createClient } from '@supabase/supabase-js';

// Server-side only client - uses the service role key so it bypasses
// Row Level Security. Never expose SUPABASE_SERVICE_ROLE_KEY to the browser.
export const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);
