import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

function validateProjectUrl(value: string | undefined): string | null {
  if (!value) return 'Secret VITE_SUPABASE_URL ausente no GitHub.';
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') return 'VITE_SUPABASE_URL deve começar com https://.';
    if (parsed.pathname !== '/' || parsed.search || parsed.hash) {
      return 'URL do Supabase inválida: use somente a Project URL, por exemplo https://SEU-PROJETO.supabase.co — não acrescente /rest/v1, /auth/v1 ou outros caminhos.';
    }
    if (!parsed.hostname.endsWith('.supabase.co')) {
      return 'VITE_SUPABASE_URL não parece ser a Project URL padrão do Supabase. Copie a Project URL em Project Settings → API.';
    }
    return null;
  } catch {
    return 'VITE_SUPABASE_URL não é uma URL válida. Copie a Project URL completa do painel Supabase.';
  }
}

const urlError = validateProjectUrl(supabaseUrl);
export const supabaseConfigError =
  urlError ??
  (!supabaseAnonKey
    ? 'Secret VITE_SUPABASE_ANON_KEY ausente no GitHub.'
    : null);

export const supabase =
  !supabaseConfigError && supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      })
    : null;
