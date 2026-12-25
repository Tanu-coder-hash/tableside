'use client';
import { useState } from 'react';
import { ScanLine, Camera, ImageIcon } from 'lucide-react';
import '@/modules/dining/dining.css';

export default function Home() {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  async function scan(file: File) {
    setBusy(true);
    setMessage('');
    try {
      const { default: decode } = await import('jsqr');
      const image = await createImageBitmap(file);
      const canvas = document.createElement('canvas'),
        scale = Math.min(1, 1700 / Math.max(image.width, image.height));
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      image.close();
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = decode(pixels.data, pixels.width, pixels.height);
      if (!code) throw Error();
      const url = new URL(code.data);
      if (url.origin !== location.origin || !/^\/t\/[^/]+\/?$/.test(url.pathname)) throw Error();
      location.assign(url.pathname);
    } catch {
      setMessage(
        'Couldn’t read a table code for this site. Try your phone camera or ask a waiter.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="dining scan-home">
      <div className="wrap">
        <div className="wordmark">
          <span />
          <b>TableSide</b>
        </div>
        <div className="welcome">
          <div className="feast" />
          <div className="welcome-copy">
            <div className="overline">
              <ScanLine size={22} /> Dine in
            </div>
            <h1>
              Scan your <em>table QR</em>
            </h1>
            <p>
              Open your camera, point it at the code on your table and tap the link to see the menu.
            </p>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              {['Take QR photo', 'Choose from gallery'].map((label, i) => (
                <label
                  key={label}
                  className={i === 0 ? 'btn honey' : 'btn'}
                  style={{ position: 'relative', overflow: 'hidden' }}
                >
                  {i === 0 ? <Camera size={19} /> : <ImageIcon size={19} />}
                  {busy && !i ? 'Reading code…' : label}
                  <input
                    type="file"
                    accept="image/*"
                    capture={i === 0 ? 'environment' : undefined}
                    disabled={busy}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      opacity: 0,
                      cursor: 'pointer',
                    }}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void scan(file);
                      e.target.value = '';
                    }}
                  />
                </label>
              ))}
            </div>
          </div>
        </div>
        {message && (
          <p role="alert" className="warning">
            {message}
          </p>
        )}
      </div>
    </main>
  );
}
