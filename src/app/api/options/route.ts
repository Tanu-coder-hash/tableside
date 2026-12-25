import { connection } from 'next/server';
import { feedbackBase } from '@/modules/billing/messages';
import { admin, onlineAt, capabilities } from '@/modules/billing/server';
export async function GET(req: Request) {
  await connection();
  const enabled = onlineAt(new URL(req.url).searchParams.get('restaurant'));
  const online = enabled && (await admin().rpc('checkout_ready')).data === true;
  return Response.json(
    {
      ...capabilities(),
      feedback: !!feedbackBase(),
      online,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
