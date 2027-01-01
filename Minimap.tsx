import { useEffect, useRef } from 'react';
import { GATE_POS, MAP_WALLS, WORLD_HALF } from './map';
import { HudSnapshot } from './types';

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

    const background = ctx.createLinearGradient(0, 0, size, size);
    background.addColorStop(0, '#0b1725');
    background.addColorStop(1, '#07101a');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, size, size);

    // Blueprint grid and school footprints
    ctx.save();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.08)';
    ctx.lineWidth = 0.7;
    for (let coord = -40; coord <= 40; coord += 8) {
      ctx.beginPath();
      ctx.moveTo(toX(coord), 0);
      ctx.lineTo(toX(coord), size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, toY(coord));
      ctx.lineTo(size, toY(coord));
      ctx.stroke();
    }

    const footprints = [
      { x1: -36, z1: -14, x2: -25, z2: 19, color: 'rgba(245, 158, 11, 0.13)' },
      { x1: 11, z1: -14, x2: 22, z2: 19, color: 'rgba(56, 189, 248, 0.13)' },
      { x1: 26.5, z1: -14, x2: 37.5, z2: 19, color: 'rgba(96, 165, 250, 0.12)' },
      { x1: -21, z1: -27, x2: 19, z2: -19, color: 'rgba(217, 30, 42, 0.17)' },
      { x1: -36, z1: 19, x2: -9, z2: 24, color: 'rgba(148, 163, 184, 0.12)' },
      { x1: -36, z1: 24, x2: -25, z2: 34.2, color: 'rgba(56, 189, 248, 0.15)' },
      { x1: -20, z1: 24, x2: -9, z2: 34.2, color: 'rgba(244, 114, 182, 0.14)' },
    ];
    for (const room of footprints) {
      ctx.fillStyle = room.color;
      ctx.fillRect(
        toX(room.x1),
        toY(room.z1),
        (room.x2 - room.x1) * scale,
        (room.z2 - room.z1) * scale,
      );
    }
    ctx.fillStyle = 'rgba(34, 197, 94, 0.09)';
    ctx.fillRect(toX(-21), toY(-14), 32 * scale, 33 * scale);

    ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1;
    ctx.strokeRect(toX(-38), toY(-41), 76 * scale, 75.4 * scale);
    ctx.restore();

    // Walls with a restrained cool glow
    for (const w of MAP_WALLS) {
      if (w.kind === 'low_desk' || w.kind === 'counter' || w.kind === 'pc_desk') {
        ctx.fillStyle = w.kind === 'pc_desk' ? 'rgba(56, 189, 248, 0.66)' : 'rgba(148, 163, 184, 0.5)';
      } else if (w.kind === 'bars' || w.kind === 'fence') {
        ctx.fillStyle = 'rgba(250, 204, 21, 0.7)';
      } else if (w.kind === 'open_window_wall' || w.kind === 'glass_wall') {
        ctx.fillStyle = 'rgba(125, 211, 252, 0.74)';
      } else {
        ctx.fillStyle = 'rgba(226, 232, 240, 0.92)';
      }
      ctx.fillRect(
        toX(w.x - w.w * 0.5),
        toY(w.z - w.d * 0.5),
        Math.max(1.5, w.w * scale),
        Math.max(1.5, w.d * scale),
      );
    }

    // Main gate glow and north marker
    ctx.save();
    ctx.shadowColor = hud.gateOpen ? '#4ade80' : '#fb7185';
    ctx.shadowBlur = 7;
    ctx.fillStyle = hud.gateOpen ? '#4ade80' : '#fb7185';
    ctx.fillRect(toX(GATE_POS.x - 3.0), toY(GATE_POS.z - 0.5), 6.0 * scale, Math.max(3, 1.0 * scale));
    ctx.restore();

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
      ctx.fillStyle = t.state === 'chase' ? '#fb7185' : t.state === 'investigate' ? '#fbbf24' : t.color;
      ctx.beginPath();
      ctx.arc(tx, ty, 3.3, 0, Math.PI * 2);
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
    ctx.shadowColor = '#f8fafc';
    ctx.shadowBlur = 8;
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
      className="w-[178px] rounded-xl border border-cyan-300/25 bg-[#08121e]/90 p-2 shadow-[0_8px_28px_rgba(2,8,18,0.6)] backdrop-blur-md"
    >
      <div className="mb-1.5 flex items-center justify-between px-0.5">
        <span className="text-[9px] font-extrabold tracking-[0.18em] text-cyan-100">CAMPUS RADAR</span>
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
      </div>
      <canvas ref={canvasRef} width={164} height={164} className="block rounded-lg border border-white/10" />
      <div className="mt-1.5 flex items-center justify-between gap-2 px-0.5 text-[9px] font-semibold">
        <span className="truncate text-slate-200">{hud.zoneLabel}</span>
        <span className="shrink-0 text-rose-300">{hud.gateOpen ? 'GATE OPEN' : 'GATE'}</span>
      </div>
    </div>
  );
}
