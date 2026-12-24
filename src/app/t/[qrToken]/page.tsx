'use client';


import { useEffect, useState, useCallback, use } from 'react';
import { Flame, ShoppingCart, Clock, Tag, Plus, Minus, CheckCircle2 } from 'lucide-react';
import { createClient } from '@/shared/supabase/client';
import { fetchMenu, joinTableSession, type MenuItem } from '@/modules/menu/api';

type CartMap = Record<string, number>;

export default function GuestTablePage({
  params,
}: {
  params: Promise<{ qrToken: string }>;
}) {
  const { qrToken } = use(params);

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [restaurantId, setRestaurantId] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [cart, setCart] = useState<CartMap>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);
  const [lastOrder, setLastOrder] = useState<{ id: string; total: number } | null>(null);

  const loadData = useCallback(async (restId: string) => {
    try {
      const items = await fetchMenu(restId);
      setMenu(items);
    } catch (e: unknown) {
      console.error('Menu refresh failed', e);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const joined = await joinTableSession(qrToken);
        if (!active) return;
        setSessionId(joined.session_id);
        setRestaurantId(joined.restaurant_id);
        await loadData(joined.restaurant_id);
      } catch (e: unknown) {
        if (!active) return;
        const msg =
          e instanceof Error
            ? e.message
            : (e as { message?: string })?.message || JSON.stringify(e);
        setError(msg || 'Failed to join table');
      } finally {
        if (active) setLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [qrToken, loadData]);

  // Fallback refetch every 15 seconds alongside Realtime
  useEffect(() => {
    if (!restaurantId) return;
    const interval = setInterval(() => loadData(restaurantId), 15000);
    return () => clearInterval(interval);
  }, [restaurantId, loadData]);

  const updateQty = (itemId: string, delta: number) => {
    setCart((prev) => {
      const next = (prev[itemId] || 0) + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: next };
    });
  };

  const cartEntries = Object.entries(cart);
  const cartCount = cartEntries.reduce((sum, [, qty]) => sum + qty, 0);
  const cartTotalPaise = cartEntries.reduce((sum, [id, qty]) => {
    const item = menu.find((m) => m.id === id);
    return sum + (item ? item.price_paise * qty : 0);
  }, 0);

  const handlePlaceOrder = async () => {
    if (!sessionId || cartEntries.length === 0) return;
    setPlacing(true);
    setError(null);
    try {
      const supabase = createClient();
      const requestId = crypto.randomUUID();
      const items = cartEntries.map(([menu_item_id, quantity]) => ({
        menu_item_id,
        quantity,
      }));

      const { data, error: rpcErr } = await supabase.rpc('place_order', {
        p_session_id: sessionId,
        p_items: items,
        p_request_id: requestId,
      });

      if (rpcErr) throw rpcErr;
      const result = data as { order_id: string; total_paise: number };
      setLastOrder({ id: result.order_id, total: result.total_paise });
      setCart({});
    } catch (e: unknown) {
      console.error('place_order error:', e);
      const msg =
        e instanceof Error
          ? e.message
          : (e as { message?: string })?.message || JSON.stringify(e);
      setError(msg || 'Order failed');
    } finally {
      setPlacing(false);
    }
  };

  if (loading) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-neutral-50 text-neutral-600">
        Loading table menu...
      </main>
    );
  }

  if (error && menu.length === 0) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-neutral-50 p-6">
        <div className="bg-white border border-red-200 rounded-xl p-6 max-w-sm text-center">
          <p className="text-red-600 font-medium">{error}</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-neutral-50 pb-28">
      <header className="sticky top-0 z-10 bg-white border-b border-neutral-200 px-4 py-3 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-neutral-900">TableSide Menu</h1>
          <p className="text-xs text-neutral-500">Table token: {qrToken}</p>
        </div>
      </header>

      <div className="max-w-xl mx-auto p-4 space-y-4">
        {lastOrder && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-semibold text-emerald-900">Order placed!</p>
              <p className="text-emerald-700">
                Order ID: {lastOrder.id.slice(0, 8)} â€¢ â‚¹{(lastOrder.total / 100).toFixed(2)}
              </p>
            </div>
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {menu.map((item) => {
          const qty = cart[item.id] || 0;
          return (
            <div
              key={item.id}
              className="bg-white rounded-xl border border-neutral-200 p-4 flex flex-col gap-2 shadow-sm"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-semibold text-neutral-900">{item.name}</h2>
                    {item.is_deal && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
                        <Tag className="w-3 h-3" /> Deal
                      </span>
                    )}
                  </div>
                  {item.description && (
                    <p className="text-sm text-neutral-600 mt-0.5">{item.description}</p>
                  )}
                </div>
                <span className="font-semibold text-neutral-900 shrink-0">
                  â‚¹{(item.price_paise / 100).toFixed(0)}
                </span>
              </div>

              <div className="flex items-center gap-3 text-xs text-neutral-500 flex-wrap">
                {item.size_label && <span>{item.size_label}</span>}
                {item.prep_minutes != null && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" /> ~{Math.round(item.prep_minutes)} min
                  </span>
                )}
                {(item.spice_level ?? 0) > 0 && (
                  <span className="inline-flex items-center gap-0.5 text-orange-600">
                    {Array.from({ length: item.spice_level ?? 0 }).map((_, i) => (
                      <Flame key={i} className="w-3.5 h-3.5" />
                    ))}
                  </span>
                )}
                {item.allergens && item.allergens.length > 0 && (
                  <span className="text-rose-600">
                    Allergens: {item.allergens.join(', ')}
                  </span>
                )}
              </div>

              <div className="flex justify-end mt-1">
                {!item.is_available ? (
                  <span className="text-xs font-medium text-neutral-400">Sold out</span>
                ) : qty === 0 ? (
                  <button
                    onClick={() => updateQty(item.id, 1)}
                    className="px-4 py-1.5 rounded-lg bg-neutral-900 text-white text-sm font-medium hover:bg-neutral-800"
                  >
                    Add
                  </button>
                ) : (
                  <div className="flex items-center gap-3 border border-neutral-300 rounded-lg px-2 py-1">
                    <button
                      onClick={() => updateQty(item.id, -1)}
                      className="p-1 text-neutral-700 hover:bg-neutral-100 rounded"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="text-sm font-semibold w-4 text-center">{qty}</span>
                    <button
                      onClick={() => updateQty(item.id, 1)}
                      className="p-1 text-neutral-700 hover:bg-neutral-100 rounded"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {cartCount > 0 && (
        <div className="fixed bottom-0 inset-x-0 bg-white border-t border-neutral-200 p-4 shadow-lg">
          <div className="max-w-xl mx-auto flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-5 h-5 text-neutral-800" />
              <div className="text-sm">
                <p className="font-semibold text-neutral-900">
                  {cartCount} {cartCount === 1 ? 'item' : 'items'}
                </p>
                <p className="text-neutral-600">â‚¹{(cartTotalPaise / 100).toFixed(2)}</p>
              </div>
            </div>
            <button
              onClick={handlePlaceOrder}
              disabled={placing}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 text-white font-semibold text-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              {placing ? 'Placing...' : 'Place Order'}
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

