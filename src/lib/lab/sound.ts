/**
 * Laboratorio · sonido.
 *
 * Sin archivos, sin dependencias: un solo `AudioContext` que se sintetiza al
 * vuelo. Cada gesto tiene una receta corta (ruido filtrado, un par de senos) y
 * el motor decide cuándo suena, nunca el temporizador de una animación.
 *
 * Reglas:
 *  - Nada suena antes del primer gesto del jugador (política del navegador).
 *  - Máximo 4 voces simultáneas; el resto se descarta antes de ocupar CPU.
 *  - Volumen bajo por defecto: el sonido confirma un acontecimiento, no narra.
 */

export type Cue =
  | 'draw'
  | 'land'
  | 'cast'
  | 'resolve'
  | 'counter'
  | 'attack'
  | 'block'
  | 'damage'
  | 'life'
  | 'tap'
  | 'untap'
  | 'destroy'
  | 'priority'
  | 'turn'
  | 'win'
  | 'lose'
  | 'error';

type Recipe = {
  /** Tipo de fuente base. */
  wave: OscillatorType;
  from: number;
  to: number;
  dur: number;
  gain: number;
  /** Ruido mezclado (0..1) para golpes y barridos. */
  noise?: number;
  filter?: { type: BiquadFilterType; freq: number; q?: number };
  /** Segundo armónico para dar cuerpo. */
  overtone?: { ratio: number; gain: number };
};

const RECIPES: Record<Cue, Recipe[]> = {
  draw: [{ wave: 'triangle', from: 760, to: 1120, dur: 0.07, gain: 0.045, noise: 0.35, filter: { type: 'highpass', freq: 900 } }],
  land: [
    { wave: 'sine', from: 180, to: 120, dur: 0.14, gain: 0.09 },
    { wave: 'triangle', from: 620, to: 500, dur: 0.09, gain: 0.03, noise: 0.5, filter: { type: 'lowpass', freq: 1800 } }
  ],
  cast: [
    { wave: 'triangle', from: 320, to: 520, dur: 0.16, gain: 0.055 },
    { wave: 'sine', from: 880, to: 1280, dur: 0.1, gain: 0.03, overtone: { ratio: 2, gain: 0.012 } }
  ],
  resolve: [{ wave: 'sine', from: 520, to: 760, dur: 0.2, gain: 0.05, overtone: { ratio: 1.5, gain: 0.02 } }],
  counter: [
    { wave: 'sawtooth', from: 320, to: 90, dur: 0.28, gain: 0.06, filter: { type: 'lowpass', freq: 1200, q: 6 } },
    { wave: 'square', from: 140, to: 70, dur: 0.16, gain: 0.035 }
  ],
  attack: [
    { wave: 'sawtooth', from: 120, to: 240, dur: 0.18, gain: 0.05, filter: { type: 'bandpass', freq: 620, q: 1.4 }, noise: 0.3 },
    { wave: 'triangle', from: 60, to: 50, dur: 0.22, gain: 0.05 }
  ],
  block: [{ wave: 'triangle', from: 220, to: 150, dur: 0.12, gain: 0.05, noise: 0.55, filter: { type: 'bandpass', freq: 900, q: 2 } }],
  damage: [
    { wave: 'sine', from: 150, to: 60, dur: 0.22, gain: 0.11 },
    { wave: 'square', from: 90, to: 45, dur: 0.14, gain: 0.05, noise: 0.7, filter: { type: 'lowpass', freq: 900 } }
  ],
  life: [{ wave: 'sine', from: 420, to: 560, dur: 0.18, gain: 0.045, overtone: { ratio: 2, gain: 0.015 } }],
  tap: [{ wave: 'triangle', from: 300, to: 200, dur: 0.05, gain: 0.03, noise: 0.6, filter: { type: 'highpass', freq: 1400 } }],
  untap: [{ wave: 'triangle', from: 420, to: 620, dur: 0.06, gain: 0.028 }],
  destroy: [
    { wave: 'sawtooth', from: 200, to: 40, dur: 0.36, gain: 0.07, noise: 0.8, filter: { type: 'lowpass', freq: 700, q: 3 } }
  ],
  priority: [{ wave: 'sine', from: 660, to: 660, dur: 0.05, gain: 0.02 }],
  turn: [
    { wave: 'sine', from: 300, to: 300, dur: 0.22, gain: 0.04, overtone: { ratio: 3, gain: 0.012 } },
    { wave: 'sine', from: 450, to: 450, dur: 0.3, gain: 0.025 }
  ],
  win: [
    { wave: 'sine', from: 520, to: 520, dur: 0.35, gain: 0.05 },
    { wave: 'sine', from: 660, to: 660, dur: 0.45, gain: 0.045 },
    { wave: 'sine', from: 780, to: 780, dur: 0.6, gain: 0.04 }
  ],
  lose: [
    { wave: 'triangle', from: 300, to: 150, dur: 0.6, gain: 0.05 },
    { wave: 'sine', from: 150, to: 90, dur: 0.8, gain: 0.04 }
  ],
  error: [{ wave: 'square', from: 200, to: 160, dur: 0.1, gain: 0.03, filter: { type: 'lowpass', freq: 900 } }]
};

