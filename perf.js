// 연주대로 소리내기: 받아들은 음높이 곡선·시각·세기를 10ms 단위로 그대로 따라간다. 화면과 무관한 순수 계산.
// 왜: 악보(반음+박자 칸)만 치면 산조의 농현·미끄러짐·밀고당김이 사라져 원본과 맞는 순간이 65%뿐이었다(2026-12-28 실측, tests/gate/ladder.py).
(function (g) {
  'use strict';
  const HOP = 0.01;
  // 음높이 곡선: 확실한 자리에서 시작해, 이어지는 여린 자리까지 넓히고, 소리가 유지된 짧은 틈은 잇는다. 0 = 소리 없음
  function curve(fr) {
    const v = DSP.voicing(fr), { p, c, r } = fr, n = v.n, q = Float32Array.from(v.q);
    const grow = (i, j) => { if (!q[i] && q[j] && p[i] > 0 && c[i] > 0.45 && r[i] > v.gate - 8 && Math.abs(p[i] - q[j]) < 0.8) q[i] = p[i]; };
    for (let i = 1; i < n; i++) grow(i, i - 1); for (let i = n - 2; i >= 0; i--) grow(i, i + 1);
    for (let i = 1; i < n; i++) if (!q[i] && q[i - 1]) {
      let j = i, mn = 1e9; while (j < n && !q[j]) mn = Math.min(mn, r[j++]); if (j >= n) break;
      const a = q[i - 1], b = q[j]; if (j - i <= 12 && mn > v.gate - 6 && Math.abs(a - b) < 5) for (let k = i; k < j; k++) q[k] = a + (b - a) * (k - i + 1) / (j - i + 1); i = j;
    }
    return q;
  }
  // 녹음에서 배음 1~16 의 평균 모양을 잰다 → 그 악기에 가까운 음색
  function harmonics(pcm, sr, q) {
    const N = 16, H = new Float64Array(N), w = Math.round(sr * 0.04), k = 1 / (pcm instanceof Int16Array ? 32768 : 1), step = Math.max(3, q.length / 150 | 0); let m = 0;
    for (let i = 2; i < q.length - 2; i += step) {
      if (!q[i] || Math.abs(q[i + 2] - q[i - 2]) > 0.3) continue; const c = Math.round(i * HOP * sr), f = 440 * Math.pow(2, (q[i] - 69) / 12), h = []; if (c < w || c + w >= pcm.length) continue;
      for (let o = 1; o <= N; o++) { let re = 0, im = 0; const W = 2 * Math.PI * f * o / sr; if (f * o < Math.min(9000, sr * 0.45)) for (let j = -w; j < w; j++) { const x = pcm[c + j] * k * (1 + Math.cos(Math.PI * j / w)); re += x * Math.cos(W * j); im += x * Math.sin(W * j); } h.push(Math.hypot(re, im)); }
      const s = Math.hypot(...h); if (s > 0) { h.forEach((x, o) => { H[o] += x / s; }); m++; }
    }
    if (!m) for (let o = 0; o < N; o++) H[o] = 1 / (o + 1); return H;
  }
  // 음 n 의 s=[녹음 시작초, 녹음 끝초, 원래 음높이, 원래 t, 원래 d, (나눈 음이면) 나누기 전 시작초]. pf={o:녹음에서 0틱의 시각, u:틱당 초, k:첫 박을 민 틱}
  // 옮긴 음은 자기 연주를 들고 옮겨 간다. 예전엔 자리만 옮기고 소리는 옛 시각 것을 읽어 농현이 사라졌다(독립 검증 2026-12-29).
  function plan(notes, pf) {
    const X = pf.o - (pf.k || 0) * pf.u, u = pf.u;
    return notes.map(e => {
      const s = e.s; if (!s) return { a: X + e.t * u, b: X + (e.t + e.d) * u, p: e.p, s: null, sh: 0 };
      const a = X + e.t * u + s[0] - (pf.o + s[3] * u); return { a, b: a + Math.max(0.02, s[1] - s[0] + (e.d - s[4]) * u), p: e.p, s, sh: e.p - s[2] };
    });
  }
  // 음을 off 틱 자리에서 자를 때 앞·뒤가 가질 연주 구간
  function split(s, off) {
    if (!s) return [undefined, undefined]; if (off >= s[4]) return [s, undefined]; const x = s[0] + (s[1] - s[0]) * off / s[4];
    return [[s[0], x, s[2], s[3], off, ...s.slice(5)], [x, s[1], s[2], s[3] + off, s[4] - off, s[5] ?? s[0]]];
  }
  // 이어진 두 음을 합칠 때: 같은 음이고 연주도 이어져 있으면 연주 구간도 잇는다
  const join = (a, b) => a.s && b.s && a.p === b.p && a.s[2] === b.s[2] && Math.abs(a.s[1] - b.s[0]) < 0.02 && a.s[3] + a.s[4] === b.s[3] && a.t - a.s[3] === b.t - b.s[3] ? [a.s[0], b.s[1], a.s[2], a.s[3], a.s[4] + b.s[4], ...a.s.slice(5)] : a.s;
  // 음높이를 그대로 두고 느리게·빠르게 (녹음용). 결과의 t 초 = 원래의 t*sp 초 (조각의 «가운데»를 맞춘다. 앞머리를 맞추면 50%에서 20ms 이르게 난다)
  function stretch(x, sr, sp) {
    const H = Math.round(sr * 0.02), W = 2 * H, R = Math.round(sr * 0.01), n = Math.floor(x.length / sp), y = new Float32Array(n + W); let pv = 0;
    for (let k = 0; k * H < n; k++) {
      const c = Math.round((k + 1) * H * sp) - H; let p = c;
      if (k) { const nat = pv + H; const cor = q => { let v = 0, e = 1e-9; for (let i = 0; i < W; i += 6) { const a = x[q + i] || 0; v += a * (x[nat + i] || 0); e += a * a; } return v / Math.sqrt(e); }; let bs = -1; const V = []; for (let q = c - R; q <= c + R; q += 4) { const v = cor(q); V.push([q, v]); if (v > bs) bs = v; } let dd = 1e9; for (const [q, v] of V) if (v >= bs - 0.1 && Math.abs(q - c) < dd) { dd = Math.abs(q - c); p = q; } } // 잘 이어지는 자리 중 제시각에 제일 가까운 곳 (제일 닮은 곳만 고르면 늘 뒤쪽으로 쏠린다)
      for (let i = 0; i < W; i++) y[k * H + i] += (x[p + i] || 0) * (k || i >= H ? 0.5 - 0.5 * Math.cos(Math.PI * i / H) : 1); pv = p;
    }
    return y.subarray(0, n);
  }
  // smp: 음 번호 → {x:소리표본(sr 같음), p:음}. 없으면 배음으로 만든다. 결과의 0번째 표본 = y.base 초(보통 0)
  function render(o) {
    const { notes, fr, tune, sr, smp } = o, q = o.q || curve(fr), pf = o.pf || { o: o.origin, u: o.spt, k: 0 }, P = plan(notes, pf), sp = o.speed || 1;
    let end = 0, st = 0; for (const e of P) { end = Math.max(end, e.b); st = Math.min(st, e.a); }
    const b0 = Math.floor(st / HOP), F = Math.ceil((end + 0.3) / HOP) - b0, F0 = new Float32Array(F), A = new Float32Array(F), id = new Int16Array(F).fill(-1);
    const lv = i => i >= 0 && i < fr.r.length ? Math.pow(10, fr.r[i] / 20) : 0, all = Array.from(fr.r).filter((_, i) => q[i]).sort((a, b) => a - b), mid = all.length ? Math.pow(10, all[all.length * 0.6 | 0] / 20) : 0.1;
    const first = e => { for (let i = Math.max(0, Math.round(e.s[0] / HOP)), z = Math.round(e.s[1] / HOP); i < z; i++) if (q[i]) return q[i]; return e.s[2] + tune / 100; };
    P.forEach((e, k) => {
      const i0 = Math.round(e.a / HOP), i1 = Math.round(e.b / HOP), di = e.s ? i0 - Math.round(e.s[0] / HOP) : 0, z = e.s ? Math.round(e.s[1] / HOP) : 0; let last = 0, h = 0, hl = 0;
      if (e.s && e.s[5] != null) for (let i = Math.round(e.s[0] / HOP) - 1, y = Math.round(e.s[5] / HOP); i >= y; i--) if (q[i]) { last = q[i] + e.sh; break; } // 나눈 뒷부분은 앞부분의 높이에서 이어진다
      for (let i = i0; i < i1; i++) {
        const src = i - di, j = i - b0; if (j < 0 || j >= F) continue;
        if (e.s && src < z) { if (q[src]) last = q[src] + e.sh; F0[j] = last || first(e) + e.sh; A[j] = lv(src); hl = Math.max(A[j], hl * 0.9); } // 음높이가 안 잡힌 순간도 소리는 난다 → 직전 높이로 잇고 세기만 따른다
        else { F0[j] = last || e.p + tune / 100; A[j] = (e.s ? hl : mid) * (o.pluck ? Math.pow(10, -15 * h * HOP / 20) : 1); h++; } // 늘린 뒷부분·새로 넣은 음
        id[j] = k;
      }
    });
    const L = Math.ceil(F * HOP * sr / sp), y = new Float32Array(L), H = o.harm || Float64Array.from({ length: 16 }, (_, i) => 1 / (i + 1)), TN = 2048, tab = {};
    const table = p => { const z = Math.round(p / 3); if (tab[z]) return tab[z]; const t = new Float32Array(TN + 1), f = 440 * Math.pow(2, (z * 3 + 2 - 69) / 12); let e = 0; for (let h = 0; h < H.length; h++) if (f * (h + 1) < sr * 0.45) for (let i = 0; i <= TN; i++) t[i] += H[h] * Math.sin(2 * Math.PI * (h + 1) * i / TN); for (let i = 0; i < TN; i++) e += t[i] * t[i]; e = Math.sqrt(e / TN) || 1; for (let i = 0; i <= TN; i++) t[i] /= e; return tab[z] = t; };
    let ph = 0, pos = 0, cur = -1, S = null, amp = 0, f = 0; const k1 = 1 - Math.exp(-1 / (sr * 0.004));
    for (let i = 0; i < L; i++) {
      const x = i * sp / sr / HOP, j = Math.min(F - 1, x | 0), m = Math.min(F - 1, j + 1), w = x - j, on = F0[j] > 0;
      if (on) { const a = F0[j], b = F0[m] && id[m] === id[j] ? F0[m] : a; f = a + (b - a) * w; if (id[j] !== cur) { const go = S && smp.hold && id[j - 1] === cur && Math.abs(f - S.p) < 5; cur = id[j]; if (smp && !go) { S = smp(P[cur].p); pos = 0; } } /* 관·활은 이어지는 음에서 소리를 새로 시작하지 않는다 */ }
      const tg = (on ? A[j] : 0) + ((F0[m] ? A[m] : 0) - (on ? A[j] : 0)) * w; amp += (tg - amp) * k1; if (!f || amp < 1e-6) continue;
      if (smp) { const u = pos | 0, v = pos - u; if (u + 1 < S.x.length) y[i] = amp * (S.x[u] + (S.x[u + 1] - S.x[u]) * v); pos += Math.pow(2, (f - S.p) / 12); }
      else { const t = table(f), u = ph * TN, v = u | 0; y[i] = amp * (t[v] + (t[v + 1] - t[v]) * (u - v)); ph += 440 * Math.pow(2, (f - 69) / 12) / sr; ph -= Math.floor(ph); }
    }
    y.base = b0 * HOP; y.f0 = F0; y.amp = A; return y;
  }
  g.Perf = { curve, harmonics, render, plan, split, join, stretch };
})(typeof window !== 'undefined' ? window : globalThis);
