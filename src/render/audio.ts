import type { AudioEvent } from '../core/types.ts';

export class ProceduralAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  public muted = false;

  public unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    try {
      this.ctx = new AudioCtx();
      this.filter = this.ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 18000;
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.22;
      this.filter.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    } catch {
      this.ctx = null;
    }
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        mute ? 0 : 0.22,
        this.ctx.currentTime,
        0.02
      );
    }
  }

  public setBulletTimeFilter(active: boolean): void {
    if (!this.filter || !this.ctx) return;
    this.filter.frequency.setTargetAtTime(
      active ? 680 : 18000,
      this.ctx.currentTime,
      0.06
    );
  }

  public playEvents(events: AudioEvent[]): void {
    if (this.muted || !this.ctx || !this.filter || this.ctx.state !== 'running') {
      return;
    }
    for (const ev of events) {
      this.playOne(ev);
    }
  }

  private playOne(ev: AudioEvent): void {
    if (!this.ctx || !this.filter) return;
    const now = this.ctx.currentTime;
    const comboStep = Math.min(12, ev.combo ?? 0);
    // Pentatonic semitone steps for musical combo escalation
    const pentatonic = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28];
    const semi = pentatonic[comboStep] ?? 0;
    const pitchMul = Math.pow(2, semi / 12);

    const tone = (
      type: OscillatorType,
      fStart: number,
      fEnd: number,
      dur: number,
      vol: number,
      delay = 0
    ) => {
      if (!this.ctx || !this.filter) return;
      const start = now + delay;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(28, fStart), start);
      osc.frequency.exponentialRampToValueAtTime(Math.max(28, fEnd), start + dur);
      g.gain.setValueAtTime(Math.max(0.001, vol), start);
      g.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(g);
      g.connect(this.filter);
      osc.start(start);
      osc.stop(start + dur);
    };

    switch (ev.type) {
      case 'shoot': {
        const weight = Math.max(0.5, Math.min(2.2, ev.caliberWeight ?? 0.9));
        const heat = Math.max(0, Math.min(1, ev.heatRatio ?? 0));
        const tier = Math.max(0, Math.min(3, ev.comboTier ?? 0));
        switch (ev.archetype) {
          case 'cascade':
            tone('sine', 760, 420, 0.055, 0.12);
            tone('triangle', 1140, 880, 0.04, 0.07);
            break;
          case 'swarm':
            tone('square', 320, 145, 0.045, 0.09);
            tone('triangle', 520, 260, 0.05, 0.08);
            break;
          case 'verdict':
            tone('sawtooth', 480, 190, 0.08, 0.13);
            tone('sine', 720, 540, 0.07, 0.08);
            break;
          case 'barrage':
          default: {
            const pitchScale = (1 / Math.pow(weight, 0.55)) * (1 + heat * 0.12 + tier * 0.07);
            const dur = 0.045 + weight * 0.026;
            const vol = Math.min(0.24, 0.1 + weight * 0.045);
            tone('triangle', 620 * pitchScale, 220 * pitchScale, dur, vol);
            tone('sine', 920 * pitchScale, 420 * pitchScale, dur * 0.72, vol * 0.55);
            if (weight >= 1.25) {
              tone('sine', 135 / Math.sqrt(weight), 42, 0.11, Math.min(0.22, 0.11 * weight));
            }
            if (tier >= 2) {
              tone('triangle', 880 + tier * 170, 1260 + tier * 190, 0.055, 0.085, 0.012);
            }
            if (heat >= 0.55) {
              tone('sawtooth', 1450 + heat * 420, 900, 0.035, 0.045);
            }
            break;
          }
        }
        break;
      }
      case 'hit':
        tone('square', 240, 120, 0.04, 0.1);
        break;
      case 'crit':
        tone('sawtooth', 880, 1320, 0.09, 0.17);
        tone('triangle', 1320, 1760, 0.08, 0.1, 0.02);
        break;
      case 'kill': {
        const root = 196 * pitchMul;
        tone('sawtooth', root, Math.max(55, root * 0.45), 0.16, 0.2);
        tone('triangle', root * 1.5, root * 2.0, 0.14, 0.13, 0.03);
        break;
      }
      case 'card_play': {
        const root = 330 * pitchMul;
        tone('sine', root, root * 1.25, 0.09, 0.18);
        tone('triangle', root * 1.5, root * 2.0, 0.1, 0.12, 0.025);
        break;
      }
      case 'card_gen':
        tone('triangle', 520 + comboStep * 42, 980 + comboStep * 46, 0.11, 0.17);
        break;
      case 'card_synth':
        tone('triangle', 440, 880, 0.15, 0.22);
        tone('sine', 660, 1320, 0.18, 0.16, 0.04);
        tone('triangle', 990, 1480, 0.14, 0.12, 0.08);
        break;
      case 'bt_enter':
        tone('sine', 340, 88, 0.26, 0.26);
        tone('triangle', 170, 54, 0.28, 0.14);
        break;
      case 'bt_exit':
        tone('sine', 120, 440, 0.16, 0.2);
        break;
      case 'bt_heartbeat':
        // Subtle low-frequency double-thump heartbeat during bullet time
        tone('sine', 62, 38, 0.11, 0.13, 0);
        tone('sine', 54, 34, 0.12, 0.1, 0.14);
        break;
      case 'dodge':
        tone('triangle', 320, 660, 0.1, 0.18);
        break;
      case 'verdict_boom':
        tone('sawtooth', 160, 42, 0.34, 0.34);
        tone('triangle', 960, 420, 0.24, 0.22);
        tone('sine', 85, 32, 0.38, 0.24);
        break;
      case 'boss_warn':
        tone('sawtooth', 220, 165, 0.32, 0.22);
        tone('sine', 110, 68, 0.34, 0.2);
        break;
      case 'boss_phase': {
        const phaseBoost = Math.min(2, (ev.phase ?? 2) * 0.5);
        tone('sine', 98, 32, 0.45, 0.32);
        tone('sawtooth', 148 * phaseBoost, 58, 0.38, 0.22);
        tone('triangle', 640, 290, 0.26, 0.16, 0.04);
        break;
      }
      case 'danger_detonate':
        tone('sawtooth', 290, 82, 0.16, 0.2);
        tone('square', 460, 140, 0.1, 0.11);
        break;
      case 'room_clear':
        tone('triangle', 523, 659, 0.18, 0.2);
        tone('sine', 659, 784, 0.24, 0.18, 0.08);
        break;
      case 'hurt':
        tone('sawtooth', 145, 58, 0.18, 0.28);
        break;
      case 'chamber_click': {
        // Crisp mechanical chamber bolt click
        const clickPitch = 1480 + (ev.intensity ?? 0.5) * 260;
        tone('square', clickPitch, 520, 0.022, 0.09);
        tone('triangle', 2200, 1180, 0.018, 0.06, 0.012);
        break;
      }
      case 'recoil_heavy': {
        // Low-end punchy heavy ballistic thump + metallic slide
        const weight = Math.min(1.6, Math.max(0.8, ev.intensity ?? 1));
        tone('sine', 135 * weight, 38, 0.19, 0.28);
        tone('sawtooth', 210, 62, 0.12, 0.18);
        tone('triangle', 680, 220, 0.06, 0.09, 0.015);
        break;
      }
      case 'last_bullet_ping': {
        // Iconic high-clarity metallic ping on final magazine round
        tone('sine', 2349, 2280, 0.28, 0.2);
        tone('triangle', 3520, 3440, 0.22, 0.13, 0.008);
        tone('sine', 1175, 1140, 0.18, 0.09, 0.015);
        break;
      }
      case 'reload_snap': {
        // Two-stage magazine lock-in + slide rack snap
        tone('square', 420, 190, 0.04, 0.13, 0);
        tone('triangle', 980, 1560, 0.055, 0.15, 0.055);
        tone('sine', 1860, 1320, 0.06, 0.1, 0.07);
        break;
      }
      case 'combo_arpeggio': {
        // Ascending pentatonic sequence combo arpeggio
        const base = 440 * pitchMul;
        tone('triangle', base, base * 1.02, 0.08, 0.14, 0);
        tone('triangle', base * 1.25, base * 1.28, 0.08, 0.14, 0.045);
        tone('sine', base * 1.5, base * 1.56, 0.11, 0.16, 0.09);
        break;
      }
      case 'overflow_boom': {
        // Sub-bass shockwave blast + crystalline overtone sweep
        const power = Math.min(1.8, Math.max(0.9, ev.intensity ?? 1));
        tone('sine', 110 * power, 28, 0.42, 0.32, 0);
        tone('sawtooth', 195, 48, 0.3, 0.22, 0.01);
        tone('triangle', 840, 320, 0.24, 0.16, 0.025);
        break;
      }
      case 'synth_fuse': {
        // Shimmering harmonic synthesis fusion chime
        tone('sine', 523.25, 659.25, 0.16, 0.16, 0);
        tone('triangle', 783.99, 1046.5, 0.2, 0.15, 0.04);
        tone('sine', 1318.5, 1567.98, 0.24, 0.13, 0.085);
        break;
      }
      case 'stance_swap': {
        // Metallic weapon chamber lock-in + stance-inflected harmonic slide
        const stancePitchMap: Record<string, number> = {
          shotgun: 0.84,
          railgun: 1.24,
          gatling: 1.06,
          sniper: 1.32,
          plasma_cannon: 0.92,
          blade_gun: 1.18,
          ricochet_carbine: 1.12,
          mortar: 0.78
        };
        const mul = ev.stanceId ? (stancePitchMap[ev.stanceId] ?? 1) : 1;
        tone('square', 1120 * mul, 420 * mul, 0.032, 0.12, 0);
        tone('triangle', 540 * mul, 1080 * mul, 0.075, 0.15, 0.028);
        tone('sine', 1480 * mul, 1180 * mul, 0.095, 0.11, 0.052);
        break;
      }
      case 'backstab_crit': {
        // Sharp directional ambush blade slice + high-clarity critical sting
        const power = Math.min(1.6, Math.max(0.85, ev.intensity ?? 1));
        tone('sawtooth', 1640 * power, 520, 0.065, 0.16, 0);
        tone('triangle', 1180, 2240 * power, 0.09, 0.18, 0.015);
        tone('sine', 180, 62, 0.11, 0.15, 0.01);
        break;
      }
      case 'summon_revive': {
        // Ethereal emerald resurrection chord + crystalline overtone shimmer
        const scale = Math.min(1.5, Math.max(0.85, ev.intensity ?? 1));
        tone('sine', 293.66, 440 * Math.min(1.2, scale), 0.19, 0.16, 0);
        tone('triangle', 440, 659.25, 0.21, 0.14, 0.045);
        tone('sine', 880, 1174.66, 0.22, 0.11, 0.095);
        break;
      }
      case 'card_growth': {
        // Rising botanical/upgrade pentatonic chime
        const base = 392 * Math.min(1.5, 0.92 + (ev.intensity ?? 1) * 0.12) * Math.min(1.4, pitchMul);
        tone('sine', base, base * 1.12, 0.09, 0.14, 0);
        tone('triangle', base * 1.25, base * 1.38, 0.11, 0.14, 0.042);
        tone('sine', base * 1.5, base * 1.88, 0.14, 0.13, 0.088);
        break;
      }
      case 'point_spend': {
        // Resonant violet point-stack discharge wave
        const power = Math.min(1.8, Math.max(0.85, ev.intensity ?? 1));
        tone('sine', 220 * power, 72, 0.28, 0.22, 0);
        tone('triangle', 440, 880 * Math.min(1.3, power), 0.18, 0.15, 0.02);
        tone('sine', 659.25, 1318.5, 0.2, 0.12, 0.055);
        break;
      }
      case 'card_discard': {
        // Crisp tactile card-eject flick + subtle release click
        tone('triangle', 680, 240, 0.055, 0.12, 0);
        tone('square', 1320, 640, 0.024, 0.075, 0.024);
        break;
      }
    }
  }
}
