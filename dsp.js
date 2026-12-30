// 소리 → 음(seg) : 음고 추적(YIN) + 비터비 + 요성 합치기. 화면과 무관한 순수 계산.
(function (g) {
  'use strict';
  const HOP = 0.01; // 10ms

  class Tracker {
    // 메트로놈 클릭은 5.2kHz 이상에만 있다 → 3.2kHz 로우패스로 분석에서 지운다.
    constructor(sr, inst) {
      this.sr = sr; this.dec = Math.max(1, Math.round(sr / 24000)); this.fs = sr / this.dec;
      const n = 2 * Math.round(sr * 0.0011) + 1, fc = 3200 / sr, h = new Float32Array(n), m = (n - 1) / 2;
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const k = i - m, s = k === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * k) / (Math.PI * k);
        h[i] = s * (0.42 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)) + 0.08 * Math.cos(4 * Math.PI * i / (n - 1))); sum += h[i];
      }
      for (let i = 0; i < n; i++) h[i] /= sum;
      this.h = h; this.m = m;
      this.raw = new Float32Array(m); // 앞을 0으로 채워 지연 보정
      this.x = new Float32Array(this.fs * 30 | 0); this.n = 0;
      this.tmin = Math.max(3, Math.floor(this.fs / inst.fmax)); this.tmax = Math.ceil(this.fs / inst.fmin);
      this.W = Math.round(this.fs * (inst.fmin < 90 ? 0.044 : 0.030));
      // 그 악기가 못 내는 낮은 소리(방·냉방·책상 울림)는 버린다. 실제 마이크 시험에서 80~95Hz 웅웅거림이 피리·가야금 음높이를 가렸다(2026-12-29).
      // 버터워스 6차 고역통과 = 2차 셋
      const w0 = 2 * Math.PI * inst.fmin * 0.88 / this.fs, cs = Math.cos(w0); this.hp = [0.5176, 0.7071, 1.9319].map(Q => { const al = Math.sin(w0) / 2 / Q, a0 = 1 + al; return [(1 + cs) / 2 / a0, -(1 + cs) / a0, (1 + cs) / 2 / a0, -2 * cs / a0, (1 - al) / a0, 0, 0]; });
      this.p = []; this.c = []; this.r = [];
      this.d = new Float32Array(this.tmax + 2); this.weak = ['bow', 'reed', 'voice'].includes(inst.kind); this.pluck = inst.kind === 'pluck';
    }
    push(block) {
      const raw = new Float32Array(this.raw.length + block.length);
      raw.set(this.raw); raw.set(block, this.raw.length);
      const h = this.h, L = h.length; let i = 0;
      const need = this.n + Math.ceil(raw.length / this.dec) + 1;
      if (need > this.x.length) { const y = new Float32Array(need * 2); y.set(this.x.subarray(0, this.n)); this.x = y; }
      for (; i + L <= raw.length; i += this.dec) {
        let s = 0; for (let k = 0; k < L; k++) s += raw[i + k] * h[k];
        for (const f of this.hp) { const y = f[0] * s + f[5]; f[5] = f[1] * s - f[3] * y + f[6]; f[6] = f[2] * s - f[4] * y; s = y; }
        this.x[this.n++] = s;
      }
      this.raw = raw.slice(i);
      this._frames();
    }
    _frames() {
      const { x, fs, W, tmin, tmax, d } = this, half = (W + tmax) / 2 | 0, rw = fs * 0.01 | 0, need = Math.max(half + 2, Math.round(fs * 0.03) + 1);
      for (;;) {
        const c = Math.round(this.p.length * HOP * fs);
        if (c + need > this.n) break; // 배음 확인 창(_amps 앞뒤 30ms)까지 소리가 들어온 뒤에 잰다. 예전엔 모자라면 확인을 건너뛰어, 마이크로 받을 때만 해금이 한두 옥타브 위로 튀었다
        let e = 0; for (let j = Math.max(0, c - rw); j < c + rw; j++) e += x[j] * x[j];
        const db = 10 * Math.log10(e / (2 * rw) + 1e-12); this.r.push(db);
        if (db < -68 || c - half < 0) { this.p.push(0); this.c.push(0); continue; }
        let run = 0, run2 = tmax + 1, best = 1e9, bt = 0, hit = 0; d[0] = 1;
        for (let t = 1; t <= tmax; t++) {
          let a = c - (W >> 1) - (t >> 1), s = 0;
          for (let j = 0; j < W; j++) { const q = x[a + j] - x[a + j + t]; s += q * q; }
          run += s; d[t] = run > 0 ? s * t / run : 1;
          if (t > tmin) {
            const v = d[t - 1];
            if (t - 1 >= tmin && v < 0.14 && v <= d[t] && v <= d[t - 2]) { hit = t - 1; run2 = t + 1; break; }
            if (v < best && t - 1 >= tmin) { best = v; bt = t - 1; }
          }
        }
        let t = hit || bt, v = d[t];
        // 해금처럼 기음이 배음보다 12~18dB 약하면 1/2·1/3 주기가 먼저 걸려 한 옥타브(+5도) 위로 읽힌다(산조 실측).
        // 주기가 더 잘 맞고 «그 음에만 있는 배음»이 실제로 들릴 때만 내린다: 진짜 -12~-20dB, 가짜 -34dB 아래였다.
        // 뜯는 악기(낮은 줄 울림)와 대금류(숨소리)는 오히려 틀려서 뺀다.
        for (let g = 0; g < 2 && this.weak && t && v > 0.012; g++) {
          let pick = 0;
          for (const mul of [2, 3]) {
            const e = mul * t + 2; if (e > tmax) break;
            for (; run2 <= e; run2++) { const a = c - (W >> 1) - (run2 >> 1); let s = 0; for (let j = 0; j < W; j++) { const q = x[a + j] - x[a + j + run2]; s += q * q; } run += s; d[run2] = run > 0 ? s * run2 / run : 1; }
            let b = e - 4; for (let k = b; k <= e; k++) if (d[k] < d[b]) b = k;
            if (d[b] < v * 0.5 && d[b] < (pick ? d[pick] * 0.6 : 0.12) && this._partials(c, b, mul)) pick = b;
          }
          if (!pick) break; t = pick; v = d[t];
        }
        // 해금: 넷째 배음이 제일 커서 두 옥타브 위로 읽힌 자리(1초). 낮은 음에만 있는 배음이 셋 이상 -25dB 위면 내린다
        if (this.weak && t && v > 0.006) for (const mul of [4, 3, 2]) {
          const e = mul * t + 2; if (e > tmax) continue;
          for (; run2 <= e; run2++) { const a = c - (W >> 1) - (run2 >> 1); let s = 0; for (let j = 0; j < W; j++) { const q = x[a + j] - x[a + j + run2]; s += q * q; } run += s; d[run2] = run > 0 ? s * run2 / run : 1; }
          let b = e - 2 * mul; for (let k = b; k <= e; k++) if (d[k] < d[b]) b = k; const sure = d[b] < Math.min(0.3, v * 1.1), top = t < fs / 1000 /* 해금 몸통 울림 자리. 아쟁·피리는 이만큼 높이 안 올라가서 봐주면 오히려 틀린다 */, g = (sure || top) && this._amps(c, b, 8); if (!g) continue; // 음이 흔들리면 긴 주기의 닮음이 떨어지므로, 배음이 더 뚜렷하면(-20dB) 봐준다
          const mx = Math.max(...g);
          // 해금 몸통이 1.5kHz 근처에서 크게 울려 둘째·셋째 배음이 20dB 더 크면, 낮은 음에만 있는 배음이 한두 개뿐이다. 가짜 아래음은 그 자리가 -50dB 밑이라 뚜렷이 갈린다
          const lo = Math.min(...g.slice(0, mul - 1)); if (top && ((d[b] < v * 1.6 && lo > mx * 0.05) || (v < 0.2 && d[b] < Math.min(0.4, v * mul * 1.3) && lo > mx * 0.063))) { t = b; v = d[b]; break; }
          if ((sure || d[b] < Math.min(0.5, v * 2.2)) && g.filter((z, i) => (i + 1) % mul && z > mx * (sure ? 0.056 : 0.1)).length >= 3) { t = b; v = d[b]; break; }
        }
        // 뜯는 악기: 다른 줄의 울림 때문에 가야금은 한 옥타브 아래로, 거문고는 넷째 배음(두 옥타브 위)으로 읽힌 자리가 있었다(산조 실측).
        // 홀수 배음이 전부 -28dB 아래면 가짜 낮은음, 반대로 «낮은 음에만 있는 배음»이 셋 이상 -25dB 위면 그 낮은 음이 진짜다.
        if (this.pluck && t) {
          const h = this._amps(c, t, 8); let mx = h ? Math.max(...h) : 0;
          if (h && t / 2 > tmin && h[0] < mx * 0.04 && h[2] < mx * 0.04 && h[4] < mx * 0.04 && h[1] + h[3] > mx) { let b = Math.round(t / 2); for (let k = b - 2; k <= b + 2; k++) if (k > 1 && d[k] < d[b]) b = k; t = b; v = Math.min(d[t], 0.2); }
          else for (const mul of [4, 3, 2]) {
            const e = mul * t + 2; if (e > tmax || v < 0.02) continue;
            for (; run2 <= e; run2++) { const a = c - (W >> 1) - (run2 >> 1); let s = 0; for (let j = 0; j < W; j++) { const q = x[a + j] - x[a + j + run2]; s += q * q; } run += s; d[run2] = run > 0 ? s * run2 / run : 1; }
            let b = e - 4; for (let k = b; k <= e; k++) if (d[k] < d[b]) b = k;
            if (d[b] > v * 0.6) continue; const g = this._amps(c, b, 8); if (!g) continue; mx = Math.max(...g);
            if (g.filter((z, i) => (i + 1) % mul && z > mx * 0.056).length >= 3) { t = b; v = d[b]; break; }
          }
        }
        if (!t || v > 0.32) { this.p.push(0); this.c.push(0); continue; }
        const y0 = d[t - 1], y2 = t + 1 < run2 ? d[t + 1] : v, den = y0 - 2 * v + y2;
        const tt = t + (den > 1e-9 ? Math.max(-0.5, Math.min(0.5, 0.5 * (y0 - y2) / den)) : 0);
        this.p.push(69 + 12 * Math.log2(fs / tt / 440)); this.c.push(1 - v);
      }
    }
    // 주기 T 의 1~6배음 가운데 mul 의 배수가 아닌 것이 둘 이상 뚜렷한가
    _partials(c, T, mul) {
      const a = this._amps(c, T, 6); if (!a) return false; const lim = Math.max(...a) * 0.025; return a.filter((v, i) => (i + 1) % mul && v > lim).length >= 2; // 0.025 = -32dB
    }
    _amps(c, T, N) {
      const x = this.x, n = Math.round(this.fs * 0.03), a = []; if (c < n || c + n >= this.n) return null;
      for (let h = 1; h <= N; h++) { const w = 2 * Math.PI * h / T; let re = 0, im = 0; for (let j = -n; j < n; j++) { const v = x[c + j] * (1 + Math.cos(Math.PI * j / n)); re += v * Math.cos(w * j); im += v * Math.sin(w * j); } a.push(Math.hypot(re, im)); }
      return a;
    }
    // 녹음 끝: 꼬리에 0을 넣어 마지막 음까지 읽는다
    flush() { this.push(new Float32Array(Math.round(this.sr * 0.12))); }
    get frames() { return { p: this.p, c: this.c, r: this.r }; }
  }

  const pct = (a, q) => { if (!a.length) return -120; const b = Array.from(a).sort((x, y) => x - y); return b[Math.min(b.length - 1, b.length * q | 0)]; };
  const med = a => pct(a, 0.5);

  function voicing(fr) {
    const { p, c, r } = fr, n = Math.min(p.length, c.length, r.length);
    // 문턱: 음이 안 잡힌 구간의 크기 = 방 소음. 예전엔 «큰 소리 -20dB»까지 올라가 산조의 여린 긴 음을 버렸다.
    const hi = pct(r, 0.95), un = r.slice(0, n).filter((_, i) => c[i] < 0.6), noise = un.length > n * 0.04 ? pct(un, 0.2) : -120;
    // 바닥이 평평하면(아래 2%와 10%가 3dB 안) 험·선풍기 같은 상시 소음 → 그 위 9dB. 험은 음높이가 있어 noise 로는 안 걸린다.
    const lo = pct(r, 0.1), flat = lo - pct(r, 0.02) < 3 ? Math.min(hi - 20, lo + 9) : -120;
    const gate = Math.max(-62, hi - 38, Math.min(noise + 8, hi - 24), flat);
    const q = new Float32Array(n);
    for (let i = 0; i < n; i++) q[i] = (p[i] > 0 && r[i] > gate && c[i] > 0.72) ? p[i] : 0;
    // 옥타브 튐 교정
    for (let i = 0; i < n; i++) if (q[i]) {
      const w = []; for (let k = Math.max(0, i - 9); k <= Math.min(n - 1, i + 9); k++) if (q[k]) w.push(q[k]);
      if (w.length > 8) { const m = med(w), df = q[i] - m; if (Math.abs(Math.abs(df) - 12) < 0.8) { let run = 0; for (let k = Math.max(0, i - 5); k <= Math.min(n - 1, i + 5); k++) if (Math.abs(q[k] - q[i]) < 1) run++; if (run < 6) q[i] -= Math.sign(df) * 12; } }
    }
    // 잠깐(0.25초 안) 배음으로 튀었다 돌아오는 자리: 양옆이 같은 높이대인데 가운데만 옥타브(12·24)나 옥타브+5도(19)만큼 높거나 낮으면 되돌린다.
    // 해금 빠른 대목에서 음표가 한 옥타브 위로 솟던 원인. 새로 켜거나 뜯은 소리(세기가 5dB 넘게 솟음)는 진짜 도약일 수 있어 둔다.
    const runs = []; for (let i = 0; i < n;) { if (!q[i]) { i++; continue; } let j = i + 1; while (j < n && q[j] && Math.abs(q[j] - q[j - 1]) < 5) j++; runs.push([i, j]); i = j; }
    for (let k = 1; k < runs.length - 1; k++) {
      const [a, b] = runs[k], P = runs[k - 1], N = runs[k + 1]; if (b - a > 25 || a - P[1] > 6 || N[0] - b > 6) continue; if (P[1] - P[0] + N[1] - N[0] < b - a) continue; // 앞뒤가 더 짧으면 튄 쪽은 앞뒤다 (해금: 0.03초 잡티에 맞춰 0.25초짜리 맞는 음을 끌어올렸다)
      const l = q[P[1] - 1], h = q[N[0]], x = med(Array.from(q.slice(a, b))), mid = (l + h) / 2, df = x - mid;
      if (x > 83 && b - a <= 12 && Math.abs(l - h) > 5 && Math.min(x - l, x - h) > 9) { // 미끄러지는 중에 배음으로 잠깐 튄 자리: 배음만큼 내렸을 때 앞이나 뒤 음에 꼭 맞으면 되돌린다
        const off = v => Math.min(Math.abs(x - v - l), Math.abs(x - v - h)), m = [12, 19, 24].reduce((u, v) => off(v) < off(u) ? v : u); if (off(m) < 1.5) { for (let i = a; i < b; i++) q[i] -= m; continue; }
      }
      if (Math.abs(l - h) > 5 || Math.abs(df) < 9) continue;
      let up = 0; for (let i = a; i < Math.min(b, a + 4); i++) up = Math.max(up, r[i] - r[Math.max(0, P[1] - 2)]); if (up > 5) continue;
      const m = [12, 19, 24].reduce((u, v) => Math.abs(Math.abs(df) - v) < Math.abs(Math.abs(df) - u) ? v : u); if (Math.abs(Math.abs(df) - m) > 2.5) continue;
      for (let i = a; i < b; i++) q[i] -= Math.sign(df) * m; runs[k - 1] = [P[0], b]; runs.splice(k--, 1);
    }
    return { q, gate, n };
  }

  // 악기 전체가 A=440 에서 몇 센트 떠 있나 (국악기는 기준음이 제각각)
  function estimateTune(fr) {
    const { q, n } = voicing(fr); let sx = 0, sy = 0, k = 0;
    for (let i = 3; i < n - 3; i++) if (q[i] && q[i - 3] && q[i + 3] && Math.abs(q[i + 3] - q[i - 3]) < 0.12 && Math.abs(q[i] - q[i - 3]) < 0.12) { const a = 2 * Math.PI * q[i]; sx += Math.cos(a); sy += Math.sin(a); k++; }
    if (k < 40 || Math.hypot(sx, sy) / k < 0.25) return null;
    return Math.round(Math.atan2(sy, sx) / (2 * Math.PI) * 100);
  }

  function onsets(r, gate, inst, sens) {
    const n = r.length, out = [], pl = inst.kind === 'pluck'; let last = -99;
    for (let i = 3; i < n - 2; i++) {
      if (pl) {
        if (r[i] < gate - 3) continue;
        let mn = 1e9; for (let k = Math.max(0, i - 4); k < i; k++) mn = Math.min(mn, r[k]);
        if (r[i] - mn > 4 / sens && r[i] - r[i - 1] >= (r[i + 1] - r[i]) && i - last > 6) { out.push(i - 1); last = i; }
      } else {
        // 관·활: 소리가 한번 꺼졌다 살아나는 골짜기 = 텅잉·활 바꿈
        if (!(r[i] <= r[i - 1] && r[i] < r[i + 1])) continue;
        let a = -1e9, b = -1e9; for (let k = 1; k <= 12; k++) { if (i - k >= 0) a = Math.max(a, r[i - k]); if (i + k < n) b = Math.max(b, r[i + k]); }
        // 골짜기 바닥은 문턱 아래로 떨어지는 게 정상 → 문턱은 양옆 소리에만 건다
        if (Math.min(a, b) > gate && Math.min(a, b) - r[i] > 7 / sens && i - last > 6) { let j = i + 1; while (j < n - 1 && r[j] < b - 6 && j < i + 10) j++; out.push(j); last = i; }
      }
    }
    return out;
  }

  function segment(fr, inst, opt) {
    opt = Object.assign({ sens: 1, tune: 0, yo: 1 }, opt);
    const { q, gate, n } = voicing(fr); if (n < 5) return [];
    const tn = opt.tune / 100; let lo = 200, hi = 0;
    for (let i = 0; i < n; i++) if (q[i]) { q[i] -= tn; lo = Math.min(lo, q[i]); hi = Math.max(hi, q[i]); }
    if (!hi) return [];
    lo = Math.floor(lo) - 1; const S = Math.ceil(hi) + 2 - lo, U = S, K = S + 1, LAM = 4, LU = 1.5;
    let cost = new Float32Array(K), nx = new Float32Array(K); cost.fill(1e6); cost[U] = 0;
    const back = new Uint8Array(n * K);
    for (let i = 0; i < n; i++) {
      let mi = 0, mv = 1e9; for (let s = 0; s < S; s++) if (cost[s] < mv) { mv = cost[s]; mi = s; }
      const v = q[i];
      for (let s = 0; s < S; s++) {
        let c = cost[s], b = s; if (mv + LAM < c) { c = mv + LAM; b = mi; } if (cost[U] + LU < c) { c = cost[U] + LU; b = U; }
        if (v) { const d = v - lo - s; c += Math.min(4, d * d); } else c += 1.2;
        nx[s] = c; back[i * K + s] = b;
      }
      let c = cost[U], b = U; if (mv + LU < c) { c = mv + LU; b = mi; }
      nx[U] = c + (v ? 1.5 : 0); back[i * K + U] = b;
      const t = cost; cost = nx; nx = t;
    }
    let s = 0; for (let k = 1; k < K; k++) if (cost[k] < cost[s]) s = k;
    const st = new Int16Array(n); for (let i = n - 1; i >= 0; i--) { st[i] = s; s = back[i * K + s]; }

    let segs = [];
    for (let i = 0; i < n;) { let j = i; while (j < n && st[j] === st[i]) j++; if (st[i] !== U) segs.push({ a: i, b: j, s: st[i] + lo, on: false }); i = j; }
    // 크게 떨거나 미끄러지는 순간은 음높이가 안 잡힐 뿐 소리는 이어진다 → 크기가 유지된 짧은 틈 양쪽이 같은 음이면 잇는다 (다른 음까지 이었더니 산조 일치가 3%p 떨어졌다)
    for (let k = 1; k < segs.length; k++) {
      const P = segs[k - 1], N = segs[k], gap = N.a - P.b; if (gap < 1 || gap > 9) continue;
      let mn = 1e9; for (let i = P.b; i < N.a; i++) mn = Math.min(mn, fr.r[i]);
      if (P.s === N.s && mn > Math.min(fr.r[P.b - 1], fr.r[N.a]) - 5 && mn > gate) { P.b = N.b; segs.splice(k--, 1); }
    }
    const joined = k => k > 0 && segs[k].a - segs[k - 1].b <= 1;
    // 타현·텅잉으로 자르기
    for (const o of onsets(fr.r, gate, inst, opt.sens)) {
      const k = segs.findIndex(g => o >= g.a && o < g.b); if (k < 0) continue; const g = segs[k];
      if (o - g.a <= 5) { g.on = true; continue; }
      if (g.b - o <= 5) { if (k + 1 < segs.length && segs[k + 1].a - g.b <= 1) { segs[k + 1].on = true; segs[k + 1].a = g.b = o; } continue; }
      segs.splice(k + 1, 0, { a: o, b: g.b, s: g.s, on: true }); g.b = o;
    }
    // 1) 아주 짧은 조각·미끄러지며 지나간 반음
    const len = g => g.b - g.a;
    for (let k = 0; k < segs.length; k++) {
      const g = segs[k], P = joined(k) ? segs[k - 1] : null, N = k + 1 < segs.length && joined(k + 1) ? segs[k + 1] : null;
      const pass = P && N && !g.on && !N.on && (g.s - P.s) * (N.s - g.s) > 0 && len(g) < 8;
      if (pass) { P.b = g.b; segs.splice(k--, 1); continue; }
      if (len(g) < 4) {
        if (P && !g.on) P.b = g.b; else if (N && !N.on) { N.a = g.a; N.on = g.on; } else if (P) P.b = g.b;
        segs.splice(k--, 1); k = Math.max(-1, k - 1);
      } else if (!P && N && !N.on && len(g) < 7 && Math.abs(g.s - N.s) <= 2) { N.a = g.a; N.on = g.on; segs.splice(k--, 1); } // 밑에서 끌어올리는 첫머리
    }
    // 2) 요성: 높낮이가 엇갈리는 짧은 조각들을 한 음으로
    if (opt.yo) for (let k = 0; k < segs.length - 2; k++) {
      let j = k, flips = 0, mn = segs[k].s, mx = segs[k].s;
      while (j + 1 < segs.length && joined(j + 1) && !segs[j + 1].on) {
        const nxs = segs[j + 1]; if (Math.max(mx, nxs.s) - Math.min(mn, nxs.s) > 4) break;
        if (j > k && (nxs.s - segs[j].s) * (segs[j].s - segs[j - 1].s) >= 0) break;
        if (j > k && len(segs[j]) > 17 && (len(segs[j - 1]) > 17 || len(segs[j]) > 40)) break; // 짧은 쪽이 170ms 넘으면 요성이 아니라 음
        if (j > k) flips++;
        mn = Math.min(mn, nxs.s); mx = Math.max(mx, nxs.s); j++;
      }
      if (flips >= (segs.slice(k + 1, j).some(g => len(g) > 17) ? 4 : 2) && segs.slice(k + 1, j).some(g => len(g) < 15)) {
        const ps = []; for (let i = segs[k].a; i < segs[j].b; i++) if (q[i]) ps.push(q[i]);
        segs.splice(k, j - k + 1, { a: segs[k].a, b: segs[j].b, s: Math.round(med(ps)), on: segs[k].on, yo: true }); k--;
      } else if (segs[k].s === (segs[k + 1] || {}).s && joined(k + 1) && !segs[k + 1].on) { segs[k].b = segs[k + 1].b; segs.splice(k + 1, 1); k--; }
    }
    // 요성 앞뒤에 남은 반 바퀴는 요성의 일부
    for (let k = 0; k < segs.length; k++) if (segs[k].yo) {
      const N = segs[k + 1], P = segs[k - 1];
      if (N && joined(k + 1) && !N.on && len(N) < 10 && Math.abs(N.s - segs[k].s) <= 3) { segs[k].b = N.b; segs.splice(k + 1, 1); }
      if (P && joined(k) && !segs[k].on && !P.yo && len(P) < 10 && Math.abs(P.s - segs[k].s) <= 2 && (k < 2 || !joined(k - 1) || P.on)) { segs[k].a = P.a; segs[k].on = P.on; segs.splice(--k, 1); }
    }
    // 3) 끝에서 흘러내림/올림 = 퇴성/추성 (따로 음표로 세지 않는다)
    for (let k = segs.length - 1; k > 0; k--) {
      const g = segs[k], P = segs[k - 1]; const end = k === segs.length - 1 || !joined(k + 1) || segs[k + 1].on;
      const v = Array.from(q.slice(g.a, g.b)).filter(Boolean), h = v.length * 0.4 | 0, slide = len(g) < 40 && v.length > 6 && Math.abs(med(v.slice(-3)) - med(v.slice(h, h + 3))) > 0.4; // 머무는 데 없이 계속 미끄러지면 음이 아니다. 첫머리는 앞 음에서 넘어오는 중이라 40% 지점부터 본다
      // 온음쯤 천천히 흘러내리면 170ms·100ms 두 계단으로 갈린다 → 긴 음 뒤 같은 방향의 짧은 두 계단은 한 퇴성
      const O = segs[k - 2], stair = O && joined(k) && joined(k - 1) && !P.on && len(g) < 14 && len(P) < 20 && len(O) > 40 && (g.s - P.s) * (P.s - O.s) > 0 && Math.abs(g.s - O.s) <= 3;
      const chain = g.tail && len(g) < 34 && (g.tail === 'toe') === (g.s < P.s);
      if (joined(k) && !g.on && end && (len(g) < 10 || slide || stair || chain) && len(P) > 14 && Math.abs(g.s - P.s) <= 4) { P.b = g.b; P.tail = g.s < P.s ? 'toe' : 'chu'; segs.splice(k, 1); }
    }
    // 마무리: 음높이·시김새
    const out = [];
    for (let k = 0; k < segs.length; k++) {
      const g = segs[k], ps = []; for (let i = g.a; i < g.b; i++) if (q[i]) ps.push(q[i]);
      if (len(g) < 5 || ps.length < 4) continue;
      const m = med(ps), L = ps.length; let orn = '';
      let cr = 0, sg = 0, amp = 0; for (const v of ps) { const d = v - m; amp += d * d; if (Math.abs(d) > 0.13) { const z = Math.sign(d); if (sg && z !== sg) cr++; sg = z; } }
      amp = Math.sqrt(amp / L) * 1.41; const rate = cr / 2 / (L * HOP);
      if (g.yo || (cr >= 4 && amp > 0.22 && rate > 2.2 && rate < 9)) orn = 'yo';
      else if (g.tail) orn = g.tail;
      else if (L > 24) {
        const mid = med(ps.slice(L * 0.3 | 0, L * 0.65 | 0)), e = med(ps.slice(-4)), nxj = k + 1 < segs.length && joined(k + 1) && !segs[k + 1].on;
        if (!nxj && mid - e > 0.6) orn = 'toe'; else if (!nxj && e - mid > 0.6) orn = 'chu';
      }
      out.push({ a: g.a * HOP, b: g.b * HOP, m, p: g.yo ? Math.round(m) : g.s, on: g.on, orn });
    }
    out.q = q; return out;
  }
  // 떨기 재기: 느린 흐름을 뺀 높이 곡선의 봉우리·골을 짚어 폭(반음)·속도·떨기 시작한 때를 낸다. 끊기지 않고 이어진 떨림만 센다
  function vib(q, a, b) {
    const v = []; for (let i = Math.max(0, a); i < Math.min(b, q.length); i++) v.push(q[i] || v[v.length - 1] || 0);
    while (v.length && !v[0]) v.shift(); const n = v.length; if (n < 20) return null;
    const s = [0]; for (const x of v) s.push(s[s.length - 1] + x);
    const d = v.map((x, i) => { const k = Math.max(6, Math.min(15, i, n - 1 - i)), l = Math.max(0, i - k), h = Math.min(n, i + k + 1); return x - (s[h] - s[l]) / (h - l); });
    const E = [], G = 0.18; let hi = 0, lo = 0, dir = 0;
    for (let i = 1; i < n; i++) {
      if (d[i] > d[hi]) hi = i; if (d[i] < d[lo]) lo = i;
      if (dir >= 0 && d[hi] - d[i] > G) { if (dir || hi) E.push(hi); dir = -1; lo = i; } else if (dir <= 0 && d[i] - d[lo] > G) { if (dir || lo) E.push(lo); dir = 1; hi = i; }
    }
    let run = [], best = []; for (let i = 1; i < E.length; i++) { const w = Math.abs(v[E[i]] - v[E[i - 1]]), t = E[i] - E[i - 1]; if (t >= 4 && t <= 25 && w > G && w < 4.5) run.push({ t: E[i - 1], e: E[i], w }); else run = []; if (run.length > best.length) best = run; }
    if (best.length < 4) return null;
    const md = z => [...z].sort((x, y) => x - y)[z.length >> 1], k = Math.max(2, Math.round(best.length / 3));
    return { w: md(best.map(h => h.w)), hz: 50 / md(best.map(h => h.e - h.t)), on: best[0].t * HOP, len: n * HOP, w1: md(best.slice(0, k).map(h => h.w)), w2: md(best.slice(-k).map(h => h.w)) };
  }
  g.DSP = { Tracker, voicing, segment, estimateTune, vib, HOP };
})(typeof window !== 'undefined' ? window : globalThis);
