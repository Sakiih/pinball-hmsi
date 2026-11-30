import { SoundEngine } from './audio.js';
import {
  formatDateId,
  getHighScore,
  loadLeaderboard,
  resetLeaderboard,
  restoreDefaultLeaderboard,
  saveScore
} from './leaderboard.js';
import { PinballPhysics, PLAYFIELD_CX } from './physics.js';
import { PinballRenderer } from './renderer.js';

const STATE = {
  LOADING: 'LOADING',
  MENU: 'MENU',
  PLAYING: 'PLAYING',
  PAUSED: 'PAUSED',
  GAME_OVER: 'GAME_OVER',
  ERROR: 'ERROR'
};

const INITIAL_BALLS = 3;
const MAX_MULTIPLIER = 5;
const COMBO_WINDOW_MS = 1800;

const dom = {
  canvas: document.getElementById('pinball-canvas'),
  overlayLoading: document.getElementById('overlay-loading'),
  overlayError: document.getElementById('overlay-error'),
  overlayMenu: document.getElementById('overlay-menu'),
  overlayPaused: document.getElementById('overlay-paused'),
  liveStatus: document.getElementById('live-status'),

  hudScore: document.getElementById('hud-score'),
  hudMultiplier: document.getElementById('hud-multiplier'),
  hudBalls: document.getElementById('hud-balls'),
  hudHighscore: document.getElementById('hud-highscore'),

  btnStart: document.getElementById('btn-start'),
  btnReload: document.getElementById('btn-reload'),
  btnPause: document.getElementById('btn-pause'),
  btnResume: document.getElementById('btn-resume'),
  btnRestartPaused: document.getElementById('btn-restart-paused'),
  btnMute: document.getElementById('btn-mute'),
  iconSoundOn: document.getElementById('icon-sound-on'),
  iconSoundOff: document.getElementById('icon-sound-off'),
  muteLabel: document.getElementById('mute-label'),

  btnLeftFlipper: document.getElementById('btn-left-flipper'),
  btnRightFlipper: document.getElementById('btn-right-flipper'),
  btnPlunger: document.getElementById('btn-plunger'),

  btnDrawerToggle: document.getElementById('btn-drawer-toggle'),
  btnDrawerClose: document.getElementById('btn-drawer-close'),
  drawerBackdrop: document.getElementById('drawer-backdrop'),
  leaderboardPanel: document.getElementById('leaderboard-panel'),

  leaderboardList: document.getElementById('leaderboard-list'),
  leaderboardEmpty: document.getElementById('leaderboard-empty'),
  storageNotice: document.getElementById('storage-notice'),
  btnResetRequest: document.getElementById('btn-reset-request'),
  resetConfirmBar: document.getElementById('reset-confirm-bar'),
  btnResetConfirm: document.getElementById('btn-reset-confirm'),
  btnResetCancel: document.getElementById('btn-reset-cancel'),
  btnRestoreSeed: document.getElementById('btn-restore-seed'),

  gameoverModal: document.getElementById('gameover-modal'),
  btnModalClose: document.getElementById('btn-modal-close'),
  finalScore: document.getElementById('final-score'),
  newRecordTag: document.getElementById('new-record-tag'),
  statMaxMult: document.getElementById('stat-max-mult'),
  statBumperHits: document.getElementById('stat-bumper-hits'),
  saveScoreForm: document.getElementById('save-score-form'),
  playerNameInput: document.getElementById('player-name'),
  nameError: document.getElementById('name-error'),
  saveFeedback: document.getElementById('save-feedback'),
  btnSaveScore: document.getElementById('btn-save-score'),
  btnPlayAgain: document.getElementById('btn-play-again')
};

const audio = new SoundEngine();

let gameState = STATE.LOADING;
let physics = null;
let renderer = null;

let score = 0;
let multiplier = 1;
let maxMultiplier = 1;
let bumperHits = 0;
let ballsLeft = INITIAL_BALLS;
let previousHighScore = 0;
let comboStep = 0;
let lastComboAt = 0;
let highlightedScoreId = null;
let scoreSavedThisSession = false;
let lastFrameTime = 0;
let lastFocusedBeforeModal = null;

