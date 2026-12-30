// 사람이 적는 방식의 악보: 들린 것을 전부 음표로 쓰지 않고 뼈대음만 음표로, 떨기·흘리기·꾸밈은 부호와 작은 음표로 적는다.
// 순서(피날레 가져오기 순서와 같다): 잡티 버리기 → 한 음 안의 움직임 합치기 → 꾸밈음 떼기 → 리듬 고르기 → 쉼표 정리
// 리듬은 «연주 시각과의 어긋남 + 읽기 어려움»이 가장 작은 꼴을 박마다 고른다(Nakamura·qparse 방식). 근거·수치: tests/gate/기준_읽기쉬운악보.md
(function (g) {
  'use strict';
  const S = g.Score, Q = S.Q, C = S.C, LV = { norm: { T: 0.17, H: 0.1, sig: 0.05, lam: 1, gr: 2 }, bone: { T: 0.3, H: 0.17, sig: 0.055, lam: 1.2, gr: 1 } };
  const GC = { [Q]: { 24: 0, 12: 0.1, 18: 0.5, 6: 0.45, 9: 1.8, 3: 1.6 }, [C]: { 36: 0, 24: 0.1, 12: 0.1, 18: 0.7, 6: 0.55, 9: 1.8, 3: 1.6 } };
  const cache = {};
  // 한 박 안에서 음이 시작할 수 있는 자리 꼴 전부와 그 읽기 비용
  function patterns(d, min) {
    const key = d + '/' + min; if (cache[key]) return cache[key]; const out = [[{ P: [], c: 0, k: '' }]], N = d / min;
    const add = (P, c) => { (out[P.length] = out[P.length] || []).push({ P, c, k: P.join() }); };
    for (let b = 1; b < 1 << N; b++) {
      const P = []; for (let i = 0; i < N; i++) if (b >> i & 1) P.push(i * min); if (P.length > 8) continue;
      let c = P[0] ? 1.1 : 0; const E = P[0] ? [0, ...P, d] : [...P, d]; for (let i = 1; i < E.length; i++) { const x = GC[d][E[i] - E[i - 1]]; c += x === undefined ? 2.6 : x; }
      if (d === C && !P.includes(12) && !P.includes(24) && P.includes(18)) c += 0.8; // 셋으로 나뉘는 박을 둘로 쪼갠 꼴
      add(P, c);
    }
    if (d === Q) for (const P of [[0, 8, 16], [0, 16], [0, 8], [8, 16]]) add(P, 1.3 + (P[0] ? 1.1 : 0));
    return cache[key] = out;
  }
  // 자주 나오는 음(그 곡의 음계) 옆에서 살짝 떠 있는 음은 음계 음으로 적는다. 같은 음에 ♭과 ♮가 번갈아 붙던 원인
  const OUT = 2; // 거의 안 쓰는 음으로 바꾸려면 두 배 오래 머물러야 한다 (♯♭♮ 가 늘어 읽기 나빠진다)
  function scale(E) {
    const w = Array(12).fill(0); for (const e of E) w[S.pc(e.p)] += e.b - e.a;
    for (const e of E) { let best = e.p, bw = w[S.pc(e.p)]; for (const z of [e.p - 1, e.p + 1]) if (Math.abs(e.m - z) < (e.b - e.a < 0.2 ? 0.8 : 0.6) && w[S.pc(z)] * 0.35 > w[S.pc(e.p)] && w[S.pc(z)] > bw) { best = z; bw = w[S.pc(z)]; } e.p = best; e.w = { [best]: e.b - e.a }; }
  }
  const put = (e, o) => { if (!e.o.includes(o)) e.o.push(o); };
  function reduce(E, V, gap, q) {
    const len = e => e.b - e.a, tied = i => i > 0 && i < E.length && E[i].a - E[i - 1].b < 0.03;
    const eat = (i, o) => { const P = E[i - 1]; P.b = E[i].b; for (const p in E[i].w) P.w[p] = (P.w[p] || 0) + E[i].w[p]; for (const x of E[i].o) if (x === 'yo' || x === o) put(P, x); if (o) put(P, o); E.splice(i, 1); };
    for (let i = 1; i < E.length; i++) if (tied(i) && !E[i].on && E[i].p === E[i - 1].p) eat(i--);
    for (let turn = 0; turn < 4000; turn++) { // 가장 짧은 것부터 하나씩 정리한다
      let k = -1, best = 9; for (let i = 0; i < E.length; i++) { const e = E[i]; if (e.keep) continue; const lim = e.on ? V.H : V.T; if (len(e) < lim && len(e) < best) { best = len(e); k = i; } }
      if (k < 0) break; const e = E[k], P = tied(k) ? E[k - 1] : null, N = tied(k + 1) ? E[k + 1] : null;
      const dp = P ? e.p - P.p : 99, dn = N ? N.p - e.p : 99;
      if (P && N && !e.on && !N.on && P.p === N.p && Math.abs(dp) <= 4) { const again = P.o.includes('jeon') || P.o.includes('yo') || N.o.includes('yo'); eat(k); eat(k); P.o = P.o.filter(x => x !== 'jeon'); put(P, again ? 'yo' : 'jeon'); } // 갔다가 돌아온 음 = 전성, 두 번 넘으면 요성
      else if (P && N && !e.on && !N.on && dp * dn > 0) eat(k); // 지나가는 음
      else if (P && !e.on && (!N || N.on) && Math.abs(dp) <= 4 && len(P) > len(e)) eat(k, dp < 0 ? 'toe' : 'chu'); // 끝에서 흘리기·밀기
      else if (N && Math.abs(dn) <= 7 && len(N) > len(e)) { if (!e.on && P && Math.abs(dp) <= 1) eat(k); else { N.gr = [...e.gr, e.p, ...N.gr].filter((p, i, a) => p !== a[i + 1] && !(i === a.length - 1 && p === N.p)).slice(-V.gr); N.a = e.a; N.on = N.on || e.on; E.splice(k, 1); } }
      else if (P && !e.on && len(P) >= len(e)) eat(k);
      else if (len(e) < 0.06 && E.length > 1) E.splice(k, 1); else e.keep = true;
    }
    // 반음 위아래로 갔다 돌아오는 음은 0.3초까지 떠는 음으로 본다 (♮와 ♯가 되풀이되던 자리)
    for (let i = 1; i < E.length - 1; i++) if (tied(i) && tied(i + 1) && !E[i].on && !E[i + 1].on && E[i - 1].p === E[i + 1].p && Math.abs(E[i].p - E[i - 1].p) === 1 && len(E[i]) < 0.3) { eat(i); eat(i); put(E[i - 1], 'yo'); i = Math.max(0, i - 2); }
    // 합친 음은 그 안에서 가장 오래 머문 높이로 적는다. 처음 높이를 그대로 쓰면 0.25초 넘는 음의 6%가 실제와 달랐다(독립 검증)
    const wt = Array(12).fill(0); for (const e of E) wt[S.pc(e.p)] += len(e); // 이 곡에서 그 음을 얼마나 쓰나
    for (const e of E) { let b = e.p; for (const p in e.w) if (e.w[p] > (e.w[b] || 0) * 1.15) b = +p; e.p = b;
      if (q && !e.o.includes('yo')) { const h = {}; for (let i = Math.round(e.a * 100); i < e.b * 100; i++) if (q[i]) { const p = Math.round(q[i]); h[p] = (h[p] || 0) + 1; } let t = e.p; for (const p in h) if (h[p] > (h[t] || 0) * (wt[S.pc(+p)] < wt[S.pc(t)] * 0.35 ? OUT : 1.3)) t = +p; e.p = t; } } // q = 실제 높이 곡선(10ms)
    for (let i = 1; i < E.length; i++) if (tied(i) && !E[i].on && E[i].p === E[i - 1].p) eat(i--);
    for (let i = 1; i < E.length; i++) if (E[i].a - E[i - 1].a < gap) { // 악보 칸보다 촘촘히 붙은 두 음: 짧은 쪽을 꾸밈음으로
      const A = E[i - 1], B = E[i]; if (len(A) <= len(B)) { if (A.p !== B.p) B.gr = [A.p, ...B.gr].slice(-V.gr); B.a = A.a; B.on = A.on; E.splice(i - 1, 1); } else { A.b = B.b; E.splice(i, 1); } i = Math.max(0, i - 2);
    }
  }
  function rhythm(E, m, u, org, V, min) {
    const X = E.map(e => (e.a - org) / u), n = E.length, used = {}; let res = null;
    for (let pass = 0; pass < 2; pass++) {
      let D = new Map([[0, { c: 0, bk: null }]]), bs = 0; const L = m.beats.length, end = X[n - 1] + 2 * C;
      for (let b = 0; bs < end || !D.has(n); b++) {
        if (b > 20000) return null; const d = m.beats[b % L], pt = patterns(d, min), W = d * 0.42, nx = new Map();
        for (const [i, st] of D) {
          for (let k = 0; k <= 8 && i + k <= n; k++) {
            if (k && X[i + k - 1] > bs + d + W * 0.5) break; if (i + k < n && X[i + k] < bs + d - W) continue; if (k && X[i] < bs - W) break;
            for (const q of pt[k] || []) {
              let c = q.c; if (!k) c = i && i < n && res !== 0 && X[i] > bs + d ? 0.15 : 0; if (pass && k > 1 && used[d + q.k] > 1) c *= 0.7; c *= V.lam; // 이 곡에 이미 나온 리듬은 싸게 쳐서 되풀이되는 꼴이 같은 모양으로 적히게 한다
              for (let j = 0; j < k; j++) { const r = (X[i + j] - bs - q.P[j]) * u / V.sig; c += r * r / 2; const far = Math.abs(r * V.sig) - 0.1; if (far > 0) c += far * far / 0.0008; } // 0.1초 넘게 밀리면 귀에 다른 박으로 들린다
              const t = st.c + c, o = nx.get(i + k); if (!o || t < o.c) nx.set(i + k, { c: t, bk: st, P: q.P, bs, k: d + q.k });
            }
          }
        }
        if (!nx.size) return null; D = nx; bs += d;
        if (bs >= end && D.has(n)) break;
      }
      let s = D.get(n); const T = []; for (const k in used) delete used[k]; for (; s && s.bk; s = s.bk) { for (let j = s.P.length - 1; j >= 0; j--) T.unshift(s.bs + s.P[j]); if (s.P.length > 1) used[s.k] = (used[s.k] || 0) + 1; } res = T;
    }
    return res;
  }
  // 요성은 한 가지 물결이 아니라 잘게(yo)·굵게(yb)·굵게 시작해 잘게(yd)·곧게 내다 나중에(yl) 로 가려 적는다.
  // 굵고 잔 경계 1.0반음: 국악원 단음에서 얕은 농현은 0.2~0.7, 깊은 농현은 1.4~2.4 였다. 근거: tests/gate/기준_요성부호.md
  function yosung(notes, q) {
    if (!q || !g.DSP) return;
    for (const n of notes) {
      const v = g.DSP.vib(q, Math.round((n.s[0] + 0.04) * 100), Math.round(n.s[1] * 100)); if (!v || v.w < 0.24) continue;
      const k = v.w1 >= 1 && v.w1 / v.w2 >= 1.6 ? 'yd' : v.on > Math.max(0.3, v.len * 0.3) ? 'yl' : v.w >= 1 ? 'yb' : '';
      n.o = [...n.o.filter(x => x !== 'yo' && x !== 'jeon'), 'yo']; if (k) n.o.push(k);
    }
  }
  function engrave(segs, m, bpm, grid, inst, lv, q) { const r = engrave0(segs, m, bpm, grid, inst, lv, q); yosung(r.notes, segs.q || q); return r; }
  function engrave0(segs, m, bpm, grid, inst, lv, q) {
    const full = S.quantize(segs, m, bpm, grid, inst); if (!LV[lv] || grid === 'T' || full.notes.length < 2) return full;
    const V = Object.assign({}, LV[lv]), u = S.spt(m, bpm), org = full.origin, E = segs.map(s => ({ a: s.a, b: s.b, p: s.p, m: s.m, on: s.on, o: s.orn ? [s.orn] : [], gr: [] })), n0 = E.length;
    const min = grid === '8' ? 12 : grid === '16' ? 6 : grid === '32' ? 3 : 6 * u > 0.17 ? 3 : 6;
    const bs = m.unit * u; if (lv === 'norm') { V.T = Math.max(0.11, Math.min(V.T, bs * 0.2)); V.H = Math.min(V.H, V.T * 0.8); } else { V.T = Math.max(0.17, Math.min(0.42, bs * 0.3)); V.H = Math.max(0.12, Math.min(0.24, bs * 0.2)); } // 빠른 장단에서는 0.1초짜리도 제 가락이다 → 박 길이에 맞춘다
    V.sig *= Math.max(1, Math.sqrt(bs / 0.7)); // 느린 장단은 밀고 당기는 폭도 크다
    // 앞뒤 음보다 14반음 넘게 솟았다 바로 돌아오는 짧은 음은 배음을 잘못 들은 것(해금) → 옥타브·옥타브+5도·두 옥타브 중 앞뒤에 가장 가까운 자리로 내린다
    for (let i = 1; i < E.length - 1; i++) { const e = E[i], h = Math.max(E[i - 1].p, E[i + 1].p), c = (E[i - 1].p + E[i + 1].p) / 2; if (e.b - e.a < 0.25 && e.p - h >= 14) { const k = [12, 19, 24].reduce((x, y) => Math.abs(e.p - y - c) < Math.abs(e.p - x - c) ? y : x); e.p -= k; e.m -= k; } }
    scale(E); reduce(E, V, Math.max(0.07, min * u * 0.75), q); let T = null;
    while (E.length > 1 && !(T = rhythm(E, m, u, org, V, min))) { let k = 1; for (let i = 1; i < E.length; i++) if (E[i].b - E[i].a < E[k].b - E[k].a) k = i; E[k - 1].b = E[k].b; E.splice(k, 1); }
    if (!T) return full;
    const ring = inst.kind === 'pluck' ? 2 * m.unit : 0, notes = E.map((e, i) => {
      const t = T[i], nx = T[i + 1], x = E[i + 1], B = z => { const b = S.beatAt(m, z); return b.s + b.d; }; let end = (e.b - org) / u;
      const near = B(Math.max(t, end - 9)); end = Math.abs(end - near) <= 9 ? near : Math.round(end / 12) * 12; if (end <= t) end = B(t);
      if (nx !== undefined) { const hole = (nx - end) * u; if (end >= nx || x.a - e.b < 0.12 || hole < 0.3 || nx - end < 12 || nx - t <= ring) end = nx; } // 짧은 빈틈은 쉼표로 적지 않고 앞 음을 늘린다
      else end = Math.max(end, B(t));
      return { id: S.id(), t, d: end - t, p: e.p, o: e.o, gr: e.gr, w: '', s: [i ? e.a : Math.min(e.a, segs[0].a), x ? x.a : e.b, e.p, t, end - t] };
    });
    return { notes, origin: org, dropped: n0 - notes.length };
  }
  g.Score.engrave = engrave;
})(typeof window !== 'undefined' ? window : globalThis);
