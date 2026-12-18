import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import confetti from 'canvas-confetti';
import { Waves, Trophy, Crown, Plus, Minus, LogOut, Shield, Eye, EyeOff, Users, ArrowLeft, PartyPopper, Search, RefreshCw, Lock, Unlock, Ban, Activity, LayoutDashboard } from 'lucide-react';
import { supabase, supabaseConfigError } from './lib/supabase';

type Player = {
  id: string;
  user_id: string;
  party_id: string;
  username: string;
  cups_count: number;
  is_admin: boolean;
  global_cups: number;
  avatar_url: string | null;
};
type PartyMembership = Player & {
  joined_at: string;
  parties: { name: string; status?: 'active' | 'blocked' | 'ended' } | null;
};
type AuthMode = 'login' | 'signup' | 'forgot' | 'reset';
type AdminOverview = {
  stats: { parties: number; users: number; memberships: number; cups: number; logs: number };
  parties: Array<{ id: string; name: string; status: 'active' | 'blocked' | 'ended'; created_at: string; member_count: number; cups_total: number }>;
  users: Array<{ user_id: string; username: string; created_at: string; party_count: number; cups_total: number; party_names: string[] }>;
  recent_activity: Array<{ id: string; party_name: string; username: string; action: string; delta: number; previous_count: number; new_count: number; created_at: string }>;
  admin_actions: Array<{ id: string; party_name: string; action: string; old_status: string; new_status: string; created_at: string }>;
};
type AdminPartyDetail = {
  id: string; name: string; status: 'active' | 'blocked' | 'ended'; created_at: string;
  members: Array<{ id: string; user_id: string; username: string; cups_count: number; is_admin: boolean; joined_at: string }>;
  recent_activity: Array<{ id: string; action: string; delta: number; previous_count: number; new_count: number; created_at: string; username: string }>;
};

const CUP_MILESTONES = [1, 5, 15, 30, 50, 100];

function cupLevel(total: number): number {
  return CUP_MILESTONES.reduce((level, milestone, index) => total >= milestone ? index + 1 : level, 0);
}

const CUP_IMAGES = ['level-1-gnt.webp', 'level-2-red.webp', 'level-3-green.webp', 'level-4-black.webp', 'level-5-gold.webp', 'level-6-crystal.webp'];

function cupImage(total: number): string {
  const level = Math.max(1, cupLevel(total));
  return import.meta.env.BASE_URL + 'cup-assets/' + CUP_IMAGES[level - 1];
}

function CupToken({ total, className = '' }: { total: number; className?: string }) {
  return <img className={'cup-token ' + className} src={cupImage(total)} alt={'Taça nível ' + (Math.max(1, cupLevel(total)))} loading="lazy"/>;
}

function nextCupMilestone(total: number): number | null {
  return CUP_MILESTONES.find(milestone => total < milestone) ?? null;
}

function readableError(error: unknown): string {
  if (typeof error === 'string') {
    const value = error.trim();
    return value && value !== '{}' ? value : 'O Supabase retornou um erro sem descrição. Verifique os logs do projeto.';
  }
  if (error instanceof Error) {
    const message = error.message?.trim();
    if (message && message !== '{}' && message !== '[object Object]') return translateError(message);
  }
  if (error && typeof error === 'object') {
    const e = error as Record<string, unknown>;
    for (const candidate of [e.message, e.msg, e.error_description, e.details, e.hint]) {
      if (typeof candidate === 'string' && candidate.trim() && candidate !== '{}' && candidate !== '[object Object]') {
        return translateError(candidate.trim());
      }
    }
    const status = typeof e.status === 'number' ? e.status : undefined;
    const code = typeof e.code === 'string' ? e.code : undefined;
    if (status || code) return 'Falha na comunicação com o Supabase (' + [status ? 'HTTP ' + status : '', code ? 'código ' + code : ''].filter(Boolean).join(' • ') + ').';
  }
  return 'O Supabase retornou uma resposta inesperada. Confira os logs do projeto.';
}

function translateError(message: string): string {
  const known: Record<string, string> = {
    'Invalid login credentials': 'E-mail ou senha incorretos.',
    'Email not confirmed': 'Confirme seu e-mail antes de entrar.',
    'User already registered': 'Este e-mail já possui cadastro. Faça login.',
    'Database error saving new user': 'Não foi possível criar a conta. Confira se o apelido já está em uso e tente novamente.',
    'Password should be at least 6 characters': 'A senha precisa ter pelo menos 6 caracteres.',
    'Failed to fetch': 'Não foi possível conectar ao Supabase. Verifique sua internet.',
    'As senhas não coincidem.': 'As senhas não coincidem.',
  };
  return known[message] ?? message;
}


