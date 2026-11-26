const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const W = 1280;
const H = 720;
const FONT = 'Fredoka, "Trebuchet MS", Verdana, sans-serif';
const FAIL_Y = 688;
const TABLE_Y = 492;

const FLAVORS = [
  { name: "Fresa", color: "#ff3d6e", dark: "#b01245", light: "#ffd0dc" },
  { name: "Naranja", color: "#ff8a1e", dark: "#c25400", light: "#ffe0c2" },
  { name: "Mango", color: "#ffd23f", dark: "#a97908", light: "#fff3bf" },
  { name: "Lima", color: "#3dcf6e", dark: "#157a3a", light: "#d8ffe6" },
  { name: "Arándano", color: "#3d8bff", dark: "#1d4e9c", light: "#dceaff" },
  { name: "Uva", color: "#b06bff", dark: "#6b21a8", light: "#f0ddff" },
];

const UNLOCK_AT = [0, 0, 0, 800, 1800, 3000];
const MILK_SLOTS = [
  [-24, 6],
  [2, 10],
  [24, 5],
  [-12, 16],
  [14, 18],
];

const store = {
  get() {
    try {
      return Number(localStorage.getItem("frutilupis-best")) || 0;
    } catch {
      return 0;
    }
  },
  set(value) {
    try {
      localStorage.setItem("frutilupis-best", String(value));
    } catch {
      /* el récord se queda en esta partida */
    }
  },
};

const ui = { buttons: [] };
const motes = Array.from({ length: 28 }, () => ({
  x: Math.random() * W,
  y: Math.random() * 480,
  r: 1.2 + Math.random() * 2.4,
  speed: 10 + Math.random() * 18,
  phase: Math.random() * Math.PI * 2,
  color: ["#ffffff", "#ffd4ea", "#fff1b8", "#d9f2ff", "#e6ddff"][Math.floor(Math.random() * 5)],
}));

const game = {
  mode: "menu",
  time: 0,
  score: 0,
  best: store.get(),
  prevBest: store.get(),
  record: false,
  lives: 3,
  combo: 0,
  bestCombo: 0,
  loops: [],
  ambient: [],
  particles: [],
  floaters: [],
  sinks: [],
  bowls: [],
  grabbed: null,
  pointer: { x: W / 2, y: H / 2, down: false },
  shake: 0,
  mercy: 0,
  ending: 0,
  paused: false,
  spawnTimer: 0.3,
  ambientTimer: 0.2,
  shownUnlock: 3,
  toast: null,
  flash: null,
  heartScale: [1, 1, 1],
  muted: false,
  celebrated: false,
};

function layoutBowls() {
  const left = 128;
  const right = W - 128;
  game.bowls = FLAVORS.map((flavor, i) => ({
    flavor,
    flavorIndex: i,
    x: left + ((right - left) * i) / (FLAVORS.length - 1),
    y: 586,
    rx: 86,
    phase: i * 0.8,
    bounce: 0,
    hello: 0,
    collected: 0,
  }));
}

layoutBowls();

let audioCtx = null;

function ensureAudio() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  if (!audioCtx) audioCtx = new AudioContext();
  if (audioCtx.state === "suspended") audioCtx.resume();
}

function tone(freq, dur, type, gain, delay = 0) {
  if (!audioCtx || game.muted) return;
  const t0 = audioCtx.currentTime + delay;
  const osc = audioCtx.createOscillator();
  const amp = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  amp.gain.setValueAtTime(0.0001, t0);
  amp.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.015);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(amp);
  amp.connect(audioCtx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function sfxStart() {
  tone(523, 0.12, "triangle", 0.05);
  tone(659, 0.14, "sine", 0.05, 0.08);
  tone(784, 0.18, "sine", 0.04, 0.16);
}

function sfxCorrect() {
  const step = Math.min(game.combo, 10);
  const base = 494 * 2 ** (step / 12);
  tone(base, 0.1, "sine", 0.06);
  tone(base * 1.25, 0.14, "triangle", 0.045, 0.05);
}

function sfxWrong() {
  tone(196, 0.16, "triangle", 0.05);
  tone(146, 0.22, "sine", 0.04, 0.06);
}

function sfxUnlock() {
  [523, 659, 784, 1046].forEach((freq, i) => tone(freq, 0.16, "sine", 0.05, i * 0.07));
}

function fitCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function eventPos(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) * W) / rect.width,
    y: ((event.clientY - rect.top) * H) / rect.height,
  };
}

function roundRect(x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function unlockedCount() {
  let count = 0;
  for (const score of UNLOCK_AT) {
    if (game.score >= score) count += 1;
  }
  return count;
}

function nextUnlock() {
  const count = unlockedCount();
  if (count >= FLAVORS.length) return null;
  return {
    flavor: FLAVORS[count],
    left: UNLOCK_AT[count] - game.score,
  };
}

function makeLoop(flavorIndex, x) {
  const r = 27 + Math.random() * 7;
  return {
    flavorIndex,
    x: x ?? 100 + Math.random() * (W - 200),
    y: -46 - Math.random() * 80,
    r,
    rot: Math.random() * Math.PI * 2,
    spin: (Math.random() < 0.5 ? -1 : 1) * (0.7 + Math.random() * 1.1),
    phase: Math.random() * Math.PI * 2,
    specks: Array.from({ length: 6 }, () => ({
      a: Math.random() * Math.PI * 2,
      d: r * (0.6 + Math.random() * 0.26),
      s: 1.1 + Math.random() * 1.5,
    })),
  };
}

function spawnX() {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const x = 110 + Math.random() * (W - 220);
    const crowded = game.loops.some((loop) => Math.abs(loop.x - x) < 78 && loop.y < 120);
    if (!crowded) return x;
  }
  return 110 + Math.random() * (W - 220);
}

