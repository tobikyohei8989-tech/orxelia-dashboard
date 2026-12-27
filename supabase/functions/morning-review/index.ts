import { createClient } from "npm:@supabase/supabase-js@2";
import { morningHandler } from "./handler.mjs";

// Deploy with platform JWT verification disabled only for this function.
// The handler requires its own dedicated, owner-bound bearer credential.
Deno.serve(morningHandler({
  owner: Deno.env.get("MORNING_OWNER_ID"),
  token: Deno.env.get("MORNING_TASK_TOKEN"),
  client: () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  })
}));
