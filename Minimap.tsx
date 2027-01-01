import { useEffect, useRef } from 'react';
import { GATE_POS, OPEN_WORLD_BUILDINGS, OPEN_WORLD_ROADS } from './map';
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
    const center = size / 2;
    const scale = size / 240;
    const { x: px, z: pz, yaw } = hud.player;
    const toRadar = (x: number, z: number) => {
      const dx = x - px;
      const dz = z - pz;
      return {
        x: center + (dx * Math.cos(yaw) + dz * Math.sin(yaw)) * scale,
        y: center + (-dx * Math.sin(yaw) + dz * Math.cos(yaw)) * scale,
      };
    };

    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(center, center, center - 2, 0, Math.PI * 2);
    ctx.clip();

    const background = ctx.createRadialGradient(center, center, 8, center, center, center);
    background.addColorStop(0, '#182a35');
    background.addColorStop(1, '#09131d');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, size, size);

    for (const road of OPEN_WORLD_ROADS) {
      const start = toRadar(road.x1, road.z1);
      const end = toRadar(road.x2, road.z2);
      ctx.strokeStyle = road.width >= 12 ? '#69747a' : '#505d64';
      ctx.lineWidth = Math.max(2, road.width * scale);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(230, 219, 171, 0.6)';
      ctx.lineWidth = 0.8;
      ctx.setLineDash([3, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    for (const building of OPEN_WORLD_BUILDINGS) {
      const corners = [
        toRadar(building.x - building.w / 2, building.z - building.d / 2),
        toRadar(building.x + building.w / 2, building.z - building.d / 2),
        toRadar(building.x + building.w / 2, building.z + building.d / 2),
        toRadar(building.x - building.w / 2, building.z + building.d / 2),
      ];
      ctx.fillStyle = '#b2a28a';
      ctx.strokeStyle = 'rgba(24, 32, 38, 0.75)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(corners[0].x, corners[0].y);
      for (let i = 1; i < corners.length; i++) ctx.lineTo(corners[i].x, corners[i].y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    const schoolCorners = [
      toRadar(-38, -41),
      toRadar(38, -41),
      toRadar(38, 34.4),
      toRadar(-38, 34.4),
    ];
    ctx.fillStyle = 'rgba(197, 66, 62, 0.8)';
    ctx.strokeStyle = '#f2c276';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(schoolCorners[0].x, schoolCorners[0].y);
    for (let i = 1; i < schoolCorners.length; i++) ctx.lineTo(schoolCorners[i].x, schoolCorners[i].y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const gate = toRadar(GATE_POS.x, GATE_POS.z);
    ctx.fillStyle = hud.gateOpen ? '#4ade80' : '#fb7185';
    ctx.beginPath();
    ctx.arc(gate.x, gate.y, 3.2, 0, Math.PI * 2);
    ctx.fill();

    for (const teacher of hud.teachers) {
      const point = toRadar(teacher.x, teacher.z);
      ctx.fillStyle = teacher.state === 'chase' ? '#fb7185' : teacher.state === 'investigate' ? '#fbbf24' : teacher.color;
      ctx.beginPath();
      ctx.arc(point.x, point.y, 3.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(point.x, point.y);
      ctx.lineTo(point.x + Math.sin(teacher.yaw ?? 0) * 5, point.y + Math.cos(teacher.yaw ?? 0) * 5);
      ctx.stroke();
    }

    if (hud.activeTask) {
      const taskPoint = toRadar(hud.activeTask.x, hud.activeTask.z);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(taskPoint.x, taskPoint.y, 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(taskPoint.x, taskPoint.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    ctx.save();
    ctx.translate(center, center);
    ctx.shadowColor = '#f8fafc';
    ctx.shadowBlur = 9;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(center, center, center - 1, 0, Math.PI * 2);
    ctx.stroke();
  }, [hud]);

  return (
    <div className="w-[178px] rounded-xl border border-cyan-300/25 bg-[#08121e]/90 p-2 shadow-[0_8px_28px_rgba(2,8,18,0.6)] backdrop-blur-md">
      <div className="mb-1.5 flex items-center justify-between px-0.5">
        <span className="text-[9px] font-extrabold tracking-[0.18em] text-cyan-100">OPEN WORLD</span>
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
      </div>
      <canvas ref={canvasRef} width={164} height={164} className="block rounded-full border border-white/10" />
      <div className="mt-1.5 flex items-center justify-between gap-2 px-0.5 text-[9px] font-semibold">
        <span className="truncate text-slate-200">{hud.zoneLabel}</span>
        <span className="shrink-0 text-amber-300">{hud.activeTask ? 'TASK' : 'FREE ROAM'}</span>
      </div>
    </div>
  );
}
