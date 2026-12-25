import { Utensils } from 'lucide-react';
export default function Photo({ index }: { index: number | null }) {
  if (!index)
    return (
      <span className="food-photo empty-photo">
        <Utensils />
      </span>
    );
  const n = index - 1;
  return (
    <span
      className="food-photo"
      aria-hidden="true"
      style={{
        backgroundPosition: ((n % 4) * 100) / 3 + '% ' + (Math.floor(n / 4) * 100) / 3 + '%',
      }}
    />
  );
}