function burst(x, y, color, count = 14, speed = 220) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const velocity = speed * (0.35 + Math.random() * 0.75);
    game.particles.push({
      x,
      y,
      vx: Math.cos(angle) * velocity,
      vy: Math.sin(angle) * velocity - 70,
      g: 520,
      life: 0.45 + Math.random() * 0.4,
      max: 0.85,
      r: 2 + Math.random() * 4.2,
      color: Math.random() < 0.45 ? "#fffdf8" : color,
      rot: Math.random() * Math.PI,
      square: Math.random() < 0.35,
    });
  }
}

function floater(text, x, y, color) {
  game.floaters.push({ text, x, y, life: 0.95, max: 0.95, color });
}

function toast(text) {
  game.toast = { text, t: 2.3, max: 2.3 };
}

function checkUnlock() {
  const count = unlockedCount();
  if (count > game.shownUnlock) {
    const flavor = FLAVORS[count - 1];
    game.bowls[count - 1].hello = 1;
    game.shownUnlock = count;
    toast(`¡Nuevo sabor: ${flavor.name}!`);
    sfxUnlock();
    burst(game.bowls[count - 1].x, game.bowls[count - 1].y, flavor.color, 22, 280);
  }
}

function onScore(loop, bowl) {
  game.combo += 1;
  game.bestCombo = Math.max(game.bestCombo, game.combo);
  const points = 100 * game.combo;
  game.score += points;
  if (game.score > game.best) {
    game.record = game.score > game.prevBest;
    game.best = game.score;
    store.set(game.best);
  }
  bowl.bounce = 18;
  game.flash = { color: "rgba(255,255,255,0.28)", a: 0.28 };
  game.sinks.push({
    flavorIndex: loop.flavorIndex,
    x: loop.x,
    y: loop.y,
    tx: bowl.x,
    ty: bowl.y + 8,
    r: loop.r,
    rot: loop.rot,
    t: 0,
    dur: 0.32,
    specks: loop.specks,
  });
  burst(bowl.x, bowl.y, bowl.flavor.color, 18, 240);
  floater(`+${points}`, loop.x, loop.y - 20, bowl.flavor.dark);
  if (game.combo === 5) toast("¡Combo delicioso!");
  if (game.combo > 0 && game.combo % 10 === 0) toast("¡Racha de Frutilupis!");
  sfxCorrect();
  checkUnlock();
}

function onFail(loop, kind) {
  if (game.mode !== "play" || game.ending) return;
  game.combo = 0;
  burst(loop.x, loop.y, kind === "wrong" ? "#ff6b8a" : "#f0c9a0", 16, 180);
  floater(kind === "wrong" ? "¡Otro color!" : "¡Se cayó!", loop.x, Math.min(loop.y, 640), "#d1255c");
  if (game.mercy > 0) return;
  game.lives = Math.max(0, game.lives - 1);
  game.heartScale[game.lives] = 1.75;
  game.mercy = 0.45;
  game.shake = 12;
  game.flash = { color: "rgba(255, 80, 110, 0.28)", a: 0.28 };
  sfxWrong();
  if (game.lives <= 0) {
    game.ending = 0.9;
    game.grabbed = null;
    game.paused = false;
  }
}

function releaseGrab() {
  const loop = game.grabbed;
  if (!loop) return;
  game.grabbed = null;
  const bowl = bowlAt(loop.x, loop.y);
  if (!bowl) return;
  const index = game.loops.indexOf(loop);
  if (index >= 0) game.loops.splice(index, 1);
  if (bowl.flavorIndex >= unlockedCount()) {
    loop.y = Math.min(loop.y, bowl.y - 110);
    game.loops.push(loop);
    floater("¡Pronto!", loop.x, loop.y - 24, "#7a4e86");
    return;
  }
  if (bowl.flavorIndex === loop.flavorIndex) onScore(loop, bowl);
  else onFail(loop, "wrong");
}

function startGame() {
  game.mode = "play";
  game.score = 0;
  game.lives = 3;
  game.combo = 0;
  game.bestCombo = 0;
  game.loops = [];
  game.ambient = [];
  game.particles = [];
  game.floaters = [];
  game.sinks = [];
  game.grabbed = null;
  game.shake = 0;
  game.mercy = 0.4;
  game.ending = 0;
  game.paused = false;
  game.spawnTimer = 0.15;
  game.shownUnlock = 3;
  game.toast = null;
  game.flash = null;
  game.heartScale = [1, 1, 1];
  game.record = false;
  game.prevBest = game.best;
  game.celebrated = false;
  for (const bowl of game.bowls) {
    bowl.collected = 0;
    bowl.bounce = 0;
    bowl.hello = 0;
  }
  const first = makeLoop(Math.floor(Math.random() * 3), spawnX());
  first.y = 96;
  game.loops.push(first);
  sfxStart();
}

function bowlAt(x, y) {
  let best = null;
  let bestDistance = 1;
  for (const bowl of game.bowls) {
    const dx = (x - bowl.x) / (bowl.rx * 1.25);
    const dy = (y - bowl.y) / 78;
    const distance = dx * dx + dy * dy;
    if (distance <= 1 && distance < bestDistance) {
      best = bowl;
      bestDistance = distance;
    }
  }
  return best;
}