function createRankSvg(rank) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('rank-icon');

  const path = document.createElementNS(ns, 'path');
  if (rank === 1) {
    // Crown icon for #1
    path.setAttribute('d', 'M3 18h18v2H3v-2Zm0-2 2-9 5 4 2-6 2 6 5-4 2 9H3Z');
  } else {
    // Medal icon for #2 and #3
    path.setAttribute('d', 'M7 2h10l-2.5 6h-5L7 2Zm5 7a6 6 0 1 1 0 12 6 6 0 0 1 0-12Z');
  }
  svg.appendChild(path);
  return svg;
}

function renderLeaderboard(entries, storageAvailable = true) {
  dom.storageNotice.classList.toggle('hidden', storageAvailable);
  dom.leaderboardList.replaceChildren();

  if (!entries || entries.length === 0) {
    dom.leaderboardEmpty.classList.remove('hidden');
    dom.btnResetRequest.disabled = true;
    return;
  }

  dom.leaderboardEmpty.classList.add('hidden');
  dom.btnResetRequest.disabled = false;

  entries.forEach((entry, index) => {
    const rank = index + 1;
    const li = document.createElement('li');
    li.className = 'leaderboard-row';
    if (highlightedScoreId && entry.id === highlightedScoreId) {
      li.classList.add('is-highlighted');
    }

    const rankBadge = document.createElement('span');
    rankBadge.className = 'rank-badge';
    if (rank <= 3) {
      rankBadge.classList.add(`rank-${rank}`);
      rankBadge.appendChild(createRankSvg(rank));
    }
    const rankText = document.createElement('span');
    rankText.textContent = String(rank);
    rankBadge.appendChild(rankText);

    const meta = document.createElement('div');
    meta.className = 'player-meta';
    const nameEl = document.createElement('span');
    nameEl.className = 'player-name';
    nameEl.textContent = entry.name;
    const dateEl = document.createElement('span');
    dateEl.className = 'player-date';
    dateEl.textContent = formatDateId(entry.date);
    meta.append(nameEl, dateEl);

    const scoreEl = document.createElement('span');
    scoreEl.className = 'player-score';
    scoreEl.textContent = entry.score.toLocaleString('id-ID');

    li.append(rankBadge, meta, scoreEl);
    dom.leaderboardList.appendChild(li);
  });
}

function updateHud() {
  dom.hudScore.textContent = score.toLocaleString('id-ID');
  dom.hudMultiplier.textContent = `x${multiplier}`;

  const pips = dom.hudBalls.querySelectorAll('.ball-pip');
  pips.forEach((pip, index) => {
    pip.classList.toggle('is-active', index < ballsLeft);
  });
  dom.hudBalls.setAttribute('aria-label', `${ballsLeft} bola tersisa`);

  const topScore = Math.max(previousHighScore, score);
  dom.hudHighscore.textContent = topScore.toLocaleString('id-ID');
}

function updateMuteUi() {
  const muted = audio.isMuted();
  dom.btnMute.setAttribute('aria-pressed', String(muted));
  dom.iconSoundOn.classList.toggle('hidden', muted);
  dom.iconSoundOff.classList.toggle('hidden', !muted);
  dom.muteLabel.textContent = muted ? 'Bisu' : 'Suara';
}

function setOverlayState(state) {
  gameState = state;
  dom.overlayLoading.classList.toggle('hidden', state !== STATE.LOADING);
  dom.overlayError.classList.toggle('hidden', state !== STATE.ERROR);
  dom.overlayMenu.classList.toggle('hidden', state !== STATE.MENU);
  dom.overlayPaused.classList.toggle('hidden', state !== STATE.PAUSED);

  const canPause = state === STATE.PLAYING || state === STATE.PAUSED;
  dom.btnPause.disabled = !canPause;
  dom.btnPause.querySelector('.btn-label').textContent = state === STATE.PAUSED ? 'Lanjut' : 'Jeda';
  dom.btnPause.setAttribute(
    'aria-label',
    state === STATE.PAUSED ? 'Lanjutkan permainan (P)' : 'Jeda permainan (P)'
  );
}

function announce(message) {
  dom.liveStatus.textContent = message;
}

function addScore(basePoints) {
  const earned = basePoints * multiplier;
  score += earned;
  updateHud();
  return earned;
}

