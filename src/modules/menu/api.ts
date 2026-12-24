import { createClient } from '@/shared/supabase/client';

export interface MenuItem {
  id: string;
  restaurant_id: string;
  name: string;
  description: string | null;
  price_paise: number;
  spice_level: number | null;
  allergens: string[] | null;
  is_available: boolean | null;
  is_deal: boolean | null;
  prep_minutes: number | null;
  size_label: string | null;
}

export async function joinTableSession(qrToken: string, displayName = 'Guest') {
  const supabase = createClient();

  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    const { error: authErr } = await supabase.auth.signInAnonymously();
    if (authErr) throw authErr;
  }

  const { data, error } = await supabase.rpc('join_table', {
    p_qr_token: qrToken,
    p_display_name: displayName,
  });

  if (error) throw error;
  return data as { session_id: string; restaurant_id: string; table_id: string };
}

export async function fetchMenu(restaurantId: string): Promise<MenuItem[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('menu_items')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .order('is_deal', { ascending: false })
    .order('name', { ascending: true });

  if (error) throw error;
  return (data ?? []) as MenuItem[];
}