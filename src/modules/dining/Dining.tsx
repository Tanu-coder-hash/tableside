'use client';
import { useState, useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { v4 } from 'uuid';
import {
  Heart,
  BellRing,
  ShoppingBag,
  ArrowDown,
  ArrowRight,
  Check,
  Clock3,
  Search,
  ArrowUpDown,
  Plus,
  Minus,
  X,
  Flame,
  Grid2X2,
  Coffee,
  Soup,
  CookingPot,
  Salad,
  GlassWater,
  IceCreamBowl,
  Wheat,
  Star,
  ConciergeBell,
  ListOrdered,
  Utensils,
  ChevronLeft,
  ChevronRight,
  Printer,
  LoaderCircle,
  Banknote,
  CreditCard,
  QrCode,
  Smartphone,
  BookOpen,
} from 'lucide-react';
import { createClient } from '@/shared/supabase/client';
import { ticketNumber, money } from '@/modules/service/api';
import { demo, errorMessage, useTable, type Dish } from './useTable';
import { Tracker } from './Tracker';
import Feedback from './Feedback';
import Photo from './Photo';
import TableCoin from './TableCoin';
import { payOnline } from './payment';
import './dining.css';

type Panel = '' | 'details' | 'cart' | 'orders' | 'bill' | 'review' | 'waiter';
const icons: Record<string, typeof Coffee> = {
  'All dishes': Grid2X2,
  'North Indian': CookingPot,
  'South Indian': Soup,
  Breakfast: Coffee,
  Meals: Utensils,
  Starters: Salad,
  Breads: Wheat,
  Drinks: GlassWater,
  Desserts: IceCreamBowl,
  Mains: CookingPot,
  'Guest favourites': Star,
};
const methods = [
  ['cash', 'Cash', Banknote],
  ['upi', 'UPI later', QrCode],
  ['card', 'Card later', CreditCard],
  ['razorpay', 'UPI / Card now', Smartphone],
] as const;
const deliveryLabels: Record<string, string> = {
  waiting: 'Bill scheduled after service',
  queued: 'Bill queued',
  sending: 'Sending bill…',
  submitted: 'Bill sent to provider',
  retry: 'Delivery retry scheduled',
  failed: 'Delivery failed. Use the bill here or ask staff.',
};
type Bag = Record<string, number>;
function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, val: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {}
}