/**
 * Un único grafo compartido; cada disparo crea sus nodos y los libera al acabar.
 * `prefers-reduced-motion` también silencia: mismo criterio que las animaciones.
 */
class Voices {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private live = 0;
  private muted = false;
  private enabled = true;

  get isMuted() { return this.muted; }
  get isEnabled() { return this.enabled; }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (this.master) this.master.gain.value = on ? 0.9 : 0;
    try { localStorage.setItem('mesa:lab:audio', on ? 'on' : 'off'); } catch { /* privado */ }
  }

  /** Se llama desde un gesto real del usuario; hasta entonces el navegador no deja. */
  unlock() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.enabled ? 0.9 : 0;
    // Compresor suave: evita que dos golpes coincidentes saturen.
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(this.ctx.destination);
    try { this.enabled = localStorage.getItem('mesa:lab:audio') !== 'off'; } catch { /* privado */ }
    this.master.gain.value = this.enabled ? 0.9 : 0;
    this.muted = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  }

  play(cue: Cue, spread = 0) {
    if (!this.ctx || !this.master || this.muted || !this.enabled) return;
    if (this.live > 5) return;
    const recipes = RECIPES[cue];
    if (!recipes) return;
    const start = this.ctx.currentTime + 0.001;
    for (const [index, recipe] of recipes.entries()) {
      this.live += 1;
      const gain = this.ctx.createGain();
      const pan = this.ctx.createStereoPanner?.();
      if (pan) { pan.pan.value = Math.max(-0.6, Math.min(0.6, spread)); gain.connect(pan).connect(this.master); }
      else gain.connect(this.master);

      const osc = this.ctx.createOscillator();
      osc.type = recipe.wave;
      const at = start + index * 0.012;
      osc.frequency.setValueAtTime(recipe.from, at);
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, recipe.to), at + recipe.dur);
      const level = gain.gain;
      level.setValueAtTime(0.0001, at);
      level.exponentialRampToValueAtTime(recipe.gain, at + 0.012);
      level.exponentialRampToValueAtTime(0.0001, at + recipe.dur);

      let node: AudioNode = osc;
      if (recipe.filter) {
        const filter = this.ctx.createBiquadFilter();
        filter.type = recipe.filter.type;
        filter.frequency.value = recipe.filter.freq;
        filter.Q.value = recipe.filter.q ?? 0.9;
        node.connect(filter);
        node = filter;
      }
      node.connect(gain);

      if (recipe.overtone) {
        const over = this.ctx.createOscillator();
        over.type = recipe.wave;
        over.frequency.setValueAtTime(recipe.from * recipe.overtone.ratio, at);
        const og = this.ctx.createGain();
        og.gain.setValueAtTime(0.0001, at);
        og.gain.exponentialRampToValueAtTime(recipe.overtone.gain, at + 0.01);
        og.gain.exponentialRampToValueAtTime(0.0001, at + recipe.dur * 0.8);
        over.connect(og).connect(gain);
        over.start(at);
        over.stop(at + recipe.dur + 0.02);
      }

      if (recipe.noise) {
        const frames = Math.floor(this.ctx.sampleRate * recipe.dur);
        const buffer = this.ctx.createBuffer(1, frames, this.ctx.sampleRate);
        const channel = buffer.getChannelData(0);
        for (let i = 0; i < frames; i++) {
          const fade = 1 - i / frames;
          channel[i] = (Math.random() * 2 - 1) * fade * fade;
        }
        const source = this.ctx.createBufferSource();
        source.buffer = buffer;
        const ng = this.ctx.createGain();
        ng.gain.value = recipe.noise * 0.35;
        source.connect(ng).connect(gain);
        source.start(at);
        source.onended = () => { this.live -= 1; };
      } else {
        osc.onended = () => { this.live -= 1; };
      }

      osc.start(at);
      osc.stop(at + recipe.dur + 0.03);
    }
  }
}

export const voices = new Voices();
