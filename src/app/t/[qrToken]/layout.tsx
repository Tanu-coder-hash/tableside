import { Suspense } from 'react';

export const instant = false;

export default function GuestTableLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-neutral-50 flex items-center justify-center text-neutral-500 text-sm">
          Loading...
        </div>
      }
    >
      {children}
    </Suspense>
  );
}
