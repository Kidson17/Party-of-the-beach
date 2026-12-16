import { useEffect, useMemo, useState, type FormEvent } from 'react';
import confetti from 'canvas-confetti';
import { Waves, Trophy, Crown, Plus, Minus, LogOut, Shield, Eye, EyeOff } from 'lucide-react';
import { supabase, supabaseConfigError } from './lib/supabase';

type Player = { id: string; username: string; cups_count: number; is_admin: boolean };
type AuthMode = 'login' | 'signup' | 'forgot' | 'reset';

function readableError(error: unknown): string {
  if (typeof error === 'string') {
    const value = error.trim();
    return value && value !== '{}' ? value : 'O Supabase retornou um erro sem descrição. Verifique a configuração de autenticação e os logs do projeto.';
  }

  if (error instanceof Error) {
    const message = error.message?.trim();
    if (message && message !== '{}' && message !== '[object Object]') return translateError(message);
  }

  if (error && typeof error === 'object') {
    const e = error as Record<string, unknown>;
    const candidates = [e.message, e.msg, e.error_description, e.details, e.hint];
    for (const candidate of candidates) {
      if (typeof candidate === 'string') {
        const value = candidate.trim();
        if (value && value !== '{}' && value !== '[object Object]') return translateError(value);
      }
    }

    const status = typeof e.status === 'number' ? e.status : undefined;
    const code = typeof e.code === 'string' ? e.code : undefined;
    const name = typeof e.name === 'string' ? e.name : undefined;
    const context = e.context && typeof e.context === 'object'
      ? e.context as Record<string, unknown>
      : undefined;
    const contextStatus = typeof context?.status === 'number' ? context.status : undefined;
    const diagnostic = [
      status || contextStatus ? 'HTTP ' + (status ?? contextStatus) : '',
      code ? 'código ' + code : '',
      name && name !== 'Error' ? name : '',
    ].filter(Boolean).join(' • ');
    if (diagnostic) return 'Falha na comunicação com o Supabase (' + diagnostic + '). Confira os logs de Authentication no painel Supabase.';
  }

  return 'O Supabase retornou uma resposta vazia ou inesperada. Abra os logs de Authentication no painel Supabase para identificar a causa.';
}

function translateError(message: string): string {
  const known: Record<string, string> = {
    'Invalid login credentials': 'E-mail ou senha incorretos.',
    'Email not confirmed': 'Confirme seu e-mail antes de entrar.',
    'User already registered': 'Este e-mail já possui cadastro. Faça login.',
    'Password should be at least 6 characters': 'A senha precisa ter pelo menos 6 caracteres.',
    'Failed to fetch': 'Não foi possível conectar ao Supabase. Verifique sua internet e tente novamente.',
  };
  return known[message] ?? message;
}

