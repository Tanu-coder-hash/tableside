import { useState, type FormEvent } from 'react';
import { Plus, Pencil, Search, X, Activity } from 'lucide-react';
import type { Tables } from '@/shared/types/database';
import Owner from './Owner';
import Photo from '@/modules/dining/Photo';
import { money, type Props } from './api';

type Dish = Tables<'menu_items'>;
type Station = Tables<'stations'>;
export default function Menu({ board, profile, db, run }: Props) {
  const { stations, menu, pulse } = board;
  const [dish, setDish] = useState<Dish | null>();
  const [station, setStation] = useState<Station | null>();
  const [search, setSearch] = useState('');
  const restaurant_id = profile.restaurant_id;
  async function saveDish(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const field = (name: string) => String(f.get(name) ?? '').trim();
    const stock = field('stock') === '' ? null : Number(field('stock'));
    const values = {
      restaurant_id,
      ...(dish && dish.stock === stock ? {} : { stock }),
      name: field('name'),
      cuisine: field('cuisine'),
      category: field('category'),
      vegetarian: field('diet') === '' ? null : field('diet') === 'veg',
      popular: f.has('popular'),
      photo: field('photo') ? Number(field('photo')) : null,
      description: field('description') || null,
      price_paise: Math.round(Number(field('price')) * 100),
      station_id: field('station') || null,
      size_label: field('size'),
      spice_level: Number(field('spice')),
      is_deal: f.has('deal'),
      allergens: field('allergens')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
      ...(dish && Number(field('prep')) === dish.prep_minutes
        ? {}
        : { prep_minutes: Number(field('prep')) }),
    };
    const ok = await run(() => {
      const q = db.from('menu_items');
      if (!dish) return q.insert(values).select('id').single().throwOnError();
      let write = q.update(values).eq('id', dish.id);
      if (dish.stock !== stock)
        write = dish.stock === null ? write.is('stock', null) : write.eq('stock', dish.stock);
      return write
        .select('id')
        .maybeSingle()
        .throwOnError()
        .then(({ data }) => {
          if (!data)
            throw Error('Stock changed while editing. Reopen the dish to check the latest count.');
        });
    });
    if (ok) setDish(undefined);
  }
  async function saveStation(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const values = {
      restaurant_id,
      name: String(f.get('name')).trim(),
      cooks: Number(f.get('cooks')),
    };
    const ok = await run(() => {
      const q = db.from('stations');
      return (station ? q.update(values).eq('id', station.id) : q.insert(values))
        .select('id')
        .single()
        .throwOnError();
    });
    if (ok) setStation(undefined);
  }
  const filtered = menu.filter((m) => m.name.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <>
      <div className="line hero">
        <h1>Menu manager</h1>
        <button onClick={() => setDish(null)}>
          <Plus size={17} />
          Add dish
        </button>
      </div>
      <Owner db={db} board={board} run={run} />
      <div className="floor-grid">
        <div className="stack">
          {dish !== undefined && (
            <form className="panel stack" key={dish?.id ?? 'create'} onSubmit={saveDish}>
              <div className="line">
                <h2>{dish ? 'Edit dish' : 'New dish'}</h2>
                <button
                  type="button"
                  className="icon"
                  aria-label="Dismiss editor"
                  onClick={() => setDish(undefined)}
                >
                  <X size={18} />
                </button>
              </div>
              <label>
                Dish name
                <input required maxLength={90} name="name" defaultValue={dish?.name} />
              </label>
              <label>
                Description
                <input name="description" defaultValue={dish?.description ?? ''} />
              </label>
              <div className="pairs">
                <label>
                  Cuisine
                  <select name="cuisine" defaultValue={dish?.cuisine ?? 'North Indian'}>
                    {['North Indian', 'South Indian', 'Indian'].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Category
                  <select name="category" defaultValue={dish?.category ?? 'Mains'}>
                    {[
                      'Breakfast',
                      'Meals',
                      'Starters',
                      'Mains',
                      'Breads',
                      'Drinks',
                      'Desserts',
                    ].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Diet
                  <select
                    name="diet"
                    defaultValue={
                      dish?.vegetarian == null ? '' : dish.vegetarian ? 'veg' : 'nonveg'
                    }
                  >
                    <option value="">Unspecified</option>
                    <option value="veg">Vegetarian</option>
                    <option value="nonveg">Non-vegetarian</option>
                  </select>
                </label>
                <label>
                  Photo
                  <select name="photo" defaultValue={dish?.photo ?? ''}>
                    <option value="">No photo</option>
                    {[
                      'Butter chicken',
                      'Paneer tikka',
                      'Dosa',
                      'Biryani',
                      'Thali',
                      'Idli',
                      'Vada',
                      'Chole',
                      'Dal',
                      'Naan',
                      'Paratha',
                      'Paneer curry',
                      'Lassi',
                      'Lime soda',
                      'Gulab jamun',
                      'Coffee',
                    ].map((s, i) => (
                      <option key={s} value={i + 1}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Price (₹)
                  <input
                    name="price"
                    type="number"
                    required
                    step="0.01"
                    min="0"
                    max="100000"
                    defaultValue={dish ? dish.price_paise / 100 : ''}
                  />
                </label>
                <label>
                  Prep (minutes)
                  <input
                    name="prep"
                    type="number"
                    min="0.01"
                    max="999"
                    step="0.01"
                    required
                    defaultValue={dish?.prep_minutes ?? 10}
                  />
                </label>
                <label>
                  Portions remaining
                  <input
                    name="stock"
                    type="number"
                    min="0"
                    max="1000000"
                    step="1"
                    defaultValue={dish?.stock ?? ''}
                    placeholder="Unlimited"
                  />
                </label>
                <label>
                  Station
                  <select name="station" defaultValue={dish?.station_id ?? ''}>
                    <option value="">General</option>
                    {stations.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Portion
                  <input name="size" defaultValue={dish?.size_label ?? 'Regular'} />
                </label>
                <label>
                  Spice (0–3)
                  <input
                    type="number"
                    min="0"
                    max="3"
                    name="spice"
                    required
                    defaultValue={dish?.spice_level ?? 0}
                  />
                </label>
                <label>
                  Allergens
                  <input
                    name="allergens"
                    placeholder="Milk, nuts"
                    defaultValue={dish?.allergens?.join(', ')}
                  />
                </label>
              </div>
              <div className="line">
                <label className="actions">
                  <input type="checkbox" name="popular" defaultChecked={dish?.popular} />
                  Popular
                </label>
                <label className="actions">
                  <input type="checkbox" name="deal" defaultChecked={!!dish?.is_deal} />
                  Feature as deal
                </label>
                <button>Save dish</button>
              </div>
            </form>
          )}
          <section className="panel">
            <div className="line">
              <h2>Dishes · {menu.length}</h2>
              <label className="search">
                <Search size={16} />
                <input
                  aria-label="Search dishes"
                  placeholder="Search dishes"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
            </div>
            {!filtered.length && <p className="empty">No dishes found</p>}
            {filtered.map((m) => (
              <div className="line menu-row" key={m.id}>
                <div className="actions">
                  <div className="mini">
                    <Photo index={m.photo} />
                  </div>
                  <div>
                    <strong>{m.name}</strong>
                    <small>
                      {stations.find((s) => s.id === m.station_id)?.name ?? 'General'} ·{' '}
                      {money(m.price_paise)} {m.stock !== null && ' · ' + m.stock + ' left'}
                      {pulse.has(m.id) && ' · ' + pulse.get(m.id)?.estimate_minutes + ' min now'}
                    </small>
                  </div>
                </div>
                <div className="actions">
                  <button
                    className={'toggle ' + (m.is_available ? '' : 'sold')}
                    role="switch"
                    aria-checked={!!m.is_available}
                    aria-label={'Availability of ' + m.name}
                    onClick={() =>
                      run(() =>
                        db
                          .from('menu_items')
                          .update({ is_available: !m.is_available })
                          .eq('id', m.id)
                          .select('id')
                          .single()
                          .throwOnError(),
                      )
                    }
                  >
                    {m.is_available ? 'Available' : 'Sold out'}
                  </button>
                  <button
                    className="icon"
                    aria-label={'Edit ' + m.name}
                    onClick={() => {
                      setDish(m);
                      window.scrollTo({ top: 0 });
                    }}
                  >
                    <Pencil size={16} />
                  </button>
                </div>
              </div>
            ))}
          </section>
        </div>
        <section className="panel stack">
          <div className="line">
            <h2>Kitchen Pulse</h2>
            <Activity size={20} />
          </div>
          <p>Station wait before a new dish can start. Adjust the number of cooks on duty.</p>
          {[...stations, { id: '', name: 'General', cooks: 1 }].map((s) => {
            const item = menu.find((m) => (m.station_id ?? '') === s.id && pulse.has(m.id));
            return (
              <div className="line" key={s.id}>
                <div>
                  <strong>{s.name}</strong>
                  <small>
                    {s.cooks} {s.cooks === 1 ? 'cook' : 'cooks'}
                  </small>
                </div>
                <div className="actions">
                  {item ? Math.ceil(pulse.get(item.id)!.station_wait) + ' min' : '—'}
                  {s.id && (
                    <button
                      className="icon"
                      aria-label={'Edit station ' + s.name}
                      onClick={() => setStation(stations.find((row) => row.id === s.id))}
                    >
                      <Pencil size={15} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {station === undefined ? (
            <button className="light" onClick={() => setStation(null)}>
              <Plus size={16} />
              Add station
            </button>
          ) : (
            <form className="stack" onSubmit={saveStation} key={station?.id ?? 'create'}>
              <label>
                Station name
                <input name="name" required maxLength={60} defaultValue={station?.name} />
              </label>
              <label>
                Parallel cooks
                <input
                  name="cooks"
                  required
                  type="number"
                  min="1"
                  max="100"
                  defaultValue={station?.cooks ?? 1}
                />
              </label>
              <div className="actions">
                <button>Save station</button>
                <button className="plain" type="button" onClick={() => setStation(undefined)}>
                  Cancel
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </>
  );
}
