(() => {
  "use strict";

  const CHANNEL_NAME = "portaltab-sync";
  const HEARTBEAT_INTERVAL = 350;
  const PEER_TIMEOUT = 1350;
  const GEOMETRY_INTERVAL = 350;
  const EDGE_TOLERANCE = 28;
  const BALL_RADIUS = 13;
  const MAX_DELTA = 0.04;

  const canvas = document.getElementById("world");
  const ctx = canvas.getContext("2d");
  const statusDot = document.getElementById("statusDot");
  const connectionStatus = document.getElementById("connectionStatus");
  const windowIdEl = document.getElementById("windowId");
  const windowMetaEl = document.getElementById("windowMeta");
  const peerIdEl = document.getElementById("peerId");
  const portalStateEl = document.getElementById("portalState");
  const leftLabel = document.getElementById("leftLabel");
  const rightLabel = document.getElementById("rightLabel");
  const resetButton = document.getElementById("resetButton");

  const channel = new BroadcastChannel(CHANNEL_NAME);
  const id = crypto.randomUUID();
  const peers = new Map();
  const receivedTransfers = new Set();

  let width = window.innerWidth;
  let height = window.innerHeight;
  let lastFrame = performance.now();
  let lastGeometrySent = 0;
  let lastHeartbeatSent = 0;
  let lastPeerSweep = 0;
  let ball = null;
  let dragStart = null;
  let dragCurrent = null;
  let portal = { left: null, right: null };
  let handoffLocked = false;
  let animationFrame = 0;
  let destroyed = false;

  windowIdEl.textContent = id.slice(0, 8);
  channel.postMessage({ type: "hello", id, bounds: getWindowBounds() });

  function getWindowBounds() {
    const chromeOffsetY = Math.max(0, window.outerHeight - window.innerHeight);
    return {
      id,
      x: window.screenX,
      y: window.screenY + chromeOffsetY,
      width: window.innerWidth,
      height: window.innerHeight,
      timestamp: Date.now()
    };
  }

  function sendGeometry() {
    channel.postMessage({ type: "geometry", id, bounds: getWindowBounds(), timestamp: Date.now() });
  }

  function sendHeartbeat() {
    channel.postMessage({ type: "heartbeat", id, timestamp: Date.now() });
  }

  function onMessage(event) {
    const message = event.data;
    if (!message || message.id === id) return;

    if (message.type === "hello" || message.type === "geometry") {
      if (!message.bounds || !Number.isFinite(message.bounds.x)) return;
      const existing = peers.get(message.id) || {};
      peers.set(message.id, { ...existing, bounds: message.bounds, lastSeen: Date.now() });
      if (message.type === "hello") sendGeometry();
    } else if (message.type === "heartbeat") {
      const peer = peers.get(message.id);
      if (peer) peer.lastSeen = Date.now();
      else peers.set(message.id, { bounds: null, lastSeen: Date.now() });
    } else if (message.type === "handoff") {
      acceptHandoff(message);
    } else if (message.type === "goodbye") {
      peers.delete(message.id);
    }
  }

  function findPortals() {
    const own = getWindowBounds();
    let left = null;
    let right = null;
    for (const [peerId, peer] of peers) {
      if (!peer.bounds || Date.now() - peer.lastSeen > PEER_TIMEOUT) continue;
      const other = peer.bounds;
      const overlap = Math.min(own.y + own.height, other.y + other.height) - Math.max(own.y, other.y);
      if (overlap <= 0) continue;
      const rightGap = Math.abs((own.x + own.width) - other.x);
      const leftGap = Math.abs(own.x - (other.x + other.width));
      if (rightGap <= EDGE_TOLERANCE && (!right || rightGap < right.gap)) right = { id: peerId, bounds: other, gap: rightGap };
      if (leftGap <= EDGE_TOLERANCE && (!left || leftGap < left.gap)) left = { id: peerId, bounds: other, gap: leftGap };
    }
    portal = { left, right };
  }

  function acceptHandoff(message) {
    if (message.target !== id || !message.transferId || receivedTransfers.has(message.transferId)) return;
    if (!message.ball || !Number.isFinite(message.ball.y)) return;
    receivedTransfers.add(message.transferId);
    if (receivedTransfers.size > 100) receivedTransfers.delete(receivedTransfers.values().next().value);

    const ownBounds = getWindowBounds();
    const sharedY = message.ball.screenY;
    const localY = sharedY - ownBounds.y;
    ball = {
      x: message.direction === "right" ? BALL_RADIUS + 2 : width - BALL_RADIUS - 2,
      y: clamp(localY, BALL_RADIUS, height - BALL_RADIUS),
      vx: message.ball.vx,
      vy: message.ball.vy,
      radius: BALL_RADIUS
    };
    handoffLocked = false;
  }

  function transferBall(direction, peer) {
    if (!ball || handoffLocked || !peer) return;
    handoffLocked = true;

    const ownBounds = getWindowBounds();
    const sharedY = ownBounds.y + ball.y;
    const transferId = `${id}:${crypto.randomUUID()}`;
    const payload = {
      type: "handoff",
      id,
      target: peer.id,
      transferId,
      direction,
      ball: { y: ball.y, screenY: sharedY, vx: ball.vx, vy: ball.vy }
    };

    // Remove locally before broadcasting: only one window owns the ball.
    ball = null;
    channel.postMessage(payload);
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function resizeCanvas() {
    width = window.innerWidth;
    height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (ball) ball.y = clamp(ball.y, BALL_RADIUS, height - BALL_RADIUS);
    sendGeometry();
  }

  function spawnBall() {
    ball = {
      x: width * 0.5,
      y: height * 0.53,
      vx: 190,
      vy: -105,
      radius: BALL_RADIUS
    };
    handoffLocked = false;
  }

  function pointerPosition(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  canvas.addEventListener("pointerdown", (event) => {
    const point = pointerPosition(event);
    if (ball && Math.hypot(point.x - ball.x, point.y - ball.y) <= BALL_RADIUS + 20) {
      dragStart = point;
      dragCurrent = point;
      canvas.setPointerCapture(event.pointerId);
    }
  });

  canvas.addEventListener("pointermove", (event) => {
    if (dragStart) dragCurrent = pointerPosition(event);
  });

  canvas.addEventListener("pointerup", (event) => {
    if (!dragStart) return;
    const end = pointerPosition(event);
    const dx = dragStart.x - end.x;
    const dy = dragStart.y - end.y;
    if (ball) {
      const scale = 5.2;
      ball.vx = clamp(dx * scale, -850, 850);
      ball.vy = clamp(dy * scale, -850, 850);
      if (Math.hypot(ball.vx, ball.vy) < 70) {
        ball.vx = dx * 2.5;
        ball.vy = dy * 2.5;
      }
    }
    dragStart = null;
    dragCurrent = null;
  });

  canvas.addEventListener("pointercancel", () => {
    dragStart = null;
    dragCurrent = null;
  });

  resetButton.addEventListener("click", spawnBall);

  function updatePhysics(dt) {
    if (!ball) return;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;

    if (ball.y - BALL_RADIUS < 0) {
      ball.y = BALL_RADIUS;
      ball.vy = Math.abs(ball.vy);
    } else if (ball.y + BALL_RADIUS > height) {
      ball.y = height - BALL_RADIUS;
      ball.vy = -Math.abs(ball.vy);
    }

    if (ball.x - BALL_RADIUS <= 0) {
      if (portal.left) {
        transferBall("left", portal.left);
      } else {
        ball.x = BALL_RADIUS;
        ball.vx = Math.abs(ball.vx);
      }
    } else if (ball.x + BALL_RADIUS >= width) {
      if (portal.right) {
        transferBall("right", portal.right);
      } else {
        ball.x = width - BALL_RADIUS;
        ball.vx = -Math.abs(ball.vx);
      }
    }
  }

  function drawBackground() {
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.strokeStyle = "rgba(116, 147, 201, .07)";
    ctx.lineWidth = 1;
    const grid = 36;
    for (let x = 0; x < width; x += grid) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke();
    }
    for (let y = 0; y < height; y += grid) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
    }
    ctx.restore();
  }

  function drawPortal(side, active) {
    if (!active) return;
    const x = side === "left" ? 1 : width - 1;
    const gradient = ctx.createLinearGradient(side === "left" ? 0 : width - 18, 0, side === "left" ? 18 : width, 0);
    gradient.addColorStop(0, "rgba(70, 143, 255, .02)");
    gradient.addColorStop(1, "rgba(70, 143, 255, .22)");
    ctx.save();
    ctx.fillStyle = gradient;
    ctx.fillRect(side === "left" ? 0 : width - 18, 0, 18, height);
    ctx.shadowColor = "#5b9cff";
    ctx.shadowBlur = 18;
    ctx.strokeStyle = "rgba(112, 170, 255, .95)";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke();
    ctx.restore();
  }

  function drawBall() {
    if (!ball) return;
    ctx.save();
    const glow = ctx.createRadialGradient(ball.x - 4, ball.y - 5, 2, ball.x, ball.y, 26);
    glow.addColorStop(0, "#f4fbff");
    glow.addColorStop(.25, "#9bc8ff");
    glow.addColorStop(1, "#3479ef");
    ctx.shadowColor = "#4a91ff";
    ctx.shadowBlur = 24;
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(ball.x, ball.y, BALL_RADIUS, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    if (dragStart && dragCurrent) {
      ctx.save();
      ctx.strokeStyle = "rgba(151, 195, 255, .85)";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.moveTo(ball.x, ball.y); ctx.lineTo(dragCurrent.x, dragCurrent.y); ctx.stroke();
      ctx.restore();
    }
  }

  function updateHud() {
    const peerEntries = [...peers.entries()].filter(([, p]) => Date.now() - p.lastSeen <= PEER_TIMEOUT);
    const peer = peerEntries[0];
    const connected = Boolean(peer);
    statusDot.classList.toggle("connected", connected);
    connectionStatus.textContent = connected ? "Peer connected" : "Searching for peer…";
    peerIdEl.textContent = peer ? peer[0].slice(0, 8) : "Not found";
    portalStateEl.textContent = portal.left && portal.right ? "Both edges" : portal.left ? "Left edge" : portal.right ? "Right edge" : "Closed";
    leftLabel.classList.toggle("active", Boolean(portal.left));
    rightLabel.classList.toggle("active", Boolean(portal.right));
    leftLabel.textContent = portal.left ? "← PORTAL ACTIVE" : "← SOLID WALL";
    rightLabel.textContent = portal.right ? "PORTAL ACTIVE →" : "SOLID WALL →";
    const bounds = getWindowBounds();
    windowMetaEl.textContent = `x ${Math.round(bounds.x)} · y ${Math.round(bounds.y)} · ${width}×${height}`;
  }

  function frame(now) {
    if (destroyed) return;
    const dt = Math.min((now - lastFrame) / 1000, MAX_DELTA);
    lastFrame = now;

    if (now - lastHeartbeatSent >= HEARTBEAT_INTERVAL) {
      sendHeartbeat();
      lastHeartbeatSent = now;
    }
    if (now - lastGeometrySent >= GEOMETRY_INTERVAL) {
      sendGeometry();
      lastGeometrySent = now;
    }
    if (now - lastPeerSweep >= 250) {
      for (const [peerId, peer] of peers) {
        if (Date.now() - peer.lastSeen > PEER_TIMEOUT) peers.delete(peerId);
      }
      findPortals();
      updateHud();
      lastPeerSweep = now;
    }

    updatePhysics(dt);
    drawBackground();
    drawPortal("left", portal.left);
    drawPortal("right", portal.right);
    drawBall();

    animationFrame = requestAnimationFrame(frame);
  }

  channel.addEventListener("message", onMessage);
  window.addEventListener("resize", resizeCanvas);
  window.addEventListener("beforeunload", () => {
    destroyed = true;
    cancelAnimationFrame(animationFrame);
    channel.postMessage({ type: "goodbye", id });
    channel.close();
  });

  resizeCanvas();
  spawnBall();
  sendHeartbeat();
  animationFrame = requestAnimationFrame(frame);
})();