'use client';
import { useEffect, useRef } from 'react';

// The face is drawn at runtime so each table gets a distinct, readable brass token.
export default function TableCoin({ label }: { label: string }) {
  const target = useRef<HTMLDivElement>(null);
  const number = label.replace(/^table\s*/i, '');
  useEffect(() => {
    const root = target.current;
    if (!root || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let disposed = false,
      clean = () => {};
    import('three')
      .then((T) => {
        if (disposed) return;
        const canvas = document.createElement('canvas');
        if (!canvas.getContext('webgl2', { alpha: true, antialias: true })) return;
        const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
        renderer.setSize(300, 300, false);
        const scene = new T.Scene(),
          camera = new T.PerspectiveCamera(31, 1, 0.1, 50);
        camera.position.z = 4.35;
        const coin = new T.Group();
        scene.add(coin);
        const paper = document.createElement('canvas');
        paper.width = paper.height = 512;
        const c = paper.getContext('2d')!;
        c.translate(256, 256);
        c.rotate(-Math.PI / 2);
        const grad = c.createLinearGradient(-195, -200, 195, 200);
        grad.addColorStop(0, '#ffe7a2');
        grad.addColorStop(0.45, '#f8c66d');
        grad.addColorStop(1, '#de913f');
        c.fillStyle = grad;
        c.fillRect(-256, -256, 512, 512);
        c.strokeStyle = '#905320';
        c.lineWidth = 3;
        for (const radius of [218, 226]) {
          c.beginPath();
          c.arc(0, 0, radius, 0, Math.PI * 2);
          c.stroke();
        }
        c.fillStyle = '#41290d';
        c.textAlign = 'center';
        c.font = 'bold 44px sans-serif';
        c.fillText('T A B L E', 0, -48);
        c.font = 'bold ' + Math.min(162, Math.floor(525 / number.length)) + 'px Georgia';
        c.fillText(number, 0, 95);
        c.font = '42px serif';
        c.fillText('✦', 0, 165);
        const tex = new T.CanvasTexture(paper);
        tex.colorSpace = T.SRGBColorSpace;
        const face = new T.MeshPhongMaterial({ map: tex, shininess: 20, specular: 0x51452a });
        const edge = new T.MeshStandardMaterial({
          color: 0xdf953f,
          metalness: 0.32,
          roughness: 0.4,
        });
        const cylinder = new T.CylinderGeometry(1, 1, 0.135, 96);
        cylinder.rotateX(Math.PI / 2);
        coin.add(new T.Mesh(cylinder, [edge, face, edge]));
        const rim = new T.TorusGeometry(0.96, 0.034, 10, 100);
        const ring = new T.Mesh(rim, edge);
        ring.position.z = 0.07;
        coin.add(ring);
        const light = new T.DirectionalLight(0xfff5da, 2);
        light.position.set(-2, 4, 5);
        scene.add(light, new T.AmbientLight(0xffffff, 1.7));
        let raf = 0,
          start = performance.now(),
          hover = false;
        const play = () => {
          hover = true;
          start = performance.now();
          cancelAnimationFrame(raf);
          draw();
        };
        const draw = () => {
          const t = Math.min(1, (performance.now() - start) / (hover ? 1250 : 2000));
          coin.rotation.set(
            -0.13 + 0.18 * Math.sin(t * Math.PI),
            -0.2 + (hover ? Math.PI * 2 * (1 - Math.pow(1 - t, 3)) : -1.4 * (1 - t) ** 4),
            -0.12,
          );
          renderer.render(scene, camera);
          if (t < 1) raf = requestAnimationFrame(draw);
        };
        root.appendChild(canvas);
        root.addEventListener('pointerenter', play);
        draw();
        clean = () => {
          cancelAnimationFrame(raf);
          root.removeEventListener('pointerenter', play);
          canvas.remove();
          [tex, edge, face, rim, cylinder, renderer].forEach((x) => x.dispose());
        };
      })
      .catch(() => {});
    return () => {
      disposed = true;
      clean();
    };
  }, [number]);
  return (
    <div className="token" ref={target} aria-label={label}>
      <span>
        TABLE<b>{number}</b>
      </span>
    </div>
  );
}
