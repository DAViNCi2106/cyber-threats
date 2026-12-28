import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  Incident,
  IngestionRun,
  MonthlyArchiveCount,
} from "@/types/incident";

export type Database = {
  public: {
    Tables: {
      incidents: {
        Row: Incident;
        Insert: Omit<Incident, "id" | "created_at" | "updated_at">;
        Update: Partial<Omit<Incident, "id">>;
      };
      ingestion_runs: {
        Row: IngestionRun;
        Insert: Omit<IngestionRun, "id">;
        Update: Partial<Omit<IngestionRun, "id">>;
      };
    };
    Views: {
      archive_monthly_counts: {
        Row: MonthlyArchiveCount;
      };
    };
  };
};

let browserClient: SupabaseClient<Database> | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

/**
 * Returns a singleton Supabase browser client for client components & Realtime subscriptions.
 * Returns null if environment variables are not yet configured.
 */
export function getSupabaseBrowserClient(): SupabaseClient<Database> | null {
  if (!isSupabaseConfigured()) {
    return null;
  }
  if (!browserClient) {
    browserClient = createClient<Database>(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        realtime: {
          params: {
            eventsPerSecond: 5,
          },
        },
      }
    );
  }
  return browserClient;
}

/**
 * Creates a fresh Supabase client for Server Components / SSR fetches.
 * Returns null if environment variables are not yet configured.
 */
export function createSupabaseServerClient(): SupabaseClient<Database> | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    return null;
  }
  return createClient<Database>(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
