'use client';
import { Star, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { createClient } from '@/shared/supabase/client';
import './dining.css';

export default function Feedback({
  session,
  code,
  close,
}: {
  session?: string;
  code?: string;
  close?: () => void;
}) {
  const [rating, setRating] = useState(5),
    [result, setResult] = useState<{ review_url?: string | null }>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  if (result)
    return (
      <div className="end">
        <Sparkles />
        We appreciate your feedback.
        {result.review_url && (
          <a className="underline" href={result.review_url} target="_blank" rel="noreferrer">
            Share a review on Google
          </a>
        )}
        {close && (
          <button className="btn" onClick={close}>
            Done
          </button>
        )}
      </div>
    );
  return (
    <form
      className="details-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError('');
        try {
          const { data, error } = await createClient().rpc('submit_feedback', {
            ...(session ? { p_session: session } : { p_code: code }),
            p_rating: rating,
            p_comment: String(new FormData(e.currentTarget).get('comment') || ''),
          });
          if (error || !data) {
            setError(
              code
                ? 'This link is invalid, expired or already used.'
                : error?.message || 'Could not save review.',
            );
            return;
          }
          setResult(data as { review_url?: string | null });
        } catch {
          setError('Could not save your review. Check your connection.');
        } finally {
          setBusy(false);
        }
      }}
    >
      <p>How was your meal?</p>
      <div className="stars">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            type="button"
            key={n}
            aria-pressed={rating === n}
            onClick={() => setRating(n)}
            aria-label={n + ' stars'}
          >
            <Star size={32} fill={rating >= n ? 'currentColor' : 'none'} />
          </button>
        ))}
      </div>
      <textarea
        aria-label="Your feedback"
        name="comment"
        maxLength={1000}
        placeholder="Tell us about your experience"
        rows={4}
      />
      {error && <p role="alert">{error}</p>}
      <button className="btn" disabled={busy}>
        Send feedback
      </button>
    </form>
  );
}
