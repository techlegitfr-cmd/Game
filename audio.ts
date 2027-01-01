import { TeacherRole } from './types';

function makeDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 256;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const deg = Math.PI / 180;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
  }
  return curve;
}

export class MemeAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private muted = false;
  private voicesEnabled = true;
  private lastVoiceAt = 0;
  private lastVineBoomAt = 0;
  private lastWhistleAt = 0;
  private lastClassroomChatterAt = -8;
  private distCurve = makeDistortionCurve(24);
  private selectedHindiVoice: SpeechSynthesisVoice | null = null;
  private selectedFallbackVoice: SpeechSynthesisVoice | null = null;
  private voiceLabel = 'Default';
  private onVoicesChangedBound: (() => void) | null = null;

  constructor() {
    this.initVoiceSelection();
  }

  private initVoiceSelection(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const pick = () => {
      const voices = window.speechSynthesis.getVoices();
      if (!voices.length) return;

      // Prefer Google Hindi (hi-IN) -> Microsoft Hindi -> any hi-* voice -> Indian English (en-IN)
      const hiVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('hi'));
      const bestHi =
        hiVoices.find((v) => /google/i.test(v.name)) ||
        hiVoices.find((v) => /swara|madhur|kalpana|hemant|lekha|natural|neural/i.test(v.name)) ||
        hiVoices[0] ||
        null;

      const enInVoices = voices.filter((v) => v.lang.toLowerCase() === 'en-in');
      const bestEnIn =
        enInVoices.find((v) => /google/i.test(v.name)) ||
        enInVoices.find((v) => /natural|neural|neerja|prabhat|rishi/i.test(v.name)) ||
        enInVoices[0] ||
        null;

      this.selectedHindiVoice = bestHi;
      this.selectedFallbackVoice = bestEnIn;
      if (bestHi) {
        this.voiceLabel = `Hindi (${bestHi.name.replace(/Microsoft |Google /i, '').split(' ')[0]})`;
      } else if (bestEnIn) {
        this.voiceLabel = `Indian English`;
      } else {
        this.voiceLabel = 'Standard Voice';
      }
    };

    pick();
    this.onVoicesChangedBound = pick;
    window.speechSynthesis.addEventListener?.('voiceschanged', pick);
  }

  public getVoiceLabel(): string {
    return this.voiceLabel;
  }

  public unlock(): void {
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();

      // Studio-clean DynamicsCompressor so meme SFX hit crisp without clipping
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 5;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.14;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.78;
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private getBus(): AudioNode | null {
    return this.compressor ?? this.masterGain;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : 0.78, this.ctx.currentTime, 0.03);
    }
    if (m && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setVoicesEnabled(v: boolean): void {
    this.voicesEnabled = v;
    if (!v && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  public isVoicesEnabled(): boolean {
    return this.voicesEnabled;
  }

  public dispose(): void {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        if (this.onVoicesChangedBound) {
          window.speechSynthesis.removeEventListener?.('voiceschanged', this.onVoicesChangedBound);
        }
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
      this.compressor = null;
    }
  }

  // Crisp Vine Boom meme bass drop
  public playVineBoom(): void {
    const bus = this.getBus();
    if (this.muted || !this.ctx || !bus) return;
    const now = this.ctx.currentTime;
    if (now - this.lastVineBoomAt < 1.1) return;
    this.lastVineBoomAt = now;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(25, now + 0.85);

    const osc2 = this.ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(98, now);
    osc2.frequency.exponentialRampToValueAtTime(32, now + 0.32);

    const shaper = this.ctx.createWaveShaper();
    shaper.curve = this.distCurve;
    shaper.oversample = '2x';

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(320, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.95, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.32, now + 0.24);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.05);

    osc.connect(shaper);
    osc2.connect(shaper);
    shaper.connect(lp);
    lp.connect(gain);
    gain.connect(bus);

    osc.start(now);
    osc2.start(now);
    osc.stop(now + 1.1);
    osc2.stop(now + 0.45);
  }

  // PT Sir's piercing pea-whistle trill
  public playWhistle(): void {
    const bus = this.getBus();
    if (this.muted || !this.ctx || !bus) return;
    const now = this.ctx.currentTime;
    if (now - this.lastWhistleAt < 1.5) return;
    this.lastWhistleAt = now;

    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    osc1.type = 'sine';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(2720, now);
    osc2.frequency.setValueAtTime(2890, now);

    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(38, now);
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 115;
    lfo.connect(lfoGain);
    lfoGain.connect(osc1.frequency);
    lfoGain.connect(osc2.frequency);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.035);
    gain.gain.setValueAtTime(0.22, now + 0.36);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(bus);

    osc1.start(now);
    osc2.start(now);
    lfo.start(now);

    osc1.stop(now + 0.55);
    osc2.stop(now + 0.55);
    lfo.stop(now + 0.55);
  }

  // Falling Steel Pipe / Tiffin Clang meme SFX
  public playMetalPipe(): void {
    const bus = this.getBus();
    if (this.muted || !this.ctx || !bus) return;
    const now = this.ctx.currentTime;
    const partials = [487, 792, 1185, 1690, 2340, 3110];
    const gains = [0.22, 0.28, 0.2, 0.14, 0.1, 0.06];

    partials.forEach((freq, idx) => {
      if (!this.ctx || !bus) return;
      const osc = this.ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'square' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.96, now + 1.15);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(gains[idx], now + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.95 + idx * 0.11);

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = freq;
      bp.Q.value = 14;

      osc.connect(bp);
      bp.connect(g);
      g.connect(bus);

      osc.start(now);
      osc.stop(now + 1.65);
    });
  }

  public playDunDunDun(): void {
    const bus = this.getBus();
    if (this.muted || !this.ctx || !bus) return;
    const now = this.ctx.currentTime;
    const hits = [
      { t: 0.0, freqs: [146.8, 220, 293.6], dur: 0.22 },
      { t: 0.24, freqs: [138.6, 207.6, 277.2], dur: 0.22 },
      { t: 0.48, freqs: [130.8, 155.6, 196, 261.6], dur: 0.95 },
    ];
    hits.forEach((hit) => {
      hit.freqs.forEach((f) => {
        if (!this.ctx || !bus) return;
        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f, now + hit.t);

        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(980, now + hit.t);
        lp.frequency.exponentialRampToValueAtTime(280, now + hit.t + hit.dur);

        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.001, now + hit.t);
        g.gain.linearRampToValueAtTime(0.14, now + hit.t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, now + hit.t + hit.dur);

        osc.connect(lp);
        lp.connect(g);
        g.connect(bus);

        osc.start(now + hit.t);
        osc.stop(now + hit.t + hit.dur + 0.03);
      });
    });
  }

  public playSchoolBell(): void {
    const bus = this.getBus();
    if (this.muted || !this.ctx || !bus) return;
    const now = this.ctx.currentTime;
    const freqs = [330, 660, 987, 1340];
    freqs.forEach((f, i) => {
      if (!this.ctx || !bus) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.24 / (i + 1), now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.5 - i * 0.2);

      osc.connect(g);
      g.connect(bus);
      osc.start(now);
      osc.stop(now + 1.55);
    });
  }

  public playAirhorn(): void {
    const bus = this.getBus();
    if (this.muted || !this.ctx || !bus) return;
    const now = this.ctx.currentTime;
    const blasts = [0, 0.22, 0.44];
    blasts.forEach((offset, bi) => {
      const dur = bi === 2 ? 0.65 : 0.16;
      const chord = [440, 443.5, 554.37, 659.25];
      chord.forEach((f) => {
        if (!this.ctx || !bus) return;
        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f, now + offset);

        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1150, now + offset);
        bp.Q.value = 1.6;

        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.001, now + offset);
        g.gain.linearRampToValueAtTime(0.11, now + offset + 0.015);
        g.gain.setValueAtTime(0.1, now + offset + dur - 0.03);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);

        osc.connect(bp);
        bp.connect(g);
        g.connect(bus);
        osc.start(now + offset);
        osc.stop(now + offset + dur + 0.02);
      });
    });
  }

  public playSadTrombone(): void {
    const bus = this.getBus();
    if (this.muted || !this.ctx || !bus) return;
    const now = this.ctx.currentTime;
    const notes = [
      { f: 293.66, t: 0.0, d: 0.34, slide: false },
      { f: 277.18, t: 0.38, d: 0.34, slide: false },
      { f: 261.63, t: 0.76, d: 0.34, slide: false },
      { f: 246.94, t: 1.14, d: 0.95, slide: true },
    ];
    notes.forEach((n) => {
      if (!this.ctx || !bus) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(n.f, now + n.t);
      if (n.slide) {
        osc.frequency.linearRampToValueAtTime(n.f - 18, now + n.t + n.d);
      }

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(750, now + n.t);
      lp.frequency.linearRampToValueAtTime(420, now + n.t + n.d);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + n.t);
      g.gain.linearRampToValueAtTime(0.22, now + n.t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + n.t + n.d);

      osc.connect(lp);
      lp.connect(g);
      g.connect(bus);
      osc.start(now + n.t);
      osc.stop(now + n.t + n.d + 0.04);
    });
  }

  public playPickup(kind: 'key' | 'samosa' | 'tiffin'): void {
    const bus = this.getBus();
    if (this.muted || !this.ctx || !bus) return;
    const now = this.ctx.currentTime;
    const seq =
      kind === 'key'
        ? [587.3, 880, 1174.6]
        : kind === 'samosa'
          ? [523.2, 659.2, 784]
          : [392, 523.2];

    seq.forEach((f, i) => {
      if (!this.ctx || !bus) return;
      const osc = this.ctx.createOscillator();
      osc.type = kind === 'key' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.075);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + i * 0.075);
      g.gain.linearRampToValueAtTime(0.22, now + i * 0.075 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.075 + 0.25);

      osc.connect(g);
      g.connect(bus);
      osc.start(now + i * 0.075);
      osc.stop(now + i * 0.075 + 0.28);
    });
  }

  public playLockerToggle(): void {
    const bus = this.getBus();
    if (this.muted || !this.ctx || !bus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.14);

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 520;
    bp.Q.value = 5;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(bp);
    bp.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playFootstep(sprinting: boolean, crouching: boolean): void {
    const bus = this.getBus();
    if (this.muted || !this.ctx || !bus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    const baseFreq = crouching ? 90 : sprinting ? 135 : 112;
    osc.frequency.setValueAtTime(baseFreq + Math.random() * 18, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.065);

    const g = this.ctx.createGain();
    const vol = crouching ? 0.035 : sprinting ? 0.12 : 0.065;
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    osc.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public updateClassroomAmbience(insideClassroom: boolean): void {
    if (!insideClassroom || this.muted || !this.ctx || !this.getBus()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastClassroomChatterAt < 6.5) return;
    this.lastClassroomChatterAt = now;

    const duration = 0.9;
    const buffer = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * duration), this.ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() * 2 - 1) * 0.18;

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const lowPass = this.ctx.createBiquadFilter();
    lowPass.type = 'lowpass';
    lowPass.frequency.value = 1450;
    const highPass = this.ctx.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = 260;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.014, now + 0.12);
    gain.gain.setValueAtTime(0.014, now + 0.48);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    source.connect(highPass);
    highPass.connect(lowPass);
    lowPass.connect(gain);
    gain.connect(this.getBus()!);
    source.start(now);
    source.stop(now + duration);
  }

  public playHeartbeat(intensity: number): void {
    const bus = this.getBus();
    if (this.muted || !this.ctx || !bus) return;
    const now = this.ctx.currentTime;
    const vol = 0.06 + intensity * 0.2;
    [0, 0.18].forEach((offset, i) => {
      if (!this.ctx || !bus) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(i === 0 ? 64 : 52, now + offset);
      osc.frequency.exponentialRampToValueAtTime(30, now + offset + 0.12);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + offset);
      g.gain.linearRampToValueAtTime(i === 0 ? vol : vol * 0.72, now + offset + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.14);

      osc.connect(g);
      g.connect(bus);
      osc.start(now + offset);
      osc.stop(now + offset + 0.16);
    });
  }

  /**
   * Crystal-clear Hindi voice line player!
   * Uses genuine Devanagari Hindi when a hi-IN voice is installed,
   * otherwise falls back cleanly to Hinglish with en-IN voice.
   */
  public speakHindi(
    hindiDevanagari: string,
    hinglishFallback: string,
    role: TeacherRole | 'narrator',
    force = false,
  ): void {
    if (this.muted || !this.voicesEnabled) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const now = performance.now();
    if (!force && now - this.lastVoiceAt < 2300) return;
    this.lastVoiceAt = now;

    try {
      const useHindi = Boolean(this.selectedHindiVoice);
      const raw = useHindi ? hindiDevanagari : hinglishFallback;
      const clean = raw.replace(/["!]+/g, ' ').trim();
      const u = new SpeechSynthesisUtterance(clean);

      if (useHindi && this.selectedHindiVoice) {
        u.voice = this.selectedHindiVoice;
        u.lang = this.selectedHindiVoice.lang || 'hi-IN';
      } else if (this.selectedFallbackVoice) {
        u.voice = this.selectedFallbackVoice;
        u.lang = this.selectedFallbackVoice.lang || 'en-IN';
      } else {
        u.lang = 'hi-IN';
      }

      u.volume = 1.0;
      // Distinct, clear, non-garbled pitch & rate per character
      switch (role) {
        case 'principal':
          u.pitch = 0.76;
          u.rate = 0.94;
          break;
        case 'sports':
          u.pitch = 0.94;
          u.rate = 1.08;
          break;
        case 'coordinator':
          u.pitch = 1.05;
          u.rate = 1.0;
          break;
        case 'maths':
          u.pitch = 0.88;
          u.rate = 0.96;
          break;
        case 'hindi':
          u.pitch = 1.24;
          u.rate = 0.98;
          break;
        case 'canteen':
          u.pitch = 0.96;
          u.rate = 1.05;
          break;
        case 'durgesh':
          u.pitch = 0.92;
          u.rate = 0.99;
          break;
        default:
          u.pitch = 1.0;
          u.rate = 1.0;
      }

      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch {
      // silent fallback
    }
  }

  // Crisp martial-arts air swoosh for punches, kicks & teacher swings
  public playWhoosh(heavy = false): void {
    const bus = this.getBus();
    if (this.muted || !this.ctx || !bus) return;
    const now = this.ctx.currentTime;
    const dur = heavy ? 0.22 : 0.14;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.sin((i / len) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(heavy ? 480 : 950, now);
    bp.frequency.exponentialRampToValueAtTime(heavy ? 180 : 320, now + dur);
    bp.Q.value = 1.4;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(heavy ? 0.34 : 0.2, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(bp);
    bp.connect(g);
    g.connect(bus);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  // Meaty layered punch / kick impact SFX
  public playHitImpact(kind: 'light' | 'heavy' | 'special' = 'light'): void {
    const bus = this.getBus();
    if (this.muted || !this.ctx || !bus) return;
    const now = this.ctx.currentTime;

    // Sub-bass body thump
    const osc = this.ctx.createOscillator();
    osc.type = kind === 'special' ? 'sawtooth' : 'sine';
    const startF = kind === 'special' ? 190 : kind === 'heavy' ? 165 : 140;
    const endF = kind === 'special' ? 28 : 38;
    const dur = kind === 'special' ? 0.34 : kind === 'heavy' ? 0.22 : 0.13;
    osc.frequency.setValueAtTime(startF, now);
    osc.frequency.exponentialRampToValueAtTime(endF, now + dur);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(kind === 'special' ? 680 : 420, now);

    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.001, now);
    og.gain.linearRampToValueAtTime(kind === 'special' ? 0.92 : kind === 'heavy' ? 0.72 : 0.5, now + 0.006);
    og.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(lp);
    lp.connect(og);
    og.connect(bus);
    osc.start(now);
    osc.stop(now + dur + 0.02);

    // Crisp slap transient crack
    const crackDur = kind === 'light' ? 0.06 : 0.11;
    const len = Math.floor(this.ctx.sampleRate * crackDur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = kind === 'special' ? 1400 : 1850;
    hp.Q.value = 1.2;

    const ng = this.ctx.createGain();
    ng.gain.value = kind === 'special' ? 0.6 : kind === 'heavy' ? 0.45 : 0.32;

    noise.connect(hp);
    hp.connect(ng);
    ng.connect(bus);
    noise.start(now);
    noise.stop(now + crackDur + 0.01);
  }

  // Guard / Block metallic-wood parry clack
  public playBlockClang(): void {
    const bus = this.getBus();
    if (this.muted || !this.ctx || !bus) return;
    const now = this.ctx.currentTime;
    [320, 610, 940].forEach((f, idx) => {
      if (!this.ctx || !bus) return;
      const osc = this.ctx.createOscillator();
      osc.type = idx === 0 ? 'triangle' : 'square';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.78, now + 0.12);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.18 / (idx + 1), now + 0.004);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

      osc.connect(g);
      g.connect(bus);
      osc.start(now);
      osc.stop(now + 0.16);
    });
  }

  // Dramatic school boxing-bell KO gong
  public playKoGong(): void {
    const bus = this.getBus();
    if (this.muted || !this.ctx || !bus) return;
    const now = this.ctx.currentTime;
    [0, 0.24, 0.48].forEach((off, hit) => {
      [420, 840, 1272, 1690].forEach((f, i) => {
        if (!this.ctx || !bus) return;
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f * (1 - hit * 0.01), now + off);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.001, now + off);
        g.gain.linearRampToValueAtTime(0.28 / (i + 1), now + off + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0008, now + off + 0.95);
        osc.connect(g);
        g.connect(bus);
        osc.start(now + off);
        osc.stop(now + off + 1.0);
      });
    });
  }
}
