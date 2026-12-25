import Feedback from '@/modules/dining/Feedback';
export const instant = false;
export const metadata = {
  title: 'TableSide · Rate your visit',
  robots: { index: false, follow: false },
  referrer: 'no-referrer' as const,
};
export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return (
    <main className="dining scan-home">
      <section className="wrap" style={{ maxWidth: 470 }}>
        <div className="wordmark">
          <span />
          <b>TableSide</b>
        </div>
        <h2>Rate your visit</h2>
        <div className="mt-6">
          <Feedback code={code} />
        </div>
      </section>
    </main>
  );
}