function handleBumperHit(bumper) {
  const now = performance.now();
  if (now - lastComboAt <= COMBO_WINDOW_MS) {
    comboStep += 1;
  } else {
    comboStep = 0;
  }
  lastComboAt = now;
  bumperHits += 1;

  const earned = addScore(100);
  audio.playBumper(comboStep);
  renderer.triggerComboGlow(0.65 + Math.min(comboStep, 5) * 0.07);
  renderer.spawnParticles(bumper.x, bumper.y, 12, '#FFE066');
  renderer.spawnFloatingText(bumper.x, bumper.y - 20, `+${earned}`, '#FFE066');
}

function handleSlingshotHit(sling) {
  const earned = addScore(50);
  const pos = sling.body.position;
  audio.playSlingshot();
  renderer.triggerComboGlow(0.45);
  renderer.spawnParticles(pos.x, pos.y, 8, '#F7B917');
  renderer.spawnFloatingText(pos.x, pos.y - 18, `+${earned}`, '#FFE066');
}

function handleRolloverHit(lane, newlyLit) {
  if (newlyLit) {
    const earned = addScore(50);
    renderer.spawnParticles(lane.x, lane.y, 8, '#FFE066');
    renderer.spawnFloatingText(lane.x, lane.y - 14, `+${earned}`, '#FFE066');
  }

  const allLit = physics.rollovers.every((item) => item.lit);
  if (allLit) {
    multiplier = Math.min(MAX_MULTIPLIER, multiplier + 1);
    maxMultiplier = Math.max(maxMultiplier, multiplier);
    const bonus = addScore(250);
    physics.resetRollovers();
    audio.playRollover(true);
    renderer.triggerComboGlow(1);
    renderer.spawnFloatingText(PLAYFIELD_CX, 148, `PENGALI x${multiplier} (+${bonus})`, '#FFFFFF');
    announce(`Pengali skor naik menjadi x${multiplier}`);
    updateHud();
  } else if (newlyLit) {
    audio.playRollover(false);
  }
}

function handleDrain() {
  ballsLeft = Math.max(0, ballsLeft - 1);
  audio.playDrain();
  comboStep = 0;

  if (ballsLeft > 0) {
    multiplier = 1;
    physics.resetRollovers();
    physics.resetBallToShooter();
    renderer.ballTrail.length = 0;
    updateHud();
    announce(`Bola masuk drain. Sisa ${ballsLeft} bola.`);
    return;
  }

  updateHud();
  openGameOverModal();
}

function openGameOverModal() {
  setOverlayState(STATE.GAME_OVER);
  audio.playGameOver();

  lastFocusedBeforeModal = document.activeElement;
  scoreSavedThisSession = false;

  dom.finalScore.textContent = score.toLocaleString('id-ID');
  dom.statMaxMult.textContent = `x${maxMultiplier}`;
  dom.statBumperHits.textContent = String(bumperHits);
  dom.newRecordTag.classList.toggle('hidden', !(score > previousHighScore && score > 0));

  dom.playerNameInput.value = '';
  dom.playerNameInput.disabled = false;
  dom.btnSaveScore.disabled = false;
  dom.nameError.classList.add('hidden');
  dom.nameError.textContent = '';
  dom.saveFeedback.classList.add('hidden');
  dom.saveFeedback.textContent = '';

  dom.gameoverModal.classList.remove('hidden');
  dom.playerNameInput.focus();
  announce(`Permainan selesai. Skor akhir ${score}.`);
}

function closeGameOverModal({ returnToMenu = false } = {}) {
  dom.gameoverModal.classList.add('hidden');
  if (returnToMenu && gameState === STATE.GAME_OVER) {
    setOverlayState(STATE.MENU);
  }
  if (lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === 'function') {
    lastFocusedBeforeModal.focus();
  }
}

function startNewGame() {
  audio.unlock();
  closeGameOverModal();

  score = 0;
  multiplier = 1;
  maxMultiplier = 1;
  bumperHits = 0;
  ballsLeft = INITIAL_BALLS;
  comboStep = 0;
  lastComboAt = 0;
  previousHighScore = getHighScore();

  physics.resetTableState();
  renderer.clearEffects();
  updateHud();
  setOverlayState(STATE.PLAYING);
  announce('Permainan dimulai. Tahan Spasi atau tombol Lontar untuk meluncurkan bola.');
}