export default function App() {
  const [user, setUser] = useState<any>(null);
  const [globalAdmin, setGlobalAdmin] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [me, setMe] = useState<Player | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [nick, setNick] = useState('');
  const [code, setCode] = useState('');
  const [visible, setVisible] = useState(false);
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState<Player | null>(null);
  const [amount, setAmount] = useState('0');
  const [admin, setAdmin] = useState(false);
  const [reset, setReset] = useState(false);

  const sorted = useMemo(
    () => [...players].sort((a, b) => b.cups_count - a.cups_count || a.username.localeCompare(b.username)),
    [players],
  );

  function msg(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(''), 5000);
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
      return;
    }

    let active = true;
    supabase.rpc('is_platform_admin').then(({ data, error }) => {
      if (!active) return;
      if (error) {
        console.error('[Party of the Beach] Falha ao verificar administrador global:', error);
        setGlobalAdmin(false);
        return;
      }
      setGlobalAdmin(data === true);
    });

    return () => {
      active = false;
    };
  }, [user]);

  async function loadProfile() {
    if (!supabase || !user) return;
    setProfileLoading(true);
    try {
      const { data: profile, error: profileError } = await supabase
        .from('profiles').select('id,username,cups_count,is_admin').eq('id', user.id).maybeSingle();
      if (profileError) throw profileError;
      if (!profile) {
        setMe(null);
        setPlayers([]);
        return;
      }
      setMe(profile as Player);
      const { data, error } = await supabase
        .from('profiles').select('id,username,cups_count,is_admin').order('cups_count', { ascending: false });
      if (error) throw error;
      setPlayers((data ?? []) as Player[]);
    } catch (error) {
      msg(readableError(error));
    } finally {
      setProfileLoading(false);
    }
  }

  useEffect(() => {
    const client = supabase;
    if (!client || !user) {
      setMe(null);
      setPlayers([]);
      return;
    }
    let active = true;
    const load = async () => {
      if (!active) return;
      await loadProfile();
    };
    void load();
    const channel = client.channel('party-ranking')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => { void load(); })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR') msg('Não foi possível ativar a atualização ao vivo. Atualize a página.');
      });
    return () => {
      active = false;
      void client.removeChannel(channel);
    };
  }, [user]);

  async function completePartyJoin(event: FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    if (!user) return msg('Sua sessão expirou. Entre novamente.');
    if (nick.trim().length < 2) return msg('O apelido precisa ter pelo menos 2 caracteres.');
    if (!code.trim()) return msg('Informe o código exclusivo da festa.');
    setBusy(true);
    try {
      const { error } = await supabase.rpc('join_party', {
        p_code: code.trim(),
        p_username: nick.trim(),
      });
      if (error) throw error;
      await loadProfile();
      msg('Você entrou na festa! Boa diversão. 🏖️');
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
        console.info('[Party of the Beach] Iniciando cadastro no Supabase Auth.');
        if (pass !== confirm) throw new Error('As senhas não coincidem.');
        if (nick.trim().length < 2) throw new Error('O apelido precisa ter pelo menos 2 caracteres.');
        if (!code.trim()) throw new Error('Informe o código exclusivo da festa.');
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password: pass,
          options: {
            data: { username: nick.trim() },
            emailRedirectTo: new URL(import.meta.env.BASE_URL, window.location.origin).toString(),
          },
        });
        if (error) {
          console.error('[Party of the Beach] Erro no signUp:', error);
          throw error;
        }
        if (!data.user) throw new Error('O Supabase não retornou um usuário após o cadastro. Confira os logs de Authentication.');
        if (data.session) {
          const { error: joinError } = await supabase.rpc('join_party', {
            p_code: code.trim(), p_username: nick.trim(),
          });
          if (joinError) {
            console.error('[Party of the Beach] Conta criada, mas join_party falhou:', joinError);
            msg('Conta criada, mas não foi possível vinculá-la à festa: ' + readableError(joinError));
            return;
          }
          setUser(data.session.user);
          await loadProfile();
          msg('Conta criada! Bem-vindo à festa. 🏖️');
        } else {
          setMode('login');
          setPass('');
          setConfirm('');
          msg('Cadastro criado! Confirme o e-mail pelo link enviado. Depois, faça login para concluir sua entrada na festa.');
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
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(), password: pass,
        });
        if (error) throw error;
        setUser(data.user);
        msg('Login realizado.');
      }
    } catch (error) {
      msg(readableError(error));
    } finally {
      setBusy(false);
    }
  }

  async function cup(delta: number) {
    if (!supabase) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('change_cups', { p_delta: delta });
      if (error) throw error;
      await loadProfile();
      if (delta > 0) {
        confetti({ particleCount: 60, spread: 70, origin: { y: 0.75 }, colors: ['#f5c75e', '#5de5dc', '#fff'] });
        navigator.vibrate?.(50);
        msg('+1 copo na conta! 🍻');
      } else msg('Copo removido.');
    } catch (error) {
      msg(readableError(error));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!supabase || !target) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_set_cups', {
        p_target_user_id: target.id, p_new_count: Math.max(0, Number(amount) || 0),
      });
      if (error) throw error;
      setTarget(null);
      await loadProfile();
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
    else { setUser(null); setMe(null); setGlobalAdmin(false); setMode('login'); }
  }

  if (!supabase) return <main className="auth"><h1>PARTY OF <b>THE BEACH</b></h1><p>{supabaseConfigError}</p></main>;
  const client = supabase;

  if (!authReady || (user && profileLoading)) {
    return <main className="auth"><Waves/><h1>PARTY OF<br/><b>THE BEACH</b></h1><p>Conectando à festa...</p></main>;
  }

  if (user && mode === 'reset') {
    return <main className="auth"><Waves/><small>SEGURANÇA DA CONTA</small><h1>NOVA<br/><b>SENHA</b></h1>
      <form onSubmit={auth}>
        <label>Nova senha</label><div className="pw"><input type={visible ? 'text' : 'password'} minLength={6} required value={pass} onChange={e => setPass(e.target.value)} /><button type="button" onClick={() => setVisible(!visible)}>{visible ? <EyeOff/> : <Eye/>}</button></div>
        <label>Confirme a nova senha</label><input type={visible ? 'text' : 'password'} required value={confirm} onChange={e => setConfirm(e.target.value)} />
        <button className="gold" disabled={busy}>{busy ? 'SALVANDO...' : 'ATUALIZAR SENHA'}</button>
      </form>{toast && <aside role="alert">{toast}</aside>}
    </main>;
  }

  if (user && !me) {
    return <main className="auth">
      <Waves/><small>QUASE LÁ • ENTRE NA FESTA</small>
      <h1>VINCULAR<br/><b>À FESTA</b></h1>
      <p>Sua conta está autenticada, mas ainda não está vinculada a uma festa. Informe seu apelido e o código exclusivo para concluir o cadastro.</p>
      <form onSubmit={completePartyJoin}>
        <label>Apelido</label><input required minLength={2} value={nick} onChange={e => setNick(e.target.value)} />
        <label>Código exclusivo da festa</label><input required value={code} onChange={e => setCode(e.target.value)} />
        <button className="gold" disabled={busy}>{busy ? 'CONECTANDO...' : 'ENTRAR NA FESTA'}</button>
      </form>
      <nav><button onClick={logout}>Sair da conta</button></nav>
      {toast && <aside role="alert">{toast}</aside>}
    </main>;
  }

  if (!user) return <main className="auth">
    <Waves/><small>BEACH PARTY • FRIENDS • LIVE</small>
    <h1>PARTY OF<br/><b>THE BEACH</b></h1>
    <form onSubmit={auth}>
      {mode === 'signup' && <>
        <label>Apelido</label><input required minLength={2} value={nick} onChange={e => setNick(e.target.value)} />
        <label>Código exclusivo da festa</label><input required value={code} onChange={e => setCode(e.target.value)} />
      </>}
      <label>E-mail</label><input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} />
      {mode !== 'forgot' && <><label>Senha</label><div className="pw">
        <input type={visible ? 'text' : 'password'} minLength={6} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required value={pass} onChange={e => setPass(e.target.value)} />
        <button type="button" aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff/> : <Eye/>}</button>
      </div></>}
      {['signup', 'reset'].includes(mode) && <><label>Confirme a senha</label><input type={visible ? 'text' : 'password'} autoComplete="new-password" required value={confirm} onChange={e => setConfirm(e.target.value)} /></>}
      <button className="gold" disabled={busy}>{busy ? 'AGUARDE...' : mode === 'signup' ? 'CRIAR CONTA' : mode === 'forgot' ? 'ENVIAR RECUPERAÇÃO' : mode === 'reset' ? 'SALVAR SENHA' : 'ENTRAR NA FESTA'}</button>
    </form>
    <nav>{mode === 'login' ? <><button onClick={() => setMode('signup')}>Criar conta</button><button onClick={() => setMode('forgot')}>Esqueci a senha</button></> : <button onClick={() => setMode('login')}>Voltar ao login</button>}</nav>
    {toast && <aside role="alert">{toast}</aside>}
  </main>;

  if (!me) return <main className="auth"><Waves/><p>Carregando seu perfil...</p>{toast && <aside role="alert">{toast}</aside>}</main>;

  return <main className="app">
    <header><Waves/> PARTY <b>OF THE BEACH</b><span/>{globalAdmin && <small className="global-admin">ADMIN GLOBAL</small>}{me.is_admin && <button onClick={() => setAdmin(!admin)}><Shield/> Admin</button>}<button onClick={logout}><LogOut/></button></header>
    <section className="hero"><small>A NOITE É NOSSA</small><h1>PARTY OF<br/><b>THE BEACH</b></h1><p>✦ BEACH PARTY • LIVE RANKING ✦</p></section>
    <h2><Trophy/> PÓDIO DA NOITE <i>AO VIVO</i></h2>
    <section className="podium">{[sorted[1], sorted[0], sorted[2]].map((player, index) => {
      const position = [2, 1, 3][index];
      return <div className={'pod p' + position} key={position}>{player ? <><div className="medal">{position === 1 ? <Crown/> : <Trophy/>}</div><button className="podcard" onClick={() => me.is_admin && (setTarget(player), setAmount(String(player.cups_count)))}><strong>{player.username}</strong><big>🥤 {player.cups_count}</big><small>{position}º LUGAR</small></button></> : <div className="podcard">Aguardando jogador</div>}</div>;
    })}</section>
    <h2>RANKING GERAL <i>{players.length} JOGADORES</i></h2>
    <section className="list">{sorted.slice(3).map((player, index) => <button key={player.id} onClick={() => me.is_admin && (setTarget(player), setAmount(String(player.cups_count)))}><b>{index + 4}º</b>{player.username}<strong>🥤 {player.cups_count}</strong></button>)}</section>
    {admin && me.is_admin && <section className="admin"><h3>PAINEL ADMINISTRADOR</h3><p>Selecione um jogador no pódio ou ranking para corrigir a contagem.</p><button onClick={() => setReset(true)}>Resetar ranking</button></section>}
    <section className="dock"><div><small>SUA CONTAGEM</small><b>{me.username}</b><small>{sorted.findIndex(player => player.id === me.id) + 1}º lugar</small></div><strong>🥤 {me.cups_count}</strong><button disabled={busy || me.cups_count === 0} onClick={() => cup(-1)}><Minus/></button><button className="add" disabled={busy} onClick={() => cup(1)}><Plus/> ADICIONAR COPO</button></section>
    {toast && <aside role="alert">{toast}</aside>}
    {target && <div className="overlay"><section><button onClick={() => setTarget(null)}>✕</button><h3>{target.username}</h3><label>Nova contagem</label><input type="number" min="0" value={amount} onChange={e => setAmount(e.target.value)}/><button className="gold" disabled={busy} onClick={save}>SALVAR</button></section></div>}
    {reset && <div className="overlay"><section><h3>Resetar ranking?</h3><p>Todos os copos serão zerados e o reset ficará registrado.</p><button disabled={busy} onClick={async () => { setBusy(true); try { const { error } = await client.rpc('reset_party'); if (error) throw error; await loadProfile(); msg('Ranking zerado.'); setReset(false); } catch (error) { msg(readableError(error)); } finally { setBusy(false); } }}>CONFIRMAR RESET</button><button onClick={() => setReset(false)}>Cancelar</button></section></div>}
    <footer>🌴 FEITO PARA UMA NOITE INESQUECÍVEL</footer>
  </main>;
}
