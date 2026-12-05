(() => {
  "use strict";

  const LOGICAL_WIDTH = 1280;
  const LOGICAL_HEIGHT = 680;

  const INITIAL_CABLE_LENGTH = 175;
  const LEVEL2_INITIAL_CABLE_LENGTH = 155;
  const MIN_CABLE_LENGTH = 75;
  const MAX_CABLE_LENGTH = 210;

  const SLED_ACCEL = 420;
  const SLED_REVERSE_ACCEL = 640;
  const MAX_SLED_SPEED = 270;
  const SLED_COAST_DAMPING = 3.2;
  const WINCH_SPEED = 115;

  const GRAVITY = 780;
  const PENDULUM_ACCEL_SCALE = 0.52;
  const BASE_ANGULAR_DAMPING = 0.4;
  const MAX_TILT_RAD = Math.PI * 0.42;

  const SAFE_TILT_LIMIT_DEG = 15.0;
  const OVER_LIMIT_FAIL_SECONDS = 2.4;

  const TENSION_WARNING_PERCENT = 80;
  const TENSION_SNAP_PERCENT = 95;

  function buildRouteSegments(waypoints) {
    const segments = [];
    let totalLength = 0;
    for (let i = 0; i < waypoints.length - 1; i++) {
      const [x0, y0] = waypoints[i];
      const [x1, y1] = waypoints[i + 1];
      const dx = x1 - x0;
      const dy = y1 - y0;
      const length = Math.hypot(dx, dy);
      segments.push({
        index: i,
        start: totalLength,
        end: totalLength + length,
        length,
        angleRad: Math.atan2(dy, dx),
        x0,
        y0,
        x1,
        y1,
      });
      totalLength += length;
    }
    return { segments, totalLength };
  }

  const LEVEL_CONFIGS = {
    1: (() => {
      const waypoints = [
        [165, 168],
        [1095, 168],
      ];
      const route = buildRouteSegments(waypoints);
      return {
        level: 1,
        subtitle: "Sky-Dock Approach",
        objectiveText: "Goal: Dock safely within ±15° tilt",
        waypoints,
        segments: route.segments,
        totalLength: route.totalLength,
        destinationZoneOffset: 24,
        initialCableLength: INITIAL_CABLE_LENGTH,
        baseTension: 42,
        hasSpotlight: false,
        hasTensionSnap: false,
        nodes: [],
        dockX: 975,
        dockY: 442,
      };
    })(),
    2: (() => {
      const waypoints = [
        [125, 228],
        [345, 108],
        [565, 232],
        [800, 105],
        [985, 212],
        [1140, 212],
      ];
      const route = buildRouteSegments(waypoints);
      return {
        level: 2,
        subtitle: "Switchback Run",
        objectiveText: "Goal: Clear 3 nodes & dock safely (<95% tension)",
        waypoints,
        segments: route.segments,
        totalLength: route.totalLength,
        destinationZoneOffset: 28,
        initialCableLength: LEVEL2_INITIAL_CABLE_LENGTH,
        baseTension: 46,
        hasSpotlight: true,
        hasTensionSnap: true,
        nodes: [
          {
            id: 1,
            label: "NODE 1",
            cargoLabel: "N1-HVY",
            x: 345,
            y: 108,
            routeS: route.segments[0].end,
            tensionBonus: 4,
          },
          {
            id: 2,
            label: "NODE 2",
            cargoLabel: "N2-CORE",
            x: 565,
            y: 232,
            routeS: route.segments[1].end,
            tensionBonus: 8,
          },
          {
            id: 3,
            label: "NODE 3",
            cargoLabel: "N3-MAX",
            x: 800,
            y: 105,
            routeS: route.segments[2].end,
            tensionBonus: 12,
          },
        ],
        dockX: 1010,
        dockY: 442,
      };
    })(),
  };

  const elements = {
    startScreen: document.getElementById("start-screen"),
    gameScreen: document.getElementById("game-screen"),
    startButton: document.getElementById("start-game-btn"),
    canvas: document.getElementById("game-canvas"),
    canvasStage: document.querySelector(".canvas-stage"),
    canvasBanner: document.getElementById("canvas-banner"),
    pauseOverlay: document.getElementById("pause-overlay"),
    winOverlay: document.getElementById("win-overlay"),
    winTag: document.getElementById("win-tag"),
    winTitle: document.getElementById("win-title"),
    winDesc: document.getElementById("win-desc"),
    winFinalTilt: document.getElementById("win-final-tilt"),
    winFinalTension: document.getElementById("win-final-tension"),
    continueButton: document.getElementById("continue-btn"),
    restartWinButton: document.getElementById("restart-win-btn"),
    loseOverlay: document.getElementById("lose-overlay"),
    loseTag: document.getElementById("lose-tag"),
    loseTitle: document.getElementById("lose-title"),
    loseReason: document.getElementById("lose-reason"),
    loseFinalProgress: document.getElementById("lose-final-progress"),
    loseFinalMetricLabel: document.getElementById("lose-final-metric-label"),
    loseFinalMetricValue: document.getElementById("lose-final-metric-value"),
    restartLoseButton: document.getElementById("restart-lose-btn"),
    hudLevel: document.getElementById("hud-level"),
    hudLevelSub: document.getElementById("hud-level-sub"),
    hudObjective: document.getElementById("hud-objective"),
    hudProgress: document.getElementById("hud-progress"),
    hudProgressFill: document.getElementById("hud-progress-fill"),
    hudTilt: document.getElementById("hud-tilt"),
    hudTiltStatus: document.getElementById("hud-tilt-status"),
    hudTiltRiskFill: document.getElementById("hud-tilt-risk-fill"),
    hudTension: document.getElementById("hud-tension"),
    hudTensionStatus: document.getElementById("hud-tension-status"),
    hudTensionFill: document.getElementById("hud-tension-fill"),
  };

  const input = {
    left: false,
    right: false,
    winchUp: false,
    winchDown: false,
  };

  const state = {
    level: 1,
    isPlaying: false,
    isPaused: false,
    outcome: "playing", // "playing" | "won" | "lost"
    loseCause: "tilt", // "tilt" | "cable"
    routePos: 0,
    routeSpeed: 0,
    segmentIndex: 0,
    sledX: 165,
    sledY: 168,
    railAngleRad: 0,
    sledAx: 0,
    cableLength: INITIAL_CABLE_LENGTH,
    winchVel: 0,
    angleRad: 0,
    angularVel: 0,
    cableTensionPercent: 42,
    tensionSpike: 0,
    cableSnapped: false,
    snapDropOffset: 0,
    overLimitSeconds: 0,
    atDestinationTooTilted: false,
    elapsedTime: 0,
    nodeStates: [],
    cargoLabel: "G1131",
    activeTensionBonus: 0,
    nodeNoticeText: "",
    nodeNoticeTimer: 0,
  };

  let ctx = null;
  let rafId = null;
  let lastFrameTime = 0;

  function getConfig() {
    return LEVEL_CONFIGS[state.level] || LEVEL_CONFIGS[1];
  }

  function sampleRoute(config, s) {
    const clampedS = Math.max(0, Math.min(config.totalLength, s));
    for (let i = 0; i < config.segments.length; i++) {
      const seg = config.segments[i];
      if (clampedS <= seg.end || i === config.segments.length - 1) {
        const localT = seg.length > 0 ? (clampedS - seg.start) / seg.length : 0;
        return {
          x: seg.x0 + (seg.x1 - seg.x0) * localT,
          y: seg.y0 + (seg.y1 - seg.y0) * localT,
          angleRad: seg.angleRad,
          segmentIndex: seg.index,
        };
      }
    }
    const last = config.segments[config.segments.length - 1];
    return {
      x: last.x1,
      y: last.y1,
      angleRad: last.angleRad,
      segmentIndex: last.index,
    };
  }

  function resizeCanvas() {
    const stage = elements.canvasStage;
    const maxW = Math.max(320, stage.clientWidth - 18);
    const maxH = Math.max(200, stage.clientHeight - 18);
    const aspect = LOGICAL_WIDTH / LOGICAL_HEIGHT;

    let displayW = maxW;
    let displayH = displayW / aspect;
    if (displayH > maxH) {
      displayH = maxH;
      displayW = displayH * aspect;
    }

    elements.canvas.style.width = `${Math.floor(displayW)}px`;
    elements.canvas.style.height = `${Math.floor(displayH)}px`;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    elements.canvas.width = LOGICAL_WIDTH * dpr;
    elements.canvas.height = LOGICAL_HEIGHT * dpr;

    ctx = elements.canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function roundedRectPath(context, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    context.beginPath();
    context.moveTo(x + r, y);
    context.lineTo(x + width - r, y);
    context.quadraticCurveTo(x + width, y, x + width, y + r);
    context.lineTo(x + width, y + height - r);
    context.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    context.lineTo(x + r, y + height);
    context.quadraticCurveTo(x, y + height, x, y + height - r);
    context.lineTo(x, y + r);
    context.quadraticCurveTo(x, y, x + r, y);
    context.closePath();
  }

  function clearInputs() {
    input.left = false;
    input.right = false;
    input.winchUp = false;
    input.winchDown = false;
  }

  function getTiltDeg() {
    return (state.angleRad * 180) / Math.PI;
  }

  function updateOverlays() {
    elements.pauseOverlay.classList.toggle("is-hidden", !(state.isPaused && state.outcome === "playing"));
    elements.winOverlay.classList.toggle("is-hidden", state.outcome !== "won");
    elements.loseOverlay.classList.toggle("is-hidden", state.outcome !== "lost");

    if (state.outcome === "won") {
      if (state.level === 1) {
        elements.winTag.textContent = "DOCKING COMPLETE";
        elements.winTitle.textContent = "Level 1 Complete";
        elements.winDesc.textContent =
          "Cargo safely delivered and balanced at the Destination Dock.";
        elements.continueButton.textContent = "Continue";
        elements.restartWinButton.textContent = "Restart Level";
      } else {
        const securedCount = state.nodeStates.filter((n) => n === "secured").length;
        elements.winTag.textContent = "MISSION COMPLETE";
        elements.winTitle.textContent = "Final Victory!";
        elements.winDesc.textContent =
          `Switchback route complete (${securedCount}/${state.nodeStates.length} load nodes balanced smoothly).`;
        elements.continueButton.textContent = "Back to Start";
        elements.restartWinButton.textContent = "Restart Level";
      }
    }

    if (state.outcome !== "playing" || state.isPaused) {
      elements.canvasBanner.classList.add("is-hidden");
      return;
    }

    const absTilt = Math.abs(getTiltDeg());
    if (state.atDestinationTooTilted) {
      elements.canvasBanner.textContent =
        `Load tilted (${absTilt.toFixed(1)}°) — balance within ±${SAFE_TILT_LIMIT_DEG}° before docking!`;
      elements.canvasBanner.classList.remove("is-hidden", "is-danger");
    } else if (state.cableTensionPercent >= TENSION_WARNING_PERCENT) {
      elements.canvasBanner.textContent =
        "DANGER: Cable dangerously tense! Slow down for turns or ease the winch!";
      elements.canvasBanner.classList.remove("is-hidden");
      elements.canvasBanner.classList.add("is-danger");
    } else if (absTilt > SAFE_TILT_LIMIT_DEG) {
      const remaining = Math.max(0, OVER_LIMIT_FAIL_SECONDS - state.overLimitSeconds);
      elements.canvasBanner.textContent =
        `Warning: Tilt beyond ±${SAFE_TILT_LIMIT_DEG}° safe limit! Stabilize load (${remaining.toFixed(1)}s)`;
      elements.canvasBanner.classList.remove("is-hidden");
      elements.canvasBanner.classList.add("is-danger");
    } else if (state.nodeNoticeTimer > 0 && state.nodeNoticeText) {
      elements.canvasBanner.textContent = state.nodeNoticeText;
      elements.canvasBanner.classList.remove("is-hidden", "is-danger");
    } else {
      elements.canvasBanner.classList.add("is-hidden");
      elements.canvasBanner.classList.remove("is-danger");
    }
  }

  function updateHud() {
    const config = getConfig();
    const progressRatio = config.totalLength > 0 ? state.routePos / config.totalLength : 0;
    const progressPercent = Math.max(0, Math.min(100, Math.round(progressRatio * 100)));

    const tiltDeg = getTiltDeg();
    const absTilt = Math.abs(tiltDeg);
    const displayTilt = absTilt < 0.05 ? 0 : tiltDeg;

    elements.hudLevel.textContent = String(state.level);
    elements.hudObjective.textContent = config.objectiveText;
    if (config.nodes.length > 0) {
      const clearedCount = state.nodeStates.filter((s) => s !== "pending").length;
      elements.hudLevelSub.textContent = `Nodes ${clearedCount}/${config.nodes.length} • ${config.subtitle}`;
    } else {
      elements.hudLevelSub.textContent = config.subtitle;
    }

    elements.hudProgress.textContent = `${progressPercent}%`;
    elements.hudProgressFill.style.width = `${progressPercent}%`;

    elements.hudTilt.textContent = `${displayTilt.toFixed(1)}°`;
    elements.hudTiltStatus.classList.remove("hud-status-ok", "hud-status-warn", "hud-status-danger");
    if (absTilt <= 4.0) {
      elements.hudTiltStatus.textContent = `Balanced (Limit ±${SAFE_TILT_LIMIT_DEG}°)`;
      elements.hudTiltStatus.classList.add("hud-status-ok");
    } else if (absTilt <= SAFE_TILT_LIMIT_DEG) {
      elements.hudTiltStatus.textContent = `Swinging (Limit ±${SAFE_TILT_LIMIT_DEG}°)`;
      elements.hudTiltStatus.classList.add("hud-status-warn");
    } else {
      elements.hudTiltStatus.textContent = `Over ±${SAFE_TILT_LIMIT_DEG}° Limit!`;
      elements.hudTiltStatus.classList.add("hud-status-danger");
    }

    const riskPercent = Math.min(100, Math.round((state.overLimitSeconds / OVER_LIMIT_FAIL_SECONDS) * 100));
    elements.hudTiltRiskFill.style.width = `${riskPercent}%`;

    const tension = Math.max(10, Math.min(100, Math.round(state.cableTensionPercent)));
    elements.hudTensionStatus.classList.remove("hud-status-ok", "hud-status-warn", "hud-status-danger");
    if (state.cableSnapped) {
      elements.hudTension.textContent = "SNAP!";
      elements.hudTensionFill.style.width = "100%";
      elements.hudTensionFill.classList.add("is-danger");
      elements.hudTensionStatus.textContent = "Cable Snapped!";
      elements.hudTensionStatus.classList.add("hud-status-danger");
    } else {
      elements.hudTension.textContent = `${tension}%`;
      elements.hudTensionFill.style.width = `${tension}%`;
      if (tension >= TENSION_WARNING_PERCENT) {
        elements.hudTensionFill.classList.add("is-danger");
        elements.hudTensionStatus.textContent = config.hasTensionSnap ? "Danger! Near Snap" : "High Tension";
        elements.hudTensionStatus.classList.add("hud-status-danger");
      } else if (tension >= 64) {
        elements.hudTensionFill.classList.remove("is-danger");
        elements.hudTensionStatus.textContent = "Elevated Load";
        elements.hudTensionStatus.classList.add("hud-status-warn");
      } else {
        elements.hudTensionFill.classList.remove("is-danger");
        elements.hudTensionStatus.textContent = "Nominal";
        elements.hudTensionStatus.classList.add("hud-status-ok");
      }
    }
  }

  function triggerWin() {
    state.outcome = "won";
    state.routeSpeed = 0;
    state.sledAx = 0;
    clearInputs();

    const tiltDeg = getTiltDeg();
    const displayTilt = Math.abs(tiltDeg) < 0.05 ? 0 : tiltDeg;
    const tension = Math.max(10, Math.min(99, Math.round(state.cableTensionPercent)));
    elements.winFinalTilt.textContent = `${displayTilt.toFixed(1)}°`;
    elements.winFinalTension.textContent = `${tension}%`;

    updateHud();
    updateOverlays();
    renderScene();
  }

  function triggerLose(cause) {
    state.outcome = "lost";
    state.loseCause = cause;
    state.routeSpeed = 0;
    state.sledAx = 0;
    clearInputs();

    const config = getConfig();
    const progressRatio = config.totalLength > 0 ? state.routePos / config.totalLength : 0;
    const progressPercent = Math.max(0, Math.min(100, Math.round(progressRatio * 100)));
    elements.loseFinalProgress.textContent = `${progressPercent}%`;

    if (cause === "cable") {
      state.cableSnapped = true;
      state.snapDropOffset = 22;
      elements.loseTag.textContent = "CABLE SNAPPED";
      elements.loseTitle.textContent = "Cable Snapped!";
      elements.loseReason.textContent =
        "Excessive cable tension snapped the hoist line. Ease off the throttle before sharp switchback turns and avoid over-pulling the winch.";
      elements.loseFinalMetricLabel.textContent = "Cable Tension";
      elements.loseFinalMetricValue.textContent = "SNAP (95%+)";
    } else {
      const tiltDeg = getTiltDeg();
      elements.loseTag.textContent = "CARGO UNSTABLE";
      elements.loseTitle.textContent = "Docking Failed";
      elements.loseReason.textContent =
        `The hanging load tilted beyond the ±${SAFE_TILT_LIMIT_DEG}° safe limit for too long. Slow down smoothly and use W/S to stabilize the swing.`;
      elements.loseFinalMetricLabel.textContent = "Load Tilt";
      elements.loseFinalMetricValue.textContent = `${tiltDeg.toFixed(1)}°`;
    }

    updateHud();
    updateOverlays();
    renderScene();
  }

  function stepPhysics(dt) {
    const config = getConfig();
    state.elapsedTime += dt;
    if (state.nodeNoticeTimer > 0) {
      state.nodeNoticeTimer = Math.max(0, state.nodeNoticeTimer - dt);
    }

    // 1. Sled movement along route polyline
    const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const prevSample = sampleRoute(config, state.routePos);
    const prevVx = state.routeSpeed * Math.cos(prevSample.angleRad);

    // Gentle slope pull on steep switchback ramps
    const slopeGravity = Math.sin(prevSample.angleRad) * 95;

    if (moveDir !== 0) {
      const reversing = state.routeSpeed !== 0 && Math.sign(moveDir) !== Math.sign(state.routeSpeed);
      const accel = reversing ? SLED_REVERSE_ACCEL : SLED_ACCEL;
      state.routeSpeed += (moveDir * accel + slopeGravity) * dt;
      if (Math.abs(state.routeSpeed) > MAX_SLED_SPEED) {
        state.routeSpeed = Math.sign(state.routeSpeed) * MAX_SLED_SPEED;
      }
    } else {
      state.routeSpeed = state.routeSpeed * Math.exp(-SLED_COAST_DAMPING * dt) + slopeGravity * dt * 0.35;
      if (Math.abs(state.routeSpeed) < 1.5 && Math.abs(prevSample.angleRad) < 0.01) {
        state.routeSpeed = 0;
      }
    }

    let nextS = state.routePos + state.routeSpeed * dt;
    if (nextS <= 0) {
      nextS = 0;
      state.routeSpeed = 0;
    } else if (nextS >= config.totalLength) {
      nextS = config.totalLength;
      state.routeSpeed = 0;
    }
    state.routePos = nextS;

    const nextSample = sampleRoute(config, state.routePos);
    state.sledX = nextSample.x;
    state.sledY = nextSample.y;
    state.railAngleRad = nextSample.angleRad;

    // Sharp switchback turn shock when crossing between segments
    if (nextSample.segmentIndex !== state.segmentIndex) {
      const prevSegAngle = config.segments[state.segmentIndex].angleRad;
      const newSegAngle = config.segments[nextSample.segmentIndex].angleRad;
      const deltaPhi = Math.abs(newSegAngle - prevSegAngle);
      const shock = (Math.abs(state.routeSpeed) / MAX_SLED_SPEED) * Math.sin(deltaPhi / 2);

      state.angularVel += Math.sign(newSegAngle - prevSegAngle) * shock * 1.15;
      state.tensionSpike += shock * 56;
      state.segmentIndex = nextSample.segmentIndex;
    }
    state.tensionSpike *= Math.exp(-2.1 * dt);

    const newVx = state.routeSpeed * Math.cos(nextSample.angleRad);
    state.sledAx = (newVx - prevVx) / dt;

    // 2. Check Level 2 Load Nodes along the route
    for (let i = 0; i < config.nodes.length; i++) {
      if (state.nodeStates[i] === "pending" && state.routePos >= config.nodes[i].routeS) {
        const node = config.nodes[i];
        const absTiltAtNode = Math.abs(getTiltDeg());
        state.cargoLabel = node.cargoLabel;
        state.activeTensionBonus = node.tensionBonus;

        if (absTiltAtNode <= SAFE_TILT_LIMIT_DEG) {
          state.nodeStates[i] = "secured";
          state.angularVel *= 0.72;
          state.nodeNoticeText = `${node.label} balanced — cargo swapped (${node.cargoLabel})`;
        } else {
          state.nodeStates[i] = "rough";
          state.tensionSpike += 14;
          state.nodeNoticeText = `${node.label} crossed tilted — tension spiked!`;
        }
        state.nodeNoticeTimer = 2.0;
      }
    }

    // 3. Winch cable length adjustment (W/Up reels in, S/Down pays out)
    const winchDir = (input.winchDown ? 1 : 0) - (input.winchUp ? 1 : 0);
    const prevCableLength = state.cableLength;
    if (winchDir !== 0) {
      state.cableLength = Math.max(
        MIN_CABLE_LENGTH,
        Math.min(MAX_CABLE_LENGTH, state.cableLength + winchDir * WINCH_SPEED * dt)
      );
    }
    state.winchVel = (state.cableLength - prevCableLength) / dt;

    // 4. Pendulum swing dynamics with winch stabilization
    const isWinchActive = Math.abs(state.winchVel) > 1;
    const isSledSlow = Math.abs(state.routeSpeed) < 90;
    const stabilizerDamping = isWinchActive ? (isSledSlow ? 1.15 : 0.45) : 0;
    const lengtheningDamping = state.winchVel > 0 ? (1.2 * state.winchVel) / state.cableLength : 0;
    const totalDamping = BASE_ANGULAR_DAMPING + stabilizerDamping + lengtheningDamping;

    const clampedAx = Math.max(-1400, Math.min(1400, state.sledAx)) * PENDULUM_ACCEL_SCALE;
    const angularAccel =
      -(GRAVITY / state.cableLength) * Math.sin(state.angleRad) -
      (clampedAx / state.cableLength) * Math.cos(state.angleRad) -
      totalDamping * state.angularVel;

    state.angularVel += angularAccel * dt;
    state.angleRad += state.angularVel * dt;

    if (state.angleRad > MAX_TILT_RAD) {
      state.angleRad = MAX_TILT_RAD;
      state.angularVel *= -0.3;
    } else if (state.angleRad < -MAX_TILT_RAD) {
      state.angleRad = -MAX_TILT_RAD;
      state.angularVel *= -0.3;
    }

    if (
      Math.abs(state.angleRad) < 0.0015 &&
      Math.abs(state.angularVel) < 0.004 &&
      Math.abs(state.sledAx) < 2
    ) {
      state.angleRad = 0;
      state.angularVel = 0;
    }

    // 5. Cable tension calculation (higher stakes & snap hazard in Level 2)
    const effectiveBaseTension = config.baseTension + state.activeTensionBonus;
    const centripetalTerm = (state.cableLength * state.angularVel * state.angularVel) / GRAVITY;
    const accelTerm = (clampedAx * Math.sin(state.angleRad)) / GRAVITY;
    const winchFactor = config.hasTensionSnap ? 0.18 : 0.08;
    const winchTerm = -state.winchVel * winchFactor;
    const pullLoad = config.hasTensionSnap && moveDir !== 0
      ? (Math.abs(state.routeSpeed) / MAX_SLED_SPEED) * 11
      : 0;
    const sharpAccelLoad = config.hasTensionSnap ? Math.abs(clampedAx) * 0.032 : 0;

    const targetTension =
      effectiveBaseTension * (Math.cos(state.angleRad) + centripetalTerm - accelTerm) +
      winchTerm +
      state.tensionSpike +
      pullLoad +
      sharpAccelLoad;

    state.cableTensionPercent += (targetTension - state.cableTensionPercent) * Math.min(1, 14 * dt);

    if (config.hasTensionSnap && state.cableTensionPercent >= TENSION_SNAP_PERCENT) {
      state.cableTensionPercent = 100;
      triggerLose("cable");
      return;
    }

    // 6. Tilt limit & destination evaluation
    const absTiltDeg = Math.abs(getTiltDeg());
    if (absTiltDeg > SAFE_TILT_LIMIT_DEG) {
      state.overLimitSeconds += dt;
    } else {
      state.overLimitSeconds = Math.max(0, state.overLimitSeconds - dt * 1.2);
    }

    if (state.overLimitSeconds >= OVER_LIMIT_FAIL_SECONDS) {
      state.overLimitSeconds = OVER_LIMIT_FAIL_SECONDS;
      triggerLose("tilt");
      return;
    }

    const inDestinationZone = state.routePos >= config.totalLength - config.destinationZoneOffset;
    if (inDestinationZone) {
      if (absTiltDeg <= SAFE_TILT_LIMIT_DEG) {
        state.atDestinationTooTilted = false;
        triggerWin();
      } else {
        state.atDestinationTooTilted = true;
      }
    } else {
      state.atDestinationTooTilted = false;
    }
  }

  function drawSkyAndWater(context, config) {
    const skyGrad = context.createLinearGradient(0, 0, 0, 505);
    if (config.level === 2) {
      skyGrad.addColorStop(0, "#1d3d61");
      skyGrad.addColorStop(0.55, "#3b6b96");
      skyGrad.addColorStop(1, "#7daac9");
    } else {
      skyGrad.addColorStop(0, "#5ea8df");
      skyGrad.addColorStop(0.58, "#9fd3f2");
      skyGrad.addColorStop(1, "#d9eef9");
    }
    context.fillStyle = skyGrad;
    context.fillRect(0, 0, LOGICAL_WIDTH, 505);

    const sunGrad = context.createRadialGradient(210, 108, 12, 210, 108, 130);
    if (config.level === 2) {
      sunGrad.addColorStop(0, "rgba(255, 224, 168, 0.72)");
      sunGrad.addColorStop(0.4, "rgba(245, 166, 95, 0.2)");
      sunGrad.addColorStop(1, "rgba(245, 166, 95, 0)");
    } else {
      sunGrad.addColorStop(0, "rgba(255, 248, 214, 0.95)");
      sunGrad.addColorStop(0.35, "rgba(255, 236, 173, 0.35)");
      sunGrad.addColorStop(1, "rgba(255, 236, 173, 0)");
    }
    context.fillStyle = sunGrad;
    context.beginPath();
    context.arc(210, 108, 130, 0, Math.PI * 2);
    context.fill();

    context.fillStyle = config.level === 2 ? "#5e89ab" : "#b8d7ea";
    context.fillRect(0, 445, LOGICAL_WIDTH, 60);

    const waterGrad = context.createLinearGradient(0, 505, 0, LOGICAL_HEIGHT);
    if (config.level === 2) {
      waterGrad.addColorStop(0, "#214e6e");
      waterGrad.addColorStop(0.45, "#183c57");
      waterGrad.addColorStop(1, "#10283b");
    } else {
      waterGrad.addColorStop(0, "#2f6b91");
      waterGrad.addColorStop(0.45, "#235475");
      waterGrad.addColorStop(1, "#183b54");
    }
    context.fillStyle = waterGrad;
    context.fillRect(0, 505, LOGICAL_WIDTH, LOGICAL_HEIGHT - 505);

    context.strokeStyle = "rgba(182, 226, 248, 0.25)";
    context.lineWidth = 2;
    const ripples = [
      [85, 540, 165],
      [340, 565, 450],
      [610, 536, 710],
      [820, 585, 940],
      [510, 622, 650],
      [190, 615, 290],
    ];
    for (const [x1, y, x2] of ripples) {
      context.beginPath();
      context.moveTo(x1, y);
      context.lineTo(x2, y);
      context.stroke();
    }
  }

  function drawCloud(context, x, y, scale, alpha) {
    context.save();
    context.translate(x, y);
    context.scale(scale, scale);
    context.fillStyle = `rgba(255, 255, 255, ${alpha})`;

    context.beginPath();
    context.arc(0, 0, 28, 0, Math.PI * 2);
    context.arc(32, -8, 34, 0, Math.PI * 2);
    context.arc(70, -2, 28, 0, Math.PI * 2);
    context.arc(98, 8, 22, 0, Math.PI * 2);
    context.arc(-28, 8, 21, 0, Math.PI * 2);
    context.closePath();
    context.fill();

    context.fillRect(-30, 6, 130, 23);
    context.restore();
  }

  function drawClouds(context, config) {
    const dim = config.level === 2 ? 0.68 : 1.0;
    drawCloud(context, 130, 118, 0.95, 0.82 * dim);
    drawCloud(context, 430, 86, 1.15, 0.88 * dim);
    drawCloud(context, 790, 110, 1.0, 0.84 * dim);
    drawCloud(context, 1085, 78, 0.9, 0.78 * dim);
    drawCloud(context, 610, 245, 0.72, 0.45 * dim);
    drawCloud(context, 940, 275, 0.78, 0.42 * dim);
  }

  function drawDistantHarborCranes(context) {
    context.save();
    context.fillStyle = "rgba(77, 114, 145, 0.35)";
    context.strokeStyle = "rgba(77, 114, 145, 0.38)";
    context.lineWidth = 3;

    const cranes = [450, 740, 885];
    for (const cx of cranes) {
      context.fillRect(cx, 395, 8, 110);
      context.beginPath();
      context.moveTo(cx + 4, 400);
      context.lineTo(cx + 46, 372);
      context.lineTo(cx + 4, 425);
      context.stroke();
    }
    context.restore();
  }

  function drawSpotlightTowerAndSweep(context) {
    const towerX = 640;
    const towerTopY = 428;

    // Tower support pilings
    context.fillStyle = "#1c2d3e";
    context.fillRect(towerX - 16, towerTopY + 18, 10, 95);
    context.fillRect(towerX + 6, towerTopY + 18, 10, 95);
    context.fillStyle = "#2b4257";
    context.fillRect(towerX - 24, towerTopY + 8, 48, 14);

    // Rotating spotlight sweep angle (-62 deg to +62 deg around straight up)
    const sweepAngle = Math.sin(state.elapsedTime * 1.15) * 1.08;
    const beamLength = 520;
    const halfSpread = 0.19;

    context.save();
    context.translate(towerX, towerTopY);

    // Sweeping translucent light cone (kept transparent so sled & route remain fully visible)
    const leftAngle = -Math.PI / 2 + sweepAngle - halfSpread;
    const rightAngle = -Math.PI / 2 + sweepAngle + halfSpread;
    const beamGrad = context.createRadialGradient(0, 0, 12, 0, 0, beamLength);
    beamGrad.addColorStop(0, "rgba(255, 243, 176, 0.38)");
    beamGrad.addColorStop(0.55, "rgba(173, 232, 244, 0.18)");
    beamGrad.addColorStop(1, "rgba(173, 232, 244, 0)");

    context.fillStyle = beamGrad;
    context.beginPath();
    context.moveTo(0, 0);
    context.lineTo(Math.cos(leftAngle) * beamLength, Math.sin(leftAngle) * beamLength);
    context.lineTo(Math.cos(rightAngle) * beamLength, Math.sin(rightAngle) * beamLength);
    context.closePath();
    context.fill();

    // Spotlight projector housing rotating with the sweep
    context.rotate(sweepAngle);
    context.fillStyle = "#223447";
    context.strokeStyle = "#8ab0d4";
    context.lineWidth = 2;
    roundedRectPath(context, -14, -18, 28, 22, 5);
    context.fill();
    context.stroke();

    context.fillStyle = "#fff1a8";
    context.fillRect(-10, -20, 20, 5);
    context.restore();
  }

  function drawRouteMarker(context, x, y, label, accentColor) {
    context.save();
    context.fillStyle = "#162638";
    context.strokeStyle = accentColor || "#6b8dad";
    context.lineWidth = 1.5;
    roundedRectPath(context, x - 32, y - 12, 64, 22, 5);
    context.fill();
    context.stroke();

    context.fillStyle = "#d9ebfa";
    context.font = "700 10px 'Segoe UI', sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(label, x, y - 1);
    context.restore();
  }

  function drawRouteAndPylons(context, config) {
    // Support pylons at waypoints (and midpoints for Level 1)
    const pylonPoints =
      config.level === 1
        ? [
            [165, 168],
            [475, 168],
            [785, 168],
            [1095, 168],
          ]
        : config.waypoints;

    for (const [px, py] of pylonPoints) {
      context.fillStyle = "#2b4257";
      context.fillRect(px - 8, py, 16, 535 - py);

      context.fillStyle = "#3c5873";
      context.fillRect(px - 15, py - 6, 30, 12);
      context.fillRect(px - 12, py + 115, 24, 8);
      context.fillRect(px - 14, 500, 28, 14);
    }

    // Draw each rail segment cleanly along its angle
    for (const seg of config.segments) {
      context.save();
      context.translate(seg.x0, seg.y0);
      context.rotate(seg.angleRad);

      context.fillStyle = "#223447";
      context.fillRect(-6, -12, seg.length + 12, 16);

      context.fillStyle = "#486581";
      context.fillRect(-6, -14, seg.length + 12, 5);

      context.fillStyle = "#8aa7c2";
      for (let d = 32; d < seg.length - 16; d += 58) {
        context.fillRect(d, -3, 4, 5);
      }

      // Highlighted destination zone at the end of the final segment
      if (seg.index === config.segments.length - 1) {
        const zoneLen = config.destinationZoneOffset + 12;
        const zoneStart = seg.length - config.destinationZoneOffset;
        const zoneColor = state.atDestinationTooTilted ? "#ff7675" : "#58d68d";
        context.fillStyle = state.atDestinationTooTilted
          ? "rgba(255, 118, 117, 0.28)"
          : "rgba(88, 214, 141, 0.24)";
        context.fillRect(zoneStart, -14, zoneLen, 18);
        context.strokeStyle = zoneColor;
        context.lineWidth = 2;
        context.strokeRect(zoneStart, -14, zoneLen, 18);
      }

      context.restore();
    }

    // Switchback corner sheave wheels for visible sharp turns in Level 2
    for (let i = 1; i < config.waypoints.length - 1; i++) {
      const [tx, ty] = config.waypoints[i];
      context.fillStyle = "#162638";
      context.strokeStyle = "#f5a623";
      context.lineWidth = 2;
      context.beginPath();
      context.arc(tx, ty - 4, 11, 0, Math.PI * 2);
      context.fill();
      context.stroke();

      context.fillStyle = "#f5a623";
      context.beginPath();
      context.arc(tx, ty - 4, 3.5, 0, Math.PI * 2);
      context.fill();
    }

    // Load Nodes for Level 2
    for (let i = 0; i < config.nodes.length; i++) {
      const node = config.nodes[i];
      const nodeStatus = state.nodeStates[i] || "pending";
      const badgeColor =
        nodeStatus === "secured"
          ? "#58d68d"
          : nodeStatus === "rough"
          ? "#f5a623"
          : "#4dd0e1";

      context.save();
      context.fillStyle = "#132234";
      context.strokeStyle = badgeColor;
      context.lineWidth = 2;
      roundedRectPath(context, node.x - 34, node.y - 44, 68, 22, 6);
      context.fill();
      context.stroke();

      context.fillStyle = "#eef5fc";
      context.font = "700 10px 'Consolas', monospace";
      context.textAlign = "center";
      context.textBaseline = "middle";
      const statusText =
        nodeStatus === "secured" ? `${node.label} ✓` : nodeStatus === "rough" ? `${node.label} !` : node.label;
      context.fillText(statusText, node.x, node.y - 33);
      context.restore();
    }

    // Dashed remaining route guide for Level 1
    if (config.level === 1 && state.sledX + 45 < config.waypoints[1][0] - 10) {
      context.save();
      context.strokeStyle = "rgba(245, 166, 35, 0.55)";
      context.lineWidth = 2.5;
      context.setLineDash([10, 10]);
      context.beginPath();
      context.moveTo(state.sledX + 45, config.waypoints[0][1] + 42);
      context.lineTo(config.waypoints[1][0] - 10, config.waypoints[1][1] + 42);
      context.stroke();
      context.restore();
    }

    const [startX, startY] = config.waypoints[0];
    const [endX, endY] = config.waypoints[config.waypoints.length - 1];
    const zoneColor = state.atDestinationTooTilted ? "#ff7675" : "#58d68d";
    drawRouteMarker(context, startX, startY - 32, "LAUNCH");
    drawRouteMarker(context, endX, endY - 32, "DOCK", zoneColor);
  }

  function drawLaunchDock(context, config) {
    const startX = config.waypoints[0][0];
    const dockLeft = Math.max(16, startX - 137);

    context.fillStyle = "#3f2e21";
    for (const offset of [24, 87, 167]) {
      context.fillRect(dockLeft + offset, 470, 16, 175);
    }

    context.fillStyle = "#5b4432";
    context.fillRect(dockLeft, 456, 200, 20);
    context.fillStyle = "#795d46";
    context.fillRect(dockLeft, 452, 200, 7);

    context.fillStyle = "#263748";
    context.fillRect(dockLeft + 44, 434, 14, 18);
    context.fillRect(dockLeft + 40, 430, 22, 6);
  }

  function drawDestinationDock(context, config) {
    const dockX = config.dockX;
    const dockY = config.dockY;
    const dockW = 245;
    const endPt = config.waypoints[config.waypoints.length - 1];
    const beamX = endPt[0] - config.destinationZoneOffset;

    // Subtle vertical docking alignment guide beam from rail zone to dock deck
    context.save();
    const beamGrad = context.createLinearGradient(0, endPt[1] + 4, 0, dockY);
    beamGrad.addColorStop(0, "rgba(88, 214, 141, 0.08)");
    beamGrad.addColorStop(1, "rgba(88, 214, 141, 0.2)");
    context.fillStyle = state.atDestinationTooTilted
      ? "rgba(255, 118, 117, 0.12)"
      : beamGrad;
    context.fillRect(beamX, endPt[1] + 4, config.destinationZoneOffset + 24, dockY - (endPt[1] + 4));
    context.restore();

    context.fillStyle = "#382a1e";
    for (const offset of [25, 95, 165, 215]) {
      context.fillRect(dockX + offset, dockY + 24, 18, 190);
    }

    context.fillStyle = "#25384b";
    context.fillRect(dockX, dockY + 14, dockW, 18);

    context.fillStyle = "#6c523d";
    context.fillRect(dockX - 8, dockY, dockW + 16, 16);

    context.save();
    context.beginPath();
    context.rect(dockX + 14, dockY - 5, 185, 8);
    context.clip();
    context.fillStyle = "#f5a623";
    context.fillRect(dockX + 14, dockY - 5, 185, 8);
    context.fillStyle = "#1a2530";
    for (let sx = dockX + 6; sx < dockX + 210; sx += 22) {
      context.beginPath();
      context.moveTo(sx, dockY - 5);
      context.lineTo(sx + 10, dockY - 5);
      context.lineTo(sx + 2, dockY + 3);
      context.lineTo(sx - 8, dockY + 3);
      context.closePath();
      context.fill();
    }
    context.restore();

    const mastX = dockX + 206;
    context.fillStyle = "#2d4359";
    context.fillRect(mastX, dockY - 76, 8, 76);

    const beaconColor = state.atDestinationTooTilted ? "#ff7675" : "#58d68d";
    context.fillStyle = state.atDestinationTooTilted
      ? "rgba(255, 118, 117, 0.28)"
      : "rgba(88, 214, 141, 0.28)";
    context.beginPath();
    context.arc(mastX + 4, dockY - 82, 16, 0, Math.PI * 2);
    context.fill();

    context.fillStyle = beaconColor;
    context.beginPath();
    context.arc(mastX + 4, dockY - 82, 6, 0, Math.PI * 2);
    context.fill();

    context.fillStyle = "#132234";
    context.strokeStyle = beaconColor;
    context.lineWidth = 1.5;
    roundedRectPath(context, dockX + 28, dockY - 46, 152, 28, 6);
    context.fill();
    context.stroke();

    context.fillStyle = "#eef5fc";
    context.font = "700 12px 'Segoe UI', sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("DESTINATION DOCK", dockX + 104, dockY - 32);
  }

  function drawSledAndLoad(context) {
    const sledX = state.sledX;
    const sledY = state.sledY;
    const cableLength = state.cableLength;
    const sledWidth = 92;
    const sledHeight = 32;
    const absDeg = Math.abs(getTiltDeg());
    const isDangerTense = state.cableTensionPercent >= TENSION_WARNING_PERCENT || state.cableSnapped;

    // Draw sled carriage rotated to follow current rail slope
    context.save();
    context.translate(sledX, sledY);
    context.rotate(state.railAngleRad);

    // Guide rollers riding on rail
    for (const wx of [-28, 28]) {
      context.fillStyle = "#9fb7ce";
      context.beginPath();
      context.arc(wx, -3, 7, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "#203244";
      context.beginPath();
      context.arc(wx, -3, 2.5, 0, Math.PI * 2);
      context.fill();
    }

    // Sled chassis
    context.fillStyle = "#263b52";
    context.strokeStyle =
      state.cableSnapped || absDeg > SAFE_TILT_LIMIT_DEG
        ? "#ff7675"
        : isDangerTense
        ? "#f5a623"
        : "#8ab0d4";
    context.lineWidth = 2;
    roundedRectPath(context, -sledWidth / 2, 4, sledWidth, sledHeight, 6);
    context.fill();
    context.stroke();

    // Amber safety bumper trim
    context.fillStyle = "#f5a623";
    context.fillRect(-sledWidth / 2 + 4, 8, sledWidth - 8, 5);

    // Winch drum & live inclinometer dial housing on sled
    const dialY = 24;
    context.fillStyle = "#162434";
    context.beginPath();
    context.arc(0, dialY, 10, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = "#4dd0e1";
    context.lineWidth = 1.5;
    context.stroke();

    context.save();
    context.translate(0, dialY);
    context.rotate(-state.angleRad - state.railAngleRad);
    context.strokeStyle =
      absDeg <= 4 ? "#58d68d" : absDeg <= SAFE_TILT_LIMIT_DEG ? "#f5a623" : "#ff7675";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(-6, 0);
    context.lineTo(6, 0);
    context.stroke();
    context.restore();

    context.restore();

    // Pivot point under sled in world coordinates
    const pivotDist = sledHeight + 4;
    const pivotX = sledX - Math.sin(state.railAngleRad) * pivotDist;
    const pivotY = sledY + Math.cos(state.railAngleRad) * pivotDist;

    context.save();
    context.translate(pivotX, pivotY);
    context.rotate(-state.angleRad);

    const vibX =
      isDangerTense && !state.cableSnapped ? Math.sin(state.elapsedTime * 55) * 1.6 : 0;

    if (state.cableSnapped) {
      const breakY = cableLength * 0.42;

      // Upper snapped cable stub
      context.strokeStyle = "#ff6b6b";
      context.lineWidth = 3.5;
      context.beginPath();
      context.moveTo(0, 0);
      context.lineTo(-4, breakY - 6);
      context.stroke();

      // Snap flash spark
      context.fillStyle = "#ffbe4d";
      context.beginPath();
      context.arc(-2, breakY, 7, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "#ff5c5c";
      context.beginPath();
      context.arc(-2, breakY, 3.5, 0, Math.PI * 2);
      context.fill();

      // Lower broken cable + dropped crate
      context.translate(4, state.snapDropOffset);
      context.rotate(0.18);

      context.strokeStyle = "#ff6b6b";
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(0, breakY + 10);
      context.lineTo(0, cableLength);
      context.stroke();
    } else {
      // Intact steel cable (glows red-amber when dangerously tense)
      context.strokeStyle = isDangerTense ? "#ff5c5c" : "#1f2d3a";
      context.lineWidth = isDangerTense ? 4.2 : 3.5;
      context.beginPath();
      context.moveTo(0, 0);
      context.lineTo(vibX, cableLength);
      context.stroke();

      context.strokeStyle = isDangerTense ? "#ffd166" : "#8aa1b8";
      context.lineWidth = 1.2;
      context.beginPath();
      context.moveTo(vibX - 0.8, 0);
      context.lineTo(vibX - 0.8, cableLength);
      context.stroke();
    }

    // Spreader bar / harpoon shackle
    context.fillStyle = "#304860";
    context.fillRect(vibX - 24, cableLength - 4, 48, 8);
    context.fillStyle = isDangerTense ? "#ff6b6b" : "#f5a623";
    context.beginPath();
    context.arc(vibX, cableLength, 4.5, 0, Math.PI * 2);
    context.fill();

    // Rigging slings down to cargo crate
    const crateW = 76;
    const crateH = 54;
    const crateX = vibX - crateW / 2;
    const crateY = cableLength + 14;

    context.strokeStyle = "#2b3e52";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(vibX - 20, cableLength + 4);
    context.lineTo(crateX + 10, crateY);
    context.moveTo(vibX + 20, cableLength + 4);
    context.lineTo(crateX + crateW - 10, crateY);
    context.stroke();

    // Hanging cargo load crate
    context.fillStyle = "#c97a2b";
    context.strokeStyle =
      state.cableSnapped || absDeg > SAFE_TILT_LIMIT_DEG ? "#ff7675" : "#5c340e";
    context.lineWidth = 2;
    roundedRectPath(context, crateX, crateY, crateW, crateH, 5);
    context.fill();
    context.stroke();

    // Crate bracing & stencil
    context.strokeStyle = "#8f5116";
    context.lineWidth = 2;
    context.strokeRect(crateX + 6, crateY + 6, crateW - 12, crateH - 12);

    context.fillStyle = "#fff1d6";
    context.font = "700 11px 'Consolas', monospace";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("CARGO", vibX, crateY + crateH / 2 - 6);
    context.fillText(state.cargoLabel, vibX, crateY + crateH / 2 + 8);

    context.restore();
  }

  function renderScene() {
    if (!ctx) return;
    const config = getConfig();
    ctx.clearRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    drawSkyAndWater(ctx, config);
    drawClouds(ctx, config);
    drawDistantHarborCranes(ctx);
    if (config.hasSpotlight) {
      drawSpotlightTowerAndSweep(ctx);
    }
    drawLaunchDock(ctx, config);
    drawDestinationDock(ctx, config);
    drawRouteAndPylons(ctx, config);
    drawSledAndLoad(ctx);
  }

  function gameLoop(timestamp) {
    if (!state.isPlaying || state.outcome !== "playing") {
      rafId = null;
      return;
    }

    if (state.isPaused) {
      lastFrameTime = timestamp;
      rafId = null;
      return;
    }

    if (!lastFrameTime) {
      lastFrameTime = timestamp;
    }

    const dt = Math.min(Math.max((timestamp - lastFrameTime) / 1000, 0.001), 0.05);
    lastFrameTime = timestamp;

    stepPhysics(dt);
    updateHud();
    updateOverlays();
    renderScene();

    if (state.outcome === "playing" && !state.isPaused) {
      rafId = window.requestAnimationFrame(gameLoop);
    } else {
      rafId = null;
    }
  }

  function startLoop() {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
    }
    lastFrameTime = 0;
    rafId = window.requestAnimationFrame(gameLoop);
  }

  function stopLoop() {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function togglePause() {
    if (!state.isPlaying || state.outcome !== "playing") return;
    state.isPaused = !state.isPaused;
    clearInputs();
    updateOverlays();
    if (state.isPaused) {
      stopLoop();
      renderScene();
    } else {
      startLoop();
    }
  }

  function resetScene() {
    const config = getConfig();
    const startSample = sampleRoute(config, 0);

    state.outcome = "playing";
    state.loseCause = "tilt";
    state.routePos = 0;
    state.routeSpeed = 0;
    state.segmentIndex = startSample.segmentIndex;
    state.sledX = startSample.x;
    state.sledY = startSample.y;
    state.railAngleRad = startSample.angleRad;
    state.sledAx = 0;
    state.cableLength = config.initialCableLength;
    state.winchVel = 0;
    state.angleRad = 0;
    state.angularVel = 0;
    state.cableTensionPercent = config.baseTension;
    state.tensionSpike = 0;
    state.cableSnapped = false;
    state.snapDropOffset = 0;
    state.overLimitSeconds = 0;
    state.atDestinationTooTilted = false;
    state.elapsedTime = 0;
    state.nodeStates = config.nodes.map(() => "pending");
    state.cargoLabel = config.level === 2 ? "N0-RIG" : "G1131";
    state.activeTensionBonus = 0;
    state.nodeNoticeText = "";
    state.nodeNoticeTimer = 0;
    state.isPaused = false;

    clearInputs();
    updateHud();
    updateOverlays();
    renderScene();

    if (state.isPlaying && rafId === null) {
      startLoop();
    }
  }

  function showGameScreen() {
    elements.startButton.blur();
    elements.startScreen.classList.add("is-hidden");
    elements.gameScreen.classList.remove("is-hidden");

    state.level = 1;
    state.isPlaying = true;
    resizeCanvas();
    resetScene();
  }

  function returnToStartScreen() {
    elements.continueButton.blur();
    stopLoop();
    state.isPlaying = false;
    state.level = 1;
    resetScene();

    elements.gameScreen.classList.add("is-hidden");
    elements.startScreen.classList.remove("is-hidden");
  }

  function handleWinContinue() {
    elements.continueButton.blur();
    if (state.level === 1) {
      state.level = 2;
      resetScene();
    } else {
      returnToStartScreen();
    }
  }

  function setMovementKey(event, isDown) {
    const code = event.code;
    const key = event.key.toLowerCase();

    if (code === "ArrowLeft" || code === "KeyA" || key === "a") {
      input.left = isDown;
      return true;
    }
    if (code === "ArrowRight" || code === "KeyD" || key === "d") {
      input.right = isDown;
      return true;
    }
    if (code === "ArrowUp" || code === "KeyW" || key === "w") {
      input.winchUp = isDown;
      return true;
    }
    if (code === "ArrowDown" || code === "KeyS" || key === "s") {
      input.winchDown = isDown;
      return true;
    }
    return false;
  }

  function handleKeyDown(event) {
    if (!state.isPlaying) return;

    const code = event.code;
    const key = event.key.toLowerCase();

    if (
      code === "ArrowLeft" ||
      code === "ArrowRight" ||
      code === "ArrowUp" ||
      code === "ArrowDown" ||
      code === "Space" ||
      event.key === " "
    ) {
      event.preventDefault();
    }

    if (code === "Space" || event.key === " ") {
      if (!event.repeat && state.outcome === "playing") {
        togglePause();
      }
      return;
    }

    if (code === "KeyR" || key === "r") {
      if (!event.repeat) {
        resetScene();
      }
      return;
    }

    if (state.isPaused || state.outcome !== "playing") return;
    setMovementKey(event, true);
  }

  function handleKeyUp(event) {
    if (!state.isPlaying) return;
    setMovementKey(event, false);
  }

  function init() {
    updateHud();
    elements.startButton.addEventListener("click", showGameScreen);
    elements.continueButton.addEventListener("click", handleWinContinue);
    elements.restartWinButton.addEventListener("click", () => {
      elements.restartWinButton.blur();
      resetScene();
    });
    elements.restartLoseButton.addEventListener("click", () => {
      elements.restartLoseButton.blur();
      resetScene();
    });

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", clearInputs);
    window.addEventListener("resize", () => {
      if (state.isPlaying) {
        resizeCanvas();
        renderScene();
      }
    });
  }

  init();
})();