async function prepareAvatarFile(file: File): Promise<File> {
  let bitmap: ImageBitmap | null = null;
  let source: CanvasImageSource;
  let width: number;
  let height: number;
  let objectUrl: string | null = null;

  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file);
      source = bitmap;
      width = bitmap.width;
      height = bitmap.height;
    } else {
      const image = new Image();
      objectUrl = URL.createObjectURL(file);
      image.src = objectUrl;
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('O iPhone/navegador não conseguiu abrir esta imagem. Tente exportá-la como JPG.'));
      });
      source = image;
      width = image.naturalWidth;
      height = image.naturalHeight;
    }

    const maxSide = 512;
    const scale = Math.min(1, maxSide / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Não foi possível preparar a imagem neste navegador.');
    context.drawImage(source, 0, 0, canvas.width, canvas.height);

    const toBlob = (quality: number) => new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Falha ao converter a foto. Tente uma imagem JPG.')), 'image/jpeg', quality);
    });

    let blob = await toBlob(0.84);
    for (const quality of [0.76, 0.68, 0.58]) {
      if (blob.size <= 1.8 * 1024 * 1024) break;
      blob = await toBlob(quality);
    }
    if (blob.size > 1.8 * 1024 * 1024) {
      const smaller = document.createElement('canvas');
      smaller.width = 384;
      smaller.height = 384;
      const smallerContext = smaller.getContext('2d');
      if (!smallerContext) throw new Error('Não foi possível reduzir a foto.');
      const fit = Math.min(384 / width, 384 / height);
      smaller.width = Math.max(1, Math.round(width * fit));
      smaller.height = Math.max(1, Math.round(height * fit));
      smallerContext.drawImage(source, 0, 0, smaller.width, smaller.height);
      blob = await new Promise<Blob>((resolve, reject) => {
        smaller.toBlob(result => result ? resolve(result) : reject(new Error('Falha ao finalizar a compressão da foto.')), 'image/jpeg', 0.65);
      });
    }
    if (blob.size > 2 * 1024 * 1024) throw new Error('A foto continua acima de 2 MB mesmo após a compressão. Escolha outra imagem.');
    return new File([blob], 'avatar-' + Date.now() + '.jpg', { type: 'image/jpeg', lastModified: Date.now() });
  } finally {
    bitmap?.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

export default function App() {
  const [user, setUser] = useState<any>(null);
  const [globalAdmin, setGlobalAdmin] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [memberships, setMemberships] = useState<PartyMembership[]>([]);
  const [selectedPartyId, setSelectedPartyId] = useState('');
  const [players, setPlayers] = useState<Player[]>([]);
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [loginUsername, setLoginUsername] = useState('');
  const [accountUsername, setAccountUsername] = useState('');
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [nick, setNick] = useState('');
  const [code, setCode] = useState('');
  const [visible, setVisible] = useState(false);
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [cupBusy, setCupBusy] = useState(false);
  const rosterCountsRequest = useRef(0);
  const [target, setTarget] = useState<Player | null>(null);
  const [amount, setAmount] = useState('0');
  const [admin, setAdmin] = useState(false);
  const [reset, setReset] = useState(false);
  const [joiningParty, setJoiningParty] = useState(false);
  const [globalAdminPanel, setGlobalAdminPanel] = useState(false);
  const [globalOverview, setGlobalOverview] = useState<AdminOverview | null>(null);
  const [adminPartyDetail, setAdminPartyDetail] = useState<AdminPartyDetail | null>(null);
  const [globalLoading, setGlobalLoading] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [newPartyName, setNewPartyName] = useState('');
  const [createdPartyCode, setCreatedPartyCode] = useState('');
  const [rotatedPartyCode, setRotatedPartyCode] = useState<{ name: string; code: string } | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarMessage, setAvatarMessage] = useState('');

  const me = memberships.find(item => item.party_id === selectedPartyId) ?? null;
  const myGlobalCups = players.find(player => player.user_id === user?.id)?.global_cups ?? 0;
  const activePartyName = me?.parties?.name ?? 'Minha festa';
  const sorted = useMemo(
    () => [...players].sort((a, b) => b.cups_count - a.cups_count || a.username.localeCompare(b.username)),
    [players],
  );

  function msg(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(''), 5000);
  }

  async function refreshMemberships(preferredMemberId?: string, accountId: string | undefined = user?.id) {
    if (!supabase) return [];
    if (!accountId) throw new Error('Sessão não identificada. Entre novamente.');
    const { data, error } = await supabase
      .from('party_members')
      .select('id,party_id,user_id,username,cups_count,is_admin,joined_at,parties(name,status)')
      .eq('user_id', accountId)
      .order('joined_at', { ascending: false });
    if (error) throw error;
    const rows = (data ?? []) as unknown as PartyMembership[];
    setMemberships(rows);
    if (preferredMemberId) {
      const preferred = rows.find(item => item.id === preferredMemberId);
      if (preferred) setSelectedPartyId(preferred.party_id);
    } else if (selectedPartyId && rows.some(item => item.party_id === selectedPartyId)) {
      // Mantém a festa que já estava selecionada.
    } else if (rows.length === 1) {
      setSelectedPartyId(rows[0].party_id);
    } else {
      setSelectedPartyId('');
    }
    return rows;
  }

  async function loadRoster(partyId: string) {
    if (!supabase || !partyId) return;
    const client = supabase;
    const { data, error } = await client
      .from('party_members')
      .select('id,user_id,party_id,username,cups_count,is_admin')
      .eq('party_id', partyId)
      .order('cups_count', { ascending: false });
    if (error) throw error;
    const roster = (data ?? []) as Array<Omit<Player, 'global_cups' | 'avatar_url'>>;
    const userIds = [...new Set(roster.map(player => player.user_id))];
    if (userIds.length === 0) {
      setPlayers([]);
      return;
    }
    const [profileResult, progressResult] = await Promise.all([
      client.from('user_profiles').select('user_id,avatar_path').in('user_id', userIds),
      client.from('user_cup_progress').select('user_id,total_cups').in('user_id', userIds),
    ]);
    if (profileResult.error) throw profileResult.error;
    if (progressResult.error) throw progressResult.error;
    const avatarByUser = new Map((profileResult.data ?? []).map(row => [row.user_id, row.avatar_path]));
    const progressByUser = new Map((progressResult.data ?? []).map(row => [row.user_id, Number(row.total_cups ?? 0)]));
    const enriched = await Promise.all(roster.map(async player => {
      const avatarPath = avatarByUser.get(player.user_id);
      let avatarUrl: string | null = null;
      if (avatarPath) {
        const { data: signed, error: signedError } = await client.storage
          .from('profile-avatars').createSignedUrl(avatarPath, 3600);
        if (signedError) console.warn('[Party of the Beach] Não foi possível gerar URL da foto:', signedError);
        else avatarUrl = signed?.signedUrl ?? null;
      }
      return {
        ...player,
        global_cups: progressByUser.get(player.user_id) ?? 0,
        avatar_url: avatarUrl,
      };
    }));
    setPlayers(enriched);
  }

  // Atualiza somente os números do ranking após mudanças de copos; preserva fotos e progresso já carregados.
  async function refreshRosterCounts(partyId: string) {
    if (!supabase || !partyId) return;
    const requestId = ++rosterCountsRequest.current;
    const { data, error } = await supabase
      .from('party_members')
      .select('id,cups_count')
      .eq('party_id', partyId);
    if (error) throw error;
    // Uma consulta antiga nunca pode sobrescrever uma reconciliação mais recente.
    if (requestId !== rosterCountsRequest.current) return;
    const counts = new Map((data ?? []).map(row => [row.id, Number(row.cups_count ?? 0)]));
    setPlayers(current => current.map(player => counts.has(player.id)
      ? { ...player, cups_count: counts.get(player.id)! }
      : player));
    setMemberships(current => current.map(item => item.party_id === partyId && counts.has(item.id)
      ? { ...item, cups_count: counts.get(item.id)! }
      : item));
  }

  async function uploadProfileAvatar(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!supabase || !user) {
      setAvatarMessage('Sua sessão não está pronta. Saia e entre novamente.');
      return;
    }
    if (!file.type.startsWith('image/') && !/\.(heic|heif|jpe?g|png|webp)$/i.test(file.name)) {
      setAvatarMessage('Este arquivo não parece ser uma imagem. Escolha uma foto da biblioteca.');
      return;
    }

    setAvatarBusy(true);
    setAvatarMessage('Foto selecionada (' + (file.size / 1024 / 1024).toFixed(1) + ' MB). Preparando e comprimindo...');
    try {
      const optimizedFile = await prepareAvatarFile(file);
      setAvatarMessage('Foto otimizada para ' + (optimizedFile.size / 1024).toFixed(0) + ' KB. Enviando...');
      const path = user.id + '/' + crypto.randomUUID() + '.jpg';
      const { data: previous, error: previousError } = await supabase.from('user_profiles')
        .select('avatar_path').eq('user_id', user.id).maybeSingle();
      if (previousError) throw previousError;

      const { data: uploaded, error: uploadError } = await supabase.storage
        .from('profile-avatars').upload(path, optimizedFile, {
          contentType: 'image/jpeg', cacheControl: '3600', upsert: false,
        });
      if (uploadError) throw uploadError;

      const { error: profileError } = await supabase.from('user_profiles').upsert({
        user_id: user.id, avatar_path: uploaded.path, updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id' });
      if (profileError) {
        await supabase.storage.from('profile-avatars').remove([uploaded.path]);
        throw profileError;
      }
      if (previous?.avatar_path && previous.avatar_path !== uploaded.path) {
        const { error: removeError } = await supabase.storage.from('profile-avatars').remove([previous.avatar_path]);
        if (removeError) console.warn('[Party of the Beach] Foto antiga não removida:', removeError);
      }
      if (me?.party_id) await loadRoster(me.party_id);
      setAvatarMessage('Foto de perfil atualizada com sucesso!');
    } catch (error) {
      console.error('[Party of the Beach] Falha ao atualizar foto:', error);
      setAvatarMessage('Não foi possível carregar a foto: ' + readableError(error));
    } finally {
      setAvatarBusy(false);
    }
  }

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }
    let alive = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!alive) return;
      if (error) msg(readableError(error));
      setUser(data.session?.user ?? null);
      setAuthReady(true);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null);
      if (event === 'PASSWORD_RECOVERY') setMode('reset');
    });
    return () => {
      alive = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!supabase || !user) {
      setGlobalAdmin(false);
      setMemberships([]);
      setPlayers([]);
      setSelectedPartyId('');
      setProfileLoading(false);
      return;
    }
    let active = true;
    setProfileLoading(true);
    setSelectedPartyId('');
    Promise.all([
      supabase.rpc('is_platform_admin'),
      supabase.rpc('my_account_username'),
      supabase.from('party_members')
        .select('id,party_id,user_id,username,cups_count,is_admin,joined_at,parties(name,status)')
        .eq('user_id', user.id)
        .order('joined_at', { ascending: false }),
    ]).then(([adminResult, usernameResult, membershipResult]) => {
      if (!active) return;
      if (adminResult.error) {
        console.error('[Party of the Beach] Falha ao verificar administrador global:', adminResult.error);
        setGlobalAdmin(false);
      } else {
        setGlobalAdmin(adminResult.data === true);
      }
      if (usernameResult.error) {
        console.error('[Party of the Beach] Falha ao carregar apelido da conta:', usernameResult.error);
      } else {
        setAccountUsername((usernameResult.data as string) ?? '');
      }
      if (membershipResult.error) {
        msg(readableError(membershipResult.error));
        setMemberships([]);
      } else {
        const rows = (membershipResult.data ?? []) as unknown as PartyMembership[];
        setMemberships(rows);
        if (rows.length === 1) setSelectedPartyId(rows[0].party_id);
      }
      setProfileLoading(false);
    }).catch(error => {
      if (!active) return;
      msg(readableError(error));
      setProfileLoading(false);
    });
    return () => { active = false; };
  }, [user]);

  useEffect(() => {
    const client = supabase;
    if (!client || !selectedPartyId) {
      setPlayers([]);
      setTarget(null);
      setAdmin(false);
      return;
    }
    let active = true;
    const refresh = async () => {
      try {
        // Carrega participantes, fotos e progresso ao entrar/trocar de festa.
        await loadRoster(selectedPartyId);
      } catch (error) {
        if (active) msg(readableError(error));
      }
    };
    void refresh();
    const channel = client.channel('party-ranking-' + selectedPartyId)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'party_members',
        filter: 'party_id=eq.' + selectedPartyId,
      }, payload => {
        if (payload.eventType === 'INSERT' || payload.eventType === 'DELETE') void loadRoster(selectedPartyId);
        else void refresh();
      })
      .subscribe(status => {
        if (status === 'CHANNEL_ERROR') msg('Não foi possível ativar a atualização ao vivo. Atualize a página.');
      });
    return () => {
      active = false;
      void client.removeChannel(channel);
    };
  }, [selectedPartyId]);

  async function completePartyJoin(event: FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    if (!user) return msg('Sua sessão expirou. Entre novamente.');
    if (!accountUsername) return msg('Não foi possível carregar seu apelido de conta. Entre novamente.');
    if (!code.trim()) return msg('Informe o código exclusivo da festa.');
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('join_party', {
        p_code: code.trim(), p_username: accountUsername,
      });
      if (error) throw error;
      await refreshMemberships(data as string);
      setCode('');
      setJoiningParty(false);
      msg('Você entrou na festa! 🏖️');
    } catch (error) {
      msg(readableError(error));
    } finally {
      setBusy(false);
    }
  }

  async function auth(event: FormEvent) {
    event.preventDefault();
    if (!supabase) return msg(supabaseConfigError ?? 'Supabase indisponível.');
    setBusy(true);
    try {
      if (mode === 'signup') {
        if (pass !== confirm) throw new Error('As senhas não coincidem.');
        if (nick.trim().length < 2 || nick.trim().length > 24) throw new Error('O apelido precisa ter entre 2 e 24 caracteres.');
        if (!code.trim()) throw new Error('Informe o código exclusivo da festa.');
        if (!/^[\p{L}\p{N}_. -]{2,24}$/u.test(nick.trim())) throw new Error('Use de 2 a 24 caracteres: letras, números, espaço, ponto, hífen ou sublinhado.');
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password: pass,
          options: {
            data: { username: nick.trim() },
            emailRedirectTo: new URL(import.meta.env.BASE_URL, window.location.origin).toString(),
          },
        });
        if (error) throw error;
        if (!data.user) throw new Error('O Supabase não retornou um usuário após o cadastro.');
        if (data.session) {
          const { data: memberId, error: joinError } = await supabase.rpc('join_party', {
            p_code: code.trim(), p_username: nick.trim(),
          });
          if (joinError) throw joinError;
          setUser(data.session.user);
          await refreshMemberships(memberId as string, data.session.user.id);
          msg('Conta criada e vinculada à festa! 🏖️');
        } else {
          setMode('login');
          setPass('');
          setConfirm('');
          msg('Cadastro criado! Confirme seu e-mail. Depois, entre e informe o código da festa para concluir sua participação.');
        }
      } else if (mode === 'forgot') {
        const redirectTo = new URL(import.meta.env.BASE_URL, window.location.origin).toString();
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
        if (error) throw error;
        msg('Se o e-mail estiver cadastrado, enviaremos um link para redefinir a senha.');
        setMode('login');
      } else if (mode === 'reset') {
        if (pass !== confirm) throw new Error('As senhas não coincidem.');
        const { error } = await supabase.auth.updateUser({ password: pass });
        if (error) throw error;
        setMode('login');
        setPass('');
        setConfirm('');
        msg('Senha atualizada. Entre com sua nova senha.');
      } else {
        const { data: loginData, error: loginError } = await supabase.functions.invoke('username-login', {
          body: { username: loginUsername.trim(), password: pass },
        });
        if (loginError) throw new Error(loginData?.error ?? readableError(loginError));
        if (!loginData?.access_token || !loginData?.refresh_token) {
          throw new Error(loginData?.error ?? 'Não foi possível concluir o login.');
        }
        const { data: sessionData, error: sessionError } = await supabase.auth.setSession({
          access_token: loginData.access_token,
          refresh_token: loginData.refresh_token,
        });
        if (sessionError) throw sessionError;
        setUser(sessionData.user);
        msg('Login realizado. Bem-vindo de volta!');
      }
    } catch (error) {
      msg(readableError(error));
    } finally {
      setBusy(false);
    }
  }

  async function openGlobalAdmin() {
    if (!globalAdmin || !supabase) return;
    setGlobalAdminPanel(true);
    setGlobalLoading(true);
    try {
      const { data, error } = await supabase.rpc('platform_admin_overview');
      if (error) throw error;
      setGlobalOverview(data as AdminOverview);
    } catch (error) {
      msg(readableError(error));
    } finally {
      setGlobalLoading(false);
    }
  }

  async function refreshGlobalAdmin() {
    if (!supabase || !globalAdmin) return;
    setGlobalLoading(true);
    try {
      const { data, error } = await supabase.rpc('platform_admin_overview');
      if (error) throw error;
      setGlobalOverview(data as AdminOverview);
    } catch (error) {
      msg(readableError(error));
    } finally {
      setGlobalLoading(false);
    }
  }

  async function createGlobalParty(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !globalAdmin) return;
    const partyName = newPartyName.trim();
    if (partyName.length < 3 || partyName.length > 60) return msg('O nome da festa deve ter entre 3 e 60 caracteres.');
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('platform_admin_create_party', { p_name: partyName });
      if (error) throw error;
      const created = data as { party_id: string; name: string; join_code: string };
      setCreatedPartyCode(created.join_code);
      setNewPartyName('');
      await refreshGlobalAdmin();
      msg('Festa criada! Você já é o administrador dela.');
    } catch (error) {
      msg(readableError(error));
    } finally {
      setBusy(false);
    }
  }

  async function copyCreatedPartyCode() {
    if (!createdPartyCode) return;
    try { await navigator.clipboard.writeText(createdPartyCode); msg('Código copiado!'); }
    catch { msg('Não foi possível copiar automaticamente. Selecione e copie o código exibido.'); }
  }

  async function rotateGlobalPartyCode(partyId: string) {
    if (!supabase || !globalAdmin) return;
    const party = globalOverview?.parties.find(item => item.id === partyId);
    if (!party) return;
    if (!window.confirm('Gerar um novo código para a festa "' + party.name + '"? O código anterior deixará de funcionar imediatamente.')) return;
    setBusy(true);
    setRotatedPartyCode(null);
    try {
      const { data, error } = await supabase.rpc('platform_admin_rotate_party_code', { p_party_id: partyId });
      if (error) throw error;
      const result = data as { name: string; join_code: string };
      setRotatedPartyCode({ name: result.name, code: result.join_code });
      msg('Novo código gerado. Compartilhe-o com os participantes autorizados.');
      await refreshGlobalAdmin();
    } catch (error) {
      msg(readableError(error));
    } finally {
      setBusy(false);
    }
  }

  async function copyRotatedPartyCode() {
    if (!rotatedPartyCode?.code) return;
    try { await navigator.clipboard.writeText(rotatedPartyCode.code); msg('Novo código copiado!'); }
    catch { msg('Não foi possível copiar automaticamente. Selecione e copie o código exibido.'); }
  }

  async function inspectAdminParty(partyId: string) {
    if (!supabase || !globalAdmin) return;
    if (adminPartyDetail?.id === partyId) {
      setAdminPartyDetail(null);
      return;
    }
    setGlobalLoading(true);
    try {
      const { data, error } = await supabase.rpc('platform_admin_party_detail', { p_party_id: partyId });
      if (error) throw error;
      setAdminPartyDetail(data as AdminPartyDetail);
    } catch (error) {
      msg(readableError(error));
    } finally {
      setGlobalLoading(false);
    }
  }

  async function changePartyStatus(partyId: string, status: 'active' | 'blocked' | 'ended') {
    if (!supabase || !globalAdmin) return;
    const label = status === 'ended' ? 'encerrar' : status === 'blocked' ? 'bloquear' : 'reativar';
    if (!window.confirm('Deseja realmente ' + label + ' esta festa? O histórico será preservado.')) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('platform_admin_set_party_status', {
        p_party_id: partyId, p_status: status,
      });
      if (error) throw error;
      await refreshGlobalAdmin();
      msg('Status da festa atualizado. Histórico preservado.');
    } catch (error) {
      msg(readableError(error));
    } finally {
      setBusy(false);
    }
  }

  async function cup(delta: number) {
    if (!supabase || !me || cupBusy) return;
    if (delta < 0 && me.cups_count <= 0) return;

    // Resposta visual instantânea: o banco confirma em paralelo.
    const previousCount = me.cups_count;
    const nextCount = Math.max(0, previousCount + delta);
    // Invalida consultas de contagem iniciadas antes deste clique.
    rosterCountsRequest.current += 1;
    const previousGlobal = players.find(player => player.user_id === me.user_id)?.global_cups ?? 0;
    setCupBusy(true);
    setPlayers(current => current.map(player => player.id === me.id
      ? { ...player, cups_count: nextCount, global_cups: delta > 0 ? previousGlobal + 1 : player.global_cups }
      : player));
    setMemberships(current => current.map(item => item.id === me.id
      ? { ...item, cups_count: nextCount }
      : item));

    if (delta > 0) {
      confetti({ particleCount: 60, spread: 70, origin: { y: 0.75 }, colors: ['#f5c75e', '#5de5dc', '#fff'] });
      navigator.vibrate?.(35);
    }

    try {
      const { data: confirmedCount, error } = await supabase.rpc('change_cups', {
        p_party_id: me.party_id, p_delta: delta,
      });
      if (error) throw error;
      // O retorno da RPC é a contagem confirmada pelo banco; ela prevalece sobre o estado otimista.
      const serverCount = Number(confirmedCount);
      rosterCountsRequest.current += 1;
      setPlayers(current => current.map(player => player.id === me.id
        ? { ...player, cups_count: serverCount }
        : player));
      setMemberships(current => current.map(item => item.id === me.id
        ? { ...item, cups_count: serverCount }
        : item));
      // Reconcilia o total global confirmado pelo trigger do banco.
      const { data: progress, error: progressError } = await supabase.from('user_cup_progress')
        .select('total_cups').eq('user_id', me.user_id).maybeSingle();
      if (progressError) throw progressError;
      const confirmedGlobal = Number(progress?.total_cups ?? previousGlobal);
      setPlayers(current => current.map(player => player.user_id === me.user_id
        ? { ...player, global_cups: confirmedGlobal }
        : player));
      if (delta > 0 && CUP_MILESTONES.includes(confirmedGlobal) && confirmedGlobal > previousGlobal) {
        confetti({ particleCount: 150, spread: 100, startVelocity: 38, origin: { y: 0.62 }, colors: ['#f5c75e', '#5de5dc', '#ffffff', '#c8a5ff'] });
        navigator.vibrate?.([45, 35, 70]);
        msg('EVOLUÇÃO DESBLOQUEADA! Nível ' + cupLevel(confirmedGlobal) + ' conquistado! ✨');
      } else {
        msg(delta > 0 ? '+1 copo na conta! 🍻' : 'Copo removido.');
      }
    } catch (error) {
      // Se o servidor rejeitar, recupera o valor verdadeiro e desfaz o otimismo.
      try {
        await refreshRosterCounts(me.party_id);
      } catch (refreshError) {
        console.error('[Party of the Beach] Falha ao reconciliar contagem:', refreshError);
        setPlayers(current => current.map(player => player.id === me.id
          ? { ...player, cups_count: previousCount, global_cups: previousGlobal }
          : player));
        setMemberships(current => current.map(item => item.id === me.id
          ? { ...item, cups_count: previousCount }
          : item));
      }
      msg(readableError(error));
    } finally {
      setCupBusy(false);
    }
  }

  async function save() {
    if (!supabase || !target || !me) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_set_cups', {
        p_party_id: me.party_id,
        p_target_member_id: target.id,
        p_new_count: Math.max(0, Number(amount) || 0),
      });
      if (error) throw error;
      setTarget(null);
      await refreshMemberships(me.id);
      await loadRoster(me.party_id);
      msg('Contagem corrigida.');
    } catch (error) {
      msg(readableError(error));
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) msg(readableError(error));
    else {
      setUser(null);
      setMemberships([]);
      setPlayers([]);
      setSelectedPartyId('');
      setGlobalAdmin(false);
      setGlobalAdminPanel(false);
      setGlobalOverview(null);
      setAdminPartyDetail(null);
      setCreatedPartyCode('');
    setRotatedPartyCode(null);
      setNewPartyName('');
      setMode('login');
    }
  }

  if (!supabase) return <main className="auth"><h1>PARTY OF <b>THE BEACH</b></h1><p>{supabaseConfigError}</p></main>;
  const client = supabase;
  if (!authReady || (user && profileLoading)) {
    return <main className="auth"><Waves/><h1>PARTY OF<br/><b>THE BEACH</b></h1><p>Conectando à festa...</p></main>;
  }

  if (user && globalAdminPanel && globalAdmin) {
    const filteredUsers = (globalOverview?.users ?? []).filter(item =>
      item.username.toLocaleLowerCase('pt-BR').includes(globalQuery.toLocaleLowerCase('pt-BR')) ||
      item.party_names.some(name => name.toLocaleLowerCase('pt-BR').includes(globalQuery.toLocaleLowerCase('pt-BR')))
    );
    const filteredParties = (globalOverview?.parties ?? []).filter(item =>
      item.name.toLocaleLowerCase('pt-BR').includes(globalQuery.toLocaleLowerCase('pt-BR'))
    );
    return <main className="global-dashboard">
      <header className="global-dashboard-header">
        <div><small>PARTY OF THE BEACH</small><h1><LayoutDashboard/> CENTRAL GLOBAL</h1><span>Administrador único da plataforma</span></div>
        <div className="global-dashboard-nav"><button onClick={() => { setGlobalAdminPanel(false); void refreshMemberships(); }}><ArrowLeft/> VOLTAR</button><button onClick={logout}><LogOut/> SAIR</button></div>
      </header>
      <section className="global-admin-toolbar">
        <div><b>Visão geral</b><small>Dados consolidados de toda a plataforma</small></div>
        <button disabled={globalLoading} onClick={refreshGlobalAdmin}><RefreshCw/> Atualizar</button>
      </section>
      {globalLoading && !globalOverview ? <p>Carregando dados administrativos...</p> : globalOverview && <>
        <section className="global-stats">
          <article><small>FESTAS</small><strong>{globalOverview.stats.parties}</strong></article>
          <article><small>USUÁRIOS</small><strong>{globalOverview.stats.users}</strong></article>
          <article><small>PARTICIPAÇÕES</small><strong>{globalOverview.stats.memberships}</strong></article>
          <article><small>COPOS ATUAIS</small><strong>{globalOverview.stats.cups}</strong></article>
          <article><small>REGISTROS</small><strong>{globalOverview.stats.logs}</strong></article>
        </section>
        <section className="global-panel global-create-party">
          <h2><PartyPopper/> CRIAR NOVA FESTA</h2>
          <form onSubmit={createGlobalParty}>
            <label htmlFor="global-party-name">Nome da nova festa</label>
            <div className="global-create-row">
              <input id="global-party-name" required minLength={3} maxLength={60} value={newPartyName} onChange={e => setNewPartyName(e.target.value)} placeholder="Ex.: Festa de Verão 2027" />
              <button className="global-create-button" disabled={busy || globalLoading}>{busy ? "CRIANDO..." : <><Plus/> CRIAR FESTA</>}</button>
            </div>
            <small>Um código exclusivo será gerado automaticamente. Você será incluído como administrador da festa.</small>
          </form>
          {createdPartyCode && <div className="created-party-code">
            <div><small>CÓDIGO EXCLUSIVO DA NOVA FESTA</small><strong>{createdPartyCode}</strong></div>
            <button type="button" onClick={copyCreatedPartyCode}>COPIAR CÓDIGO</button>
            <button type="button" className="dismiss-code" onClick={() => setCreatedPartyCode("")} aria-label="Fechar código">✕</button>
          </div>}
        </section>
        <label className="global-search"><Search/><input value={globalQuery} onChange={e => setGlobalQuery(e.target.value)} placeholder="Pesquisar festas ou usuários..." /></label>
        <section className="global-panel">
          <h2><PartyPopper/> GESTÃO DE FESTAS <small>{filteredParties.length} resultados</small></h2>
          {filteredParties.map(party => <article className="global-party-row" key={party.id}>
            <div className="global-party-main"><b>{party.name}</b><small>{party.member_count} participantes · {party.cups_total} copos · criada em {new Date(party.created_at).toLocaleDateString('pt-BR')}</small></div>
            <span className={'status-pill ' + party.status}>{party.status === 'active' ? 'ATIVA' : party.status === 'blocked' ? 'BLOQUEADA' : 'ENCERRADA'}</span>
            <div className="global-actions">
              <button disabled={globalLoading} onClick={() => void inspectAdminParty(party.id)}><Users/> {adminPartyDetail?.id === party.id ? 'Fechar detalhes' : 'Participantes'}</button>
              <button disabled={busy} onClick={() => void rotateGlobalPartyCode(party.id)}><RefreshCw/> Gerar novo código</button>
              {party.status === 'active' && <><button disabled={busy} onClick={() => changePartyStatus(party.id,'blocked')}><Lock/> Bloquear</button><button disabled={busy} onClick={() => changePartyStatus(party.id,'ended')}><Ban/> Encerrar</button></>}
              {party.status === 'blocked' && <><button disabled={busy} onClick={() => changePartyStatus(party.id,'active')}><Unlock/> Reativar</button><button disabled={busy} onClick={() => changePartyStatus(party.id,'ended')}><Ban/> Encerrar</button></>}
              {party.status === 'ended' && <small>Somente consulta</small>}
            </div>
          </article>)}
          {filteredParties.length === 0 && <p>Nenhuma festa encontrada.</p>}
          {rotatedPartyCode && <div className="created-party-code">
            <div><small>NOVO CÓDIGO DE ACESSO · {rotatedPartyCode.name.toUpperCase()}</small><strong>{rotatedPartyCode.code}</strong></div>
            <button type="button" onClick={copyRotatedPartyCode}>COPIAR CÓDIGO</button>
            <button type="button" className="dismiss-code" onClick={() => setRotatedPartyCode(null)} aria-label="Fechar código">✕</button>
          </div>}
        </section>
        {adminPartyDetail && <section className="global-panel global-party-detail">
          <h2><Users/> {adminPartyDetail.name} <small>{adminPartyDetail.members.length} participantes</small></h2>
          <div className="global-table-head global-member-head"><span>PARTICIPANTE</span><span>COPOS</span><span>PERFIL</span></div>
          {adminPartyDetail.members.map(member => <article className="global-member-row" key={member.id}>
            <b>{member.username}</b><strong>{member.cups_count}</strong><span>{member.is_admin ? 'ADMIN DA FESTA' : 'PARTICIPANTE'}</span>
          </article>)}
          {adminPartyDetail.members.length === 0 && <p>Esta festa ainda não possui participantes.</p>}
          <h3>Histórico recente da festa</h3>
          {adminPartyDetail.recent_activity.map(item => <article className="global-activity-row" key={item.id}>
            <div><b>{item.username}</b><small>{item.action} · {item.previous_count} → {item.new_count} copos</small></div>
            <time>{new Date(item.created_at).toLocaleString('pt-BR')}</time>
          </article>)}
          {adminPartyDetail.recent_activity.length === 0 && <p>Sem movimentações registradas.</p>}
        </section>}
        <section className="global-panel">
          <h2><Users/> USUÁRIOS <small>{filteredUsers.length} resultados</small></h2>
          <div className="global-table-head"><span>APELIDO</span><span>FESTAS</span><span>COPOS</span></div>
          {filteredUsers.map(item => <article className="global-user-row" key={item.user_id}>
            <div><b>{item.username}</b><small>{item.party_names.length ? item.party_names.join(' · ') : 'Ainda não participa de festas'}</small></div><span>{item.party_count}</span><strong>{item.cups_total}</strong>
          </article>)}
          {filteredUsers.length === 0 && <p>Nenhum usuário encontrado.</p>}
        </section>
        <section className="global-panel">
          <h2><Activity/> ATIVIDADE RECENTE <small>Últimos 30 registros</small></h2>
          {globalOverview.recent_activity.map(item => <article className="global-activity-row" key={item.id}>
            <div><b>{item.username}</b><small>{item.party_name} · {item.action}</small></div>
            <strong>{item.new_count} copos</strong><time>{new Date(item.created_at).toLocaleString('pt-BR')}</time>
          </article>)}
          {globalOverview.recent_activity.length === 0 && <p>Sem movimentações registradas.</p>}
        </section>
        <section className="global-panel">
          <h2><Shield/> AUDITORIA ADMINISTRATIVA</h2>
          {globalOverview.admin_actions.map(item => <article className="global-activity-row" key={item.id}>
            <div><b>{item.party_name}</b><small>{item.action}: {item.old_status} → {item.new_status}</small></div>
            <time>{new Date(item.created_at).toLocaleString('pt-BR')}</time>
          </article>)}
          {globalOverview.admin_actions.length === 0 && <p>Nenhuma ação administrativa registrada ainda.</p>}
        </section>
      </>}
      {toast && <aside role="alert">{toast}</aside>}
    </main>;
  }

  if (user && mode === 'reset') {
    return <main className="auth"><Waves/><small>SEGURANÇA DA CONTA</small><h1>NOVA<br/><b>SENHA</b></h1>
      <form onSubmit={auth}>
        <label>Nova senha</label><div className="pw"><input type={visible ? 'text' : 'password'} minLength={6} required value={pass} onChange={e => setPass(e.target.value)} /><button type="button" aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff/> : <Eye/>}</button></div>
        <label>Confirme a nova senha</label><input type={visible ? 'text' : 'password'} required value={confirm} onChange={e => setConfirm(e.target.value)} />
        <button className="gold" disabled={busy}>{busy ? 'SALVANDO...' : 'ATUALIZAR SENHA'}</button>
      </form>{toast && <aside role="alert">{toast}</aside>}
    </main>;
  }

  if (!user) return <main className="auth">
    <Waves/><small>BEACH PARTY • FRIENDS • LIVE</small>
    <h1>PARTY OF<br/><b>THE BEACH</b></h1>
    <form onSubmit={auth}>
      {mode === 'signup' && <>
        <label>Apelido único da conta</label><input required minLength={2} maxLength={24} value={nick} onChange={e => setNick(e.target.value)} />
        <label>Código exclusivo da festa</label><input required value={code} onChange={e => setCode(e.target.value)} />
      </>}
      {mode === 'login' && <><label>Apelido</label><input autoComplete="username" required minLength={2} maxLength={24} value={loginUsername} onChange={e => setLoginUsername(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} /></>}
      {(mode === 'signup' || mode === 'forgot') && <><label>E-mail</label><input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></>}
      {mode !== 'forgot' && <><label>Senha</label><div className="pw">
        <input type={visible ? 'text' : 'password'} minLength={6} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required value={pass} onChange={e => setPass(e.target.value)} />
        <button type="button" aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff/> : <Eye/>}</button>
      </div></>}
      {mode === 'signup' && <><label>Confirme a senha</label><input type={visible ? 'text' : 'password'} autoComplete="new-password" required value={confirm} onChange={e => setConfirm(e.target.value)} /></>}
      <button className="gold" disabled={busy}>{busy ? 'AGUARDE...' : mode === 'signup' ? 'CRIAR CONTA' : mode === 'forgot' ? 'ENVIAR RECUPERAÇÃO' : 'ENTRAR NA FESTA'}</button>
    </form>
    <nav>{mode === 'login' ? <><button onClick={() => setMode('signup')}>Criar conta</button><button onClick={() => setMode('forgot')}>Esqueci a senha</button></> : <button onClick={() => setMode('login')}>Voltar ao login</button>}</nav>
    {toast && <aside role="alert">{toast}</aside>}
  </main>;

  if (memberships.length === 0) return <main className="auth">
    <Waves/><small>QUASE LÁ • SUA PRIMEIRA FESTA</small>
    <h1>ENTRAR NA<br/><b>FESTA</b></h1>
    <p>Sua conta está pronta. Você entrará como <b>{accountUsername || 'seu apelido'}</b>. Informe o código exclusivo da festa para criar sua participação.</p>
    <form onSubmit={completePartyJoin}>
      <label>Código exclusivo da festa</label><input required value={code} onChange={e => setCode(e.target.value)} />
      <button className="gold" disabled={busy}>{busy ? 'CONECTANDO...' : 'ENTRAR NA FESTA'}</button>
    </form>
    {globalAdmin && <button className="global-admin global-admin-button picker-admin" onClick={openGlobalAdmin}><LayoutDashboard/> ABRIR CENTRAL GLOBAL</button>}
    <nav><button onClick={logout}>Sair da conta</button></nav>
    {toast && <aside role="alert">{toast}</aside>}
  </main>;

  if (!selectedPartyId || !me) return <main className="auth party-picker">
    <Waves/><small>SUAS FESTAS • PARTY OF THE BEACH</small>
    <h1>ESCOLHA SUA<br/><b>FESTA</b></h1>
    <p>Você participa de {memberships.length} festas. Selecione onde deseja entrar.</p>
    <section className="party-cards">
      {memberships.map(item => <button key={item.id} className="party-card" onClick={() => setSelectedPartyId(item.party_id)}>
        <span><PartyPopper/></span><strong>{item.parties?.name ?? 'Festa'}</strong>
        <small>{item.username} • 🥤 {item.cups_count} copos</small>
        <b>ENTRAR <ArrowLeft/></b>
      </button>)}
    </section>
    <button className="gold add-party" onClick={() => setJoiningParty(true)}><Plus/> ENTRAR EM OUTRA FESTA</button>
    {globalAdmin && <button className="global-admin global-admin-button picker-admin" onClick={openGlobalAdmin}><LayoutDashboard/> ABRIR CENTRAL GLOBAL</button>}
    <nav><button onClick={logout}>Sair da conta</button></nav>
    {joiningParty && <div className="overlay"><section><button className="close" onClick={() => setJoiningParty(false)}>✕</button><h3>ENTRAR EM OUTRA FESTA</h3><form onSubmit={completePartyJoin}><p>Você entrará como <b>{accountUsername}</b>.</p><label>Código exclusivo</label><input required value={code} onChange={e => setCode(e.target.value)}/><button className="gold" disabled={busy}>{busy ? 'CONECTANDO...' : 'ENTRAR'}</button></form></section></div>}
    {toast && <aside role="alert">{toast}</aside>}
  </main>;

  return <main className="app">
    <header><Waves/> PARTY <b>OF THE BEACH</b><span/>{globalAdmin && <button className="global-admin global-admin-button" onClick={openGlobalAdmin}><LayoutDashboard/> ADMIN GLOBAL</button>}
      {memberships.length > 1 && <select aria-label="Selecionar festa" value={selectedPartyId} onChange={e => setSelectedPartyId(e.target.value)}>{memberships.map(item => <option key={item.id} value={item.party_id}>{item.parties?.name ?? 'Festa'}</option>)}</select>}
      {me.is_admin && <button aria-label="Painel do administrador" onClick={() => setAdmin(!admin)}><Shield/> Admin</button>}
      <button aria-label="Sair" onClick={logout}><LogOut/></button>
    </header>
    <div className="party-toolbar"><span><PartyPopper/> {activePartyName}</span><button onClick={() => setJoiningParty(true)}><Plus/> OUTRA FESTA</button></div>
    <section className="profile-strip">
      <label className="avatar-picker">
        {players.find(player => player.user_id === user.id)?.avatar_url
          ? <img src={players.find(player => player.user_id === user.id)?.avatar_url ?? ''} alt="Sua foto de perfil" />
          : <span className="player-avatar avatar-fallback">{me.username.slice(0,1).toUpperCase()}</span>}
        <span>{avatarBusy ? 'ENVIANDO...' : 'ALTERAR FOTO'}</span>
        <input type="file" accept="image/*,.heic,.heif" onChange={uploadProfileAvatar} disabled={avatarBusy}/>
      </label>
      <div className="profile-progression">
        <b>{me.username}</b>
        <span>{players.find(player => player.user_id === user.id)?.global_cups ?? 0} copos acumulados em todas as festas</span>
        <strong>NÍVEL {cupLevel(players.find(player => player.user_id === user.id)?.global_cups ?? 0) || '0'} / 6</strong>
        <span>{nextCupMilestone(players.find(player => player.user_id === user.id)?.global_cups ?? 0) !== null
          ? 'FALTAM ' + (nextCupMilestone(players.find(player => player.user_id === user.id)?.global_cups ?? 0)! - (players.find(player => player.user_id === user.id)?.global_cups ?? 0)) + ' COPOS PARA A PRÓXIMA EVOLUÇÃO'
          : 'TODOS OS NÍVEIS CONQUISTADOS'}</span>
        {avatarMessage && <span className={avatarBusy ? 'avatar-feedback is-loading' : 'avatar-feedback'} role="status" aria-live="polite">{avatarMessage}</span>}
      </div>
    </section>
    <section className="cup-evolution" aria-label="Coleção de evolução dos copos">
      <div className="cup-evolution-heading">
        <div><small>CONQUISTAS GLOBAIS</small><h2>EVOLUÇÃO DOS COPOS</h2></div>
        <strong>{myGlobalCups} <span>/ 100</span></strong>
      </div>
      <div className="cup-evolution-progress" role="progressbar" aria-label="Progresso até a evolução máxima" aria-valuenow={Math.min(myGlobalCups, 100)} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: Math.min(myGlobalCups, 100) + '%' }} />
      </div>
      <div className="cup-evolution-grid">
        {[
          { level: 1, milestone: 1, name: 'G&T', image: 'level-1-gnt.webp', rarity: 'INICIAL' },
          { level: 2, milestone: 5, name: 'RED', image: 'level-2-red.webp', rarity: 'INCOMUM' },
          { level: 3, milestone: 15, name: 'GREEN', image: 'level-3-green.webp', rarity: 'RARA' },
          { level: 4, milestone: 30, name: 'BLACK', image: 'level-4-black.webp', rarity: 'ÉPICA' },
          { level: 5, milestone: 50, name: 'GOLD', image: 'level-5-gold.webp', rarity: 'LENDÁRIA' },
          { level: 6, milestone: 100, name: 'CRYSTAL', image: 'level-6-crystal.webp', rarity: 'MÍTICA' },
        ].map(item => {
          const unlocked = myGlobalCups >= item.milestone;
          const current = cupLevel(myGlobalCups) === item.level;
          return <article key={item.level} className={'cup-reward level-' + item.level + (unlocked ? ' unlocked' : ' locked') + (current ? ' current' : '')}>
            <div className="cup-reward-art"><img src={import.meta.env.BASE_URL + 'cup-assets/' + item.image} alt={unlocked ? 'Copo ' + item.name + ' desbloqueado' : 'Copo bloqueado: ' + item.name} loading="lazy"/>{!unlocked && <span className="cup-lock">🔒</span>}</div>
            <div className="cup-reward-meta"><b>LVL {item.level} · {item.name}</b><small>{item.rarity}</small><strong>{item.milestone} {item.milestone === 1 ? 'COPO' : 'COPOS'}</strong><em>{unlocked ? current ? 'NÍVEL ATUAL' : 'DESBLOQUEADO' : 'BLOQUEADO'}</em></div>
          </article>;
        })}
      </div>
      <p className="cup-evolution-note">{myGlobalCups >= 100 ? 'Coleção completa. Você alcançou a evolução máxima!' : 'Cada copo registrado aumenta seu progresso global, em qualquer festa.'}</p>
    </section>
    {me.parties?.status && me.parties.status !== 'active' && <div className="party-status-notice">{me.parties.status === 'blocked' ? 'Esta festa está temporariamente bloqueada. A contagem de copos está pausada.' : 'Esta festa foi encerrada. O histórico está disponível apenas para consulta.'}</div>}
    <section className="hero"><small>A NOITE É NOSSA</small><h1>PARTY OF<br/><b>THE BEACH</b></h1><p>✦ BEACH PARTY • LIVE RANKING ✦</p></section>
    <h2><Trophy/> PÓDIO DA NOITE <i>AO VIVO</i></h2>
    <section className="podium">{[sorted[1], sorted[0], sorted[2]].map((player, index) => {
      const position = [2, 1, 3][index];
      return <div className={'pod p' + position} key={position}>{player ? <><div className="medal">{position === 1 ? <Crown/> : <Trophy/>}</div><button className="podcard" onClick={() => me.is_admin && (setTarget(player), setAmount(String(player.cups_count)))}><span className="player-identity">{player.avatar_url ? <img className="player-avatar" src={player.avatar_url} alt="" /> : <span className="player-avatar avatar-fallback">{player.username.slice(0,1).toUpperCase()}</span>}<strong>{player.username}</strong></span><big><CupToken total={player.global_cups}/> {player.cups_count}</big><small>{position}º LUGAR · NÍVEL {cupLevel(player.global_cups) || '—'}</small></button></> : <div className="podcard">Aguardando jogador</div>}</div>;
    })}</section>
    <h2>RANKING GERAL <i>{players.length} JOGADORES</i></h2>
    <section className="list">{sorted.slice(3).map((player, index) => <button key={player.id} onClick={() => me.is_admin && (setTarget(player), setAmount(String(player.cups_count)))}><b>{index + 4}º</b>{player.avatar_url ? <img className="player-avatar list-avatar" src={player.avatar_url} alt="" /> : <span className="player-avatar list-avatar avatar-fallback">{player.username.slice(0,1).toUpperCase()}</span>}<span className="ranking-player-name">{player.username}<small>NÍVEL {cupLevel(player.global_cups) || '—'} · {player.global_cups} COPOS GLOBAIS</small></span><strong><CupToken total={player.global_cups}/> {player.cups_count}</strong></button>)}</section>
    {admin && me.is_admin && <section className="admin"><h3>PAINEL ADMINISTRADOR</h3><p>Selecione um jogador no pódio ou ranking para corrigir a contagem.</p><button onClick={() => setReset(true)}>Resetar ranking</button></section>}
    <section className="dock"><div><small>SUA CONTAGEM</small><b>{me.username}</b><small>{sorted.findIndex(player => player.id === me.id) + 1}º lugar · NÍVEL {cupLevel(players.find(player => player.user_id === user.id)?.global_cups ?? 0) || '0'}</small></div><strong><CupToken total={myGlobalCups}/> {me.cups_count}</strong><button disabled={cupBusy || busy || me.cups_count === 0 || me.parties?.status !== 'active'} onClick={() => cup(-1)} aria-label="Remover um copo"><Minus/></button><button className="add" disabled={cupBusy || busy || me.parties?.status !== 'active'} onClick={() => cup(1)}><Plus/> {cupBusy ? 'REGISTRANDO...' : 'ADICIONAR COPO'}</button></section>
    {toast && <aside role="alert">{toast}</aside>}
    {target && <div className="overlay"><section><button className="close" onClick={() => setTarget(null)}>✕</button><h3>{target.username}</h3><label>Nova contagem</label><input type="number" min="0" value={amount} onChange={e => setAmount(e.target.value)}/><button className="gold" disabled={busy} onClick={save}>SALVAR</button></section></div>}
    {reset && <div className="overlay"><section><h3>Resetar ranking?</h3><p>Todos os copos desta festa serão zerados e o reset ficará registrado.</p><button disabled={busy} onClick={async () => { setBusy(true); try { const { error } = await client.rpc('reset_party', { p_party_id: me.party_id }); if (error) throw error; await loadRoster(me.party_id); await refreshMemberships(me.id); msg('Ranking desta festa zerado.'); setReset(false); } catch (error) { msg(readableError(error)); } finally { setBusy(false); } }}>CONFIRMAR RESET</button><button onClick={() => setReset(false)}>Cancelar</button></section></div>}
    {joiningParty && <div className="overlay"><section><button className="close" onClick={() => setJoiningParty(false)}>✕</button><h3>ENTRAR EM OUTRA FESTA</h3><form onSubmit={completePartyJoin}><p>Você entrará como <b>{accountUsername}</b>.</p><label>Código exclusivo</label><input required value={code} onChange={e => setCode(e.target.value)}/><button className="gold" disabled={busy}>{busy ? 'CONECTANDO...' : 'ENTRAR'}</button></form></section></div>}
    <footer>🌴 FEITO PARA UMA NOITE INESQUECÍVEL</footer>
  </main>;
}
