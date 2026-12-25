import { useEffect, useState } from 'react';
import { money, type Props } from './api';
type Summary = {
  date: string;
  orders: number;
  sales: number;
  tips: number;
  failed: number;
  late_payments?: { ticket: number; amount: number; payment: string }[];
  settings: {
    owner_contact: string | null;
    staff_contact: string | null;
    review_url: string | null;
  } | null;
  feedback: { label: string; rating: number; comment: string; created_at: string }[];
};
export default function Owner({ board, db, run }: Pick<Props, 'board' | 'db' | 'run'>) {
  const [snapshot, setSnapshot] = useState<Summary>(),
    [error, setError] = useState(false),
    [saved, setSaved] = useState(false);
  useEffect(() => {
    let active = true;
    async function load() {
      const { data, error } = await db.rpc('owner_snapshot');
      if (!active) return;
      setError(!!error);
      if (data) setSnapshot(data as unknown as Summary);
    }
    void load().catch(() => {
      if (active) setError(true);
    });
    return () => {
      active = false;
    };
  }, [db, board]);
  if (error) return <p role="alert">Owner summary unavailable. Check the database migrations.</p>;
  if (!snapshot) return <p>Loading today’s sales…</p>;
  const settings = snapshot.settings;
  const low = board.menu.filter((m) => m.stock !== null && m.stock <= 5);
  return (
    <section className="panel stack summary-owner">
      <div className="line">
        <h2>Today’s service</h2>
        <small>{snapshot.date} · IST</small>
      </div>
      <div className="stats-owner">
        {[
          ['Paid sales', money(snapshot.sales)],
          ['Orders', snapshot.orders],
          [
            'Occupied tables',
            board.seats.filter((s) => s.session).length + ' / ' + board.seats.length,
          ],
          ['Tips', money(snapshot.tips)],
          ['Low or empty', low.length],
        ].map(([label, value]) => (
          <div key={label}>
            <small>{label}</small>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      {low.length > 0 && (
        <small>Stock · {low.map((d) => d.name + ' (' + d.stock + ')').join(', ')}</small>
      )}
      {snapshot.late_payments?.map((p) => (
        <p key={p.payment} role="alert">
          Payment after expiry · #{p.ticket} · {money(p.amount)} · {p.payment}. Check Razorpay and
          reconcile the refund before taking another payment.
        </p>
      ))}
      {snapshot.failed > 0 && (
        <p role="alert">
          {snapshot.failed} failed deliveries in the last 24 hours. Check your provider settings.
        </p>
      )}
      <details>
        <summary>Recent guest feedback · {snapshot.feedback.length}</summary>
        {!snapshot.feedback.length && <p>No feedback yet.</p>}
        {snapshot.feedback.map((v, i) => (
          <div key={i} className="line menu-row">
            <div>
              <strong>
                {v.label} · {v.rating}/5
              </strong>{' '}
              <small>
                {new Date(v.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
              </small>
              <p>{v.comment}</p>
            </div>
          </div>
        ))}
      </details>
      <details>
        <summary>Alerts and daily report</summary>
        <form
          className="stack"
          onChange={() => setSaved(false)}
          onSubmit={async (e) => {
            e.preventDefault();
            const fields = new FormData(e.currentTarget);
            const ok = await run(() =>
              db
                .rpc('configure_delivery', {
                  p_owner: String(fields.get('owner')),
                  p_staff: String(fields.get('staff')),
                  p_url: String(fields.get('google')),
                })
                .throwOnError(),
            );
            setSaved(ok);
          }}
        >
          <p>
            Use a verified email address or WhatsApp number with country code. Leave blank to turn
            off delivery. Production delivery needs a configured provider and scheduler.
          </p>
          <div className="pairs">
            <label>
              Owner · 11 pm IST report and low ratings
              <input name="owner" defaultValue={settings?.owner_contact || ''} maxLength={254} />
            </label>
            <label>
              Waiter alerts
              <input name="staff" defaultValue={settings?.staff_contact || ''} maxLength={254} />
            </label>
          </div>
          <label>
            Google review link for all guests
            <input
              type="url"
              name="google"
              maxLength={1000}
              defaultValue={settings?.review_url || ''}
            />
          </label>
          <div className="actions">
            <button>Save alerts</button>
            {saved && <span role="status">Saved</span>}
          </div>
        </form>
      </details>
    </section>
  );
}