function togglePause() {
  if (gameState === STATE.PLAYING) {
    physics.setFlipper('left', false);
    physics.setFlipper('right', false);
    physics.setPlungerCharging(false);
    dom.btnLeftFlipper.classList.remove('is-pressed');
    dom.btnRightFlipper.classList.remove('is-pressed');
    dom.btnPlunger.classList.remove('is-pressed');
    setOverlayState(STATE.PAUSED);
    announce('Permainan dijeda.');
  } else if (gameState === STATE.PAUSED) {
    lastFrameTime = performance.now();
    setOverlayState(STATE.PLAYING);
    announce('Permainan dilanjutkan.');
  }
}

function toggleMute() {
  audio.setMuted(!audio.isMuted());
  updateMuteUi();
  if (!audio.isMuted()) {
    audio.unlock();
  }
}

function setDrawerOpen(open) {
  dom.leaderboardPanel.classList.toggle('is-open', open);
  dom.drawerBackdrop.classList.toggle('hidden', !open);
  dom.btnDrawerToggle.setAttribute('aria-expanded', String(open));
  if (open) {
    dom.btnDrawerClose.focus();
  } else if (window.innerWidth <= 960) {
    dom.btnDrawerToggle.focus();
  }
}

function setFlipperState(side, pressed, playSound = true) {
  if (!physics || gameState !== STATE.PLAYING) {
    return;
  }
  const justActivated = physics.setFlipper(side, pressed);
  const button = side === 'left' ? dom.btnLeftFlipper : dom.btnRightFlipper;
  button.classList.toggle('is-pressed', pressed);
  if (justActivated && playSound) {
    audio.unlock();
    audio.playFlipper();
  }
}

function setPlungerState(charging) {
  if (!physics || gameState !== STATE.PLAYING) {
    return;
  }
  if (charging) {
    audio.unlock();
    physics.setPlungerCharging(true);
    dom.btnPlunger.classList.add('is-pressed');
  } else {
    dom.btnPlunger.classList.remove('is-pressed');
    const power = physics.releasePlunger();
    if (power > 0) {
      audio.playPlungerLaunch(power);
    }
  }
}

function bindTouchButton(button, onPress, onRelease) {
  let activePointerId = null;

  button.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    activePointerId = e.pointerId;
    onPress();
  });

  const release = (e) => {
    if (activePointerId === null || e.pointerId === activePointerId) {
      activePointerId = null;
      onRelease();
    }
  };

  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('pointerleave', release);
}

