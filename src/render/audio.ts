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

    const tone = (
      type: OscillatorType,
      fStart: number,
      fEnd: number,
      dur: number,
      vol: number
    ) => {
      if (!this.ctx || !this.filter) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(fStart, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, fEnd), now + dur);
      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(g);
      g.connect(this.filter);
      osc.start(now);
      osc.stop(now + dur);
    };

    switch (ev.type) {
      case 'shoot':
        tone('triangle', 580, 220, 0.06, 0.14);
        break;
      case 'hit':
        tone('square', 240, 120, 0.04, 0.1);
        break;
      case 'crit':
        tone('sawtooth', 880, 1320, 0.09, 0.18);
        break;
      case 'kill':
        tone('sawtooth', 190 + comboStep * 18, 65, 0.16, 0.24);
        break;
      case 'card_play':
        tone('sine', 420 + comboStep * 28, 760 + comboStep * 32, 0.09, 0.2);
        break;
      case 'card_gen':
        tone('triangle', 520 + comboStep * 45, 980 + comboStep * 50, 0.11, 0.18);
        break;
      case 'bt_enter':
        tone('sine', 340, 92, 0.26, 0.28);
        break;
      case 'bt_exit':
        tone('sine', 120, 440, 0.16, 0.2);
        break;
      case 'dodge':
        tone('triangle', 320, 660, 0.1, 0.18);
        break;
      case 'verdict_boom':
        tone('sawtooth', 160, 42, 0.34, 0.35);
        tone('triangle', 960, 420, 0.24, 0.24);
        break;
      case 'boss_warn':
        tone('sawtooth', 220, 180, 0.32, 0.26);
        break;
      case 'room_clear':
        tone('triangle', 523, 784, 0.24, 0.22);
        break;
      case 'hurt':
        tone('sawtooth', 145, 58, 0.18, 0.28);
        break;
    }
  }
}
