import { useEffect, useState } from 'react';
import { BellRing, Check, CircleCheck, Banknote, ReceiptText, X } from 'lucide-react';
import Photo from '@/modules/dining/Photo';
import { ticketNumber, money, elapsed, type Props } from './api';

export default function Floor({ board, db, run }: Props) {
  const { seats, orders, calls, dishes } = board;
  const [chosen, choose] = useState(''),
    [tip, setTip] = useState('');
  const [payment, setPayment] = useState('cash');
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  const current = seats.find((t) => t.session?.id === chosen),
    session = current?.session;
  const queue = orders
    .filter((o) => !['served', 'cancelled', 'awaiting_payment'].includes(o.status))
    .sort((a, b) => Number(b.status === 'ready') - Number(a.status === 'ready'));
  const active = seats.filter((t) => t.session).length;
  const subtotal =
    session?.orders.reduce(
      (a, o) => a + (['cancelled', 'awaiting_payment'].includes(o.status) ? 0 : o.total_paise),
      0,
    ) ?? 0;
  const paid =
    session?.payments.reduce(
      (a, p) => a + (p.status === 'paid' ? p.amount_paise - p.tip_paise : 0),
      0,
    ) ?? 0;
  const due = subtotal - paid,
    extra = Math.round(Number(tip) * 100);
  const ongoing = session?.orders.some((o) => !['served', 'cancelled'].includes(o.status));
  const change = (id: string, status: string) =>
    run(async () => {
      await db.rpc('set_order_status', { p_order_id: id, p_status: status }).throwOnError();
      if (status === 'served' && orders.find((o) => o.id === id)?.delivery !== 'screen') {
        const { data } = await db.auth.getSession();
        void fetch('/api/bills', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + data.session?.access_token },
        }).catch(() => {});
      }
    });
  function cancel(id: string) {
    if (window.confirm('Cancel this order and remove it from the bill?'))
      void change(id, 'cancelled');
  }
  async function close() {
    if (
      !session ||
      !window.confirm(
        (due + extra
          ? 'Confirm ' +
            money(due + extra) +
            ' received via ' +
            payment.toUpperCase() +
            ' and close '
          : 'Close ') +
          current.label +
          '?',
      )
    )
      return;
    if (
      await run(() =>
        db
          .rpc('close_table', {
            p_session_id: session.id,
            p_cash_paise: due,
            p_tip_paise: extra,
            p_method: payment,
          })
          .throwOnError(),
      )
    )
      choose('');
  }
  return (
    <>
      <div className="line hero">
        <h1>Service floor</h1>
        <span className="subtitle">
          {active} of {seats.length} tables occupied
        </span>
      </div>
      <div className="floor-grid">
        <div className="stack">
          <section className="map" id="table-map">
            <div className="line">
              <h2>Table map</h2>
              <div className="legend">
                <i className="online" />
                Occupied
                <i />
                Free
              </div>
            </div>
            <div className="seats">
              {seats.map(({ id, label, session: s }) => {
                const call = s?.waiter_calls.some((c) => c.status === 'open');
                const status = !s
                  ? 'Free'
                  : call
                    ? 'Waiter called'
                    : s.orders.some((o) => o.status === 'placed')
                      ? 'New order'
                      : s.orders.some((o) => o.status === 'ready')
                        ? 'Ready'
                        : s.orders.some((o) => ['approved', 'preparing'].includes(o.status))
                          ? 'In kitchen'
                          : 'Occupied';
                return (
                  <button
                    key={id}
                    disabled={!s}
                    aria-pressed={chosen === s?.id}
                    className={'seat ' + (call ? 'ringing' : s ? 'taken' : '')}
                    onClick={() => {
                      choose(s!.id);
                      setTip('');
                    }}
                  >
                    <strong>{label}</strong>
                    <span>
                      {call && <BellRing size={13} />}
                      {status}
                    </span>
                  </button>
                );
              })}
            </div>
            {!seats.length && <p>No tables registered.</p>}
          </section>
          {session ? (
            <section className="panel stack" id="table-bill">
              <div className="line">
                <h2>{current.label} · Bill</h2>
                <button className="icon" aria-label="Dismiss bill" onClick={() => choose('')}>
                  <X size={18} />
                </button>
              </div>
              {session.orders
                .filter((o) => o.status !== 'cancelled')
                .map((o) => (
                  <div key={o.id} className="bill-line">
                    <div className="line">
                      <b>
                        {o.diner} · #{ticketNumber(o.ticket_no)} ·{' '}
                        {o.status === 'awaiting_payment' ? 'Pending online payment' : o.status} ·{' '}
                        {o.paid_online ? 'Paid' : o.pay_choice.toUpperCase()}
                      </b>
                      {!o.paid_online && ['placed', 'approved'].includes(o.status) && (
                        <button className="plain danger" onClick={() => cancel(o.id)}>
                          Cancel order
                        </button>
                      )}
                    </div>
                    {o.delivery !== 'screen' && o.status === 'served' && (
                      <small>
                        {o.delivery} bill · {o.bill_status}
                      </small>
                    )}
                    {o.order_items.map((i) => (
                      <div className="line" key={i.id}>
                        <span>
                          {i.quantity} × {i.dish_name || dishes.get(i.menu_item_id)?.name}
                        </span>
                        <span>{money(i.unit_price_paise * i.quantity)}</span>
                      </div>
                    ))}
                  </div>
                ))}
              <div className="line">
                <span>Subtotal {paid > 0 && ' · ' + money(paid) + ' paid'}</span>
                <strong>{money(subtotal)}</strong>
              </div>
              {ongoing ? (
                <p>Finish all orders and pending checkouts before closing this table.</p>
              ) : due < 0 ? (
                <p role="alert">Payments exceed the bill. Check the records first.</p>
              ) : (
                <>
                  <label>
                    Collection method
                    <select value={payment} onChange={(e) => setPayment(e.target.value)}>
                      <option value="cash">Cash</option>
                      <option value="upi">UPI received at counter</option>
                      <option value="card">Card machine</option>
                    </select>
                  </label>
                  <label>
                    Tip received (₹)
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="0"
                      value={tip}
                      onChange={(e) => setTip(e.target.value)}
                    />
                  </label>
                  <button disabled={!Number.isFinite(extra) || extra < 0} onClick={close}>
                    <Banknote size={18} />
                    {due + extra ? 'Collect ' + money(due + extra) + ' & close' : 'Close table'}
                  </button>
                </>
              )}
            </section>
          ) : (
            <div className="hint">
              <ReceiptText size={17} /> Select an occupied table to see orders and settle its bill.
            </div>
          )}
        </div>
        <div className="stack floor-feed" data-active={calls.length + queue.length > 0}>
          <section className="panel" aria-live="polite">
            <div className="line">
              <h2>Waiter calls</h2>
              <span className="count">{calls.length}</span>
            </div>
            {!calls.length && (
              <p className="empty">
                <CircleCheck size={17} /> No open calls
              </p>
            )}
            {calls.map((c) => (
              <div key={c.id} className="ticket">
                <div className="line">
                  <button
                    className="plain"
                    onClick={() => {
                      choose(c.sessionId);
                      setTip('');
                      requestAnimationFrame(() =>
                        document.getElementById('table-bill')?.scrollIntoView({ block: 'nearest' }),
                      );
                    }}
                  >
                    <BellRing size={16} />
                    {c.label}
                  </button>
                  <small>{now ? elapsed(c.created_at, now) : '…'}</small>
                </div>
                <p>{c.reason}</p>
                <button
                  className="light"
                  onClick={() =>
                    run(() => db.rpc('resolve_request', { p_id: c.id }).throwOnError())
                  }
                >
                  <Check size={15} />
                  Resolve
                </button>
              </div>
            ))}
          </section>
          <section className="panel">
            <div className="line">
              <h2>Service queue</h2>
              <span className="count">{queue.length}</span>
            </div>
            {!queue.length && (
              <p className="empty">
                <CircleCheck size={17} /> No pending orders
              </p>
            )}
            {queue.map((o) => (
              <div className={'ticket ' + o.status} key={o.id}>
                <div className="line">
                  <strong>
                    {o.label} · {o.diner}
                  </strong>
                  <span className={'tag ' + o.status}>
                    {
                      (
                        {
                          placed: 'Awaiting kitchen',
                          approved: 'Accepted',
                          preparing: 'Cooking',
                          ready: 'Ready to serve',
                        } as Record<string, string>
                      )[o.status]
                    }
                  </span>
                </div>
                <small>
                  #{ticketNumber(o.ticket_no)} · {o.pay_choice.toUpperCase()} ·{' '}
                  {money(o.total_paise)}
                </small>
                {o.order_items.map((i) => (
                  <div className="actions item-row" key={i.id}>
                    <div className="mini">
                      <Photo index={dishes.get(i.menu_item_id)?.photo ?? null} />
                    </div>
                    <b>
                      {i.quantity} × {i.dish_name || dishes.get(i.menu_item_id)?.name}
                    </b>
                    <small>{i.status === 'ready' ? 'Ready' : ''}</small>
                  </div>
                ))}
                {o.instructions && <div className="note">{o.instructions}</div>}
                {o.status === 'ready' && (
                  <button onClick={() => change(o.id, 'served')}>
                    <Check size={16} />
                    Mark served
                  </button>
                )}
                {!o.paid_online && ['placed', 'approved'].includes(o.status) && (
                  <button className="plain danger" onClick={() => cancel(o.id)}>
                    Cancel order
                  </button>
                )}
              </div>
            ))}
          </section>
        </div>
      </div>
    </>
  );
}
