(function () {
  const $ = (id) => document.getElementById("hx-" + id);
  const NS = "http://www.w3.org/2000/svg";
  const SIMS = [0, 16, 64, 128, 256, 400, 800, 1600];
  const NB = [[-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0]];
  const S = 22, W = Math.sqrt(3) * S, PAD = 32;

  let n = 7, side = "black", show = "search";
  let moves = [], reads = [];   // reads[p] = what the agent thought with p stones on the board
  let view = 0;                 // how many moves are shown, less than moves.length when looking back
  let winPath = null, counted = false, paused = false, hintAt = -1, failed = false;
  let worker = null, job = 0, busy = null, timer = 0;
  let cells = [], focusCell = 0;

  const name = (i) => String.fromCharCode(97 + (i % n)) + (((i / n) | 0) + 1);
  const colour = (ply) => (ply % 2 ? "White" : "Black");
  const sims = () => SIMS[+$("sims").value];
  const pct = (x) => Math.round(x * 100) + "%";
  const yourTurn = () => side !== "watch" && !winPath && colour(moves.length).toLowerCase() === side;

  function stonesAt(v) {
    const b = new Int8Array(n * n);
    for (let k = 0; k < v; k++) b[moves[k]] = k % 2 ? -1 : 1;
    return b;
  }

  // shortest chain joining the two sides of one colour, or null
  function findPath(b, col) {
    const prev = new Map(), queue = [];
    for (let i = 0; i < n; i++) {
      const s = col === 1 ? i : i * n;
      if (b[s] === col) { prev.set(s, -1); queue.push(s); }
    }
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q], r = (i / n) | 0, c = i % n;
      if ((col === 1 ? r : c) === n - 1) {
        const path = [];
        for (let j = i; j !== -1; j = prev.get(j)) path.push(j);
        return path.reverse();
      }
      for (const [dr, dc] of NB) {
        const rr = r + dr, cc = c + dc, j = rr * n + cc;
        if (rr >= 0 && rr < n && cc >= 0 && cc < n && b[j] === col && !prev.has(j)) { prev.set(j, i); queue.push(j); }
      }
    }
    return null;
  }

  // ---- the agent ----

  function stop() {
    clearTimeout(timer);
    if (busy && worker) { worker.terminate(); worker = null; }
    busy = null;
    job++;
  }

  function think(kind) {
    if (!worker) {
      worker = new Worker("hex/worker.js");
      worker.onmessage = onRead;
      worker.onerror = () => { failed = true; stop(); render(); };
    }
    busy = { kind, ply: moves.length, start: Date.now() };
    worker.postMessage({ id: ++job, n, moves, sims: sims() });
    render();
  }

  function onRead({ data }) {
    if (data.id !== job || !busy) return;
    const { kind, ply, start } = busy;
    reads[ply] = data;
    if (data.done && kind === "hint") { busy = null; hintAt = ply; }
    if (data.done && kind === "move") {
      const wait = Math.max(0, (side === "watch" ? 900 : 550) - (Date.now() - start));
      timer = setTimeout(() => { busy = null; play(data.move); }, wait);
    }
    render();
  }

  function next() {
    if (winPath || failed || yourTurn()) return;
    if (side !== "watch") return think("move");
    if (paused) return;
    // the agent always opens the same way, so a random first move keeps the games different
    if (!moves.length) timer = setTimeout(() => play((Math.random() * n * n) | 0), 500);
    else think("move");
  }

  // ---- the game ----

  function play(i) {
    const following = view === moves.length;
    moves.push(i);
    hintAt = -1;
    if (following) view = moves.length;
    winPath = findPath(stonesAt(moves.length), moves.length % 2 ? 1 : -1);
    if (winPath && side !== "watch" && !counted) { counted = true; addScore(colour(moves.length - 1).toLowerCase() === side); }
    render();
    next();
  }

  function rewindTo(v) {
    stop();
    moves.length = v;
    reads.length = Math.min(reads.length, v);
    view = v; winPath = null; hintAt = -1; paused = false;
    render();
    next();
  }

  function newGame() {
    counted = false;
    rewindTo(0);
  }

  function takeBack() {
    if (view < moves.length) return rewindTo(view);
    let v = moves.length - 1;
    while (v > 0 && colour(v).toLowerCase() !== side) v--;
    rewindTo(v);
  }

  function clickCell(i) {
    if (failed || busy || !yourTurn() || view !== moves.length || moves.includes(i)) return;
    play(i);
  }

  function look(v) {
    view = Math.max(0, Math.min(moves.length, v));
    render();
  }

  // ---- score, kept in this browser only ----

  function getScore() {
    try { return JSON.parse(localStorage.getItem("hex-score")) || {}; } catch { return {}; }
  }
  function addScore(won) {
    const s = getScore(), row = s[n] || [0, 0];
    row[won ? 0 : 1]++;
    s[n] = row;
    try { localStorage.setItem("hex-score", JSON.stringify(s)); } catch {}
  }

  // ---- drawing ----

  const centre = (r, c) => [PAD + W / 2 + (c + r / 2) * W, PAD + S + r * 1.5 * S];
  const corner = (r, c, k) => {
    const [x, y] = centre(r, c), a = (Math.PI / 180) * (60 * k - 90);
    return [x + S * Math.cos(a), y + S * Math.sin(a)];
  };
  const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const pts = (list) => list.map((p) => p.map((v) => v.toFixed(2)).join(",")).join(" ");

  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    parent.appendChild(e);
    return e;
  }

  function buildBoard() {
    const svg = $("board"), m = n - 1;
    svg.innerHTML = `<defs>
      <radialGradient id="hx-gb" cx="36%" cy="30%" r="75%"><stop offset="0" class="b0"/><stop offset="1" class="b1"/></radialGradient>
      <radialGradient id="hx-gw" cx="36%" cy="30%" r="80%"><stop offset="0" class="w0"/><stop offset="1" class="w1"/></radialGradient></defs>`;
    const [xEnd, yEnd] = centre(m, m);
    svg.setAttribute("viewBox", `0 0 ${(xEnd + W / 2 + 12).toFixed(1)} ${(yEnd + S + 12).toFixed(1)}`);

    const top = [], right = [mid(corner(0, m, 0), corner(0, m, 1))], bottom = [], left = [mid(corner(m, 0, 3), corner(m, 0, 4))];
    for (let i = 0; i < n; i++) {
      top.push(corner(0, i, 5), corner(0, i, 0));
      right.push(corner(i, m, 1), corner(i, m, 2));
      bottom.push(corner(m, m - i, 2), corner(m, m - i, 3));
      left.push(corner(m - i, 0, 4), corner(m - i, 0, 5));
    }
    top.push(right[0]);
    bottom.push(left[0]);
    for (const p of [left, right]) { el("polyline", { points: pts(p), class: "rim wo" }, svg); el("polyline", { points: pts(p), class: "rim w" }, svg); }
    for (const p of [top, bottom]) { el("polyline", { points: pts(p), class: "rim bo" }, svg); el("polyline", { points: pts(p), class: "rim b" }, svg); }

    cells = [];
    for (let i = 0; i < n * n; i++) {
      const r = (i / n) | 0, c = i % n, [x, y] = centre(r, c);
      const g = el("g", { class: "cell", "data-i": i, role: "button", tabindex: -1 }, svg);
      el("polygon", { points: pts([0, 1, 2, 3, 4, 5].map((k) => corner(r, c, k))), class: "hex" }, g);
      const heat = el("circle", { cx: x, cy: y, r: S * 0.8, class: "heat" }, g);
      const text = el("text", { x, y, class: "share" }, g);
      el("circle", { cx: x, cy: y, r: S * 0.8, class: "ring" }, g);
      el("circle", { cx: x, cy: y, r: S * 0.68, class: "stone" }, g);
      el("circle", { cx: x, cy: y, r: S * 0.17, class: "dot" }, g);
      cells.push({ g, heat, text });
    }
    for (let i = 0; i < n; i++) {
      const [x, y] = centre(0, i), [x2, y2] = centre(i, 0);
      el("text", { x: x + 5, y: y - S - 14, class: "coord" }, svg).textContent = String.fromCharCode(97 + i);
      el("text", { x: x2 - W / 2 - 15, y: y2 + 5, class: "coord" }, svg).textContent = i + 1;
    }
    el("polyline", { id: "hx-line", pathLength: 1, class: "line" }, svg);
    focusCell = (n * n - 1) / 2;
  }

  function render() {
    const live = view === moves.length, b = stonesAt(view);
    const canPlay = live && !busy && yourTurn() && !failed;
    const ahead = live && (busy || hintAt === view);
    const read = ahead ? reads[view] : reads[view - 1];
    const values = read && show !== "off" ? (show === "search" && read.visits) || read.prior : null;
    const ended = live && winPath;

    $("root").dataset.turn = colour(view).toLowerCase();
    cells.forEach(({ g, heat, text }, i) => {
      const share = values && !b[i] && !ended ? values[i] : 0;
      g.setAttribute("class", ["cell", b[i] === 1 && "black", b[i] === -1 && "white", !b[i] && canPlay && "open",
        i === moves[view - 1] && !ended && "last", hintAt === view && live && read && i === read.move && "hint"].filter(Boolean).join(" "));
      g.setAttribute("aria-label", `${name(i)}, ${b[i] ? (b[i] === 1 ? "Black" : "White") : "empty"}`);
      g.setAttribute("tabindex", i === focusCell ? 0 : -1);
      heat.style.transform = `scale(${share > 0.01 ? Math.sqrt(share) * 0.8 + 0.2 : 0})`;
      text.textContent = share >= 0.05 ? pct(share) : "";
    });

    const line = $("line");
    line.setAttribute("points", ended ? pts(winPath.map((i) => centre((i / n) | 0, i % n))) : "");
    line.setAttribute("class", ended ? `line on ${moves.length % 2 ? "onblack" : "onwhite"}` : "line");

    renderText(live, ended, read, ahead);
    renderChart(live);

    const back = $("back"), hint = $("hint");
    back.textContent = live ? "Take back" : "Play from here";
    back.disabled = live && (side === "watch" || !moves.some((_, k) => colour(k).toLowerCase() === side));
    hint.textContent = side !== "watch" ? "Hint" : paused ? "Resume" : "Pause";
    hint.disabled = side === "watch" ? !!winPath : !canPlay || hintAt === view;
    $("prev").disabled = view === 0;
    $("next").disabled = live;
    $("simsval").textContent = sims() ? `${sims().toLocaleString("en-US")} searches per move` : "no search, network only";
    const row = getScore()[n] || [0, 0];
    $("score").textContent = row[0] + row[1] ? `${n}×${n}: you ${row[0]}, AlphaZero ${row[1]}` : "";
  }

  function renderText(live, ended, read, ahead) {
    let t, d = "";
    const last = moves[view - 1];
    if (failed) t = "The agent didn't load. Try refreshing the page.";
    else if (ended) {
      const who = colour(moves.length - 1);
      t = side === "watch" ? `${who} wins in ${moves.length} moves.`
        : who.toLowerCase() === side ? `You win in ${moves.length} moves.` : `AlphaZero wins in ${moves.length} moves.`;
      d = "Step back through the moves to see where it turned.";
    } else if (!live) t = view ? `Move ${view} of ${moves.length}: ${colour(view - 1)} ${name(last)}` : "Empty board";
    else if (busy) t = busy.kind === "hint" ? "Looking for your best move…" : side === "watch" ? `${colour(view)} is thinking…` : "AlphaZero is thinking…";
    else if (side === "watch") t = paused ? "Paused." : "Starting with a random move…";
    else t = hintAt === view ? `It would play ${name(read.move)} here.` : `Your move. You're ${colour(view)}.`;

    if (!d && read && show !== "off") {
      const m = ahead ? read.move : last, v = show === "search" && read.visits;
      d = v ? `${read.sims.toLocaleString("en-US")} searches, ${pct(v[m])} of them through ${name(m)}`
        : `The network alone gives ${name(m)} ${pct(read.prior[m])}`;
    }
    if (!moves.length && side === "black" && !busy && !failed && !d) d = "Pick any cell. Moving first, you can always force a win if you find it.";
    $("status").textContent = t;
    $("detail").textContent = d;
  }

  function renderChart(live) {
    const w = 320, h = 84, span = Math.max(10, moves.length);
    const x = (p) => 4 + (p / span) * (w - 8), y = (v) => 4 + (1 - v) * (h - 8);
    const line = [];
    reads.forEach((r, p) => { if (r) line.push([p, r.black]); });
    if (winPath) line.push([moves.length, moves.length % 2 ? 1 : 0]);
    const shown = line.filter(([p]) => p <= view).pop();

    let out = `<line class="half" x1="4" x2="${w - 4}" y1="${h / 2}" y2="${h / 2}"/>`;
    if (line.length) {
      out += `<polyline class="val" points="${pts(line.map(([p, v]) => [x(p), y(v)]))}"/>`;
      out += `<line class="now" x1="${x(view)}" x2="${x(view)}" y1="2" y2="${h - 2}"/>`;
      if (shown) out += `<circle class="pt" r="3.5" cx="${x(shown[0])}" cy="${y(shown[1])}"/>`;
    }
    $("chart").innerHTML = out;

    const v = shown ? shown[1] : 0.5;
    $("bar").style.width = v * 100 + "%";
    // never claim 100% until someone has actually connected
    const over = winPath && live, p = over ? v * 100 : Math.max(1, Math.min(99, Math.round(v * 100)));
    $("pb").textContent = shown ? `Black ${p}%` : "Black";
    $("pw").textContent = shown ? `White ${100 - p}%` : "White";

    const list = $("moves");
    list.innerHTML = moves.map((m, k) => `<button type="button" data-v="${k + 1}" class="${k % 2 ? "w" : "b"}${k + 1 === view ? " on" : ""}" aria-label="Move ${k + 1}, ${colour(k)} ${name(m)}">${name(m)}</button>`).join("")
      || `<span>Moves show up here.</span>`;
    const on = list.querySelector(".on");
    if (on) list.scrollLeft = on.offsetLeft - list.clientWidth / 2;
  }

  // ---- controls ----

  function segment(id, pick) {
    const buttons = [...$(id).children];
    buttons.forEach((b) => b.onclick = () => {
      buttons.forEach((o) => o.setAttribute("aria-pressed", o === b));
      pick(b.dataset.v);
    });
  }
  segment("size", (v) => { n = +v; stop(); moves = []; reads = []; view = 0; winPath = null; buildBoard(); newGame(); });
  segment("side", (v) => { side = v; newGame(); });
  segment("show", (v) => { show = v; render(); });
  $("sims").oninput = render;
  $("new").onclick = newGame;
  $("back").onclick = takeBack;
  $("hint").onclick = () => {
    if (side !== "watch") return think("hint");
    paused = !paused;
    stop();
    render();
    next();
  };
  $("prev").onclick = () => look(view - 1);
  $("next").onclick = () => look(view + 1);
  $("moves").onclick = (e) => { if (e.target.dataset.v) look(+e.target.dataset.v); };
  $("chart").onclick = (e) => {
    const box = $("chart").getBoundingClientRect();
    look(Math.round(((e.clientX - box.left) / box.width) * Math.max(10, moves.length)));
  };

  $("board").addEventListener("click", (e) => {
    const g = e.target.closest(".cell");
    if (g) { focusCell = +g.dataset.i; clickCell(focusCell); }
  });
  $("board").addEventListener("keydown", (e) => {
    const r = (focusCell / n) | 0, c = focusCell % n;
    const to = { ArrowUp: [r - 1, c], ArrowDown: [r + 1, c], ArrowLeft: [r, c - 1], ArrowRight: [r, c + 1] }[e.key];
    if (to) {
      e.preventDefault();
      if (to[0] < 0 || to[0] >= n || to[1] < 0 || to[1] >= n) return;
      focusCell = to[0] * n + to[1];
      render();
      cells[focusCell].g.focus();
    } else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); clickCell(focusCell); }
  });

  buildBoard();
  render();
})();
