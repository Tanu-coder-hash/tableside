import { useEffect, useState } from 'react';
import { Check, ChefHat, Timer, Play, BellRing, CookingPot, Flame } from 'lucide-react';
import { ticketNumber, elapsed, type Props } from '@/modules/service/api';
import Photo from '@/modules/dining/Photo';

export default function Kitchen({ board, db, run }: Props) {
  const { stations, dishes, orders } = board;
  const [filter, setFilter] = useState('all');
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  const incoming = orders.filter((o) => o.status === 'placed');
  const options = [
    { name: 'All stations', id: 'all' },
    ...stations,
    { name: 'General', id: 'general' },
  ];
  const lines = orders
    .filter((o) => ['approved', 'preparing'].includes(o.status))
    .flatMap((o) =>
      o.order_items
        .filter((i) => ['approved', 'preparing'].includes(i.status))
        .map((i) => {
          const dish = dishes.get(i.menu_item_id);
          return { ...i, dish, station: dish?.station_id ?? 'general', ticket: o };
        }),
    );
  const visible = lines.filter((i) => filter === 'all' || i.station === filter);
  const accept = (id: string, p_status: string) =>
    run(() => db.rpc('set_order_status', { p_order_id: id, p_status }).throwOnError());
  return (
    <>
      <div className="line hero">
        <h1>Kitchen display</h1>
        <span className="subtitle">
          {visible.length} active {visible.length === 1 ? 'dish' : 'dishes'} · {incoming.length} new{' '}
          {incoming.length === 1 ? 'ticket' : 'tickets'}
        </span>
      </div>
      <div className="filters">
        {options.map((s) => (
          <button key={s.id} aria-pressed={filter === s.id} onClick={() => setFilter(s.id)}>
            {s.name}
          </button>
        ))}
      </div>
      <div className="kboard">
        <section className="lane stack new" aria-live="polite">
          <div className="line">
            <h2>
              <BellRing size={19} />
              Incoming
            </h2>
            <span className="count">{incoming.length}</span>
          </div>
          {!incoming.length && <div className="empty">Waiting for orders</div>}
          {incoming.map((o) => (
            <article key={o.id} className="panel stack">
              <div className="line">
                <b>
                  {o.label} · {o.diner}
                </b>
                <small className="clock">{now ? elapsed(o.created_at, now) : '…'}</small>
              </div>
              <small>
                #{ticketNumber(o.ticket_no)} · {o.pay_choice.toUpperCase()}{' '}
                {o.eta_minutes && '· ' + o.eta_minutes + ' min estimate'}
              </small>
              {o.order_items.map((i) => (
                <div className="actions item-row" key={i.id}>
                  <div className="mini">
                    <Photo index={dishes.get(i.menu_item_id)?.photo ?? null} />
                  </div>
                  <div>
                    <b>
                      {i.quantity} × {i.dish_name || dishes.get(i.menu_item_id)?.name}
                    </b>
                    <small>
                      {stations.find((s) => s.id === dishes.get(i.menu_item_id)?.station_id)
                        ?.name || 'General'}
                    </small>
                  </div>
                </div>
              ))}
              {o.instructions && <div className="note">{o.instructions}</div>}
              <div className="line">
                {o.paid_online ? (
                  <strong>Paid online</strong>
                ) : (
                  <button
                    className="plain danger"
                    onClick={() => {
                      if (confirm('Decline this entire ticket?')) void accept(o.id, 'cancelled');
                    }}
                  >
                    Decline
                  </button>
                )}
                <button onClick={() => accept(o.id, 'approved')}>
                  <Check size={15} />
                  Accept order
                </button>
              </div>
            </article>
          ))}
        </section>
        {['approved', 'preparing'].map((status) => {
          const cooking = status === 'preparing';
          const list = visible.filter((i) => i.status === status);
          return (
            <section key={status} className={'lane stack ' + status}>
              <div className="line">
                <h2>
                  {cooking ? <Flame size={19} /> : <CookingPot size={19} />}
                  {cooking ? 'Cooking' : 'Up next'}
                </h2>
                <span className="count">{list.length}</span>
              </div>
              {!list.length && (
                <div className="empty">
                  <ChefHat size={18} />
                  {cooking ? 'Nothing cooking' : 'Queue clear'}
                </div>
              )}
              {list.map((i) => {
                const minutes = Math.ceil((i.dish?.prep_minutes ?? 10) * i.quantity);
                const late =
                  cooking && i.started_at && now - Date.parse(i.started_at) > minutes * 60000;
                return (
                  <article key={i.id} className="panel stack">
                    <div className="line">
                      <strong>
                        {i.ticket.label} · {i.ticket.diner}
                      </strong>
                      <b className={'clock ' + (late ? 'danger' : '')}>
                        <Timer size={15} />
                        {now ? elapsed(i.started_at ?? i.ticket.created_at, now) : '…'}
                      </b>
                    </div>
                    <small>
                      #{ticketNumber(i.ticket.ticket_no)} ·{' '}
                      {options.find((s) => s.id === i.station)?.name} · {minutes} min
                    </small>
                    <div className="actions item-row">
                      <div className="mini">
                        <Photo index={i.dish?.photo ?? null} />
                      </div>
                      <h3>
                        {i.quantity} × {i.dish_name || i.dish?.name}
                      </h3>
                    </div>
                    {i.ticket.instructions && <div className="note">{i.ticket.instructions}</div>}
                    <button
                      className={cooking ? '' : 'light'}
                      onClick={() =>
                        run(() =>
                          db
                            .rpc('set_item_status', {
                              p_item_id: i.id,
                              p_status: cooking ? 'ready' : 'preparing',
                            })
                            .throwOnError(),
                        )
                      }
                    >
                      {cooking ? <Check size={15} /> : <Play size={15} />}
                      {cooking ? 'Mark ready' : 'Start cooking'}
                    </button>
                  </article>
                );
              })}
            </section>
          );
        })}
      </div>
    </>
  );
}
