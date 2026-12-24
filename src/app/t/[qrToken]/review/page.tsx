'use client';


import { useEffect, useState, use } from 'react';
import Link from 'next/link';
import { ArrowLeft, Star, CheckCircle2 } from 'lucide-react';
import { createClient } from '@/shared/supabase/client';
import { joinTableSession } from '@/modules/menu/api';

export default function GuestReviewPage({
  params,
}: {
  params: Promise<{ qrToken: string }>;
}) {
  const { qrToken } = use(params);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [restaurantId, setRestaurantId] = useState<string | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const joined = await joinTableSession(qrToken);
        if (!active) return;
        setSessionId(joined.session_id);

        if ('restaurant_id' in joined && joined.restaurant_id) {
          setRestaurantId(joined.restaurant_id as string);
        } else {
          const supabase = createClient();
          const { data } = await supabase
            .from('table_sessions')
            .select('restaurant_id')
            .eq('id', joined.session_id)
            .single();
          if (active && data?.restaurant_id) {
            setRestaurantId(data.restaurant_id);
          }
        }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : 'Failed to join table');
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [qrToken]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionId || !restaurantId) {
      setError('Missing table or restaurant info. Please refresh and try again.');
      return;
    }

    setSubmitting(true);
    setError(null);
    const supabase = createClient();

    const { error: insertErr } = await supabase.from('reviews').insert({
      session_id: sessionId,
      restaurant_id: restaurantId,
      rating,
      comment: comment.trim() || null,
    });

    if (insertErr) {
      setError(insertErr.message);
    } else {
      setSubmitted(true);
    }
    setSubmitting(false);
  };

  return (
    <main className="min-h-screen bg-neutral-50 pb-12">
      <header className="sticky top-0 z-10 bg-white border-b border-neutral-200 px-4 py-3 flex items-center gap-3">
        <Link href={`/t/${qrToken}`} className="p-1.5 rounded-lg hover:bg-neutral-100">
          <ArrowLeft className="w-5 h-5 text-neutral-700" />
        </Link>
        <div>
          <h1 className="text-lg font-bold text-neutral-900">Rate Your Experience</h1>
          <p className="text-xs text-neutral-500">Table token: {qrToken}</p>
        </div>
      </header>

      <div className="max-w-xl mx-auto p-4">
        {submitted ? (
          <div className="bg-white border border-neutral-200 rounded-xl p-8 text-center space-y-3">
            <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
            <h2 className="text-lg font-bold text-neutral-900">Thank you for your feedback!</h2>
            <p className="text-sm text-neutral-500">Your {rating}-star review has been saved.</p>
            <Link
              href={`/t/${qrToken}`}
              className="inline-block mt-2 px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700"
            >
              Back to Menu
            </Link>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="bg-white border border-neutral-200 rounded-xl p-6 space-y-5"
          >
            {error && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700">
                {error}
              </div>
            )}

            <div className="space-y-2 text-center">
              <p className="text-sm font-medium text-neutral-800">How was your meal?</p>
              <div className="flex items-center justify-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    className="p-1 focus:outline-none"
                    aria-label={`Rate ${star} stars`}
                  >
                    <Star
                      className={`w-8 h-8 ${
                        star <= rating
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-neutral-300'
                      }`}
                    />
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="comment" className="text-sm font-medium text-neutral-800">
                Comments (optional)
              </label>
              <textarea
                id="comment"
                rows={4}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Tell us what you loved or what we can improve..."
                className="w-full rounded-xl border border-neutral-300 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || !sessionId || !restaurantId}
              className="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-semibold text-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              {submitting ? 'Submitting...' : 'Submit Review'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}


