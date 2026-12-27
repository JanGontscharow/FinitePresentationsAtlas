export interface RelatorUnionFindSnapshot {
  parent: number[];
  size: number[];
  generators: Set<number>[];
  count: number;
}

/**
 * Direct port of FinitePresentations.jl's `RelatorUnionFind` with O(n) snapshot/rollback
 * used for connectivity pruning during orderly presentation enumeration.
 */
export class RelatorUnionFind {
  parent: number[] = [];
  size: number[] = [];
  generators: Set<number>[] = [];
  count = 0;

  find(x: number): number {
    let curr = x;
    while (this.parent[curr] !== curr) {
      this.parent[curr] = this.parent[this.parent[curr]];
      curr = this.parent[curr];
    }
    return curr;
  }

  addComponent(gens: Set<number>): void {
    const idx = this.parent.length;
    this.parent.push(idx);
    this.size.push(1);
    this.generators.push(gens);
    this.count += 1;

    for (let prev = 0; prev < idx; prev++) {
      let overlaps = false;
      for (const g of gens) {
        if (this.generators[prev].has(g)) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) {
        let root = this.find(idx);
        let prevRoot = this.find(prev);
        if (root !== prevRoot) {
          if (this.size[root] < this.size[prevRoot]) {
            const tmp = root;
            root = prevRoot;
            prevRoot = tmp;
          }
          this.parent[prevRoot] = root;
          this.size[root] += this.size[prevRoot];
          this.count -= 1;
        }
      }
    }
  }

  snapshot(): RelatorUnionFindSnapshot {
    return {
      parent: this.parent.slice(),
      size: this.size.slice(),
      generators: this.generators.slice(),
      count: this.count,
    };
  }

  rollback(state: RelatorUnionFindSnapshot): void {
    this.parent = state.parent.slice();
    this.size = state.size.slice();
    this.generators = state.generators.slice();
    this.count = state.count;
  }
}

/**
 * Standard string-keyed Disjoint Set Union (Union-Find) for isomorphism equivalence classes.
 */
export class StringUnionFind {
  private parent = new Map<string, string>();
  private rank = new Map<string, number>();

  ensure(x: string): void {
    if (!this.parent.has(x)) {
      this.parent.set(x, x);
      this.rank.set(x, 0);
    }
  }

  find(x: string): string {
    this.ensure(x);
    let curr = x;
    while (this.parent.get(curr)! !== curr) {
      const p = this.parent.get(curr)!;
      const gp = this.parent.get(p)!;
      this.parent.set(curr, gp);
      curr = gp;
    }
    return curr;
  }

  union(a: string, b: string): string {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return ra;
    const rankA = this.rank.get(ra)!;
    const rankB = this.rank.get(rb)!;
    if (rankA < rankB) {
      this.parent.set(ra, rb);
      return rb;
    }
    if (rankA > rankB) {
      this.parent.set(rb, ra);
      return ra;
    }
    this.parent.set(rb, ra);
    this.rank.set(ra, rankA + 1);
    return ra;
  }

  connected(a: string, b: string): boolean {
    if (!this.parent.has(a) || !this.parent.has(b)) return a === b;
    return this.find(a) === this.find(b);
  }

  getComponents(): Map<string, string[]> {
    const groups = new Map<string, string[]>();
    for (const key of this.parent.keys()) {
      const root = this.find(key);
      let list = groups.get(root);
      if (!list) {
        list = [];
        groups.set(root, list);
      }
      list.push(key);
    }
    return groups;
  }
}
