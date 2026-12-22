{
  // ── 소개 필름 ──
  const $ = id => document.getElementById(id), still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const cl = v => Math.max(0, Math.min(1, v)), k = (a, b, p) => { const t = cl((p - a) / (b - a)); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
  const film = $("film"), track = $("track"), phone = $("phone"), vids = [$("v0"), $("v1"), $("v2")];
  const ios = /iPhone|iPad/.test(navigator.userAgent), aos = /Android/.test(navigator.userAgent);
  if (ios || aos) { $("cta").href = ios ? "https://apps.apple.com/kr/app/id6808215626" : "https://play.google.com/store/apps/details?id=com.runhouse.app"; $("cta").target = "_blank"; $("cta").rel = "noopener"; document.querySelectorAll("[data-os]").forEach(e => { e.hidden = e.dataset.os !== (ios ? "ios" : "aos"); }); document.documentElement.classList.add("touch"); }
  else {
    const pop = $("qrpop"), cta = $("cta"), set = v => { pop.hidden = !v; cta.setAttribute("aria-expanded", v); };
    set(false);
    cta.addEventListener("click", e => { if (innerWidth > 860) { e.preventDefault(); set(pop.hidden); } });
    addEventListener("click", e => { if (!pop.hidden && !pop.contains(e.target) && e.target !== cta) set(false); });
    addEventListener("keydown", e => { if (e.key === "Escape" && !pop.hidden) { set(false); cta.focus(); } });
  }

  const NAMES = ["지수", "민준", "서연", "하은", "준호", "소율", "예린"];

  // 폰 속 연출 화면: 네 명이 뛴 거리가 차례로 들어와 2,500km 를 넘긴다
  const RUNS = [["민준", 5.82, "06:31"], ["서연", 7.14, "06:30"], ["지수", 6.24, "06:32"], ["준호", 8.3, "06:30"]], BASE = 2476.3;
  const tick = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  // 쓰던 앱 → 건강 앱 → 크루. 가져온 기록은 자동으로 들어가지 않고 골라서 넣는다(앱 동작 그대로)
  const APPS = ["나이키런클럽", "Garmin", "Apple Watch", "삼성 헬스", "Strava", "COROS"], GOT = [[21, "아침 러닝", "6.42"], [19, "저녁 러닝", "5.05"], [17, "아침 러닝", "10.20"]];
  $("show").innerHTML = `<div class="island"></div><div class="sbar"><span>07:16</span><i>●●●● 5G ▮</i></div>
    <div class="scr" id="sA"><div class="top"><h1>런하우스 크루</h1></div>
    <div class="card" style="padding:20px;background:radial-gradient(70% 60% at 50% 0%,rgba(207,239,104,.18),rgba(207,239,104,0) 70%),var(--card)">
      <div class="row between" style="align-items:flex-start"><div><div style="font-size:14px;font-weight:600;color:var(--fg2)">우리 크루 레벨</div><div class="num lv" id="slv">Lv.3</div></div><span class="logo" style="width:52px;height:52px;font-size:19px">RH</span></div>
      <div class="row between" style="margin:18px 0 8px"><span style="font-size:13px;color:var(--fg2)">크루 누적 거리</span><span class="num" style="font-size:18px"><span id="skm"></span> <span style="font-size:12px;color:var(--fg3)">/ <span id="shi">2,500</span> km</span></span></div>
      <div class="bar"><i id="sbar"></i></div></div>
    <div style="padding:18px 4px 8px;font-size:18px;font-weight:700">오늘 함께 뛴 크루원</div>
    <div class="card" style="padding:4px 14px">${RUNS.map(r => `<div class="row rr" style="min-height:60px"><span class="av">${r[0].slice(-1)}</span><div class="grow"><div style="font-size:15px;font-weight:700">${r[0]}</div><div class="cap">${r[2]} 시작</div></div><span class="num" style="font-size:18px;color:var(--lime)">+${r[1].toFixed(2)}km</span></div>`).join("")}</div>
    <div class="up2 limegrad" id="sup">크루 레벨 4가 됐어요</div></div>
    <div class="scr" id="sE"><div class="top"><h1>건강 앱 연동</h1></div>
      <div class="apps">${APPS.map(a => `<span>${a}<i>${tick}</i></span>`).join("")}</div><div class="via">건강 앱에서 가져와요</div>
      <div class="card" style="padding:4px 14px">${GOT.map(([d, t, v]) => `<div class="row got" style="min-height:60px"><div class="grow"><div class="num" style="font-size:18px">${v}km</div><div class="cap">${window.DT.md(d)} · ${t}</div></div><span class="tag">반영 전</span></div>`).join("")}</div>
      <div class="up2 limegrad" id="sEdone">6.42km를 크루에 넣었어요</div></div>
    <div class="scr" id="sB"><div class="top"><h1>크루 러닝</h1></div><div class="cap" style="padding:0 4px 12px;font-size:14px">오늘 새벽 정기런 · 기록 4개</div>
      <div class="card" style="padding:4px 14px">${RUNS.map(r => `<div class="row at" style="min-height:62px"><i class="ck">${tick}</i><div class="grow"><div style="font-size:16px;font-weight:700">${r[0]}</div><div class="cap">${r[2]} 시작 · ${r[1].toFixed(2)}km</div></div><span class="tag lime atag">출석</span></div>`).join("")}</div>
      <div class="put" id="put"></div><div class="up2 done" id="sdone"><i class="ok">${tick}</i>4명 출석을 처리했어요</div></div>
    <div class="scr" id="sC"><div class="top"><h1>주간 리포트</h1></div>
      <div class="card" style="padding:0;overflow:hidden"><div class="limegrad" style="padding:16px"><div style="font-size:17px;font-weight:700">런하우스 크루</div><div style="display:grid;grid-template-columns:1.25fr .75fr 1.35fr;gap:8px;padding-top:12px">${[["15/24", "달린 크루원"], ["2회", "모임"], ["217.8km", "함께 뛴 거리"]].map(([v, t]) => `<div><div class="num" style="font-size:21px;line-height:28px">${v}</div><div style="font-size:12px;font-weight:600">${t}</div></div>`).join("")}</div></div>
      <div style="padding:16px"><div style="font-size:16px;font-weight:700">요즘 뜸해진 분</div>${[["하린", "지난달 5회 → 최근 2주 0회"], ["우진", "지난달 4회 → 최근 2주 0회"]].map(([n, t]) => `<div class="row rest" style="min-height:64px"><span class="av">${n.slice(-1)}</span><div class="grow"><div style="font-size:15px;font-weight:700">${n}</div><div class="cap">${t}</div></div></div>`).join("")}<div class="put on">안부 전하기</div></div></div></div>
    <div class="scr" id="sD"><div class="top"><h1>리그</h1></div>${window.goalCard('<span id="gkm">0</span>', '<span id="gst">1단계</span>', '<span id="gnx"></span>')}<div class="up2 limegrad" id="gup">2단계를 달성했어요</div></div>`;
  const rows = [...document.querySelectorAll("#show .rr")], ats = [...document.querySelectorAll("#show .at")], rests = [...document.querySelectorAll("#show .rest")], segs = [...document.querySelectorAll("#sD .seg i")], scrs = ["sA", "sB", "sC", "sD", "sE"].map($), apps = [...document.querySelectorAll("#sE .apps span")], gots = [...document.querySelectorAll("#sE .got")];

  // 옆면: 둥근 모서리를 따라 판을 세우고 바깥 방향에 맞춰 밝기를 준다
  function edges() {
    phone.querySelectorAll(".side,.key").forEach(e => e.remove());
    const w = phone.offsetWidth, h = phone.offsetHeight, r = 58, out = [], N = 8;
    const add = (x, y, a, len) => { const l = Math.round(48 + 30 * Math.max(0, -Math.sin(a + .5)) + 14 * Math.abs(Math.cos(a))); out.push(`<div class="side" style="height:${len}px;margin:${-len / 2}px 0 0 -9px;background:linear-gradient(90deg,hsl(75 4% ${l - 22}%),hsl(75 5% ${l + 8}%) 22%,hsl(75 4% ${l - 6}%) 60%,hsl(75 4% ${l - 26}%));transform:translate3d(${x}px,${y}px,0) rotateZ(${a}rad) rotateY(90deg)"></div>`); };
    add(w, h / 2, 0, h - 2 * r); add(0, h / 2, Math.PI, h - 2 * r); add(w / 2, h, Math.PI / 2, w - 2 * r); add(w / 2, 0, -Math.PI / 2, w - 2 * r);
    [[w - r, h - r, 0], [r, h - r, 1], [r, r, 2], [w - r, r, 3]].forEach(([cx, cy, q]) => { for (let i = 0; i < N; i++) { const a = (q + (i + .5) / N) * Math.PI / 2; add(cx + r * Math.cos(a), cy + r * Math.sin(a), a, r * Math.PI / 2 / N + 1.2); } });
    [[w + 1.5, h * .33, 92], [-1.5, h * .27, 56], [-1.5, h * .36, 56]].forEach(([x, y, len]) => out.push(`<div class="key" style="height:${len}px;margin:${-len / 2}px 0 0 -4px;left:0;top:0;transform:translate3d(${x}px,${y}px,0) rotateY(90deg)"></div>`));
    phone.insertAdjacentHTML("afterbegin", out.join(""));
  }

  // 제목을 줄 단위로 나눠 원통에 붙은 것처럼 굴린다
  document.querySelectorAll(".copy h1, .copy h2, .get h2, .faq h2").forEach(h => {
    const lines = [[]]; [...h.childNodes].forEach(n => { if (n.nodeName === "BR") lines.push([]); else if (n.nodeName === "SPAN") { lines.at(-1).push(n); lines.push([]); } else lines.at(-1).push(n); });
    h.replaceChildren(...lines.filter(l => l.length).map(l => { const s = document.createElement("span"); s.className = "ln"; s.append(...l); return s; }));
  });
  // 문구들은 한 원통의 면이다. 앞 문구가 위로 돌아 나가는 만큼 다음 문구가 아래에서 돌아 들어온다: [이름, 다음 문구로 넘어가기 시작, 끝]
  const ADD = 1.7;   // 연동 장면의 길이. 이 동안 뒤 장면들의 시간(p)은 3에서 멈춰 있고, 폰 회전과 문구만 r 로 흐른다
  const INTRO = 1.8;   // 검은 화면 클럽 소개의 길이(화면 높이 단위). 아래 숫자는 소개가 끝난 곳이 0이다
  const TURNS = [["s0", -1.72, -1.16], ["s1", -.5, .06], ["c0", .46, 1], ["c1", 2.02, 2.6], ["c9", 4.24, 4.76], ...[["c2", 3.64, 4.08], ["c3", 4.5, 4.98], ["c5", 5.76, 6.18], ["c6", 6.74, 7.24], ["c7", 7.96, 8.5], ["c8", 9.38, 10.04]].map(([n, a, b]) => [n, a + ADD, b + ADD]), ["c4", 99, 100]];
  const MID = id => ["s0", "s1", "c8"].includes(id) || !["c0", "c1"].includes(id) && film.clientWidth > 860, RAD = [];
  // 두 면이 45도에서도 닿지 않는 반지름: 높이의 절반 + 두 문구의 자리 차이
  const radius = () => { const b = TURNS.map(([id]) => { const e = $(id), h = e.offsetHeight; return { h, y: e.offsetTop + (MID(id) ? 0 : h / 2) }; }); b.slice(1).forEach((n, i) => { RAD[i] = (Math.max(n.h, b[i].h) / 2 + Math.max(0, b[i].y - n.y) / 1.41) * 1.06; }); };
  function scenes(p) {
    TURNS.forEach(([id, b, b2], i) => {
      const e = $(id), [, a, a2] = i ? TURNS[i - 1] : ["", -9, -8], base = MID(id) ? "translateY(-50%) " : "";
      const on = still ? p >= (a + a2) / 2 && p < (b + b2) / 2 : p > a && p < b2;
      e.style.visibility = on ? "visible" : "hidden"; e.style.opacity = 1; if (!on) { seen.delete(id); return; }
      if (still) { e.style.transform = base || "none"; return; }
      const tilt = r => Math.min(4, Math.asin(Math.min(1, 9 / r)) * 57.3), from = i ? -tilt(RAD[i - 1]) : 0, to = id === "c4" ? 0 : tilt(RAD[Math.min(i, RAD.length - 1)]);   // 읽는 동안에도 스크롤을 따라 아주 조금씩 돈다
      if (p > a2 - (a2 - a) * .55) decode(id);
      const g = p < a2 ? mix(-90, id === "c4" ? 0 : from, k(a, a2, p)) : p < b ? (id === "c4" ? 0 : mix(from, to, (p - a2) / (b - a2))) : mix(to, 90, k(b, b2, p));
      const R = g < 0 ? RAD[Math.max(0, i - 1)] : RAD[Math.min(i, RAD.length - 1)];
      e.style.transform = g ? `${base}perspective(1200px) translateZ(${-R}px) rotateX(${g}deg) translateZ(${R}px)` : base || "none"; e.style.opacity = Math.pow(Math.max(0, Math.cos(g * Math.PI / 180)), .8) * (i > 3 && film.clientWidth <= 860 ? 1 - k(10, 46, g) : 1);
    });
  }
  // 뒤섞인 글자가 왼쪽부터 제자리를 찾는다. 원래 글자가 자리를 잡고 있어 폭은 흔들리지 않는다
  let ready = still; if (!still) $("s0").classList.add("wait");
  const seen = new Set(), KO = "러닝크루함께달려기록성장시즌거리출석모여우리", EN = "ABCDEFGHKLMNOPRSTUVXYZ", LO = "abcdeghknopqrsuvxyz";
  function decode(id) {
    if (still || !ready || seen.has(id)) return; seen.add(id);
    const big = ["s0", "s1", "c0"].includes(id), els = id === "s0" ? $(id).querySelectorAll("h1 > .ln > span") : $(id).querySelectorAll(big ? ".en, .ln" : ".en");
    [...els].filter(e => !e.querySelector(".en") && !e.dataset.run).forEach((e, n) => {
      const text = e.textContent, set = c => /[가-힣]/.test(c) ? KO : /[A-Z]/.test(c) ? EN : /[a-z]/.test(c) ? LO : "0123456789", pick = c => { const t = set(c); return t[Math.random() * t.length | 0]; };
      e.dataset.run = 1; e.replaceChildren(...[...text].map(c => { if (c === " ") return document.createTextNode(" "); const i = document.createElement("i"), b = document.createElement("b"), u = document.createElement("u"); i.className = "ch"; b.textContent = c; u.textContent = pick(c); u.setAttribute("aria-hidden", "true"); i.append(b, u); return i; }));
      const ch = [...e.querySelectorAll(".ch")], D = id === "s0" ? 1100 : big ? 700 : 500, S = id === "s0" ? 520 : 340, wait = n * (id === "s0" ? 260 : 90), t0 = performance.now(); let tick = 0;
      const step = t => {
        const q = t - t0 - wait, flip = t - tick > 66; if (flip) tick = t; let left = 0;
        ch.forEach((c, i) => { const at = D * i / ch.length, s = q < at ? "" : q < at + S ? "mix" : q < at + S + 260 ? "lock" : "ok"; if (c.dataset.s !== s) c.dataset.s = s; if (s === "mix" && flip) c.lastChild.textContent = pick(c.firstChild.textContent); if (s !== "ok") left++; });
        if (left && seen.has(id)) requestAnimationFrame(step); else { e.textContent = text; delete e.dataset.run; }
      };
      requestAnimationFrame(step);
    });
  }

  let live = null;
  const show = (id, o, y = 0, mid) => { const e = $(id); e.style.opacity = o; e.style.visibility = o < .01 ? "hidden" : "visible"; e.style.transform = `translateY(calc(${mid ? "-50%" : "0px"} + ${y}px))`; };
  const txt = (id, v) => { if ($(id).textContent !== v) $(id).textContent = v; };
  const n1 = v => v.toLocaleString("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  // 정해 둔 지점 사이를 부드럽게 잇는다: [[스크롤, 값], …]
  const kf = (p, a) => { let i = 0; while (i < a.length - 1 && p > a[i + 1][0]) i++; return i === a.length - 1 ? a[i][1] : mix(a[i][1], a[i + 1][1], k(a[i][0], a[i + 1][0], p)); };
  const END = 10.1, comma0 = v => Math.round(v).toLocaleString("ko-KR");

  function draw(q) {
    const r = q - INTRO, p = r < 3 ? r : Math.max(3, r - ADD);
    const W = film.clientWidth, H = film.clientHeight, small = W <= 860;
    // 배경: 혼자 → 둘 → 모두 → 아침
    const o = [k(-.5, .15, p), k(.8, 1.2, p), k(1.5, 1.95, p)];
    vids.forEach((v, i) => { const on = o[i] > .01 && !(i < 2 && o[i + 1] > .99) && p < END; v.style.opacity = o[i]; if (!still) { if (on && v.paused) v.play().catch(() => {}); else if (!on && !v.paused) v.pause(); } });
    if (!still) vids[0].style.transform = `scale(${1 + k(0, 1.3, p) * .08})`;
    $("dim").style.opacity = kf(p, [[2.25, 0], [2.8, .72], [8, .72], [8.4, .56], [9.3, .56], [9.7, .25]]);
    if (still && p < -.2) $("dim").style.opacity = 1;
    const am = k(9.35, 10.05, p); $("morning").style.transform = `translateY(${mix(60, -40, am)}%)`; $("morning").style.visibility = am ? "visible" : "hidden"; $("shade").style.opacity = 1 - am;
    $("brand").style.color = am > .8 ? "#17181A" : ""; $("brand").style.opacity = small && am > .5 ? 0 : k(-1.45, -1.15, p);   // 큰 이름이 넘어가면 왼쪽 위에 자리 잡는다

    const dw = k(-1.78, -1.5, p); $("down").style.opacity = 1 - dw; $("down").style.visibility = dw === 1 ? "hidden" : "visible"; $("down").style.transform = `translate(-50%,${dw * 60}px)`;
    scenes(r);
    const cnt = 1 + Math.round(23 * Math.pow(cl((p - 1.02) / .85), 1.5)); txt("cnt", String(cnt)); txt("cntl", cnt > 1 ? "함께 달려요" : "달려요");
    const cu = 1 - Math.pow(1 - cl((p - 8.14) / .55), 3); txt("tkm", comma0(215000 * cu)); txt("t1", comma0(1460 * cu) + "명+"); txt("t2", comma0(72 * cu) + "팀"); txt("t3", comma0(4300 * cu) + "회+");

    // 거리: 장면이 끝날 때 10km
    const run = cl(q / (END + ADD + INTRO)) * 10; txt("km", run.toFixed(2)); $("rail").style.transform = `scaleX(${run / 10})`; show("dist", 1 - k(9.4, 9.7, p));

    // 쓰던 앱에서 가져와 크루에 넣기
    apps.forEach((e, i) => e.classList.toggle("on", r > 2.62 + i * .06));
    gots.forEach((e, i) => { const a = k(2.98 + i * .16, 3.12 + i * .16, r); e.style.opacity = a; e.style.transform = `translateY(${(1 - a) * 24}px)`; });
    const inn = r > 3.62, tg = gots[0].lastElementChild; tg.classList.toggle("lime", inn); if (tg.textContent !== (inn ? "반영 완료" : "반영 전")) tg.textContent = inn ? "반영 완료" : "반영 전";
    const gd = k(3.64, 3.76, r); $("sEdone").style.opacity = gd; $("sEdone").style.transform = `translateY(${(1 - gd) * 60}px)`;

    // 폰 속 숫자
    let km = BASE; RUNS.forEach((r, i) => { const a = k(3.05 + i * .22, 3.2 + i * .22, p); km += r[1] * a; rows[i].style.opacity = a; rows[i].style.transform = `translateY(${(1 - a) * 24}px)`; });
    const up = km >= 2500; txt("skm", n1(km)); txt("slv", up ? "Lv.4" : "Lv.3"); txt("shi", up ? "5,000" : "2,500");
    $("sbar").style.transform = `scaleX(${up ? (km - 2500) / 2500 : (km - 1000) / 1500})`;
    const pop = k(3.86, 4, p); $("sup").style.opacity = pop; $("sup").style.transform = `translateY(${(1 - pop) * 60}px) scale(${.9 + .1 * pop})`;
    $("slv").style.transform = `scale(${1 + .14 * Math.sin(Math.PI * cl((p - 3.8) / .3))})`; $("slv").style.transformOrigin = "0 60%";

    // 출석: 한 명씩 고르고, 한 번에 넣는다
    let picked = 0; const put = p > 5.62; ats.forEach((e, i) => { const on = p > 5.1 + i * .1; picked += on; e.classList.toggle("on", on); e.classList.toggle("in", put); });
    $("put").classList.toggle("on", picked > 0); txt("put", put ? "출석 완료" : picked ? picked + "명 출석 넣기" : "크루원을 골라 주세요");
    const dn = k(5.62, 5.74, p); $("sdone").style.opacity = dn; $("sdone").style.transform = `translateY(${(1 - dn) * 60}px)`;
    rests.forEach((e, i) => { const a = k(6.12 + i * .1, 6.24 + i * .1, p); e.style.opacity = a; e.style.transform = `translateX(${(1 - a) * 40}px)`; });
    // 시즌 목표: 2단계(550km)를 넘긴다
    const gk = kf(p, [[7.2, 498], [7.7, 562]]), s2 = gk >= 550; txt("gkm", comma0(gk)); txt("gst", s2 ? "2단계" : "1단계"); txt("gnx", s2 ? `3단계까지 ${comma0(1500 - gk)}km` : `2단계까지 ${Math.ceil(550 - gk)}km`);
    segs.forEach((e, i) => { e.style.transform = `scaleX(${[1, cl((gk - 300) / 250), cl((gk - 550) / 950), 0][i]})`; });
    const gu = k(7.6, 7.74, p); $("gup").style.opacity = gu; $("gup").style.transform = `translateY(${(1 - gu) * 60}px)`;

    // 폰: 뒷면으로 들어와 장면마다 한 바퀴 돌며 화면을 바꾸고, 숫자 장면에서 잠시 내려갔다가 정면에서 멈춘다
    const S0 = small ? .8 : .92, land = k(9.35, 10.05, p), en = k(2.3, 3, p);
    const rot = kf(r, [[2.3, -212], [3, -28], [4.22, 12], [4.72, 332], ...[[4.6, 382], [5.05, 698], [6.8, 736], [7.24, 1102], [8, 1072], [9.3, 960], [10.05, 1080]].map(([a, v]) => [a + ADD, v])]), side = still ? (r < 4.5 ? 4 : p < 4.8 ? 0 : p < 7 ? 1 : 3) : rot < 180 ? 4 : rot < 540 ? 0 : rot < 900 ? 1 : 3;
    const ry = still ? 0 : rot, rx = still ? 0 : kf(p, [[2.3, 24], [3, 9], [4.6, 4], [5.05, 8], [6.8, 3], [7.24, 8], [8, 4], [9.3, 22], [10.05, 0]]), rz = still ? 0 : kf(p, [[2.3, -22], [3, 4], [4.6, -4], [5.05, 3], [6.8, -3], [7.24, -4], [8, 3], [9.3, 16], [10.05, 0]]);
    const x = small ? 0 : W * kf(p, [[2.3, .42], [3, .2], [6.8, .2], [7.24, -.2], [8, -.2], [8.4, -.3], [9.3, 0]]);
    const y = H * kf(p, small ? [[2.3, .7], [3, .2], [7.84, .2], [8.2, 1.25], [9.3, 1.1], [10.05, 0]] : [[2.3, .55], [3, 0], [7.84, 0], [8.2, 1.2], [9.3, 1.1], [10.05, 0]]);
    const s = kf(p, [[2.3, .6], [3, S0], [9.35, S0], [10.05, 1]]), away = p > 8.21 && p < 9.3;
    phone.style.opacity = k(2.25, 2.4, p); phone.style.visibility = p < 2.25 || away ? "hidden" : "visible";
    phone.style.transform = land === 1 ? "none" : `translate3d(${x}px,${y}px,0) scale(${s}) rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg)`;
    const near = ((ry % 360) + 540) % 360 - 180;
    $("shadow").style.opacity = away ? 0 : en * mix(.9, .3, land); $("shadow").style.transform = `translate(${x}px,${y + H * .12}px) scale(${mix(.7, 1.15, en) * (.35 + .65 * Math.abs(Math.cos(ry * Math.PI / 180)))},${mix(.9, 1.5, en)})`;
    $("glare").style.backgroundPosition = `${mix(50 + near * 1.6, 108, land)}% 0`;
    const slide = side === 1 ? k(5.9, 6.1, p) : 0;
    scrs.forEach((e, i) => { const on = i === side || (side === 1 && i === 2 && slide > 0); e.style.visibility = on ? "inherit" : "hidden"; });
    scrs[1].style.transform = `translateX(${-30 * slide}%)`; scrs[1].style.opacity = 1 - slide; scrs[2].style.transform = `translateX(${100 - 100 * slide}%)`;
    const open = k(9.82, 10.06, p); $("show").style.opacity = 1 - open; $("show").style.visibility = open === 1 ? "hidden" : "visible";
    const now = land === 1; if (now !== live) { live = now; phone.classList.toggle("live", now); $("p").inert = !now; if (now) dispatchEvent(new Event("resize")); }
    if (p >= 9.4 && !$("qrpop").hidden) { $("qrpop").hidden = true; $("cta").setAttribute("aria-expanded", false); }
    const qs = k(9.95, 10.2, p); $("qrside").style.opacity = qs; $("qrside").style.visibility = qs ? "visible" : "hidden";
    $("cta").classList.toggle("on", (innerWidth > 860 || p > -1.2) && p < 9.4);
  }

  // 휠이 튀어도 부드럽게 따라가되, 멈추면 그리기도 멈춘다
  let cur = 0, want = 0, id = 0;
  const read = () => { want = Math.max(0, (scrollY - track.offsetTop) / film.clientHeight); };
  const loop = () => { cur += (want - cur) * (still ? 1 : .16); if (Math.abs(want - cur) < .0008) cur = want; draw(cur); id = cur === want ? 0 : requestAnimationFrame(loop); };
  const kick = () => { read(); if (!id) id = requestAnimationFrame(loop); };
  addEventListener("scroll", kick, { passive: true });
  film.addEventListener("scroll", () => { film.scrollTop = film.scrollLeft = 0; });   // overflow: clip 을 모르는 브라우저용
  let size = ""; const fit = () => { const n = phone.offsetWidth + "x" + phone.offsetHeight; if (n !== size) { size = n; edges(); } radius(); };
  addEventListener("resize", () => { fit(); kick(); });
  fit(); read(); cur = want; draw(cur);
  if (!still) { let went = 0; const start = () => { if (!went) { went = 1; $("s0").classList.remove("wait"); $("down").classList.remove("wait"); seen.delete("s0"); ready = true; if (!id) draw(cur); } }; (document.fonts?.ready || Promise.resolve()).then(() => setTimeout(start, 250)); setTimeout(start, 1500);
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { threshold: .3 }); document.querySelectorAll(".get h2, .faq h2").forEach(h => { h.classList.add("rl"); io.observe(h); }); }

  // 누르는 느낌: 손가락 자국 + 유리 반사, 안드로이드는 짧은 진동
  const scr = phone.querySelector(".front > .screen");
  scr.addEventListener("pointerdown", e => { if (!live) return; const r = scr.getBoundingClientRect(), t = document.createElement("i"); t.className = "tap"; t.style.left = e.clientX - r.left + "px"; t.style.top = e.clientY - r.top + "px"; scr.append(t); setTimeout(() => t.remove(), 460); try { if (e.target.closest("[data-a]")) navigator.vibrate?.(8); } catch {} });
  phone.addEventListener("pointermove", e => { if (live && e.pointerType === "mouse") { const r = phone.getBoundingClientRect(); $("glare").style.backgroundPosition = `${108 - (e.clientX - r.left) / r.width * 34}% 0`; } });
}
