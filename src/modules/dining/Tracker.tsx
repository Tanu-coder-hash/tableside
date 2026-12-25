import { useState } from 'react';
import {
  Check,
  ChefHat,
  Clock3,
  CookingPot,
  ConciergeBell,
  Utensils,
  X,
  ArrowRight,
  ReceiptText,
} from 'lucide-react';
import { ticketNumber, money } from '@/modules/service/api';
import type { Ticket } from './useTable';

const phases = [
  ['placed', 'Received', 'Your order is in', 'Waiting for the kitchen to accept it.', Clock3],
  [
    'approved',
    'Accepted',
    'Your order is getting ready',
    'The kitchen has accepted your order.',
    ChefHat,
  ],
  [
    'preparing',
    'Cooking',
    'Your order is getting ready',
    'The chef is cooking your meal.',
    CookingPot,
  ],
  [
    'ready',
    'Ready',
    'Your order is ready',
    'Your waiter will bring it to your table.',
    ConciergeBell,
  ],
  ['served', 'Served', 'Enjoy your meal!', 'Your order has been served.', Utensils],
  [
    'awaiting_payment',
    'Payment pending',
    'Complete your payment',
    'Your order has not reached the kitchen yet. Pay within 15 minutes. If debited, check with staff before retrying.',
    Clock3,
  ],
  ['cancelled', 'Cancelled', 'Order cancelled', 'Please ask a waiter if you need help.', X],
] as const;

export function Tracker({
  orders,
  table,
  now,
  busy,
  resume,
  more,
  bill,
}: {
  orders: Ticket[];
  table: string;
  now: number;
  busy: boolean;
  resume: (ticket: string) => void;
  more: () => void;
  bill: () => void;
}) {
  const [selected, select] = useState('');
  const ticket = orders.find((o) => o.id === selected) ?? orders[0];
  const index = phases.findIndex((s) => s[0] === ticket?.status);
  const [, , , detail, Icon] = phases[index] ?? phases[0];
  const left =
    ticket?.eta_minutes && ticket.created_at && now
      ? Math.ceil(ticket.eta_minutes - (now - Date.parse(ticket.created_at)) / 60000)
      : null;
  return (
    <section className="tracking">
      {orders.length > 1 && (
        <label>
          Order{' '}
          <select
            aria-label="Choose your order"
            value={ticket.id}
            onChange={(e) => select(e.target.value)}
          >
            {orders.map((o) => (
              <option key={o.id} value={o.id}>
                #{ticketNumber(o.ticket_no)} · {phases.find((p) => p[0] === o.status)?.[1]}
              </option>
            ))}
          </select>
        </label>
      )}
      {ticket ? (
        <div aria-live="polite" aria-atomic="true">
          <div className="track-icon">
            <Icon size={40} strokeWidth={1.65} />
          </div>
          <strong>
            {table} · Order #{ticketNumber(ticket.ticket_no)}
          </strong>
          <h3>{phases[index][2]}</h3>
          <p>{detail}</p>
          {ticket.status === 'awaiting_payment' && (
            <button className="btn full" disabled={busy} onClick={() => resume(ticket.id)}>
              Resume payment · {money(ticket.total_paise)}
            </button>
          )}
          {ticket.paid_online && <b>Paid online · {money(ticket.total_paise)}</b>}
          {index < 3 && left !== null && (
            <b>
              {left > 0 ? 'About ' + left + ' min left' : 'Taking a little longer than expected'}
            </b>
          )}
          {index < 5 && (
            <div className="steps">
              {phases.slice(0, 5).map((p, i) => (
                <span className={i <= index ? 'done' : ''} key={p[0]}>
                  {i < index && <Check size={12} aria-hidden="true" />}
                  {p[1]}
                </span>
              ))}
            </div>
          )}
        </div>
      ) : (
        <p>You haven’t ordered from this browser at {table} yet.</p>
      )}
      <button className="btn full" onClick={more}>
        {ticket ? 'Order more' : 'Explore menu'} <ArrowRight size={17} />
      </button>
      {ticket && (
        <button className="track-bill" onClick={bill}>
          <ReceiptText size={17} />
          View my bill
        </button>
      )}
    </section>
  );
}
