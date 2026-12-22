/**
 * Zero-dependency Web Audio API sound & music engine for PanQuiz Live.
 * Never throws if a browser blocks autoplay before user interaction.
 */
class QuizAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lobbyInterval: number | null = null;
  private lobbyStep = 0;
  private suspenseInterval: number | null = null;
  private suspenseStep = 0;
  private activeTimeouts: number[] = [];

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === "undefined") return null;
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  public unlock(): void {
    this.ensureContext();
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.stopLobbyMusic();
      this.stopQuestionSuspense();
      this.clearTimeouts();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private clearTimeouts(): void {
    for (const id of this.activeTimeouts) {
      window.clearTimeout(id);
    }
    this.activeTimeouts = [];
  }

  private schedule(fn: () => void, delayMs: number): void {
    const id = window.setTimeout(() => {
      this.activeTimeouts = this.activeTimeouts.filter((t) => t !== id);
      if (!this.muted) fn();
    }, delayMs);
    this.activeTimeouts.push(id);
  }

  private playTone(
    freq: number,
    durationSec: number,
    type: OscillatorType = "sine",
    volume = 0.12,
    startDelaySec = 0
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + startDelaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + durationSec + 0.04);
  }

  /** Light, upbeat waiting loop while players join the lobby. */
  public startLobbyMusic(): void {
    if (this.muted || this.lobbyInterval !== null) return;
    // Cheerful major pentatonic groove (C5, D5, E5, G5, A5)
    const melody = [523.25, 659.25, 783.99, 659.25, 587.33, 783.99, 880.0, 783.99];
    const bass = [261.63, 261.63, 196.0, 196.0, 220.0, 220.0, 174.61, 196.0];

    const tick = () => {
      if (this.muted) {
        this.stopLobbyMusic();
        return;
      }
      const idx = this.lobbyStep % melody.length;
      this.playTone(melody[idx], 0.32, "triangle", 0.065);
      if (idx % 2 === 0) {
        this.playTone(bass[idx], 0.48, "sine", 0.05);
      }
      this.lobbyStep += 1;
    };

    tick();
    this.lobbyInterval = window.setInterval(tick, 460);
  }

  public stopLobbyMusic(): void {
    if (this.lobbyInterval !== null) {
      window.clearInterval(this.lobbyInterval);
      this.lobbyInterval = null;
    }
  }

  /** Exciting, gentle suspense loop while a question is live (presenter side only). */
  public startQuestionSuspense(): void {
    if (this.muted || this.suspenseInterval !== null) return;
    // Quiz-show tension groove: warm pulsing bass + soft rising pluck notes
    const bassLine = [110.0, 110.0, 98.0, 98.0, 87.31, 87.31, 82.41, 82.41]; // A2, G2, F2, E2
    const arpNotes = [329.63, 440.0, 392.0, 440.0, 349.23, 440.0, 329.63, 493.88];

    const tick = () => {
      if (this.muted) {
        this.stopQuestionSuspense();
        return;
      }
      const idx = this.suspenseStep % arpNotes.length;
      const isDownbeat = idx % 2 === 0;

      // Soft pulsing low bass on main beats for subtle excitement
      if (isDownbeat) {
        this.playTone(bassLine[idx], 0.36, "sine", 0.08);
      }
      // Subtle rhythmic pluck between beats
      this.playTone(arpNotes[idx], 0.16, "triangle", isDownbeat ? 0.04 : 0.05);
      this.suspenseStep += 1;
    };

    tick();
    this.suspenseInterval = window.setInterval(tick, 340);
  }

  public stopQuestionSuspense(): void {
    if (this.suspenseInterval !== null) {
      window.clearInterval(this.suspenseInterval);
      this.suspenseInterval = null;
    }
  }

  /** Soft countdown tick during the last 5 seconds of a question. */
  public playTick(urgent = false): void {
    this.playTone(urgent ? 980 : 720, 0.08, "triangle", urgent ? 0.1 : 0.065);
  }

  /** Crisp chime when a question's results are revealed. */
  public playRevealChime(): void {
    this.playTone(523.25, 0.35, "triangle", 0.11, 0);
    this.playTone(659.25, 0.35, "triangle", 0.1, 0.07);
    this.playTone(783.99, 0.45, "triangle", 0.11, 0.14);
  }

  /** Soft marimba-style pop when live poll votes arrive (presenter side only). */
  public playVotePop(): void {
    const pitch = 580 + Math.random() * 160;
    this.playTone(pitch, 0.09, "sine", 0.065, 0);
  }

  /** Subtle suspense drumroll using filtered white noise pulses. */
  public playDrumroll(durationMs = 1700): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const pulseCount = Math.max(8, Math.floor(durationMs / 85));
    for (let i = 0; i < pulseCount; i++) {
      const progress = i / pulseCount;
      const delayMs = i * (durationMs / pulseCount);
      this.schedule(() => {
        const innerCtx = this.ensureContext();
        if (!innerCtx) return;
        const now = innerCtx.currentTime;
        const bufferSize = Math.floor(innerCtx.sampleRate * 0.045);
        const buffer = innerCtx.createBuffer(1, bufferSize, innerCtx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let j = 0; j < bufferSize; j++) {
          data[j] = (Math.random() * 2 - 1) * (1 - j / bufferSize);
        }
        const noise = innerCtx.createBufferSource();
        noise.buffer = buffer;

        const filter = innerCtx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(900 + progress * 900, now);

        const gain = innerCtx.createGain();
        gain.gain.setValueAtTime(0.03 + progress * 0.05, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

        noise.connect(filter);
        filter.connect(gain);
        gain.connect(innerCtx.destination);
        noise.start(now);
      }, delayMs);
    }
  }

  /** Celebratory sounds for 3rd, 2nd, and 1st place winner reveals. */
  public playPodiumReveal(place: 1 | 2 | 3): void {
    if (place === 3) {
      this.playTone(392.0, 0.35, "triangle", 0.12, 0);
      this.playTone(523.25, 0.5, "triangle", 0.14, 0.11);
    } else if (place === 2) {
      this.playTone(440.0, 0.35, "triangle", 0.13, 0);
      this.playTone(554.37, 0.35, "triangle", 0.13, 0.1);
      this.playTone(659.25, 0.55, "triangle", 0.15, 0.2);
    } else {
      // Grand major fanfare for 1st place!
      this.playTone(523.25, 0.22, "triangle", 0.15, 0);
      this.playTone(659.25, 0.22, "triangle", 0.15, 0.12);
      this.playTone(783.99, 0.22, "triangle", 0.16, 0.24);
      this.playTone(1046.5, 0.9, "triangle", 0.18, 0.38);
      this.playTone(783.99, 0.85, "sine", 0.11, 0.38);
      this.playTone(523.25, 0.85, "sine", 0.11, 0.38);
      // Sparkle overtone
      this.playTone(1318.5, 0.55, "sine", 0.08, 0.55);
    }
  }

  public stopAll(): void {
    this.stopLobbyMusic();
    this.stopQuestionSuspense();
    this.clearTimeouts();
  }
}

export const quizAudio = new QuizAudioEngine();
