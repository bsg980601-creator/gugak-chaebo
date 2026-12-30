(function () {
  'use strict';
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], VF = Vex.Flow, S = Score, D = DSP;
  // 음역은 «찾는 범위»(Hz). 저음 악기만 분석 창을 길게 쓴다.
  const I = (id, name, kind, fmin, fmax, clef, prog) => ({ id, name, kind, fmin, fmax, clef, prog });
  const INST = [
    I('daegeum', '대금', 'wind', 190, 1500, 'treble', 73), I('sanjo', '산조대금', 'wind', 190, 1600, 'treble', 73),
    I('sogeum', '소금', 'wind', 380, 2700, 'treble', 72), I('danso', '단소', 'wind', 330, 2300, 'treble', 75),
    I('piri', '피리', 'reed', 160, 1100, 'treble', 68), I('taepyeongso', '태평소', 'reed', 300, 1700, 'treble', 68),
    I('haegeum', '해금', 'bow', 150, 1700, 'treble', 40), I('ajaeng', '아쟁', 'bow', 60, 800, 'bass', 42),
    I('gayageum', '가야금', 'pluck', 75, 1100, 'treble', 107), I('geomungo', '거문고', 'pluck', 55, 700, 'bass', 106),
    I('voice', '소리(노래)', 'voice', 75, 1000, 'treble', 52), I('any', '그 밖의 악기', 'wind', 70, 1700, 'treble', 73)];
  const inst = id => INST.find(i => i.id === id) || INST[0];
  // 실제 연주 음원으로 정답과 맞춰 본 악기와, 음역만 맞춰 둔 악기를 갈라 적는다
  const INSTS = '<div class="insts"><p><b>받아적을 수 있는 악기</b></p><p><i>산조 연주로 시험함</i> 대금 · 피리 · 해금 · 아쟁 · 가야금 · 거문고</p><p><i>음역 설정만 있음</i> 산조대금 · 소금 · 단소 · 태평소 · 소리(노래) · 그 밖의 악기</p><p>한 번에 한 음씩 내는 독주만 돼. 장구·꽹과리 같은 타악기와 합주는 아직 안 돼.</p></div>';
  const YO = [['yo', '잔요성', '잘게 떠는 소리'], ['yb', '굵은 요성', '굵게 떠는 소리'], ['yd', '굵게→잘게', '굵게 떨다 잘게 떠는 소리'], ['yl', '늦은 요성', '곧게 내다 나중에 떠는 소리']], yoOf = o => !o.includes('yo') ? '' : ['yd', 'yl', 'yb'].find(k => o.includes(k)) || 'yo';
  const ORN = [...YO, ['toe', '퇴성', '흘러내리는 소리'], ['chu', '추성', '밀어 올리는 소리'], ['jeon', '전성', '굴리는 소리'], ['kk', '꺾는음', '꺾는 소리']];
  const NN = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  const YN = ['황종', '대려', '태주', '협종', '고선', '중려', '유빈', '임종', '이칙', '남려', '무역', '응종'];
  const LS = (k, v) => { try { if (v === undefined) return localStorage.getItem('gc_' + k); localStorage.setItem('gc_' + k, v); } catch (e) { return null; } };
  const clone = o => JSON.parse(JSON.stringify(o));

  const blank = () => ({
    v: 1, id: 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), title: '', by: '',
    inst: LS('inst') || 'daegeum', meter: LS('meter') || 'jungjung', bpm: +(LS('bpm') || 84),
    grid: 'auto', den: LS('den') || 'norm', sens: 1, yo: 1, tm: 'auto', tune: 0, key: 0, clef: inst(LS('inst')).clef, hw: +(LS('hw') || 63), notes: [], bars: 4, origin: 0,
  });
  let doc = blank(), rec = null; // rec = {pcm:Int16Array, sr, fr:{p,c,r}, inst}
  let sel = new Set(), caret = 0, dur = 12, input = false, view = LS('view') || 'staff', yl = LS('yl') || 'h';
  let undo = [], redo = [], sys = [], R = null, P = null; // R=녹음 중, P=재생 중
  const M = () => S.meter(doc.meter);

  // ───────── 저장 (브라우저 안 IndexedDB)
  const db = new Promise((ok, no) => {
    const r = indexedDB.open('gugak-chaebo', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('docs', { keyPath: 'id' }); r.result.createObjectStore('audio'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  const tx = async (st, mode, f) => {
    const d = await db;
    return new Promise((ok, no) => { const t = d.transaction(st, mode), q = f(t.objectStore(st)); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error); });
  };
  let sv; const save = () => { clearTimeout(sv); sv = setTimeout(saveNow, 300); };
  async function saveNow() {
    clearTimeout(sv); if (R || (!doc.notes.length && !doc.title && !rec)) return;
    const o = Object.assign({}, doc, { at: Date.now() });
    try { await tx('docs', 'readwrite', s => s.put(o)); LS('last', o.id); } catch (e) { toast('저장하지 못했어 — 내보내기로 작업 파일을 받아 둬'); }
  }
  const saveAudio = () => rec && tx('audio', 'readwrite', s => s.put(rec, doc.id)).catch(() => toast('녹음을 저장하지 못했어 — 저장 공간을 확인해'));
  async function openDoc(id) {
    const d = await tx('docs', 'readonly', s => s.get(id)); if (!d) return false;
    stopPlay(); await saveNow(); doc = d; rec = await tx('audio', 'readonly', s => s.get(id)) || null; orgUrl = null; input = false; reset(); return true;
  }
  function reset() { undo = []; redo = []; sel.clear(); caret = 0; cv.x = null; sync(); render(); LS('last', doc.id); }

  let tt;
  const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3200); };
  const snap = () => JSON.stringify(doc);
  function edit(f) { const b = snap(); f(); S.tidy(doc); if (snap() === b) return; undo.push(b); if (undo.length > 300) undo.shift(); redo = []; sync(); render(); save(); }
  function hist(a, b) {
    if (!a.length) return; b.push(snap()); doc = JSON.parse(a.pop()); $('#stat').textContent = `${doc.notes.length}개 음`;
    sel = new Set([...sel].filter(i => doc.notes.some(n => n.id === i))); sync(); render(); save();
  }

  // ───────── 오선보
  const SVGN = 'http://www.w3.org/2000/svg';
  const el = (p, t, a, txt) => { const e = document.createElementNS(SVGN, t); for (const k in a) e.setAttribute(k, a[k]); if (txt != null) e.textContent = txt; p.appendChild(e); return e; };
  const diat = p => { const s = S.spell(p, doc.key); return s.oct * 7 + 'CDEFGAB'.indexOf(s.L); };
  const undiat = d => S.unspell('CDEFGAB'[((d % 7) + 7) % 7], Math.floor(d / 7), doc.key);
  const botD = () => doc.clef === 'bass' ? 18 : 30;
  const width = () => Math.max(360, Math.min(1040, $('#score').clientWidth || 1000));
  const KN = { 0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F#', '-1': 'F', '-2': 'Bb', '-3': 'Eb', '-4': 'Ab', '-5': 'Db' };
  const flagged = v => v === '8' || v === '16' || v === '32' || v === '64';

  function renderStaff() {
    const W = width(), N = S.bars(doc), list = [];
    for (let b = 0; b < N; b++) {
      const tk = S.tokens(doc, b);
      list.push({ b, tk, w: Math.max(80, 24 + tk.reduce((a, k) => a + (k.full ? 50 : 17 + Math.sqrt(k.d) * 3.2 + (k.n && !k.tieIn ? k.n.gr.length * 19 : 0)), 0)) });
    }
    const head = i => 44 + Math.abs(doc.key) * 11 + (i ? 0 : 34), lines = [];
    for (let i = 0; i < list.length;) {
      const av = W - 12 - head(lines.length); let w = 0, j = i;
      while (j < list.length && (j === i || w + list[j].w <= av)) w += list[j++].w;
      const z = Math.min(1.35, Math.max(1, w / av)); lines.push({ z, bars: list.slice(i, j), f: z > 1 ? (z * W - 12 - head(lines.length)) / w : /* 한 마디가 한 줄보다 길면 (중모리·진양조) 욱여넣지 않고 넓게 그려 줄여 보인다 */ j === list.length && lines.length ? Math.min(av / w, 1.35) : av / w }); i = j;
    }
    const host = $('#score');
    if (host.dataset.v !== 'staff') { host.innerHTML = ''; sys = []; host.dataset.v = 'staff'; }
    lines.forEach((ln, i) => {
      // 바뀐 줄만 다시 그린다 (녹음 중 매번 전부 그리면 느려진다)
      const key = JSON.stringify([W, doc.key, doc.clef, doc.meter, i === lines.length - 1, i, ln.f.toFixed(3), ln.bars.map(b => [b.b, b.tk])]);
      if (sys[i] && sys[i].key === key) return;
      let div = sys[i] && sys[i].div; if (!div) { div = document.createElement('div'); div.className = 'sys'; host.appendChild(div); }
      div.innerHTML = ''; div.dataset.i = i;
      sys[i] = Object.assign(drawLine(div, ln, W * ln.z, head(i), i, i === lines.length - 1), { key, div });
    });
    while (sys.length > lines.length) sys.pop().div.remove();
  }

  function drawLine(div, ln, W, head, idx, last) {
    let hi = 0, lo = 99;
    for (const b of ln.bars) for (const k of b.tk) if (k.n) for (const p of [k.n.p, ...k.n.gr]) { const d = diat(p); hi = Math.max(hi, d); lo = Math.min(lo, d); }
    const bd = botD(), hiO = Math.max(0, ...ln.bars.flatMap(b => b.tk.filter(k => k.n && !k.tieIn && k.n.o.some(o => o !== 'toe' && o !== 'chu')).map(k => { const s = S.spell(k.n.p, doc.key); return s.oct * 7 + 'CDEFGAB'.indexOf(s.L) + 1; }))); // 부호 붙은 가장 높은 음: 위에 부호 자리를 비운다 (높은 음에서 물결이 음표 머리에 겹쳤다)
    const top = Math.max(Math.max(0, hi - bd - 11) * 5, hiO ? 18 + Math.max(0, hiO - 1 - bd - 8) * 5 : 0) + (ln.bars.some(b => b.tk.some(k => k.trip)) ? 14 : 0), bot = Math.max(0, bd - 3 - lo) * 5;
    const lyr = ln.bars.some(b => b.tk.some(k => k.n && k.n.w)) ? 20 : 0, H = 112 + top + bot + lyr;
    const r = new VF.Renderer(div, VF.Renderer.Backends.SVG); r.resize(W, H);
    const ctx = r.getContext(), svg = div.querySelector('svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.removeAttribute('height'); svg.removeAttribute('width'); svg.style.width = '100%'; svg.style.height = 'auto';
    const y = top - 8, toks = [], m = M(); let x = 4, prev = null;
    ln.bars.forEach((B, bi) => {
      const w = B.w * ln.f + (bi ? 0 : head), st = new VF.Stave(x, y, w), endBar = bi === ln.bars.length - 1;
      if (!bi) { st.addClef(doc.clef).addKeySignature(KN[doc.key] || 'C'); if (!idx) st.addTimeSignature(m.sig.join('/')); }
      if (last && endBar) st.setEndBarType(VF.Barline.type.END);
      st.setContext(ctx).draw(); if (!bi) st.setNoteStartX(Math.max(st.getNoteStartX(), x + head - 8));
      el(svg, 'text', { x: x + 2, y: st.getYForLine(0) - 7, 'font-size': 10, fill: '#59646a' }, B.b + 1);
      const acc = {}, vn = [], beams = [], tu = {};
      // 마디 안에서 임시표를 기억해 필요한 때만 붙인다
      const mk = (p, o) => {
        const s = S.spell(p, doc.key), nm = s.L + s.oct, cur = nm in acc ? acc[nm] : S.unspell(s.L, 4, doc.key) - S.unspell(s.L, 4, 0);
        Object.assign(o, { keys: [`${s.L.toLowerCase()}/${s.oct}`], clef: doc.clef, auto_stem: true });
        if (cur === s.alt) return null; acc[nm] = s.alt; return { '-2': 'bb', '-1': 'b', 0: 'n', 1: '#', 2: '##' }[s.alt];
      };
      B.tk.forEach((k, i) => {
        let n;
        if (!k.n) n = new VF.StaveNote({ keys: [doc.clef === 'bass' ? 'd/3' : 'b/4'], duration: k.v + 'r', dots: k.dot, clef: doc.clef, align_center: !!k.full });
        else {
          const gr = k.tieIn ? [] : k.n.gr.map(p => { const o = { duration: '8', slash: k.n.gr.length === 1 }, a = mk(p, o), g = new VF.GraceNote(o); if (a) g.addModifier(new VF.Accidental(a), 0); return g; });
          const o = { duration: k.v, dots: k.dot }, a = mk(k.n.p, o); n = new VF.StaveNote(o);
          if (a && !k.tieIn) n.addModifier(new VF.Accidental(a), 0);
          if (gr.length) { const g = new VF.GraceNoteGroup(gr, false); if (gr.length > 1) g.beamNotes(); n.addModifier(g, 0); }
        }
        if (k.dot) VF.Dot.buildAndAttach([n]);
        vn.push(n);
        if (k.n && flagged(k.v)) { const q = B.tk[i - 1]; if (q && q.n && flagged(q.v) && q.beat === k.beat) beams[beams.length - 1].push(n); else beams.push([n]); }
        if (k.trip) (tu[k.beat] = tu[k.beat] || []).push(n);
      });
      const bm = beams.filter(a => a.length > 1).map(a => new VF.Beam(a, true));
      const tp = Object.values(tu).map(a => new VF.Tuplet(a, { num_notes: 3, notes_occupied: 2, bracketed: true, ratioed: false }));
      const v = new VF.Voice({ num_beats: 4, beat_value: 4 }).setMode(VF.Voice.Mode.SOFT); v.addTickables(vn);
      new VF.Formatter().joinVoices([v]).format([v], Math.max(20, st.getNoteEndX() - st.getNoteStartX() - 14 - (B.tk.length > 1 && (k => k.n && /toe|chu/.test(k.n.o))(B.tk[B.tk.length - 1]) ? 26 : 0)));
      { // 꾸밈음·임시표가 앞 음에 겹치면 뒤로 밀고, 끝이 넘치면 거꾸로 당긴다 (VexFlow 는 짧은 음 사이에서 꾸밈음 폭을 못 지킨다)
        let room = 0, free = 0; const C = v.getTickables().map(n => n.getTickContext()), X = C.map(c => c.getX()), end = X[X.length - 1], need = i => 13 + room + (B.tk[i - 1].dot ? 7 : 0) + ((B.tk[i].n && !B.tk[i].tieIn && B.tk[i].n.gr.length) || C[i].getMetrics().modLeftPx > 2 ? C[i].getMetrics().modLeftPx + (B.tk[i].n && !B.tk[i].tieIn && B.tk[i].n.gr.length ? 11 : 3) : 0);
        free = end - X[0]; for (let i = 1; i < X.length; i++) free -= need(i); room = Math.max(0, Math.min(6, free / X.length)); // 남는 자리는 고르게 나눈다
        for (let i = 1; i < X.length; i++) X[i] = Math.max(X[i], X[i - 1] + need(i));
        if (X[X.length - 1] > end) { X[X.length - 1] = end; for (let i = X.length - 1; i > 0; i--) X[i - 1] = Math.min(X[i - 1], X[i] - need(i)); }
        C.forEach((c, i) => c.setX(X[i]));
      }
      v.draw(ctx, st); bm.forEach(b => b.setContext(ctx).draw()); tp.forEach(t => t.setContext(ctx).draw());
      const tie = (a, b) => new VF.StaveTie({ first_note: a, last_note: b, first_indices: [0], last_indices: [0] }).setContext(ctx).draw();
      B.tk.forEach((k, i) => {
        const n = vn[i], T = { t: k.t, d: k.d, id: k.n && k.n.id, x: k.full ? st.getNoteStartX() + 6 : n.getAbsoluteX(), x1: 0, y: k.n ? n.getYs()[0] : st.getYForLine(2), e: svg.querySelector('#vf-' + n.getAttribute('id')), k };
        if (toks.length) toks[toks.length - 1].x1 = T.x; toks.push(T);
        if (k.tieIn) tie(prev && prev.id === k.n.id ? prev.n : null, n);
        if (k.tieOut && endBar && i === B.tk.length - 1) tie(n, null);
        prev = k.n ? { id: k.n.id, n } : null;
      });
      toks[toks.length - 1].x1 = x + w - 6; x += w;
    });
    for (const T of toks) {
      const k = T.k; delete T.k; if (k.n && !k.tieOut) { const z = k.n.o.filter(o => o === 'toe' || o === 'chu').slice(-1); if (z.length) ornMarks(svg, z, T.x + (k.dot ? 7 : 0), 0, 16, T.y); } if (!k.n || k.tieIn) continue; // 흘리기·밀기는 이어진 음의 «끝»에 하나만
      const n = k.n, yy = Math.min(y + 40, T.y) - 22 - (T.y > y + 58 ? 6 : 14);
      if (n.w) el(svg, 'text', { x: T.x + 5, y: H - 6, 'text-anchor': 'middle', 'font-size': 14 }, n.w);
      ornMarks(svg, n.o.filter(o => o !== 'toe' && o !== 'chu'), T.x + (k.dot ? 7 : 0), Math.max(9, yy), Math.min(70, Math.max(16, T.x1 - T.x - 16)), T.y);
    }
    return { svg, toks, W, H, yBot: y + 80 };
  }
  // 부호 모양은 국립중앙도서관 «점자 악보 제작 지침» 표 2-5(굵게 C〰 · 잘게 〰 · 퇴성 · 추성 · 전성)와 국악체험촌 기보법 표(굵게→잘게)를 따랐다. «늦은 요성»은 곧은 줄 뒤에 물결을 붙인 우리 조합
  function yoPath(o, w, k, P) { // P(가로, 세로) → 좌표. 정간보는 세로로 돌려 그린다
    const kd = yoOf(o), big = kd === 'yd' || o.includes('yb'); let u = 0, d = ''; const f = (a, b) => P(a * k, b * k).map(x => x.toFixed(1)).join(' '); w /= k;
    if (big) { d = `M${f(5.5, -4.5)}Q${f(0, -6)} ${f(0, -1)}Q${f(0, 4)} ${f(6, 1)}`; u = 6; } else d = `M${f(0, 0)}`;
    if (kd === 'yl') { const z = Math.max(8, w * 0.4); d += (u ? '' : '') + `L${f(u + z, u ? 1 : 0)}`; u += z; }
    const p = big ? 9 : 6.5, N = Math.max(big ? 2 : 3, Math.round((w - u) / p)); for (let i = 0; i < N * 2; i++) { const a = kd === 'yd' ? 7.5 - 5.5 * i / (N * 2 - 1) : big ? 7 : 4, y0 = u && big ? 1 - Math.min(1, i / 2) : 0; d += `Q${f(u + p / 4, (i % 2 ? a : -a) + y0)} ${f(u + p / 2, 0)}`; u += p / 2; }
    return d;
  }
  const jeonPath = (x, y, k) => `M${x - 4.5 * k} ${y - 5 * k}L${x + 4.5 * k} ${y - 6 * k}M${x + 0.8 * k} ${y - 9 * k}Q${x} ${y - 4 * k} ${x - 2.6 * k} ${y}Q${x + 5 * k} ${y - 4.5 * k} ${x + 4.6 * k} ${y - 0.2 * k}Q${x + 4 * k} ${y + 4 * k} ${x - 2 * k} ${y + 3.6 * k}`;
  function ornMarks(svg, o, x, y, w, ny) {
    const a = { fill: 'none', stroke: '#15191b', 'stroke-width': 1.5, 'stroke-linecap': 'round' }, path = d => el(svg, 'path', Object.assign({ d }, a));
    if (o.includes('yo')) path(yoPath(o, w, 1, (a, b) => [x + a, y + b]));
    if (o.includes('toe')) path(`M${x + 14} ${ny}q8 1 11 12`);
    if (o.includes('chu')) path(`M${x + 14} ${ny}q8 -1 11 -12`);
    if (o.includes('jeon')) path(jeonPath(x + 5, y - (o.includes('yo') ? 12 : 1), 0.9));
    if (o.includes('kk')) el(svg, 'text', { x: x + (o.includes('jeon') ? 18 : 5), y: y - (o.includes('yo') ? 8 : 0), 'text-anchor': 'middle', 'font-size': 11 }, '꺾');
  }

  // ───────── 정간보: 한 줄 = 한 장단, 오른쪽 → 왼쪽. 정간 안은 위→아래 소박, 그 안은 왼→오
  function renderJG() {
    const host = $('#score'); host.innerHTML = ''; host.dataset.v = 'jg'; sys = [];
    const W = width(), m = M(), L = S.barLen(m), N = S.bars(doc), cw = 70, gap = 12, ch = m.unit === S.C ? 72 : 60, per = Math.max(1, Math.floor((W - 8) / (cw + gap)));
    for (let s = 0; s < N; s += per) {
      const n = Math.min(per, N - s), H = m.beats.length * ch + 34, div = document.createElement('div');
      div.className = 'sys'; div.dataset.i = sys.length; host.appendChild(div);
      const svg = el(div, 'svg', { viewBox: `0 0 ${W} ${H}` }), toks = [];
      for (let c = 0; c < n; c++) {
        const b = s + c, x = W - 4 - (c + 1) * (cw + gap) + gap; let t = b * L;
        el(svg, 'text', { x: x + cw / 2, y: 14, 'text-anchor': 'middle', 'font-size': 11, fill: '#59646a' }, b + 1);
        m.beats.forEach((d, i) => {
          cell(svg, toks, x, 20 + i * ch, cw, ch, t, d); t += d;
          if (i && i % m.group === 0) el(svg, 'line', { x1: x, x2: x + cw, y1: 20 + i * ch, y2: 20 + i * ch, stroke: '#15191b', 'stroke-width': 2.6 });
        });
        el(svg, 'rect', { x, y: 20, width: cw, height: m.beats.length * ch, fill: 'none', stroke: '#15191b', 'stroke-width': 2 });
      }
      sys.push({ div, svg, toks, jg: true, W, H });
    }
  }
  function cell(svg, toks, x, y, w, h, t, d) {
    const ns = doc.notes.filter(n => n.t < t + d && n.t + n.d > t), cuts = [];
    for (const n of ns) for (const q of [n.t - t, n.t + n.d - t]) if (q > 0 && q < d) cuts.push(q);
    const trip = d === S.Q && cuts.some(q => q % 3), rows = !cuts.length ? 1 : d === S.C || trip ? 3 : 2, rd = d / rows;
    for (let r = 0; r < rows; r++) {
      const ic = cuts.map(q => q - r * rd).filter(q => q > 0 && q < rd);
      const cols = !ic.length ? 1 : ic.every(q => q % (rd / 2) === 0) ? 2 : 4, cd = rd / cols;
      for (let c = 0; c < cols; c++) {
        const a = t + r * rd + c * cd, X = x + w * c / cols, Y = y + h * r / rows, bw = w / cols, bh = h / rows;
        const n = ns.find(n => n.t < a + cd && n.t + n.d > a), cx = X + bw / 2, cy = Y + bh / 2;
        const bg = el(svg, 'rect', { x: X, y: Y, width: bw, height: bh, fill: 'transparent', class: 'ov' });
        toks.push({ t: a, d: cd, id: n && n.id, x: X, x1: X + bw, y: Y, h: bh, e: bg, jg: true });
        if (n && n.t >= a) glyph(svg, n, cx, cy, Math.min(30, bh * 0.72, bw * 0.62));
        else if (n) el(svg, 'line', { x1: cx - 6, x2: cx + 6, y1: cy, y2: cy, stroke: '#59646a', 'stroke-width': 1.3 });
        else if (doc.notes.length && (a === t || ns.some(q => q.t + q.d === a))) el(svg, 'path', { d: `M${cx - 5} ${cy + 4}L${cx} ${cy - 5}L${cx + 5} ${cy + 4}Z`, fill: 'none', stroke: '#59646a', 'stroke-width': 1.2 });
      }
    }
    el(svg, 'line', { x1: x, x2: x + w, y1: y + h, y2: y + h, stroke: '#15191b', 'stroke-width': 1 });
  }
  function yulText(svg, p, cx, cy, fs) {
    const u = S.yul(p, doc.hw), k = Math.abs(u.oct);
    if (yl === 'k') {
      el(svg, 'text', { x: cx, y: cy + fs * 0.35, 'text-anchor': 'middle', 'font-size': fs * 0.92, 'font-weight': 600 }, u.k);
      for (let i = 0; i < k; i++) el(svg, 'circle', { cx: cx + (i - (k - 1) / 2) * 5, cy: u.oct > 0 ? cy - fs * 0.52 : cy + fs * 0.56, r: 1.5 });
      return;
    }
    // 청성=氵, 배성=亻, 배탁성(두 옥타브 아래)=彳, 중청성=氵 두 번. 글꼴에 없는 글자가 있어서 변을 직접 붙인다.
    const low2 = u.oct < -1, o = low2 ? 1 : Math.min(2, k), F = '"AppleMyungjo","Nanum Myeongjo","Noto Serif KR",serif', x0 = cx - fs / 2, yb = cy + fs * 0.36, g = el(svg, 'g', {});
    for (let i = 0; i < o; i++) el(g, 'text', { transform: `translate(${x0 + i * fs * 0.3},${yb}) scale(${o > 1 ? 0.8 : 0.95},1)`, 'font-size': fs, 'font-family': F }, u.oct > 0 ? '氵' : low2 ? '彳' : '亻');
    el(g, 'text', { transform: `translate(${x0 + o * fs * 0.3},${yb}) scale(${1 - o * 0.27},1)`, 'font-size': fs, 'font-family': F }, u.h);
  }
  function glyph(svg, n, cx, cy, fs) {
    const g = n.gr.length, x = cx + fs * 0.62, a = { fill: 'none', stroke: '#c0281c', 'stroke-width': 1.4, 'stroke-linecap': 'round' }, path = d => el(svg, 'path', Object.assign({ d }, a));
    n.gr.forEach((p, i) => yulText(svg, p, cx - fs * 0.35 - (g - i) * fs * 0.42, cy - fs * 0.32, fs * 0.42));
    yulText(svg, n.p, cx + (g ? fs * 0.12 : 0), cy, fs);
    if (n.o.includes('yo')) { const big = n.o.includes('yb') || n.o.includes('yd'), L = Math.min(20, fs * 1.05); path(yoPath(n.o, L, big ? 0.72 : 0.85, (a, b) => [x + (big ? 4 : 1) + b, cy - L / 2 + a])); }
    if (n.o.includes('toe')) path(`M${x} ${cy - 4}q6 2 6 11`);
    if (n.o.includes('chu')) path(`M${x} ${cy + 6}q6 -2 6 -11`);
    if (n.o.includes('jeon')) path(jeonPath(x + 3, cy + fs * 0.42, 0.7)); if (n.o.includes('kk')) el(svg, 'text', { x: x - 1, y: cy + fs * 0.5, 'font-size': 9, fill: '#c0281c' }, '꺾');
  }

  function render() {
    if (!doc.notes.length && !R && !input) {
      $('#score').innerHTML = '<div class="empty"><b>아직 받아적은 가락이 없어</b><ol><li>악기 고르기</li><li>장단과 빠르기 맞추기</li><li>«시작»을 누르면 메트로놈이 켜져. 연주한 첫 소리가 1박이 돼</li></ol><p>직접 적으려면 «음표 넣기»를 눌러.</p>' + INSTS + '</div>';
      $('#score').dataset.v = ''; sys = [];
    } else view === 'jg' ? renderJG() : renderStaff();
    legend(); marks(); drawCurve();
  }
  const ornIcon = k => { const v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); v.setAttribute('viewBox', '0 0 34 20'); v.setAttribute('class', 'oi'); const o = YO.some(y => y[0] === k) ? ['yo', k] : [k]; ornMarks(v, o, k === 'toe' || k === 'chu' ? -8 : k === 'jeon' || k === 'kk' ? 11 : 2, k === 'jeon' || k === 'kk' ? 13 : 10, 30, k === 'chu' ? 16 : 5); return v.outerHTML; };
  // 이 악보에 쓴 부호만 풀이해 준다 (인쇄에도 나간다)
  function legend() {
    const u = new Set(); if (sys.length) for (const n of doc.notes) { if (yoOf(n.o)) u.add(yoOf(n.o)); n.o.forEach(k => YO.some(y => y[0] === k) || u.add(k)); }
    $('#lg').innerHTML = ORN.filter(z => u.has(z[0])).map(([k, t, s]) => `<span>${ornIcon(k)}${s}</span>`).join('');
  }
  const one1 = () => sel.size === 1 ? doc.notes.find(n => sel.has(n.id)) : null;
  function marks() {
    for (const s of sys) { for (const t of s.toks) if (t.e) t.e.classList.toggle(t.jg ? 'jsel' : 'sel', !!t.id && sel.has(t.id)); s.svg.querySelectorAll('.car').forEach(e => e.remove()); }
    if (!R && !P && (input || !sel.size) && sys.length) bar('car', caret, input ? '#0a6a5c' : '#9aa5a9');
    const one = one1(), b = $('#selBox'), cur = one ? one.d : dur;
    $$('#tools [data-a],#orns button').forEach(x => x.disabled = !sel.size);
    $$('#durs [data-d]').forEach(x => x.classList.toggle('on', +x.dataset.d === baseOf(cur)));
    $('#dot').classList.toggle('on', isDot(cur)); $('#trp').classList.toggle('on', isTrip(cur));
    $$('#orns [data-o]').forEach(x => x.classList.toggle('on', !!one && (YO.some(y => y[0] === x.dataset.o) ? yoOf(one.o) === x.dataset.o : one.o.includes(x.dataset.o))));
    if (one) {
      const u = S.yul(one.p, doc.hw), nm = u.oct > 0 ? ['', '청', '중청'][Math.min(2, u.oct)] : ['', '배', '배탁'][Math.min(2, -u.oct)];
      b.innerHTML = `<span class="big">${u.h}</span> ${nm}${YN[u.i]} · ${NN[S.pc(one.p)]}${Math.floor(one.p / 12) - 1}<input id="gu" placeholder="구음·가사" aria-label="구음·가사">`;
      const g = $('#gu'); g.value = one.w;
      g.onchange = () => edit(() => { const n = doc.notes.find(n => n.id === one.id); if (n) n.w = g.value.trim(); });
      g.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { g.blur(); step(1); setTimeout(() => $('#gu') && $('#gu').focus()); } };
    } else b.innerHTML = `<p class="dim">${sel.size ? sel.size + '개 골랐어' : '악보의 음을 누르면 고칠 수 있어'}</p>`;
    $('#inp').classList.toggle('on', input); document.body.classList.toggle('input', input);
    $('#undo').disabled = !undo.length; $('#redo').disabled = !redo.length; $('#hwSel').disabled = !one; $('#re').disabled = !rec;
  }
  function where(t) { for (const s of sys) for (const k of s.toks) if (t >= k.t && t < k.t + k.d) return { s, k, x: k.x + (k.x1 - k.x) * (t - k.t) / k.d }; return null; }
  function bar(cls, t, col) {
    const w = where(t); if (!w) return;
    if (w.s.jg) return el(w.s.svg, 'rect', { x: w.k.x + 1, y: w.k.y + 1, width: w.k.x1 - w.k.x - 2, height: w.k.h - 2, fill: col, 'fill-opacity': 0.18, stroke: col, class: cls + ' ov' });
    const x = w.x - (cls === 'car' ? 5 : 0); el(w.s.svg, 'line', { x1: x, x2: x, y1: w.s.yBot - 58, y2: w.s.yBot + 18, stroke: col, 'stroke-width': 2, class: cls + ' ov' });
  }
  function scrollTo(t) {
    const w = where(t); if (!w) return; const r = w.s.div.getBoundingClientRect(), h = $('#scroll').getBoundingClientRect();
    if (r.top < h.top || r.bottom > h.bottom) $('#scroll').scrollBy({ top: r.top - h.top - (h.height - Math.min(r.height, h.height)) / 2, behavior: R || P ? 'auto' : 'smooth' });
  }

  // ───────── 고치기
  const isTrip = d => [8, 16, 32].includes(d), isDot = d => [9, 18, 36, 72, 144].includes(d), baseOf = d => isTrip(d) ? d * 1.5 : isDot(d) ? d / 1.5 : d;
  const stepT = n => isTrip(n.d) || n.t % 3 ? 8 : doc.grid === '32' ? 3 : doc.grid === '8' ? 12 : 6;
  const picked = () => doc.notes.filter(n => sel.has(n.id));
  const barAt = () => { const L = S.barLen(M()); return [Math.floor(caret / L) * L, L]; };
  function select(id, add) {
    if (!add) sel.clear(); if (add && sel.has(id)) sel.delete(id); else sel.add(id);
    const n = doc.notes.find(n => n.id === id); if (n) caret = n.t; marks(); drawCurve();
  }
  function step(d, ext) {
    const p = picked();
    if (p.length) { const n = doc.notes[doc.notes.indexOf(d > 0 ? p[p.length - 1] : p[0]) + d]; if (n) { if (!ext) sel.clear(); sel.add(n.id); caret = n.t; hear(n.p); } }
    else { const f = sys.flatMap(s => s.toks), k = f[f.findIndex(k => caret >= k.t && caret < k.t + k.d) + d]; if (k) { caret = k.t; if (k.id && !input) sel.add(k.id); } }
    marks(); drawCurve(); scrollTo(caret);
  }
  function setDur(d) {
    dur = d; if (!sel.size || input) return marks();
    // 늘어난 앞 음과 겹치는 뒤 음은 그만큼 민다 (옛 자리에 다시 놓으면 방금 늘린 앞 음이 도로 잘렸다)
    edit(() => { const p = picked(); let e = 0; doc.notes = doc.notes.filter(n => !sel.has(n.id)); for (const n of p) { n.t = Math.max(n.t, e); n.d = d; e = n.t + d; S.place(doc, n); } sel = new Set(picked().map(n => n.id)); });
  }
  function addNote(p) {
    edit(() => {
      S.place(doc, { id: S.id(), t: caret, d: dur, p, o: [], gr: [], w: '' }); sel.clear(); caret += dur;
      const L = S.barLen(M()); if (caret >= S.bars(doc) * L) doc.bars = Math.ceil((caret + 1) / L);
    });
    hear(p); scrollTo(caret);
  }
  const closest = (f, ref) => { let b = f(0); for (let o = 1; o < 9; o++) if (Math.abs(f(o) - ref) < Math.abs(b - ref)) b = f(o); return b; };
  // f(옥타브)=음높이. 고른 음이 있으면 바꾸고, 넣기 모드면 앞 음에서 가까운 옥타브로 넣는다
  function setPitch(f) {
    const n = one1();
    if (input) { const pr = doc.notes.filter(n => n.t < caret).pop(); return addNote(closest(f, pr ? pr.p : doc.clef === 'bass' ? 51 : 67)); }
    if (!n) return toast('고칠 음을 먼저 누르거나 «음표 넣기»를 켜');
    const b = closest(f, n.p); edit(() => { doc.notes.find(q => q.id === n.id).p = b; }); hear(b);
  }
  // 음 n 을 t 에서 자르고 뒷부분을 돌려준다. 실제 연주(s)도 나눠 가진다
  function back(n, t) { const [a, b] = Perf.split(n.s, t - n.t), z = { id: S.id(), t, d: n.t + n.d - t, p: n.p, o: [], gr: [], w: '' }; if (n.s) n.s = a; if (b) z.s = b; n.d = t - n.t; return z; }
  function cut(t) {
    const add = []; for (const n of doc.notes) if (n.t < t && n.t + n.d > t) { add.push(back(n, t)); }
    doc.notes = doc.notes.concat(add).sort((a, b) => a.t - b.t);
  }
  function trans(k) {
    if (!sel.size) return;
    edit(() => { const p = picked(); if (p.some(n => n.p + k < 24 || n.p + k > 108)) return; for (const n of p) { n.p += k; n.gr = n.gr.map(g => g + k); } });
    const n = one1(); if (n) hear(n.p);
  }
  function move(d) {
    if (!sel.size) return;
    edit(() => { const p = picked(), s = stepT(p[0]) * d; if (p[0].t + s < 0) return; doc.notes = doc.notes.filter(n => !sel.has(n.id)); for (const n of p) n.t += s; for (const n of p) S.place(doc, n); caret = p[0].t; });
  }
  // 첫 박이 틀렸을 때 악보 전체를 밀기 (못갖춘마디로 시작한 가락)
  function shift(d) {
    if (!doc.notes.length) return;
    edit(() => { const m = M(); let s = d * (m.unit === S.C ? 12 : doc.grid === '32' ? 3 : 6); if (doc.notes[0].t + s < 0) s += S.barLen(m); for (const n of doc.notes) n.t += s; doc.origin -= s * S.spt(m, doc.bpm); if (doc.pf) doc.pf = Object.assign({}, doc.pf, { k: doc.pf.k + s }); });
  }
  const act = {
    up: () => trans(1), dn: () => trans(-1), l: () => move(-1), r: () => move(1), allL: () => shift(-1), allR: () => shift(1),
    del() { if (sel.size) edit(() => { caret = picked()[0].t; doc.notes = doc.notes.filter(n => !sel.has(n.id)); sel.clear(); }); },
    split() {
      const half = n => { let h = n.d === 36 ? 12 : n.d === 18 ? 12 : n.d === 9 ? 6 : n.d / 2; if (h % 1) h = Math.floor(h / 3) * 3; return h >= 3 ? h : 0; }, p = picked(); // 반이 안 떨어지는 길이(15틱 등)는 32분 칸에서 나눈다
      if (!p.length) return; if (!p.some(half)) return toast('더 나눌 수 없게 짧은 음이야'); edit(() => { for (const n of picked()) { const h = half(n); if (h) cut1(n, n.t + h); } });
    },
    join: () => edit(() => {
      const p = picked(); if (p.length === 1) { const n = doc.notes[doc.notes.indexOf(p[0]) + 1]; if (n) p.push(n); } if (p.length < 2) return;
      const a = p[0], z = p[p.length - 1], e = z.t + z.d; for (const n of p.slice(1)) { const s = Perf.join(a, n); if (s === a.s) break; a.s = s; } a.d = e - a.t; doc.notes = doc.notes.filter(n => n === a || n.t < a.t || n.t >= e); sel = new Set([a.id]);
    }),
    barAdd: () => edit(() => { const [b, L] = barAt(); doc.bars = S.bars(doc) + 1; cut(b); for (const n of doc.notes) if (n.t >= b) n.t += L; }),
    barDel: () => edit(() => {
      const [b, L] = barAt(); cut(b); cut(b + L); doc.bars = Math.max(1, S.bars(doc) - 1); doc.notes = doc.notes.filter(n => n.t < b || n.t >= b + L);
      for (const n of doc.notes) if (n.t >= b) n.t -= L; caret = Math.min(caret, (doc.bars - 1) * L); sel.clear();
    }),
  };
  function cut1(n, t) { doc.notes.splice(doc.notes.indexOf(n) + 1, 0, back(n, t)); }
  function setMode(v) { input = v; if (v) { sel.clear(); caret = Math.min(caret, S.bars(doc) * S.barLen(M()) - 1); } render(); }

  let drag = null, clip = null;
  $('#score').addEventListener('pointerdown', e => {
    const dv = e.target.closest('.sys'); if (!dv || R) return; if (document.activeElement) document.activeElement.blur();
    const s = sys[+dv.dataset.i], pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(s.svg.getScreenCTM().inverse()); let hit;
    if (s.jg) hit = s.toks.find(k => pt.x >= k.x && pt.x < k.x1 && pt.y >= k.y && pt.y < k.y + k.h);
    else {
      hit = s.toks.filter(k => pt.x > k.x - 14 && pt.x < k.x + 24).sort((a, b) => Math.abs(a.x + 5 - pt.x) - Math.abs(b.x + 5 - pt.x))[0];
      if (hit && input && (!hit.id || Math.abs(hit.y - pt.y) >= 9)) hit = null; // 넣기 모드에서는 음표 머리를 정확히 눌렀을 때만 고르기
    }
    if (P) { if (hit) { const w = P.what; stopPlay(); sel.clear(); caret = hit.t; startPlay(w); } return; }
    if (hit && hit.id && !(input && s.jg)) {
      const n = doc.notes.find(n => n.id === hit.id);
      if (e.shiftKey && sel.size) { const a = doc.notes.findIndex(n => sel.has(n.id)), b = doc.notes.indexOf(n); for (let i = Math.min(a, b); i <= Math.max(a, b); i++) sel.add(doc.notes[i].id); return marks(); }
      select(n.id, e.metaKey || e.ctrlKey); hear(n.p);
      if (!s.jg && !input) drag = { y: e.clientY, n: n.id, p: n.p, d: diat(n.p), k: s.svg.getBoundingClientRect().height / s.H, b: snap(), moved: false };
      return;
    }
    sel.clear();
    if (s.jg) { if (hit) caret = hit.t; return marks(); }
    const k = s.toks.filter(k => k.x - 10 <= pt.x).pop() || s.toks[0]; let t = k.t;
    if (k.d > 6) { const g = k.d % 3 ? 8 : Math.min(12, k.d); t += Math.min(k.d - g, Math.max(0, Math.floor((pt.x - k.x + 4) / Math.max(1, k.x1 - k.x) * k.d / g) * g)); }
    caret = t; if (input) addNote(undiat(botD() + Math.round((s.yBot - pt.y) / 5))); else marks();
  });
  addEventListener('pointermove', e => {
    if (!drag) return; const st = Math.round((drag.y - e.clientY) / (5 * drag.k)), p = st ? undiat(drag.d + st) : drag.p, n = doc.notes.find(n => n.id === drag.n);
    if (!n || n.p === p || p < 24 || p > 108) return;
    if (!drag.moved) { undo.push(drag.b); redo = []; drag.moved = true; } n.p = p; hear(p); render();
  });
  addEventListener('pointerup', () => { if (drag && drag.moved) save(); drag = null; });

  const curD = () => { const n = one1(); return n && !input ? n.d : dur; };
  const dotT = () => { const d = curD(), b = baseOf(d); setDur(isDot(d) || b < 6 ? b : b * 1.5); };
  const tripT = () => { const d = curD(), b = baseOf(d), p = picked(), t = p.length && !input ? p[0].t : caret; if (S.beatAt(M(), t).d === S.C) return toast('3분박 박은 이미 셋으로 나뉘어서 셋잇단이 필요 없어'); setDur(isTrip(d) ? b : [12, 24, 48].includes(b) ? b * 2 / 3 : d); };
  addEventListener('keydown', e => {
    const a = document.activeElement; if ($('#dlg').open) return;
    if (a && /INPUT|SELECT/.test(a.tagName) && a.type !== 'checkbox' && a.type !== 'range') { if (e.key === 'Escape') a.blur(); return; }
    const c = e.code, mod = e.metaKey || e.ctrlKey; let ok = true; // 한글 자판에서는 e.key 가 ㅁㄴㅇ 이라 e.code 로 받는다
    if (R) { if (c === 'Space' || c === 'Escape' || c === 'Enter') { e.preventDefault(); stopRec(); } return; }
    if (mod && c === 'KeyZ') e.shiftKey ? hist(redo, undo) : hist(undo, redo);
    else if (mod && c === 'KeyA') { sel = new Set(doc.notes.map(n => n.id)); marks(); drawCurve(); }
    else if (mod && c === 'KeyC') { const p = picked(); if (p.length) { clip = p.map(n => Object.assign(clone(n), { t: n.t - p[0].t })); clip.rec = rec; clip.pf = doc.pf; toast(p.length + '개 복사했어'); } }
    else if (mod && c === 'KeyV') { if (clip) edit(() => { const f = clip.pf, h = doc.pf, own = clip.rec === rec && f && h && f.o === h.o && f.u === h.u, q = clip.map(n => { const z = Object.assign(clone(n), { id: S.id(), t: n.t + caret }); if (!own) delete z.s; return z; }); /* 다른 녹음·다시 받아적은 악보에 붙이면 옛 연주 구간은 엉뚱한 소리를 가리킨다 → 버린다 */ q.forEach(n => S.place(doc, n)); sel = new Set(q.map(n => n.id)); }); }
    else if (mod && c === 'ArrowUp') trans(12); else if (mod && c === 'ArrowDown') trans(-12);
    else if (mod) ok = false;
    else if (c === 'Space') P ? stopPlay() : startPlay();
    else if (c === 'ArrowUp') trans(1); else if (c === 'ArrowDown') trans(-1);
    else if (c === 'ArrowLeft') e.altKey ? move(-1) : step(-1, e.shiftKey); else if (c === 'ArrowRight') e.altKey ? move(1) : step(1, e.shiftKey);
    else if (c === 'KeyN') setMode(!input);
    else if (c === 'Escape') { if (P) stopPlay(); else if (input) setMode(false); else { sel.clear(); marks(); drawCurve(); } }
    else if (c === 'Backspace' || c === 'Delete') { const n = input && !sel.size && doc.notes.filter(n => n.t < caret).pop(); if (n) edit(() => { doc.notes = doc.notes.filter(q => q !== n); caret = n.t; }); else act.del(); }
    else if (c === 'KeyX') act.split(); else if (c === 'KeyJ') act.join();
    else if (/^Digit[2-7]$/.test(c)) setDur({ 2: 3, 3: 6, 4: 12, 5: 24, 6: 48, 7: 96 }[c[5]]); else if (c === 'Period') dotT(); else if (c === 'KeyT') tripT();
    else if (c === 'Digit0' && input) { edit(() => { S.place(doc, { id: '_', t: caret, d: dur }); doc.notes = doc.notes.filter(n => n.id !== '_'); caret += dur; const L = S.barLen(M()); if (caret >= S.bars(doc) * L) doc.bars = Math.ceil((caret + 1) / L); }); marks(); }
    else if (/^Key[A-G]$/.test(c) && (input || one1())) setPitch(o => S.unspell(c[3], o, doc.key));
    else ok = false;
    if (ok) e.preventDefault();
  });

  // ───────── 소리 내기
  let ac = null, orgUrl = null, orgEl = null, hg; const ks = {};
  const AC = () => { if (!ac) ac = new AudioContext({ latencyHint: 'interactive' }); if (ac.state === 'suspended') ac.resume(); return ac; };
  const hz = p => 440 * Math.pow(2, (p - 69) / 12);
  // 뜯는 줄 소리 (카플러스-스트롱). 필터가 반 샘플을 늦추므로 0.5 를 빼서 음정을 맞춘다
  function pluckBuf(p) {
    if (ks[p]) return ks[p]; const sr = ac.sampleRate, b = ac.createBuffer(1, sr * 2.6 | 0, sr), o = b.getChannelData(0), per = sr / hz(p) - 0.5, N = Math.floor(per), fr = per - N;
    let sd = 7, pv = 0, z = 0, y1 = 0, x1 = 0; const ap = (1 - fr) / (1 + fr), g = Math.pow(0.001, 1 / (hz(p) * (p < 55 ? 3 : 2.2)));
    for (let i = 0; i < o.length; i++) {
      let ex = 0; if (i < N) { sd = (sd * 16807) % 2147483647; pv = 0.5 * pv + 0.5 * (sd / 1073741823 - 1); ex = pv; }
      const d = i >= N ? o[i - N] : 0, lp = 0.5 * (d + z) * g; z = d; const y = ap * lp + x1 - ap * y1; x1 = lp; y1 = y; o[i] = ex + y;
    }
    return ks[p] = b;
  }
  // 서양악기로 듣기: 받아적은 음이 맞는지 다른 악기로 쳐서 확인. 짝은 산조 50악구로 배음 모양·세기·선율 닮음을 재서 골랐다(tests/gate/west_check.py).
  // 소금·단소·산조대금·태평소·소리는 같은 갈래라 따라 붙인 것이고 재지 않았다.
  const WN = {recorder: [60, 63, 66, 69, 72, 75, 78, 81, 84, 87, 90, 93, 96], soprano_sax: [56, 59, 62, 65, 68, 71, 74, 77, 80, 83, 86], viola: [48, 51, 54, 57, 60, 63, 66, 69, 72, 75, 78, 81, 84, 87], /* 하프 33~48번 표본은 배음이 기음보다 최대 23dB 커서 옥타브 위로 들린다 → 51번을 낮춰 쓴다 */ orchestral_harp: [51, 54, 57, 60, 63, 66, 69, 72, 75, 78, 81, 84, 87]};
  const WI = { recorder: '리코더', soprano_sax: '소프라노 색소폰', viola: '비올라', orchestral_harp: '하프', piano: '피아노' };
  const WEST = { piri: 'soprano_sax', taepyeongso: 'soprano_sax', haegeum: 'viola', ajaeng: 'viola', gayageum: 'orchestral_harp', geomungo: 'orchestral_harp', voice: 'viola' };
  const westOf = id => WEST[id] || (inst(id).kind === 'pluck' ? 'orchestral_harp' : 'recorder');
  let tim = 'syn'; const SB = {}, tName = () => tim === 'west' ? westOf(doc.inst) : tim;
  async function loadTim(n) {
    if (SB[n]) return; AC(); const f = [], o = {};
    if (n === 'piano') for (let k = 1; k < 8; k++) ['C', 'Ds', 'Fs', 'A'].forEach((x, i) => f.push([12 * (k + 1) + i * 3, `piano/${x}${k}`])); else WN[n].forEach(p => f.push([p, `west/${n}/${p}`]));
    const ring = n === 'piano' || n === 'orchestral_harp';
    await Promise.all(f.map(async ([p, u]) => {
      const r = await fetch(`vendor/${u}.mp3`); if (!r.ok) throw new Error(u); const b = await ac.decodeAudioData(await r.arrayBuffer()), sr = b.sampleRate;
      let mx = 0; for (let c = 0; c < b.numberOfChannels; c++) for (const v of b.getChannelData(c)) mx = Math.max(mx, Math.abs(v));
      const x = b.getChannelData(0); let k = 0; while (k < x.length && Math.abs(x[k]) < mx * 0.02) k++; // mp3 앞 무음
      let e = 0; const h = Math.min(sr / 2, x.length - k) | 0; for (let i = 0; i < h; i++) e += x[k + i] * x[k + i]; const z = { b, off: k / sr, g: 0.12 / Math.max(1e-4, Math.sqrt(e / h)) }; z.on = z.off;
      if (!ring) { const w = sr * 0.01 | 0, th = 0.5 * Math.sqrt(e / h); for (let i = k; i < k + sr * 0.3; i += w) { let q = 0; for (let j = 0; j < w; j++) q += x[i + j] * x[i + j]; if (Math.sqrt(q / w) >= th) { z.on = i / sr; break; } } } // 활·관 표본은 서서히 커져서 앞부터 틀면 60ms 늦게 들린다 → 충분히 커진 자리에서 시작
      if (!ring) { // 긴 음: 0.6~1.7초를 부드럽게 이어 돌린다
        const A = k + 0.6 * sr | 0, B = k + 1.7 * sr | 0, F = 0.2 * sr | 0; for (let c = 0; c < b.numberOfChannels; c++) { const y = b.getChannelData(c); for (let i = 0; i < F; i++) { const w = i / F; y[B - F + i] = y[B - F + i] * Math.sqrt(1 - w) + y[A - F + i] * Math.sqrt(w); } } z.loop = [A / sr, B / sr];
      }
      o[p] = z;
    })); SB[n] = Object.assign(o, { ring });
  }
  function voice(out, p, t, d, o, kind, cents) {
    const g = ac.createGain(), c0 = cents || 0; g.connect(out); let src, base = c0, rel = 0.15; const B = tim !== 'syn' && SB[tName()];
    if (B) {
      const r = Object.keys(B).filter(k => k > 0).reduce((a, b) => Math.abs(b - p) < Math.abs(a - p) ? b : a), z = B[r]; base = c0 + (p - r) * 100; src = ac.createBufferSource(); src.buffer = z.b; src.connect(g);
      // 뜯는 악기는 줄이 울리던 대로 둔다 — 음 길이에서 끊었더니 뚝뚝 끊겨 들렸다. 산조 가야금·거문고는 초당 15~19dB 씩 줄어든다
      rel = B.ring ? 2.6 : 0.22; g.gain.setValueAtTime(B.ring ? z.g : 0, t); if (!B.ring) g.gain.linearRampToValueAtTime(z.g, t + Math.min(0.03, d / 3)); const e0 = B.ring ? t + d + 1.8 : t + d; g.gain.setValueAtTime(z.g, e0); g.gain.setTargetAtTime(0, e0, B.ring ? 0.2 : Math.min(0.055, d * 0.15)); // 여음에 감쇠를 더 걸면 실제보다 빨리 죽는다
      if (z.loop) { src.loop = true; [src.loopStart, src.loopEnd] = z.loop; } src.start(t, z.on);
    } else if (kind === 'pluck') { src = ac.createBufferSource(); src.buffer = pluckBuf(p); g.gain.setValueAtTime(0.9, t); g.gain.setValueAtTime(0.9, t + d); g.gain.exponentialRampToValueAtTime(0.001, t + d + 0.12); src.connect(g); }
    else {
      src = ac.createOscillator(); src.type = kind === 'wind' ? 'triangle' : 'sawtooth'; src.frequency.value = hz(p);
      const f = ac.createBiquadFilter(), v = kind === 'wind' ? 0.34 : 0.16; f.type = 'lowpass'; f.frequency.value = kind === 'wind' ? Math.min(9000, hz(p) * 5) : kind === 'voice' ? 1100 : 2300; src.connect(f); f.connect(g);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + Math.min(0.025, d / 3)); g.gain.setValueAtTime(v, t + d * 0.9); g.gain.linearRampToValueAtTime(0, t + d);
    }
    const det = src.detune; det.value = base; const e = o.includes('toe') ? -200 : o.includes('chu') ? 200 : 0;
    if (e) { det.setValueAtTime(base, t + d * 0.65); det.linearRampToValueAtTime(base + e, t + d); }
    if (o.includes('yo')) { const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 4.2; const z = yoOf(o), A = z === 'yd' || o.includes('yb') ? 90 : 30, t0 = z === 'yl' ? t + d * 0.4 : t; /* 깊은 농현 폭 1.8반음·얕은 농현 0.6반음, 초당 4.2번 = 국악원 단음 실측 */ lg.gain.setValueAtTime(0, t); lg.gain.setValueAtTime(0, t0); lg.gain.linearRampToValueAtTime(A, t0 + Math.min(0.2, d / 4)); if (z === 'yd') lg.gain.linearRampToValueAtTime(25, t + d); l.connect(lg); lg.connect(det); l.start(t); l.stop(t + d + 0.1); }
    if (!B) src.start(t); src.stop(t + d + rel);
  }
  function hear(p) { if (R || P) return; AC(); if (hg) hg.disconnect(); hg = ac.createGain(); hg.gain.value = 0.8; hg.connect(ac.destination); voice(hg, p, ac.currentTime + 0.01, 0.35, [], inst(doc.inst).kind); }
  // 클릭은 5.2/7kHz 짧은 소리 — 악기 분석 대역(3.2kHz 아래)과 겹치지 않아 마이크에 새어도 음표가 안 된다
  const curveOf = a => Float32Array.from({ length: 33 }, (_, i) => Math.pow(Math.sin(Math.PI * i / 32), 2) * a), CLK = [0.18, 0.5, 0.95].map(curveOf);
  function click(out, t, lv) {
    const o = ac.createOscillator(), g = ac.createGain(), d = lv === 2 ? 0.03 : 0.018; o.frequency.value = lv === 2 ? 5200 : 7000;
    g.gain.value = 0; g.gain.setValueCurveAtTime(CLK[lv], t, d); o.connect(g); g.connect(out); o.start(t); o.stop(t + d + 0.005); return o;
  }
  function wav(r) {
    const n = r.pcm.length * 2, b = new DataView(new ArrayBuffer(44)), s = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0))), u4 = (o, v) => b.setUint32(o, v, true), u2 = (o, v) => b.setUint16(o, v, true);
    s(0, 'RIFF'); u4(4, 36 + n); s(8, 'WAVEfmt '); u4(16, 16); u2(20, 1); u2(22, 1); u4(24, r.sr); u4(28, r.sr * 2); u2(32, 2); u2(34, 16); s(36, 'data'); u4(40, n);
    return new Blob([b.buffer, r.pcm], { type: 'audio/wav' });
  }

  // 연주대로: 녹음에서 들은 음높이 곡선을 그대로 따라 소리낸다 (perf.js). 고친 음은 고친 만큼만 달라진다
  const perfOn = () => $('#how').value === 'perf' && rec && doc.notes.some(n => n.s);
  let pq = null;
  function smpOf(n) { // 표본 세기를 고르게 펴 두고, 세기는 연주를 따르게 한다
    const B = SB[n], C = B.flat || (B.flat = {}), get = p => {
      const k = +Object.keys(B).filter(k => k > 0).reduce((a, b) => Math.abs(b - p) < Math.abs(a - p) ? b : a); if (C[k]) return C[k];
      const z = B[k], x0 = z.b.getChannelData(0), sr = z.b.sampleRate, a = z.off * sr | 0; let x = x0.slice(a);
      if (z.loop) { const s = z.loop[0] * sr - a | 0, e = z.loop[1] * sr - a | 0, y = new Float32Array(sr * 40); y.set(x.subarray(0, e)); for (let i = e; i < y.length; i++) y[i] = y[i - (e - s)]; x = y; }
      const o = new Float32Array(x.length), c = 1 - Math.exp(-1 / (sr * 0.03)); let v = 0; const h = Math.min(sr * 0.03 | 0, x.length); for (let i = 0; i < h; i++) v += x[i] * x[i] / h;
      for (let i = 0; i < x.length; i++) { v += (x[i] * x[i] - v) * c; o[i] = x[i] / Math.max(0.003, Math.sqrt(v)); } return C[k] = { x: o, p: k };
    }; get.hold = !B.ring; return get;
  }
  // 녹음 위의 시각 ↔ 틱. 받아적은 때의 빠르기를 쓴다 (나중에 빠르기를 바꿔도 녹음은 그대로니까)
  const pfOf = () => doc.pf || { o: doc.origin, u: S.spt(M(), doc.bpm), k: 0 }, tb = () => { const f = pfOf(); return rec ? { X: f.o - f.k * f.u, u: f.u } : { X: doc.origin, u: S.spt(M(), doc.bpm) }; };
  const mono = (y, sr) => { const b = ac.createBuffer(1, Math.max(1, y.length), sr); b.copyToChannel(y, 0); return b; };
  function perfBuf(sp) {
    if (!pq || pq.fr !== rec.fr) { const q = Perf.curve(rec.fr); pq = { fr: rec.fr, q, h: Perf.harmonics(rec.pcm, rec.sr, q) }; }
    const n = tName(), y = Perf.render({ notes: doc.notes, fr: rec.fr, q: pq.q, harm: pq.h, tune: doc.tune || 0, pf: pfOf(), pluck: inst(doc.inst).kind === 'pluck', sr: ac.sampleRate, speed: sp, smp: tim !== 'syn' && SB[n] ? smpOf(n) : null });
    let a = 0, b = 0; for (const v of rec.pcm) a = Math.max(a, Math.abs(v) / 32768); for (const v of y) b = Math.max(b, Math.abs(v)); const g = 0.7 / Math.max(1e-6, b); for (let i = 0; i < y.length; i++) y[i] *= g;
    return { b: mono(y, ac.sampleRate), base: y.base, rg: 0.7 / Math.max(1e-6, a) };
  }
  let pWhat = 'syn';
  function startPlay(what) {
    what = what || pWhat; if (!doc.notes.length) return toast('재생할 음이 없어');
    if (what !== 'syn' && !rec) { toast('이 악보에는 녹음이 없어서 악보 소리로 재생할게'); what = 'syn'; }
    AC(); const m = M(), sp = +$('#spd').value, T = tb(), onRec = what !== 'syn', pfm = what !== 'org' && perfOn(), rs = onRec ? sp : sp * T.u / S.spt(m, doc.bpm), u = (onRec || pfm ? T.u : S.spt(m, doc.bpm)) / (pfm || onRec ? rs : sp), pk = picked(), end = doc.notes.reduce((a, n) => Math.max(a, n.t + n.d), 0);
    const loop = $('#loop').checked && pk.length > 1; let to = loop ? pk[pk.length - 1].t + pk[pk.length - 1].d : end, from = pk.length ? pk[0].t : caret; if (from >= end) from = 0;
    if (rec && (pfm || onRec)) { // 고른 음이 실제로 연주된 시각에서 시작하고 끝낸다 (악보 칸 시각은 0.17초까지 어긋난다)
      const pl = Perf.plan(doc.notes, pfOf()), tk = s => (s - T.X) / T.u, i = doc.notes.findIndex(n => n.t >= from); if (i >= 0 && (pk.length || doc.notes[i].t === from || i === 0)) from = tk(pl[i].a);
      to = tk(loop ? pl[doc.notes.indexOf(pk[pk.length - 1])].b : Math.max(...pl.map(e => e.b)));
    }
    const g = ac.createGain(); g.gain.value = 0.8; g.connect(ac.destination);
    P = { what, g, u, from, to, m, loop, t0: ac.currentTime + 0.12, i: 0, b: 0 }; while (S.beatTick(m, P.b) < from) P.b++;
    if (pfm) { // 녹음과 «같이»도 한 시계로 튼다 — 따로 틀면 20~100ms 어긋나 겹쳐 들렸다
      const Z = perfBuf(rs), A = T.X + from * T.u, B = T.X + to * T.u, L = (B - A) / rs, go = (b, base, node) => { const s = ac.createBufferSource(), o = Math.max(0, (A - base) / rs); s.buffer = b; if (loop) { s.loop = true; s.loopStart = o; s.loopEnd = o + L; s.start(P.t0, o); } else s.start(P.t0, o, L + 0.3); s.connect(node); };
      P.perf = true; P.t0 = P.c0 = ac.currentTime + 0.12; if (loop) P.len = L; // 반복은 틈 없이 돈다
      if (what === 'both') {
        const f = Float32Array.from(rec.pcm, v => v / 32768 * Z.rg), y = rs === 1 ? f : Perf.stretch(f, rec.sr, rs), pd = Math.round(-Z.base / rs * rec.sr), w = pd > 0 ? new Float32Array(pd + y.length) : y; if (pd > 0) w.set(y, pd);
        const pl = ac.createStereoPanner(), pr = ac.createStereoPanner(); pl.pan.value = -0.7; pr.pan.value = 0.7; pl.connect(g); pr.connect(g); go(Z.b, Z.base, pr); go(mono(w, rec.sr), Z.base, pl); P.one = true;
      } else go(Z.b, Z.base, g);
    }
    if (what !== 'syn' && !P.one) {
      if (!orgUrl) orgUrl = URL.createObjectURL(wav(rec)); if (!orgEl) orgEl = new Audio();
      const p = P; p.o0 = Math.max(0, T.X + from * T.u); p.org = false;
      orgEl.onloadedmetadata = () => { orgEl.currentTime = p.o0; }; orgEl.onseeked = () => { p.org = true; }; orgEl.src = orgUrl; orgEl.preservesPitch = true; orgEl.playbackRate = sp;
      orgEl.play().catch(e => { if (P === p) { stopPlay(); toast('녹음을 재생하지 못했어'); } });
    }
    $('#play').textContent = '멈춤'; marks(); P.tm = setInterval(pump, 60); pump(); requestAnimationFrame(pFrame);
  }
  const orgPos = () => { const T = tb(); return (orgEl.currentTime - T.X) / T.u; };
  const pPos = () => P.what === 'org' ? (P.org ? orgPos() : P.from) : P.from + (P.len ? Math.max(0, ac.currentTime - P.t0) % P.len : Math.max(0, ac.currentTime - P.t0)) / P.u;
  function pump() {
    if (!P) return; const now = ac.currentTime, hzn = now + 0.3, at = t => P.t0 + (t - P.from) * P.u;
    if (P.what === 'both' && !P.one) { if (!P.org) { P.t0 = now + 0.2; return; } const w = now - (orgPos() - P.from) * P.u; if (Math.abs(w - P.t0) > 0.02) P.t0 = w; } // 녹음 쪽 시계를 따른다
    if (P.what !== 'org' && !P.perf) while (P.i < doc.notes.length) {
      const n = doc.notes[P.i]; if (n.t < P.from || n.t >= P.to) { P.i++; continue; } if (at(n.t) > hzn) break;
      let t = Math.max(now, at(n.t)), d = n.d * P.u; const k = inst(doc.inst).kind, c = P.what === 'both' ? doc.tune || 0 : 0; // 녹음과 같이 낼 때는 악기 기준음에 맞춘다
      for (const q of n.gr) { const gd = Math.min(0.07, d / (n.gr.length + 2)); voice(P.g, q, t, gd, [], k, c); t += gd; d -= gd; }
      voice(P.g, n.p, t, d, n.o, k, c); P.i++;
    }
    if (P.len) { // 틈 없는 반복: 커서와 메트로놈도 되감는다
      while (now >= P.t0 + P.len) P.t0 += P.len;
      if ($('#pm').checked) for (;;) { const t = S.beatTick(P.m, P.b); if (t >= P.to) { P.c0 += P.len; P.b = 0; while (S.beatTick(P.m, P.b) < P.from) P.b++; if (S.beatTick(P.m, P.b) >= P.to) break; continue; } const w = P.c0 + (t - P.from) * P.u; if (w > hzn) break; if (w > now - 0.03) click(P.g, Math.max(now, w), P.b % P.m.beats.length ? 1 : 2); P.b++; }
      return;
    }
    if ($('#pm').checked && (P.what !== 'org')) for (let b; (b = S.beatTick(P.m, P.b)) < P.to && at(b) < hzn; P.b++) click(P.g, Math.max(now, at(b)), P.b % P.m.beats.length ? 1 : 2);
  }
  const clearPC = () => sys.forEach(s => s.svg.querySelectorAll('.pc').forEach(e => e.remove()));
  function pFrame() {
    if (!P) return; const t = pPos(); clearPC();
    if (t >= P.to || (P.what !== 'syn' && !P.one && P.org && orgEl.ended)) { const l = P.loop, w = P.what; stopPlay(!l); if (l) startPlay(w); return; }
    bar('pc', Math.max(0, t), '#c0281c'); scrollTo(Math.max(0, t)); cv.play = t; drawCurve(); requestAnimationFrame(pFrame);
  }
  function stopPlay(ring) { if (!P) return; clearInterval(P.tm); const pg = P.g; if (ring === true) setTimeout(() => pg.disconnect(), 2800); else pg.disconnect(); if (orgEl) orgEl.pause(); P = null; cv.play = null; $('#play').textContent = '재생'; clearPC(); marks(); drawCurve(); }

  // ───────── 연주하며 받아적기
  const WK = `registerProcessor('cap',class extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(1024);this.n=0}
    process(i){const c=i[0][0];if(c){if(!this.n)this.t=currentTime;this.b.set(c,this.n);this.n+=c.length;if(this.n>=1024){this.port.postMessage({t:this.t,b:this.b.slice()});this.n=0}}return true}})`;
  const KEEP = ['inst', 'meter', 'bpm', 'grid', 'den', 'sens', 'yo', 'tm', 'hw'];
  async function fresh() { stopPlay(); await saveNow(); const o = doc; doc = blank(); for (const k of KEEP) doc[k] = o[k]; doc.clef = inst(doc.inst).clef; rec = null; orgUrl = null; undo = []; redo = []; sel.clear(); input = false; caret = 0; cv.x = null; }
  async function startRec() {
    AC(); const mic = $('#mic').value, go = $('#go'); let stream; go.disabled = true;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: mic ? { exact: mic } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } }); }
    catch (e) { go.disabled = false; return toast(e.name === 'NotAllowedError' ? '마이크를 허용해야 받아적을 수 있어 — 주소창 왼쪽 아이콘에서 허용해' : '마이크를 찾지 못했어 — 연결을 확인해'); }
    try { if (!ac._w) { await ac.audioWorklet.addModule(URL.createObjectURL(new Blob([WK], { type: 'text/javascript' }))); ac._w = true; } }
    catch (e) { stream.getTracks().forEach(t => t.stop()); go.disabled = false; return toast('이 브라우저에서는 녹음이 안 돼 — 크롬으로 열어'); }
    const title = doc.notes.length ? '' : doc.title; await fresh(); doc.title = title; doc.bars = 1; // 앞의 악보는 보관함에 남는다
    const m = M(), I0 = inst(doc.inst), src = ac.createMediaStreamSource(stream), nd = new AudioWorkletNode(ac, 'cap'), z = ac.createGain(), mg = ac.createGain();
    z.gain.value = 0; mg.gain.value = +$('#vol').value; src.connect(nd); nd.connect(z); z.connect(ac.destination); mg.connect(ac.destination);
    const lat = (ac.outputLatency || ac.baseLatency || 0.01) + (stream.getAudioTracks()[0].getSettings().latency || 0.01);
    R = { stream, src, nd, mg, m, I0, lat, tr: new D.Tracker(ac.sampleRate, I0), pcm: [], c0: null, u: S.spt(m, doc.bpm), t0: ac.currentTime + 0.25, n: 0, q: [], lit: [], clicks: [], first: null, tune: null, lv: -90, busy: 0 };
    nd.port.onmessage = e => { if (!R) return; const { t, b } = e.data; if (R.c0 == null) R.c0 = t; R.pcm.push(b); R.tr.push(b); let s = 0; for (const v of b) s += v * v; R.lv = Math.max(10 * Math.log10(s / b.length + 1e-9), R.lv - 2); };
    document.body.classList.add('rec'); go.disabled = false; go.textContent = '끝내기'; go.classList.add('rec'); $('#stat').textContent = '첫 소리를 기다리는 중 — 아무 때나 시작해';
    $('#lamps').innerHTML = m.beats.map((_, i) => `<i class="${i % m.group ? '' : 's'}"></i>`).join('');
    R.tm = setInterval(metro, 25); metro(); R.an = setTimeout(live, 100); requestAnimationFrame(rFrame); sync(); render(); devices();
  }
  const clickT = n => R.t0 + S.beatTick(R.m, n) * R.u;
  function metro() {
    if (!R) return; const L = R.m.beats.length;
    for (let t; (t = clickT(R.n)) <= ac.currentTime + 0.1; R.n++) {
      if (t < ac.currentTime - 0.02) continue; const i = R.n % L, d = R.m.beats[i];
      R.q.push({ t, o: click(R.mg, Math.max(t, ac.currentTime), i % R.m.group ? 1 : 2) }); R.lit.push({ t, i }); R.clicks.push(t);
      if ($('#subs').checked) for (let k = 12; k < d; k += 12) R.q.push({ t: t + k * R.u, o: click(R.mg, t + k * R.u, 0) });
    }
    R.q = R.q.filter(x => x.t > ac.currentTime - 1);
  }
  // 첫 소리 = 1박. 가까운 클릭이 있으면 그 클릭을 1박으로 삼고, 엇갈렸으면 메트로놈을 첫 소리에 맞춰 옮긴다.
  function anchor(sec) {
    const heard = R.c0 + sec - R.lat, now = ac.currentTime; let k = 0, bd = 1e9;
    for (let i = 0; i <= R.n + 1; i++) { const d = Math.abs(clickT(i) - heard); if (d < bd) { bd = d; k = i; } }
    R.first = sec; R.rephase = bd >= 0.3 * R.m.unit * R.u; R.t0 = R.rephase ? heard : clickT(k);
    for (const x of R.q) if (x.t > now + 0.005) try { x.o.stop(0); } catch (e) { /* 이미 끝난 클릭 */ }
    R.lit = R.lit.filter(x => x.t <= now); R.clicks = R.clicks.filter(t => t <= now + 0.005); R.preN = R.clicks.length; R.n = 0; while (clickT(R.n) < now + 0.01) R.n++; metro();
  }
  const long = s => s.b - s.a > 0.07;
  function live() {
    if (!R) return; const a = performance.now(), fr = R.tr.frames, n = fr.p.length;
    if (doc.tm === 'fix') R.tune = 0; else if (R.tune == null || n < 800) { const e = D.estimateTune(fr); if (e != null) R.tune = e; }
    const sg0 = D.segment(fr, R.I0, { sens: doc.sens, yo: +doc.yo, tune: R.tune || 0 }), sq = sg0.q, sg = sg0.filter(long); sg.q = sq;
    if (sg.length) {
      if (R.first == null) { anchor(sg[0].a); $('#stat').textContent = '받아적는 중'; }
      doc.tune = R.tune || 0; const q = S.engrave(sg, R.m, doc.bpm, doc.grid, R.I0, doc.den || 'full'); q.notes.forEach((k, i) => k.id = 'L' + i);
      doc.notes = q.notes; doc.origin = q.origin; if (sg.length % 6 === 1) doc.key = S.guessKey(doc.notes);
      render(); if (R.shown == null) R.shown = ac.currentTime; scrollTo(doc.notes[doc.notes.length - 1].t);
    } else drawCurve();
    R.busy = performance.now() - a; R.an = setTimeout(live, Math.max(R.first == null ? 60 : 160, R.busy * 3));
  }
  function rFrame() {
    if (!R) return; const now = ac.currentTime - (ac.outputLatency || 0); while (R.lit.length > 1 && R.lit[1].t <= now) R.lit.shift();
    const c = R.lit[0], on = c && c.t <= now && now - c.t < Math.min(0.2, R.m.beats[c.i] * R.u * 0.7);
    $$('#lamps i').forEach((e, i) => e.classList.toggle('on', !!on && i === c.i)); $('#lvl').style.width = Math.max(0, Math.min(100, (R.lv + 65) * 1.7)) + '%'; requestAnimationFrame(rFrame);
  }
  const join = a => { const f = new Float32Array(a.reduce((n, b) => n + b.length, 0)); let o = 0; for (const b of a) { f.set(b, o); o += b.length; } return f; };
  let last = null;
  function stopRec() {
    if (!R) return; const r = R; clearInterval(r.tm); clearTimeout(r.an); for (const x of r.q) try { x.o.stop(0); } catch (e) { /* 이미 끝난 클릭 */ }
    r.nd.port.onmessage = null; r.src.disconnect(); r.nd.disconnect(); r.stream.getTracks().forEach(t => t.stop()); r.tr.flush();
    last = { clicks: r.clicks, c0: r.c0, first: r.first, shown: r.shown, rephase: r.rephase, t0: r.t0, lat: r.lat, busy: r.busy, preN: r.preN };
    R = null; document.body.classList.remove('rec'); const go = $('#go'); go.textContent = '시작'; go.classList.remove('rec'); $('#lamps').innerHTML = ''; $('#lvl').style.width = 0;
    finish(join(r.pcm), ac.sampleRate, r.tr);
  }
  const frOf = tr => ({ p: Float32Array.from(tr.p), c: Float32Array.from(tr.c), r: Float32Array.from(tr.r) });
  function finish(f, sr, tr) {
    const pcm = new Int16Array(f.length); for (let i = 0; i < f.length; i++) pcm[i] = Math.max(-1, Math.min(1, f[i])) * 32767;
    rec = { pcm, sr, inst: doc.inst, fr: frOf(tr) }; orgUrl = null; undo = []; redo = []; transcribe();
    if (!doc.notes.length) { rec = null; doc.bars = 4; $('#stat').textContent = '악기 소리를 못 잡았어 — 마이크와 악기 선택을 확인하고 다시 시작해'; sync(); render(); return; }
    const d = new Date(); if (!doc.title) doc.title = `${inst(doc.inst).name} ${M().name} ${d.getMonth() + 1}월 ${d.getDate()}일`;
    $('#stat').textContent = `${doc.notes.length}개 음을 받아적었어 — 음을 눌러서 고쳐`; sync(); render(); $('#scroll').scrollTop = 0; saveNow(); saveAudio();
  }
  function transcribe() {
    const I0 = inst(doc.inst); doc.tune = doc.tm === 'fix' ? 0 : D.estimateTune(rec.fr) || 0;
    const sg = D.segment(rec.fr, I0, { sens: +doc.sens, yo: +doc.yo, tune: doc.tune }); while (sg.length && !long(sg[0])) sg.shift();
    const q = S.engrave(sg, M(), doc.bpm, doc.grid, I0, doc.den || 'full', Array.from(D.voicing(rec.fr).q, v => v && v - doc.tune / 100)); doc.notes = q.notes; doc.origin = q.origin; doc.pf = { o: q.origin, u: S.spt(M(), doc.bpm), k: 0 }; doc.bars = 1; doc.key = S.guessKey(q.notes);
    if (q.notes.length) { const w = q.notes.reduce((a, n) => a + n.d, 0); const led = f => q.notes.reduce((a, n) => a + f(n.p) * n.d, 0) / w; doc.clef = led(p => Math.max(0, 62 - p)) > led(p => Math.max(0, p - 59)) + 0.5 ? 'bass' : 'treble'; /* 덧줄이 적은 쪽 */ }
    sel.clear(); caret = 0; cv.x = null;
  }
  async function analyze(f, sr) {
    const tr = new D.Tracker(sr, inst(doc.inst));
    for (let i = 0; i < f.length; i += sr) { tr.push(f.subarray(i, i + sr)); $('#stat').textContent = `받아적는 중 ${Math.round(i / f.length * 100)}%`; await new Promise(r => setTimeout(r)); }
    tr.flush(); return tr;
  }
  async function importAudio(file) {
    AC(); let b; try { b = await ac.decodeAudioData(await file.arrayBuffer()); } catch (e) { return toast('이 파일은 소리로 읽을 수 없어'); }
    if (b.duration > 600) return toast('10분보다 긴 파일은 잘라서 넣어');
    await fresh(); doc.title = file.name.replace(/\.[^.]+$/, '').normalize('NFC');
    const f = new Float32Array(b.length); for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < f.length; i++) f[i] += d[i] / b.numberOfChannels; }
    document.body.classList.add('rec'); $('#go').disabled = true; try { finish(f, b.sampleRate, await analyze(f, b.sampleRate)); } finally { document.body.classList.remove('rec'); $('#go').disabled = false; }
  }

  // ───────── 실제 음 곡선 (빨강=실제 소리, 초록 칸=악보의 음)
  const cv = { x: null, play: null, z: 90 }; let qv = null;
  function drawCurve() {
    const c = $('#curve'), dpr = devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight || 130, x = c.getContext('2d'); if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H); const fr = R ? R.tr.frames : rec && rec.fr; if (!fr && !doc.notes.length) return;
    if (fr && (!qv || qv.fr !== fr.p || qv.n !== fr.p.length)) qv = { fr: fr.p, n: fr.p.length, q: D.voicing(fr).q };
    const m = M(), { X: org, u } = tb(), z = cv.z, span = W / z; let x0 = cv.x;
    if (R) x0 = Math.max(0, fr.p.length * D.HOP - span * 0.85); else if (P && cv.play != null) x0 = Math.max(0, org + cv.play * u - span * 0.35);
    else { const p = picked()[0], s = org + (p ? p.t : caret) * u; if (x0 == null || cv.lk !== s) { if (x0 == null || s < x0 || s > x0 + span - 0.5) x0 = Math.max(0, s - span * 0.3); cv.lk = s; } }
    cv.x = x0; const X = s => (s - x0) * z; let lo = 200, hi = 0; for (const n of doc.notes) { lo = Math.min(lo, n.p); hi = Math.max(hi, n.p); } if (!hi) { lo = 60; hi = 72; } lo -= 2; hi += 2;
    const h = (H - 12) / (hi - lo), Y = p => H - 6 - (p - lo) * h;
    for (let b = 0; ; b++) { const a = X(org + S.beatTick(m, b) * u), f = b % m.beats.length === 0; if (a > W) break; if (a < 0) continue; x.fillStyle = f ? '#8d999e' : '#e3e7e8'; x.fillRect(a, 0, 1, H); if (f) { x.fillStyle = '#59646a'; x.font = '10px sans-serif'; x.fillText(b / m.beats.length + 1, a + 3, 10); } }
    for (const n of doc.notes) { const a = X(org + n.t * u), w = n.d * u * z; if (a > W || a + w < 0) continue; x.fillStyle = sel.has(n.id) ? '#0a6a5c' : '#bcdcd6'; x.fillRect(a, Y(n.p) - h / 2, Math.max(2, w - 1.5), h); }
    if (fr) { x.strokeStyle = '#c0281c'; x.lineWidth = 1.6; x.beginPath(); let up = true; for (let i = Math.max(0, x0 / D.HOP | 0); i < qv.q.length; i++) { const a = X(i * D.HOP); if (a > W) break; if (!qv.q[i]) { up = true; continue; } const y = Y(qv.q[i] - doc.tune / 100); up ? x.moveTo(a, y) : x.lineTo(a, y); up = false; } x.stroke(); }
    if (cv.play != null) { x.fillStyle = '#c0281c'; x.fillRect(X(org + cv.play * u), 0, 2, H); }
  }
  $('#curve').addEventListener('wheel', e => { e.preventDefault(); if (R || P) return; cv.x = Math.max(0, (cv.x || 0) + (e.deltaX || e.deltaY) / cv.z); drawCurve(); }, { passive: false });
  $('#curve').addEventListener('pointerdown', e => { if (R || P) return; const T = tb(), t = ((cv.x || 0) + e.offsetX / cv.z - T.X) / T.u, n = doc.notes.find(n => t >= n.t && t < n.t + n.d); if (n) { select(n.id, e.metaKey || e.ctrlKey); hear(n.p); scrollTo(n.t); } });

  // ───────── 내보내기·보관함
  function down(b, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  const b64 = a => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
  const un64 = (s, T) => new T(Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer);
  function exportAs(x) {
    const nm = (doc.title || '국악채보').replace(/[\/:*?"<>|]/g, '_'), I0 = inst(doc.inst);
    if (x === 'wav') return rec ? down(wav(rec), nm + '.wav') : toast('이 악보에는 녹음이 없어');
    if (!doc.notes.length) return toast('내보낼 음이 없어');
    if (x === 'pdf') { const t = document.title; document.title = nm; print(); document.title = t; }
    if (x === 'xml') down(new Blob([S.musicXML(doc, I0.name)], { type: 'application/vnd.recordare.musicxml+xml' }), nm + '.musicxml');
    if (x === 'mid') down(new Blob([S.midi(doc, I0.prog)], { type: 'audio/midi' }), nm + '.mid');
    if (x === 'json') down(new Blob([JSON.stringify({ app: 'gugak-chaebo', doc, rec: rec && { sr: rec.sr, inst: rec.inst, pcm: b64(rec.pcm), p: b64(rec.fr.p), c: b64(rec.fr.c), r: b64(rec.fr.r) } })], { type: 'application/json' }), nm + '.json');
  }
  async function importJson(f) {
    let j; try { j = JSON.parse(await f.text()); } catch (e) { j = {}; } if (j.app !== 'gugak-chaebo' || !j.doc || !Array.isArray(j.doc.notes)) return toast('국악채보 작업 파일이 아니야');
    await fresh(); doc = Object.assign(blank(), j.doc, { id: doc.id });
    if (j.rec) rec = { sr: j.rec.sr, inst: j.rec.inst, pcm: un64(j.rec.pcm, Int16Array), fr: { p: un64(j.rec.p, Float32Array), c: un64(j.rec.c, Float32Array), r: un64(j.rec.r, Float32Array) } };
    reset(); saveNow(); saveAudio();
  }
  function dlg(h) { const d = $('#dlg'); d.innerHTML = h + '<p style="text-align:right;margin:14px 0 0"><button class="x">닫기</button></p>'; d.querySelector('.x').onclick = () => d.close(); if (!d.open) d.showModal(); return d; }
  async function lib() {
    await saveNow(); const a = (await tx('docs', 'readonly', s => s.getAll())).sort((x, y) => y.at - x.at);
    const d = dlg('<h2>보관함</h2>' + (a.length ? '<table></table>' : '<p class="dim">저장된 악보가 없어. 받아적으면 자동으로 저장돼.</p>'));
    for (const x of a) {
      const r = d.querySelector('table').insertRow(), c = r.insertCell(), t = r.insertCell(), z = r.insertCell(), o = document.createElement('button'), del = document.createElement('button');
      o.textContent = x.title || '제목 없음'; o.onclick = async () => { d.close(); await openDoc(x.id); }; c.append(o);
      t.className = 'dim'; t.textContent = `${inst(x.inst).name} · ${S.meter(x.meter).name} · ${new Date(x.at).toLocaleString('ko', { dateStyle: 'short', timeStyle: 'short' })}`;
      del.textContent = '삭제'; let arm = false; z.style.textAlign = 'right'; z.append(del);
      del.onclick = async () => {
        if (!arm) { arm = true; del.textContent = '정말 삭제'; return; }
        await tx('docs', 'readwrite', s => s.delete(x.id)); await tx('audio', 'readwrite', s => s.delete(x.id)); if (x.id === doc.id) { doc = blank(); rec = null; orgUrl = null; reset(); } r.remove();
      };
    }
  }
  const HELP = [['Space', '재생 · 멈춤 (녹음 중에는 끝내기)'], ['← →', '옆 음으로 (Shift: 여러 개)'], ['↑ ↓', '반음 올리기·내리기 (⌘: 옥타브)'], ['⌥← ⌥→', '박자 위치 옮기기'], ['2 – 7', '32분 · 16분 · 8분 · 4분 · 2분 · 온음표'], ['. / T', '점음표 / 셋잇단'], ['X / J', '음 나누기 / 다음 음과 잇기'], ['Delete', '지우기 (쉼표로)'], ['N', '음표 넣기 켜고 끄기'], ['A – G', '그 음이름으로 넣기·바꾸기'], ['0', '쉼표 넣기 (음표 넣기 중)'], ['⌘Z / ⇧⌘Z', '되돌리기 / 다시'], ['⌘C ⌘V ⌘A', '복사 · 붙이기 · 전체 선택']];

  // ───────── 화면 연결
  function sync() {
    const m = M(), cu = /^c(\d+)-(\d)/.exec(doc.meter), put = (id, v) => { const e = $(id); if (document.activeElement !== e) e.value = v; };
    timLabel(); $('#inst').value = doc.inst; $('#meter').value = cu ? 'custom' : doc.meter; $('#custL').hidden = !cu; if (cu) { $('#cN').value = cu[1]; $('#cD').value = cu[2]; }
    put('#bpm', doc.bpm); put('#title', doc.title); put('#by', doc.by); $('#bpmU').textContent = m.unit === S.C ? '(점4분음표 = 1박)' : '(4분음표 = 1박)';
    for (const k of ['key', 'clef', 'hw', 'grid', 'sens', 'yo', 'tm']) $('#' + k).value = doc[k]; $('#den').value = doc.den || 'full';
    $('#info').textContent = `${inst(doc.inst).name} · ${m.name} · ♩${m.unit === S.C ? '.' : ''} = ${doc.bpm}`; $('#tuneV').textContent = rec ? `이 녹음은 A=440보다 ${doc.tune > 0 ? '+' : ''}${doc.tune}센트` : '';
    pal(); $$('[data-v]').forEach(b => b.tagName === 'BUTTON' && b.classList.toggle('on', b.dataset.v === view)); for (const k of ['inst', 'meter', 'bpm', 'hw']) LS(k, doc[k]);
  }
  function pal() { $('#pal').innerHTML = Array.from({ length: 12 }, (_, i) => `<button data-pc="${S.pc(doc.hw + i)}"><b>${yl === 'h' ? S.YUL[i] : S.YULK[i]}</b><small>${NN[S.pc(doc.hw + i)]}</small></button>`).join(''); }
  function setMeter(id) {
    const a = M(), b = S.meter(id); if (a.id === b.id) return sync();
    edit(() => {
      doc.meter = id; if (!doc.notes.length) { doc.bpm = b.bpm; return; }
      if (a.unit === b.unit && a.id !== 'eotmori' && b.id !== 'eotmori') return toast('마디 선을 새 장단에 맞췄어');
      if (rec) { transcribe(); toast('분박이 달라서 녹음으로 다시 받아적었어 — 되돌리기 가능'); }
    });
  }
  const opt = (s, a) => { $(s).innerHTML = a.map(([v, t]) => `<option value="${v}">${t}</option>`).join(''); }, mo = a => a.map(m => `<option value="${m.id}">${m.name}</option>`).join('');
  opt('#inst', INST.map(i => [i.id, i.name])); $('#meter').innerHTML = `<optgroup label="장단">${mo(S.METERS.slice(0, 10))}</optgroup><optgroup label="박자">${mo(S.METERS.slice(10))}</optgroup><option value="custom">직접 정하기</option>`;
  opt('#key', [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6].map(k => [k, k ? `${k > 0 ? '♯' : '♭'} ${Math.abs(k)}개` : '없음']));
  opt('#hw', Array.from({ length: 36 }, (_, i) => i + 45).map(p => [p, `${NN[p % 12]}${Math.floor(p / 12) - 1}${p === 63 ? ' (기본)' : ''}`]));
  const durSvg = d => `<svg viewBox="0 0 20 28"><ellipse cx="8" cy="22" rx="5" ry="3.6" transform="rotate(-20 8 22)" fill="${d >= 48 ? 'none' : 'currentColor'}" stroke="currentColor" stroke-width="1.6"/>${d < 96 ? '<path d="M12.6 21V3" stroke="currentColor" stroke-width="1.6"/>' : ''}${Array.from({ length: d < 24 ? Math.log2(24 / d) : 0 }, (_, i) => `<path d="M12.6 ${3 + i * 4.5}q1 4 6 7" fill="none" stroke="currentColor" stroke-width="1.8"/>`).join('')}</svg>`;
  $('#durs').innerHTML = [[96, '온음표 7'], [48, '2분음표 6'], [24, '4분음표 5'], [12, '8분음표 4'], [6, '16분음표 3'], [3, '32분음표 2']].map(([d, t]) => `<button data-d="${d}" title="${t}" aria-label="${t}">${durSvg(d)}</button>`).join('') + '<button id="dot" title="점음표 .">점</button><button id="trp" title="셋잇단 T">셋</button>';
  $('#orns').innerHTML = ORN.map(([k, t, s]) => `<button data-o="${k}" title="${s}">${ornIcon(k)}${t}</button>`).join('') + '<button id="gr">꾸밈음</button>';
  $$('#durs [data-d]').forEach(b => b.onclick = () => setDur(+b.dataset.d)); $('#dot').onclick = dotT; $('#trp').onclick = tripT;
  $$('#orns [data-o]').forEach(b => b.onclick = () => edit(() => { const p = picked(), k = b.dataset.o, y = YO.some(z => z[0] === k), all = p.every(n => y ? yoOf(n.o) === k : n.o.includes(k)); for (const n of p) n.o = y ? [...n.o.filter(x => !YO.some(z => z[0] === x)), ...(all ? [] : [...new Set(['yo', k])])] : all ? n.o.filter(x => x !== k) : [...new Set([...n.o, k])]; }));
  $('#gr').onclick = () => edit(() => { for (const n of picked()) n.gr = n.gr.length ? [] : [undiat(diat(n.p) + 1)]; });
  $$('button[data-a]').forEach(b => b.onclick = () => act[b.dataset.a]()); $('#pal').onclick = e => { const b = e.target.closest('button'); if (b) setPitch(o => o * 12 + +b.dataset.pc); };
  $('#undo').onclick = () => hist(undo, redo); $('#redo').onclick = () => hist(redo, undo); $('#inp').onclick = () => setMode(!input);
  $$('button[data-v]').forEach(b => b.onclick = () => { view = b.dataset.v; LS('view', view); sync(); render(); });
  $('#go').onclick = () => R ? stopRec() : startRec(); $('#play').onclick = () => P ? stopPlay() : startPlay();
  // 악기를 바꾸거나 다른 악보를 열면 짝 악기도 바뀐다
  const timLabel = () => { const w = westOf(doc.inst); $('#tim').options[1].textContent = `서양악기 (${WI[w]})`; if (tim === 'west' && !SB[w]) loadTim(w).catch(() => toast('악기 소리 파일을 열지 못했어')); };
  const setTim = async v => { try { if (v !== 'syn') await loadTim(v === 'west' ? westOf(doc.inst) : v); tim = v; } catch (_) { tim = 'syn'; toast('악기 소리 파일을 열지 못했어'); } $('#tim').value = tim; timLabel(); };
  $('#tim').onchange = e => setTim(e.target.value);
  $$('[data-p]').forEach(b => b.onclick = () => { pWhat = b.dataset.p; $$('[data-p]').forEach(x => x.classList.toggle('on', x === b)); if (P) { const t = Math.max(0, Math.round(pPos())); stopPlay(); sel.clear(); caret = t; startPlay(); } });
  const locked = () => { if (R) { sync(); toast('녹음을 끝낸 다음에 바꿔'); } return !!R; };
  $('#inst').onchange = e => { if (!locked()) edit(() => { doc.inst = e.target.value; if (!doc.notes.length) doc.clef = inst(doc.inst).clef; }); };
  const cust = () => { $('#cN').value = Math.max(1, Math.min(24, Math.round(+$('#cN').value) || 4)); setMeter(`c${$('#cN').value}-${$('#cD').value}`); };
  $('#meter').onchange = e => { if (locked()) return; e.target.value === 'custom' ? cust() : setMeter(e.target.value); }; $('#cN').onchange = $('#cD').onchange = () => { if (!locked()) cust(); };
  const setBpm = v => { if (R) { $('#bpm').value = doc.bpm; return locked(); } v = Math.max(20, Math.min(300, Math.round(v) || 80)); edit(() => { doc.bpm = v; }); $('#bpm').value = v; if (rec) $('#stat').textContent = '빠르기를 바꿨어 — 음표까지 새로 맞추려면 설정에서 «녹음으로 다시 받아적기»'; };
  $('#bpm').onchange = e => setBpm(+e.target.value); $('#bpmD').onclick = () => setBpm(doc.bpm - 1); $('#bpmP').onclick = () => setBpm(doc.bpm + 1);
  let taps = []; $('#tap').onclick = () => { const t = performance.now(); if (taps.length && t - taps[taps.length - 1] > 3000) taps = []; taps.push(t); taps = taps.slice(-6); if (taps.length > 2) setBpm(60000 * (taps.length - 1) / (t - taps[0])); };
  $('#vol').oninput = e => { if (R) R.mg.gain.value = +e.target.value; };
  for (const k of ['title', 'by']) $('#' + k).onchange = e => edit(() => { doc[k] = e.target.value.trim(); });
  for (const k of ['key', 'hw', 'sens', 'yo']) $('#' + k).onchange = e => edit(() => { doc[k] = +e.target.value; }); for (const k of ['clef', 'grid', 'tm']) $('#' + k).onchange = e => edit(() => { doc[k] = e.target.value; });
  $('#yl').value = yl; $('#yl').onchange = e => { yl = e.target.value; LS('yl', yl); pal(); render(); }; $('#hwSel').onclick = () => { const n = one1(); if (n) edit(() => { doc.hw = Math.max(45, Math.min(80, n.p)); }); };
  $('#re').onclick = async () => {
    if (!rec) return; $('#re').disabled = true;
    if (rec.inst !== doc.inst) { rec = Object.assign({}, rec, { fr: frOf(await analyze(Float32Array.from(rec.pcm, v => v / 32768), rec.sr)), inst: doc.inst }); saveAudio(); }
    edit(transcribe); $('#stat').textContent = `${doc.notes.length}개 음으로 다시 받아적었어 — 되돌리기 가능`; marks();
  };
  $('#den').onchange = e => { // 녹음이 있으면 같은 녹음을 새 자세함으로 다시 적는다. 손으로 고친 것은 되돌리기로 돌아온다
    const v = e.target.value; LS('den', v); if (!rec) { edit(() => { doc.den = v; }); return toast('녹음이 없는 악보라서 다음에 받아적을 때부터 적용돼'); }
    if (rec.inst !== doc.inst) { doc.den = v; return $('#re').onclick(); }
    edit(() => { doc.den = v; transcribe(); }); $('#stat').textContent = `${doc.notes.length}개 음으로 다시 적었어 — 되돌리기 가능`; marks();
  };
  $('#bSide').onclick = () => { $('#side').classList.toggle(innerWidth > 900 ? 'shut' : 'open'); render(); }; $('#bLib').onclick = lib; $('#bNew').onclick = async () => { await fresh(); reset(); };
  $('#bFile').onclick = () => $('#fIn').click(); $('#fIn').onchange = e => { const f = e.target.files[0]; if (f) (/\.json$/i.test(f.name) ? importJson(f) : importAudio(f)).finally(() => { $('#fIn').value = ''; }); };
  $('#bExp').onclick = e => { e.stopPropagation(); $('#expPop').hidden = !$('#expPop').hidden; }; addEventListener('click', () => { $('#expPop').hidden = true; }); $$('[data-x]').forEach(b => b.onclick = () => exportAs(b.dataset.x));
  $('#bInfo').onclick = () => dlg(`<div class="info"><h2>국악채보 <span class="beta">시험판</span></h2><p>국악기 연주를 듣고 오선보와 정간보로 받아적는 앱이야. 한 악기가 한 음씩 내는 연주에 맞춰져 있어.</p>${INSTS}<h3>시김새 부호</h3><div class="lg">${ORN.map(([k, t, s]) => `<span>${ornIcon(k)}${t}: ${s}</span>`).join('')}</div>
    <h3>아직 부족한 점</h3><ul><li>처음에는 뼈대가 되는 음 위주로 «읽기 쉽게» 적고, 떨거나 흘리는 음은 부호와 작은 음표로 적어. 어디까지 적을지는 «악보 자세함»에서 바꿀 수 있어. 빠진 음이나 부호는 손으로 다듬어야 해.</li><li>거문고와 가야금의 낮은 줄은 옥타브를 틀리게 적는 자리가 있어.</li><li>실제 악기를 마이크 앞에서 연주하는 시험은 아직 충분히 못 했어. 조용한 곳에서 써 줘.</li><li>반주나 여러 악기가 섞인 소리는 못 적어.</li></ul>
    <h3>녹음은 어디로 가나</h3><p>녹음과 악보는 지금 쓰는 브라우저 안에만 저장돼. 이 앱은 녹음을 서버로 보내지 않아.</p>
    <h3>오픈소스와 출처</h3><ul><li><a href="https://github.com/bsg980601-creator/gugak-chaebo" target="_blank" rel="noopener">소스 코드 (MIT)</a> · <a href="https://github.com/bsg980601-creator/gugak-chaebo/issues" target="_blank" rel="noopener">고칠 점 알려주기</a></li><li>악보 그리기: VexFlow (MIT)</li><li>피아노 소리: Salamander Grand Piano, Alexander Holm (CC BY 3.0)</li><li>서양악기 소리: FluidR3 GM, Frank Wen · MIDI.js Soundfonts (CC BY 3.0)</li></ul></div>`);
  $('#bHelp').onclick = () => dlg('<h2>단축키</h2><table>' + HELP.map(([k, t]) => `<tr><td><kbd>${k}</kbd></td><td>${t}</td></tr>`).join('') + '</table>');
  async function devices() {
    if (!navigator.mediaDevices) return; const a = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.label && d.deviceId !== 'default'), s = $('#mic'), v = s.value || LS('mic') || '';
    s.length = 1; for (const d of a) s.add(new Option(d.label, d.deviceId)); if (a.some(d => d.deviceId === v)) s.value = v;
  }
  $('#mic').onchange = e => LS('mic', e.target.value);
  // 버튼에 초점이 남으면 Space 가 재생 대신 그 버튼을 다시 누른다
  document.addEventListener('click', e => { const b = e.target.closest('button'); if (b && e.detail && !b.closest('dialog')) b.blur(); });
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(render, 120); }); addEventListener('pagehide', () => { saveNow(); });
  // 시험 도구용 창구
  window.GC = { get doc() { return doc; }, get rec() { return rec; }, get last() { return last; }, get sel() { return sel; }, get P() { return P; }, get ac() { return ac; }, sys: () => sys, saveNow, startPlay, stopPlay };
  (async () => { sync(); render(); devices(); const l = LS('last'); if (l) await openDoc(l).catch(() => {}); })();
})();
