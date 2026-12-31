import { useEffect, useRef } from 'react';
import { GATE_POS, MAP_WALLS, WORLD_HALF } from '../game/map';
import { HudSnapshot } from '../game/types';

interface MinimapProps {
  hud: HudSnapshot;
}

export function Minimap({ hud }: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    const span = WORLD_HALF * 2;
    const scale = size / span;
    const toX = (wx: number) => (wx + WORLD_HALF) * scale;
    const toY = (wz: number) => (wz + WORLD_HALF) * scale;

    ctx.clearRect(0, 0, size, size);

    // Deep midnight-navy academy floor backing
    ctx.fillStyle = 'rgba(8, 16, 36, 0.94)';
    ctx.fillRect(0, 0, size, size);

    // Walls
    for (const w of MAP_WALLS) {
      if (w.kind === 'low_desk' || w.kind === 'counter' || w.kind === 'pc_desk') {
        ctx.fillStyle = w.kind === 'pc_desk' ? 'rgba(56, 189, 248, 0.42)' : 'rgba(148, 163, 184, 0.34)';
      } else if (w.kind === 'bars' || w.kind === 'fence') {
        ctx.fillStyle = 'rgba(252, 218, 105, 0.52)';
      } else {
        ctx.fillStyle = 'rgba(226, 234, 248, 0.82)';
      }
      ctx.fillRect(
        toX(w.x - w.w * 0.5),
        toY(w.z - w.d * 0.5),
        Math.max(1.5, w.w * scale),
        Math.max(1.5, w.d * scale),
      );
    }

    // Main Gate indicator
    ctx.fillStyle = hud.gateOpen ? '#22c55e' : '#f74964';
    ctx.fillRect(toX(GATE_POS.x - 3.0), toY(GATE_POS.z - 0.5), 6.0 * scale, Math.max(3, 1.0 * scale));

    // Steel Almirah lockers
    ctx.fillStyle = '#60a5fa';
    for (const l of hud.lockers) {
      ctx.fillRect(toX(l.x) - 2.5, toY(l.z) - 2.5, 5, 5);
    }

    // Pickups
    for (const p of hud.pickups) {
      const px = toX(p.x);
      const py = toY(p.z);
      if (p.kind === 'key') {
        ctx.fillStyle = '#fcda69';
        ctx.beginPath();
        ctx.moveTo(px, py - 4.5);
        ctx.lineTo(px + 4.5, py);
        ctx.lineTo(px, py + 4.5);
        ctx.lineTo(px - 4.5, py);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'samosa') {
        ctx.fillStyle = '#fb923c';
        ctx.beginPath();
        ctx.arc(px, py, 2.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(px - 2, py - 2, 4, 4);
      }
    }

    // Teachers
    for (const t of hud.teachers) {
      const tx = toX(t.x);
      const ty = toY(t.z);
      ctx.fillStyle = t.state === 'chase' ? '#f74964' : t.state === 'investigate' ? '#fcda69' : t.color;
      ctx.beginPath();
      ctx.arc(tx, ty, 3.8, 0, Math.PI * 2);
      ctx.fill();

      // Heading tick
      const hx = tx + Math.sin(t.yaw ?? 0) * 6;
      const hy = ty + Math.cos(t.yaw ?? 0) * 6;
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(hx, hy);
      ctx.stroke();
    }

    // Player arrow
    const plx = toX(hud.player.x);
    const ply = toY(hud.player.z);
    ctx.save();
    ctx.translate(plx, ply);
    // Player forward vector is (-sin(yaw), -cos(yaw))
    ctx.rotate(-hud.player.yaw);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -5.5);
    ctx.lineTo(4, 4.5);
    ctx.lineTo(0, 2.2);
    ctx.lineTo(-4, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }, [hud]);

  return (
    <div
      className="border border-[#d91e2a]/55 bg-[#121923]/90 p-1.5"
      style={{ borderRadius: 6 }}
    >
      <canvas ref={canvasRef} width={144} height={144} className="block rounded-sm" />
      <div className="mt-1 flex items-center justify-between px-0.5 text-[10px] font-medium text-slate-200">
        <span>{hud.zoneLabel}</span>
        <span className="text-[#fde047]">Gate ↑</span>
      </div>
    </div>
  );
}
