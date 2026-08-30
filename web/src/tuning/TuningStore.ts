/**
 * チューニング値のストア。
 *
 * ゲームのパラメータを実機で動かしながら詰められるようにするためのもの。
 * 値は localStorage に保存され、次回起動時も維持される。
 *
 * `values` は常に同一のオブジェクトを指し続ける (中身だけを書き換える) ため、
 * ゲーム側は `const T = store.values` と一度掴んでおけば
 * 以降の変更が自動的に反映される。
 */

/** スライダー1本ぶんの定義 */
export interface TuningField<T> {
  key: keyof T & string;
  label: string;
  min: number;
  max: number;
  step: number;
  /** 表示単位 (px, 秒 など) */
  unit?: string;
  /** 補足説明 */
  help?: string;
}

/** 見出しでまとめたスライダー群 */
export interface TuningGroup<T> {
  title: string;
  fields: TuningField<T>[];
}

export class TuningStore<T extends Record<string, number>> {
  /** 常に同じ参照。中身だけが書き換わる */
  readonly values: T;
  readonly defaults: Readonly<T>;
  readonly groups: readonly TuningGroup<T>[];

  private readonly storageKey: string;
  private readonly listeners = new Set<() => void>();

  constructor(id: string, defaults: T, groups: readonly TuningGroup<T>[]) {
    this.storageKey = `asobaby.tuning.${id}`;
    this.defaults = Object.freeze({ ...defaults });
    this.groups = groups;
    this.values = { ...defaults };
    this.load();
  }

  set(key: keyof T & string, value: number): void {
    (this.values as Record<string, number>)[key] = value;
    this.save();
    this.emit();
  }

  reset(): void {
    for (const key of Object.keys(this.defaults)) {
      (this.values as Record<string, number>)[key] = this.defaults[key]!;
    }
    this.save();
    this.emit();
  }

  /** 既定値から変更されている項目があるか */
  isModified(): boolean {
    return Object.keys(this.defaults).some((k) => this.values[k] !== this.defaults[k]);
  }

  /** 値が変わったときに呼ばれる。解除用の関数を返す。 */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** 現在値を JSON 風の文字列で返す (ソースに書き戻す用) */
  toSource(): string {
    const entries = Object.keys(this.defaults)
      .sort()
      .map((k) => `  ${k}: ${this.values[k]},`);
    return `{\n${entries.join("\n")}\n}`;
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  private save(): void {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.values));
    } catch {
      // プライベートブラウジングなどで失敗しても動作は続ける
    }
  }

  private load(): void {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(this.storageKey);
    } catch {
      return;
    }
    if (!raw) return;

    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== "object" || parsed === null) return;
      const record = parsed as Record<string, unknown>;
      // 既知のキーかつ有限の数値だけを採用する (壊れた保存値で落ちないように)
      for (const key of Object.keys(this.defaults)) {
        const v = record[key];
        if (typeof v === "number" && Number.isFinite(v)) {
          (this.values as Record<string, number>)[key] = v;
        }
      }
    } catch {
      // 壊れていたら既定値のまま使う
    }
  }
}
