/**
 * かけ算の関門。
 *
 * 設定コンソールは大人だけが開くもの。
 * 長押しだけでは足りなかった — 幼児は「押すと何か起きる」ものを見つけると
 * 繰り返し押す。反応が返るかぎり、いつかは 0.7 秒を超えてしまう。
 *
 * そこで **九九を暗算して、答えを数字で入力させる** ことにした。
 *
 * 選択肢から選ばせる方式もやってみたが、6択では当てずっぽうで 1/6 通ってしまう。
 * 数字パレットから十の位・一の位を順に選ばせれば 100 通りになり、
 * 1問だけでも当てずっぽうの突破率は **1%** に落ちる。
 * 大人にとっては、選択肢を読むより打つほうがむしろ速い。
 *
 * 答えが必ず2桁になるよう、因数は 2〜9 に絞ってある
 * (1 の段や答えが1桁だと入力が1タップで済んでしまう)。
 *
 * 誤答しても叱る音や色は使わない。触っているのは子供かもしれないので、
 * 短く振動させて、黙って次の問題に差し替えるだけにとどめる。
 */

export interface Question {
  a: number;
  b: number;
  /** 必ず2桁 (10〜81)。 */
  answer: number;
}

/** 因数の範囲。1 を含めない = 答えが必ず2桁になる。 */
const MIN_FACTOR = 2;
const MAX_FACTOR = 9;

/** パレットに並べる数字。 */
export const PALETTE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0] as const;

/** 入力する桁数。 */
export const DIGITS = 2;

/**
 * 問題を1つ作る。答えは必ず2桁になる。
 */
export function createQuestion(rand: () => number = Math.random): Question {
  const pick = (): number =>
    MIN_FACTOR + Math.floor(rand() * (MAX_FACTOR - MIN_FACTOR + 1));
  let a = pick();
  let b = pick();
  // 2〜9 同士なら最小 4 なので、1桁になる組み合わせだけ引き直す
  while (a * b < 10) {
    a = pick();
    b = pick();
  }
  return { a, b, answer: a * b };
}

/** 端末を短く振動させる。対応していない環境では何もしない。 */
function vibrate(pattern: number | number[]): void {
  navigator.vibrate?.(pattern);
}

interface GateDeps {
  /** 関門を突破したときに呼ばれる。 */
  onPass: () => void;
  /** 問題を作る (テストから差し替えられるように)。 */
  makeQuestion?: () => Question;
}

export interface Gate {
  open: () => void;
  close: () => void;
  isOpen: () => boolean;
}

/**
 * かけ算の関門を DOM に組み立てる。
 * `#math-gate` 以下の要素を使う。
 */
export function createMathGate(deps: GateDeps): Gate {
  const overlay = document.querySelector<HTMLElement>("#math-gate");
  const questionEl = document.querySelector<HTMLElement>("#math-question");
  const entryEl = document.querySelector<HTMLElement>("#math-entry");
  const padEl = document.querySelector<HTMLElement>("#math-pad");
  const cancelBtn = document.querySelector<HTMLButtonElement>("#btn-math-cancel");
  if (!overlay || !questionEl || !entryEl || !padEl || !cancelBtn) {
    throw new Error("Math gate DOM elements are missing");
  }

  const makeQuestion = deps.makeQuestion ?? (() => createQuestion());
  let current: Question | null = null;
  /** 押された数字。DIGITS 個そろった時点で判定する。 */
  let entered: number[] = [];

  /** 入力中の桁を表示する。まだ押していない桁は下線で示す。 */
  const renderEntry = (): void => {
    entryEl.replaceChildren(
      ...Array.from({ length: DIGITS }, (_, i) => {
        const cell = document.createElement("span");
        cell.className = "math-digit";
        const value = entered[i];
        if (value === undefined) {
          cell.classList.add("is-empty");
        } else {
          cell.textContent = String(value);
        }
        return cell;
      }),
    );
  };

  const newQuestion = (): void => {
    current = makeQuestion();
    entered = [];
    questionEl.textContent = `${current.a} × ${current.b}`;
    renderEntry();
  };

  const reject = (): void => {
    // 短い二連。長い振動は子供を驚かせるので使わない
    vibrate([40, 60, 40]);
    overlay.classList.add("is-wrong");
    window.setTimeout(() => {
      overlay.classList.remove("is-wrong");
      // 同じ問題を粘られないよう、必ず別の問題に差し替える
      newQuestion();
    }, 320);
  };

  const press = (digit: number): void => {
    if (current === null) return;
    // 誤答アニメーション中は受け付けない (連打で判定が飛ぶのを防ぐ)
    if (overlay.classList.contains("is-wrong")) return;
    if (entered.length >= DIGITS) return;

    entered.push(digit);
    renderEntry();
    if (entered.length < DIGITS) return;

    // そろったので即座に判定する
    const value = entered.reduce((acc, d) => acc * 10 + d, 0);
    if (value === current.answer) {
      close();
      deps.onPass();
    } else {
      reject();
    }
  };

  padEl.replaceChildren(
    ...PALETTE.map((digit) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "math-key";
      button.textContent = String(digit);
      button.addEventListener("click", () => press(digit));
      return button;
    }),
  );

  const open = (): void => {
    newQuestion();
    overlay.hidden = false;
  };

  const close = (): void => {
    overlay.hidden = true;
    overlay.classList.remove("is-wrong");
    current = null;
    entered = [];
  };

  const isOpen = (): boolean => !overlay.hidden;

  cancelBtn.addEventListener("click", close);
  // 背景を触ったら閉じる (子供が開いてしまったときの逃げ道)
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });

  return { open, close, isOpen };
}
