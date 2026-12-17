/** Arcade high-score table (top 10, three initials), kept in localStorage.

This is the seam for a shared (e.g. Nostr) scoreboard: anything that
implements ScoreStore can replace LocalScores in Game. */

export type ScoreRow = [name: string, score: number, stage: string];

export interface ScoreStore {
  table: ScoreRow[];
  top(): number;
  qualifies(score: number): boolean;
  /** returns the 0-based rank, or null if it fell off the table */
  insert(name: string, score: number, stage: string): number | null;
}

const DEFAULT: ScoreRow[] = [
  ["MOR", 60000, "1-3"], ["ALD", 50000, "1-3"], ["GRV", 40000, "1-3"],
  ["BAT", 30000, "1-2"], ["ROT", 25000, "1-2"], ["BNE", 20000, "1-2"],
  ["SKL", 15000, "1-1"], ["WTC", 10000, "1-1"], ["CRW", 7500, "1-1"],
  ["ZMB", 5000, "1-1"],
];

const KEY = "dreadmoor.hiscores";

export class LocalScores implements ScoreStore {
  table: ScoreRow[] = DEFAULT.map((r) => [...r] as ScoreRow);

  constructor() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const rows = (JSON.parse(raw) as unknown[][]).map(
          ([n, s, st]) => [String(n).slice(0, 3), Math.trunc(Number(s)) || 0, String(st)] as ScoreRow,
        );
        if (rows.length) this.table = rows.sort((a, b) => b[1] - a[1]).slice(0, 10);
      }
    } catch {
      /* corrupt or unavailable storage: keep the defaults */
    }
  }

  top() {
    return this.table.length ? this.table[0][1] : 0;
  }

  qualifies(score: number) {
    return score > 0 && (this.table.length < 10 || score > this.table[this.table.length - 1][1]);
  }

  insert(name: string, score: number, stage: string) {
    let idx = 0;
    while (idx < this.table.length && this.table[idx][1] >= score) idx++;
    this.table.splice(idx, 0, [name, score, stage]);
    this.table = this.table.slice(0, 10);
    this.save();
    return idx < 10 ? idx : null;
  }

  private save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.table));
    } catch {
      /* private mode etc. */
    }
  }
}
