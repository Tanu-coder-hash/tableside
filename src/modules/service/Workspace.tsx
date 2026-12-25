'use client';
import { useState, useEffect, useCallback, useRef, type FormEvent } from 'react';
import Link from 'next/link';
import {
  ChefHat,
  QrCode,
  Volume2,
  VolumeX,
  Eye,
  EyeOff,
  Utensils,
  LayoutGrid,
  LogOut,
  RefreshCw,
  ConciergeBell,
  ArrowRight,
} from 'lucide-react';
import {
  staffClient,
  loadBoard,
  type Profile,
  type Board,
  type Client,
  type Screen,
  type Action,
} from './api';
import Tables from './Tables';
import Floor from './Floor';
import Kitchen from '@/modules/kitchen/Kitchen';
import Menu from './Menu';
import './workspace.css';

const pages = [
  { id: 'staff', title: 'Floor', Icon: LayoutGrid, role: 'waiter' },
  { id: 'kitchen', title: 'Kitchen', Icon: ChefHat, role: 'kitchen' },
  { id: 'tables', title: 'QR codes', Icon: QrCode, role: 'admin' },
  { id: 'admin', title: 'Menu', Icon: Utensils, role: 'admin' },
];
let client: Client | null = null;
function Brand() {
  return (
    <div className="brand">
      <span>
        <ConciergeBell size={24} />
      </span>
      TableSide
    </div>
  );
}
function message(error: unknown) {
  return error && typeof error === 'object' && 'message' in error
    ? String(error.message)
    : 'Connection failed. Try again.';
}