function bindEvents() {
  dom.btnStart.addEventListener('click', startNewGame);
  dom.btnResume.addEventListener('click', togglePause);
  dom.btnRestartPaused.addEventListener('click', startNewGame);
  dom.btnPause.addEventListener('click', togglePause);
  dom.btnMute.addEventListener('click', toggleMute);
  dom.btnReload.addEventListener('click', () => window.location.reload());

  dom.btnDrawerToggle.addEventListener('click', () => {
    const isOpen = dom.leaderboardPanel.classList.contains('is-open');
    setDrawerOpen(!isOpen);
  });
  dom.btnDrawerClose.addEventListener('click', () => setDrawerOpen(false));
  dom.drawerBackdrop.addEventListener('click', () => setDrawerOpen(false));

  dom.btnResetRequest.addEventListener('click', () => {
    dom.resetConfirmBar.classList.remove('hidden');
    dom.btnResetCancel.focus();
  });
  dom.btnResetCancel.addEventListener('click', () => {
    dom.resetConfirmBar.classList.add('hidden');
    dom.btnResetRequest.focus();
  });
  dom.btnResetConfirm.addEventListener('click', () => {
    highlightedScoreId = null;
    const { entries, storageAvailable } = resetLeaderboard();
    previousHighScore = 0;
    dom.resetConfirmBar.classList.add('hidden');
    renderLeaderboard(entries, storageAvailable);
    updateHud();
    announce('Papan peringkat telah dikosongkan.');
  });

  dom.btnRestoreSeed.addEventListener('click', () => {
    highlightedScoreId = null;
    const { entries, storageAvailable } = restoreDefaultLeaderboard();
    previousHighScore = entries.length > 0 ? entries[0].score : 0;
    renderLeaderboard(entries, storageAvailable);
    updateHud();
    announce('Skor contoh dipulihkan.');
  });

  dom.saveScoreForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (scoreSavedThisSession) {
      return;
    }

    const result = saveScore(dom.playerNameInput.value, score);
    if (!result.ok) {
      dom.nameError.textContent = result.error;
      dom.nameError.classList.remove('hidden');
      dom.playerNameInput.focus();
      return;
    }

    scoreSavedThisSession = true;
    dom.nameError.classList.add('hidden');
    dom.playerNameInput.disabled = true;
    dom.btnSaveScore.disabled = true;

    highlightedScoreId = result.savedId;
    previousHighScore = result.entries.length > 0 ? result.entries[0].score : score;
    renderLeaderboard(result.entries, result.storageAvailable);
    updateHud();

    dom.saveFeedback.textContent = result.isTopTen
      ? `Tersimpan di peringkat #${result.rank}.`
      : 'Skor tersimpan (belum masuk 10 besar).';
    dom.saveFeedback.classList.remove('hidden');
  });

  dom.btnPlayAgain.addEventListener('click', startNewGame);
  dom.btnModalClose.addEventListener('click', () => closeGameOverModal({ returnToMenu: true }));

  bindTouchButton(
    dom.btnLeftFlipper,
    () => setFlipperState('left', true),
    () => setFlipperState('left', false)
  );
  bindTouchButton(
    dom.btnRightFlipper,
    () => setFlipperState('right', true),
    () => setFlipperState('right', false)
  );
  bindTouchButton(
    dom.btnPlunger,
    () => setPlungerState(true),
    () => setPlungerState(false)
  );

  window.addEventListener('keydown', (e) => {
    const activeTag = document.activeElement?.tagName;
    const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA';

    if (e.code === 'Escape') {
      if (!dom.gameoverModal.classList.contains('hidden')) {
        e.preventDefault();
        closeGameOverModal({ returnToMenu: true });
        return;
      }
      if (dom.leaderboardPanel.classList.contains('is-open')) {
        e.preventDefault();
        setDrawerOpen(false);
        return;
      }
    }

    if (isTyping) {
      return;
    }

    if (e.code === 'KeyM' && !e.repeat) {
      toggleMute();
      return;
    }

    if (e.code === 'KeyP' && !e.repeat && (gameState === STATE.PLAYING || gameState === STATE.PAUSED)) {
      e.preventDefault();
      togglePause();
      return;
    }

    if (gameState !== STATE.PLAYING) {
      return;
    }

    if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      e.preventDefault();
      setFlipperState('left', true, !e.repeat);
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      e.preventDefault();
      setFlipperState('right', true, !e.repeat);
    } else if (e.code === 'Space' || e.code === 'ArrowDown') {
      e.preventDefault();
      if (!e.repeat) {
        setPlungerState(true);
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    if (gameState !== STATE.PLAYING) {
      return;
    }
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      setFlipperState('left', false, false);
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      setFlipperState('right', false, false);
    } else if (e.code === 'Space' || e.code === 'ArrowDown') {
      setPlungerState(false);
    }
  });

  window.addEventListener('blur', () => {
    if (physics && gameState === STATE.PLAYING) {
      setFlipperState('left', false, false);
      setFlipperState('right', false, false);
      if (physics.plungerCharging) {
        setPlungerState(false);
      }
    }
  });
}

function tick(timestamp) {
  if (!lastFrameTime) {
    lastFrameTime = timestamp;
  }
  const dtMs = Math.min(33, Math.max(4, timestamp - lastFrameTime));
  lastFrameTime = timestamp;

  if (gameState === STATE.PLAYING && physics) {
    physics.step(dtMs);
    if (physics.plungerCharging && physics.isBallInShooterZone()) {
      audio.playPlungerTick(physics.plungerCharge);
    }
    renderer.updateEffects(dtMs / 1000, physics.ball);
  }

  if (physics && renderer) {
    renderer.render(physics, multiplier);
  }

  window.requestAnimationFrame(tick);
}

function init() {
  updateMuteUi();

  const { entries, storageAvailable } = loadLeaderboard();
  previousHighScore = entries.length > 0 ? entries[0].score : 0;
  renderLeaderboard(entries, storageAvailable);
  updateHud();
  bindEvents();

  if (!window.Matter) {
    setOverlayState(STATE.ERROR);
    return;
  }

  renderer = new PinballRenderer(dom.canvas);
  physics = new PinballPhysics({
    onBumperHit: handleBumperHit,
    onSlingshotHit: handleSlingshotHit,
    onRolloverHit: handleRolloverHit,
    onDrain: handleDrain
  });

  setOverlayState(STATE.MENU);
  window.requestAnimationFrame(tick);
}

init();
