/**
 * かけ算の関門。
 *
 * 設定コンソールは大人だけが開くもの。
 * 長押しだけでは足りなかった — 幼児は「押すと何か起きる」ものを見つけると
 * 繰り返し押す。反応が返るかぎり、いつかは 0.7 秒を超えてしまう。
 *
 * そこで、**九九を暗算で解けること**を通行条件にした。
 * 2歳児には解けないし、大人には数秒で済む。
 *
 * ただし1問では関門にならない。選択肢6個なら当てずっぽうでも 1/6 で通り、
 * 間違えてもやり直せるなら平均6回で突破されてしまう。実測でもそうだった。
 * そこで **誤答したらその場で閉じる** ようにし、さらに **連続2問** を課した。
 * これで偶然の突破は 1/36 (2.8%) まで落ち、しかも一度間違えるたびに
 * あの薄い歯車をもう一度見つけ直さなければならない。
 *
 * 誤答しても叱る音や色は使わない。触っているのは子供かもしれないので。
 */

export interface Question {
  a: number;
  b: number;
  answer: number;
  /** 選択肢。正解を1つ含む。 */
  choices: number[];
}

const MIN_FACTOR = 3;
const MAX_FACTOR = 9;
const CHOICE_COUNT = 6;

/**
 * 問題を1つ作る。
 *
 * 誤答の選択肢は「近い数」にする。離れた数ばかりだと、
 * 計算せず桁の大きさだけで当てられてしまう。
 */
export function createQuestion(rand: () => number = Math.random): Question {
  const pick = (lo: number, hi: number): number => lo + Math.floor(rand() * (hi - lo + 1));
  const a = pick(MIN_FACTOR, MAX_FACTOR);
  const b = pick(MIN_FACTOR, MAX_FACTOR);
  const answer = a * b;

  const choices = new Set<number>([answer]);
  // まず答えの近傍から埋める
  let spread = 1;
  while (choices.size < CHOICE_COUNT && spread <= 12) {
    for (const delta of [spread, -spread]) {
      const candidate = answer + delta;
      if (candidate > 0) choices.add(candidate);
      if (choices.size >= CHOICE_COUNT) break;
    }
    spread++;
  }

  // 並び順から正解が読めないように混ぜる
  const list = [...choices];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }

  return { a, b, answer, choices: list };
}

/** 通過に必要な連続正解数。 */
export const REQUIRED_CORRECT = 2;

interface GateDeps {
  /** 関門を突破したときに呼ばれる。 */
  onPass: () => void;
  /** 問題を作る (テストから差し替えられるように)。 */
  makeQuestion?: () => Question;
  /** 連続で何問正解すれば通すか。 */
  requiredCorrect?: number;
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
  const choicesEl = document.querySelector<HTMLElement>("#math-choices");
  const cancelBtn = document.querySelector<HTMLButtonElement>("#btn-math-cancel");
  const progressEl = document.querySelector<HTMLElement>("#math-progress");
  if (!overlay || !questionEl || !choicesEl || !cancelBtn || !progressEl) {
    throw new Error("Math gate DOM elements are missing");
  }

  const makeQuestion = deps.makeQuestion ?? (() => createQuestion());
  const required = deps.requiredCorrect ?? REQUIRED_CORRECT;
  let current: Question | null = null;
  let correctSoFar = 0;

  const render = (): void => {
    const q = makeQuestion();
    current = q;
    questionEl.textContent = `${q.a} × ${q.b} = ?`;
    progressEl.textContent = "●".repeat(correctSoFar) + "○".repeat(required - correctSoFar);
    choicesEl.replaceChildren(
      ...q.choices.map((value) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "math-choice";
        button.textContent = String(value);
        button.addEventListener("click", () => answer(value));
        return button;
      }),
    );
  };

  const answer = (value: number): void => {
    if (current === null) return;
    if (value !== current.answer) {
      // 一度でも間違えたら閉じる。やり直すには薄い歯車を探し直すことになる
      overlay.classList.add("is-wrong");
      window.setTimeout(() => {
        overlay.classList.remove("is-wrong");
        close();
      }, 300);
      current = null;
      return;
    }
    correctSoFar++;
    if (correctSoFar >= required) {
      close();
      deps.onPass();
      return;
    }
    render();
  };

  const open = (): void => {
    correctSoFar = 0;
    render();
    overlay.hidden = false;
  };

  const close = (): void => {
    overlay.hidden = true;
    current = null;
    correctSoFar = 0;
  };

  const isOpen = (): boolean => !overlay.hidden;

  cancelBtn.addEventListener("click", close);
  // 背景を触ったら閉じる (子供が開いてしまったときの逃げ道)
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });

  return { open, close, isOpen };
}