export default function Workspace({ screen }: { screen: Screen }) {
  const [db, setDb] = useState<Client | null>(null);
  const [user, setUser] = useState<string | null | undefined>();
  const [issue, setIssue] = useState('');
  useEffect(() => {
    try {
      const conn = (client ??= staffClient());
      if (!conn)
        throw Error('Add the two public Supabase settings to .env.local and restart the server.');
      const { data } = conn.auth.onAuthStateChange((_, s) => {
        setDb(conn);
        setUser(s?.user.id ?? null);
      });
      return () => data.subscription.unsubscribe();
    } catch (e) {
      queueMicrotask(() => setIssue(message(e)));
    }
  }, []);
  return (
    <main className="ts-work">
      {db && user ? (
        <Console key={user} db={db} user={user} screen={screen} />
      ) : (
        <div className="sign-wrap">
          <section className="sign">
            <Brand />
            <div className="kicker">Restaurant operations</div>
            <h1>Staff sign in</h1>
            {issue ? (
              <p role="alert">{issue}</p>
            ) : db && user === null ? (
              <Login db={db} />
            ) : (
              <p>Checking session…</p>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

function Login({ db }: { db: Client }) {
  const [show, setShow] = useState(false);
  const [waiting, setWaiting] = useState(false),
    [error, setError] = useState('');
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setWaiting(true);
    setError('');
    try {
      const result = await db.auth.signInWithPassword({
        email: String(f.get('email')).trim(),
        password: String(f.get('password')),
      });
      if (result.error) throw result.error;
    } catch (e) {
      setError(message(e));
    } finally {
      setWaiting(false);
    }
  }
  return (
    <form onSubmit={login} className="stack">
      <label>
        Work email
        <input
          type="email"
          autoComplete="username"
          name="email"
          placeholder="name@restaurant.com"
          required
        />
      </label>
      <label>
        Password
        <div className="entry">
          <input
            type={show ? 'text' : 'password'}
            autoComplete="current-password"
            name="password"
            required
          />
          <button
            type="button"
            className="icon"
            aria-label={show ? 'Hide password' : 'Show password'}
            onClick={() => setShow(!show)}
          >
            {show ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </div>
      </label>
      {error && <p role="alert">{error}</p>}
      <button disabled={waiting}>
        {waiting ? 'Signing in…' : 'Sign in'}
        <ArrowRight size={17} />
      </button>
      <Link className="back-link" href="/">
        Back to dining
      </Link>
    </form>
  );
}

function Console({ db, user, screen }: { db: Client; user: string; screen: Screen }) {
  const [data, setData] = useState<{ profile: Profile; board: Board } | null>(null);
  const [issue, setIssue] = useState(''),
    [error, setError] = useState('');
  const [live, setLive] = useState(false),
    [busy, setBusy] = useState(false);
  const locked = useRef(false),
    reload = useRef(() => {});
  const id = data?.profile.restaurant_id;
  const [sound, setSound] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const seen = useRef<Set<string> | null>(null);
  function chime() {
    const ctx = audio.current;
    if (!ctx) return;
    for (const [i, hz] of [660, 880].entries()) {
      const o = ctx.createOscillator(),
        gain = ctx.createGain(),
        t = ctx.currentTime + i * 0.14;
      o.frequency.value = hz;
      o.connect(gain);
      gain.connect(ctx.destination);
      gain.gain.setValueAtTime(0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.46);
      o.start(t);
      o.stop(t + 0.5);
    }
  }
  useEffect(() => {
    if (!data) return;
    const next =
      screen === 'kitchen'
        ? data.board.orders.filter((o) => o.status === 'placed').map((o) => o.id)
        : [
            ...data.board.calls.map((c) => c.id),
            ...data.board.orders.filter((o) => o.status === 'ready').map((o) => o.id),
          ];
    if (sound && seen.current && next.some((id) => !seen.current?.has(id))) chime();
    seen.current = new Set(next);
  }, [data, sound, screen]);
  useEffect(
    () => () => {
      void audio.current?.close();
    },
    [],
  );
  useEffect(() => {
    if (!id || (screen !== 'staff' && screen !== 'admin')) return;
    const deliver = async () => {
      const { data } = await db.auth.getSession();
      if (data.session)
        await fetch('/api/bills', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + data.session.access_token },
        });
    };
    const pending = setTimeout(() => void deliver().catch(() => {}), 400);
    const timer = setInterval(() => {
      void deliver().catch(() => {});
    }, 60000);
    return () => {
      clearTimeout(pending);
      clearInterval(timer);
    };
  }, [id, screen, db, data?.board.calls.length, data?.board.orders.length]);
  useEffect(() => {
    let active = true,
      running = false,
      pending = false;
    async function refresh() {
      if (running) {
        pending = true;
        return;
      }
      running = true;
      try {
        const { data: profile } = await db
          .from('staff')
          .select('*,restaurants(name)')
          .eq('user_id', user)
          .maybeSingle()
          .throwOnError();
        if (!active) return;
        if (!profile) {
          setData(null);
          setIssue(
            'This account has no staff role. Ask the restaurant administrator to assign one.',
          );
          return;
        }
        const board = await loadBoard(db, profile.restaurant_id);
        if (active) {
          setData({ board, profile });
          setIssue('');
        }
      } catch (e) {
        if (active) setIssue(message(e));
      } finally {
        running = false;
        if (active && pending) {
          pending = false;
          void refresh();
        }
      }
    }
    reload.current = refresh;
    void refresh();
    const timer = setInterval(refresh, 15000);
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [db, user]);
  useEffect(() => {
    if (!id) return;
    const channel = db.channel('ops-' + id);
    let update: ReturnType<typeof setTimeout>;
    for (const table of [
      'orders',
      'order_items',
      'table_sessions',
      'waiter_calls',
      'payments',
      'stations',
      'menu_items',
      'tables',
    ]) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table, filter: 'restaurant_id=eq.' + id },
        () => {
          clearTimeout(update);
          update = setTimeout(() => reload.current(), 150);
        },
      );
    }
    channel.on('system', {}, (payload) => {
      if (payload.extension === 'postgres_changes') {
        setLive(payload.status === 'ok');
        if (payload.status === 'ok') reload.current();
      }
    });
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') reload.current();
      else setLive(false);
    });
    return () => {
      clearTimeout(update);
      void db.removeChannel(channel);
    };
  }, [db, id]);
  const run: Action = useCallback(async (op) => {
    if (locked.current) return false;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      await op();
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
      reload.current();
    }
  }, []);
  const links = pages.filter(
    (p) => data?.profile.role === 'admin' || data?.profile.role === p.role,
  );
  const profile = data?.profile;
  return (
    <>
      <header className="mast">
        <div className="bar">
          <Brand />
          <nav>
            {links.map(({ id, title, Icon }) => (
              <Link
                key={id}
                href={id === 'tables' ? '/admin/tables' : '/' + id}
                aria-current={screen === id ? 'page' : undefined}
              >
                <Icon size={17} />
                {title}
              </Link>
            ))}
          </nav>
          <div className="account">
            {profile && (
              <div>
                <strong>{profile.display_name}</strong>
                <small>{profile.role}</small>
              </div>
            )}
            <button
              className="icon"
              title="Sign out"
              aria-label="Sign out"
              onClick={async () => {
                const { error } = await db.auth.signOut({ scope: 'local' });
                if (error) setError(error.message);
              }}
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </header>
      <div className="body">
        <div className="line">
          <div className="kicker">{profile?.restaurants?.name ?? 'Staff workspace'}</div>
          <div className="sync">
            {['staff', 'kitchen'].includes(screen) && (
              <button
                className="plain"
                aria-pressed={sound}
                onClick={() => {
                  if (!sound) {
                    audio.current ??= new AudioContext();
                    void audio.current.resume();
                    chime();
                  }
                  setSound(!sound);
                }}
              >
                {sound ? <Volume2 size={16} /> : <VolumeX size={16} />}Sound {sound ? 'on' : 'off'}
              </button>
            )}
            <i className={live && !issue ? 'online' : ''} />
            {issue ? 'Sync paused' : live ? 'Live' : '15s refresh'}
            <button
              className="icon"
              title="Refresh"
              aria-label="Refresh"
              onClick={() => reload.current()}
            >
              <RefreshCw size={15} />
            </button>
          </div>
        </div>
        {(error || issue) && (
          <aside role="alert">
            {issue || error}
            <button
              className="plain"
              onClick={() => {
                setError('');
                reload.current();
              }}
            >
              Refresh
            </button>
          </aside>
        )}
        {!data ? (
          !issue && <p>Loading restaurant…</p>
        ) : !links.some((p) => p.id === screen) ? (
          <div className="panel">
            <h2>Access limited</h2>
            <p>
              Your role has access to <Link href={'/' + links[0].id}>{links[0].title} →</Link>
            </p>
          </div>
        ) : (
          <fieldset disabled={busy || !!issue} aria-busy={busy}>
            {screen === 'staff' ? (
              <Floor {...data} db={db} run={run} />
            ) : screen === 'kitchen' ? (
              <Kitchen {...data} db={db} run={run} />
            ) : screen === 'tables' ? (
              <Tables {...data} db={db} run={run} />
            ) : (
              <Menu {...data} db={db} run={run} />
            )}
          </fieldset>
        )}
      </div>
    </>
  );
}
