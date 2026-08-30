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

  // ─── 汎用 (ゲーム共通) ──────────────────────────

  /**
   * 単発の音。各ゲームが独自の効果音を組み立てるための土台。
   *
   * @param freq     基音 (Hz)
   * @param duration 長さ (秒)
   * @param options  波形・音量・終端周波数 (指定するとその高さへ滑る)
   */
  tone(
    freq: number,
    duration: number,
    options: { type?: OscillatorType; volume?: number; endFreq?: number; delay?: number } = {},
  ): void {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime + (options.delay ?? 0);
    const volume = options.volume ?? 0.5;

    const osc = ctx.createOscillator();
    osc.type = options.type ?? "sine";
    osc.frequency.setValueAtTime(freq, now);
    if (options.endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(options.endFreq, 1), now + duration);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.master!);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  /**
   * 音を順に鳴らす (アルペジオ)。
   * 半音のリストを渡すと、`root` からの相対で鳴らす。
   */
  arpeggio(
    semitones: readonly number[],
    options: {
      root?: number;
      step?: number;
      type?: OscillatorType;
      volume?: number;
      delay?: number;
    } = {},
  ): void {
    const root = options.root ?? 523.25;
    const step = options.step ?? 0.07;
    const delay = options.delay ?? 0;
    semitones.forEach((st, i) => {
      this.tone(root * semitone(st), 0.25, {
        type: options.type ?? "triangle",
        volume: options.volume ?? 0.45,
        delay: delay + i * step,
      });
    });
  }

  /**
   * ノイズの破裂音。花火の「ドン」や打撃音に使う。
   * オシレーターでは作れない質感なのでバッファを合成する。
   */
  burst(
    duration = 0.4,
    options: { volume?: number; cutoff?: number; delay?: number } = {},
  ): void {
    if (!this.ready) return;
    const ctx = this.ctx!;
    // 音が遅れて届く表現 (花火の「光ってから音」) に使う
    const now = ctx.currentTime + (options.delay ?? 0);

    const frames = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i++) {
      // 時間とともに減衰させて「シュワー」と消えるようにする
      data[i] = (Math.random() * 2 - 1) * (1 - i / frames) ** 2;
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(options.cutoff ?? 1800, now);
    filter.frequency.exponentialRampToValueAtTime(200, now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(options.volume ?? 0.5, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master!);
    source.start(now);
  }

  /**
   * mp3 などの音声ファイルを鳴らす。ひらがなの読み上げ用。
   * 合成では作れない「人の声」だけがこちらを使う。
   * 同じ URL は一度だけ取得してデコード結果を使い回す。
   */
  async playFile(url: string): Promise<void> {
    if (!this.ready) return;
    const ctx = this.ctx!;
    let buffer = this.fileCache.get(url);
    if (buffer === undefined) {
      const pending = this.filePending.get(url);
      if (pending) {
        buffer = await pending;
      } else {
        const load = fetch(url)
          .then((r) => r.arrayBuffer())
          .then((raw) => ctx.decodeAudioData(raw));
        this.filePending.set(url, load);
        try {
          buffer = await load;
          this.fileCache.set(url, buffer);
        } catch {
          // 音が無くてもゲームは続けられる
          return;
        } finally {
          this.filePending.delete(url);
        }
      }
    }
    // await の間にミュートされたかもしれない
    if (!this.ready) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.master!);
    source.start();
  }

  private readonly fileCache = new Map<string, AudioBuffer>();
  private readonly filePending = new Map<string, Promise<AudioBuffer>>();
}

export const audio = new AudioEngine();
