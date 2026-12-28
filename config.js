/*
 * Публічна конфігурація frontend.
 *
 * Сюди вставляються ЛИШЕ два значення з Supabase (Project Settings → API):
 *   SUPABASE_URL      — наприклад https://abcdefgh.supabase.co
 *   SUPABASE_ANON_KEY — публічний ключ "anon" / "publishable".
 *
 * Це публічні значення: їх бачить кожен відвідувач сайту, і так задумано.
 * Безпека забезпечується політиками бази (див. schema.sql), а не таємністю цього ключа.
 *
 * НІКОЛИ не вставляйте сюди "service_role" / "secret" ключ чи пароль бази даних.
 */
window.APP_CONFIG = {
  SUPABASE_URL: 'https://kwkagdqfpaxicounrodv.supabase.co/rest/v1/',
  SUPABASE_ANON_KEY: 'sb_publishable_PerA5v9mH7hWTgR5DeLyNA_MO11lLRr'
};
