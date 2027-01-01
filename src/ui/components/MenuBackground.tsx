import { useEffect, useRef } from 'react';

/**
 * Lightweight animated menu backdrop: a stylised night-stadium gradient with
 * drifting floodlight beams and a subtle pitch perspective — drawn on a 2D canvas
 * so it costs almost nothing next to the WebGL match renderer.
 */
export function MenuBackground({ accent = '#2ee6a6', reduceMotion = false }: { accent?: string; reduceMotion?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    let t = 0;
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(canvas.clientWidth * dpr);
      canvas.height = Math.floor(canvas.clientHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const draw = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#040810');
      sky.addColorStop(0.55, '#0a1524');
      sky.addColorStop(1, '#05263a');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Pitch.
      const hy = h * 0.62;
      const grass = ctx.createLinearGradient(0, hy, 0, h);
      grass.addColorStop(0, '#0d3d1f');
      grass.addColorStop(1, '#0a2a17');
      ctx.fillStyle = grass;
      ctx.beginPath();
      ctx.moveTo(0, hy);
      ctx.lineTo(w, hy);
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.fill();
      // Perspective stripes.
      for (let i = 0; i < 12; i++) {
        const z = i / 12;
        const y = hy + (h - hy) * z * z;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
        ctx.fillRect(0, y, w, (h - hy) * 0.14 * (z + 0.3));
      }
      // Halfway arc.
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(w / 2, h, w * 0.26, (h - hy) * 0.9, 0, Math.PI, Math.PI * 2);
      ctx.stroke();

      // Floodlight beams.
      const beams = 4;
      for (let i = 0; i < beams; i++) {
        const bx = (w / (beams + 1)) * (i + 1);
        const sway = reduceMotion ? 0 : Math.sin(t * 0.0004 + i) * 30;
        const g = ctx.createLinearGradient(bx + sway, 0, bx - sway, hy);
        g.addColorStop(0, 'rgba(255,245,220,0.12)');
        g.addColorStop(1, 'rgba(255,245,220,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(bx - 12 + sway, 0);
        ctx.lineTo(bx + 12 + sway, 0);
        ctx.lineTo(bx + 90 - sway, hy);
        ctx.lineTo(bx - 90 - sway, hy);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,248,230,0.9)';
        ctx.fillRect(bx - 3 + sway, 4, 6, 6);
      }

      // Accent glow.
      const glow = ctx.createRadialGradient(w * 0.5, hy, 0, w * 0.5, hy, w * 0.5);
      glow.addColorStop(0, hexA(accent, 0.12));
      glow.addColorStop(1, hexA(accent, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      // Vignette.
      const vg = ctx.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, h * 0.8);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, 'rgba(0,0,0,0.55)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, w, h);

      if (!reduceMotion) raf = requestAnimationFrame((ts) => {
        t = ts;
        draw();
      });
    };
    draw();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [accent, reduceMotion]);

  return <canvas ref={ref} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 0 }} />;
}

function hexA(hex: string, a: number): string {
  const v = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${a})`;
}
