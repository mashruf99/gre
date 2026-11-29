'use client';

import { useEffect, useRef } from 'react';

/** Card suits drifting up behind the table. Off for reduced motion and hidden tabs. */
export function AmbientCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let frame = 0;
    const suits = ['♠', '♥', '♣', '♦'];
    const particles = Array.from({ length: window.innerWidth <= 1120 ? 8 : 22 }, () => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      s: 12 + Math.random() * 15,
      v: 0.15 + Math.random() * 0.3,
      a: Math.random() * 6,
    }));
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const color = getComputedStyle(document.documentElement).getPropertyValue('--primary');
      particles.forEach((p, i) => {
        p.y -= p.v;
        p.a += 0.002;
        if (p.y < -40) p.y = canvas.height + 30;
        ctx.save();
        ctx.translate(p.x + Math.sin(p.a) * 15, p.y);
        ctx.rotate(p.a);
        ctx.globalAlpha = 0.1;
        ctx.fillStyle = color;
        ctx.font = `${p.s}px serif`;
        ctx.fillText(suits[i % 4] ?? '♠', 0, 0);
        ctx.restore();
      });
      frame = requestAnimationFrame(draw);
    };
    const visibility = () => {
      cancelAnimationFrame(frame);
      if (!document.hidden) draw();
    };
    document.addEventListener('visibilitychange', visibility);
    draw();

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  return <canvas id="ambientCanvas" ref={ref} aria-hidden />;
}
