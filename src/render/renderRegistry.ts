export interface DrawParams {
  x: number;
  y: number;
  radius: number;
  angle?: number;
  time?: number;
  hitFlash?: boolean;
  accent?: string;
  condensedCount?: number;
  resonanceCount?: number;
  phase?: number;
  shieldAngle?: number;
  bulletTimeActive?: boolean;
  w?: number;
  h?: number;
  progress?: number;
}

export type VectorDrawer = (
  ctx: CanvasRenderingContext2D,
  params: DrawParams
) => void;

export interface ImageSpriteEntry {
  image: CanvasImageSource;
  sx?: number;
  sy?: number;
  sw?: number;
  sh?: number;
  scale?: number;
}

type ProjectileRotateMode = 'angle' | 'time' | 'none';

interface ProjectileStamp {
  canvas: HTMLCanvasElement;
  baseRadius: number;
  width: number;
  height: number;
  rotateMode: ProjectileRotateMode;
  supportsCondensed: boolean;
}

const STAMP_BASE_RADIUS = 16;

function createOffscreenStamp(
  width: number,
  height: number,
  paint: (ctx: CanvasRenderingContext2D) => void
): HTMLCanvasElement | null {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.save();
  ctx.translate(width * 0.5, height * 0.5);
  paint(ctx);
  ctx.restore();
  return canvas;
}

/**
 * Mandatory RenderRegistry architecture for zero-logic-change reskinning.
 * Prototype binds procedural Dark Neon Vector drawers; future custom art
 * only needs `registerImage(spriteId, img)` without touching game logic.
 */
export class RenderRegistry {
  private vectors = new Map<string, VectorDrawer>();
  private images = new Map<string, ImageSpriteEntry>();
  private projectileStamps = new Map<string, ProjectileStamp>();
  private condensedPlayerStamp: ProjectileStamp | null = null;
  private resonantPlayerStamp: ProjectileStamp | null = null;
  private highResonantPlayerStamp: ProjectileStamp | null = null;

  constructor() {
    this.registerDefaults();
  }

  public registerVector(spriteId: string, drawer: VectorDrawer): void {
    this.vectors.set(spriteId, drawer);
    this.projectileStamps.delete(spriteId);
  }

  public registerImage(spriteId: string, entry: ImageSpriteEntry): void {
    this.images.set(spriteId, entry);
  }

  public unregisterImage(spriteId: string): void {
    this.images.delete(spriteId);
  }

  public has(spriteId: string): boolean {
    return this.images.has(spriteId) || this.vectors.has(spriteId);
  }

  public listIds(): string[] {
    return Array.from(new Set([...this.vectors.keys(), ...this.images.keys()])).sort();
  }

  public draw(
    ctx: CanvasRenderingContext2D,
    spriteId: string,
    params: DrawParams
  ): void {
    const imgEntry = this.images.get(spriteId);
    if (imgEntry) {
      const size = params.radius * 2 * (imgEntry.scale ?? 1);
      const half = size * 0.5;
      const angle = params.angle ?? 0;
      const hasSlice =
        imgEntry.sx !== undefined &&
        imgEntry.sy !== undefined &&
        imgEntry.sw !== undefined &&
        imgEntry.sh !== undefined;

      if (angle) {
        ctx.translate(params.x, params.y);
        ctx.rotate(angle);
        if (hasSlice) {
          ctx.drawImage(
            imgEntry.image,
            imgEntry.sx!,
            imgEntry.sy!,
            imgEntry.sw!,
            imgEntry.sh!,
            -half,
            -half,
            size,
            size
          );
        } else {
          ctx.drawImage(imgEntry.image, -half, -half, size, size);
        }
        ctx.rotate(-angle);
        ctx.translate(-params.x, -params.y);
      } else if (hasSlice) {
        ctx.drawImage(
          imgEntry.image,
          imgEntry.sx!,
          imgEntry.sy!,
          imgEntry.sw!,
          imgEntry.sh!,
          params.x - half,
          params.y - half,
          size,
          size
        );
      } else {
        ctx.drawImage(imgEntry.image, params.x - half, params.y - half, size, size);
      }
      return;
    }

    const stamp = this.projectileStamps.get(spriteId);
    if (stamp) {
      const resonance = params.resonanceCount ?? 0;
      const activeStamp =
        stamp.supportsCondensed && (params.condensedCount ?? 1) > 1 && this.condensedPlayerStamp
          ? this.condensedPlayerStamp
          : stamp.supportsCondensed && resonance >= 4 && this.highResonantPlayerStamp
            ? this.highResonantPlayerStamp
            : stamp.supportsCondensed && resonance > 0 && this.resonantPlayerStamp
              ? this.resonantPlayerStamp
              : stamp;
      const scale = params.radius / activeStamp.baseRadius;
      const drawW = activeStamp.width * scale;
      const drawH = activeStamp.height * scale;
      const rotation =
        activeStamp.rotateMode === 'angle'
          ? (params.angle ?? 0)
          : activeStamp.rotateMode === 'time'
            ? (params.time ?? 0) * 6
            : 0;

      if (rotation) {
        ctx.translate(params.x, params.y);
        ctx.rotate(rotation);
        ctx.drawImage(activeStamp.canvas, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
        ctx.rotate(-rotation);
        ctx.translate(-params.x, -params.y);
      } else {
        ctx.drawImage(
          activeStamp.canvas,
          params.x - drawW * 0.5,
          params.y - drawH * 0.5,
          drawW,
          drawH
        );
      }
      return;
    }

    const drawer = this.vectors.get(spriteId) ?? this.vectors.get('fallback_node');
    if (drawer) {
      ctx.save();
      drawer(ctx, params);
      ctx.restore();
    }
  }

  private registerProjectileStamp(
    spriteId: string,
    width: number,
    height: number,
    rotateMode: ProjectileRotateMode,
    supportsCondensed: boolean,
    paint: (ctx: CanvasRenderingContext2D) => void
  ): void {
    const canvas = createOffscreenStamp(width, height, paint);
    if (!canvas) return;
    this.projectileStamps.set(spriteId, {
      canvas,
      baseRadius: STAMP_BASE_RADIUS,
      width,
      height,
      rotateMode,
      supportsCondensed
    });
  }

  private registerDefaults(): void {
    // Player
    this.registerVector('player_core', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle ?? 0);
      const col = p.hitFlash ? '#ffffff' : (p.accent ?? '#22d3ee');
      ctx.shadowColor = col;
      ctx.shadowBlur = 14;
      ctx.fillStyle = p.hitFlash ? '#ffffff' : '#0f172a';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(p.radius + 5, 0);
      ctx.lineTo(-p.radius * 0.85, -p.radius * 0.88);
      ctx.lineTo(-p.radius * 0.45, 0);
      ctx.lineTo(-p.radius * 0.85, p.radius * 0.88);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(2, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
    });

    // Pre-rendered condensed & resonant player projectile glow stamps (shared across player bolt variants)
    const condensedCanvas = createOffscreenStamp(104, 104, (ctx) => {
      const r = STAMP_BASE_RADIUS;
      ctx.shadowColor = '#fde047';
      ctx.shadowBlur = 18;
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.45, r * 0.82, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.28, 0, Math.PI * 2);
      ctx.stroke();
    });
    if (condensedCanvas) {
      this.condensedPlayerStamp = {
        canvas: condensedCanvas,
        baseRadius: STAMP_BASE_RADIUS,
        width: 104,
        height: 104,
        rotateMode: 'angle',
        supportsCondensed: true
      };
    }

