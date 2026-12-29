/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly PRACTICE_REPLY_TO?: string;
  readonly PRACTICE_OWNER_SIGNATURE?: string;
  readonly PUBLIC_SITE_URL?: string;
  readonly PUBLIC_SUPABASE_URL?: string;
  readonly PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
  readonly SUPABASE_SECRET_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare namespace App {
  interface Locals {
    adminUser?: import('./lib/adminAuth').UserSession;
    currentUser?: import('./lib/adminAuth').UserSession;
    requestId?: string;
    authAccessToken?: string;
  }
}
