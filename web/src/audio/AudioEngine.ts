/**
 * Web Audio API による効果音エンジン。
 *
 * mp3 を持たずにオシレーターで合成する。理由:
 *   - バンドルサイズが増えない (起動を遅くしたくない)
 *   - ピッチを連続的に変えられるので「大きい泡は低い音」のような
 *     物理と一致した音を出せる
 *
 * ブラウザは初回のユーザー操作まで音を鳴らさないため、
 * `unlock()` を最初のタップで呼ぶ必要がある。
 */

/** ペンタトニック (五音音階)。どう並べても不協和にならない。 */
const PENTATONIC = [0, 2, 4, 7, 9];

/** 半音を周波数比に変換する */
function semitone(n: number): number {
  return Math.pow(2, n / 12);
}

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private muted = false;

  /** 初回のユーザー操作で呼ぶ。AudioContext を生成・再開する。 */
  unlock(): void {
    if (this.ctx === null) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.35;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  private get ready(): boolean {
    return this.ctx !== null && this.master !== null && !this.muted;
  }

  /**
   * 泡が弾ける音。
   * size は 0(小さい)〜1(大きい)。大きいほど低く、長く鳴る。
   * streak は連続ヒット数。音階を駆け上がってごほうび感を出す。
   */
  pop(size: number, streak: number): void {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    // 大きい泡ほど低い基音 (880Hz 〜 330Hz)
    const base = 880 - size * 550;
    // 連続ヒットで音階を駆け上がる
    const idx = streak % PENTATONIC.length;
    const octave = 12 * Math.floor(streak / PENTATONIC.length);
    const step = Math.min(PENTATONIC[idx]! + octave, 24);
    const freq = base * semitone(step);
    const duration = 0.12 + size * 0.1;

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);
    // 一瞬で下に落として「ポンッ」という打撃感を出す
    osc.frequency.exponentialRampToValueAtTime(freq * 0.5, now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.9, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.master!);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  /**
   * 空振りしたときの、ごく控えめな音。
   * 「反応しなかった」と思わせないためだけのもので、
   * 失敗を責める音にはしない。
   */
  miss(): void {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(300, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.09);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.16, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    osc.connect(gain);
    gain.connect(this.master!);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  /** たくさん割ったときのごほうびアルペジオ。 */
  reward(): void {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    [0, 4, 7, 12].forEach((st, i) => {
      const t = now + i * 0.07;
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(523.25 * semitone(st), t);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.5, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);

      osc.connect(gain);
      gain.connect(this.master!);
      osc.start(t);
      osc.stop(t + 0.27);
    });
  }
}

export const audio = new AudioEngine();