    const resonantCanvas = createOffscreenStamp(104, 104, (ctx) => {
      const r = STAMP_BASE_RADIUS;
      ctx.shadowColor = '#67e8f9';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#bae6fd';
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.45, r * 0.82, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.22, 0, Math.PI * 2);
      ctx.stroke();
    });
    if (resonantCanvas) {
      this.resonantPlayerStamp = {
        canvas: resonantCanvas,
        baseRadius: STAMP_BASE_RADIUS,
        width: 104,
        height: 104,
        rotateMode: 'angle',
        supportsCondensed: true
      };
    }

    const highResonantCanvas = createOffscreenStamp(104, 104, (ctx) => {
      const r = STAMP_BASE_RADIUS;
      ctx.shadowColor = '#67e8f9';
      ctx.shadowBlur = 20;
      ctx.fillStyle = '#e0f2fe';
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.45, r * 0.82, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.25, 0, Math.PI * 2);
      ctx.stroke();
    });
    if (highResonantCanvas) {
      this.highResonantPlayerStamp = {
        canvas: highResonantCanvas,
        baseRadius: STAMP_BASE_RADIUS,
        width: 104,
        height: 104,
        rotateMode: 'angle',
        supportsCondensed: true
      };
    }

    // Player projectiles (fallback vector drawer omits per-projectile shadowBlur; browser uses cached glow stamps)
    const registerPlayerProj = (spriteId: string, color: string, glow: string): void => {
      this.registerVector(spriteId, (ctx, p) => {
        const condensed = (p.condensedCount ?? 1) > 1;
        const resonance = p.resonanceCount ?? 0;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle ?? 0);
        ctx.fillStyle = condensed ? '#fef08a' : resonance >= 3 ? '#e0f2fe' : color;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.radius * 1.45, p.radius * 0.82, 0, 0, Math.PI * 2);
        ctx.fill();
        if (resonance > 0 && !condensed) {
          ctx.strokeStyle = resonance >= 4 ? '#fde047' : '#67e8f9';
          ctx.lineWidth = Math.min(2.6, 1.2 + resonance * 0.25);
          ctx.beginPath();
          ctx.arc(0, 0, p.radius + 2.2, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (condensed) {
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, p.radius + 3, 0, Math.PI * 2);
          ctx.stroke();
        }
      });

      this.registerProjectileStamp(spriteId, 96, 96, 'angle', true, (ctx) => {
        const r = STAMP_BASE_RADIUS;
        ctx.shadowColor = glow;
        ctx.shadowBlur = 14;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.45, r * 0.82, 0, 0, Math.PI * 2);
        ctx.fill();
      });
    };

    registerPlayerProj('proj_player_bolt', '#38bdf8', '#22d3ee');
    registerPlayerProj('proj_prism', '#67e8f9', '#06b6d4');
    registerPlayerProj('proj_shard', '#34d399', '#10b981');
    registerPlayerProj('proj_nova', '#fbbf24', '#f59e0b');
    registerPlayerProj('proj_summon', '#fcd34d', '#f59e0b');
    registerPlayerProj('proj_verdict', '#e879f9', '#c084fc');
    registerPlayerProj('proj_shatter_nova', '#f472b6', '#ec4899');
    registerPlayerProj('proj_hex_shard', '#a78bfa', '#8b5cf6');
    // Magazine bullet projectiles (cool/cyan-gold palette locked for player readability)
    registerPlayerProj('proj_mag_tracer', '#67e8f9', '#22d3ee');
    registerPlayerProj('proj_mag_hollow', '#38bdf8', '#0284c7');
    registerPlayerProj('proj_mag_magnetic', '#818cf8', '#6366f1');
    registerPlayerProj('proj_mag_overdrive', '#34d399', '#10b981');
    registerPlayerProj('proj_mag_twin', '#2dd4bf', '#14b8a6');
    registerPlayerProj('proj_mag_ricochet', '#7dd3fc', '#0ea5e9');
    registerPlayerProj('proj_mag_shrapnel', '#fde047', '#f59e0b');
    registerPlayerProj('proj_mag_nova', '#fbbf24', '#f97316');
    registerPlayerProj('proj_mag_cryo', '#bae6fd', '#38bdf8');
    registerPlayerProj('proj_mag_gyro', '#a7f3d0', '#34d399');
    registerPlayerProj('proj_mag_rechamber', '#c4b5fd', '#8b5cf6');
    // Overdraw, Last-Shot, and Forged Synthesis projectiles
    registerPlayerProj('proj_overdraw_blast', '#fb923c', '#f97316');
    registerPlayerProj('proj_overdraw_shrapnel', '#fde047', '#f59e0b');
    registerPlayerProj('proj_last_shot_round', '#fde047', '#f59e0b');
    registerPlayerProj('proj_last_shot_nova', '#67e8f9', '#facc15');
    registerPlayerProj('proj_forged_nova', '#fde047', '#f59e0b');
    registerPlayerProj('proj_forged_prism', '#67e8f9', '#22d3ee');
    registerPlayerProj('proj_forged_singularity', '#f0abfc', '#c084fc');
    registerPlayerProj('proj_forged_brass', '#fde047', '#f59e0b');
    registerPlayerProj('proj_forged_vortex', '#67e8f9', '#0ea5e9');
    registerPlayerProj('proj_forged_cadence', '#34d399', '#22d3ee');
    registerPlayerProj('proj_forged_arsenal', '#e0f2fe', '#38bdf8');
    registerPlayerProj('proj_forged_phantom', '#e879f9', '#a855f7');
    registerPlayerProj('proj_forged_worldtree', '#6ee7b7', '#10b981');
    registerPlayerProj('proj_forged_ledger', '#c4b5fd', '#facc15');
    registerPlayerProj('proj_forged_rotary', '#38bdf8', '#0284c7');
    registerPlayerProj('proj_forged_overdraw', '#fde047', '#f97316');
    registerPlayerProj('proj_forged_reckoning', '#f472b6', '#e11d48');

    this.registerVector('summon_forged_reliquary', (ctx, p) => {
      ctx.translate(p.x, p.y);
      const t = p.time ?? 0;
      ctx.shadowColor = '#34d399';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#6ee7b7';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = t * 0.8 + (Math.PI * 2 * i) / 4;
        const px = Math.cos(a) * (p.radius + 3);
        const py = Math.sin(a) * (p.radius + 3);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(3.5, p.radius * 0.36), 0, Math.PI * 2);
      ctx.fill();
    });

    this.registerVector('proj_mag_rail', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle ?? 0);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(-p.radius * 2.8, -p.radius * 0.42, p.radius * 5.6, p.radius * 0.84);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(-p.radius * 2.8, -p.radius * 0.42, p.radius * 5.6, p.radius * 0.84);
    });
    this.registerProjectileStamp('proj_mag_rail', 136, 68, 'angle', false, (ctx) => {
      const r = STAMP_BASE_RADIUS;
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 18;
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(-r * 2.8, -r * 0.42, r * 5.6, r * 0.84);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.strokeRect(-r * 2.8, -r * 0.42, r * 5.6, r * 0.84);
    });

    this.registerVector('proj_forged_lance', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle ?? 0);
      ctx.shadowColor = '#f59e0b';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#fef08a';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(p.radius * 2.6, 0);
      ctx.lineTo(-p.radius * 1.1, -p.radius * 0.72);
      ctx.lineTo(-p.radius * 0.4, 0);
      ctx.lineTo(-p.radius * 1.1, p.radius * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });

    this.registerVector('summon_forged_nexus', (ctx, p) => {
      ctx.translate(p.x, p.y);
      const t = p.time ?? 0;
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 18;
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = t * 0.6 + (Math.PI * 2 * i) / 6;
        const px = Math.cos(a) * (p.radius + 2.5);
        const py = Math.sin(a) * (p.radius + 2.5);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(4, p.radius * 0.42), 0, Math.PI * 2);
      ctx.fill();
    });
    registerPlayerProj('proj_brass_shrapnel', '#f59e0b', '#fbbf24');
    registerPlayerProj('proj_rail_slug', '#f8fafc', '#38bdf8');
    registerPlayerProj('proj_cadence_bolt', '#34d399', '#22d3ee');
    registerPlayerProj('proj_triad_arc', '#c084fc', '#38bdf8');
    registerPlayerProj('proj_buckshot', '#fb923c', '#f97316');
    registerPlayerProj('proj_gatling_round', '#fde047', '#f59e0b');
    registerPlayerProj('proj_sniper_round', '#f0f9ff', '#38bdf8');
    registerPlayerProj('proj_blade_bolt', '#67e8f9', '#06b6d4');
    registerPlayerProj('proj_ricochet_carbine', '#34d399', '#10b981');
    registerPlayerProj('proj_blindspot_bolt', '#e879f9', '#a855f7');

    this.registerVector('proj_railgun_slug', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle ?? 0);
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 18;
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(-p.radius * 3.0, -p.radius * 0.42, p.radius * 6.0, p.radius * 0.84);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-p.radius * 2.4, -p.radius * 0.18, p.radius * 4.8, p.radius * 0.36);
    });
    this.registerProjectileStamp('proj_railgun_slug', 136, 64, 'angle', false, (ctx) => {
      const r = STAMP_BASE_RADIUS;
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 18;
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(-r * 3.0, -r * 0.42, r * 6.0, r * 0.84);
    });

    this.registerVector('proj_plasma_orb', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.shadowColor = '#22d3ee';
      ctx.shadowBlur = 20;
      ctx.fillStyle = 'rgba(56,189,248,0.45)';
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 1.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e0f2fe';
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 0.65, 0, Math.PI * 2);
      ctx.fill();
    });
    this.registerProjectileStamp('proj_plasma_orb', 104, 104, 'none', false, (ctx) => {
      const r = STAMP_BASE_RADIUS;
      ctx.shadowColor = '#22d3ee';
      ctx.shadowBlur = 18;
      ctx.fillStyle = 'rgba(56,189,248,0.5)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e0f2fe';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
      ctx.fill();
    });

    this.registerVector('proj_mortar_shell', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle ?? 0);
      ctx.shadowColor = '#f97316';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 1.22, 0, Math.PI * 2);
      ctx.stroke();
    });
    this.registerProjectileStamp('proj_mortar_shell', 96, 96, 'none', false, (ctx) => {
      const r = STAMP_BASE_RADIUS;
      ctx.shadowColor = '#f97316';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.2, 0, Math.PI * 2);
      ctx.stroke();
    });

    this.registerVector('proj_verdict_arc', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle ?? 0);
      ctx.shadowColor = '#facc15';
      ctx.shadowBlur = 16;
      ctx.strokeStyle = '#f5d0fe';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(-p.radius * 0.4, 0, p.radius * 1.45, -0.95, 0.95);
      ctx.stroke();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(-p.radius * 0.2, 0, p.radius * 1.15, -0.75, 0.75);
      ctx.stroke();
    });

    this.registerVector('proj_prism_lance', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle ?? 0);
      ctx.shadowColor = '#22d3ee';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#a5f3fc';
      ctx.beginPath();
      ctx.moveTo(p.radius * 2.4, 0);
      ctx.lineTo(-p.radius * 1.2, -p.radius * 0.65);
      ctx.lineTo(-p.radius * 0.5, 0);
      ctx.lineTo(-p.radius * 1.2, p.radius * 0.65);
      ctx.closePath();
      ctx.fill();
    });

    this.registerVector('proj_chrono_needle', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle ?? 0);
      ctx.shadowColor = '#a855f7';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#e9d5ff';
      ctx.beginPath();
      ctx.moveTo(p.radius * 2.0, 0);
      ctx.lineTo(0, -p.radius * 0.5);
      ctx.lineTo(-p.radius * 1.4, 0);
      ctx.lineTo(0, p.radius * 0.5);
      ctx.closePath();
      ctx.fill();
    });

    this.registerVector('proj_laser', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle ?? 0);
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(-p.radius * 2.6, -p.radius * 0.45, p.radius * 5.2, p.radius * 0.9);
    });
    this.registerProjectileStamp('proj_laser', 128, 64, 'angle', false, (ctx) => {
      const r = STAMP_BASE_RADIUS;
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(-r * 2.6, -r * 0.45, r * 5.2, r * 0.9);
    });

    this.registerVector('proj_orbit', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.rotate((p.time ?? 0) * 6);
      ctx.strokeStyle = '#67e8f9';
      ctx.fillStyle = 'rgba(34,211,238,0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -p.radius * 1.2);
      ctx.lineTo(p.radius * 0.9, 0);
      ctx.lineTo(0, p.radius * 1.2);
      ctx.lineTo(-p.radius * 0.9, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });
    this.registerProjectileStamp('proj_orbit', 88, 88, 'time', false, (ctx) => {
      const r = STAMP_BASE_RADIUS;
      ctx.shadowColor = '#22d3ee';
      ctx.shadowBlur = 12;
      ctx.strokeStyle = '#67e8f9';
      ctx.fillStyle = 'rgba(34,211,238,0.28)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.2);
      ctx.lineTo(r * 0.9, 0);
      ctx.lineTo(0, r * 1.2);
      ctx.lineTo(-r * 0.9, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });

    // Enemy projectile (locked high-sat magenta/crimson)
    this.registerVector('proj_enemy_orb', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.fillStyle = '#ff2a6d';
      ctx.beginPath();
      ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe4e6';
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 0.42, 0, Math.PI * 2);
      ctx.fill();
    });
    this.registerProjectileStamp('proj_enemy_orb', 80, 80, 'none', false, (ctx) => {
      const r = STAMP_BASE_RADIUS;
      ctx.shadowColor = '#ff2a6d';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#ff2a6d';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffe4e6';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
    });

    // Summons
    this.registerVector('summon_turret', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.shadowColor = '#f59e0b';
      ctx.shadowBlur = 12;
      ctx.strokeStyle = '#fbbf24';
      ctx.fillStyle = '#1e293b';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI * 2 * i) / 6;
        const px = Math.cos(a) * p.radius;
        const py = Math.sin(a) * p.radius;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
    });

    this.registerVector('summon_drone', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.rotate((p.time ?? 0) * 3);
      ctx.shadowColor = '#34d399';
      ctx.shadowBlur = 10;
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 0.85, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#6ee7b7';
      ctx.fillRect(-3.5, -3.5, 7, 7);
    });

    this.registerVector('summon_beetle', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.shadowColor = '#fb923c';
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.moveTo(p.radius, 0);
      ctx.lineTo(-p.radius, -p.radius * 0.8);
      ctx.lineTo(-p.radius, p.radius * 0.8);
      ctx.closePath();
      ctx.fill();
    });

    this.registerVector('summon_mirror', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.shadowColor = '#c084fc';
      ctx.shadowBlur = 16;
      ctx.strokeStyle = '#e879f9';
      ctx.fillStyle = 'rgba(192,132,252,0.22)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(p.radius + 4, 0);
      ctx.lineTo(-p.radius, -p.radius);
      ctx.lineTo(-p.radius * 0.4, 0);
      ctx.lineTo(-p.radius, p.radius);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });

    this.registerVector('summon_chrono_drone', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.rotate((p.time ?? 0) * 4.2);
      ctx.shadowColor = '#c084fc';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = '#67e8f9';
      ctx.fillStyle = 'rgba(192,132,252,0.24)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(0, -p.radius * 0.65);
      ctx.lineTo(0, 0);
      ctx.lineTo(p.radius * 0.45, 0);
      ctx.stroke();
    });

    this.registerVector('summon_rail_turret', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.shadowColor = '#f59e0b';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8;
        const px = Math.cos(a) * (p.radius + 1);
        const py = Math.sin(a) * (p.radius + 1);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-3, -p.radius * 0.7, 14, 6);
    });

    this.registerVector('summon_shadow_decoy', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.rotate((p.time ?? 0) * 1.8);
      ctx.shadowColor = '#a855f7';
      ctx.shadowBlur = 16;
      ctx.strokeStyle = '#e879f9';
      ctx.fillStyle = 'rgba(168,85,247,0.24)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 1.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#f5d0fe';
      ctx.beginPath();
      ctx.moveTo(p.radius * 0.7, 0);
      ctx.lineTo(-p.radius * 0.5, -p.radius * 0.55);
      ctx.lineTo(-p.radius * 0.5, p.radius * 0.55);
      ctx.closePath();
      ctx.fill();
    });

    this.registerVector('summon_phantom_turret', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.shadowColor = '#2dd4bf';
      ctx.shadowBlur = 16;
      ctx.strokeStyle = '#5eead4';
      ctx.fillStyle = 'rgba(45,212,191,0.22)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI * 2 * i) / 6;
        const px = Math.cos(a) * p.radius;
        const py = Math.sin(a) * p.radius;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ccfbf1';
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
    });

    this.registerVector('summon_resurgent_drone', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.rotate((p.time ?? 0) * 5.2);
      ctx.shadowColor = '#34d399';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = '#6ee7b7';
      ctx.fillStyle = 'rgba(52,211,153,0.24)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, -p.radius);
      ctx.lineTo(p.radius * 0.85, 0);
      ctx.lineTo(0, p.radius);
      ctx.lineTo(-p.radius * 0.85, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });

    this.registerVector('summon_necro_echo', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.rotate(-(p.time ?? 0) * 2.5);
      ctx.shadowColor = '#c084fc';
      ctx.shadowBlur = 16;
      ctx.strokeStyle = '#34d399';
      ctx.fillStyle = 'rgba(192,132,252,0.26)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 0.95, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#a7f3d0';
      ctx.beginPath();
      ctx.arc(0, 0, 4, 0, Math.PI * 2);
      ctx.fill();
    });

    // Regular & elite enemies
    const drawPolyEnemy = (
      sides: number,
      stroke: string,
      core: string
    ): VectorDrawer => (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.rotate((p.time ?? 0) * 1.1);
      const isFlash = Boolean(p.hitFlash);
      ctx.shadowColor = isFlash ? '#ffffff' : stroke;
      ctx.shadowBlur = isFlash ? 18 : 11;
      ctx.fillStyle = isFlash ? '#ffffff' : '#1b1024';
      ctx.strokeStyle = isFlash ? '#ffffff' : stroke;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i < sides; i++) {
        const a = (Math.PI * 2 * i) / sides;
        const px = Math.cos(a) * p.radius;
        const py = Math.sin(a) * p.radius;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isFlash ? '#ffffff' : core;
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(3, p.radius * 0.3), 0, Math.PI * 2);
      ctx.fill();
    };

    this.registerVector('enemy_grunt', drawPolyEnemy(4, '#fb7185', '#ff2a6d'));
    this.registerVector('enemy_turret', drawPolyEnemy(6, '#f43f5e', '#fb923c'));
    this.registerVector('enemy_striker', drawPolyEnemy(3, '#f97316', '#fde047'));
    this.registerVector('enemy_weaver', drawPolyEnemy(8, '#ec4899', '#f472b6'));
    this.registerVector('enemy_bomber', drawPolyEnemy(5, '#fb923c', '#ef4444'));
    this.registerVector('enemy_warden', drawPolyEnemy(6, '#e11d48', '#38bdf8'));
    this.registerVector('enemy_mimic', drawPolyEnemy(4, '#d946ef', '#f0abfc'));
    this.registerVector('enemy_sniper', drawPolyEnemy(3, '#f43f5e', '#facc15'));
    this.registerVector('enemy_colossus', drawPolyEnemy(8, '#ef4444', '#fb923c'));
    this.registerVector('enemy_carrier', drawPolyEnemy(6, '#c026d3', '#fb7185'));
    this.registerVector('enemy_enforcer', drawPolyEnemy(5, '#f43f5e', '#fda4af'));
    this.registerVector('enemy_law_elite', drawPolyEnemy(8, '#ff2a6d', '#fde047'));
    this.registerVector('enemy_pulse_hound', drawPolyEnemy(3, '#fb923c', '#ff2a6d'));
    this.registerVector('enemy_arc_sentinel', drawPolyEnemy(6, '#f43f5e', '#f472b6'));
    this.registerVector('enemy_saw_spinner', drawPolyEnemy(8, '#f97316', '#ef4444'));
    this.registerVector('enemy_furnace_mortar', drawPolyEnemy(5, '#ea580c', '#fb923c'));
    this.registerVector('enemy_phase_stalker', drawPolyEnemy(3, '#e879f9', '#f43f5e'));
    this.registerVector('enemy_prism_splitter', drawPolyEnemy(6, '#d946ef', '#fb7185'));
    this.registerVector('enemy_edict_executioner', drawPolyEnemy(4, '#e11d48', '#fb923c'));
    this.registerVector('enemy_axiom_weaver', drawPolyEnemy(7, '#ff2a6d', '#e879f9'));

    // 4 New Chapter Elites (additive)
    const drawElite = (
      sides: number,
      stroke: string,
      core: string,
      ringColor: string
    ): VectorDrawer => (ctx, p) => {
      drawPolyEnemy(sides, stroke, core)(ctx, p);
      ctx.save();
      ctx.rotate(-(p.time ?? 0) * 1.6);
      ctx.strokeStyle = p.hitFlash ? '#ffffff' : ringColor;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, p.radius + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    };

    this.registerVector('enemy_prism_vanguard', drawElite(6, '#fb7185', '#38bdf8', '#22d3ee'));
    this.registerVector('enemy_slag_juggernaut', drawElite(8, '#f97316', '#facc15', '#ef4444'));
    this.registerVector('enemy_mirror_archon', drawElite(6, '#c084fc', '#f43f5e', '#e879f9'));
    this.registerVector('enemy_verdict_inquisitor', drawElite(8, '#f43f5e', '#fde047', '#fb923c'));

    // 4 Chapter Bosses
    const drawBoss = (
      primary: string,
      secondary: string,
      sides: number
    ): VectorDrawer => (ctx, p) => {
      ctx.translate(p.x, p.y);
      const t = p.time ?? 0;
      const flash = Boolean(p.hitFlash);
      ctx.shadowColor = flash ? '#ffffff' : primary;
      ctx.shadowBlur = 22;

      // Outer rotating sigil
      ctx.save();
      ctx.rotate(t * 0.9);
      ctx.strokeStyle = flash ? '#ffffff' : primary;
      ctx.fillStyle = flash ? '#ffffff' : '#190c22';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      for (let i = 0; i < sides; i++) {
        const a = (Math.PI * 2 * i) / sides;
        const r = i % 2 === 0 ? p.radius : p.radius * 0.72;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Inner counter-rotating ring (morphs with boss phase)
      const phase = p.phase ?? 1;
      ctx.save();
      ctx.rotate(-t * (1.4 + (phase - 1) * 0.45));
      ctx.strokeStyle = secondary;
      ctx.lineWidth = phase >= 3 ? 2.6 : 2;
      ctx.strokeRect(-p.radius * 0.42, -p.radius * 0.42, p.radius * 0.84, p.radius * 0.84);
      if (phase >= 2) {
        ctx.rotate(Math.PI / 4);
        ctx.strokeStyle = phase >= 3 ? '#fb923c' : secondary;
        ctx.strokeRect(-p.radius * 0.34, -p.radius * 0.34, p.radius * 0.68, p.radius * 0.68);
      }
      ctx.restore();

      if (phase >= 3) {
        ctx.save();
        ctx.rotate(t * 2.1);
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, p.radius + 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // Directional shield arc (Order Arbiter)
      if (p.shieldAngle !== undefined) {
        ctx.strokeStyle = p.bulletTimeActive ? '#38bdf8' : '#fb923c';
        ctx.lineWidth = p.bulletTimeActive ? 2.5 : 5;
        ctx.setLineDash(p.bulletTimeActive ? [6, 6] : []);
        ctx.beginPath();
        ctx.arc(0, 0, p.radius + 11, p.shieldAngle - 0.85, p.shieldAngle + 0.85);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    };

    this.registerVector('boss_arbiter', drawBoss('#ff2a6d', '#38bdf8', 8));
    this.registerVector('boss_architect', drawBoss('#f59e0b', '#fb7185', 12));
    this.registerVector('boss_paradox', drawBoss('#c084fc', '#f43f5e', 6));
    this.registerVector('boss_fate', drawBoss('#f43f5e', '#facc15', 10));

    // 4 New Chapter Bosses (additive)
    this.registerVector('boss_prism', drawBoss('#fb7185', '#22d3ee', 6));
    this.registerVector('boss_furnace', drawBoss('#ea580c', '#facc15', 10));
    this.registerVector('boss_chrono', drawBoss('#a855f7', '#38bdf8', 12));
    this.registerVector('boss_sovereign', drawBoss('#e11d48', '#fde047', 8));

    // 2 Endless-Exclusive Apex Bosses (enhanced dual-corona vector profile)
    const drawApexBoss = (
      primary: string,
      secondary: string,
      corona: string,
      sides: number
    ): VectorDrawer => (ctx, p) => {
      const baseDraw = drawBoss(primary, secondary, sides);
      baseDraw(ctx, p);
      const t = p.time ?? 0;
      const phase = p.phase ?? 1;
      ctx.save();
      ctx.rotate(-t * (1.2 + phase * 0.35));
      ctx.strokeStyle = p.hitFlash ? '#ffffff' : corona;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([8, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, p.radius + 13, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    };

    this.registerVector('boss_apex_singularity', drawApexBoss('#f43f5e', '#c084fc', '#fb923c', 12));
    this.registerVector('boss_apex_overlord', drawApexBoss('#ff2a6d', '#facc15', '#f43f5e', 10));

    // Hazards
    this.registerVector('hazard_cover', (ctx, p) => {
      const w = p.w ?? 64;
      const h = p.h ?? 36;
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2;
      ctx.fillRect(p.x - w / 2, p.y - h / 2, w, h);
      ctx.strokeRect(p.x - w / 2, p.y - h / 2, w, h);
    });

    this.registerVector('hazard_pulse', (ctx, p) => {
      const prog = p.progress ?? 0;
      const warn = prog > 0.65;
      ctx.strokeStyle = warn ? '#fb923c' : '#334155';
      ctx.fillStyle = warn
        ? `rgba(251,146,60,${0.12 + (prog - 0.65) * 0.8})`
        : 'rgba(51,65,85,0.16)';
      ctx.lineWidth = warn ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });

    this.registerVector('hazard_conveyor', (ctx, p) => {
      const w = p.w ?? 480;
      const h = p.h ?? 64;
      ctx.fillStyle = 'rgba(245,158,11,0.08)';
      ctx.strokeStyle = 'rgba(245,158,11,0.35)';
      ctx.lineWidth = 1.5;
      ctx.fillRect(p.x - w / 2, p.y - h / 2, w, h);
      ctx.strokeRect(p.x - w / 2, p.y - h / 2, w, h);
    });

    this.registerVector('hazard_laser', (ctx, p) => {
      const w = p.w ?? 20;
      const h = p.h ?? 500;
      ctx.shadowColor = '#fb923c';
      ctx.shadowBlur = 16;
      ctx.fillStyle = 'rgba(251,146,60,0.45)';
      ctx.fillRect(p.x - w / 2, p.y - h / 2, w, h);
      ctx.fillStyle = '#fff7ed';
      ctx.fillRect(p.x - 3, p.y - h / 2, 6, h);
    });

    this.registerVector('hazard_barrel', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.shadowColor = '#f97316';
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#7c2d12';
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fde047';
      ctx.fillRect(-5, -5, 10, 10);
    });

    this.registerVector('hazard_portal', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.rotate((p.time ?? 0) * 2);
      ctx.shadowColor = '#a855f7';
      ctx.shadowBlur = 16;
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(168,85,247,0.22)';
      ctx.fill();
    });

    this.registerVector('hazard_altar', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.strokeStyle = '#f43f5e';
      ctx.fillStyle = 'rgba(244,63,94,0.18)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(0, -p.radius);
      ctx.lineTo(p.radius, 0);
      ctx.lineTo(0, p.radius);
      ctx.lineTo(-p.radius, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });

    this.registerVector('hazard_law_zone', (ctx, p) => {
      const active = (p.progress ?? 0) > 0.5;
      ctx.strokeStyle = active ? 'rgba(244,63,94,0.92)' : 'rgba(244,63,94,0.5)';
      ctx.fillStyle = active ? 'rgba(244,63,94,0.18)' : 'rgba(244,63,94,0.08)';
      ctx.setLineDash([8, 6]);
      ctx.lineWidth = active ? 3 : 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (active) {
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(251,146,60,0.65)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * 0.72, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    });

    this.registerVector('hazard_cryo_field', (ctx, p) => {
      const t = p.time ?? 0;
      ctx.translate(p.x, p.y);
      ctx.fillStyle = 'rgba(56,189,248,0.12)';
      ctx.strokeStyle = 'rgba(125,211,252,0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.rotate(t * 0.35);
      ctx.strokeStyle = 'rgba(186,230,253,0.55)';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI * i) / 3;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * p.radius * 0.78, Math.sin(a) * p.radius * 0.78);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(224,242,254,0.65)';
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(5, p.radius * 0.14), 0, Math.PI * 2);
      ctx.fill();
    });

    this.registerVector('hazard_gravity_well', (ctx, p) => {
      const t = p.time ?? 0;
      ctx.translate(p.x, p.y);
      ctx.fillStyle = 'rgba(139,92,246,0.14)';
      ctx.strokeStyle = 'rgba(192,132,252,0.72)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.rotate(-t * 1.4);
      ctx.strokeStyle = 'rgba(168,85,247,0.6)';
      ctx.setLineDash([10, 8]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 0.64, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.shadowColor = '#a855f7';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#2e1065';
      ctx.strokeStyle = '#e879f9';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(10, p.radius * 0.2), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });

    this.registerVector('hazard_sanction_pillar', (ctx, p) => {
      const prog = p.progress ?? 0;
      const warn = prog > 0.68;
      ctx.translate(p.x, p.y);
      if (warn) {
        ctx.strokeStyle = `rgba(250,204,21,${0.35 + (prog - 0.68) * 1.8})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, p.radius * (1.2 + prog * 0.9), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.shadowColor = warn ? '#facc15' : '#f43f5e';
      ctx.shadowBlur = warn ? 18 : 12;
      ctx.fillStyle = '#1f1024';
      ctx.strokeStyle = warn ? '#fde047' : '#f43f5e';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8 + Math.PI / 8;
        const px = Math.cos(a) * p.radius;
        const py = Math.sin(a) * p.radius;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = warn ? '#fef08a' : '#fb7185';
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(5, p.radius * 0.34), 0, Math.PI * 2);
      ctx.fill();
    });

    this.registerVector('hazard_chrono_rift', (ctx, p) => {
      const t = p.time ?? 0;
      const active = (p.progress ?? 0) > 0.5;
      ctx.translate(p.x, p.y);
      ctx.fillStyle = active ? 'rgba(34,211,238,0.18)' : 'rgba(34,211,238,0.09)';
      ctx.strokeStyle = active ? '#fde047' : 'rgba(34,211,238,0.75)';
      ctx.lineWidth = active ? 2.8 : 2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = active ? '#fef08a' : '#67e8f9';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(t * 2.2) * p.radius * 0.58, Math.sin(t * 2.2) * p.radius * 0.58);
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(-t * 0.8) * p.radius * 0.38, Math.sin(-t * 0.8) * p.radius * 0.38);
      ctx.stroke();
    });

    // Special Room Props (Loop 2)
    this.registerVector('prop_gauntlet_sigil', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.rotate((p.time ?? 0) * 0.45);
      ctx.strokeStyle = 'rgba(244,63,94,0.55)';
      ctx.fillStyle = 'rgba(244,63,94,0.06)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(250,204,21,0.55)';
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI * 2 * i) / 6;
        const r = i % 2 === 0 ? p.radius * 0.78 : p.radius * 0.42;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.stroke();
    });

    this.registerVector('prop_forge_altar', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.shadowColor = '#f59e0b';
      ctx.shadowBlur = 16;
      ctx.fillStyle = 'rgba(245,158,11,0.16)';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-p.radius * 0.85, p.radius * 0.55);
      ctx.lineTo(-p.radius * 0.55, -p.radius * 0.45);
      ctx.lineTo(p.radius * 0.55, -p.radius * 0.45);
      ctx.lineTo(p.radius * 0.85, p.radius * 0.55);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(0, -p.radius * 0.1, 6, 0, Math.PI * 2);
      ctx.fill();
    });

    this.registerVector('prop_law_switch', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.rotate((p.time ?? 0) * 0.8);
      ctx.shadowColor = '#a855f7';
      ctx.shadowBlur = 18;
      ctx.strokeStyle = '#c084fc';
      ctx.fillStyle = 'rgba(168,85,247,0.15)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 0.82, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#22d3ee';
      ctx.beginPath();
      ctx.moveTo(-p.radius * 0.6, 0);
      ctx.lineTo(p.radius * 0.6, 0);
      ctx.moveTo(0, -p.radius * 0.6);
      ctx.lineTo(0, p.radius * 0.6);
      ctx.stroke();
    });

    this.registerVector('prop_synthesis_bench', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.shadowColor = '#22d3ee';
      ctx.shadowBlur = 18;
      ctx.fillStyle = 'rgba(34,211,238,0.16)';
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-p.radius * 0.82, -p.radius * 0.56, p.radius * 1.64, p.radius * 1.12, 8);
      ctx.fill();
      ctx.stroke();
      ctx.rotate((p.time ?? 0) * 1.1);
      ctx.strokeStyle = '#34d399';
      ctx.beginPath();
      ctx.moveTo(0, -p.radius * 0.42);
      ctx.lineTo(p.radius * 0.36, 0);
      ctx.lineTo(0, p.radius * 0.42);
      ctx.lineTo(-p.radius * 0.36, 0);
      ctx.closePath();
      ctx.stroke();
    });

    this.registerVector('prop_vault', (ctx, p) => {
      ctx.translate(p.x, p.y);
      ctx.shadowColor = '#f59e0b';
      ctx.shadowBlur = 18;
      ctx.fillStyle = 'rgba(245,158,11,0.18)';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        const rx = Math.cos(a) * p.radius * 0.84;
        const ry = Math.sin(a) * p.radius * 0.84;
        if (i === 0) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 0.24, 0, Math.PI * 2);
      ctx.fill();
    });

    this.registerVector('swarm_focus_marker', (ctx, p) => {
      const t = p.time ?? 0;
      ctx.translate(p.x, p.y);
      ctx.rotate(t * 2.2);
      ctx.shadowColor = '#fbbf24';
      ctx.shadowBlur = 12;
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = '#34d399';
      ctx.beginPath();
      ctx.moveTo(-12, 0);
      ctx.lineTo(12, 0);
      ctx.moveTo(0, -12);
      ctx.lineTo(0, 12);
      ctx.stroke();
    });

    // Sequence, Discard & Swap synergy card emblems (24 cards)
    const registerCardBadge = (
      spriteId: string,
      fill: string,
      stroke: string,
      glyph: 'eject' | 'swap' | 'chain'
    ): void => {
      this.registerVector(spriteId, (ctx, p) => {
        ctx.translate(p.x, p.y);
        ctx.fillStyle = fill;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        if (glyph === 'eject') {
          ctx.moveTo(-p.radius * 0.45, p.radius * 0.25);
          ctx.lineTo(0, -p.radius * 0.4);
          ctx.lineTo(p.radius * 0.45, p.radius * 0.25);
        } else if (glyph === 'swap') {
          ctx.moveTo(-p.radius * 0.45, -p.radius * 0.2);
          ctx.lineTo(p.radius * 0.45, -p.radius * 0.2);
          ctx.moveTo(p.radius * 0.45, p.radius * 0.2);
          ctx.lineTo(-p.radius * 0.45, p.radius * 0.2);
        } else {
          ctx.moveTo(-p.radius * 0.45, 0);
          ctx.lineTo(0, -p.radius * 0.38);
          ctx.lineTo(p.radius * 0.45, 0);
          ctx.lineTo(0, p.radius * 0.38);
          ctx.closePath();
        }
        ctx.stroke();
      });
    };

    const discardCardSprites = [
      'card_eject_shrapnel_casing',
      'card_discard_vent_capacitor',
      'card_shell_recycler_loader',
      'card_scrap_salvo_primer',
      'card_hot_brass_overload',
      'card_ejection_magnet_coil',
      'card_jettison_rail_slug',
      'card_law_of_spent_brass'
    ];
    for (const id of discardCardSprites) {
      registerCardBadge(id, '#451a03', '#f59e0b', 'eject');
    }

    const swapCardSprites = [
      'card_tactical_slide_swap',
      'card_chamber_index_pulse',
      'card_parity_flip_barrel',
      'card_kinetic_rack_shift',
      'card_twin_chamber_sync',
      'card_revolver_spin_gambit',
      'card_breach_order_breaker',
      'card_law_of_chamber_order'
    ];
    for (const id of swapCardSprites) {
      registerCardBadge(id, '#083344', '#22d3ee', 'swap');
    }

    const chainCardSprites = [
      'card_seq_spark_relay',
      'card_cadence_link_bolt',
      'card_triad_resonance_arc',
      'card_odd_chamber_amplifier',
      'card_even_chamber_stabilizer',
      'card_domino_tracer_round',
      'card_crescendo_rail_finale',
      'card_law_of_unbroken_cadence'
    ];
    for (const id of chainCardSprites) {
      registerCardBadge(id, '#2e1065', '#c084fc', 'chain');
    }

    // Magazine bullet card vector emblems (PR #14)
    const registerBulletCardSprite = (spriteId: string, accent: string): void => {
      this.registerVector(spriteId, (ctx, p) => {
        ctx.translate(p.x, p.y);
        ctx.strokeStyle = accent;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.moveTo(p.radius * 0.65, 0);
        ctx.lineTo(-p.radius * 0.45, -p.radius * 0.42);
        ctx.lineTo(-p.radius * 0.45, p.radius * 0.42);
        ctx.closePath();
        ctx.fill();
      });
    };
    registerBulletCardSprite('card_mag_tracer_primer', '#67e8f9');
    registerBulletCardSprite('card_mag_hollow_primer', '#38bdf8');
    registerBulletCardSprite('card_mag_magnetic_primer', '#818cf8');
    registerBulletCardSprite('card_mag_overdrive_accel', '#34d399');
    registerBulletCardSprite('card_mag_twin_feeder', '#2dd4bf');
    registerBulletCardSprite('card_mag_ricochet_accel', '#7dd3fc');
    registerBulletCardSprite('card_mag_rail_finisher', '#fef08a');
    registerBulletCardSprite('card_mag_shrapnel_finisher', '#fde047');
    registerBulletCardSprite('card_mag_nova_finisher', '#fbbf24');
    registerBulletCardSprite('card_mag_cryo_vent', '#bae6fd');
    registerBulletCardSprite('card_mag_gyro_dampener', '#a7f3d0');
    registerBulletCardSprite('card_mag_quick_rechamber', '#c4b5fd');

    // Overdraw & infinite-fire card vector icons (PR #16)
    const registerCardSigil = (
      spriteId: string,
      stroke: string,
      core: string,
      sides: number
    ): void => {
      this.registerVector(spriteId, (ctx, p) => {
        ctx.translate(p.x, p.y);
        ctx.shadowColor = stroke;
        ctx.shadowBlur = 10;
        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < sides; i++) {
          const a = (Math.PI * 2 * i) / sides - Math.PI / 2;
          const px = Math.cos(a) * p.radius;
          const py = Math.sin(a) * p.radius;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = core;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(3, p.radius * 0.36), 0, Math.PI * 2);
        ctx.fill();
      });
    };
    registerCardSigil('card_temp_volatile_ember', '#fb923c', '#fde047', 5);
    registerCardSigil('card_overdraw_spark_conduit', '#34d399', '#fde047', 6);
    registerCardSigil('card_overdraw_arc_capacitor', '#38bdf8', '#fb923c', 6);
    registerCardSigil('card_overdraw_shrapnel_shell', '#fbbf24', '#f97316', 4);
    registerCardSigil('card_overdraw_magazine_surge', '#22d3ee', '#fb923c', 6);
    registerCardSigil('card_overdraw_hex_canister', '#a78bfa', '#fb923c', 5);
    registerCardSigil('card_overdraw_volatile_payload', '#f97316', '#fef08a', 8);
    registerCardSigil('card_overdraw_rapid_feeder', '#34d399', '#38bdf8', 5);
    registerCardSigil('card_overdraw_chain_detonator', '#fb923c', '#f43f5e', 6);
    registerCardSigil('card_overdraw_storm_core', '#38bdf8', '#fef08a', 8);
    registerCardSigil('card_spec_overdraw_singularity', '#c084fc', '#fb923c', 7);
    registerCardSigil('card_law_infinite_overdrive', '#fde047', '#f97316', 8);

    // Last-shot card & relic vector icons (PR #18)
    const registerEmblem = (spriteId: string, primary: string, accent: string): void => {
      this.registerVector(spriteId, (ctx, p) => {
        ctx.translate(p.x, p.y);
        ctx.strokeStyle = primary;
        ctx.fillStyle = 'rgba(15,23,42,0.85)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.moveTo(p.radius * 0.65, 0);
        ctx.lineTo(-p.radius * 0.45, -p.radius * 0.45);
        ctx.lineTo(-p.radius * 0.2, 0);
        ctx.lineTo(-p.radius * 0.45, p.radius * 0.45);
        ctx.closePath();
        ctx.fill();
      });
    };
    registerEmblem('card_quick_mag_dump', '#22d3ee', '#fde047');
    registerEmblem('card_fan_the_hammer', '#fbbf24', '#38bdf8');
    registerEmblem('card_cascade_vent_purge', '#34d399', '#fde047');
    registerEmblem('card_verdict_empty_sheath', '#c084fc', '#facc15');
    registerEmblem('card_empty_chamber_protocol', '#38bdf8', '#fbbf24');
    registerEmblem('card_phantom_cylinder_loop', '#34d399', '#67e8f9');
    registerEmblem('card_hive_final_feeder', '#f59e0b', '#34d399');
    registerEmblem('card_barrage_last_breech', '#22d3ee', '#fbbf24');
    registerEmblem('card_temp_last_bullet', '#fde047', '#ffffff');
    registerEmblem('card_temp_echo_final_round', '#67e8f9', '#fde047');
    registerEmblem('card_temp_swarm_final_sting', '#fbbf24', '#34d399');
    registerEmblem('card_spec_final_verdict_round', '#e879f9', '#fde047');
    registerEmblem('relic_last_chamber_drum', '#facc15', '#38bdf8');
    registerEmblem('relic_empty_mag_capacitor', '#34d399', '#22d3ee');
    registerEmblem('relic_final_round_seal', '#c084fc', '#fbbf24');

    // Growth & Point-Stack projectiles (sub-archetype gap-fill)
    const registerNeonBolt = (
      spriteId: string,
      outer: string,
      core: string,
      lengthMul: number
    ): void => {
      this.registerVector(spriteId, (ctx, p) => {
        ctx.translate(p.x, p.y);
        if (p.angle) ctx.rotate(p.angle);
        ctx.shadowColor = outer;
        ctx.shadowBlur = 10;
        ctx.fillStyle = outer;
        ctx.beginPath();
        ctx.moveTo(p.radius * lengthMul, 0);
        ctx.lineTo(-p.radius * 0.9, -p.radius * 0.72);
        ctx.lineTo(-p.radius * 0.45, 0);
        ctx.lineTo(-p.radius * 0.9, p.radius * 0.72);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = core;
        ctx.beginPath();
        ctx.arc(p.radius * 0.15, 0, Math.max(2, p.radius * 0.42), 0, Math.PI * 2);
        ctx.fill();
      });
    };
    registerNeonBolt('proj_growth_seed', '#4ade80', '#ecfdf5', 1.7);
    registerNeonBolt('proj_growth_thorn', '#22c55e', '#bbf7d0', 2.0);
    registerNeonBolt('proj_growth_bloom', '#10b981', '#fde047', 1.85);
    registerNeonBolt('proj_point_prism', '#c084fc', '#faf5ff', 1.8);
    registerNeonBolt('proj_point_surge', '#a855f7', '#fde047', 2.2);
    registerNeonBolt('proj_point_ledger', '#e879f9', '#38bdf8', 1.9);

    // Growth & Point-Stack card icons
    registerCardSigil('card_growth_ember_seed', '#4ade80', '#fde047', 6);
    registerCardSigil('card_growth_blood_temper', '#22c55e', '#f43f5e', 5);
    registerCardSigil('card_growth_kill_bloom', '#10b981', '#fbbf24', 8);
    registerCardSigil('card_growth_iron_bark', '#34d399', '#38bdf8', 6);
    registerCardSigil('card_growth_echo_sprout', '#4ade80', '#67e8f9', 5);
    registerCardSigil('card_growth_law_of_evolution', '#22c55e', '#fef08a', 8);
    registerCardSigil('card_point_focus_prism', '#c084fc', '#38bdf8', 4);
    registerCardSigil('card_point_overcharge_surge', '#a855f7', '#fde047', 6);
    registerCardSigil('card_point_aegis_convert', '#c084fc', '#34d399', 6);
    registerCardSigil('card_point_kinetic_refund', '#d946ef', '#67e8f9', 5);
    registerCardSigil('card_point_growth_infuse', '#c084fc', '#4ade80', 7);
    registerCardSigil('card_point_law_of_ledger', '#e879f9', '#facc15', 8);

    // Sub-archetype relic icons (all 12 build pillars)
    registerEmblem('relic_brass_salvage_drum', '#fb923c', '#fde047');
    registerEmblem('relic_chamber_indexer', '#22d3ee', '#c4b5fd');
    registerEmblem('relic_living_codex', '#4ade80', '#fde047');
    registerEmblem('relic_verdict_capacitor', '#c084fc', '#38bdf8');
    registerEmblem('relic_soul_reclaimer', '#34d399', '#a78bfa');
    registerEmblem('relic_arsenal_gyro', '#38bdf8', '#fbbf24');
    registerEmblem('relic_shadow_compass', '#a855f7', '#f43f5e');
    registerEmblem('relic_cadence_metronome', '#34d399', '#22d3ee');
    registerEmblem('relic_ballistic_governor', '#f59e0b', '#38bdf8');
    registerEmblem('relic_alchemical_crucible', '#fde047', '#c084fc');
    registerEmblem('relic_overflow_vent_core', '#f43f5e', '#22d3ee');

    // Hybrid overlimit & combat-hook reactive relic icons
    registerEmblem('relic_ol_hybrid_cv', '#34d399', '#c084fc');
    registerEmblem('relic_ol_hybrid_bs', '#38bdf8', '#fbbf24');
    registerEmblem('relic_ol_hybrid_sv', '#fbbf24', '#c084fc');
    registerEmblem('relic_overdraw_verdict_quill', '#f97316', '#c084fc');
    registerEmblem('relic_chrono_cascade_spool', '#34d399', '#facc15');
    registerEmblem('relic_hive_synthesis_loom', '#4ade80', '#fbbf24');
    registerEmblem('relic_ricochet_chamber_dial', '#22d3ee', '#34d399');
    registerEmblem('relic_flank_overdraw_fang', '#e879f9', '#fb923c');

    // Fallback node
    this.registerVector('fallback_node', (ctx, p) => {
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
    });
  }
}
