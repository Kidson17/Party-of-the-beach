import { useEffect, useMemo, useState, type FormEvent } from 'react';
import confetti from 'canvas-confetti';
import { Waves, Trophy, Crown, Plus, Minus, LogOut, Shield, Eye, EyeOff, Users, ArrowLeft, PartyPopper } from 'lucide-react';
import { supabase, supabaseConfigError } from './lib/supabase';

type Player = {
  id: string;
  user_id: string;
  party_id: string;
  username: string;
  cups_count: number;
  is_admin: boolean;
};
type PartyMembership = Player & {
  joined_at: string;
  parties: { name: string } | null;
};
type AuthMode = 'login' | 'signup' | 'forgot' | 'reset';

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
    'Password should be at least 6 characters': 'A senha precisa ter pelo menos 6 caracteres.',
    'Failed to fetch': 'Não foi possível conectar ao Supabase. Verifique sua internet.',
    'As senhas não coincidem.': 'As senhas não coincidem.',
  };
  return known[message] ?? message;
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
  const [joiningParty, setJoiningParty] = useState(false);

  const me = memberships.find(item => item.party_id === selectedPartyId) ?? null;
  const activePartyName = me?.parties?.name ?? 'Minha festa';
  const sorted = useMemo(
    () => [...players].sort((a, b) => b.cups_count - a.cups_count || a.username.localeCompare(b.username)),
    [players],
  );

  function msg(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(''), 5000);
  }

  async function refreshMemberships(preferredMemberId?: string) {
    if (!supabase) return [];
    const { data, error } = await supabase
      .from('party_members')
      .select('id,party_id,user_id,username,cups_count,is_admin,joined_at,parties(name)')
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
    const { data, error } = await supabase
      .from('party_members')
      .select('id,user_id,party_id,username,cups_count,is_admin')
      .eq('party_id', partyId)
      .order('cups_count', { ascending: false });
    if (error) throw error;
    setPlayers((data ?? []) as Player[]);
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
      supabase.from('party_members')
        .select('id,party_id,user_id,username,cups_count,is_admin,joined_at,parties(name)')
        .order('joined_at', { ascending: false }),
    ]).then(([adminResult, membershipResult]) => {
      if (!active) return;
      if (adminResult.error) {
        console.error('[Party of the Beach] Falha ao verificar administrador global:', adminResult.error);
        setGlobalAdmin(false);
      } else {
        setGlobalAdmin(adminResult.data === true);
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
      }, () => { void refresh(); })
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
    if (nick.trim().length < 2 || nick.trim().length > 24) return msg('O apelido precisa ter entre 2 e 24 caracteres.');
    if (!code.trim()) return msg('Informe o código exclusivo da festa.');
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('join_party', {
        p_code: code.trim(), p_username: nick.trim(),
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
          await refreshMemberships(memberId as string);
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
    if (!supabase || !me) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('change_cups', {
        p_party_id: me.party_id, p_delta: delta,
      });
      if (error) throw error;
      await refreshMemberships(me.id);
      await loadRoster(me.party_id);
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
      setMode('login');
    }
  }

  if (!supabase) return <main className="auth"><h1>PARTY OF <b>THE BEACH</b></h1><p>{supabaseConfigError}</p></main>;
  const client = supabase;
  if (!authReady || (user && profileLoading)) {
    return <main className="auth"><Waves/><h1>PARTY OF<br/><b>THE BEACH</b></h1><p>Conectando à festa...</p></main>;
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
        <label>Apelido</label><input required minLength={2} maxLength={24} value={nick} onChange={e => setNick(e.target.value)} />
        <label>Código exclusivo da festa</label><input required value={code} onChange={e => setCode(e.target.value)} />
      </>}
      <label>E-mail</label><input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} />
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
    <p>Sua conta está pronta. Informe o apelido e o código exclusivo da festa para criar sua participação.</p>
    <form onSubmit={completePartyJoin}>
      <label>Apelido</label><input required minLength={2} maxLength={24} value={nick} onChange={e => setNick(e.target.value)} />
      <label>Código exclusivo da festa</label><input required value={code} onChange={e => setCode(e.target.value)} />
      <button className="gold" disabled={busy}>{busy ? 'CONECTANDO...' : 'ENTRAR NA FESTA'}</button>
    </form>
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
    {globalAdmin && <small className="global-admin picker-admin">ADMIN GLOBAL</small>}
    <nav><button onClick={logout}>Sair da conta</button></nav>
    {joiningParty && <div className="overlay"><section><button className="close" onClick={() => setJoiningParty(false)}>✕</button><h3>ENTRAR EM OUTRA FESTA</h3><form onSubmit={completePartyJoin}><label>Apelido nesta festa</label><input required minLength={2} maxLength={24} value={nick} onChange={e => setNick(e.target.value)}/><label>Código exclusivo</label><input required value={code} onChange={e => setCode(e.target.value)}/><button className="gold" disabled={busy}>{busy ? 'CONECTANDO...' : 'ENTRAR'}</button></form></section></div>}
    {toast && <aside role="alert">{toast}</aside>}
  </main>;

  return <main className="app">
    <header><Waves/> PARTY <b>OF THE BEACH</b><span/>{globalAdmin && <small className="global-admin">ADMIN GLOBAL</small>}
      {memberships.length > 1 && <select aria-label="Selecionar festa" value={selectedPartyId} onChange={e => setSelectedPartyId(e.target.value)}>{memberships.map(item => <option key={item.id} value={item.party_id}>{item.parties?.name ?? 'Festa'}</option>)}</select>}
      {me.is_admin && <button aria-label="Painel do administrador" onClick={() => setAdmin(!admin)}><Shield/> Admin</button>}
      <button aria-label="Sair" onClick={logout}><LogOut/></button>
    </header>
    <div className="party-toolbar"><span><PartyPopper/> {activePartyName}</span><button onClick={() => setJoiningParty(true)}><Plus/> OUTRA FESTA</button></div>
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
    {target && <div className="overlay"><section><button className="close" onClick={() => setTarget(null)}>✕</button><h3>{target.username}</h3><label>Nova contagem</label><input type="number" min="0" value={amount} onChange={e => setAmount(e.target.value)}/><button className="gold" disabled={busy} onClick={save}>SALVAR</button></section></div>}
    {reset && <div className="overlay"><section><h3>Resetar ranking?</h3><p>Todos os copos desta festa serão zerados e o reset ficará registrado.</p><button disabled={busy} onClick={async () => { setBusy(true); try { const { error } = await client.rpc('reset_party', { p_party_id: me.party_id }); if (error) throw error; await loadRoster(me.party_id); await refreshMemberships(me.id); msg('Ranking desta festa zerado.'); setReset(false); } catch (error) { msg(readableError(error)); } finally { setBusy(false); } }}>CONFIRMAR RESET</button><button onClick={() => setReset(false)}>Cancelar</button></section></div>}
    {joiningParty && <div className="overlay"><section><button className="close" onClick={() => setJoiningParty(false)}>✕</button><h3>ENTRAR EM OUTRA FESTA</h3><form onSubmit={completePartyJoin}><label>Apelido nesta festa</label><input required minLength={2} maxLength={24} value={nick} onChange={e => setNick(e.target.value)}/><label>Código exclusivo</label><input required value={code} onChange={e => setCode(e.target.value)}/><button className="gold" disabled={busy}>{busy ? 'CONECTANDO...' : 'ENTRAR'}</button></form></section></div>}
    <footer>🌴 FEITO PARA UMA NOITE INESQUECÍVEL</footer>
  </main>;
}
