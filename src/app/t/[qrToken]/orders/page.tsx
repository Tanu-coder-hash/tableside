import Dining from '@/modules/dining/Dining';
export const instant = false;
export default async function Page({ params }: { params: Promise<{ qrToken: string }> }) {
  const { qrToken } = await params;
  return <Dining key={qrToken} token={qrToken} initial="orders" />;
}
