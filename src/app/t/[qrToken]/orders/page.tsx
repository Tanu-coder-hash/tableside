'use client';


import { useEffect, useState, useCallback, use } from 'react';
import Link from 'next/link';
import { ArrowLeft, BellRing, Users, CheckSquare, Square, Receipt, CheckCircle2 } from 'lucide-react';
import { joinTableSession } from '@/modules/menu/api';
import { fetchSessionBillItems, callWaiter, type BillItem } from '@/modules/billing/api';

type SplitMode = 'equal' | 'item';
const TIP_OPTIONS = [0, 5, 10, 15];

export default function GuestBillPage({
  params,
}: {
  params: Promise<{ qrToken: string }>;
}) {
  const { qrToken } = use(params);

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [items, setItems] = useState<BillItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Split & tip state
  const [splitMode, setSplitMode] = useState<SplitMode>('equal');
  const [guestCount, setGuestCount] = useState(2);
  const [selectedItemIds, setSelectedItemIds] = useState<Record<string, boolean>>({});
  const [tipPercent, setTipPercent] = useState(0);

  // Call waiter state
  const [callingWaiter, setCallingWaiter] = useState(false);
  const [waiterMessage, setWaiterMessage] = useState<string | null>(null);

  const loadBill = useCallback(async (sessId: string) => {
    try {
      const data = await fetchSessionBillItems(sessId);
      setItems(data);
    } catch (e: unknown) {
      const msg =
        e instanceof Error
          ? e.message
          : (e as { message?: string })?.message || 'Failed to load bill';
      setError(msg);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const joined = await joinTableSession(qrToken);
        if (!active) return;
        setSessionId(joined.session_id);
        await loadBill(joined.session_id);
      } catch (e: unknown) {
        if (!active) return;
        setError(e instanceof Error ? e.message : 'Failed to join table');
      } finally {
        if (active) setLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [qrToken, loadBill]);

  const toggleItem = (id: string) => {
    setSelectedItemIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const fullSubtotalPaise = items.reduce(
    (sum, item) => sum + item.unit_price_paise * item.quantity,
    0
  );

  const selectedSubtotalPaise = items.reduce((sum, item) => {
    if (!selectedItemIds[item.id]) return sum;
    return sum + item.unit_price_paise * item.quantity;
  }, 0);

  const yourSubtotalPaise =
    splitMode === 'equal'
      ? Math.round(fullSubtotalPaise / Math.max(1, guestCount))
      : selectedSubtotalPaise;

  const tipPaise = Math.round((yourSubtotalPaise * tipPercent) / 100);
  const yourTotalPaise = yourSubtotalPaise + tipPaise;

  const handleCallWaiter = async (reason: string) => {
    if (!sessionId) return;
    setCallingWaiter(true);
    setWaiterMessage(null);
    setError(null);
    try {
      await callWaiter(sessionId, reason);
      setWaiterMessage(`Waiter notified: "${reason}"`);
    } catch (e: unknown) {
      const msg =
        e instanceof Error
          ? e.message
          : (e as { message?: string })?.message || 'Waiter call RPC not ready yet';
      setError(msg);
    } finally {
      setCallingWaiter(false);
    }
  };

  return (
    <main className="min-h-screen bg-neutral-50 pb-28">
      <header className="sticky top-0 z-10 bg-white border-b border-neutral-200 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link href={`/t/${qrToken}`} className="p-1.5 rounded-lg hover:bg-neutral-100">
            <ArrowLeft className="w-5 h-5 text-neutral-700" />
          </Link>
          <div>
            <h1 className="text-lg font-bold text-neutral-900">Your Bill & Split</h1>
            <p className="text-xs text-neutral-500">Table token: {qrToken}</p>
          </div>
        </div>
        <button
          onClick={() => handleCallWaiter('Assistance requested')}
          disabled={callingWaiter || !sessionId}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 text-xs font-semibold hover:bg-amber-200 disabled:opacity-50"
        >
          <BellRing className="w-3.5 h-3.5" />
          Call Waiter
        </button>
      </header>

      <div className="max-w-xl mx-auto p-4 space-y-4">
        {waiterMessage && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex items-center gap-2 text-sm text-emerald-800">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{waiterMessage}</span>
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {loading ? (
          <p className="text-center text-neutral-500 py-10">Loading bill...</p>
        ) : items.length === 0 ? (
          <div className="bg-white border border-neutral-200 rounded-xl p-6 text-center text-neutral-500">
            <Receipt className="w-8 h-8 mx-auto mb-2 text-neutral-300" />
            <p>No active orders on this table yet.</p>
            <Link
              href={`/t/${qrToken}`}
              className="inline-block mt-3 text-sm font-medium text-emerald-600 underline"
            >
              Back to menu
            </Link>
          </div>
        ) : (
          <>
            {/* Split mode toggle */}
            <div className="bg-white border border-neutral-200 rounded-xl p-3 flex gap-2">
              <button
                onClick={() => setSplitMode('equal')}
                className={`flex-1 py-2 rounded-lg text-sm font-medium flex items-center justify-center gap-2 ${
                  splitMode === 'equal'
                    ? 'bg-neutral-900 text-white'
                    : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
                }`}
              >
                <Users className="w-4 h-4" /> Split Equally
              </button>
              <button
                onClick={() => setSplitMode('item')}
                className={`flex-1 py-2 rounded-lg text-sm font-medium flex items-center justify-center gap-2 ${
                  splitMode === 'item'
                    ? 'bg-neutral-900 text-white'
                    : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
                }`}
              >
                <CheckSquare className="w-4 h-4" /> Split by Item
              </button>
            </div>

            {splitMode === 'equal' && (
              <div className="bg-white border border-neutral-200 rounded-xl p-4 flex items-center justify-between">
                <span className="text-sm font-medium text-neutral-800">Number of guests</span>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setGuestCount((c) => Math.max(1, c - 1))}
                    className="w-8 h-8 rounded-lg border border-neutral-300 font-semibold hover:bg-neutral-100"
                  >
                    -
                  </button>
                  <span className="font-bold text-neutral-900 w-5 text-center">{guestCount}</span>
                  <button
                    onClick={() => setGuestCount((c) => c + 1)}
                    className="w-8 h-8 rounded-lg border border-neutral-300 font-semibold hover:bg-neutral-100"
                  >
                    +
                  </button>
                </div>
              </div>
            )}

            {/* Order items list */}
            <div className="bg-white border border-neutral-200 rounded-xl divide-y divide-neutral-100">
              {items.map((item) => {
                const lineTotal = item.unit_price_paise * item.quantity;
                const checked = !!selectedItemIds[item.id];
                return (
                  <div
                    key={item.id}
                    onClick={() => splitMode === 'item' && toggleItem(item.id)}
                    className={`p-4 flex items-center justify-between gap-3 ${
                      splitMode === 'item' ? 'cursor-pointer hover:bg-neutral-50' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      {splitMode === 'item' &&
                        (checked ? (
                          <CheckSquare className="w-5 h-5 text-emerald-600 shrink-0" />
                        ) : (
                          <Square className="w-5 h-5 text-neutral-300 shrink-0" />
                        ))}
                      <div>
                        <p className="text-sm font-medium text-neutral-900">
                          {item.menu_items?.name ?? 'Menu Item'}
                        </p>
                        <p className="text-xs text-neutral-500">
                          {item.quantity} Ã— â‚¹{(item.unit_price_paise / 100).toFixed(0)}
                        </p>
                      </div>
                    </div>
                    <span className="text-sm font-semibold text-neutral-900">
                      â‚¹{(lineTotal / 100).toFixed(2)}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Tip selector */}
            <div className="bg-white border border-neutral-200 rounded-xl p-4 space-y-3">
              <p className="text-sm font-medium text-neutral-800">Add a tip</p>
              <div className="grid grid-cols-4 gap-2">
                {TIP_OPTIONS.map((pct) => (
                  <button
                    key={pct}
                    onClick={() => setTipPercent(pct)}
                    className={`py-2 rounded-lg text-sm font-semibold border ${
                      tipPercent === pct
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-50'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>

            {/* Totals summary */}
            <div className="bg-white border border-neutral-200 rounded-xl p-4 space-y-2 text-sm">
              <div className="flex justify-between text-neutral-600">
                <span>Table subtotal</span>
                <span>â‚¹{(fullSubtotalPaise / 100).toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-neutral-600">
                <span>Your share ({splitMode === 'equal' ? `1/${guestCount}` : 'selected'})</span>
                <span>â‚¹{(yourSubtotalPaise / 100).toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-neutral-600">
                <span>Tip ({tipPercent}%)</span>
                <span>â‚¹{(tipPaise / 100).toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-base font-bold text-neutral-900 pt-2 border-t border-neutral-200">
                <span>You pay</span>
                <span>â‚¹{(yourTotalPaise / 100).toFixed(2)}</span>
              </div>
            </div>
          </>
        )}
      </div>

      {items.length > 0 && (
        <div className="fixed bottom-0 inset-x-0 bg-white border-t border-neutral-200 p-4 shadow-lg">
          <div className="max-w-xl mx-auto flex items-center justify-between gap-4">
            <div className="text-sm">
              <p className="text-neutral-500">Total to pay</p>
              <p className="text-lg font-bold text-neutral-900">
                â‚¹{(yourTotalPaise / 100).toFixed(2)}
              </p>
            </div>
            <button
              onClick={() => handleCallWaiter('Requesting bill / cash payment')}
              disabled={callingWaiter}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 text-white font-semibold text-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              Pay Cash / Request Bill
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

