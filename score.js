// 악보 데이터: 장단·격자 맞추기·마디 쪼개기·조표·내보내기. 단위 tick: 4분음표=24
(function (g) {
  'use strict';
  const Q = 24, C = 36;
  const rep = (n, v) => Array(n).fill(v);
  const M = (id, name, beats, sig, group, bpm) => ({ id, name, beats, sig, group, bpm, unit: beats.includes(C) ? C : Q });
  // group = 정간보에서 굵은 선(대강)을 긋는 박 묶음. bpm 은 시작값일 뿐 — 연주자가 정한다.
  const METERS = [
    M('jinyang', '진양조', rep(6, C), [18, 8], 6, 40), M('jungmori', '중모리', rep(12, Q), [12, 4], 3, 88),
    M('jungjung', '중중모리', rep(4, C), [12, 8], 2, 84), M('jajin', '자진모리', rep(4, C), [12, 8], 2, 104),
    M('gutgeori', '굿거리', rep(4, C), [12, 8], 2, 60), M('semachi', '세마치', rep(3, C), [9, 8], 3, 88),
    M('eotmori', '엇모리', [C, Q, C, Q], [10, 8], 2, 90), M('hwimori', '휘모리', rep(4, Q), [4, 4], 2, 168),
    M('taryeong', '타령', rep(4, C), [12, 8], 2, 66), M('dodeuri', '도드리', rep(6, Q), [6, 4], 3, 60),
    M('4/4', '4/4', rep(4, Q), [4, 4], 2, 80), M('3/4', '3/4', rep(3, Q), [3, 4], 3, 80), M('2/4', '2/4', rep(2, Q), [2, 4], 2, 80),
    M('5/4', '5/4', rep(5, Q), [5, 4], 5, 80), M('6/8', '6/8', rep(2, C), [6, 8], 2, 60), M('9/8', '9/8', rep(3, C), [9, 8], 3, 60), M('12/8', '12/8', rep(4, C), [12, 8], 2, 60),
  ];
  const custom = (n, div) => M(`c${n}-${div}`, `${n}박 ${div === 3 ? '3' : '2'}분박`, rep(n, div === 3 ? C : Q), div === 3 ? [n * 3, 8] : [n, 4], n % 3 === 0 ? 3 : n % 2 === 0 ? 2 : n, 70);
  const meter = id => METERS.find(m => m.id === id) || (() => { const x = /^c(\d+)-(\d)$/.exec(id || ''); return x ? custom(+x[1], +x[2]) : METERS[10]; })();
  const barLen = m => m.beats.reduce((a, b) => a + b, 0);
  const spt = (m, bpm) => 60 / bpm / m.unit; // tick 하나가 몇 초
  // n번째 박의 tick
  const beatTick = (m, n) => { const L = m.beats.length, w = Math.floor(n / L); let t = w * barLen(m); for (let i = 0; i < n - w * L; i++) t += m.beats[i]; return t; };
  const beatAt = (m, t) => { const L = barLen(m), bar = Math.floor(t / L); let s = bar * L; for (let i = 0; i < m.beats.length; i++) { if (t < s + m.beats[i]) return { bar, i, s, d: m.beats[i] }; s += m.beats[i]; } };

  let nid = 1; const id = () => 'n' + (nid++) + Math.random().toString(36).slice(2, 5);

  // seg(초) → 음표(tick). origin = 첫 소리의 시각 = 1마디 1박
  function quantize(segs, m, bpm, grid, inst, minBars) {
    if (!segs.length) return { notes: [], origin: 0 };
    const u = spt(m, bpm); let origin = segs[0].a;
    const base = { '8': 12, '16': 6, '32': 3, auto: 6 * u > 0.15 ? 3 : 6, T: 8 }[grid] || 6, comp = 12; // 느린 장단은 16분 칸이 0.35초나 돼 음 시작이 크게 밀렸다 → 32분 칸
    const snapper = org => {
      const tick = x => (x - org) / u, mode = {};
      if (grid === 'auto') { // 박마다 2분박/셋잇단 중 덜 어긋나는 쪽 (3분박 장단은 필요 없음). 두 음짜리(♩♪)는 정확히 쳐도 차이가 4뿐이라 문턱을 낮추되 40ms 는 넘어야 한다
        const by = {}; for (const s of segs) { const t = Math.max(0, tick(s.a)), b = beatAt(m, t); if (b.d === Q) (by[b.s] = by[b.s] || []).push(t - b.s); }
        for (const k in by) { const e = g => by[k].reduce((a, t) => a + Math.pow(t - Math.round(t / g) * g, 2), 0); if (by[k].length > 1 && e(8) + Math.max(by[k].length > 2 ? 5 : 3, Math.pow(0.04 / u, 2)) < e(6)) mode[k] = 8; }
      }
      return x => { let t = Math.max(0, tick(x)); const b = beatAt(m, t + 1e-6); let gr = b.d === Q ? (mode[b.s] || base) : (grid === '8' || grid === 'T' ? comp : base); return b.s + Math.min(b.d, Math.round((t - b.s) / gr) * gr); };
    };
    // 첫 음 하나가 조금 빠르거나 늦은 것을 전체 음의 중앙값으로 바로잡는다
    for (let it = 0; it < 3; it++) {
      const sn = snapper(origin), rs = segs.filter(s => s.b - s.a > 0.09).map(s => s.a - origin - sn(s.a) * u).sort((a, b) => a - b);
      if (rs.length < 4) break; const r = rs[rs.length >> 1]; origin += Math.max(-base * u * 0.4, Math.min(base * u * 0.4, r));
    }
    const sn = snapper(origin), gsec = base * u, notes = []; let hold = [], holdT = null, dropped = 0;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i], nx = segs[i + 1], short = s.b - s.a < Math.min(0.11, gsec * 0.6);
      if (short && nx && nx.a - s.b < 0.03 && Math.abs(nx.p - s.p) <= 7 && hold.length < 3) { if (!hold.length) holdT = s.a; hold.push(s.p); continue; } // 앞꾸밈음
      let t = sn(hold.length ? holdT : s.a); const L = notes[notes.length - 1];
      let gr = hold; hold = [];
      if (L && t <= L.t) {
        const st = beatAt(m, L.t).d === Q && L.t % 3 ? 8 : base, nt = nx ? sn(nx.a) : 1e9;
        if (L.t + st < nt) t = L.t + st;
        else if (s.b - s.a > L._s.b - L._s.a) { L.gr = L.gr.concat(L.p).slice(-3); L.p = s.p; L._s = s; L.o = s.orn ? [s.orn] : []; continue; }
        else { dropped++; continue; }
      }
      notes.push({ id: id(), t, d: base, p: s.p, o: s.orn ? [s.orn] : [], gr, w: '', _s: s });
    }
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i], nx = notes[i + 1], s = n._s, e0 = sn(s.b); let e = Math.max(e0, n.t + 1);
      const ring = inst.kind === 'pluck' ? 2 * m.unit : 0; // 뜯는 악기는 여음을 다음 음까지 잇는다
      if (nx) { const gap = nx.t - e; if (e > nx.t || gap <= base || nx._s.a - s.b < 0.08 || nx.t - n.t <= ring) e = nx.t; }
      else if (ring) e = Math.max(e, Math.min(n.t + ring, beatTickAfter(m, n.t)));
      if (e <= n.t || (e - n.t) < 3) e = n.t + base;
      if (nx && e > nx.t) e = nx.t;
      n.d = e - n.t; delete n._s; n.s = [s.a, nx ? nx._s.a : s.b, n.p, n.t, n.d]; // 실제로 연주한 시각: 연주대로 재생에 쓴다
    }
    if (notes.length) notes[0].s[0] = Math.min(notes[0].s[0], segs[0].a);
    return { notes, origin, dropped };
  }
  const beatTickAfter = (m, t) => { const b = beatAt(m, t); return b.s + b.d; };

  const VAL = [[144, 'w', 1], [96, 'w', 0], [72, 'h', 1], [48, 'h', 0], [36, 'q', 1], [24, 'q', 0], [18, '8', 1], [12, '8', 0], [9, '16', 1], [6, '16', 0], [3, '32', 0]];
  // 셋잇단 안에서의 값. 고치다 생기는 4·12·6 틱도 실제 길이 그대로 적는다 (예전엔 무조건 8분·4분으로 적어 박자가 틀렸다)
  const TRI = [[16, 'q', 0], [12, '8', 1], [8, '8', 0], [6, '16', 1], [4, '16', 0], [3, '32', 1], [2, '32', 0], [1, '64', 0]];
  // 3분박 박 안에서는 3틱(32분) 배수만 적을 수 있다 → 셋잇단 악보를 3분박 장단으로 바꾸거나 넣을 때 가까운 자리로 민다
  function tidy(doc) {
    const m = meter(doc.meter), f = t => { const b = beatAt(m, t); return b.d === C ? b.s + Math.round((t - b.s) / 3) * 3 : t; };
    for (const n of doc.notes) { const e = f(n.t + n.d); n.t = f(n.t); n.d = e - n.t; }
    doc.notes = doc.notes.filter(n => n.d > 0);
  }
  const val = d => VAL.find(v => v[0] === d);
  const bars = doc => { const L = barLen(meter(doc.meter)); let e = 0; for (const n of doc.notes) e = Math.max(e, n.t + n.d); return Math.max(doc.bars || 1, Math.ceil(e / L)); };

  // 마디 하나를 그릴 수 있는 음표 조각으로: 박 경계에서 끊고 붙임줄로 잇는다
  function tokens(doc, bar) {
    const m = meter(doc.meter), L = barLen(m), a = bar * L, z = a + L, items = []; let pos = a;
    for (const n of doc.notes) {
      if (n.t + n.d <= a || n.t >= z) continue; const s = Math.max(n.t, a), e = Math.min(n.t + n.d, z);
      if (s > pos) items.push({ n: null, s: pos, e: s }); items.push({ n, s, e }); pos = e;
    }
    if (pos < z) items.push({ n: null, s: pos, e: z });
    if (items.length === 1 && !items[0].n) return [{ n: null, t: a, d: L, v: 'w', dot: 0, full: true, beat: 0 }];
    const beats = []; let s = a; m.beats.forEach((d, i) => { beats.push({ s, d, i, trip: false }); s += d; });
    for (const it of items) for (const x of [it.s, it.e]) { const b = beats.find(b => x > b.s && x < b.s + b.d); if (b && b.d === Q && (x - b.s) % 3) b.trip = true; }
    const out = [];
    for (const it of items) {
      let t = it.s; const from = out.length;
      while (t < it.e) {
        const bi = beats.findIndex(b => t < b.s + b.d), b = beats[bi], off = t - b.s; let d;
        if (b.trip && !(off === 0 && it.e >= b.s + b.d)) { const room = Math.min(it.e, b.s + b.d) - t, v = TRI.find(v => v[0] <= room); d = v[0]; out.push({ n: it.n, t, d, v: v[1], dot: v[2], trip: true, beat: bi }); t += d; continue; }
        if (off === 0) {
          d = 0; let acc = 0; for (let k = bi; k < beats.length && !(beats[k].trip && it.e < beats[k].s + beats[k].d); k++) { acc += beats[k].d; if (t + acc > it.e) break; if (val(acc) && (it.n || k === bi || acc <= 48)) d = acc; }
        }
        if (!d || off) { const room = Math.min(it.e, b.s + b.d) - t; const v = VAL.find(v => v[0] <= room && !(v[2] && !it.n && v[0] < 24)); d = v ? v[0] : room; }
        const v = val(d) || [d, '32', 0]; out.push({ n: it.n, t, d, v: v[1], dot: v[2], beat: bi }); t += d;
      }
      if (it.n) for (let k = from; k < out.length; k++) { out[k].tieOut = k < out.length - 1 || it.n.t + it.n.d > it.e; out[k].tieIn = k > from || it.n.t < it.s; }
    }
    return out;
  }

  // 조표: 임시표가 가장 적은 것
  const pc = p => ((p % 12) + 12) % 12, FL = 'FCGDAEB';
  function guessKey(notes) {
    const w = Array(12).fill(0); for (const n of notes) w[pc(n.p)] += n.d; let best = 0, bv = -1;
    for (const k of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6]) { let v = 0; for (let f = k - 1; f <= k + 5; f++) v += w[pc(f * 7)]; if (v > bv + 1e-6) { bv = v; best = k; } }
    return best;
  }
  // 음 → 자리표 이름 (조표 기준 이명동음 정리)
  function spell(p, k) {
    for (let f = k - 4; f <= k + 7; f++) if (pc(f * 7) === pc(p)) {
      const i = f + 1, alt = Math.floor(i / 7), L = FL[((i % 7) + 7) % 7], nat = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[L];
      return { L, alt, oct: Math.round((p - alt - nat) / 12) - 1 };
    }
  }
  const keyAlt = (L, k) => { const i = FL.indexOf(L); return k > 0 ? (i < k ? 1 : 0) : (6 - i < -k ? -1 : 0); };
  const unspell = (L, oct, k) => ({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 })[L] + 12 * (oct + 1) + keyAlt(L, k);

  const YUL = '黃大太夾姑仲蕤林夷南無應', YULK = '황대태협고중유임이남무응';
  function yul(p, hw) { const d = p - hw; return { i: pc(d), h: YUL[pc(d)], k: YULK[pc(d)], oct: Math.floor(d / 12) }; }

  // 한 단선율이므로 겹침은 뒤에 놓은 음이 이긴다 (악보 앱 공통 방식)
  function place(doc, n) {
    const z = n.t + n.d, keep = [];
    for (const o of doc.notes) {
      if (o.id === n.id) continue; const oe = o.t + o.d;
      if (oe <= n.t || o.t >= z) keep.push(o);
      else if (o.t < n.t) { o.d = n.t - o.t; keep.push(o); }
      else if (oe > z) { if (o.s) o.s = g.Perf.split(o.s, z - o.t)[1]; o.t = z; o.d = oe - z; keep.push(o); }
    }
    keep.push(n); keep.sort((a, b) => a.t - b.t); doc.notes = keep;
  }

  const esc = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function musicXML(doc, instName) {
    const m = meter(doc.meter), T = { w: 'whole', h: 'half', q: 'quarter', '8': 'eighth', '16': '16th', '32': '32nd', '64': '64th' };
    const pit = p => { const s = spell(p, doc.key); return `<pitch><step>${s.L}</step>${s.alt ? `<alter>${s.alt}</alter>` : ''}<octave>${s.oct}</octave></pitch>`; };
    let x = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n<score-partwise version="3.1"><work><work-title>${esc(doc.title)}</work-title></work><identification><creator type="composer">${esc(doc.by)}</creator></identification><part-list><score-part id="P1"><part-name>${esc(instName)}</part-name></score-part></part-list><part id="P1">`;
    const N = bars(doc);
    for (let b = 0; b < N; b++) {
      x += `<measure number="${b + 1}">`;
      if (!b) x += `<attributes><divisions>24</divisions><key><fifths>${doc.key}</fifths></key><time><beats>${m.sig[0]}</beats><beat-type>${m.sig[1]}</beat-type></time><clef>${doc.clef === 'bass' ? '<sign>F</sign><line>4</line>' : '<sign>G</sign><line>2</line>'}</clef></attributes><direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit>${m.unit === C ? '<beat-unit-dot/>' : ''}<per-minute>${doc.bpm}</per-minute></metronome></direction-type><sound tempo="${doc.bpm * m.unit / 24}"/></direction>`;
      const tk = tokens(doc, b);
      tk.forEach((k, i) => {
        const n = k.n; if (n && !k.tieIn) for (const q of n.gr) x += `<note><grace slash="yes"/>${pit(q)}<type>eighth</type></note>`;
        x += `<note>${n ? pit(n.p) : k.full ? '<rest measure="yes"/>' : '<rest/>'}<duration>${k.d}</duration>`;
        if (n) x += (k.tieIn ? '<tie type="stop"/>' : '') + (k.tieOut ? '<tie type="start"/>' : '');
        if (!k.full) x += `<type>${T[k.v]}</type>${k.dot ? '<dot/>' : ''}`;
        if (k.trip) x += '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';
        const no = []; if (n) {
          if (k.tieIn) no.push('<tied type="stop"/>'); if (k.tieOut) no.push('<tied type="start"/>');
          if (!k.tieIn && n.o.includes('yo')) no.push('<ornaments><wavy-line type="start"/><wavy-line type="stop"/></ornaments>');
          if (!k.tieIn && n.o.includes('jeon')) no.push('<ornaments><inverted-mordent/></ornaments>');
          if (!k.tieIn && n.o.includes('toe')) no.push('<articulations><falloff/></articulations>'); if (!k.tieIn && n.o.includes('chu')) no.push('<articulations><doit/></articulations>');
        }
        if (k.trip) { const f = !tk[i - 1] || !tk[i - 1].trip || tk[i - 1].beat !== k.beat, l = !tk[i + 1] || !tk[i + 1].trip || tk[i + 1].beat !== k.beat; if (f) no.push('<tuplet type="start"/>'); if (l) no.push('<tuplet type="stop"/>'); }
        if (no.length) x += `<notations>${no.join('')}</notations>`;
        if (n && !k.tieIn && n.w) x += `<lyric><syllabic>single</syllabic><text>${esc(n.w)}</text></lyric>`;
        x += '</note>';
      });
      x += '</measure>';
    }
    return x + '</part></score-partwise>';
  }
  function midi(doc, prog) {
    const m = meter(doc.meter), S = 20, ev = []; // 480 ppq
    const v = n => { const o = [n & 127]; while (n >>= 7) o.unshift((n & 127) | 128); return o; };
    for (const n of doc.notes) { ev.push([n.t * S, 1, 0x90, n.p, 90], [(n.t + n.d) * S, 0, 0x80, n.p, 0]); }
    ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const us = Math.round(6e7 / (doc.bpm * m.unit / 24)), title = [...new TextEncoder().encode(doc.title || '')];
    let d = [0, 0xff, 3, ...v(title.length), ...title, 0, 0xff, 0x51, 3, us >> 16 & 255, us >> 8 & 255, us & 255, 0, 0xff, 0x58, 4, m.sig[0], Math.log2(m.sig[1]), 24, 8, 0, 0xc0, prog || 73], t = 0;
    for (const e of ev) { d.push(...v(e[0] - t), e[2], e[3], e[4]); t = e[0]; } d.push(0, 0xff, 0x2f, 0);
    const L = d.length; return new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 1, 0xe0, 0x4d, 0x54, 0x72, 0x6b, L >> 24 & 255, L >> 16 & 255, L >> 8 & 255, L & 255, ...d]);
  }
  g.Score = { tidy, METERS, meter, custom, barLen, spt, beatTick, beatAt, quantize, tokens, bars, guessKey, spell, unspell, yul, YUL, YULK, place, musicXML, midi, id, pc, Q, C };
})(typeof window !== 'undefined' ? window : globalThis);