function loopAt(x, y) {
  for (let i = game.loops.length - 1; i >= 0; i -= 1) {
    const loop = game.loops[i];
    const dx = x - loop.x;
    const dy = y - loop.y;
    const reach = loop.r + 14;
    if (dx * dx + dy * dy <= reach * reach) return loop;
  }
  return null;
}

function updateList(list, dt, step) {
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (step(list[i], dt)) list.splice(i, 1);
  }
}

function update(dt) {
  game.time += dt;
  game.shake = Math.max(0, game.shake - dt * 22);
  game.mercy = Math.max(0, game.mercy - dt);
  for (let i = 0; i < game.heartScale.length; i += 1) {
    game.heartScale[i] += (1 - game.heartScale[i]) * Math.min(1, dt * 7);
  }
  if (game.flash) {
    game.flash.a -= dt * 1.4;
    if (game.flash.a <= 0) game.flash = null;
  }
  if (game.toast) {
    game.toast.t -= dt;
    if (game.toast.t <= 0) game.toast = null;
  }
  for (const bowl of game.bowls) {
    bowl.bounce = Math.max(0, bowl.bounce - dt * 42);
    bowl.hello = Math.max(0, bowl.hello - dt * 0.8);
  }

  updateList(game.particles, dt, (particle) => {
    particle.life -= dt;
    if (particle.life <= 0) return true;
    particle.vy += particle.g * dt;
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.rot += dt * 5;
    return false;
  });

  updateList(game.floaters, dt, (item) => {
    item.life -= dt;
    item.y -= 36 * dt;
    return item.life <= 0;
  });

  updateList(game.sinks, dt, (sink) => {
    sink.t += dt;
    sink.rot += dt * 2;
    if (sink.t < sink.dur) return false;
    game.bowls[sink.flavorIndex].collected += 1;
    return true;
  });

  if (game.mode !== "play") {
    updateAmbient(dt);
    return;
  }

  if (game.paused) return;

  if (game.ending) {
    game.ending -= dt;
    if (game.ending <= 0) {
      game.mode = "over";
      if (game.record && !game.celebrated) {
        game.celebrated = true;
        for (let i = 0; i < 6; i += 1) {
          burst(160 + i * 190, 180, FLAVORS[i].color, 16, 320);
        }
      }
    }
    return;
  }

  const active = unlockedCount();
  const spawnEvery = Math.max(0.72, 1.9 - game.score / 3800);
  const maxAlive = game.score < 250 ? 1 : Math.min(6, 2 + Math.floor((game.score - 250) / 700));
  game.spawnTimer -= dt;
  if (game.spawnTimer <= 0 && game.loops.length < maxAlive) {
    game.loops.push(makeLoop(Math.floor(Math.random() * active), spawnX()));
    game.spawnTimer = spawnEvery * (0.82 + Math.random() * 0.4);
  }

  const speed = 64 + Math.min(150, game.score / 20);
  for (let i = game.loops.length - 1; i >= 0; i -= 1) {
    const loop = game.loops[i];
    if (loop === game.grabbed) {
      loop.x = game.pointer.x;
      loop.y = game.pointer.y;
      loop.rot += dt * 0.6;
      continue;
    }
    loop.y += speed * dt;
    loop.x += Math.sin(game.time * 1.15 + loop.phase) * 16 * dt;
    loop.rot += loop.spin * dt;
    if (loop.y > FAIL_Y) {
      game.loops.splice(i, 1);
      onFail(loop, "miss");
    }
  }
}

function updateAmbient(dt) {
  game.ambientTimer -= dt;
  if (game.ambientTimer <= 0 && game.ambient.length < 7) {
    const leftSide = Math.random() < 0.5;
    const x = leftSide ? 48 + Math.random() * 150 : W - 198 + Math.random() * 150;
    game.ambient.push(makeLoop(Math.floor(Math.random() * FLAVORS.length), x));
    game.ambientTimer = 0.55 + Math.random() * 0.45;
  }
  for (let i = game.ambient.length - 1; i >= 0; i -= 1) {
    const loop = game.ambient[i];
    loop.y += 78 * dt;
    loop.rot += loop.spin * dt;
    if (loop.y > 660) {
      burst(loop.x, 640, FLAVORS[loop.flavorIndex].color, 8, 120);
      game.ambient.splice(i, 1);
    }
  }
}