function CategoryStrip({ children }: { children: ReactNode }) {
  const size = Array.isArray(children) ? children.length : 1;
  const strip = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = strip.current!;
    const check = () =>
      setEdges({
        left: el.scrollLeft > 2,
        right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2,
      });
    const observer = new ResizeObserver(check);
    observer.observe(el);
    for (const child of el.children) observer.observe(child);
    el.addEventListener('scroll', check);
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', check);
    };
  }, [size]);
  function move(n: number) {
    const el = strip.current!;
    el.scrollBy({ left: n * el.clientWidth * 0.72, behavior: 'smooth' });
  }
  return (
    <div className="strip">
      <div className="categories" ref={strip}>
        {children}
      </div>
      {edges.left && (
        <button
          aria-label="Previous categories"
          className="strip-move previous"
          onClick={() => move(-1)}
        >
          <ChevronLeft size={19} />
        </button>
      )}
      {edges.right && (
        <button aria-label="More categories" className="strip-move next" onClick={() => move(1)}>
          <ChevronRight size={19} />
        </button>
      )}
    </div>
  );
}
function Sheet({
  children,
  title,
  close,
}: {
  children: ReactNode;
  title: string;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="sheet"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
      aria-label={title}
    >
      <div className="sheet-content">
        <header className="row">
          <h2>{title}</h2>
          <button aria-label="Close" className="circle" onClick={close}>
            <X size={20} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
function Amount({
  qty,
  change,
  name,
}: {
  qty: number;
  change: (delta: number) => void;
  name: string;
}) {
  return qty ? (
    <div className="counter">
      <button aria-label={'Remove one ' + name} onClick={() => change(-1)}>
        <Minus size={16} />
      </button>
      {qty}
      <button aria-label={'Add one ' + name} onClick={() => change(1)}>
        <Plus size={16} />
      </button>
    </div>
  ) : (
    <button className="add" aria-label={'Add ' + name} onClick={() => change(1)}>
      Add <Plus size={17} />
    </button>
  );
}
function Diet({ veg }: { veg: boolean | null }) {
  return veg === null ? null : (
    <span
      role="img"
      aria-label={veg ? 'Vegetarian' : 'Non-vegetarian'}
      className={veg ? 'diet veg' : 'diet'}
    />
  );
}
export default function Dining({ token, initial = '' }: { token: string; initial?: Panel }) {
  const { menu, eta, orders, visit, error, refresh, closed, services } = useTable(token);
  const [panel, open] = useState<Panel>(initial);
  const [dishId, selectDish] = useState(''),
    [onlySaved, setOnlySaved] = useState(false);
  const [category, setCategory] = useState('All dishes'),
    [region, setRegion] = useState(''),
    [veg, setVeg] = useState(false);
  const [query, setQuery] = useState(''),
    [sort, setSort] = useState('featured');
  const [bag, setBag] = useState<Bag>({}),
    [hearts, setHearts] = useState<string[]>([]);
  const [notice, notify] = useState(''),
    [issue, setIssue] = useState(''),
    [busy, setBusy] = useState(false);
  const [followup, setFollowup] = useState(false);
  const [name, setName] = useState(''),
    [note, setNote] = useState(''),
    [method, setMethod] = useState('cash'),
    [channel, setChannel] = useState('screen'),
    [contact, setContact] = useState('');
  const [now, setNow] = useState(0);
  const [split, setSplit] = useState('equal'),
    [guests, setGuests] = useState(1),
    [tip, setTip] = useState(0),
    [picked, setPicked] = useState<string[]>([]);
  const ticketKey = useRef(''),
    menuRef = useRef<HTMLElement>(null);
  const bagKey = 'bag.' + (visit ? visit.session_id + '.' + visit.userId : token),
    savedKey = 'likes.' + (visit?.restaurant_id ?? 'demo');
  const table = visit?.label ?? '',
    hotel = visit?.name ?? '';
  const featured = hotel.lastIndexOf(' ');
  const chosen = menu.find((m) => m.id === dishId);
  const categories = [
    'All dishes',
    'North Indian',
    'South Indian',
    'Breakfast',
    'Meals',
    'Starters',
    'Mains',
    'Breads',
    'Drinks',
    'Desserts',
    'Guest favourites',
    ...new Set(menu.map((m) => m.category).filter((c) => !icons[c])),
  ];
  const lines = menu.filter((m) => bag[m.id] > 0);
  const count = lines.reduce((v, m) => v + bag[m.id], 0);
  const total = lines.reduce((v, m) => v + m.price_paise * bag[m.id], 0);
  const wait = (m: Dish) => eta[m.id] ?? Math.ceil(m.prep_minutes ?? 10);
  const longest = Math.max(
    0,
    ...lines.map((m) => wait(m) + Math.ceil((bag[m.id] - 1) * (m.prep_minutes ?? 10))),
  );
  const active = orders.filter((o) => !['cancelled', 'awaiting_payment'].includes(o.status));
  const unpaid = active.filter((o) => !o.paid_online);
  const due = unpaid.reduce((sum, o) => sum + o.total_paise, 0);
  const billItems = unpaid.flatMap((o) => o.order_items);
  const share =
    split === 'equal'
      ? Math.round(due / guests)
      : billItems.reduce(
          (n, i) => n + (picked.includes(i.id) ? i.quantity * i.unit_price_paise : 0),
          0,
        );
  const shown = menu
    .filter(
      (m) =>
        m.is_available &&
        m.stock !== 0 &&
        (!onlySaved || hearts.includes(m.id)) &&
        (!veg || m.vegetarian) &&
        (!region || m.cuisine === region) &&
        (category === 'All dishes' ||
          (category === 'Guest favourites' ? m.popular : m.category === category)) &&
        (m.name + ' ' + m.description + ' ' + m.cuisine + ' ' + m.category)
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) =>
      sort === 'low'
        ? a.price_paise - b.price_paise
        : sort === 'high'
          ? b.price_paise - a.price_paise
          : sort === 'time'
            ? wait(a) - wait(b)
            : 0,
    );
  useEffect(() => {
    const t = setTimeout(() => {
      setBag(read(bagKey, {}));
      setHearts(read(savedKey, []));
      setName(read(bagKey + '.name', ''));
      setNow(Date.now());
    }, 0);
    return () => clearTimeout(t);
  }, [bagKey, savedKey]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 10000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => notify(''), 3400);
    return () => clearTimeout(t);
  }, [notice]);
  function show(p: Panel) {
    if (!busy) {
      setIssue('');
      open(p);
    }
  }
  function qty(m: Dish, delta: number) {
    if (delta > 0 && m.stock !== null && (bag[m.id] || 0) >= m.stock) {
      notify('Only ' + m.stock + ' portions left');
      return;
    }
    const next = { ...bag, [m.id]: Math.max(0, Math.min(100, (bag[m.id] || 0) + delta)) };
    setBag(next);
    save(bagKey, next);
    ticketKey.current = '';
  }
  function heart(m: Dish) {
    const next = hearts.includes(m.id) ? hearts.filter((i) => i !== m.id) : [...hearts, m.id];
    setHearts(next);
    save(savedKey, next);
  }
  function reset(fav = false) {
    menuRef.current?.querySelector('.categories')?.scrollTo(0, 0);
    setQuery('');
    setRegion('');
    setCategory('All dishes');
    setVeg(false);
    setOnlySaved(fav);
    setSort('featured');
  }
  function browse(fav = false) {
    reset(fav);
    show('');
    menuRef.current?.scrollIntoView({ behavior: 'smooth' });
  }
  async function act(cb: () => Promise<void>) {
    if (busy) return;
    if (!visit || closed) {
      setIssue('Your table is unavailable. Scan the QR again.');
      return;
    }
    setBusy(true);
    setIssue('');
    try {
      await cb();
      await refresh.current();
    } catch (e) {
      setIssue(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    void act(async () => {
      const key = bagKey + '.request';
      ticketKey.current ||= read(key, '') || v4();
      save(key, ticketKey.current);
      const { data, error } = await createClient().rpc('submit_order', {
        p_request_id: ticketKey.current,
        p_session_id: visit!.session_id,
        p_name: name.trim(),
        p_updates: channel !== 'screen',
        p_followup: channel !== 'screen' && followup,
        p_note: note,
        p_choice: method,
        p_delivery: channel,
        p_destination: channel === 'screen' ? '' : contact.trim(),
        p_expected: total,
        p_items: lines.map((m) => ({ menu_item_id: m.id, quantity: bag[m.id] })),
      });
      if (error) {
        if (error.code) {
          ticketKey.current = '';
          save(key, '');
        }
        throw error;
      }
      if (!data) throw Error('Could not confirm your order. Retry to check its status.');
      save(bagKey + '.name', name.trim());
      setFollowup(false);
      setChannel('screen');
      setContact('');
      setBag({});
      save(bagKey, {});
      save(key, '');
      ticketKey.current = '';
      setNote('');
      const ticket = (data as { order_id: string }).order_id;
      try {
        if (method === 'razorpay') {
          await payOnline(ticket);
          notify('Payment verified');
        }
      } finally {
        await refresh.current();
        open('orders');
      }
    });
  }
  function waiter(reason: string) {
    void act(async () => {
      await createClient()
        .rpc('call_waiter', { p_session_id: visit!.session_id, p_reason: reason })
        .throwOnError();
      open('');
      notify('Waiter notified · ' + table);
    });
  }
  const titles = {
    details: 'Dish details',
    cart: 'Your cart',
    orders: 'My orders',
    bill: 'Your bill',
    waiter: 'Call a waiter',
    review: 'Rate your visit',

    '': '',
  };
  if (closed)
    return (
      <main className="dining">
        <div className="end">
          <ConciergeBell />
          <h1>Thank you for dining with us.</h1>
          <p>This table is closed. Scan the table code again on your next visit.</p>
        </div>
      </main>
    );
  if (!visit)
    return (
      <main className="dining">
        <div className="end">
          {error || demo ? (
            <>
              <h2>Scan your table QR</h2>
              <p role="alert">
                {demo
                  ? 'Ordering is unavailable. Please ask your waiter.'
                  : error.includes('Invalid QR')
                    ? 'This link is invalid or has been replaced. Scan the current code at your table.'
                    : 'We couldn’t open this table. Please check your connection and retry.'}
              </p>
              <button className="btn" onClick={() => location.reload()}>
                Try again
              </button>
            </>
          ) : (
            <>
              <LoaderCircle className="animate-spin" />
              Opening your table…
            </>
          )}
        </div>
      </main>
    );
  return (
    <main className="dining">
      <header className="d-nav">
        <div className="wrap row">
          <button
            className="wordmark"
            onClick={() => {
              reset();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            <span />
            <b>TableSide</b>
          </button>
          <nav>
            {[
              [BookOpen, 'Menu'],
              [Heart, 'Favourites'],
              [ListOrdered, 'My orders'],
            ].map(([Icon, title], i) => (
              <button
                key={String(title)}
                className={i === (onlySaved ? 1 : 0) ? 'current' : ''}
                onClick={() => (i === 2 ? show('orders') : browse(i === 1))}
              >
                {typeof Icon !== 'string' && <Icon size={18} />}
                {String(title)}
                {i === 2 && !!active.length && <i />}
              </button>
            ))}
          </nav>
          <div className="nav-actions">
            <button className="call" onClick={() => show('waiter')}>
              <BellRing size={18} />
              Call waiter
            </button>
            <button
              className="btn"
              onClick={() => show('cart')}
              aria-label={'Cart, ' + count + ' items'}
            >
              <ShoppingBag size={18} />
              <span>Cart</span>
              <b>{count}</b>
            </button>
          </div>
        </div>
      </header>
      <div className="wrap">
        {error && (
          <div role="alert" className="warning">
            {error} <button onClick={() => location.reload()}>Reconnect</button>
          </div>
        )}

        <div className="welcome">
          <div className="feast" />
          <div className="welcome-copy">
            <div className="overline">
              <span />
              Welcome to
              <span />
            </div>
            <h1>
              {featured < 0 ? (
                hotel
              ) : (
                <>
                  {hotel.slice(0, featured)} <em>{hotel.slice(featured + 1)}</em>
                </>
              )}
            </h1>
            <p>From our kitchen to your table.</p>
            <button className="btn honey" onClick={() => browse()}>
              Explore menu <ArrowDown size={18} />
            </button>
          </div>
          <TableCoin label={table} />
        </div>
        <section className="d-menu" ref={menuRef}>
          <div className="row tools">
            <h2>{onlySaved ? 'Your favourites' : 'Our menu'}</h2>
            <div className="toolset">
              <label className="find">
                <Search size={18} />
                <input
                  placeholder="Search dishes"
                  aria-label="Search dishes"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {query && (
                  <button aria-label="Clear search" onClick={() => setQuery('')}>
                    <X size={15} />
                  </button>
                )}
              </label>
              <button
                role="switch"
                aria-checked={veg}
                onClick={() => setVeg(!veg)}
                className="veg-toggle"
              >
                <i />
                Veg only
              </button>
              <label className="sort">
                <ArrowUpDown size={16} />
                <select
                  value={sort}
                  aria-label="Sort dishes"
                  onChange={(e) => setSort(e.target.value)}
                >
                  <option value="featured">Sort by</option>
                  <option value="low">Price: low to high</option>
                  <option value="high">Price: high to low</option>
                  <option value="time">Fastest first</option>
                </select>
              </label>
            </div>
          </div>
          <CategoryStrip>
            {categories.map((c) => {
              const Icon = icons[c] ?? Utensils,
                isRegion = c.endsWith('Indian');
              return (
                <button
                  key={c}
                  aria-pressed={
                    isRegion ? region === c : category === c && (c !== 'All dishes' || !region)
                  }
                  onClick={() => {
                    if (isRegion) {
                      setRegion(region === c ? '' : c);
                      setCategory('All dishes');
                    } else {
                      setCategory(c);
                      if (c === 'All dishes') setRegion('');
                    }
                  }}
                >
                  <Icon size={17} />
                  {c}
                </button>
              );
            })}
          </CategoryStrip>
          {region && (
            <button className="sub" onClick={() => setRegion('')}>
              {region} <X size={15} />
            </button>
          )}
          {!menu.length && !demo && !error ? (
            <div className="end">{visit ? 'No dishes listed yet.' : 'Opening your table…'}</div>
          ) : !shown.length ? (
            <div className="end">
              <Heart />
              <h3>
                {onlySaved && !hearts.length
                  ? 'Tap the heart on any dish to save it.'
                  : 'No matching dishes'}
              </h3>
              <button className="btn" onClick={() => reset()}>
                Show all dishes
              </button>
            </div>
          ) : null}
          <div className="dish-grid">
            {shown.map((m) => (
              <article key={m.id} className="dish">
                <div className="photo-area">
                  <button
                    className="open-photo"
                    aria-label={'Details for ' + m.name}
                    onClick={() => {
                      selectDish(m.id);
                      show('details');
                    }}
                  >
                    <Photo index={m.photo} />
                  </button>
                  {(m.popular || m.is_deal) && (
                    <span className="popular">
                      <Star size={12} fill="currentColor" />
                      {m.is_deal ? 'Special' : 'Popular'}
                    </span>
                  )}
                  <button
                    className="like"
                    aria-label={'Favourite ' + m.name}
                    aria-pressed={hearts.includes(m.id)}
                    onClick={() => heart(m)}
                  >
                    <Heart size={19} fill={hearts.includes(m.id) ? 'currentColor' : 'none'} />
                  </button>
                </div>
                <div className="copy">
                  <div className="row dish-meta">
                    <span>
                      <Diet veg={m.vegetarian} />
                      {m.cuisine}
                    </span>
                    <span>
                      <Clock3 size={14} />
                      {wait(m)} min
                    </span>
                  </div>
                  <button
                    className="name"
                    onClick={() => {
                      selectDish(m.id);
                      show('details');
                    }}
                  >
                    {m.name}
                  </button>
                  <p>{m.description}</p>
                  <div className="row price">
                    <strong>{money(m.price_paise)}</strong>
                    {m.is_available ? (
                      <Amount name={m.name} qty={bag[m.id] || 0} change={(n) => qty(m, n)} />
                    ) : (
                      <span>Sold out</span>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
        <footer className="row">
          <span>
            {hotel} · {table}
          </span>
          <div>
            <button onClick={() => show('bill')}>View bill</button>
            <button onClick={() => show('review')}>Review</button>
          </div>
        </footer>
      </div>
      {!!count && !panel && (
        <button className="cart-float btn" onClick={() => show('cart')}>
          <ShoppingBag size={18} />
          {count} {count === 1 ? 'item' : 'items'} · {money(total)}
          <span>
            View cart <ArrowRight size={17} />
          </span>
        </button>
      )}
      {panel && (
        <Sheet key={panel} title={titles[panel]} close={() => show('')}>
          {panel === 'details' && chosen && (
            <>
              <div className="detail-photo">
                <Photo index={chosen.photo} />
              </div>
              <h3>
                <Diet veg={chosen.vegetarian} />
                {chosen.name}
              </h3>
              <p>{chosen.description}</p>
              <div className="details-row">
                <Clock3 size={17} />
                {wait(chosen)} min · {chosen.size_label} <Flame size={17} />
                {['Mild', 'Light spice', 'Medium', 'Hot'][chosen.spice_level ?? 0]}
              </div>
              <p>
                Allergens listed: {chosen.allergens?.join(', ') || 'None listed'}. For allergies,
                check with staff before ordering.
              </p>
              <div className="row price">
                <strong>{money(chosen.price_paise)}</strong>
                {chosen.is_available ? (
                  <Amount
                    qty={bag[chosen.id] || 0}
                    change={(n) => qty(chosen, n)}
                    name={chosen.name}
                  />
                ) : (
                  <span>Sold out</span>
                )}
              </div>
              <button className="btn full" onClick={() => show(bag[chosen.id] ? 'cart' : '')}>
                {bag[chosen.id] ? 'View cart' : 'Back to menu'}
              </button>
            </>
          )}
          {panel === 'cart' &&
            (!count ? (
              <div className="end">
                <ShoppingBag />
                <h3>Your cart is empty</h3>
                <button className="btn" onClick={() => browse()}>
                  Explore menu
                </button>
              </div>
            ) : (
              <>
                {lines.map((m) => (
                  <div key={m.id} className="basket-item">
                    <div className="thumb">
                      <Photo index={m.photo} />
                    </div>
                    <div>
                      <b>{m.name}</b>
                      <small>
                        {!m.is_available || m.stock === 0
                          ? 'Sold out · remove'
                          : m.stock !== null && m.stock < bag[m.id]
                            ? 'Only ' + m.stock + ' left'
                            : money(m.price_paise * bag[m.id])}
                      </small>
                    </div>
                    <Amount qty={bag[m.id]} change={(n) => qty(m, n)} name={m.name} />
                  </div>
                ))}
                <div className="summary row">
                  <b>{table}</b>
                  <span>
                    <Clock3 size={17} />
                    About {longest} min
                  </span>
                </div>
                <form className="details-form" onSubmit={submit}>
                  <label>
                    Your name
                    <input
                      name="diner"
                      autoComplete="given-name"
                      placeholder="Who is ordering?"
                      required
                      maxLength={50}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                  <label>
                    Kitchen notes (optional)
                    <input
                      placeholder="e.g. Less spicy, no onions"
                      maxLength={300}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </label>
                  <b>How will you pay?</b>
                  {!services.online && (
                    <small>Online checkout is unavailable. Pay at the table after service.</small>
                  )}
                  <div className="choices">
                    {methods
                      .filter(([v]) => v !== 'razorpay' || services.online)
                      .map(([v, l, Icon]) => (
                        <button
                          type="button"
                          key={v}
                          aria-pressed={method === v}
                          onClick={() => setMethod(v)}
                        >
                          <Icon size={18} />
                          {l}
                        </button>
                      ))}
                  </div>
                  <small>
                    {method === 'razorpay'
                      ? 'Complete Razorpay checkout now. The kitchen receives your order after payment is verified.'
                      : 'Pay your waiter after service. No payment is taken now.'}
                  </small>
                  <label>
                    Send my bill after service
                    <select
                      value={channel}
                      onChange={(e) => {
                        setChannel(e.target.value);
                        setFollowup(false);
                        setContact('');
                      }}
                    >
                      <option value="screen">On screen only</option>
                      <option value="email" disabled={!services.email}>
                        Email
                        {services.mailpit
                          ? ' · local inbox'
                          : !services.email
                            ? ' · unavailable'
                            : ''}
                      </option>
                      <option value="whatsapp" disabled={!services.whatsapp}>
                        WhatsApp{!services.whatsapp ? ' · unavailable' : ''}
                      </option>
                    </select>
                  </label>
                  {channel !== 'screen' && (
                    <>
                      <label>
                        {channel === 'email'
                          ? 'Email address'
                          : 'WhatsApp number with country code'}
                        <input
                          required
                          maxLength={254}
                          type={channel === 'email' ? 'email' : 'tel'}
                          placeholder={channel === 'email' ? 'you@example.com' : '+91…'}
                          value={contact}
                          onChange={(e) => setContact(e.target.value)}
                        />
                      </label>
                      <label className="opt">
                        <input type="checkbox" required /> Send my order confirmation, bill and paid
                        receipt by {channel === 'email' ? 'email' : 'WhatsApp'}.
                      </label>
                      {services.feedback &&
                        (channel !== 'whatsapp' || services.whatsappFeedback) && (
                          <label className="opt">
                            <input
                              type="checkbox"
                              checked={followup}
                              onChange={(e) => setFollowup(e.target.checked)}
                            />{' '}
                            Send me one feedback request after payment.
                          </label>
                        )}
                    </>
                  )}
                  <div className="row price">
                    <strong>Total</strong>
                    <strong>{money(total)}</strong>
                  </div>
                  <button
                    className="btn full"
                    disabled={
                      busy ||
                      lines.some(
                        (m) => !m.is_available || (m.stock !== null && m.stock < bag[m.id]),
                      )
                    }
                  >
                    {busy
                      ? 'Please wait…'
                      : method === 'razorpay'
                        ? 'Pay ' + money(total) + ' and order'
                        : 'Place order'}
                    <ArrowRight size={17} />
                  </button>
                </form>
              </>
            ))}
          {panel === 'waiter' && (
            <>
              <p>What do you need at {table}?</p>
              {['Water refill', 'Extra cutlery', 'Assistance requested', 'Request the bill'].map(
                (r) => (
                  <button key={r} disabled={busy} className="option row" onClick={() => waiter(r)}>
                    {r}
                    <ChevronRight size={17} />
                  </button>
                ),
              )}
            </>
          )}
          {panel === 'orders' && (
            <>
              {error && <p role="alert">Reconnecting to the kitchen…</p>}
              <Tracker
                orders={orders}
                busy={busy}
                resume={(id) =>
                  void act(async () => {
                    await payOnline(id);
                    notify('Payment verified');
                  })
                }
                table={table}
                now={now}
                more={() => browse()}
                bill={() => show('bill')}
              />
            </>
          )}
          {panel === 'bill' && (
            <>
              <div className="printable">
                <h3>{hotel}</h3>
                <p>{table} · Itemised bill</p>
                {!active.length && <p>You have no billable orders.</p>}
                {active.map((o) => (
                  <div key={o.id} className="ticket-card">
                    <div className="row">
                      <b>
                        {o.diner} · #{ticketNumber(o.ticket_no)}
                      </b>
                      <small>
                        {o.paid_online ? 'Paid' : o.status === 'served' ? 'Served' : 'Ordered'}
                      </small>
                    </div>
                    {o.delivery !== 'screen' && (
                      <small>
                        {deliveryLabels[o.bill_status]} · {o.delivery}
                      </small>
                    )}
                    {o.order_items.map((i) => (
                      <div className="row" key={i.id}>
                        <span>
                          {i.quantity} × {i.dish_name}
                        </span>
                        <b>{money(i.quantity * i.unit_price_paise)}</b>
                      </div>
                    ))}
                    {o.status === 'served' && !o.paid_online && services.online && (
                      <button
                        disabled={busy}
                        className="btn full"
                        onClick={() =>
                          act(async () => {
                            await payOnline(o.id);
                            notify('Payment verified');
                          })
                        }
                      >
                        Pay online · {money(o.total_paise)}
                      </button>
                    )}
                  </div>
                ))}
                <div className="row price">
                  <strong>Your balance</strong>
                  <strong>{money(due)}</strong>
                </div>
              </div>
              {!!due && (
                <details>
                  <summary>Split bill & tip calculator</summary>
                  <div className="choices">
                    {['equal', 'items'].map((m) => (
                      <button key={m} aria-pressed={split === m} onClick={() => setSplit(m)}>
                        {m === 'equal' ? 'Split equally' : 'By item'}
                      </button>
                    ))}
                  </div>
                  {split === 'equal' ? (
                    <div className="row">
                      Guests
                      <Amount
                        name="guest"
                        qty={guests}
                        change={(d) => setGuests(Math.max(1, guests + d))}
                      />
                    </div>
                  ) : (
                    billItems.map((i) => (
                      <label key={i.id} className="opt">
                        <input
                          type="checkbox"
                          checked={picked.includes(i.id)}
                          onChange={() =>
                            setPicked(
                              picked.includes(i.id)
                                ? picked.filter((x) => x !== i.id)
                                : [...picked, i.id],
                            )
                          }
                        />
                        {i.quantity} × {i.dish_name}
                      </label>
                    ))
                  )}
                  <div className="choices">
                    {[0, 5, 10, 15].map((n) => (
                      <button key={n} aria-pressed={tip === n} onClick={() => setTip(n)}>
                        {n}% tip
                      </button>
                    ))}
                  </div>
                  <p>Your share with tip · {money(share + Math.round((share * tip) / 100))}</p>
                  <small>
                    Use this estimate with your waiter. Online checkout covers one whole order.
                  </small>
                </details>
              )}
              <button
                className="btn full"
                disabled={busy}
                onClick={() => waiter('Request the bill')}
              >
                Request bill at table
              </button>
              <div className="row">
                <button onClick={() => window.print()}>
                  <Printer size={16} />
                  Print / Save PDF
                </button>
                <button onClick={() => show('review')}>
                  <Star size={16} />
                  Review visit
                </button>
              </div>
            </>
          )}
          {panel === 'review' && <Feedback session={visit.session_id} close={() => show('')} />}
          {busy && <LoaderCircle className="animate-spin" />}
          {issue && (
            <div role="alert" className="warning">
              {issue}
            </div>
          )}
          {notice && (
            <div role="status" className="success">
              <Check size={17} />
              {notice}
            </div>
          )}
        </Sheet>
      )}
      {notice && !panel && (
        <div className="toast" role="status">
          <Check size={17} />
          {notice}
        </div>
      )}
    </main>
  );
}
