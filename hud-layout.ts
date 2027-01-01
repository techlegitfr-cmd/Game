export type HudControlGroup = 'joystick' | 'actions' | 'utilities';

export interface HudOffset {
  x: number;
  y: number;
}

export type HudLayout = Record<HudControlGroup, HudOffset>;

export const DEFAULT_HUD_LAYOUT: HudLayout = {
  joystick: { x: 0, y: 0 },
  actions: { x: 0, y: 0 },
  utilities: { x: 0, y: 0 },
};

const MAX_HUD_OFFSET = 1600;

function freshDefaultHudLayout(): HudLayout {
  return {
    joystick: { ...DEFAULT_HUD_LAYOUT.joystick },
    actions: { ...DEFAULT_HUD_LAYOUT.actions },
    utilities: { ...DEFAULT_HUD_LAYOUT.utilities },
  };
}

export function parseHudLayout(serialized: string | null): HudLayout {
  if (!serialized) return freshDefaultHudLayout();
  try {
    const parsed: unknown = JSON.parse(serialized);
    if (!parsed || typeof parsed !== 'object') return freshDefaultHudLayout();
    const layout = parsed as Record<string, unknown>;
    const result = freshDefaultHudLayout();
    for (const key of Object.keys(DEFAULT_HUD_LAYOUT) as HudControlGroup[]) {
      const offset = layout[key];
      if (!offset || typeof offset !== 'object') continue;
      const point = offset as Record<string, unknown>;
      if (typeof point.x === 'number' && Number.isFinite(point.x)) {
        result[key].x = Math.max(-MAX_HUD_OFFSET, Math.min(MAX_HUD_OFFSET, point.x));
      }
      if (typeof point.y === 'number' && Number.isFinite(point.y)) {
        result[key].y = Math.max(-MAX_HUD_OFFSET, Math.min(MAX_HUD_OFFSET, point.y));
      }
    }
    return result;
  } catch {
    return freshDefaultHudLayout();
  }
}

export function clampHudOffset(
  offset: HudOffset,
  viewportWidth: number,
  viewportHeight: number,
): HudOffset {
  return {
    x: Math.max(-viewportWidth * 0.45, Math.min(viewportWidth * 0.45, offset.x)),
    y: Math.max(-viewportHeight * 0.45, Math.min(viewportHeight * 0.45, offset.y)),
  };
}