function drawBackground() {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#fff7fb");
  sky.addColorStop(0.42, "#ffe4f2");
  sky.addColorStop(0.72, "#fff4e4");
  sky.addColorStop(1, "#f8d7b0");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  const sun = ctx.createRadialGradient(1040, 70, 10, 1040, 90, 180);
  sun.addColorStop(0, "rgba(255, 244, 190, 0.95)");
  sun.addColorStop(1, "rgba(255, 244, 190, 0)");
  ctx.fillStyle = sun;
  ctx.beginPath();
  ctx.arc(1040, 78, 180, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
  for (let y = 36; y < TABLE_Y - 20; y += 54) {
    const offset = (Math.floor(y / 54) % 2) * 27;
    for (let x = offset; x < W; x += 54) {
      ctx.beginPath();
      ctx.arc(x, y, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  for (const mote of motes) {
    const y = (mote.y + game.time * mote.speed) % 500;
    const x = mote.x + Math.sin(game.time + mote.phase) * 10;
    ctx.globalAlpha = 0.35 + Math.sin(game.time * 2 + mote.phase) * 0.15;
    ctx.fillStyle = mote.color;
    ctx.beginPath();
    ctx.arc(x, y, mote.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  ctx.fillStyle = "#ff8fb8";
  for (let x = 0; x < W; x += 40) {
    ctx.fillStyle = (x / 40) % 2 === 0 ? "#ff8fb8" : "#fffdfb";
    ctx.fillRect(x, TABLE_Y, 40, 34);
  }

  const wood = ctx.createLinearGradient(0, TABLE_Y + 34, 0, H);
  wood.addColorStop(0, "#f0c48a");
  wood.addColorStop(0.12, "#e0a15c");
  wood.addColorStop(1, "#b56a38");
  ctx.fillStyle = wood;
  ctx.fillRect(0, TABLE_Y + 34, W, H - TABLE_Y - 34);
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  ctx.fillRect(0, TABLE_Y + 34, W, 8);

  ctx.strokeStyle = "rgba(120, 64, 28, 0.16)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 7; i += 1) {
    const y = TABLE_Y + 70 + i * 24;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(280, y - 8, 760, y + 10, W, y - 4);
    ctx.stroke();
  }
}

function drawRing(x, y, r, rot, flavor, specks, opt = {}) {
  const squash = opt.squash || 1;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale((opt.scale || 1) * squash, (opt.scale || 1) / squash);
  ctx.globalAlpha = opt.alpha == null ? 1 : opt.alpha;
  if (opt.glow) {
    ctx.shadowColor = flavor.color;
    ctx.shadowBlur = 20;
  }

  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.arc(0, 0, r * 0.46, 0, Math.PI * 2, true);
  const glaze = ctx.createLinearGradient(-r, -r, r, r);
  glaze.addColorStop(0, "#fff");
  glaze.addColorStop(0.18, flavor.light);
  glaze.addColorStop(0.55, flavor.color);
  glaze.addColorStop(1, flavor.dark);
  ctx.fillStyle = glaze;
  ctx.fill("evenodd");

  ctx.lineWidth = Math.max(1.5, r * 0.06);
  ctx.strokeStyle = "rgba(255,255,255,0.45)";
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.98, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "rgba(255,255,255,0.9)";
  ctx.lineWidth = r * 0.13;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.76, -2.55, -0.65);
  ctx.stroke();

  if (specks) {
    ctx.fillStyle = "rgba(255,255,255,0.88)";
    for (const speck of specks) {
      ctx.beginPath();
      ctx.arc(Math.cos(speck.a) * speck.d, Math.sin(speck.a) * speck.d, speck.s, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawLoopShadow(loop) {
  const height = Math.max(0, 650 - loop.y);
  const alpha = Math.max(0.06, 0.22 - height / 980);
  const rx = loop.r * (0.42 + (1 - Math.min(height, 650) / 650) * 0.4);
  ctx.fillStyle = `rgba(90, 48, 28, ${alpha})`;
  ctx.beginPath();
  ctx.ellipse(loop.x, 662, rx, 8, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawBowl(bowl) {
  const locked = game.mode === "play" && bowl.flavorIndex >= unlockedCount();
  const held = game.grabbed;
  const targeted = held && held.flavorIndex === bowl.flavorIndex && !locked;
  const hovered = held && bowlAt(held.x, held.y) === bowl;
  const pulse = 1 + Math.sin(game.time * 2.2 + bowl.phase) * 0.012;
  const pop = pulse + bowl.hello * 0.08 + (targeted ? 0.045 + Math.sin(game.time * 9) * 0.018 : 0);

  ctx.save();
  ctx.translate(bowl.x, bowl.y - bowl.bounce);
  ctx.scale(pop, pop);
  ctx.globalAlpha = locked ? 0.72 : 1;

  ctx.fillStyle = "rgba(92, 48, 24, 0.18)";
  ctx.beginPath();
  ctx.ellipse(0, 78, bowl.rx * 0.72, 11, 0, 0, Math.PI * 2);
  ctx.fill();

  if (targeted) {
    ctx.save();
    ctx.shadowColor = bowl.flavor.color;
    ctx.shadowBlur = 28;
    ctx.fillStyle = bowl.flavor.light;
    ctx.beginPath();
    ctx.ellipse(0, 4, bowl.rx + 8, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const body = ctx.createLinearGradient(-bowl.rx, 0, bowl.rx, 70);
  body.addColorStop(0, "#ffffff");
  body.addColorStop(0.42, bowl.flavor.light);
  body.addColorStop(1, bowl.flavor.color);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-bowl.rx, 6);
  ctx.bezierCurveTo(-bowl.rx * 0.96, 48, -bowl.rx * 0.42, 74, 0, 74);
  ctx.bezierCurveTo(bowl.rx * 0.42, 74, bowl.rx * 0.96, 48, bowl.rx, 6);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = bowl.flavor.dark;
  ctx.stroke();

  ctx.save();
  ctx.clip();
  const wave = Math.sin(game.time * 3 + bowl.phase) * 3;
  ctx.fillStyle = "#fffefb";
  ctx.fillRect(-bowl.rx, 28 + wave, bowl.rx * 2, 80);
  ctx.fillStyle = bowl.flavor.light;
  ctx.globalAlpha = locked ? 0.3 : 0.55;
  ctx.fillRect(-bowl.rx, 34 + wave, bowl.rx * 2, 80);
  ctx.globalAlpha = locked ? 0.72 : 1;
  ctx.restore();

  ctx.beginPath();
  ctx.ellipse(0, 8, bowl.rx, 28, 0, 0, Math.PI * 2);
  const rim = ctx.createLinearGradient(-bowl.rx, -20, bowl.rx, 30);
  rim.addColorStop(0, "#ffffff");
  rim.addColorStop(0.5, bowl.flavor.light);
  rim.addColorStop(1, bowl.flavor.color);
  ctx.fillStyle = rim;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = hovered && !targeted ? "#d1255c" : bowl.flavor.dark;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(0, 11, bowl.rx * 0.7, 16, 0, 0, Math.PI * 2);
  const milk = ctx.createLinearGradient(0, -6, 0, 28);
  milk.addColorStop(0, "#ffffff");
  milk.addColorStop(0.55, "#fffaf3");
  milk.addColorStop(1, bowl.flavor.light);
  ctx.fillStyle = milk;
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.95)";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.85)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(-8, 6 + wave * 0.25, bowl.rx * 0.28, 4.5, -0.2, Math.PI * 1.05, Math.PI * 1.9);
  ctx.stroke();

  const shown = Math.min(MILK_SLOTS.length, bowl.collected);
  if (shown > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, 11, bowl.rx * 0.62, 14, 0, 0, Math.PI * 2);
    ctx.clip();
    for (let i = 0; i < shown; i += 1) {
      const spread = (i - (shown - 1) / 2) * 18;
      drawRing(spread, 12, shown === 1 ? 11 : 8, game.time * 0.5 + i, bowl.flavor, null);
    }
    ctx.restore();
  }

  ctx.globalAlpha = 1;
  ctx.font = `700 20px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 5;
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(255,255,255,0.92)";
  ctx.strokeText(bowl.flavor.name, 0, 48);
  ctx.fillStyle = bowl.flavor.dark;
  ctx.fillText(bowl.flavor.name, 0, 48);

  if (locked) {
    roundRect(-36, 64, 72, 22, 11);
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.fill();
    ctx.font = `700 13px ${FONT}`;
    ctx.fillStyle = "#8a4d78";
    ctx.fillText("Pronto", 0, 75);
  } else if (bowl.collected > 0) {
    ctx.font = `700 14px ${FONT}`;
    ctx.fillStyle = bowl.flavor.dark;
    ctx.fillText(`×${bowl.collected}`, 0, 70);
  }

  ctx.restore();
}

function drawHeart(x, y, alive, scale) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.moveTo(0, 14);
  ctx.bezierCurveTo(-28, -2, -16, -24, 0, -10);
  ctx.bezierCurveTo(16, -24, 28, -2, 0, 14);
  ctx.closePath();
  if (alive) {
    const gradient = ctx.createLinearGradient(-16, -18, 16, 16);
    gradient.addColorStop(0, "#ff8fab");
    gradient.addColorStop(1, "#ff2f63");
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.beginPath();
    ctx.ellipse(-7, -6, 4, 3, -0.6, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = "#e7c2ce";
    ctx.fill();
    ctx.strokeStyle = "#c47b93";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-4, -2);
    ctx.lineTo(5, 6);
    ctx.moveTo(5, -2);
    ctx.lineTo(-4, 6);
    ctx.stroke();
  }
  ctx.restore();
}

function drawColorWord(text, x, y, size) {
  ctx.font = `700 ${size}px ${FONT}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  const widths = [...text].map((char) => ctx.measureText(char).width);
  const total = widths.reduce((sum, width) => sum + width, 0);
  let cursor = x - total / 2;
  [...text].forEach((char, index) => {
    const flavor = FLAVORS[index % FLAVORS.length];
    const bob = Math.sin(game.time * 3 + index * 0.45) * (size > 40 ? 7 : 3);
    ctx.lineWidth = size * 0.16;
    ctx.strokeStyle = "#fff";
    ctx.strokeText(char, cursor, y + bob);
    ctx.fillStyle = flavor.color;
    ctx.fillText(char, cursor, y + bob);
    cursor += widths[index];
  });
}

function drawLupi(x, y, mood) {
  const blink = Math.sin(game.time * 0.9) > 0.96;
  ctx.save();
  ctx.translate(x, y + Math.sin(game.time * 2.4) * 4);
  ctx.shadowColor = "rgba(120, 40, 70, 0.16)";
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 8;
  roundRect(-34, -46, 68, 92, 14);
  ctx.fillStyle = "#fffdfb";
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#ff7aa8";
  ctx.stroke();

  roundRect(-26, -58, 52, 18, 8);
  ctx.fillStyle = "#ff6b9d";
  ctx.fill();

  ctx.strokeStyle = "#7ed957";
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(14, -56);
  ctx.lineTo(26, -86);
  ctx.stroke();
  ctx.fillStyle = "#b8f28a";
  ctx.beginPath();
  ctx.arc(26, -88, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowColor = "transparent";
  ctx.fillStyle = "#ffd0e0";
  ctx.beginPath();
  ctx.arc(-16, 8, 6, 0, Math.PI * 2);
  ctx.arc(16, 8, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#442833";
  if (blink) {
    ctx.strokeStyle = "#442833";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-18, -8);
    ctx.lineTo(-8, -8);
    ctx.moveTo(8, -8);
    ctx.lineTo(18, -8);
    ctx.stroke();
  } else if (mood === "sad") {
    ctx.beginPath();
    ctx.arc(-13, -6, 5, 0, Math.PI * 2);
    ctx.arc(13, -6, 5, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(-13, -8, 5.5, 0, Math.PI * 2);
    ctx.arc(13, -8, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(-15, -10, 2, 0, Math.PI * 2);
    ctx.arc(11, -10, 2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = "#442833";
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  if (mood === "sad") ctx.arc(0, 24, 10, Math.PI * 1.15, Math.PI * 1.85);
  else ctx.arc(0, 12, 12, Math.PI * 0.12, Math.PI * 0.88);
  ctx.stroke();
  ctx.restore();
}

function drawSpeaker(x, y) {
  const hover = Math.hypot(game.pointer.x - x, game.pointer.y - y) < 26;
  ui.buttons.push({ id: "mute", shape: "circle", x, y, r: 26 });
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = hover ? "#fff" : "rgba(255,255,255,0.88)";
  ctx.beginPath();
  ctx.arc(0, 0, 24, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#ff7aa8";
  ctx.stroke();
  ctx.fillStyle = "#d23b6c";
  ctx.beginPath();
  ctx.moveTo(-8, -5);
  ctx.lineTo(-2, -5);
  ctx.lineTo(4, -11);
  ctx.lineTo(4, 11);
  ctx.lineTo(-2, 5);
  ctx.lineTo(-8, 5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#d23b6c";
  ctx.lineWidth = 2.4;
  ctx.lineCap = "round";
  if (game.muted) {
    ctx.beginPath();
    ctx.moveTo(8, -7);
    ctx.lineTo(16, 7);
    ctx.moveTo(16, -7);
    ctx.lineTo(8, 7);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(4, 0, 7, -0.8, 0.8);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(4, 0, 11, -0.7, 0.7);
    ctx.stroke();
  }
  ctx.restore();
}

function drawButton(id, x, y, w, h, label) {
  const hover = game.pointer.x >= x && game.pointer.x <= x + w && game.pointer.y >= y && game.pointer.y <= y + h;
  ui.buttons.push({ id, x, y, w, h });
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.scale(hover ? 1.04 : 1, hover ? 1.04 : 1);
  ctx.shadowColor = "rgba(214, 60, 110, 0.28)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 8;
  roundRect(-w / 2, -h / 2, w, h, h / 2);
  const gradient = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
  gradient.addColorStop(0, "#fff");
  gradient.addColorStop(1, hover ? "#ffc2dc" : "#ffb0d0");
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#ff6b9d";
  ctx.stroke();
  ctx.fillStyle = "#c21d58";
  ctx.font = `700 32px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 0, 2);
  ctx.restore();
}

function drawPanel(x, y, w, h) {
  ctx.save();
  ctx.shadowColor = "rgba(130, 50, 80, 0.16)";
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 14;
  roundRect(x, y, w, h, 36);
  ctx.fillStyle = "rgba(255,252,253,0.9)";
  ctx.fill();
  ctx.restore();
}

function drawHint() {
  if (game.score > 0 || game.grabbed || game.paused || game.ending) return;
  const loop = game.loops.find((item) => item.y > 20 && item.y < 520);
  if (!loop) return;
  const bowl = game.bowls[loop.flavorIndex];
  ctx.save();
  ctx.strokeStyle = bowl.flavor.color;
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.setLineDash([8, 10]);
  ctx.lineDashOffset = -game.time * 48;
  ctx.beginPath();
  ctx.moveTo(loop.x, loop.y + loop.r + 4);
  ctx.quadraticCurveTo((loop.x + bowl.x) / 2, (loop.y + bowl.y) / 2, bowl.x, bowl.y - 36);
  ctx.stroke();
  ctx.setLineDash([]);
  const labelY = bowl.y - 78 + Math.sin(game.time * 4) * 4;
  roundRect(bowl.x - 78, labelY - 16, 156, 32, 16);
  ctx.fillStyle = "rgba(255,255,255,0.94)";
  ctx.fill();
  ctx.fillStyle = bowl.flavor.dark;
  ctx.font = `700 16px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("¡A este tazón!", bowl.x, labelY);
  ctx.restore();
}

function drawHud() {
  roundRect(28, 22, 250, 78, 22);
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.fill();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = `600 16px ${FONT}`;
  ctx.fillStyle = "#b14b73";
  ctx.fillText("Puntos", 48, 44);
  ctx.font = `700 32px ${FONT}`;
  ctx.fillStyle = "#7a2148";
  ctx.fillText(String(game.score), 48, 76);

  if (game.combo >= 2) {
    const label = `Combo ×${game.combo}`;
    ctx.font = `700 22px ${FONT}`;
    const width = ctx.measureText(label).width + 36;
    const pulse = 1 + Math.sin(game.time * 8) * 0.04;
    ctx.save();
    ctx.translate(300, 58);
    ctx.scale(pulse, pulse);
    roundRect(0, -20, width, 40, 20);
    ctx.fillStyle = "#ffe28a";
    ctx.fill();
    ctx.fillStyle = "#9a6200";
    ctx.textAlign = "left";
    ctx.fillText(label, 18, 1);
    ctx.restore();
  }

  const upcoming = nextUnlock();
  ctx.font = `600 15px ${FONT}`;
  ctx.textAlign = "left";
  ctx.fillStyle = upcoming ? upcoming.flavor.dark : "#7a2148";
  ctx.fillText(
    upcoming ? `Siguiente: ${upcoming.flavor.name} · ${upcoming.left}` : "¡Todos los sabores!",
    48,
    118
  );

  for (let i = 0; i < 3; i += 1) {
    drawHeart(1048 + i * 52, 48, i < game.lives, game.heartScale[i]);
  }
}

function drawToast() {
  if (!game.toast) return;
  const life = game.toast.t / game.toast.max;
  const alpha = Math.min(1, life * 3, (1 - (game.toast.max - game.toast.t)) * 4);
  ctx.save();
  ctx.globalAlpha = Math.max(0, alpha);
  ctx.font = `700 28px ${FONT}`;
  const width = ctx.measureText(game.toast.text).width + 48;
  roundRect(W / 2 - width / 2, 132, width, 52, 26);
  ctx.fillStyle = "#fff";
  ctx.fill();
  ctx.strokeStyle = "#ff8fb8";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = "#c21d58";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(game.toast.text, W / 2, 159);
  ctx.restore();
}

function drawHeldLabel() {
  const loop = game.grabbed;
  if (!loop) return;
  const flavor = FLAVORS[loop.flavorIndex];
  ctx.font = `700 18px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const width = ctx.measureText(flavor.name).width + 28;
  roundRect(loop.x - width / 2, loop.y - loop.r - 42, width, 30, 15);
  ctx.fillStyle = "rgba(255,255,255,0.95)";
  ctx.fill();
  ctx.fillStyle = flavor.dark;
  ctx.fillText(flavor.name, loop.x, loop.y - loop.r - 27);
}

function drawDanger() {
  let danger = 0;
  for (const loop of game.loops) {
    if (loop === game.grabbed) continue;
    danger = Math.max(danger, (loop.y - 470) / 200);
  }
  danger = Math.max(0, Math.min(1, danger));
  if (danger <= 0) return;
  const pulse = 0.5 + Math.sin(game.time * 10) * 0.5;
  const gradient = ctx.createRadialGradient(W / 2, H / 2, 220, W / 2, H / 2, 640);
  gradient.addColorStop(0, "rgba(255, 60, 90, 0)");
  gradient.addColorStop(1, `rgba(255, 60, 90, ${0.18 * danger * (0.65 + pulse * 0.35)})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, W, H);
}

function drawMenu() {
  drawLupi(168, 300, "happy");
  drawPanel(300, 58, 680, 430);
  drawColorWord("FRUTILUPIS", 640, 128, 62);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 22px ${FONT}`;
  ctx.fillStyle = "#b14b73";
  ctx.fillText("Separa el cereal en su tazón de leche", 640, 184);

  const lines = [
    "1.  Los aros de colores caen desde arriba",
    "2.  Arrástralos al tazón de su mismo color",
    "3.  Si te equivocas o se caen, pierdes una vida",
  ];
  ctx.font = `600 20px ${FONT}`;
  ctx.fillStyle = "#7a3148";
  lines.forEach((line, index) => {
    ctx.fillText(line, 640, 246 + index * 40);
  });

  ctx.font = `600 18px ${FONT}`;
  ctx.fillStyle = "#c21d58";
  ctx.fillText("Tienes 3 vidas. ¡Poco a poco llegan más sabores!", 640, 378);
  drawButton("play", 470, 408, 340, 64, "¡A desayunar!");

  if (game.best > 0) {
    const label = `Mejor desayuno: ${game.best}`;
    ctx.font = `600 16px ${FONT}`;
    const width = ctx.measureText(label).width + 28;
    roundRect(640 - width / 2, 496, width, 30, 15);
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    ctx.fill();
    ctx.fillStyle = "#c21d58";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 640, 511);
  }
}

function drawGameOver() {
  drawLupi(168, 320, game.record ? "happy" : "sad");
  drawPanel(360, 120, 560, 390);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 42px ${FONT}`;
  ctx.fillStyle = "#c21d58";
  ctx.fillText(game.record ? "¡Nuevo récord!" : "Fin del desayuno", 640, 186);
  ctx.font = `600 20px ${FONT}`;
  ctx.fillStyle = "#b14b73";
  ctx.fillText("Puntos", 640, 236);
  ctx.font = `700 64px ${FONT}`;
  ctx.fillStyle = "#7a2148";
  ctx.fillText(String(game.score), 640, 292);
  ctx.font = `600 20px ${FONT}`;
  ctx.fillStyle = "#a15b7a";
  ctx.fillText(`Mejor marca ${game.best}   ·   Combo máximo ×${game.bestCombo}`, 640, 348);
  drawButton("again", 470, 390, 340, 64, "Otro desayuno");
}

function drawPause() {
  ctx.fillStyle = "rgba(255, 236, 246, 0.45)";
  ctx.fillRect(0, 0, W, H);
  drawPanel(430, 220, 420, 230);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 40px ${FONT}`;
  ctx.fillStyle = "#c21d58";
  ctx.fillText("Pausa", 640, 280);
  ctx.font = `600 18px ${FONT}`;
  ctx.fillStyle = "#a15b7a";
  ctx.fillText("El cereal te espera", 640, 322);
  drawButton("resume", 490, 356, 300, 60, "Seguir");
}

function draw() {
  ui.buttons.length = 0;
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  if (game.shake > 0) {
    ctx.translate((Math.random() - 0.5) * game.shake, (Math.random() - 0.5) * game.shake);
  }

  drawBackground();
  for (const bowl of game.bowls) drawBowl(bowl);

  const scenery = game.mode === "play" ? game.loops : game.ambient;
  for (const loop of scenery) {
    if (loop === game.grabbed) continue;
    drawLoopShadow(loop);
  }
  for (const loop of scenery) {
    if (loop === game.grabbed) continue;
    const flavor = FLAVORS[loop.flavorIndex];
    const squash = 1 + Math.sin(game.time * 6 + loop.phase) * 0.045;
    drawRing(loop.x, loop.y, loop.r, loop.rot, flavor, loop.specks, { squash });
  }

  for (const sink of game.sinks) {
    const k = Math.min(1, sink.t / sink.dur);
    const ease = 1 - (1 - k) ** 3;
    const flavor = FLAVORS[sink.flavorIndex];
    drawRing(
      sink.x + (sink.tx - sink.x) * ease,
      sink.y + (sink.ty - sink.y) * ease,
      sink.r * (1 - ease * 0.45),
      sink.rot,
      flavor,
      sink.specks,
      { alpha: 1 - k * 0.15, glow: true }
    );
  }

  for (const particle of game.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, particle.life / particle.max);
    ctx.translate(particle.x, particle.y);
    ctx.rotate(particle.rot);
    ctx.fillStyle = particle.color;
    if (particle.square) {
      ctx.fillRect(-particle.r, -particle.r, particle.r * 2, particle.r * 2);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, particle.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  if (game.grabbed) {
    drawLoopShadow(game.grabbed);
    const flavor = FLAVORS[game.grabbed.flavorIndex];
    drawRing(game.grabbed.x, game.grabbed.y, game.grabbed.r, game.grabbed.rot, flavor, game.grabbed.specks, {
      scale: 1.16,
      squash: 1.04,
      glow: true,
    });
    drawHeldLabel();
  }

  if (game.mode === "play") drawHint();

  ctx.globalAlpha = 1;
  for (const item of game.floaters) {
    ctx.globalAlpha = Math.max(0, item.life / item.max);
    ctx.font = `700 26px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 5;
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.strokeText(item.text, item.x, item.y);
    ctx.fillStyle = item.color;
    ctx.fillText(item.text, item.x, item.y);
  }
  ctx.globalAlpha = 1;

  if (game.mode === "play") drawDanger();
  ctx.restore();

  if (game.flash) {
    ctx.globalAlpha = Math.max(0, game.flash.a);
    ctx.fillStyle = game.flash.color;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
  }

  if (game.mode === "play") {
    drawHud();
    drawToast();
    if (game.paused) drawPause();
  } else if (game.mode === "menu") {
    drawMenu();
  } else {
    drawGameOver();
  }
  drawSpeaker(1224, 48);

  const overLoop = loopAt(game.pointer.x, game.pointer.y);
  const overButton = hitUi(game.pointer.x, game.pointer.y);
  if (game.grabbed) canvas.classList.add("grabbing");
  else canvas.classList.remove("grabbing");
  canvas.style.cursor = game.grabbed ? "grabbing" : overButton || overLoop ? "pointer" : "default";
}

function hitUi(x, y) {
  for (let i = ui.buttons.length - 1; i >= 0; i -= 1) {
    const button = ui.buttons[i];
    if (button.shape === "circle") {
      if (Math.hypot(x - button.x, y - button.y) <= button.r) return button;
    } else if (x >= button.x && x <= button.x + button.w && y >= button.y && y <= button.y + button.h) {
      return button;
    }
  }
  return null;
}

function activate(id) {
  if (id === "mute") {
    game.muted = !game.muted;
    return;
  }
  if (id === "play" || id === "again") startGame();
  if (id === "resume") game.paused = false;
}

function pointerDown(event) {
  if (event.button != null && event.button !== 0) return;
  event.preventDefault();
  ensureAudio();
  const point = eventPos(event);
  game.pointer.x = point.x;
  game.pointer.y = point.y;
  game.pointer.down = true;
  try {
    canvas.setPointerCapture(event.pointerId);
  } catch {
    /* el puntero ya no está disponible */
  }
  const button = hitUi(point.x, point.y);
  if (button) {
    activate(button.id);
    return;
  }
  if (game.mode === "play" && !game.paused && !game.ending) {
    const loop = loopAt(point.x, point.y);
    if (loop) game.grabbed = loop;
  }
}

function pointerMove(event) {
  const point = eventPos(event);
  game.pointer.x = point.x;
  game.pointer.y = point.y;
}

function pointerUp(event) {
  const point = eventPos(event);
  game.pointer.x = point.x;
  game.pointer.y = point.y;
  game.pointer.down = false;
  if (game.grabbed) {
    game.grabbed.x = point.x;
    game.grabbed.y = point.y;
    releaseGrab();
  }
}

canvas.addEventListener("pointerdown", pointerDown);
canvas.addEventListener("pointermove", pointerMove);
canvas.addEventListener("pointerup", pointerUp);
canvas.addEventListener("pointercancel", pointerUp);
canvas.addEventListener("contextmenu", (event) => event.preventDefault());

window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && game.mode === "play" && !game.ending) {
    game.paused = !game.paused;
  }
  if (event.key === "Enter" && game.mode === "menu") startGame();
  if (event.key === "Enter" && game.mode === "over") startGame();
  if (event.key.toLowerCase() === "m") game.muted = !game.muted;
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden && game.mode === "play" && !game.ending) game.paused = true;
});

window.addEventListener("resize", fitCanvas);
fitCanvas();

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
