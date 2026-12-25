import { useEffect, useState } from 'react';
import { Download, Plus, Printer, ExternalLink } from 'lucide-react';
import type { Props } from './api';

function Code({
  url,
  label,
  name,
  replace,
}: {
  url: string;
  label: string;
  name: string;
  replace?: () => void;
}) {
  const [code, setCode] = useState(''),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    import('qrcode')
      .then((q) =>
        q.toDataURL(url, {
          margin: 4,
          width: 720,
          errorCorrectionLevel: 'M',
          color: { dark: '#123428', light: '#ffffff' },
        }),
      )
      .then((src) => {
        if (active) setCode(src);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [url]);
  return (
    <article className="panel table-code">
      <div className="kicker">{name}</div>
      <h2>{label}</h2>
      {code ? (
        <div
          className="qr"
          role="img"
          aria-label={'QR code for ' + label}
          style={{ backgroundImage: 'url(' + code + ')' }}
        />
      ) : (
        <p>{failed ? 'Unable to generate code' : 'Creating QR…'}</p>
      )}
      <b>Scan to order</b>
      <div className="actions">
        <a href={url} target="_blank" rel="noreferrer">
          <ExternalLink size={16} />
          Open
        </a>
        {code && (
          <a href={code} download={label + '.png'}>
            <Download size={16} />
            Save QR
          </a>
        )}
      </div>
      <div className="actions">
        {replace && (
          <button type="button" className="plain" onClick={replace}>
            Replace code
          </button>
        )}
      </div>
    </article>
  );
}
export default function Tables({ board, profile, db, run }: Props) {
  const [base, setBase] = useState(
    () => process.env.NEXT_PUBLIC_DINING_URL || window.location.origin,
  );
  const [title, setTitle] = useState(profile.restaurants?.name ?? '');
  const [label, setLabel] = useState('');
  let origin = '';
  try {
    const url = new URL(base);
    if (['https:', 'http:'].includes(url.protocol)) origin = url.origin;
  } catch {}
  return (
    <>
      <div className="line hero">
        <h1>Table QR codes</h1>
        <button disabled={!origin} onClick={() => window.print()}>
          <Printer size={16} />
          Print codes
        </button>
      </div>
      <form
        className="panel columns qr-settings"
        onSubmit={async (e) => {
          e.preventDefault();
          await run(() =>
            db
              .from('restaurants')
              .update({ name: title.trim() })
              .eq('id', profile.restaurant_id)
              .select('id')
              .single()
              .throwOnError(),
          );
        }}
      >
        <label>
          Restaurant name
          <input required maxLength={42} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <button disabled={!title.trim() || title.trim() === profile.restaurants?.name}>
          Save name
        </button>
      </form>
      <div className="panel columns qr-settings">
        <div>
          <label>
            Guest website address
            <input
              type="url"
              value={base}
              onChange={(e) => setBase(e.target.value)}
              placeholder="https://yourhotel.example"
            />
          </label>
          {!origin ? (
            <p role="alert">Enter a valid address.</p>
          ) : /localhost|127\.0\.0\.1/.test(origin) ? (
            <p className="danger">
              Phones cannot open localhost. Enter the Network URL from the Next.js terminal or your
              deployed address.
            </p>
          ) : (
            <p>Scan one code on a guest phone before printing the set.</p>
          )}
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await run(() =>
                db
                  .from('tables')
                  .insert({ restaurant_id: profile.restaurant_id, label: label.trim() })
                  .throwOnError(),
              )
            )
              setLabel('');
          }}
        >
          <label>
            New table label
            <input
              required
              maxLength={40}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Table 10"
            />
          </label>
          <button
            disabled={
              !label.trim() ||
              board.seats.some((t) => t.label.toLowerCase() === label.trim().toLowerCase())
            }
          >
            <Plus size={16} />
            Add table
          </button>
        </form>
      </div>
      <div className="qr-grid">
        {origin &&
          board.seats.map((t) => (
            <Code
              key={origin + t.qr_token}
              replace={
                t.session
                  ? undefined
                  : () => {
                      if (
                        window.confirm(
                          'Replace the code for ' +
                            t.label +
                            '? Its old link and printout will stop working.',
                        )
                      )
                        void run(() =>
                          db
                            .rpc('replace_qr', { p_table: t.id, p_current: t.qr_token })
                            .throwOnError(),
                        );
                    }
              }
              url={origin + '/t/' + encodeURIComponent(t.qr_token)}
              label={t.label}
              name={profile.restaurants?.name || 'TableSide'}
            />
          ))}
      </div>
    </>
  );
}
