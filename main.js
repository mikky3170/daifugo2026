/* ====================================================================
 * ROYAL DAIFUGO - main.js 【前半 / 全2回】
 * [画面比率完全自動収容・進行連動保証・UI同期版]
 * ※ファイル先頭（1行目）から「cpuPlayTurn」末尾まで完全出力。
 * ==================================================================== */

/* ----------------------------------------------------
 * 1. ゲーム進行状態変数
 * ---------------------------------------------------- */
let isGameSessionActive = false;      // 対局卓が実際に稼働中かを示す統括セッションフラグ
let isAutoPlayMode = false;
let hasPlayerUsedAutoInMatch = false; // 対局中の代行使用追跡フラグ
let isSpectatePaused = false;         // 観戦モード専用 一時停止フラグ
let enableCardExchange = true;
let currentSpeed = 1;
let isSoundMuted = false;
let currentStatsTab = 'my';

let hands = { player: [], cpu1: [], cpu2: [], cpu3: [] };
let playerPassCounts = { player: 0, cpu1: 0, cpu2: 0, cpu3: 0 };
let hasPassedInRound = { player: false, cpu1: false, cpu2: false, cpu3: false };
let fieldCards = [];
let lastPlayedPlayer = null;
let currentTurnIndex = 0;
let consecutivePasses = 0;
let selectedIndices = [];
let isProcessing = false;              // 排他ロック
let finishedPlayers = [];
let playerStatusMap = {};
let previousRanks = {};
let isRevolution = false;
let isElevenBack = false;
let isExchangePhase = false;
let isPreExchangePhase = false;
let isExchangeTransitioning = false; // カード交換演出・受取確認インターバル防護フラグ
let requiredExchangeCount = 0;
let pendingReceivedCards = [];       // カード交換保留バッファ（大富豪・富豪用）
let gameEnded = true;                // 初期状態および待機時は安全のため true

// 大富豪連続防衛（連覇ストリーク）記録
let daifugoStreakCounts = { player: 0, cpu1: 0, cpu2: 0, cpu3: 0 };

// 禁止あがり自爆防止・確認待機フラグ
let pendingForbiddenConfirmation = false;
// 都落ち・反則負け記録
let foulPlayers = {};

let assignedCharacters = { player: null, cpu1: null, cpu2: null, cpu3: null };
let playedCardsHistory = [];
let currentRoundCards = [];
let clearedCardsHistory = [];
let cpuCooldowns = { player: 0, cpu1: 0, cpu2: 0, cpu3: 0 };

let scenarioMatchActionStats = {
  player: { eightCuts: 0, revolutions: 0, finishCard: null },
  cpu1: { eightCuts: 0, revolutions: 0, finishCard: null },
  cpu2: { eightCuts: 0, revolutions: 0, finishCard: null },
  cpu3: { eightCuts: 0, revolutions: 0, finishCard: null }
};

// 手番スタック監視用タイムスタンプ
let lastTurnActivityTimestamp = Date.now();

/* ============================================================
 * 2. 全画面（フルスクリーン）モード コントローラー
 * ============================================================ */
function isFullscreenActive() {
  return !!(
    document.fullscreenElement ||
    document.webkitFullscreenElement ||
    document.mozFullScreenElement ||
    document.msFullscreenElement
  );
}

function updateFullscreenButtonsUI() {
  const isFull = isFullscreenActive();
  const text = isFull ? '✖ 全画面解除' : '⛶ 全画面';
  document.querySelectorAll('.btn-fullscreen-toggle, #fullscreen-btn, #char-select-fullscreen-btn, #btn-fullscreen-toggle, #btn-map-fullscreen-toggle, #practice-finish-fullscreen-btn, #next-game-fullscreen-btn, #stage-clear-fullscreen-btn').forEach(b => {
    if (b) b.textContent = text;
  });
}

let isFullscreenToggling = false;
function toggleFullScreen() {
  isFullscreenToggling = false;
  const isFull = isFullscreenActive();

  try {
    if (typeof soundMgr !== 'undefined') soundMgr.playSelect();
  } catch (e) {}

  const resetLockAndSync = () => {
    isFullscreenToggling = false;
    updateFullscreenButtonsUI();
    setTimeout(updateFullscreenButtonsUI, 60);
    setTimeout(updateFullscreenButtonsUI, 240);
  };

  if (!isFull) {
    const docEl = document.documentElement;
    const req = docEl.requestFullscreen || docEl.webkitRequestFullscreen || docEl.mozRequestFullScreen || docEl.msRequestFullscreen;
    if (req) {
      try {
        const p = req.call(docEl);
        if (p && typeof p.then === 'function') {
          p.then(() => resetLockAndSync()).catch(() => resetLockAndSync());
        } else {
          resetLockAndSync();
        }
      } catch (err) {
        resetLockAndSync();
      }
    } else {
      resetLockAndSync();
    }
  } else {
    const exit = document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen || document.msExitFullscreen;
    if (exit) {
      try {
        const p = exit.call(document);
        if (p && typeof p.then === 'function') {
          p.then(() => resetLockAndSync()).catch(() => resetLockAndSync());
        } else {
          resetLockAndSync();
        }
      } catch (err) {
        resetLockAndSync();
      }
    } else {
      resetLockAndSync();
    }
  }

  resetLockAndSync();
}

['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange'].forEach(evt => {
  document.addEventListener(evt, () => {
    isFullscreenToggling = false;
    updateFullscreenButtonsUI();
    setTimeout(updateFullscreenButtonsUI, 60);
  });
});
window.addEventListener('focus', () => {
  isFullscreenToggling = false;
  updateFullscreenButtonsUI();
});
window.addEventListener('pageshow', () => {
  isFullscreenToggling = false;
  updateFullscreenButtonsUI();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    isFullscreenToggling = false;
    setTimeout(updateFullscreenButtonsUI, 80);
  }
});

/* ============================================================
 * 3. 演出バナー ＆ 一元化セッション終了関数 ＆ 飛翔着弾アニメーション
 * ============================================================ */
let eventBannerTimer = null;
let activeFlyingBanner = null;

function triggerEventBanner(text, bannerClass) {
  const banner = document.getElementById('event-banner');
  const bannerText = document.getElementById('event-banner-text');
  if (!banner || !bannerText) return;

  if (eventBannerTimer) clearTimeout(eventBannerTimer);

  banner.className = 'event-banner';
  bannerText.textContent = text;
  void banner.offsetWidth;

  banner.classList.add(bannerClass);

  eventBannerTimer = setTimeout(() => {
    banner.className = 'event-banner';
  }, 1900);
}

function triggerStatusFlyIn(bannerType, bannerText, targetBadgeId, onLanded) {
  if (activeFlyingBanner) {
    activeFlyingBanner.remove();
    activeFlyingBanner = null;
  }
  const oldBanner = document.getElementById('event-banner');
  if (oldBanner) oldBanner.className = 'event-banner';

  const targetBadge = document.getElementById(targetBadgeId);
  const viewport = document.getElementById('app-viewport') || document.body;

  const flyingEl = document.createElement('div');
  flyingEl.className = `flying-status-banner fly-${bannerType}`;
  flyingEl.innerHTML = `<div class="flying-banner-inner">${bannerText}</div>`;
  document.body.appendChild(flyingEl);
  activeFlyingBanner = flyingEl;

  const vpRect = viewport.getBoundingClientRect();
  const startX = vpRect.left + vpRect.width / 2;
  const startY = vpRect.top + vpRect.height * 0.44;

  flyingEl.style.left = `${startX}px`;
  flyingEl.style.top = `${startY}px`;
  flyingEl.style.transform = 'translate(-50%, -50%) scale(0.65)';
  flyingEl.style.opacity = '0';

  requestAnimationFrame(() => {
    flyingEl.style.transition = 'transform 0.22s cubic-bezier(0.18, 0.89, 0.32, 1.28), opacity 0.22s ease';
    flyingEl.style.transform = 'translate(-50%, -50%) scale(1.08)';
    flyingEl.style.opacity = '1';
  });

  setTimeout(() => {
    if (!flyingEl || !flyingEl.parentNode) return;

    let targetX = startX;
    let targetY = vpRect.top + 70;

    if (targetBadge) {
      const bRect = targetBadge.getBoundingClientRect();
      if (bRect.width > 0 && bRect.height > 0) {
        targetX = bRect.left + bRect.width / 2;
        targetY = bRect.top + bRect.height / 2;
      } else {
        const statusArea = document.getElementById('status-area');
        if (statusArea) {
          const sRect = statusArea.getBoundingClientRect();
          targetX = sRect.left + sRect.width / 2;
          targetY = sRect.top + sRect.height / 2;
        }
      }
    }

    flyingEl.style.transition = 'left 0.38s cubic-bezier(0.25, 1, 0.5, 1), top 0.38s cubic-bezier(0.25, 1, 0.5, 1), transform 0.38s cubic-bezier(0.25, 1, 0.5, 1), opacity 0.35s ease';
    flyingEl.style.left = `${targetX}px`;
    flyingEl.style.top = `${targetY}px`;
    flyingEl.style.transform = 'translate(-50%, -50%) scale(0.55)';
    flyingEl.style.opacity = '0.85';

    setTimeout(() => {
      if (flyingEl) {
        flyingEl.remove();
        if (activeFlyingBanner === flyingEl) activeFlyingBanner = null;
      }

      if (onLanded) onLanded();

      if (targetBadge) {
        targetBadge.classList.remove('landing-impact');
        void targetBadge.offsetWidth;
        targetBadge.classList.add('landing-impact');

        if (typeof soundMgr !== 'undefined') soundMgr.playTone(880, 1760, 'sine', 0.18, 0.25);

        setTimeout(() => {
          targetBadge.classList.remove('landing-impact');
        }, 700);
      }
    }, 380);
  }, 460);
}

function removeCardsFromHandSafe(hand, cardsToRemove) {
  if (!hand || !cardsToRemove || cardsToRemove.length === 0) return;
  cardsToRemove.forEach(targetCard => {
    const idx = hand.findIndex(c => isSameCard(c, targetCard));
    if (idx !== -1) {
      hand.splice(idx, 1);
    }
  });
}

function terminateCurrentSession(keepSeries = false) {
  currentSessionGeneration++;
  GameTimer.clearAll();

  isGameSessionActive = false;
  gameEnded = true;

  if (typeof ReplayManager !== 'undefined') {
    ReplayManager.stopAutoPlay();
  }

  if (activeFlyingBanner) {
    activeFlyingBanner.remove();
    activeFlyingBanner = null;
  }

  if (typeof MatchSeriesManager !== 'undefined') {
    if (MatchSeriesManager.nextMatchTimerId) {
      GameTimer.clear(MatchSeriesManager.nextMatchTimerId);
      MatchSeriesManager.nextMatchTimerId = null;
    }
    if (!keepSeries) {
      MatchSeriesManager.isActive = false;
    }
  }

  const isPreserveAuto = keepSeries && typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive && MatchSeriesManager.mode === 'auto';
  if (!isPreserveAuto) {
    isAutoPlayMode = false;
    hasPlayerUsedAutoInMatch = false;
  }
  isSpectatePaused = false;
  isProcessing = false;
  isExchangeTransitioning = false;
  pendingForbiddenConfirmation = false;
  foulPlayers = {};
  selectedIndices = [];
  pendingReceivedCards = [];
  lastTurnActivityTimestamp = Date.now();

  document.querySelectorAll('.card-play-anim').forEach(el => el.remove());
  document.querySelectorAll('.champion-particle').forEach(el => el.remove());

  const fieldEl = document.getElementById('field-cards');
  if (fieldEl) fieldEl.classList.remove('clear-animation');

  PLAYERS.forEach(p => {
    const pt = document.getElementById(`${p}-portrait`);
    if (pt) {
      pt.classList.remove('portrait-talk');
      if (pt.timeoutId) GameTimer.clear(pt.timeoutId);
    }
    const bubble = document.querySelector(`#${p} .dialogue-bubble, #${p}-area .dialogue-bubble`);
    if (bubble) {
      bubble.classList.remove('show');
      if (bubble.timeoutId) GameTimer.clear(bubble.timeoutId);
    }
    const box = document.getElementById(p === 'player' ? 'player-area' : p);
    if (box) box.classList.remove('is-speaking-parent');
  });

  const foulAlert = document.getElementById('player-foul-alert');
  if (foulAlert) {
    foulAlert.className = 'player-foul-alert is-hidden';
    foulAlert.textContent = '';
  }

  const banner = document.getElementById('event-banner');
  if (banner) {
    banner.className = 'event-banner';
    if (eventBannerTimer) clearTimeout(eventBannerTimer);
  }

  const modalsToClose = [
    'next-game-modal', 'modal-stage-clear', 'modal-scenario-next-match',
    'victory-popup', 'adv-overlay', 'practice-finish-modal', 'replay-modal'
  ];
  modalsToClose.forEach(id => {
    const m = document.getElementById(id);
    if (m) {
      m.classList.remove('active');
      if (id === 'adv-overlay') m.classList.add('is-hidden');
    }
  });

  AIStatusUI.restoreIdleState();
  AIStatusUI.clearAllBrainDots();
}

function getSpeedMultiplier() {
  const isSpectate = (typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive && MatchSeriesManager.mode === 'auto');
  const isAuto = isAutoPlayMode || isSpectate;

  if (!isAuto) {
    if (finishedPlayers.includes('player')) {
      return 1.4;
    }
    return 1.0;
  }

  let base = currentSpeed;
  if (base === 2) return 1.8;
  if (base === 3) return 2.8;
  return 1.0;
}

function findCardIndexInHand(hand, targetCard, excludeIndices = []) {
  if (!hand || !targetCard) return -1;
  return hand.findIndex((c, i) => {
    if (excludeIndices.includes(i)) return false;
    return isSameCard(c, targetCard);
  });
}

function clearReceivedCardHighlights() {
  let hasAny = false;
  if (hands.player) {
    hands.player.forEach(c => {
      if (c.isReceivedCard || c.isGivingCard) {
        c.isReceivedCard = false;
        c.isGivingCard = false;
        hasAny = true;
      }
    });
  }
  if (hasAny) {
    const handEl = document.getElementById('player-hand');
    if (handEl) {
      handEl.querySelectorAll('.card.card-received-highlight, .card.card-giving-highlight').forEach(el => {
        el.classList.remove('card-received-highlight', 'card-giving-highlight');
      });
    }
  }
}

/* ============================================================
 * 常時ハートビート監視（多重物理遮断防御壁版）
 * ============================================================ */
setInterval(() => {
  if (!isGameSessionActive) return;
  if (typeof gameEnded === 'undefined' || gameEnded) return;
  if (typeof finishedPlayers === 'undefined' || finishedPlayers.length >= 3) return;

  const charSelectOverlay = document.getElementById('char-select-overlay');
  if (charSelectOverlay && charSelectOverlay.classList.contains('active')) return;

  const screenMap = document.getElementById('screen-map');
  if (screenMap && screenMap.classList.contains('active')) return;

  const screenAvatar = document.getElementById('screen-avatar-select');
  if (screenAvatar && screenAvatar.classList.contains('active')) return;

  if (typeof OpeningManager !== 'undefined' && OpeningManager.isOpen) return;

  if (isExchangePhase || isPreExchangePhase || isExchangeTransitioning) return;
  if (isSpectatePaused) return;

  const now = Date.now();
  const curr = PLAYERS[Number(currentTurnIndex)];

  if (curr === 'player' && !isAutoPlayMode) {
    lastTurnActivityTimestamp = now;
    if (isProcessing) isProcessing = false;
    if (isExchangeTransitioning) isExchangeTransitioning = false;
    return;
  }

  if (isProcessing) {
    const processingStall = Math.max(4500, 5200 / getSpeedMultiplier());
    if (now - lastTurnActivityTimestamp > processingStall) {
      console.warn('[WATCHDOG] 処理ロックの滞留を自動リセットします。');
      isProcessing = false;
      lastTurnActivityTimestamp = now;
    }
    return;
  }

  const stallThreshold = Math.max(3500, 4200 / getSpeedMultiplier());
  if (now - lastTurnActivityTimestamp > stallThreshold) {
    console.warn(`[WATCHDOG ENGINE] CPU手番停滞(${curr})を検知！自動着手または正当なパスで解決します。`);

    document.querySelectorAll('.card-play-anim').forEach(c => c.remove());
    GameTimer.clearAll();
    isProcessing = false;
    lastTurnActivityTimestamp = Date.now();

    AIStatusUI.clearAllBrainDots();
    AIStatusUI.restoreIdleState();

    const rev = effectiveReverse();
    const rawMoves = getAllValidMoves(hands[curr] || [], fieldCards, rev, true, gameRules);
    const charDef = assignedCharacters[curr] || CHARACTER_DEFS.KING;
    const validMoves = filterCpuMovesForCharacter(charDef.id, rawMoves);

    if (fieldCards.length === 0) {
      if (validMoves && validMoves.length > 0) {
        const fallbackMove = validMoves[0];
        removeCardsFromHandSafe(hands[curr], fallbackMove);
        if (curr !== 'player') renderCpuStack(curr, hands[curr].length);
        playCardSuccessDirect(curr, fallbackMove);
        return;
      }
    }

    const seatNum = PLAYERS.indexOf(curr) + 1;
    AIDataLogger.recordStep(
      curr, seatNum, charDef, hands[curr], fieldCards, isRevolution, isElevenBack,
      consecutivePasses, hasPassedInRound, validMoves, null, null, false
    );

    playerPassCounts[curr]++;
    consecutivePasses++;
    selectedIndices = [];
    hasPassedInRound[curr] = true;

    const active = PLAYERS.filter(p => !finishedPlayers.includes(p));
    const willClear = (consecutivePasses >= active.length - 1 || consecutivePasses >= 3);
    AIDataLogger.recordTurnAction(seatNum, 'pass', [], willClear);

    setMessage(`${getPlayerDisplayName(curr)}がパスしました。`);
    render(false);
    nextTurn();
  }
}, 600);

/* ============================================================
 * 4. ゲーム開始 ＆ 進行ループ
 * ============================================================ */
function resetGame(reshuffle = false, keepRanks = false) {
  isProcessing = false;
  if (!keepRanks || reshuffle) {
    previousRanks = {};
    daifugoStreakCounts = { player: 0, cpu1: 0, cpu2: 0, cpu3: 0 };
  }
  if (reshuffle || !assignedCharacters.cpu1) pickRandomCPUCharacters();
  startNewGame();
}

function startNewGame() {
  const isSeriesActive = (typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive);
  terminateCurrentSession(isSeriesActive);

  isGameSessionActive = true;
  gameEnded = false;

  try {
    if (typeof soundMgr !== 'undefined') soundMgr.init();
    if (typeof bgmMgr !== 'undefined' && !isSoundMuted) {
      bgmMgr.setCharSelectPhase(false);
      bgmMgr.update(isRevolution, isElevenBack);
    }
  } catch (e) {}

  const isSpectate = (typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive && MatchSeriesManager.mode === 'auto');
  if (isSpectate) {
    isAutoPlayMode = true;
  } else if (!isAutoPlayMode) {
    currentSpeed = 1;
  }

  const patternName = (typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive)
    ? 'SCENARIO_BATTLE'
    : ((typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive)
      ? (isAutoPlayMode ? 'SERIES_AUTO' : 'SERIES_MANUAL')
      : (isAutoPlayMode ? 'OBSERVE_AUTO' : 'MANUAL_GAME'));
  AIDataLogger.startNewGame(patternName);

  const deck = shuffle(createDeck());
  isRevolution = false;
  isElevenBack = false;
  playedCardsHistory = [];
  currentRoundCards = [];
  clearedCardsHistory = [];
  cpuCooldowns = { player: 0, cpu1: 0, cpu2: 0, cpu3: 0 };
  hasPlayerUsedAutoInMatch = isAutoPlayMode;
  lastTurnActivityTimestamp = Date.now();
  pendingReceivedCards = [];
  isExchangeTransitioning = false;
  pendingForbiddenConfirmation = false;
  foulPlayers = {};

  scenarioMatchActionStats = {
    player: { eightCuts: 0, revolutions: 0, finishCard: null },
    cpu1: { eightCuts: 0, revolutions: 0, finishCard: null },
    cpu2: { eightCuts: 0, revolutions: 0, finishCard: null },
    cpu3: { eightCuts: 0, revolutions: 0, finishCard: null }
  };

  const dealOrder = shuffle([...PLAYERS]);
  hands.player = []; hands.cpu1 = []; hands.cpu2 = []; hands.cpu3 = [];
  deck.forEach((card, i) => hands[dealOrder[i % dealOrder.length]].push(card));
  PLAYERS.forEach(p => sortHand(hands[p], false));

  playerPassCounts = { player: 0, cpu1: 0, cpu2: 0, cpu3: 0 };
  hasPassedInRound = { player: false, cpu1: false, cpu2: false, cpu3: false };
  fieldCards = [];
  lastPlayedPlayer = null;
  currentTurnIndex = 0;
  consecutivePasses = 0;
  selectedIndices = [];
  finishedPlayers = [];
  playerStatusMap = {};

  updateStatusUI();
  bgmMgr.update(isRevolution, isElevenBack);
  AIStatusUI.restoreIdleState();
  AIStatusUI.clearAllBrainDots();

  const canExchange = enableCardExchange && (Object.keys(previousRanks).length > 0);

  if (canExchange) {
    isPreExchangePhase = true;
    isExchangePhase = false;

    if (isAutoPlayMode) {
      setMessage('🤖 カードが配られました。AI同士が階級カードを交換します...');
      render(true);
      GameTimer.set(() => {
        if (isPreExchangePhase && isGameSessionActive) proceedToExchange();
      }, 700 / getSpeedMultiplier());
    } else {
      setMessage('カードが配られました。下の「カード交換へ」を押してください。');
      render(true);
    }

    if (!ScenarioManager || !ScenarioManager.isActive) {
      SaveLoadManager.saveGameState(true, isAutoPlayMode ? 'auto' : 'player');
    }
  } else {
    isPreExchangePhase = false;
    isExchangePhase = false;
    setFirstTurnByDiamond3();
    render(true);

    if (!ScenarioManager || !ScenarioManager.isActive) {
      SaveLoadManager.saveGameState(true, isAutoPlayMode ? 'auto' : 'player');
    }

    checkTurn();
  }
}

function setFirstTurnByDiamond3() {
  let leaderPlayer = null;
  for (let i = 0; i < PLAYERS.length; i++) {
    const p = PLAYERS[i];
    const hasD3 = hands[p] && hands[p].some(c => 
      !c.isJoker &&
      normalizeCardSuit(c) === '♦' &&
      normalizeCardRank(c) === '3'
    );
    if (hasD3) {
      currentTurnIndex = i;
      leaderPlayer = p;
      break;
    }
  }
  if (!leaderPlayer) {
    currentTurnIndex = 0;
    leaderPlayer = 'player';
  }

  const pName = getPlayerDisplayName('player');
  const isSpectate = (typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive && MatchSeriesManager.mode === 'auto');

  // 大富豪防衛側の連覇告知
  const defenderPlayer = PLAYERS.find(pl => previousRanks[pl] === '大富豪');
  let streakBannerText = '';
  if (defenderPlayer && daifugoStreakCounts[defenderPlayer] >= 2) {
    const dName = getPlayerDisplayName(defenderPlayer);
    streakBannerText = `<br><span style="color:#ffd700; font-weight:800;">👑 【大富豪 ${daifugoStreakCounts[defenderPlayer]}連覇中】${dName}の防衛戦！</span>`;
  }

  if (leaderPlayer === 'player') {
    if (isSpectate) {
      setMessage(`ゲーム開始！${getPlayerDisplayName('player')}が「♦3」を持っています。${getPlayerDisplayName('player')}からスタート！${streakBannerText}`);
    } else {
      setMessage(`ゲーム開始！${pName}が「♦3」を持っています。最初に出すカードを選んでください。${streakBannerText}`);
    }
    checkAndTriggerDialogue('player', 'GAME_START');
  } else {
    setMessage(`${getPlayerDisplayName(leaderPlayer)}が「♦3」を持っています。${getPlayerDisplayName(leaderPlayer)}からスタート！${streakBannerText}`);
  }

  if (leaderPlayer !== 'player') {
    checkAndTriggerDialogue(leaderPlayer, 'GAME_START');
  }

  PLAYERS.filter(p => p !== 'player' && p !== leaderPlayer).forEach((otherCpu, idx) => {
    if (RandomManager.random() < 0.45) {
      GameTimer.set(() => {
        if (isGameSessionActive && !gameEnded && fieldCards.length === 0) {
          checkAndTriggerDialogue(otherCpu, 'GAME_START');
        }
      }, (idx + 1) * 750);
    }
  });
}

/* ----------------------------------------------------
 * 5. カード交換処理
 * ---------------------------------------------------- */
function proceedToExchange() {
  if (!isGameSessionActive) return;
  if (isProcessing) return;
  isProcessing = true;

  soundMgr.playSelect();
  isPreExchangePhase = false;
  isExchangeTransitioning = false;
  pendingReceivedCards = [];

  const goExBtn = document.getElementById('go-exchange-btn');
  if (goExBtn) goExBtn.disabled = true;

  try {
    let daifugo = null, fugo = null, hinmin = null, daihinmin = null;

    PLAYERS.forEach(p => {
      if (previousRanks[p] === '大富豪') daifugo = p;
      if (previousRanks[p] === '富豪') fugo = p;
      if (previousRanks[p] === '貧民') hinmin = p;
      if (previousRanks[p] === '大貧民') daihinmin = p;
    });

    const assignedSeats = [daifugo, fugo, hinmin, daihinmin].filter(Boolean);
    if (assignedSeats.length < 4 || new Set(assignedSeats).size < 4) {
      const unassigned = PLAYERS.filter(p => !assignedSeats.includes(p));
      if (!daifugo && unassigned.length > 0) daifugo = unassigned.shift();
      if (!fugo && unassigned.length > 0) fugo = unassigned.shift();
      if (!hinmin && unassigned.length > 0) hinmin = unassigned.shift();
      if (!daihinmin && unassigned.length > 0) daihinmin = unassigned.shift();
    }

    if (daihinmin && daihinmin !== 'player') {
      checkAndTriggerDialogue(daihinmin, 'EXCHANGE');
    }
    if (hinmin && hinmin !== 'player') {
      GameTimer.set(() => {
        if (isGameSessionActive) checkAndTriggerDialogue(hinmin, 'EXCHANGE');
      }, 400);
    }

    const isPlayerTribute = (daihinmin === 'player' || hinmin === 'player');

    if (isPlayerTribute) {
      isExchangePhase = false;
      sortHand(hands.player, false);
      const tributeCount = (daihinmin === 'player') ? 2 : 1;
      const startIndex = Math.max(0, hands.player.length - tributeCount);
      for (let i = startIndex; i < hands.player.length; i++) {
        if (hands.player[i]) {
          hands.player[i].isGivingCard = true;
        }
      }
      render(true);

      const tributeNames = hands.player.slice(startIndex).map(c => c.isJoker ? '🃏JOKER' : `${normalizeCardSuit(c)}${normalizeCardRank(c)}`).join(', ');
      const receiverRank = (daihinmin === 'player') ? '大富豪' : '富豪';
      setMessage(`【カード献上】最強カード【${tributeNames}】を${receiverRank}へ献上します`);

      GameTimer.set(() => {
        if (!isGameSessionActive) return;
        isProcessing = false;
        executeTributeExchange(daifugo, fugo, hinmin, daihinmin);
      }, 1000 / getSpeedMultiplier());
    } else {
      isProcessing = false;
      executeTributeExchange(daifugo, fugo, hinmin, daihinmin);
    }
  } catch (err) {
    console.error('⚠️ [EXCHANGE ERROR] proceedToExchange 例外救済:', err);
    isProcessing = false;
    isPreExchangePhase = false;
    isExchangePhase = false;
    isExchangeTransitioning = false;
    setFirstTurnByDiamond3();
    render(true);
    checkTurn();
  }
}

function safeSelectExchangeCards(hand, count) {
  if (!hand || hand.length === 0) return [];
  if (typeof selectExchangeCardsSmart === 'function') {
    try {
      return selectExchangeCardsSmart(hand, count);
    } catch (e) {
      console.warn('[CARD SELECT FALLBACK] selectExchangeCardsSmart例外:', e);
    }
  }
  const sorted = [...hand].sort((a, b) => (a.rankValue || 0) - (b.rankValue || 0));
  return sorted.slice(0, Math.min(count, sorted.length));
}

function executeTributeExchange(daifugo, fugo, hinmin, daihinmin) {
  if (!isGameSessionActive) return;
  try {
    let playerTributeStr = '';
    let playerReceivedStr = '';

    // ① 大貧民 ➔ 大富豪への献上
    if (daihinmin && daifugo && hands[daihinmin] && hands[daihinmin].length >= 2) {
      sortHand(hands[daihinmin], false);
      const tribute = hands[daihinmin].splice(hands[daihinmin].length - 2, 2);
      tribute.forEach(c => { if (c) c.isGivingCard = false; });

      if (daifugo === 'player') {
        pendingReceivedCards = tribute;
        if (typeof GameStorage !== 'undefined' && GameStorage.recordExchange) GameStorage.recordExchange(0, 2);
      } else {
        hands[daifugo].push(...tribute);
        sortHand(hands[daifugo], false);
      }

      if (daihinmin === 'player') {
        if (typeof GameStorage !== 'undefined' && GameStorage.recordExchange) GameStorage.recordExchange(2, 0);
        playerTributeStr = tribute.map(c => c.isJoker ? '🃏JOKER' : `${normalizeCardSuit(c)}${normalizeCardRank(c)}`).join(', ');
      }
    }

    // ② 貧民 ➔ 富豪への献上
    if (hinmin && fugo && hands[hinmin] && hands[hinmin].length >= 1) {
      sortHand(hands[hinmin], false);
      const tribute = hands[hinmin].splice(hands[hinmin].length - 1, 1);
      tribute.forEach(c => { if (c) c.isGivingCard = false; });

      if (fugo === 'player') {
        pendingReceivedCards = tribute;
        if (typeof GameStorage !== 'undefined' && GameStorage.recordExchange) GameStorage.recordExchange(0, 1);
      } else {
        hands[fugo].push(...tribute);
        sortHand(hands[fugo], false);
      }

      if (hinmin === 'player') {
        if (typeof GameStorage !== 'undefined' && GameStorage.recordExchange) GameStorage.recordExchange(1, 0);
        playerTributeStr = tribute.map(c => c.isJoker ? '🃏JOKER' : `${normalizeCardSuit(c)}${normalizeCardRank(c)}`).join(', ');
      }
    }

    // ③ 大富豪（CPU） ➔ 大貧民への下賜
    if (daifugo && daifugo !== 'player' && daihinmin && hands[daifugo]) {
      const cards = safeSelectExchangeCards(hands[daifugo], 2);
      removeCardsFromHandSafe(hands[daifugo], cards);

      if (daihinmin === 'player') {
        cards.forEach(c => { if (c) c.isReceivedCard = true; });
        playerReceivedStr = cards.map(c => c.isJoker ? '🃏JOKER' : `${normalizeCardSuit(c)}${normalizeCardRank(c)}`).join(', ');
      }
      hands[daihinmin].push(...cards);
      sortHand(hands[daihinmin], false);

      GameTimer.set(() => {
        if (isGameSessionActive) checkAndTriggerDialogue(daifugo, 'EXCHANGE');
      }, 600);
    }

    // ④ 富豪（CPU） ➔ 貧民への下賜
    if (fugo && fugo !== 'player' && hinmin && hands[fugo]) {
      const cards = safeSelectExchangeCards(hands[fugo], 1);
      removeCardsFromHandSafe(hands[fugo], cards);

      if (hinmin === 'player') {
        cards.forEach(c => { if (c) c.isReceivedCard = true; });
        playerReceivedStr = cards.map(c => c.isJoker ? '🃏JOKER' : `${normalizeCardSuit(c)}${normalizeCardRank(c)}`).join(', ');
      }
      hands[hinmin].push(...cards);
      sortHand(hands[hinmin], false);

      GameTimer.set(() => {
        if (isGameSessionActive) checkAndTriggerDialogue(fugo, 'EXCHANGE');
      }, 800);
    }

    // ⑤ プレイヤー役職に応じた分岐
    if (previousRanks.player === '大富豪') {
      isExchangePhase = true;
      requiredExchangeCount = 2;
      if (!ScenarioManager || !ScenarioManager.isActive) {
        SaveLoadManager.saveGameState(true, 'exchange');
      }
      if (isAutoPlayMode) {
        autoSelectExchangeCards('player', 2);
      } else {
        setMessage(`【カード交換】不要なカードを <strong>2枚</strong> 選び「交換決定」を押してください`);
        render(true);
      }
    } else if (previousRanks.player === '富豪') {
      isExchangePhase = true;
      requiredExchangeCount = 1;
      if (!ScenarioManager || !ScenarioManager.isActive) {
        SaveLoadManager.saveGameState(true, 'exchange');
      }
      if (isAutoPlayMode) {
        autoSelectExchangeCards('player', 1);
      } else {
        setMessage(`【カード交換】不要なカードを <strong>1枚</strong> 選び「交換決定」を押してください`);
        render(true);
      }
    } else {
      isExchangePhase = false;
      isExchangeTransitioning = true;
      PLAYERS.forEach(p => sortHand(hands[p], false));
      render(true);

      const downStr = playerReceivedStr || '受領';
      const upStr = playerTributeStr || '献上';
      setMessage(`【交換完了】下賜:${downStr} ⇄ 献上:${upStr}`);

      lastTurnActivityTimestamp = Date.now();
      isProcessing = true;
      GameTimer.set(() => {
        if (!isGameSessionActive) return;
        isExchangeTransitioning = false;
        clearReceivedCardHighlights();
        render(false);
        setFirstTurnByDiamond3();
        lastTurnActivityTimestamp = Date.now();
        isProcessing = false;
        checkTurn();
      }, 1200 / getSpeedMultiplier());
    }
  } catch (err2) {
    console.error('⚠️ [EXCHANGE ERROR] executeTributeExchange 例外救済:', err2);
    isProcessing = false;
    isExchangePhase = false;
    isExchangeTransitioning = false;
    setFirstTurnByDiamond3();
    render(true);
    checkTurn();
  }
}

function autoSelectExchangeCards(player, count) {
  if (!isGameSessionActive) return;
  isProcessing = true;
  const cards = safeSelectExchangeCards(hands[player], count);
  selectedIndices = [];
  cards.forEach(c => {
    const idx = findCardIndexInHand(hands[player], c, selectedIndices);
    if (idx > -1) selectedIndices.push(idx);
  });
  render(true);
  GameTimer.set(() => {
    if (!isGameSessionActive) return;
    isProcessing = false;
    confirmExchange();
  }, 900 / getSpeedMultiplier());
}

function confirmExchange() {
  if (!isGameSessionActive) return;
  if (selectedIndices.length !== requiredExchangeCount) {
    setMessage(`カードを正しく${requiredExchangeCount}枚選択してください。`);
    return;
  }
  soundMgr.playCardPlay();

  const isDaifugo = (previousRanks.player === '大富豪');
  const target = isDaifugo
    ? PLAYERS.find(p => previousRanks[p] === '大貧民')
    : PLAYERS.find(p => previousRanks[p] === '貧民');

  const given = selectedIndices.map(idx => hands.player[idx]).filter(Boolean);
  removeCardsFromHandSafe(hands.player, given);

  if (target) {
    hands[target].push(...given);
    sortHand(hands[target], false);
  }

  const receivedTextList = [];
  if (pendingReceivedCards && pendingReceivedCards.length > 0) {
    pendingReceivedCards.forEach(c => {
      c.isReceivedCard = true;
      hands.player.push(c);
      receivedTextList.push(c.isJoker ? '🃏JOKER' : `${normalizeCardSuit(c)}${normalizeCardRank(c)}`);
    });
    pendingReceivedCards = [];
  }

  const givenTextList = given.map(c => c.isJoker ? '🃏JOKER' : `${normalizeCardSuit(c)}${normalizeCardRank(c)}`);

  selectedIndices = [];
  isExchangePhase = false;
  isExchangeTransitioning = true;
  PLAYERS.forEach(p => sortHand(hands[p], false));

  const givenStr = givenTextList.join(', ');
  const receivedStr = receivedTextList.join(', ');

  render(true);
  setMessage(`【交換完了】受取:${receivedStr} ⇄ 放出:${givenStr}`);

  lastTurnActivityTimestamp = Date.now();
  isProcessing = true;
  GameTimer.set(() => {
    if (!isGameSessionActive) return;
    isExchangeTransitioning = false;
    clearReceivedCardHighlights();
    render(false);
    setFirstTurnByDiamond3();
    lastTurnActivityTimestamp = Date.now();
    isProcessing = false;
    checkTurn();
  }, 1200 / getSpeedMultiplier());
}

/* ----------------------------------------------------
 * 6. プレイヤー操作 ＆ 打牌処理
 * ---------------------------------------------------- */
function toggleSelectCardByCard(card) {
  if (!card) return;
  const idx = hands.player.findIndex(c => isSameCard(c, card));
  if (idx > -1) toggleSelectCard(idx);
}

function toggleSelectCard(index) {
  if (!isGameSessionActive || gameEnded) return;
  if (isAutoPlayMode) return;
  if (isPreExchangePhase || isExchangeTransitioning) return;
  if (!isExchangePhase && PLAYERS[Number(currentTurnIndex)] !== 'player') return;

  if (isProcessing && !isExchangePhase) {
    if (PLAYERS[Number(currentTurnIndex)] === 'player') {
      isProcessing = false;
    } else {
      return;
    }
  }

  clearReceivedCardHighlights();
  pendingForbiddenConfirmation = false;

  if (index < 0 || index >= hands.player.length) return;

  selectedIndices = selectedIndices.filter(i => i >= 0 && i < hands.player.length && hands.player[i] !== undefined);

  const handEl = document.getElementById('player-hand');
  const cardEls = handEl ? handEl.children : [];
  const selPos = selectedIndices.indexOf(index);

  if (selPos > -1) {
    selectedIndices.splice(selPos, 1);
    soundMgr.playDeselect();
    if (cardEls[index]) cardEls[index].classList.remove('selected');
  } else {
    if (isExchangePhase && selectedIndices.length >= requiredExchangeCount) {
      const removed = selectedIndices.shift();
      if (cardEls[removed]) cardEls[removed].classList.remove('selected');
    }
    selectedIndices.push(index);
    soundMgr.playSelect();
    if (cardEls[index]) cardEls[index].classList.add('selected');
  }

  if (isExchangePhase) {
    const curLen = selectedIndices.length;
    const req = requiredExchangeCount;
    if (curLen === 0) {
      setMessage(`【カード交換】不要なカードを <strong>${req}枚</strong> 選び「交換決定」を押してください`);
    } else if (curLen < req) {
      setMessage(`【カード交換】あと <strong>${req - curLen}枚</strong> 選択してください`);
    } else {
      setMessage(`✅ <strong>${req}枚</strong> 選択完了！「交換決定」を押してください`);
    }
  }

  updateControlsOnly();
}

let playerPlayDebounceTimer = null;

function playerPlayCard() {
  if (!isGameSessionActive || gameEnded) return;
  if (PLAYERS[Number(currentTurnIndex)] !== 'player') {
    return;
  }

  if (isAutoPlayMode) return;
  if (isPreExchangePhase || isExchangeTransitioning || isExchangePhase) return;

  if (playerPlayDebounceTimer) return;
  playerPlayDebounceTimer = setTimeout(() => { playerPlayDebounceTimer = null; }, 120);

  if (isProcessing) {
    isProcessing = false;
  }

  selectedIndices = selectedIndices.filter(i => i >= 0 && i < hands.player.length && hands.player[i] !== undefined);

  if (selectedIndices.length === 0) {
    setMessage('出したいカードを選択してください。');
    return;
  }

  clearReceivedCardHighlights();

  const cards = selectedIndices.map(i => hands.player[i]).filter(Boolean);
  if (cards.length !== selectedIndices.length) {
    selectedIndices = [];
    render(true);
    setMessage('手札選択を同期し直しました。再度カードを選んでください。');
    return;
  }

  const rev = effectiveReverse();
  if (!isValidPlay(cards, fieldCards, rev)) {
    setMessage('選択したカードはルール上出すことができません。');
    return;
  }

  const isLastMove = (cards.length === hands.player.length);
  let activeRules = { forbiddenFinish: true };
  try {
    if (typeof getActiveGameRules === 'function') {
      activeRules = getActiveGameRules(gameRules);
    }
  } catch (e) {
    activeRules = { forbiddenFinish: true };
  }

  const currentRevState = (typeof isRevolution !== 'undefined') ? !!isRevolution : false;
  let isDirectForbidden = false;
  let willTrapForbidden = false;

  try {
    if (typeof isForbiddenFinish === 'function') {
      isDirectForbidden = isLastMove && isForbiddenFinish(cards, currentRevState);
    }
    if (typeof willLeaveOnlyForbiddenCards === 'function') {
      willTrapForbidden = willLeaveOnlyForbiddenCards(cards, hands.player, currentRevState, activeRules);
    }
  } catch (e) {
    console.warn('[反則判定ガード]', e);
  }

  const foulAlert = document.getElementById('player-foul-alert');

  if (activeRules.forbiddenFinish && (isDirectForbidden || willTrapForbidden)) {
    if (GAME_SETTINGS.forbiddenFinishAlert && !pendingForbiddenConfirmation) {
      pendingForbiddenConfirmation = true;
      soundMgr.playPass();

      if (isDirectForbidden) {
        triggerEventBanner('⚠️ 禁止あがり警告 ⚠️', 'banner-foul');
        if (foulAlert) {
          foulAlert.className = 'player-foul-alert';
          foulAlert.textContent = '⚠️ 反則負け（禁止あがり）になります！もう一度押すと強行';
          foulAlert.classList.remove('is-hidden');
        }
      } else if (willTrapForbidden) {
        triggerEventBanner('⚠️ 禁止カード詰み警告 ⚠️', 'banner-foul');
        if (foulAlert) {
          foulAlert.className = 'player-foul-alert';
          foulAlert.textContent = '⚠️ 残りが禁止カードのみになり詰みます！もう一度押すと強行';
          foulAlert.classList.remove('is-hidden');
        }
      }
      return;
    }
  }

  pendingForbiddenConfirmation = false;
  lastTurnActivityTimestamp = Date.now();
  isProcessing = true;

  if (foulAlert && !foulPlayers.player) foulAlert.classList.add('is-hidden');

  let validMoves = [];
  try {
    validMoves = getAllValidMoves(hands.player, fieldCards, rev, false, activeRules);
  } catch (e) {
    validMoves = [cards];
  }

  AIDataLogger.recordStep(
    'player', 1, assignedCharacters.player, hands.player, fieldCards, isRevolution, isElevenBack,
    consecutivePasses, hasPassedInRound, validMoves, cards, null, true
  );

  const playedIndices = [...selectedIndices];
  animateCardMovement('player', playedIndices, cards, () => {
    if (!isGameSessionActive) return;
    removeCardsFromHandSafe(hands.player, cards);
    playCardSuccess('player', cards, false, playedIndices);
  });
}

function playerPass() {
  if (!isGameSessionActive || gameEnded) return;
  if (PLAYERS[Number(currentTurnIndex)] !== 'player') {
    return;
  }

  if (isProcessing) {
    isProcessing = false;
  }

  if (fieldCards.length === 0) {
    setMessage('親番（場にカードがない状態）ではパスできません。カードを選んで出してください。');
    return;
  }

  clearReceivedCardHighlights();
  pendingForbiddenConfirmation = false;

  const foulAlert = document.getElementById('player-foul-alert');
  if (foulAlert && !foulPlayers.player) foulAlert.classList.add('is-hidden');

  if (selectedIndices.length > 0) {
    setMessage('💬 カードが選択されています。選択を解除するか「カードを出す」を押してください。');
    return;
  }

  lastTurnActivityTimestamp = Date.now();

  const rev = effectiveReverse();
  let validMoves = [];
  try {
    validMoves = getAllValidMoves(hands.player, fieldCards, rev);
  } catch (e) {
    validMoves = [];
  }

  AIDataLogger.recordStep(
    'player', 1, assignedCharacters.player, hands.player, fieldCards, isRevolution, isElevenBack,
    consecutivePasses, hasPassedInRound, validMoves, null, null, true
  );

  selectedIndices = [];
  const handEl = document.getElementById('player-hand');
  if (handEl) {
    const cardEls = handEl.querySelectorAll('.card.selected');
    cardEls.forEach(el => el.classList.remove('selected'));
  }
  updateControlsOnly();

  soundMgr.playPass();
  checkAndTriggerDialogue('player', 'PASS');
  processPass('player');
}

function playCardSuccessDirect(player, cards) {
  if (!isGameSessionActive) return;
  clearReceivedCardHighlights();
  lastTurnActivityTimestamp = Date.now();

  const wasLoneJoker = fieldCards.length === 1 && (fieldCards[0].isJoker || normalizeCardRank(fieldCards[0]) === 'JOKER');
  fieldCards = cards;
  currentRoundCards.push(...cards);
  lastPlayedPlayer = player;
  consecutivePasses = 0;
  selectedIndices = [];
  playedCardsHistory.push(...cards);

  PLAYERS.forEach(p => { hasPassedInRound[p] = false; });

  const isSpade3Return = wasLoneJoker && cards.length === 1 && !cards[0].isJoker && normalizeCardSuit(cards[0]) === '♠' && normalizeCardRank(cards[0]) === '3';
  if (cards.length >= 4) {
    isRevolution = !isRevolution;
    scenarioMatchActionStats[player].revolutions++;
    const revAfter = effectiveReverse();
    PLAYERS.forEach(p => sortHand(hands[p], revAfter));
  }
  const isElevenBackCard = cards.some(c => normalizeCardRank(c) === 'J');
  if (isElevenBackCard) {
    isElevenBack = true;
    const revAfter = effectiveReverse();
    PLAYERS.forEach(p => sortHand(hands[p], revAfter));
  }
  const isEight = cards.some(c => normalizeCardRank(c) === '8');
  if (isEight) {
    scenarioMatchActionStats[player].eightCuts++;
  }

  const seatNum = PLAYERS.indexOf(player) + 1;
  AIDataLogger.recordTurnAction(seatNum, 'play', cards, isEight || isSpade3Return);

  const prevDaifugoId = Object.keys(previousRanks).find(k => previousRanks[k] === '大富豪');
  const activeList = PLAYERS.filter(p => !finishedPlayers.includes(p));
  const finishEvaluation = evaluatePlayFinish({
    playerId: player,
    playedCards: cards,
    remainingHand: hands[player],
    previousDaifugoId: prevDaifugoId,
    currentRankings: [...finishedPlayers],
    activePlayers: activeList,
    currentRev: (typeof isRevolution !== 'undefined') ? !!isRevolution : false,
    rules: gameRules
  });

  if (finishEvaluation.status === 'FORBIDDEN_FINISH') {
    finishedPlayers.push(player);
    playerStatusMap[player] = '大貧民';
    foulPlayers[player] = '反則負け';
    if (player === 'player') {
      triggerEventBanner('⚠️ 反則負け（禁止あがり） ⚠️', 'banner-foul');
    }
  } else if (finishEvaluation.status === 'FINISH') {
    if (!finishedPlayers.includes(player)) {
      finishedPlayers.push(player);
      assignWinRank(player);
      scenarioMatchActionStats[player].finishCard = cards[0];
    }
    if (finishEvaluation.capitalFallVictim) {
      const victim = finishEvaluation.capitalFallVictim;
      if (!finishedPlayers.includes(victim)) {
        finishedPlayers.push(victim);
        playerStatusMap[victim] = '大貧民';
        foulPlayers[victim] = '都落ち';

        if (victim === 'player') {
          triggerEventBanner('🏛️ 都落ち発動！ 🏛️', 'banner-eight-cut');
          const foulAlert = document.getElementById('player-foul-alert');
          if (foulAlert) {
            foulAlert.className = 'player-foul-alert is-capital-fall';
            foulAlert.textContent = '🏛️ 都落ち発動！ 他者が先にあがったため大貧民確定（離脱）';
            foulAlert.classList.remove('is-hidden');
          }
        }
      }
    }
  }

  updateStatusUI();
  bgmMgr.update(isRevolution, isElevenBack);
  render(true);

  if (isEight || isSpade3Return) {
    clearFieldDirect(player);
  } else {
    nextTurn();
  }
}

function playCardSuccess(player, cards, needFullRedraw = false, playedIndices = []) {
  if (!isGameSessionActive) return;
  clearReceivedCardHighlights();
  lastTurnActivityTimestamp = Date.now();

  const wasLoneJoker = fieldCards.length === 1 && (fieldCards[0].isJoker || normalizeCardRank(fieldCards[0]) === 'JOKER');
  fieldCards = cards;
  currentRoundCards.push(...cards);
  lastPlayedPlayer = player;
  consecutivePasses = 0;
  selectedIndices = [];
  playedCardsHistory.push(...cards);

  PLAYERS.forEach(p => {
    hasPassedInRound[p] = false;
  });

  const cardStr = cards.map(c => (c.isJoker ? `${normalizeCardSuit(c)}JOKER` : `${normalizeCardSuit(c)}${normalizeCardRank(c)}`)).join(' ');
  let actionText = `${getPlayerDisplayName(player)}が「${cardStr}」を出しました。`;
  let hasSpecial = false;
  let specialType = null;

  const isSpade3Return = wasLoneJoker && cards.length === 1 && !cards[0].isJoker && normalizeCardSuit(cards[0]) === '♠' && normalizeCardRank(cards[0]) === '3';
  const isJokerSolo = cards.length === 1 && (cards[0].isJoker || normalizeCardRank(cards[0]) === 'JOKER');

  if (isSpade3Return) {
    actionText += '<br>⚔️ スペード3返し発動！ジョーカーを撃破し場を流します！';
    triggerEventBanner('⚔️ ♠3返し ⚔️', 'banner-eight-cut');
    hasSpecial = true;
    specialType = 'STRONG';
    soundMgr.playSpade3Return();
  } else if (isJokerSolo) {
    actionText += '<br>ジョーカー、絶対強者の一撃！';
    hasSpecial = true; specialType = 'STRONG';
    soundMgr.playJoker();
  }

  if (cards.length >= 4) {
    const wasRev = isRevolution;
    isRevolution = !isRevolution;
    if (wasRev) {
      actionText += '<br>⚡ 革命返し成立！秩序が戻った！';
      triggerStatusFlyIn('revolution-reverse', '⚡ 革命返し！ ⚡', 'revolution-status', () => {
        updateStatusUI();
      });
    } else {
      actionText += '<br>⚡ 革命発生！強弱が逆転！';
      triggerStatusFlyIn('revolution', '⚡ REVOLUTION ⚡', 'revolution-status', () => {
        updateStatusUI();
      });
    }
    scenarioMatchActionStats[player].revolutions++;
    const revAfter = effectiveReverse();
    PLAYERS.forEach(p => sortHand(hands[p], revAfter));
    needFullRedraw = true; hasSpecial = true; specialType = 'REVOLUTION';
  }

  const isEleven = cards.some(c => normalizeCardRank(c) === 'J');
  if (isEleven) {
    isElevenBack = true;
    actionText += '<br>⚡ 11バック発動！';
    triggerStatusFlyIn('eleven-back', '⚡ 11 BACK ⚡', 'eleven-back-status', () => {
      updateStatusUI();
    });
    const revAfter = effectiveReverse();
    PLAYERS.forEach(p => sortHand(hands[p], revAfter));
    needFullRedraw = true; hasSpecial = true;
    if (!specialType) specialType = 'ELEVEN_BACK';
  }

  const isEight = cards.some(c => normalizeCardRank(c) === '8');
  if (isEight) {
    actionText += '<br>⚔️ 8切り発動！';
    triggerEventBanner('⚔️ 8切り ⚔️', 'banner-eight-cut');
    scenarioMatchActionStats[player].eightCuts++;
    hasSpecial = true;
    if (!specialType) specialType = 'EIGHT_CUT';
  }

  const seatNum = PLAYERS.indexOf(player) + 1;
  const isClearedAction = isEight || isSpade3Return;
  AIDataLogger.recordTurnAction(seatNum, 'play', cards, isClearedAction);

  if (hasSpecial && !isSpade3Return && !isJokerSolo) soundMgr.playSpecial();

  const prevDaifugoId = Object.keys(previousRanks).find(k => previousRanks[k] === '大富豪');
  const activeList = PLAYERS.filter(p => !finishedPlayers.includes(p));
  const finishEvaluation = evaluatePlayFinish({
    playerId: player,
    playedCards: cards,
    remainingHand: hands[player],
    previousDaifugoId: prevDaifugoId,
    currentRankings: [...finishedPlayers],
    activePlayers: activeList,
    currentRev: (typeof isRevolution !== 'undefined') ? !!isRevolution : false,
    rules: gameRules
  });

  let hasPlayerCapitalFallen = false;

  if (finishEvaluation.status === 'FORBIDDEN_FINISH') {
    finishedPlayers.push(player);
    playerStatusMap[player] = '大貧民';
    foulPlayers[player] = '反則負け';
    soundMgr.playTone(220, 110, 'sawtooth', 0.4, 0.3);
    if (player === 'player') {
      triggerEventBanner('⚠️ 反則負け（禁止あがり） ⚠️', 'banner-foul');
    }
    actionText += `<br><span style="color:#ff6b6b; font-weight:bold;">⚠️ 【反則負け】${getPlayerDisplayName(player)}が禁止カードであがったため失格・大貧民確定！</span>`;
  } else if (finishEvaluation.status === 'FINISH') {
    if (!finishedPlayers.includes(player)) {
      finishedPlayers.push(player);
      assignWinRank(player);
      scenarioMatchActionStats[player].finishCard = cards[0];
      soundMgr.playWin();

      // 連覇判定
      const streak = daifugoStreakCounts[player] || 1;
      const streakText = (playerStatusMap[player] === '大富豪' && streak >= 2) ? ` (👑 ${streak}連覇達成！)` : '';

      actionText += `<br>${getPlayerDisplayName(player)}が上がり！<br>【${playerStatusMap[player]}】確定！${streakText}`;
      checkAndTriggerDialogue(player, 'WIN');
    }

    if (finishEvaluation.capitalFallVictim) {
      const victim = finishEvaluation.capitalFallVictim;
      if (!finishedPlayers.includes(victim)) {
        finishedPlayers.push(victim);
        playerStatusMap[victim] = '大貧民';
        foulPlayers[victim] = '都落ち';
        actionText += `<br><span style="color:#ffd700; font-weight:bold;">🏛️ 【都落ち】前大富豪（${getPlayerDisplayName(victim)}）が1位になれなかったため失格・大貧民転落！</span>`;
        checkAndTriggerDialogue(victim, 'LOSE');

        if (victim === 'player') {
          hasPlayerCapitalFallen = true;
          triggerEventBanner('🏛️ 都落ち発動！ 🏛️', 'banner-eight-cut');
          const foulAlert = document.getElementById('player-foul-alert');
          if (foulAlert) {
            foulAlert.className = 'player-foul-alert is-capital-fall';
            foulAlert.textContent = '🏛️ 都落ち発動！ 他者が先にあがったため大貧民確定（離脱）';
            foulAlert.classList.remove('is-hidden');
          }
        }
      }
    }
  }

  setMessage(actionText);
  updateStatusUI();
  bgmMgr.update(isRevolution, isElevenBack);

  const hasWon = hands[player].length === 0;
  if (!hasWon) {
    checkAndTriggerDialogue(player, specialType || 'PLAY_CARD', cards);
  }

  if (!ScenarioManager || !ScenarioManager.isActive) {
    SaveLoadManager.saveGameState(true, player);
  }

  if (needFullRedraw) render(true);
  else if (player === 'player') { syncPlayerHandAfterPlay(playedIndices); render(false); }
  else render(false);

  if (hasPlayerCapitalFallen) {
    isProcessing = true;
    GameTimer.set(() => {
      if (!isGameSessionActive) return;
      isProcessing = false;
      if (isEight || isSpade3Return) {
        clearFieldDirect(player);
      } else {
        nextTurn();
      }
    }, 1800 / getSpeedMultiplier());
    return;
  }

  if (isEight || isSpade3Return) {
    clearFieldDirect(player);
  } else {
    nextTurn();
  }
}

function assignWinRank(player) {
  const ranks = ['大富豪', '富豪', '貧民', '大貧民'];
  for (let r of ranks) {
    if (!Object.values(playerStatusMap).includes(r)) {
      playerStatusMap[player] = r;

      if (r === '大富豪') {
        if (previousRanks[player] === '大富豪') {
          daifugoStreakCounts[player] = (daifugoStreakCounts[player] || 1) + 1;
        } else {
          daifugoStreakCounts[player] = 1;
        }
        showVictoryPopup(player);
      } else {
        daifugoStreakCounts[player] = 0;
      }
      break;
    }
  }
}

function processPass(player) {
  if (!isGameSessionActive) return;
  if (fieldCards.length === 0) {
    return;
  }

  clearReceivedCardHighlights();
  lastTurnActivityTimestamp = Date.now();

  playerPassCounts[player]++;
  consecutivePasses++;
  selectedIndices = [];
  hasPassedInRound[player] = true;

  const seatNum = PLAYERS.indexOf(player) + 1;
  const active = PLAYERS.filter(p => !finishedPlayers.includes(p));
  const willClear = (consecutivePasses >= active.length - 1 || consecutivePasses >= 3);
  AIDataLogger.recordTurnAction(seatNum, 'pass', [], willClear);

  if (player !== 'player') checkAndTriggerDialogue(player, 'PASS');
  setMessage(`${getPlayerDisplayName(player)}がパスしました。`);

  if (!ScenarioManager || !ScenarioManager.isActive) {
    SaveLoadManager.saveGameState(true, player);
  }

  render(false);
  nextTurn();
}

function nextTurn() {
  if (!isGameSessionActive) return;
  lastTurnActivityTimestamp = Date.now();
  isProcessing = false;

  const foulAlert = document.getElementById('player-foul-alert');
  if (foulAlert && !foulPlayers.player) foulAlert.classList.add('is-hidden');

  const active = PLAYERS.filter(p => !finishedPlayers.includes(p));

  if (active.length <= 1) {
    if (active.length === 1) {
      const last = active[0];
      finishedPlayers.push(last);
      assignWinRank(last);
      checkAndTriggerDialogue(last, 'LOSE');
    }
    gameEnded = true;
    isGameSessionActive = false;
    previousRanks = { ...playerStatusMap };

    PLAYERS.forEach(p => {
      const pt = document.getElementById(`${p}-portrait`);
      if (pt) pt.classList.remove('portrait-talk');
      const bubble = document.querySelector(`#${p} .dialogue-bubble, #${p}-area .dialogue-bubble`);
      if (bubble) bubble.classList.remove('show');
      AIStatusUI.clearBrainDot(p);
    });

    const rankValues = { '大富豪': 1, '富豪': 2, '貧民': 3, '大貧民': 4 };
    const seatResults = PLAYERS.map((p, idx) => ({
      seat: idx + 1,
      charId: assignedCharacters[p]?.id || p,
      charName: (assignedCharacters[p]?.id === 'GILGAMESH') ? 'ギルガメッシュ' : getPlayerDisplayName(p),
      finalRank: rankValues[playerStatusMap[p]] || 4,
      rankTitle: playerStatusMap[p]
    }));
    const remainingCardsMap = {};
    PLAYERS.forEach((p, idx) => { remainingCardsMap[`seat_${idx + 1}`] = AIDataLogger.serializeCards(hands[p]); });
    
    AIDataLogger.recordEpisodeEnd(seatResults, remainingCardsMap);

    render(false);

    const msgBox = document.getElementById('message-text');
    const existingMsg = msgBox ? msgBox.innerHTML : '';
    const hasFoulOrCapital = Object.keys(foulPlayers).length > 0;
    if (existingMsg && hasFoulOrCapital) {
      setMessage(`${existingMsg}<br><strong style="color:#ffd700;">【ゲームセット】全員の順位が確定しました。</strong>`);
    } else {
      setMessage('ゲームセット！全員の順位が確定しました。');
    }

    const finishDelay = hasFoulOrCapital ? Math.max(1600, 2000 / getSpeedMultiplier()) : Math.max(700, 900 / getSpeedMultiplier());
    isProcessing = true;

    GameTimer.set(() => {
      isProcessing = false;
      GameEventManager.emit('gameEnd', {
        playerStatusMap: { ...playerStatusMap },
        finishedPlayers: [...finishedPlayers],
        previousRanks: { ...previousRanks },
        actionStats: { ...scenarioMatchActionStats },
        isAutoPlayMode: isAutoPlayMode,
        hasUsedAuto: hasPlayerUsedAutoInMatch
      });
    }, finishDelay);

    return;
  }

  const isAllActivePassed = active.length > 0 && active.every(p => hasPassedInRound[p]);
  const othersPassed = lastPlayedPlayer && active.filter(p => p !== lastPlayedPlayer).every(p => hasPassedInRound[p]);
  const isParentFinishedAndAllPassed = lastPlayedPlayer && finishedPlayers.includes(lastPlayedPlayer) && active.every(p => hasPassedInRound[p]);
  const isConsecutiveLimit = consecutivePasses >= active.length;

  if (fieldCards.length > 0 && (isAllActivePassed || othersPassed || isParentFinishedAndAllPassed || isConsecutiveLimit)) {
    clearFieldDirect();
    return;
  }

  let nextIdx = currentTurnIndex;
  let loopCount = 0;
  let found = false;

  while (loopCount < PLAYERS.length * 2) {
    nextIdx = (nextIdx + 1) % PLAYERS.length;
    loopCount++;
    const p = PLAYERS[nextIdx];

    if (!finishedPlayers.includes(p)) {
      if (fieldCards.length > 0 && lastPlayedPlayer === p) {
        currentTurnIndex = nextIdx;
        clearFieldDirect();
        return;
      }

      if (!hasPassedInRound[p]) {
        currentTurnIndex = nextIdx;
        found = true;
        break;
      }
    }
  }

  if (!found) {
    clearFieldDirect();
    return;
  }

  checkTurn();
}

function clearFieldDirect(nextPlayer = null) {
  if (!isGameSessionActive) return;
  lastTurnActivityTimestamp = Date.now();

  clearedCardsHistory.push(...currentRoundCards);
  currentRoundCards = [];
  fieldCards = [];
  consecutivePasses = 0;

  const fieldEl = document.getElementById('field-cards');
  if (fieldEl) {
    fieldEl.innerHTML = '';
    fieldEl.classList.remove('clear-animation');
  }

  PLAYERS.forEach(p => hasPassedInRound[p] = false);

  let redraw = false;
  if (isElevenBack) {
    isElevenBack = false;
    const revAfter = effectiveReverse();
    PLAYERS.forEach(p => sortHand(hands[p], revAfter));
    selectedIndices = [];
    redraw = true;
  }

  updateStatusUI();
  bgmMgr.update(isRevolution, isElevenBack);

  const activeSurvivors = PLAYERS.filter(p => !finishedPlayers.includes(p));
  if (activeSurvivors.length <= 1) {
    nextTurn();
    return;
  }

  if (nextPlayer && !finishedPlayers.includes(nextPlayer)) {
    currentTurnIndex = PLAYERS.indexOf(nextPlayer);
  } else if (lastPlayedPlayer && !finishedPlayers.includes(lastPlayedPlayer)) {
    currentTurnIndex = PLAYERS.indexOf(lastPlayedPlayer);
  } else {
    let candidateSeat = lastPlayedPlayer ? PLAYERS.indexOf(lastPlayedPlayer) : currentTurnIndex;
    let searchCount = 0;
    let resolved = false;
    while (searchCount < PLAYERS.length) {
      candidateSeat = (candidateSeat + 1) % PLAYERS.length;
      searchCount++;
      if (!finishedPlayers.includes(PLAYERS[candidateSeat])) {
        currentTurnIndex = candidateSeat;
        resolved = true;
        break;
      }
    }
    if (!resolved) {
      const survivor = PLAYERS.find(pl => !finishedPlayers.includes(pl));
      if (survivor) currentTurnIndex = PLAYERS.indexOf(survivor);
    }
  }

  lastPlayedPlayer = null;
  isProcessing = false;
  render(redraw);

  const leadP = PLAYERS[Number(currentTurnIndex)];
  if (leadP === 'player') {
    setMessage(`場が流れました。${getPlayerDisplayName('player')}の親番です。自由に出すカードを選んでください。`);
  } else {
    setMessage(`場が流れました。${getPlayerDisplayName(leadP)}の親番から再開します。`);
  }

  checkTurn();
}

function checkTurn() {
  if (!isGameSessionActive || gameEnded || finishedPlayers.length >= 3) return;
  if (isSpectatePaused || isExchangeTransitioning) return;

  lastTurnActivityTimestamp = Date.now();
  isProcessing = false;

  let curr = PLAYERS[Number(currentTurnIndex)];
  
  if (!curr || finishedPlayers.includes(curr)) {
    let searchCount = 0;
    let nextCandidate = currentTurnIndex;
    let foundActive = false;
    while (searchCount < PLAYERS.length) {
      nextCandidate = (nextCandidate + 1) % PLAYERS.length;
      searchCount++;
      if (!finishedPlayers.includes(PLAYERS[nextCandidate])) {
        currentTurnIndex = nextCandidate;
        curr = PLAYERS[currentTurnIndex];
        foundActive = true;
        break;
      }
    }
    if (!foundActive) {
      nextTurn();
      return;
    }
  }

  const speed = getSpeedMultiplier();

  if (curr === 'player' && !isAutoPlayMode) {
    isProcessing = false;
    isExchangeTransitioning = false;
    pendingForbiddenConfirmation = false;
    currentSpeed = 1;
    AIStatusUI.restoreIdleState();
    AIStatusUI.clearAllBrainDots();
    render(false);

    if (!ScenarioManager || !ScenarioManager.isActive) {
      SaveLoadManager.saveGameState(true, 'player');
    }
  } else {
    isProcessing = true;
    render(false);

    const charDef = assignedCharacters[curr];
    const isTarget = isPythonServerTargetChar(charDef?.id);

    if (isTarget) {
      AIStatusUI.setBrainDot(curr, true, AIStatusUI.isServerOnline);
    }

    const baseDelay = isTarget ? 880 : 720;
    const tickDelay = Math.max(260, baseDelay / speed);
    GameTimer.set(() => {
      if (isGameSessionActive && !gameEnded) {
        cpuPlayTurn(curr);
      }
    }, tickDelay);
  }
}

async function cpuPlayTurn(cpu) {
  if (!isGameSessionActive || gameEnded || finishedPlayers.includes(cpu) || isSpectatePaused || isExchangeTransitioning) {
    AIStatusUI.clearBrainDot(cpu);
    isProcessing = false;
    return;
  }

  if (cpu === 'player' && !isAutoPlayMode) {
    AIStatusUI.clearBrainDot('player');
    isProcessing = false;
    render(false);
    return;
  }

  const activeGen = currentSessionGeneration;
  lastTurnActivityTimestamp = Date.now();

  try {
    const isSpectate = (typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive && MatchSeriesManager.mode === 'auto');
    const isPlayerAuto = (cpu === 'player' && isAutoPlayMode);

    if (isPlayerAuto && !isSpectate) {
      hasPlayerUsedAutoInMatch = true;
    }

    const charDef = assignedCharacters[cpu] || CHARACTER_DEFS.KING;

    const isTargetServerChar = isPythonServerTargetChar(charDef?.id);
    AIStatusUI.setBrainDot(cpu, true, AIStatusUI.isServerOnline);

    const rev = effectiveReverse();
    const rawMoves = getAllValidMoves(hands[cpu] || [], fieldCards, rev, true, gameRules);
    const validMoves = filterCpuMovesForCharacter(charDef.id, rawMoves);
    let move = null;

    if (validMoves.length === 0) {
      move = null;
    } else if (isTargetServerChar && AIStatusUI.isServerOnline) {
      move = await askPythonAI(hands[cpu], fieldCards, validMoves, 'apex', cpu, activeGen);
      if (!isGameSessionActive || activeGen !== currentSessionGeneration) {
        AIStatusUI.clearBrainDot(cpu);
        isProcessing = false;
        return;
      }
    } else {
      const explicitContext = {
        hands: hands,
        fieldCards: fieldCards,
        rev: rev,
        finished: finishedPlayers,
        assigned: assignedCharacters,
        rules: gameRules
      };
      move = decideCpuMove(cpu, explicitContext);
    }

    if (fieldCards.length === 0 && (!move || move.length === 0) && validMoves.length > 0) {
      const currentRevState = (typeof isRevolution !== 'undefined') ? !!isRevolution : false;
      const safeLead = validMoves.filter(m => !isForbiddenFinish(m, currentRevState));
      move = safeLead.length > 0 ? safeLead[0] : validMoves[0];
    }

    if (!isGameSessionActive || activeGen !== currentSessionGeneration || gameEnded || isSpectatePaused || isExchangeTransitioning) {
      AIStatusUI.clearBrainDot(cpu);
      isProcessing = false;
      return;
    }

    if (cpu === 'player' && !isAutoPlayMode) {
      AIStatusUI.clearBrainDot('player');
      isProcessing = false;
      render(false);
      return;
    }

    const seatNum = PLAYERS.indexOf(cpu) + 1;
    AIDataLogger.recordStep(
      cpu,
      seatNum,
      charDef,
      hands[cpu],
      fieldCards,
      isRevolution,
      isElevenBack,
      consecutivePasses,
      hasPassedInRound,
      validMoves,
      move,
      null,
      false
    );

    if (move && move.length > 0) {
      AIStatusUI.clearBrainDot(cpu);
      AIStatusUI.restoreIdleState();

      const playedIndices = [];
      move.forEach(c => {
        const idx = findCardIndexInHand(hands[cpu], c, playedIndices);
        if (idx > -1) {
          playedIndices.push(idx);
        }
      });

      animateCardMovement(cpu, playedIndices, move, () => {
        if (!isGameSessionActive) return;
        removeCardsFromHandSafe(hands[cpu], move);
        if (cpu !== 'player') renderCpuStack(cpu, hands[cpu].length);
        playCardSuccess(cpu, move, false, playedIndices);
      });
    } else {
      if (fieldCards.length === 0 && hands[cpu] && hands[cpu].length > 0) {
        const forcedMove = [hands[cpu][0]];
        removeCardsFromHandSafe(hands[cpu], forcedMove);
        if (cpu !== 'player') renderCpuStack(cpu, hands[cpu].length);
        playCardSuccess(cpu, forcedMove, false, [0]);
        return;
      }

      AIStatusUI.clearBrainDot(cpu);
      AIStatusUI.restoreIdleState();
      isProcessing = false;
      soundMgr.playPass();
      processPass(cpu);
    }
  } catch (err) {
    if (!isGameSessionActive || activeGen !== currentSessionGeneration || gameEnded) return;
    console.error(`[CPU Turn Error] ${cpu}:`, err);
    AIStatusUI.clearBrainDot(cpu);
    AIStatusUI.restoreIdleState();
    isProcessing = false;
    soundMgr.playPass();
    processPass(cpu);
  }
}

/* ====================================================================
 * ROYAL DAIFUGO - main.js 【後半 / 全2回】
 * [画面比率完全自動収容・進行連動保証・UI同期・全データバックアップ搭載版]
 * ※「7. DOM描画・手札アニメーション・UI同期」からファイル末尾まで完全出力。
 * ==================================================================== */

/* ----------------------------------------------------
 * 7. DOM描画・手札アニメーション・UI同期
 * ---------------------------------------------------- */
function createCardElement(card) {
  const el = document.createElement('div');
  const receivedClass = card.isReceivedCard ? ' card-received-highlight' : '';
  const givingClass = card.isGivingCard ? ' card-giving-highlight' : '';

  if (card.isJoker || normalizeCardRank(card) === 'JOKER') {
    const isSun = (card.jokerId === 'J1' || card.suitClass === 'joker-sun' || normalizeCardSuit(card) === '★');
    if (isSun) {
      el.className = `card joker joker-sun${receivedClass}${givingClass}`;
      el.innerHTML = `
        <div class="card-top">
          <span class="card-suit-symbol">★</span>
          <span class="card-rank">JOKER</span>
        </div>
        <span class="card-center-icon">🃏</span>
        <div class="card-watermark">☀️</div>
      `;
    } else {
      el.className = `card joker joker-moon${receivedClass}${givingClass}`;
      el.innerHTML = `
        <div class="card-top">
          <span class="card-suit-symbol">☆</span>
          <span class="card-rank">JOKER</span>
        </div>
        <span class="card-center-icon">🎭</span>
        <div class="card-watermark">🌙</div>
      `;
    }
  } else {
    const disp = normalizeCardRank(card);
    const isPicture = (disp === 'J' || disp === 'Q' || disp === 'K');
    const crownHtml = isPicture ? '<span class="royal-crown-mini">👑</span>' : '';
    const rankClass = (disp === '2') ? ' card-rank-2' : '';
    const suitSym = normalizeCardSuit(card) || '♠';
    const sClass = (
      suitSym === '♠' ? 'spade' :
      suitSym === '♥' ? 'heart' :
      suitSym === '♦' ? 'diamond' : 'club'
    );
    
    el.className = `card ${sClass}${rankClass}${receivedClass}${givingClass}`;
    el.innerHTML = `
      <div class="card-top">
        <span class="card-suit-symbol">${suitSym}</span>
        <span class="card-rank">${disp}${crownHtml}</span>
      </div>
      <div class="card-watermark">${suitSym}</div>
    `;
  }
  return el;
}

function renderCpuStack(cpuId, count) {
  const stack = document.getElementById(`${cpuId}-stack`);
  if (!stack) return;
  stack.innerHTML = '';
  if (count <= 0) return;

  const isTablet = window.innerWidth >= 600;
  const cardW = isTablet ? 30 : 22;
  let maxStackW = isTablet ? 65 : 52;

  if (cpuId === 'cpu2') {
    maxStackW = isTablet ? 220 : 185;
  }

  let overlapPx = 0;
  if (count > 1) {
    const step = (maxStackW - cardW) / (count - 1);
    overlapPx = Math.floor(step - cardW);
    const maxOverlap = isTablet ? -20 : -24;
    overlapPx = Math.min(0, Math.max(overlapPx, maxOverlap));
  }

  stack.style.setProperty('--cpu-overlap', `${overlapPx}px`);

  for (let i = 0; i < count; i++) {
    const back = document.createElement('div');
    back.className = 'card-back';
    stack.appendChild(back);
  }
}

function updateHandOverlap() {
  const handEl = document.getElementById('player-hand');
  if (!handEl) return;
  const cards = handEl.querySelectorAll(':scope > .card');
  const n = cards.length;
  if (n <= 1) {
    handEl.style.removeProperty('--hand-overlap');
    return;
  }

  const viewportW = window.innerWidth || document.documentElement.clientWidth || 360;
  const effectiveMaxW = Math.min(viewportW, 520);
  const containerW = effectiveMaxW - 8;
  const cardWidth = cards[0].offsetWidth || (viewportW <= 600 ? 44 : 54);

  let marginPx = 0;
  if (n <= 5) {
    marginPx = 0;
  } else {
    const needed = (containerW - cardWidth) / (n - 1) - cardWidth;
    const minStep = 13;
    const maxOverlap = -(cardWidth - minStep);
    marginPx = Math.min(0, Math.max(maxOverlap, Math.floor(needed)));
  }

  handEl.style.setProperty('--hand-overlap', `${marginPx}px`);
}

function updateFieldOverlap() {
  const container = document.getElementById('field-container-el');
  const fieldEl = document.getElementById('field-cards');
  if (!container || !fieldEl) return;

  const cards = fieldEl.querySelectorAll(':scope > .card');
  const n = cards.length;
  if (n <= 1) {
    fieldEl.style.removeProperty('--field-overlap');
    return;
  }

  const cardWidth = cards[0].offsetWidth || 44;
  const availableW = container.clientWidth - 12;
  const normalTotal = n * cardWidth + (n - 1) * 3;

  if (normalTotal <= availableW) {
    fieldEl.style.setProperty('--field-overlap', '3px');
    return;
  }

  const overlapMargin = (availableW - cardWidth) / (n - 1) - cardWidth;
  fieldEl.style.setProperty('--field-overlap', `${Math.min(3, overlapMargin)}px`);
}

function syncPlayerHandAfterPlay(playedIndices) {
  const handEl = document.getElementById('player-hand');
  if (!handEl) return;
  const cardEls = Array.from(handEl.children);
  [...playedIndices].filter(i => i >= 0).sort((a, b) => b - a).forEach(idx => {
    if (cardEls[idx]) cardEls[idx].remove();
  });
  Array.from(handEl.children).forEach((el, i) => {
    const c = hands.player[i];
    el.style.zIndex = i + 1;
    el.classList.remove('selected');
    el.onclick = () => toggleSelectCardByCard(c);
  });
  updateHandOverlap();
}

function animateCardMovement(player, indices, cardsToPlay, callback) {
  if (!isGameSessionActive) {
    callback();
    return;
  }
  isProcessing = true;
  lastTurnActivityTimestamp = Date.now();
  soundMgr.playCardPlay();
  const speed = getSpeedMultiplier();
  const targetContainer = document.getElementById('field-container-el');
  const targetRect = targetContainer ? targetContainer.getBoundingClientRect() : { left: window.innerWidth / 2 - 40, top: 200, width: 80, height: 90 };
  const originRects = [];

  document.querySelectorAll('.card-play-anim').forEach(c => c.remove());

  if (player === 'player') {
    const handEl = document.getElementById('player-hand');
    const els = handEl ? handEl.querySelectorAll('.card') : [];
    if (indices && indices.length > 0) {
      indices.forEach(i => {
        if (els[i]) {
          originRects.push(els[i].getBoundingClientRect());
          els[i].style.visibility = 'hidden';
        }
      });
    }
    if (originRects.length === 0 && handEl) {
      const hRect = handEl.getBoundingClientRect();
      cardsToPlay.forEach((_, i) => originRects.push({ left: hRect.left + 20 + (i * 20), top: hRect.top, width: 44, height: 64 }));
    }
  } else {
    const stack = document.getElementById(`${player}-stack`) || document.getElementById(player);
    const rect = stack ? stack.getBoundingClientRect() : { left: 40, top: 120, width: 40, height: 60 };
    cardsToPlay.forEach((_, i) => originRects.push({ left: rect.left + (i * 8), top: rect.top, width: 36, height: 52 }));
  }

  if (originRects.length === 0) {
    isProcessing = false;
    callback();
    return;
  }

  const clones = cardsToPlay.map((card, idx) => {
    const r = originRects[idx] || originRects[0];
    const clone = createCardElement(card);
    clone.classList.add('card-play-anim');
    clone.style.setProperty('--speed-factor', speed);
    clone.style.left = `${r.left}px`;
    clone.style.top = `${r.top}px`;
    document.body.appendChild(clone);
    return clone;
  });

  GameTimer.set(() => {
    const w = clones[0].offsetWidth || 44;
    const totalW = clones.length * w + (clones.length - 1) * 3;
    const startX = targetRect.left + (targetRect.width - totalW) / 2;
    clones.forEach((clone, i) => {
      clone.style.left = `${startX + i * (w + 3)}px`;
      clone.style.top = `${targetRect.top + targetRect.height / 2 - clone.offsetHeight / 2}px`;
    });
  }, 20);

  let hasEnded = false;
  const finishAnim = () => {
    if (hasEnded) return;
    hasEnded = true;
    clones.forEach(c => c.remove());
    document.querySelectorAll('.card-play-anim').forEach(c => c.remove());
    isProcessing = false;
    callback();
  };

  GameTimer.set(finishAnim, 300 / speed);
}

function showVictoryPopup(player) {
  const def = assignedCharacters[player];
  if (!def) return;

  PLAYERS.forEach(p => {
    const pt = document.getElementById(`${p}-portrait`);
    if (pt) pt.classList.remove('portrait-talk');
    const bubble = document.querySelector(`#${p} .dialogue-bubble, #${p}-area .dialogue-bubble`);
    if (bubble) bubble.classList.remove('show');
  });

  const portrait = document.getElementById('victory-portrait');
  const name = document.getElementById('victory-name');
  const popup = document.getElementById('victory-popup');
  if (!portrait || !name || !popup) return;

  GameTimer.set(() => {
    const pSrc = (player === 'player' && typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive)
      ? ScenarioManager.getCurrentAvatar().image
      : (CHAR_IMAGES[def.id] || 'fugo-絵柄/king.png');
    portrait.src = pSrc;
    portrait.onerror = () => { portrait.src = 'king.png'; };
    name.textContent = getPlayerDisplayName(player);
    popup.classList.add('active');

    if (popup.timeoutId) GameTimer.clear(popup.timeoutId);
    popup.timeoutId = GameTimer.set(() => popup.classList.remove('active'), 2600);
  }, 120);
}

function render(isFullRedraw = false) {
  if (isFullRedraw) {
    const handEl = document.getElementById('player-hand');
    if (handEl) {
      handEl.innerHTML = '';
      hands.player.forEach((card, index) => {
        const el = createCardElement(card);
        el.style.zIndex = index + 1;
        el.classList.add('draw-anim');
        if (selectedIndices.includes(index)) el.classList.add('selected');
        el.onclick = () => toggleSelectCardByCard(card);
        handEl.appendChild(el);
      });
    }
  }

  updateHandOverlap();
  ['cpu1', 'cpu2', 'cpu3'].forEach(c => renderCpuStack(c, hands[c].length));

  PLAYERS.forEach(p => {
    const countBadge = document.getElementById(`${p}-card-count`);
    if (countBadge) {
      const count = hands[p] ? hands[p].length : 0;
      countBadge.textContent = `残り ${count}枚`;
      countBadge.classList.toggle('danger-few', count > 0 && count <= 3 && !finishedPlayers.includes(p));
    }

    const passEl = document.getElementById(`${p}-pass`);
    if (passEl) {
      passEl.textContent = playerPassCounts[p];
    }
  });

  const fieldEl = document.getElementById('field-cards');
  const emptyPlaceholder = document.getElementById('field-empty-placeholder');
  const comboBadge = document.getElementById('field-combo-badge');

  if (fieldEl) {
    fieldEl.classList.remove('clear-animation');
    fieldEl.innerHTML = '';
    fieldCards.forEach((c, i) => {
      const cel = createCardElement(c);
      cel.style.zIndex = i + 1;
      fieldEl.appendChild(cel);
    });
  }
  updateFieldOverlap();

  if (emptyPlaceholder) {
    emptyPlaceholder.style.display = (fieldCards.length === 0) ? 'block' : 'none';
  }
  if (comboBadge) {
    if (fieldCards.length > 0) {
      comboBadge.classList.remove('is-hidden');
      let comboName = '単体';
      if (fieldCards.length === 1 && (fieldCards[0].isJoker || normalizeCardRank(fieldCards[0]) === 'JOKER')) comboName = '🃏 ジョーカー単騎';
      else if (fieldCards.length === 2 && fieldCards.every(c => c.isJoker || normalizeCardRank(c) === 'JOKER')) comboName = '🃏🃏 最強ジョーカーペア';
      else if (fieldCards.length === 2) comboName = 'ペア';
      else if (fieldCards.length === 3) comboName = '3カード';
      else if (fieldCards.length === 4) comboName = '革命 (4枚出し)';
      else if (fieldCards.length === 5) comboName = 'ファイブカード (5枚出し革命)';
      else if (fieldCards.length >= 6) comboName = '🤡 シックスカード (6枚出し超革命)';
      comboBadge.textContent = comboName;
    } else {
      comboBadge.classList.add('is-hidden');
    }
  }

  updateControlsOnly();
  updateEvalMeterUI();

  const isSpectate = (typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive && MatchSeriesManager.mode === 'auto');

  PLAYERS.forEach(p => {
    const area = document.getElementById(p === 'player' ? 'player-area' : p);
    const badge = document.getElementById(p === 'player' ? 'player-badge' : `${p}-badge`);
    if (area && badge) {
      if (hasPassedInRound[p]) {
        badge.textContent = 'PASS';
        badge.classList.add('is-pass');
        badge.classList.remove('is-exchange-prompt');
        area.classList.remove('active-turn');
      } else {
        badge.classList.remove('is-pass');
        
        if (p === 'player' && isExchangePhase) {
          badge.textContent = '交換カードを選んで';
          badge.classList.add('is-exchange-prompt');
          area.classList.add('active-turn');
        } else {
          badge.classList.remove('is-exchange-prompt');
          
          let badgeText = 'THINKING';
          if (p === 'player') {
            if (isSpectate) {
              badgeText = 'THINKING';
            } else if (isAutoPlayMode) {
              badgeText = '代行思考中';
            } else {
              badgeText = 'あなたの順番です';
            }
          }
          badge.textContent = badgeText;

          if (isGameSessionActive && !isPreExchangePhase && !isExchangePhase && !isExchangeTransitioning && PLAYERS[Number(currentTurnIndex)] === p && !finishedPlayers.includes(p) && !gameEnded) {
            area.classList.add('active-turn');
          } else {
            area.classList.remove('active-turn');
          }
        }
      }
    }

    const rankEl = document.getElementById(`${p}-rank`);
    if (rankEl) {
      let rText = '';
      const curRank = playerStatusMap[p] || previousRanks[p] || '';
      if (curRank) {
        rText = curRank;
        if (curRank === '大富豪' && daifugoStreakCounts[p] >= 2) {
          rText += ` [👑${daifugoStreakCounts[p]}連覇]`;
        }
        if (foulPlayers[p]) rText += ` [${foulPlayers[p]}]`;
      }
      rankEl.textContent = rText;
    }
  });
}

function updateControlsOnly() {
  const playBtn = document.getElementById('play-btn');
  const playBtnIcon = document.getElementById('play-btn-icon');
  const playBtnText = document.getElementById('play-btn-text');

  const passBtn = document.getElementById('pass-btn');
  const passBtnIcon = document.getElementById('pass-btn-icon');
  const passBtnText = document.getElementById('pass-btn-text');

  const goExBtn = document.getElementById('go-exchange-btn');
  const exBtn = document.getElementById('exchange-btn');
  const autoBtn = document.getElementById('auto-play-btn');
  const menuBtn = document.getElementById('menu-btn');
  const speedControls = document.getElementById('speed-controls');
  const foulAlert = document.getElementById('player-foul-alert');

  const isScenario = (typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive);
  const isSpectate = (typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive && MatchSeriesManager.mode === 'auto');

  if (menuBtn) {
    if (isScenario) {
      menuBtn.textContent = '🗺️ マップへ';
      menuBtn.title = '対戦を終了してシナリオマップへ戻る';
    } else {
      menuBtn.textContent = '🚪 タイトル';
      menuBtn.title = 'スタート設定画面へ戻る';
    }
  }

  if (isScenario) {
    if (autoBtn) autoBtn.classList.add('is-hidden');
    if (speedControls) speedControls.classList.add('is-hidden');
  } else if (isSpectate) {
    if (autoBtn) {
      autoBtn.classList.remove('is-hidden', 'btn-gold-active', 'active');
      if (isSpectatePaused) {
        autoBtn.textContent = '▶ 再開';
        autoBtn.classList.add('btn-paused');
      } else {
        autoBtn.textContent = '⏸ 一時停止';
        autoBtn.classList.remove('btn-paused');
      }
    }
    if (speedControls) speedControls.classList.remove('is-hidden');
  } else {
    if (autoBtn) {
      autoBtn.classList.remove('is-hidden', 'btn-paused');
      autoBtn.textContent = isAutoPlayMode ? '🤖 代行: ON' : '🤖 代行: OFF';
      autoBtn.classList.toggle('btn-gold-active', isAutoPlayMode);
    }
    if (speedControls) speedControls.classList.add('is-hidden');
  }

  if (isPreExchangePhase) {
    if (foulAlert && !foulPlayers.player) foulAlert.classList.add('is-hidden');
    if (playBtn) playBtn.classList.add('is-hidden');
    if (passBtn) passBtn.classList.add('is-hidden');
    if (goExBtn) {
      goExBtn.classList.remove('is-hidden');
      goExBtn.disabled = isAutoPlayMode;
    }
    if (exBtn) exBtn.classList.add('is-hidden');
  } else if (isExchangePhase) {
    if (foulAlert && !foulPlayers.player) foulAlert.classList.add('is-hidden');
    if (playBtn) playBtn.classList.add('is-hidden');
    if (passBtn) passBtn.classList.add('is-hidden');
    if (goExBtn) goExBtn.classList.add('is-hidden');
    if (exBtn) {
      exBtn.classList.remove('is-hidden');
      const isReady = (selectedIndices.length === requiredExchangeCount);
      exBtn.disabled = (!isReady) || isAutoPlayMode;
      exBtn.textContent = isReady ? `交換決定 (${requiredExchangeCount}枚)` : `あと${requiredExchangeCount - selectedIndices.length}枚選択`;
    }
  } else {
    if (playBtn) playBtn.classList.remove('is-hidden');
    if (passBtn) passBtn.classList.remove('is-hidden');
    if (goExBtn) goExBtn.classList.add('is-hidden');
    if (exBtn) exBtn.classList.add('is-hidden');

    const myTurn = (PLAYERS[Number(currentTurnIndex)] === 'player') && !isExchangeTransitioning && !finishedPlayers.includes('player') && !gameEnded;
    const isLeadPlay = (fieldCards.length === 0);

    if (!myTurn || isAutoPlayMode) {
      if (foulAlert && !foulPlayers.player) foulAlert.classList.add('is-hidden');

      if (playBtn) {
        playBtn.disabled = true;
        playBtn.classList.add('is-auto-disabled');
      }
      if (playBtnIcon) playBtnIcon.textContent = isSpectate ? '👀' : (isAutoPlayMode ? '🤖' : '🃏');
      if (playBtnText) playBtnText.textContent = isSpectate ? '観戦中...' : (isAutoPlayMode ? '代行中...' : 'カードを出す');

      if (passBtn) {
        passBtn.disabled = true;
        passBtn.className = 'btn btn-pass-sub';
      }
      if (passBtnIcon) passBtnIcon.textContent = '▶▶';
      if (passBtnText) passBtnText.textContent = 'パス';
    } else {
      if (playBtn) playBtn.classList.remove('is-auto-disabled');

      selectedIndices = selectedIndices.filter(i => i >= 0 && i < hands.player.length && hands.player[i] !== undefined);

      const selectedCards = selectedIndices.map(i => hands.player[i]).filter(Boolean);
      const rev = effectiveReverse();
      const fieldLen = fieldCards.length;
      const selLen = selectedIndices.length;

      let activeRules = { forbiddenFinish: true };
      try {
        if (typeof getActiveGameRules === 'function') activeRules = getActiveGameRules(gameRules);
      } catch (e) {
        activeRules = { forbiddenFinish: true };
      }

      const currentRevState = (typeof isRevolution !== 'undefined') ? !!isRevolution : false;
      let isDirectForbiddenFinish = false;
      let isTrapForbidden = false;

      try {
        if (activeRules.forbiddenFinish && selLen > 0) {
          if (selLen === hands.player.length && typeof isForbiddenFinish === 'function') {
            isDirectForbiddenFinish = isForbiddenFinish(selectedCards, currentRevState);
          } else if (typeof willLeaveOnlyForbiddenCards === 'function') {
            isTrapForbidden = willLeaveOnlyForbiddenCards(selectedCards, hands.player, currentRevState, activeRules);
          }
        }
      } catch (e) {}

      if (foulAlert && !foulPlayers.player) {
        if (GAME_SETTINGS.forbiddenFinishAlert && selLen > 0 && (isDirectForbiddenFinish || isTrapForbidden)) {
          foulAlert.className = 'player-foul-alert';
          foulAlert.textContent = isDirectForbiddenFinish
            ? '⚠️ この手であがると反則負け！'
            : '⚠️ 残りが禁止カードのみになり詰みます！';
          foulAlert.classList.remove('is-hidden');
        } else {
          foulAlert.classList.add('is-hidden');
        }
      }

      if (selLen === 0) {
        if (playBtn) {
          playBtn.disabled = true;
          playBtn.className = 'btn btn-play-main state-prompt';
        }
        if (playBtnIcon) playBtnIcon.textContent = '👆';
        if (playBtnText) playBtnText.textContent = 'カードを選択';

        if (!isExchangeTransitioning && !isPreExchangePhase && !isExchangePhase) {
          if (fieldLen === 0) {
            setMessage('最初に出すカードを選んでください。');
          } else {
            setMessage('場に出ているカードより強いカードを選んでください。');
          }
        }
      } else if (fieldLen > 1 && selLen < fieldLen) {
        const needed = fieldLen - selLen;
        if (playBtn) {
          playBtn.disabled = true;
          playBtn.className = 'btn btn-play-main state-prompt';
        }
        if (playBtnIcon) playBtnIcon.textContent = '🃏';
        if (playBtnText) playBtnText.textContent = `あと${needed}枚選択`;

        setMessage(`💬 場の枚数（${fieldLen}枚）に合わせて、あと <strong>${needed}枚</strong> 選んでください。`);
      } else if (isValidPlay(selectedCards, fieldCards, rev)) {
        if (playBtn) {
          playBtn.disabled = false;
          playBtn.className = 'btn btn-play-main';
        }
        if (playBtnIcon) playBtnIcon.textContent = '🃏';
        if (playBtnText) playBtnText.textContent = 'カードを出す';
      } else {
        if (playBtn) {
          playBtn.disabled = true;
          playBtn.className = 'btn btn-play-main state-invalid';
        }
        if (playBtnIcon) playBtnIcon.textContent = '⚠️';
        if (playBtnText) playBtnText.textContent = '出せません';

        if (fieldLen === 0 && selLen > 1) {
          setMessage('⚠️ 親番では同じ数字のカード（ペア等）を選択してください。');
        } else if (fieldLen > 0 && selLen !== fieldLen) {
          setMessage(`⚠️ 場の枚数（${fieldLen}枚）に合わせて選択してください。`);
        } else {
          setMessage('⚠️ 場より強いカードを選択してください。');
        }
      }

      if (passBtn) {
        if (isLeadPlay) {
          passBtn.disabled = true;
          passBtn.className = 'btn btn-pass-sub';
          if (passBtnIcon) passBtnIcon.textContent = 'ー';
          if (passBtnText) passBtnText.textContent = 'パス不可';
        } else if (selLen > 0) {
          passBtn.disabled = true;
          passBtn.className = 'btn btn-pass-sub';
          if (passBtnIcon) passBtnIcon.textContent = '⛔';
          if (passBtnText) passBtnText.textContent = '選択中';
        } else {
          passBtn.disabled = false;
          passBtn.className = 'btn btn-pass-sub is-active';
          if (passBtnIcon) passBtnIcon.textContent = '▶▶';
          if (passBtnText) passBtnText.textContent = 'パス';
        }
      }
    }
  }
}

function showCharacterDialogue(player, text) {
  if (!text) return;
  const isPlayer = (player === 'player');
  const box = document.getElementById(isPlayer ? 'player-area' : player);
  if (!box) return;

  const targetAnchor = box.querySelector('.player-layout-plate') || box.querySelector('.cpu2-layout-plate') || box.querySelector('.char-row') || box;
  const portrait = document.getElementById(`${player}-portrait`);
  if (!portrait) return;

  let bubble = box.querySelector('.dialogue-bubble');
  if (!bubble) {
    bubble = document.createElement('div');
    bubble.className = 'dialogue-bubble';
    if (isPlayer) {
      bubble.classList.add('player-dialogue-bubble');
    }
    targetAnchor.appendChild(bubble);
  }

  if (bubble.timeoutId) GameTimer.clear(bubble.timeoutId);
  if (portrait.timeoutId) GameTimer.clear(portrait.timeoutId);

  bubble.textContent = `「${text}」`;
  bubble.classList.add('show');
  portrait.classList.add('portrait-talk');

  box.classList.add('is-speaking-parent');

  const dur = Math.min(3200, Math.max(1800, text.length * 150));
  const cleanup = () => {
    bubble.classList.remove('show');
    portrait.classList.remove('portrait-talk');
    box.classList.remove('is-speaking-parent');
  };

  bubble.timeoutId = GameTimer.set(cleanup, dur);
  portrait.timeoutId = bubble.timeoutId;
}

function checkAndTriggerDialogue(player, eventType, extraCards = []) {
  const isPlayer = (player === 'player');
  let charKey = null;

  if (isPlayer) {
    const isScenario = (typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive);
    if (isScenario) {
      charKey = ScenarioManager.getCurrentAvatar()?.id || 'boy';
    } else {
      charKey = StartSetupManager.selectedPlayerCharId || assignedCharacters.player?.id || 'boy';
      if (!CHARACTER_DIALOGUES[charKey]) {
        charKey = 'boy';
      }
    }
  } else {
    const def = assignedCharacters[player];
    if (!def) return;
    charKey = def.id;
  }

  if (!CHARACTER_DIALOGUES[charKey]) return;

  if (cpuCooldowns[player] > 0 && ['NORMAL', 'MULTI', 'STRONG', 'PASS'].includes(eventType)) {
    cpuCooldowns[player]--;
    return;
  }

  const rates = {
    NORMAL: isPlayer ? 0.35 : 0.25,
    MULTI: isPlayer ? 0.45 : 0.35,
    STRONG: isPlayer ? 0.55 : 0.45,
    PASS: isPlayer ? 0.40 : 0.35,
    EIGHT_CUT: 0.95,
    ELEVEN_BACK: 0.95,
    REVOLUTION: 1.0,
    ENEMY_FEW: 0.75,
    MY_FEW: 0.85,
    WIN: 1.0,
    LOSE: 1.0,
    GAME_START: isPlayer ? 0.90 : 1.0,
    EXCHANGE: 1.0,
    NEXT_GAME: 1.0,
    AUTO_ON: 1.0
  };

  const enemyLens = PLAYERS.filter(p => p !== player && !finishedPlayers.includes(p)).map(p => (hands[p] ? hands[p].length : 0));
  const minEnemy = enemyLens.length > 0 ? Math.min(...enemyLens) : 99;

  let cat = eventType;
  if (eventType === 'PLAY_CARD') {
    if (hands[player] && hands[player].length <= 2) cat = 'MY_FEW';
    else if (minEnemy <= 2) cat = 'ENEMY_FEW';
    else if (extraCards.some(c => {
      const r = normalizeCardRank(c);
      return r === '2' || r === 'A';
    })) cat = 'STRONG';
    else if (extraCards.length >= 2) cat = 'MULTI';
    else cat = 'NORMAL';
  }

  if (RandomManager.random() <= (rates[cat] || 0.3)) {
    const list = CHARACTER_DIALOGUES[charKey]?.[cat] || CHARACTER_DIALOGUES[charKey]?.NORMAL;
    if (list && list.length > 0) {
      const text = list[Math.floor(RandomManager.random() * list.length)];
      showCharacterDialogue(player, text);
      cpuCooldowns[player] = isPlayer ? 1 : 2;
    }
  }
}

function triggerAutoPlayReaction() {
  checkAndTriggerDialogue('player', 'AUTO_ON');

  const activeCpus = ['cpu1', 'cpu2', 'cpu3'].filter(c => !finishedPlayers.includes(c));
  if (activeCpus.length === 0) return;

  const bossPriority = ['GILGAMESH', 'SUPER_AI', 'KING', 'AWAKENED_KING', 'NOBUNAGA', 'SHI_HUANGDI', 'ALEXANDER', 'SHOTOKU'];
  let chosenCpu = null;

  for (const bId of bossPriority) {
    const found = activeCpus.find(c => assignedCharacters[c]?.id === bId);
    if (found) {
      chosenCpu = found;
      break;
    }
  }

  if (!chosenCpu) {
    chosenCpu = activeCpus[Math.floor(RandomManager.random() * activeCpus.length)];
  }

  if (chosenCpu) {
    const cDef = assignedCharacters[chosenCpu];
    const reactList = CHARACTER_DIALOGUES[cDef?.id]?.AUTO_REACT;
    if (reactList && reactList.length > 0) {
      GameTimer.set(() => {
        if (isGameSessionActive && !gameEnded && isAutoPlayMode) {
          const reactText = reactList[Math.floor(RandomManager.random() * reactList.length)];
          showCharacterDialogue(chosenCpu, reactText);
        }
      }, 700 / getSpeedMultiplier());
    }
  }
}

function renderRankCountBadges(df, f, h, dh) {
  const badge = (cls, count, title) => {
    const countText = (count === 0) ? '' : count;
    const emptyCls = (count === 0) ? ' rcb-empty' : '';
    return `<span class="rank-count-badge ${cls}${emptyCls}" title="${title}">${countText}</span>`;
  };
  return `
    ${badge('rcb-df', df, '大富豪')}
    ${badge('rcb-f', f, '富豪')}
    ${badge('rcb-h', h, '貧民')}
    ${badge('rcb-dh', dh, '大貧民')}
  `;
}

function getPlayerDisplayName(player, withIcon = false) {
  if (player === 'player') {
    const isSpectate = (typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive && MatchSeriesManager.mode === 'auto');
    const isAutoActive = (typeof isAutoPlayMode !== 'undefined' && isAutoPlayMode && !isSpectate);
    const hasUsedAuto = (typeof hasPlayerUsedAutoInMatch !== 'undefined' && hasPlayerUsedAutoInMatch && !isSpectate);
    const isUsingAuto = (isAutoActive || hasUsedAuto);

    if (typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive) {
      const a = ScenarioManager.getCurrentAvatar();
      let short = '自分';
      if (a) {
        if (a.id === 'charlotte') short = '幼姫';
        else if (a.id === 'franz') short = '科学者';
        else short = a.shortName || a.name.split(' ')[0];
      }
      if (isUsingAuto) {
        return withIcon ? `👤 ${short} [🤖代行]` : `${short} [🤖代行]`;
      }
      return withIcon ? `👤 ${short}（あなた）` : `${short}（あなた）`;
    }

    const def = assignedCharacters.player;
    let pName = def ? (def.name || '自分') : '自分';
    if (def?.id === 'GILGAMESH') pName = 'ギルガメ';
    else if (def?.id === 'charlotte') pName = '幼姫';
    else if (def?.id === 'franz') pName = '科学者';

    if (isSpectate) {
      const icon = def ? (def.icon || '👤') : '👤';
      return withIcon ? `${icon} ${pName}` : pName;
    }

    if (isUsingAuto) {
      return withIcon ? `👤 ${pName} [🤖代行]` : `${pName} [🤖代行]`;
    }

    return withIcon ? `👤 ${pName}（あなた）` : `${pName}（あなた）`;
  }
  const char = assignedCharacters[player];
  if (!char) return player;
  
  let charDisplayName = char.name;
  if (char.id === 'GILGAMESH') {
    charDisplayName = 'ギルガメ';
  } else if (char.id === 'charlotte') {
    charDisplayName = '幼姫';
  } else if (char.id === 'franz') {
    charDisplayName = '科学者';
  }
  return withIcon ? `${char.icon} ${charDisplayName}` : charDisplayName;
}

function setMessage(msg) {
  const el = document.getElementById('message-text');
  if (!el) return;
  el.innerHTML = msg;
}

function updateStatusUI() {
  const revEl = document.getElementById('revolution-status');
  const ebEl = document.getElementById('eleven-back-status');
  const normEl = document.getElementById('normal-status');
  const guideEl = document.getElementById('field-strength-guide');
  const labelEl = document.getElementById('field-strength-label');
  const orderEl = document.getElementById('field-strength-order');
  const exRuleEl = document.getElementById('rule-list-exchange');

  if (revEl) revEl.classList.toggle('active', !!isRevolution);
  if (ebEl) ebEl.classList.toggle('active', !!isElevenBack);
  if (normEl) normEl.style.display = (!isRevolution && !isElevenBack) ? 'inline-block' : 'none';

  if (exRuleEl) {
    exRuleEl.textContent = enableCardExchange ? 'カード交換: あり (座席継続)' : 'カード交換: なし (毎回席替え)';
  }

  if (guideEl && labelEl && orderEl) {
    guideEl.classList.remove('guide-revolution', 'guide-eleven-back');

    const isEffectiveRev = effectiveReverse();

    if (isEffectiveRev) {
      if (isRevolution && !isElevenBack) {
        guideEl.classList.add('guide-revolution');
        labelEl.textContent = '🔥 革命中';
      } else {
        guideEl.classList.add('guide-eleven-back');
        labelEl.textContent = '⚡ 11バック';
      }
      orderEl.textContent = '2 < A < K ... < 4 < 3 < 🃏';
    } else {
      if (isRevolution && isElevenBack) {
        labelEl.textContent = '🌀 革命+11バック(相殺)';
        orderEl.textContent = '3 < 4 < 5 ... < 2 < 🃏';
      } else {
        labelEl.textContent = 'カードの強さ';
        orderEl.textContent = '3 < 4 < 5 ... < 2 < 🃏';
      }
    }
  }

  updateEvalMeterUI();
}

function updateEvalMeterUI() {
  const { rates, topPlayer, diffFromSecond, isFinished } = calculateRealtimeWinRates();
  const gridEl = document.getElementById('eval-rates-grid');
  if (!gridEl) return;

  let gridHtml = '';
  PLAYERS.forEach(p => {
    const name = getPlayerDisplayName(p);
    const color = CONFIG.COLORS[p] || '#d4af37';
    const pct = rates[p] !== undefined ? rates[p] : 25;

    const isTop = (p === topPlayer) && (diffFromSecond >= 3 || isFinished);
    const topClass = isTop ? ' is-top-rank' : '';
    const crownPrefix = isTop ? '👑 ' : '';

    gridHtml += `
      <div class="eval-rate-item${topClass}">
        <span class="eval-name" title="${name}">${crownPrefix}${name}</span>
        <div class="eval-mini-track">
          <div class="eval-mini-fill" style="width:${pct}%; background:${color};"></div>
        </div>
        <span class="eval-pct">${pct}%</span>
      </div>
    `;
  });
  gridEl.innerHTML = gridHtml;
}

function pickRandomCPUCharacters() {
  const unlocked = GameStorage.loadUnlockedChars();
  const keys = unlocked.filter(k => (!assignedCharacters.player || k !== assignedCharacters.player.id));
  const shuffled = shuffle(keys);
  assignedCharacters.cpu1 = CHARACTER_DEFS[shuffled[0]];
  assignedCharacters.cpu2 = CHARACTER_DEFS[shuffled[1]];
  assignedCharacters.cpu3 = CHARACTER_DEFS[shuffled[2]];
  updateCharacterUI();
}

function updateCharacterUI() {
  PLAYERS.forEach(p => {
    const def = assignedCharacters[p];
    if (!def) return;
    const title = document.getElementById(`${p}-char-title`);
    const img = document.getElementById(`${p}-portrait`);
    if (title) {
      const displayName = getPlayerDisplayName(p, true);
      title.textContent = displayName;
    }
    if (img) {
      if (p === 'player' && typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive) {
        img.src = ScenarioManager.getCurrentAvatar().image;
      } else {
        img.src = CHAR_IMAGES[def.id] || 'fugo-絵柄/king.png';
      }
      img.onerror = () => { img.src = 'king.png'; };
    }
  });
}

function renderFinalRanking() {
  const container = document.getElementById('final-ranking-list');
  const winnerImg = document.getElementById('modal-winner-portrait');
  const winnerName = document.getElementById('modal-winner-name');

  const daifugoPlayer = PLAYERS.find(pl => playerStatusMap[pl] === '大富豪') || finishedPlayers[0];
  if (daifugoPlayer && assignedCharacters[daifugoPlayer]) {
    const wDef = assignedCharacters[daifugoPlayer];
    if (winnerImg) {
      winnerImg.src = (daifugoPlayer === 'player' && typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive)
        ? ScenarioManager.getCurrentAvatar().image
        : (CHAR_IMAGES[wDef.id] || 'fugo-絵柄/king.png');
      winnerImg.onerror = () => { winnerImg.src = 'king.png'; };
    }
    if (winnerName) {
      const formalName = (daifugoPlayer === 'player') ? getPlayerDisplayName('player', true) : `${wDef.icon} ${wDef.name}`;
      const streak = daifugoStreakCounts[daifugoPlayer] || 1;
      const streakSuffix = streak >= 2 ? ` (👑 ${streak}連続防衛達成！)` : '';
      winnerName.textContent = `${formalName}${streakSuffix}`;
    }
  }

  if (!container) return;
  const order = ['大富豪', '富豪', '貧民', '大貧民'];
  container.innerHTML = order.map((rankName, idx) => {
    const p = PLAYERS.find(pl => playerStatusMap[pl] === rankName);
    if (!p) return '';
    const def = assignedCharacters[p];
    const imgSrc = (p === 'player' && typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive)
      ? ScenarioManager.getCurrentAvatar().image
      : (CHAR_IMAGES[def.id] || 'fugo-絵柄/king.png');
    const foulNote = foulPlayers[p] ? ` <span class="foul-badge">(${foulPlayers[p]})</span>` : '';
    const formalName = (p === 'player') ? getPlayerDisplayName('player', true) : `${def.icon} ${def.name}`;

    let cumScoreHtml = '';
    if (typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive) {
      const cid = (p === 'player' && MatchSeriesManager.mode === 'practice') ? MatchSeriesManager.playerCharId : def.id;
      const s = MatchSeriesManager.historyStats[cid];
      if (s && s.games > 0) {
        cumScoreHtml = `<span class="final-rank-cum-score">通算: <strong>${s.df}勝</strong> (平均${(s.rankSum / s.games).toFixed(1)}位)</span>`;
      }
    } else if (typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive) {
      const isMe = (p === 'player');
      const cid = isMe ? 'player' : def.id;
      const st = ScenarioManager.data.stageMatchStats[cid];
      if (st && st.games > 0) {
        cumScoreHtml = `<span class="final-rank-cum-score">通算: <strong>${st.df}勝</strong> (平均${(st.rankSum / st.games).toFixed(1)}位)</span>`;
      }
    }

    return `
      <div class="final-rank-row${idx === 0 ? ' rank-1' : ''}">
        <div class="final-rank-position">${rankName}</div>
        <img src="${imgSrc}" onerror="this.onerror=null; this.src='king.png';" alt="">
        <div class="final-rank-name">${formalName}${foulNote}</div>
        ${cumScoreHtml}
      </div>
    `;
  }).join('');
}

function updateCharIntroVisibility() {
  const sData = (typeof ScenarioManager !== 'undefined') ? ScenarioManager.data : null;
  const p = sData ? sData.currentPhase : 'STAGE_1_A';
  const unlocked = sData ? sData.unlockedSecrets : { YOUNG_KING: false, QUEEN: false, AWAKENED_KING: false };
  const permUnlocked = GameStorage.loadUnlockedChars();

  const isYoungKingUnlocked = permUnlocked.includes('BEGINNER_AI') || !!unlocked.YOUNG_KING;
  const isQueenUnlocked = permUnlocked.includes('SUPER_AI') || !!unlocked.QUEEN;
  const isAwakenedKingUnlocked = permUnlocked.includes('AWAKENED_KING') || !!unlocked.AWAKENED_KING;

  const heroPhaseOrder = ['STAGE_3_NOBUNAGA', 'STAGE_3_SHOTOKU', 'STAGE_3_SHI_HUANGDI', 'STAGE_3_ALEXANDER', 'STAGE_3_GILGAMESH', 'COMPLETED'];
  const curHeroIdx = heroPhaseOrder.indexOf(p);

  const isNobunagaUnlocked = permUnlocked.includes('NOBUNAGA') || curHeroIdx >= 0;
  const isShotokuUnlocked = permUnlocked.includes('SHOTOKU') || curHeroIdx >= 1;
  const isShiHuangdiUnlocked = permUnlocked.includes('SHI_HUANGDI') || curHeroIdx >= 2;
  const isAlexanderUnlocked = permUnlocked.includes('ALEXANDER') || curHeroIdx >= 3;
  const isGilgameshUnlocked = permUnlocked.includes('GILGAMESH') || curHeroIdx >= 4;

  const unlockMap = {
    BEGINNER_AI: isYoungKingUnlocked,
    SUPER_AI: isQueenUnlocked,
    AWAKENED_KING: isAwakenedKingUnlocked,
    NOBUNAGA: isNobunagaUnlocked,
    SHOTOKU: isShotokuUnlocked,
    SHI_HUANGDI: isShiHuangdiUnlocked,
    ALEXANDER: isAlexanderUnlocked,
    GILGAMESH: isGilgameshUnlocked
  };

  const activeBattlingIds = PLAYERS.map(cpu => assignedCharacters[cpu]?.id).filter(Boolean);

  document.querySelectorAll('#char-modal .char-intro-item').forEach(item => {
    const cId = item.getAttribute('data-char-id');

    if (unlockMap[cId] !== undefined) {
      item.classList.toggle('is-locked-char', !unlockMap[cId]);
    } else {
      item.classList.remove('is-locked-char');
    }

    const isBattling = activeBattlingIds.includes(cId);
    item.classList.toggle('is-currently-battling', isBattling);
  });
}

/* ----------------------------------------------------
 * 8. 各種モーダルUI・ビューア
 * ---------------------------------------------------- */
function showEvalModal() {
  const { rates, topPlayer, topPct, diffFromSecond, isFinished } = calculateRealtimeWinRates();
  const body = document.getElementById('eval-modal-body');
  if (!body) return;

  const rev = effectiveReverse();

  let balanceSegsHtml = '';
  PLAYERS.forEach(p => {
    const rate = rates[p] || 0;
    if (rate > 0) {
      const color = CONFIG.COLORS[p] || '#d4af37';
      const name = getPlayerDisplayName(p);
      balanceSegsHtml += `
        <div class="eval-balance-seg" style="width: ${rate}%; background: ${color};" title="${name}: ${rate}%">
          ${rate >= 14 ? `${rate}%` : ''}
        </div>
      `;
    }
  });

  let cardsHtml = '';
  PLAYERS.forEach(p => {
    const h = hands[p] || [];
    const len = h.length;
    const turns = isFinished ? (finishedPlayers.includes(p) ? (finishedPlayers.indexOf(p) === 0 ? 0 : 99) : 99) : estimateTurnsToWin(h, rev);
    const rate = rates[p] || 0;
    const color = CONFIG.COLORS[p] || '#d4af37';
    const def = assignedCharacters[p] || { id: 'KING', name: p, icon: '👤' };
    const portraitSrc = (p === 'player' && typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive)
      ? ScenarioManager.getCurrentAvatar().image
      : (CHAR_IMAGES[def.id] || 'fugo-絵柄/king.png');
    const isLeader = (p === topPlayer && !isFinished) || (finishedPlayers[0] === p);

    let jCount = 0, twoCount = 0, eightCount = 0, aceCount = 0;
    h.forEach(c => {
      const disp = normalizeCardRank(c);
      if (c.isJoker || disp === 'JOKER') jCount++;
      else if (disp === '2') twoCount++;
      else if (disp === '8') eightCount++;
      else if (disp === 'A') aceCount++;
    });

    const strongTokens = [];
    if (jCount > 0) strongTokens.push(`🃏×${jCount}`);
    if (twoCount > 0) strongTokens.push(`2×${twoCount}`);
    if (eightCount > 0) strongTokens.push(`8×${eightCount}`);
    if (aceCount > 0) strongTokens.push(`A×${aceCount}`);
    const strongDisplay = strongTokens.length > 0 ? strongTokens.join(' ') : 'なし';

    let badgeClass = 'eval-status-even';
    let badgeText = '⚖️ 拮抗';
    if (finishedPlayers.includes(p)) {
      const finishRank = finishedPlayers.indexOf(p) + 1;
      badgeClass = finishRank === 1 ? 'eval-status-leader' : 'eval-status-danger';
      badgeText = finishRank === 1 ? '👑 1位ゴール' : `${finishRank}位確定`;
    } else if (isLeader && topPct >= 50) {
      badgeClass = 'eval-status-leader';
      badgeText = '👑 独走態勢';
    } else if (isLeader) {
      badgeClass = 'eval-status-leader';
      badgeText = '⚔️ 首位リード';
    } else if (rate >= 25) {
      badgeClass = 'eval-status-chase';
      badgeText = '🔥 追撃態勢';
    } else if (len <= 2) {
      badgeClass = 'eval-status-chase';
      badgeText = '🎯 リーチ';
    } else if (rate <= 12) {
      badgeClass = 'eval-status-danger';
      badgeText = '🛡️ 耐え忍び';
    }

    cardsHtml += `
      <div class="eval-seat-card${isLeader ? ' is-leader' : ''}">
        <img class="eval-seat-portrait" src="${portraitSrc}" onerror="this.onerror=null; this.src='king.png';" alt="">
        <div class="eval-seat-info">
          <div class="eval-seat-name-row">
            <span class="eval-seat-name">${getPlayerDisplayName(p, true)}</span>
            <span class="eval-seat-status-badge ${badgeClass}">${badgeText}</span>
          </div>
          <div class="eval-seat-stats-line">
            <span>手札: <strong style="color:#fff">${len}</strong>枚</span>
            <span>あがり予測: <strong style="color:#ffd700">🎯 最短${turns === 0 ? '-' : turns}手</strong></span>
          </div>
          <div class="eval-seat-strong-cards">
            <span>支配札:</span>
            <span>${strongDisplay}</span>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-top:2px;">
            <span style="font-size:9.5px; color:#94a3b8;">勝率期待値</span>
            <span style="font-size:11px; font-weight:800; color:#ffd700;">${rate}%</span>
          </div>
          <div class="eval-seat-rate-bar-track">
            <div class="eval-seat-rate-bar-fill" style="width:${rate}%; background:${color};"></div>
          </div>
        </div>
      </div>
    `;
  });

  const unrevealed = getUnrevealedCards(hands.player || [], playedCardsHistory, fieldCards);
  const remJokers = unrevealed.filter(c => c.isJoker || normalizeCardRank(c) === 'JOKER').length + (hands.player ? hands.player.filter(c => c.isJoker || normalizeCardRank(c) === 'JOKER').length : 0);
  const remEights = unrevealed.filter(c => normalizeCardRank(c) === '8').length + (hands.player ? hands.player.filter(c => normalizeCardRank(c) === '8').length : 0);
  const remTwos = unrevealed.filter(c => normalizeCardRank(c) === '2').length + (hands.player ? hands.player.filter(c => normalizeCardRank(c) === '2').length : 0);

  const topName = getPlayerDisplayName(topPlayer);
  let advisorText = '';

  if (finishedPlayers.length > 0) {
    advisorText = `既に ${getPlayerDisplayName(finishedPlayers[0])} が大富豪ゴールを決めています。後続の2位・3位争いに集中し、大貧民への転落を確実に阻止してください。`;
  } else if (topPlayer === 'player' && topPct >= 60) {
    advisorText = `【${getPlayerDisplayName('player')}が圧倒的有利】あがりまで最短ルートを捉えています。相手の「8切り」によるターン中断だけを警戒し、支配札で確実に場を制圧して勝ち切ってください。`;
  } else if (topPlayer === 'player') {
    advisorText = `【${getPlayerDisplayName('player')}が首位リード】現在の手札構造は非常に優勢です。ペアや単騎の切り替えタイミングを見極め、親番を奪われないよう主導権を握り続けましょう。`;
  } else if (topPct >= 60) {
    advisorText = `【警戒警報】${topName}が独走状態に入っています。放置するとそのままゴールされるため、全員で「8切り」や強力カードを惜しみなく投入して親権を阻止すべき局面です。`;
  } else if (diffFromSecond <= 10) {
    advisorText = `【白熱の拮抗戦】上位陣の手札期待値が僅差で並んでいます。不要な端札を先に処理し、後半のセット勝負に備えてリソースを整えてください。`;
  } else {
    advisorText = `【中盤・探り合い】互いに強力なカードを温存し合っています。革命や11バックの奇襲に備えつつ、相手の残り枚数を常に意識した立ち回りを推奨します。`;
  }

  const fullHtml = `
    <div class="eval-balance-card">
      <div class="eval-balance-title-row">
        <span style="font-family:'Cinzel',serif; font-size:11.5px; font-weight:800; color:#ffd700;">👑 宮廷勢力バランスメーター (勝率分布)</span>
        <span style="font-size:10px; color:#94a3b8;">合計 100%</span>
      </div>
      <div class="eval-balance-bar">
        ${balanceSegsHtml}
      </div>
    </div>

    <div class="eval-players-card-grid">
      ${cardsHtml}
    </div>

    <div class="eval-keycards-box">
      <div class="eval-keycard-badge">
        <span>🃏 ジョーカー残存:</span>
        <strong>${remJokers} / 2枚</strong>
      </div>
      <div class="eval-keycard-badge">
        <span>⚔️ 8切り残存:</span>
        <strong>${remEights} / 4枚</strong>
      </div>
      <div class="eval-keycard-badge">
        <span>👑 最強「2」残存:</span>
        <strong>${remTwos} / 4枚</strong>
      </div>
    </div>

    <div class="eval-advisor-box">
      <div class="eval-advisor-header">
        <span>🏛️ 宮廷大占勝師の戦況レポート ＆ 天意の託宣</span>
      </div>
      <div class="eval-advisor-text">${advisorText}</div>
    </div>
  `;

  body.innerHTML = fullHtml;
  document.getElementById('eval-modal').classList.add('active');
  updateFullscreenButtonsUI();
}

function renderNextGameInterimDashboard() {
  const isScenario = (typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive);
  const isMatchSeries = (typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive);

  const bannerEl = document.getElementById('next-game-match-banner');
  const tableWrap = document.getElementById('next-game-ranking-wrap');
  const chartCanvas = document.getElementById('next-game-chart');
  const chartLegend = document.getElementById('next-game-chart-legend');

  if (!tableWrap) return;

  let curGame = 1;
  let totGames = 1;
  let resultsList = [];
  let rankHistoryData = [];
  let playerCharKey = 'player';
  let opponentCharKeys = [];

  if (isScenario) {
    curGame = ScenarioManager.data.currentMatchIndex || 1;
    totGames = ScenarioManager.data.matchesPerStage || 5;
    const statsList = Object.values(ScenarioManager.data.stageMatchStats || {});
    resultsList = statsList.map(st => {
      const g = Math.max(1, st.games);
      return {
        id: st.charId,
        name: st.name,
        icon: st.icon || '👤',
        isPlayer: st.isPlayer,
        avg: (st.rankSum / g).toFixed(2),
        winRate: ((st.df / g) * 100).toFixed(1),
        df: st.df, f: st.f, h: st.h, dh: st.dh,
        rankSum: st.rankSum,
        games: st.games
      };
    }).sort((a, b) => parseFloat(a.avg) - parseFloat(b.avg));

    rankHistoryData = ScenarioManager.data.stageRankHistory || [];
    playerCharKey = 'player';
    opponentCharKeys = ['cpu1', 'cpu2', 'cpu3'].map(c => assignedCharacters[c]?.id).filter(Boolean);

    if (bannerEl) bannerEl.textContent = `📜 シナリオ関門：第 ${curGame} / ${totGames} 試合 終了 (突破条件: 最低1勝 ＋ 首位)`;
  } else if (isMatchSeries) {
    curGame = MatchSeriesManager.currentGame || 1;
    totGames = MatchSeriesManager.totalGames || 10;
    resultsList = MatchSeriesManager.getSortedResults();
    rankHistoryData = MatchSeriesManager.rankHistory || [];
    playerCharKey = MatchSeriesManager.playerCharId;
    opponentCharKeys = [...MatchSeriesManager.selectedOpponentIds];

    const modeStr = (MatchSeriesManager.mode === 'auto') ? '観戦モード' : '練習モード';
    if (bannerEl) bannerEl.textContent = `⚔️ ${modeStr}：第 ${curGame} / ${totGames} 試合 終了 (全 ${totGames} 戦の激闘)`;
  }

  let html = `
    <table class="ranking-table">
      <thead>
        <tr>
          <th style="width: 32px; text-align: center;">総合</th>
          <th>参加者</th>
          <th style="text-align: right;">平均順位</th>
          <th style="text-align: right;">大富豪率</th>
          <th style="text-align: center; white-space: nowrap !important; min-width: 102px;">大 / 富 / 貧 / 大貧</th>
        </tr>
      </thead>
      <tbody>
  `;

  resultsList.forEach((item, idx) => {
    const rankBadge = `<span class="rank-num-badge rank-num-${idx + 1}">${idx + 1}</span>`;
    const isMe = item.isPlayer;
    const rowStyle = isMe ? ' style="background: rgba(212,175,55,0.18); font-weight: bold;"' : '';
    const avatarSrc = (isMe && isScenario)
      ? ScenarioManager.getCurrentAvatar().image
      : (CHAR_IMAGES[item.id] || 'fugo-絵柄/king.png');
    const displayName = isMe ? getPlayerDisplayName('player', true) : `${item.icon} ${item.name}`;
    const foulSuffix = (typeof foulPlayers !== 'undefined' && foulPlayers[isMe ? 'player' : PLAYERS.find(pl => assignedCharacters[pl]?.id === item.id)])
      ? ` <span class="foul-badge">(${foulPlayers[isMe ? 'player' : PLAYERS.find(pl => assignedCharacters[pl]?.id === item.id)]})</span>`
      : '';

    html += `
      <tr${rowStyle}>
        <td style="text-align: center;">${rankBadge}</td>
        <td>
          <div style="display: flex; align-items: center; gap: 4px;">
            <img src="${avatarSrc}" onerror="this.onerror=null; this.src='fugo-絵柄/king.png';" style="width: 20px; aspect-ratio: 2/3; border-radius: 3px; border: 1px solid rgba(212,175,55,0.4);" alt="">
            <span style="color: ${isMe ? '#fff3a8' : '#e0e6ed'}; font-size: 11.5px;">${displayName}</span>
          </div>
        </td>
        <td style="text-align: right; color: #ffd700; font-weight: 800;">${item.avg}位</td>
        <td style="text-align: right; color: #fff3a8;">${item.winRate}%</td>
        <td style="text-align: center; white-space: nowrap !important;">
          ${renderRankCountBadges(item.df, item.f, item.h, item.dh)}${foulSuffix}
        </td>
      </tr>
    `;
  });

  html += `</tbody></table>`;
  tableWrap.innerHTML = html;

  if (chartCanvas && typeof renderSharedRankChart === 'function') {
    setTimeout(() => {
      renderSharedRankChart(chartCanvas, chartLegend, rankHistoryData, totGames, playerCharKey, opponentCharKeys, isScenario);
    }, 60);
  }
  updateFullscreenButtonsUI();
}

function renderRankingModalContent() {
  const body = document.getElementById('stats-body');
  if (!body) return;

  try {
    updateResetButtonUI();

    if (currentStatsTab === 'my') {
      const stats = GameStorage.loadPlayerStats();
      const total = stats.totalGames || 0;
      const avg = total > 0 ? (stats.totalRankSum / total).toFixed(2) : '-';
      const pct = count => (total > 0 ? Math.round(((count || 0) / total) * 100) : 0);
      const maxStreak = stats.maxStreak || 0;
      const currentStreak = stats.currentStreak || 0;

      let nemesis = '記録なし';
      let nemesisReason = 'まだ十分な対戦データがありません。';
      let maxBeat = 0;
      let nemesisTotal = 0;

      if (stats.cpuStats) {
        for (let c in stats.cpuStats) {
          if (stats.cpuStats[c] && stats.cpuStats[c].beatMe > maxBeat) {
            maxBeat = stats.cpuStats[c].beatMe;
            nemesisTotal = stats.cpuStats[c].games || 0;
            const charObj = CHARACTER_DEFS[c];
            nemesis = charObj ? `${charObj.icon} ${charObj.fullName || charObj.name}` : c;
            const beatPct = nemesisTotal > 0 ? Math.round((maxBeat / nemesisTotal) * 100) : 0;
            nemesisReason = `同席対戦${nemesisTotal}戦中、あなたより上位でゴールした回数が最多の${maxBeat}回（被上位率 ${beatPct}%）。`;
          }
        }
      }

      body.innerHTML = `
        <div style="margin-bottom: 8px; font-size: 11.5px; color: #b0bec5; line-height: 1.45;">
          👤 あなたの個人戦績（手動対戦・全対局累計記録）<br>
          <span style="font-size:10px; color:#8c9ba5;">※あなたが手動でカードを選んで戦った全対戦の実績です（自動代行を使用した試合は混入されず純粋な腕前が記録されます）。</span>
        </div>

        <div class="stats-category-card">
          <div class="stats-category-title">📊 プレイヤー通算戦績（手動対戦・全記録）</div>
          <div class="stats-grid">
            <div>総対局数: <strong style="color:#fff3a8">${total}</strong> 試合</div>
            <div>平均順位: <strong style="color:#fff3a8">${avg}</strong> 位</div>
            <div>大富豪: ${(stats.rankCounts && stats.rankCounts['大富豪']) || 0}回 (${pct((stats.rankCounts && stats.rankCounts['大富豪']) || 0)}%)</div>
            <div>富豪: ${(stats.rankCounts && stats.rankCounts['富豪']) || 0}回 (${pct((stats.rankCounts && stats.rankCounts['富豪']) || 0)}%)</div>
            <div>貧民: ${(stats.rankCounts && stats.rankCounts['貧民']) || 0}回 (${pct((stats.rankCounts && stats.rankCounts['貧民']) || 0)}%)</div>
            <div>大貧民: ${(stats.rankCounts && stats.rankCounts['大貧民']) || 0}回 (${pct((stats.rankCounts && stats.rankCounts['大貧民']) || 0)}%)</div>
          </div>
        </div>

        <div class="stats-category-card">
          <div class="stats-category-title">🔥 大富豪 連続防衛記録 ＆ 役職移動</div>
          <div class="stats-grid">
            <div>大富豪 最高連続防衛: <strong style="color:#d4af37;">${maxStreak}</strong> 連続</div>
            <div>大富豪 現在の連続防衛: <strong style="color:#fff3a8;">${currentStreak}</strong> 連続</div>
            <div>総上納: <strong style="color:#ff6b6b">${stats.givenCards || 0}</strong> 枚</div>
            <div>総搾取: <strong style="color:#4caf50">${stats.takenCards || 0}</strong> 枚</div>
            <div style="grid-column: span 2;">下克上成功 (大貧民→大富豪): <strong style="color:#d4af37">${stats.gekokujo || 0}</strong> 回</div>
          </div>
        </div>

        <div class="stats-category-card">
          <div class="stats-category-title">⚔️ あなたの天敵AIとその根拠</div>
          <div style="margin-bottom: 4px; font-size: 12px;">最も敗北を喫した相手: <strong style="color:#ff6b6b; font-size: 13.5px;">${nemesis}</strong></div>
          <div style="font-size: 11px; color: #b0bec5; line-height: 1.4;">根拠: ${nemesisReason}</div>
        </div>
      `;

    } else if (currentStatsTab === 'all') {
      const all = GameStorage.loadAllCharStats() || {};
      const pStats = GameStorage.loadPlayerStats() || {};
      const unlocked = GameStorage.loadUnlockedChars() || [];

      const list = StartSetupManager.getAllCharListOrder()
        .filter(id => unlocked.includes(id))
        .map(id => {
          const def = CHARACTER_DEFS[id];
          const st = all[id] || { games: 0, df: 0, f: 0, h: 0, dh: 0, rankSum: 0 };
          const winRate = st.games > 0 ? ((st.df / st.games) * 100).toFixed(1) : '0.0';
          const avgRank = st.games > 0 ? (st.rankSum / st.games).toFixed(2) : '-';
          return {
            id: def ? def.id : id,
            name: def ? (def.fullName || def.name) : id,
            icon: def ? def.icon : '👤',
            isPlayer: false,
            games: st.games || 0,
            df: st.df || 0, f: st.f || 0, h: st.h || 0, dh: st.dh || 0,
            avgRank: avgRank,
            avgRankVal: st.games > 0 ? (st.rankSum / st.games) : 99,
            winRate: parseFloat(winRate) || 0.0
          };
        });

      const pTotal = pStats.totalGames || 0;
      const pDf = (pStats.rankCounts && pStats.rankCounts['大富豪']) || 0;
      const pWinRate = pTotal > 0 ? ((pDf / pTotal) * 100).toFixed(1) : '0.0';
      list.push({
        id: 'PLAYER',
        name: getPlayerDisplayName('player'),
        icon: '👤',
        isPlayer: true,
        games: pTotal,
        df: pDf,
        f: (pStats.rankCounts && pStats.rankCounts['富豪']) || 0,
        h: (pStats.rankCounts && pStats.rankCounts['貧民']) || 0,
        dh: (pStats.rankCounts && pStats.rankCounts['大貧民']) || 0,
        avgRank: pTotal > 0 ? (pStats.totalRankSum / pTotal).toFixed(2) : '-',
        avgRankVal: pTotal > 0 ? (pStats.totalRankSum / pTotal) : 99,
        winRate: parseFloat(pWinRate) || 0.0
      });

      list.sort((a, b) => {
        if (a.avgRankVal !== b.avgRankVal) return a.avgRankVal - b.avgRankVal;
        if (b.winRate !== a.winRate) return b.winRate - a.winRate;
        return b.games - a.games;
      });

      let html = `
        <div style="margin-bottom: 8px; font-size: 11.5px; color: #b0bec5; line-height: 1.45;">
          👑 宮廷総合格付け（解放済みキャラクター・平均順位 順）<br>
          <span style="font-size:10px; color:#8c9ba5;">※AIは全対戦、あなたは手動対戦の実績が集計・蓄積されます（横スクロールで全項目閲覧可能）。</span>
        </div>
        <div class="ranking-table-container">
          <table class="ranking-table">
            <thead>
              <tr>
                <th style="width: 28px; text-align: center;">順位</th>
                <th>参加者</th>
                <th style="text-align: right;">平均順位</th>
                <th style="text-align: right;">大富豪率</th>
                <th style="text-align: center; white-space: nowrap !important; min-width: 102px;">大 / 富 / 貧 / 大貧</th>
                <th style="text-align: right; white-space: nowrap !important;">試合数</th>
              </tr>
            </thead>
            <tbody>
      `;

      list.forEach((c, idx) => {
        const rankBadge = idx < 3 ? `<span class="rank-num-badge rank-num-${idx + 1}">${idx + 1}</span>` : `${idx + 1}`;
        const rowClass = c.isPlayer ? ' class="ranking-row-player"' : '';
        const avatarEl = c.isPlayer
          ? `<div style="width: 22px; height: 33px; border-radius: 3px; border: 1px solid rgba(212,175,55,0.8); background: #1a2332; display: flex; align-items: center; justify-content: center; font-size: 13px; flex-shrink: 0;">👤</div>`
          : `<img src="${CHAR_IMAGES[c.id] || 'fugo-絵柄/king.png'}" onerror="this.onerror=null; this.src='${c.id.toLowerCase()}.png';" style="width: 22px; height: 33px; border-radius: 3px; border: 1px solid rgba(212,175,55,0.4); flex-shrink: 0; object-fit: cover;" alt="">`;

        html += `
          <tr${rowClass}>
            <td style="text-align: center;">${rankBadge}</td>
            <td>
              <div style="display: flex; align-items: center; gap: 6px;">
                ${avatarEl}
                <span style="font-weight: bold; color: ${c.isPlayer ? '#fff3a8' : '#e0e6ed'}; font-size: 12px;">${c.name}</span>
              </div>
            </td>
            <td style="text-align: right; color: #ffd700; font-weight: 800;">${c.avgRank}位</td>
            <td style="text-align: right; color: #fff3a8; font-weight: 600;">${c.winRate}%</td>
            <td style="text-align: center; white-space: nowrap !important;">
              ${renderRankCountBadges(c.df, c.f, c.h, c.dh)}
            </td>
            <td style="text-align: right; color: #b0bec5; white-space: nowrap !important;">${c.games}戦</td>
          </tr>
        `;
      });

      html += `</tbody></table></div>`;
      html += `
        <div style="margin-top: 10px; padding-top: 8px; border-top: 1px solid rgba(212,175,55,0.25); display: flex; justify-content: flex-end;">
          <button class="btn btn-sub" id="btn-view-observe-log" style="padding: 6px 14px; font-size: 11.5px; width: auto; color: #ffd700; border-color: #ffd700;">
            <span>🔍 直近の対戦・観戦ステップログを閲覧</span>
          </button>
        </div>
      `;

      body.innerHTML = html;
      const vBtn = document.getElementById('btn-view-observe-log');
      if (vBtn && typeof openUnifiedLogViewer === 'function') vBtn.onclick = openUnifiedLogViewer;
    }
  } catch (renderErr) {
    console.error('❌ [RANKING RENDER ERROR] モーダル描画エラー救済:', renderErr);
    body.innerHTML = `
      <div style="padding: 16px; text-align: center; color: #ff6b6b;">
        <div style="font-size: 14px; font-weight: bold; margin-bottom: 6px;">⚠️ 戦績データの表示中にエラーが発生しました</div>
        <div style="font-size: 11px; color: #94a3b8;">詳細: ${renderErr.message}</div>
      </div>
    `;
  }
}

function updateResetButtonUI() {
  const clearBtn = document.getElementById('modal-stats-clear-btn');
  const unlockClearBtn = document.getElementById('modal-unlock-clear-btn');
  if (!clearBtn) return;

  if (currentStatsTab === 'my') {
    clearBtn.style.display = 'inline-block';
    clearBtn.textContent = '👤 通算戦績のみリセット';
    if (unlockClearBtn) unlockClearBtn.classList.add('is-hidden');
  } else if (currentStatsTab === 'all') {
    clearBtn.style.display = 'inline-block';
    clearBtn.textContent = '👑 格付けランキングのみリセット';
    if (unlockClearBtn) {
      unlockClearBtn.classList.remove('is-hidden');
      unlockClearBtn.onclick = () => {
        if (confirm('シナリオで解放されたキャラクターの実績を初期状態（初期貴族＋王のみ）に戻しますか？\n（※シナリオモードの進行状況には影響しません）')) {
          soundMgr.playSelect();
          GameStorage.resetUnlockedChars();
          StartSetupManager.renderPlayerCharGrid();
          StartSetupManager.renderOpponentsGrid();
          updateCharIntroVisibility();
          alert('キャラクターの解放状況を初期状態にリセットしました。');
        }
      };
    }
  } else {
    clearBtn.style.display = 'none';
    if (unlockClearBtn) unlockClearBtn.classList.add('is-hidden');
  }
}

/* ============================================================
 * 8.5 全データ完全バックアップ＆復元マネージャー (DataBackupManager)
 * ============================================================ */
const DataBackupManager = {
  BACKUP_KEYS: [
    'royalPlayerPersonalStats_v3',
    'royalAllCharStats_v3',
    'royalPermanentUnlockedChars_v1',
    'royalDaifugoScenario_v2',
    'royalStatsSchemaVersion'
  ],

  exportAllData() {
    soundMgr.playSelect();
    try {
      const backupObj = {
        app: 'ROYAL_DAIFUGO',
        version: typeof APP_VERSION !== 'undefined' ? APP_VERSION : 'v4.2.0',
        exportedAt: new Date().toISOString(),
        timestamp: Date.now(),
        data: {}
      };

      this.BACKUP_KEYS.forEach(key => {
        const val = localStorage.getItem(key);
        if (val !== null) {
          try {
            backupObj.data[key] = JSON.parse(val);
          } catch (e) {
            backupObj.data[key] = val;
          }
        }
      });

      const jsonStr = JSON.stringify(backupObj, null, 2);
      const now = new Date();
      const pad = n => String(n).padStart(2, '0');
      const timeTag = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const fileName = `royal_daifugo_backup_${timeTag}.json`;

      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      alert(`💾 全ゲームデータのバックアップを保存しました！\nファイル名: ${fileName}`);
    } catch (err) {
      console.error('❌ [EXPORT ERROR]', err);
      alert('バックアップの保存中にエラーが発生しました: ' + err.message);
    }
  },

  importAllData(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const content = e.target.result;
        const parsed = JSON.parse(content);

        if (!parsed || parsed.app !== 'ROYAL_DAIFUGO' || !parsed.data) {
          alert('⚠️ 無効なバックアップファイルです。ROYAL DAIFUGOで保存されたJSONファイルを選択してください。');
          return;
        }

        const dateStr = parsed.exportedAt ? new Date(parsed.exportedAt).toLocaleString() : '不明';
        const confirmMsg = `以下のバックアップデータを復元しますか？\n\n・保存日時: ${dateStr}\n・バージョン: ${parsed.version || '不明'}\n\n⚠️ 現在の通算戦績、宮廷ランキング、キャラ解放、シナリオ進行度が上書きされます。`;
        if (!confirm(confirmMsg)) return;

        soundMgr.playWin();

        // 対局中の一時セーブは世代ズレ事故防止のため安全にクリア
        localStorage.removeItem('royalDaifugoSaveData_v3');

        Object.keys(parsed.data).forEach(key => {
          const val = parsed.data[key];
          if (typeof val === 'object' && val !== null) {
            localStorage.setItem(key, JSON.stringify(val));
          } else if (typeof val === 'string') {
            localStorage.setItem(key, val);
          }
        });

        alert('✅ データの復元が完了しました！\n最新の状態でアプリを再読み込みします。');
        location.reload();
      } catch (err) {
        console.error('❌ [IMPORT ERROR]', err);
        alert('ファイルの読み込み中にエラーが発生しました: ' + err.message);
      }
    };
    reader.readAsText(file);
  }
};

function openDebugLogModal() {
  soundMgr.playSelect();
  document.getElementById('debug-log-modal').classList.add('active');
  const container = document.getElementById('debug-log-container');
  if (container) container.scrollTop = container.scrollHeight;
  if (!AIStatusUI.isServerOnline) AIStatusUI.pingServer();
  updateFullscreenButtonsUI();
}

function renderVersionHistoryModal() {
  const body = document.getElementById('version-modal-body');
  if (!body) return;

  const rawList = (typeof VERSION_HISTORY !== 'undefined') ? VERSION_HISTORY : [];
  const list = rawList.slice(0, 10);

  if (list.length === 0) {
    body.innerHTML = '<p style="color:#8c9ba5;">更新履歴はありません。</p>';
    return;
  }

  let html = '';
  list.forEach(item => {
    html += `
      <div class="version-card">
        <div class="version-header">
          <span class="version-tag">${item.ver}</span>
          <span class="version-date">${item.date}</span>
        </div>
        <div class="version-title">${item.title || '更新情報'}</div>
        <ul class="version-changes">
          ${item.changes.map(c => `<li>${c}</li>`).join('')}
        </ul>
        <div class="version-files">対象ファイル: ${item.files.join(', ')}</div>
      </div>
    `;
  });

  body.innerHTML = html;
  updateFullscreenButtonsUI();
}

/* ============================================================
 * 9. スタート設定マネージャー (StartSetupManager)
 * ============================================================ */
const StartSetupManager = {
  selectedMode: 'practice',
  selectedExchange: 'yes',
  selectedForbiddenAssist: 'on',
  selectedGames: 10,
  selectedPlayerCharId: 'DUKE',
  selectedOpponentIds: ['MARQUIS', 'COUNT', 'KNIGHT'],

  init() {
    this.setupModeToggles();
    this.setupExchangeToggles();
    this.setupForbiddenAssistToggles();
    this.renderGamesCards();
    this.renderPlayerCharGrid();
    this.renderOpponentsGrid();
    this.updateStartButtonState();
    this.updateGuidanceMessage();
  },

  enableWheelScroll(element) {
    if (!element) return;
    if (element._hasWheelScroll) return;
    element._hasWheelScroll = true;

    element.addEventListener('wheel', (e) => {
      if (e.deltaY !== 0) {
        e.preventDefault();
        element.scrollLeft += e.deltaY;
      }
    }, { passive: false });
  },

  setupModeToggles() {
    const pBtn = document.getElementById('btn-mode-practice');
    const aBtn = document.getElementById('btn-mode-auto');
    const sBtn = document.getElementById('btn-mode-scenario');

    const setModeVisual = (mode) => {
      terminateCurrentSession(false);
      this.selectedMode = mode;
      if (pBtn) pBtn.classList.toggle('active', mode === 'practice');
      if (aBtn) aBtn.classList.toggle('active', mode === 'auto');
      if (sBtn) sBtn.classList.toggle('active', mode === 'scenario');

      this.updateStartButtonState();
      this.updateGuidanceMessage();
    };

    if (pBtn) {
      pBtn.onclick = () => {
        soundMgr.playSelect();
        setModeVisual('practice');
      };
    }

    if (aBtn) {
      aBtn.onclick = () => {
        soundMgr.playSelect();
        setModeVisual('auto');
      };
    }

    if (sBtn) {
      sBtn.onclick = () => {
        soundMgr.playSelect();
        terminateCurrentSession(false);
        ScenarioManager.load();
        if (ScenarioManager.data.avatarId) {
          ScenarioManager.openMapScreen();
        } else {
          ScenarioManager.openAvatarSelectScreen();
        }
      };
    }
  },

  setupExchangeToggles() {
    const yBtn = document.getElementById('btn-exchange-yes');
    const nBtn = document.getElementById('btn-exchange-no');
    if (!yBtn || !nBtn) return;

    yBtn.onclick = () => {
      soundMgr.playSelect();
      this.selectedExchange = 'yes';
      yBtn.classList.add('active');
      nBtn.classList.remove('active');
      this.updateStartButtonState();
      this.updateGuidanceMessage();
    };

    nBtn.onclick = () => {
      soundMgr.playSelect();
      this.selectedExchange = 'no';
      nBtn.classList.add('active');
      yBtn.classList.remove('active');
      this.updateStartButtonState();
      this.updateGuidanceMessage();
    };
  },

  setupForbiddenAssistToggles() {
    const onBtn = document.getElementById('btn-forbidden-assist-on');
    const offBtn = document.getElementById('btn-forbidden-assist-off');
    if (!onBtn || !offBtn) return;

    onBtn.onclick = () => {
      soundMgr.playSelect();
      this.selectedForbiddenAssist = 'on';
      GAME_SETTINGS.forbiddenFinishAlert = true;
      onBtn.classList.add('active');
      offBtn.classList.remove('active');
    };

    offBtn.onclick = () => {
      soundMgr.playSelect();
      this.selectedForbiddenAssist = 'off';
      GAME_SETTINGS.forbiddenFinishAlert = false;
      offBtn.classList.add('active');
      onBtn.classList.remove('active');
    };
  },

  renderGamesCards() {
    const grid = document.getElementById('setup-games-cards-grid');
    const label = document.getElementById('setup-games-label');
    if (!grid) return;
    grid.innerHTML = '';

    const presetCounts = [1, 5, 10, 20, 50];
    presetCounts.forEach(count => {
      const card = document.createElement('div');
      const isActive = (this.selectedGames === count);
      card.className = `practice-game-card${isActive ? ' is-active' : ''}`;
      card.innerHTML = `
        <div class="pgc-num">${count}</div>
        <div class="pgc-label">試合</div>
      `;

      card.onclick = () => {
        soundMgr.playSelect();
        this.selectedGames = count;
        if (label) label.textContent = `全 ${count} 試合の連続対戦`;
        this.renderGamesCards();
        this.updateStartButtonState();
        this.updateGuidanceMessage();
      };

      grid.appendChild(card);
    });
  },

  getAllCharListOrder() {
    return [
      'DUKE', 'MARQUIS', 'COUNT', 'KNIGHT', 'MERCHANT', 'SCHOLAR', 'STRATEGIST', 'REVOLUTIONARY', 'JESTER',
      'BEGINNER_AI', 'KING', 'SUPER_AI', 'AWAKENED_KING',
      'NOBUNAGA', 'SHOTOKU', 'SHI_HUANGDI', 'ALEXANDER', 'GILGAMESH'
    ];
  },

  renderPlayerCharGrid() {
    const grid = document.getElementById('setup-player-char-grid');
    const badge = document.getElementById('setup-player-badge');
    if (!grid) return;
    grid.innerHTML = '';

    const allChars = this.getAllCharListOrder();
    const unlockedChars = GameStorage.loadUnlockedChars();
    let currentSelected = this.selectedPlayerCharId;

    if (!unlockedChars.includes(currentSelected)) {
      currentSelected = 'DUKE';
      this.selectedPlayerCharId = 'DUKE';
    }

    if (badge) {
      const def = CHARACTER_DEFS[currentSelected];
      badge.textContent = def ? `${def.icon} ${def.fullName || def.name}` : '未選択';
      badge.classList.toggle('is-ready', !!def);
    }

    allChars.forEach(charId => {
      const def = CHARACTER_DEFS[charId];
      if (!def) return;
      const isUnlocked = unlockedChars.includes(charId);

      if (!isUnlocked) return;

      const isSelected = (charId === currentSelected);
      const shortDesc = CHAR_SHORT_DESC[charId] || '';
      const displayName = def.fullName || def.name;
      const icon = def.icon;
      const imgSrc = CHAR_IMAGES[def.id] || 'fugo-絵柄/king.png';

      const item = document.createElement('div');
      item.className = `compact-char-item${isSelected ? ' is-selected' : ''}`;
      item.innerHTML = `
        <img src="${imgSrc}" onerror="this.onerror=null; this.src='king.png';" alt="">
        <span class="c-name">${icon} ${displayName}</span>
        <span class="c-desc">${shortDesc}</span>
      `;

      item.onclick = () => {
        soundMgr.playSelect();
        this.selectedPlayerCharId = charId;
        if (this.selectedOpponentIds.includes(charId)) {
          this.selectedOpponentIds = this.selectedOpponentIds.filter(id => id !== charId);
        }
        this.renderPlayerCharGrid();
        this.renderOpponentsGrid();
        this.updateStartButtonState();
        this.updateGuidanceMessage();
      };

      grid.appendChild(item);
    });

    this.enableWheelScroll(grid);
  },

  renderOpponentsGrid() {
    const grid = document.getElementById('setup-opponents-char-grid');
    const badge = document.getElementById('setup-opponents-badge');
    if (!grid) return;
    grid.innerHTML = '';

    const allChars = this.getAllCharListOrder();
    const unlockedChars = GameStorage.loadUnlockedChars();
    const myChar = this.selectedPlayerCharId;

    this.selectedOpponentIds = this.selectedOpponentIds.filter(id => unlockedChars.includes(id) && id !== myChar);

    const count = this.selectedOpponentIds.length;

    if (badge) {
      badge.textContent = `${count} / 3人 選択中`;
      badge.classList.toggle('is-ready', count === 3);
    }

    allChars.forEach(charId => {
      const def = CHARACTER_DEFS[charId];
      if (!def) return;
      const isUnlocked = unlockedChars.includes(charId);

      if (!isUnlocked) return;

      const isMyChar = (charId === myChar);
      const isSelected = this.selectedOpponentIds.includes(charId);
      const shortDesc = isMyChar ? '操作キャラ' : (CHAR_SHORT_DESC[charId] || '');
      const displayName = isMyChar ? '自分' : (def.fullName || def.name);
      const icon = isMyChar ? '👤' : def.icon;
      const imgSrc = CHAR_IMAGES[def.id] || 'fugo-絵柄/king.png';

      const item = document.createElement('div');
      item.className = `compact-char-item${isSelected ? ' is-selected' : ''}${isMyChar ? ' is-disabled' : ''}`;
      item.innerHTML = `
        <img src="${imgSrc}" onerror="this.onerror=null; this.src='king.png';" alt="">
        <span class="c-name">${icon} ${displayName}</span>
        <span class="c-desc">${shortDesc}</span>
      `;

      if (!isMyChar) {
        item.onclick = () => {
          soundMgr.playSelect();
          if (this.selectedOpponentIds.includes(charId)) {
            this.selectedOpponentIds = this.selectedOpponentIds.filter(id => id !== charId);
          } else {
            if (this.selectedOpponentIds.length >= 3) {
              alert('対戦相手のキャラクターはちょうど3人選択してください。');
              return;
            }
            this.selectedOpponentIds.push(charId);
          }
          this.renderOpponentsGrid();
          this.updateStartButtonState();
          this.updateGuidanceMessage();
        };
      }

      grid.appendChild(item);
    });

    this.enableWheelScroll(grid);
  },

  pickRandomOpponents() {
    soundMgr.playSelect();
    const unlocked = GameStorage.loadUnlockedChars();
    const available = unlocked.filter(id => id !== this.selectedPlayerCharId);
    const shuffled = shuffle(available);
    this.selectedOpponentIds = shuffled.slice(0, 3);
    this.renderOpponentsGrid();
    this.updateStartButtonState();
    this.updateGuidanceMessage();
  },

  updateGuidanceMessage() {
    const textEl = document.getElementById('setup-guidance-text');
    if (!textEl) return;

    const hasPlayer = !!this.selectedPlayerCharId;
    const oppoCount = this.selectedOpponentIds.length;
    const isAuto = (this.selectedMode === 'auto');

    if (!hasPlayer) {
      textEl.textContent = isAuto ? '💬 「④ 第1席のキャラクター」を選択してください' : '💬 「④ あなたの分身となるキャラクター」を左右にスワイプして選択してください';
    } else if (oppoCount < 3) {
      textEl.textContent = `💬 「⑤ 対戦相手CPU」をあと ${3 - oppoCount} 人選択してください（🎲おまかせ選出も可能）`;
    } else {
      textEl.textContent = isAuto ? '🤖 布陣が整いました！下の【観戦開始ボタン】を押すと自動対戦が始まります' : '👑 布陣が決まったら、下の【対戦開始ボタン】を押して出陣してください！';
    }
  },

  updateStartButtonState() {
    const btn = document.getElementById('btn-start-configured-match');
    const icon = document.getElementById('btn-start-icon');
    const text = document.getElementById('btn-start-text');
    if (!btn) return;

    const hasPlayer = !!this.selectedPlayerCharId;
    const oppoCount = this.selectedOpponentIds.length;
    const isReady = hasPlayer && (oppoCount === 3);

    btn.disabled = !isReady;

    if (isReady) {
      const modeText = this.selectedMode === 'auto' ? '観戦モード (AI自動)' : '練習モード (手動)';
      const exText = this.selectedExchange === 'yes' ? '交換あり' : '交換なし';
      if (icon) icon.textContent = this.selectedMode === 'auto' ? '🤖' : '⚔️';
      if (text) text.textContent = `${modeText}を開始 (${this.selectedGames}試合 / ${exText})`;
    } else {
      if (icon) icon.textContent = '👆';
      if (!hasPlayer) {
        if (text) text.textContent = '操作キャラクターを選択してください';
      } else {
        if (text) text.textContent = `対戦相手をあと ${3 - oppoCount} 人選択してください`;
      }
    }

    this.updateGuidanceMessage();
  },

  startConfiguredGame() {
    soundMgr.playSelect();
    terminateCurrentSession(false);

    const mode = this.selectedMode;
    const isExchange = (this.selectedExchange === 'yes');
    const total = this.selectedGames;
    const playerChar = this.selectedPlayerCharId;
    const opponents = [...this.selectedOpponentIds];

    bgmMgr.setBattleBaseSrc('bgm_normal.mp3');
    MatchSeriesManager.startSeries(mode, isExchange, total, playerChar, opponents);
  }
};

/* ============================================================
 * 10. 連続マッチマネージャー (MatchSeriesManager)
 * ============================================================ */
const MatchSeriesManager = {
  isActive: false,
  mode: 'practice',
  enableCardExchange: true,
  totalGames: 10,
  currentGame: 1,
  playerCharId: 'DUKE',
  selectedOpponentIds: ['MARQUIS', 'COUNT', 'KNIGHT'],
  currentSeatRoster: [],
  roster: [],
  historyStats: {},
  rankHistory: [],
  stepLogs: [],
  nextMatchTimerId: null,

  init() {
    GameEventManager.on('gameEnd', (payload) => {
      if (this.isActive) {
        this.recordGameResult(payload.playerStatusMap);
        renderFinalRanking();

        if (this.currentGame >= this.totalGames) {
          SaveLoadManager.clearSaveData();
          this.showFinishModal();
        } else {
          SaveLoadManager.saveGameState(true, 'series_next_match');

          const promptEl = document.getElementById('next-game-prompt-text');
          const nextMatchBtnText = document.getElementById('next-match-btn-text');

          if (promptEl) {
            const exStr = this.enableCardExchange ? '（座席継続・カード交換あり）' : '（席替えシャッフル・直接配札）';
            promptEl.textContent = `第 ${this.currentGame} / ${this.totalGames} 試合が終了しました${exStr}。`;
          }
          if (nextMatchBtnText) {
            nextMatchBtnText.innerHTML = this.enableCardExchange
              ? '次の試合へ (座席継続・カード交換へ)'
              : '次の試合へ (席替えランダム・直接配札)';
          }

          renderNextGameInterimDashboard();

          const nModal = document.getElementById('next-game-modal');
          if (nModal) nModal.classList.add('active');

          if (isAutoPlayMode && this.mode === 'auto') {
            if (this.nextMatchTimerId) GameTimer.clear(this.nextMatchTimerId);
            const waitTime = Math.max(1800, 2400 / getSpeedMultiplier());
            this.nextMatchTimerId = GameTimer.set(() => {
              this.nextMatchTimerId = null;
              const modal = document.getElementById('next-game-modal');
              if (modal && modal.classList.contains('active') && this.isActive && this.mode === 'auto') {
                this.nextMatch();
              }
            }, waitTime);
          }
        }
      } else if (!ScenarioManager || !ScenarioManager.isActive) {
        renderFinalRanking();
        SaveLoadManager.clearSaveData();
        const nModal = document.getElementById('next-game-modal');
        if (nModal) nModal.classList.add('active');
      }
      updateFullscreenButtonsUI();
    });
  },

  startSeries(mode, enableExchange, totalGames, playerCharId, opponentIds) {
    this.isActive = true;
    if (typeof ScenarioManager !== 'undefined') ScenarioManager.isActive = false;
    this.mode = mode;
    this.enableCardExchange = enableExchange;
    enableCardExchange = enableExchange;
    this.totalGames = totalGames;
    this.currentGame = 1;
    this.playerCharId = playerCharId;
    this.selectedOpponentIds = [...opponentIds];
    this.roster = [playerCharId, ...opponentIds];
    this.stepLogs = [];
    this.historyStats = {};
    this.rankHistory = [];

    previousRanks = {};
    daifugoStreakCounts = { player: 0, cpu1: 0, cpu2: 0, cpu3: 0 };
    if (this.nextMatchTimerId) {
      GameTimer.clear(this.nextMatchTimerId);
      this.nextMatchTimerId = null;
    }

    isAutoPlayMode = (mode === 'auto');
    hasPlayerUsedAutoInMatch = false;
    isSpectatePaused = false;
    isProcessing = false;
    isExchangeTransitioning = false;

    if (mode === 'practice') {
      currentSpeed = 1;
      document.querySelectorAll('.btn-speed').forEach(b => b.classList.toggle('active', b.getAttribute('data-speed') === '1'));
    }

    this.roster.forEach(cid => {
      const def = CHARACTER_DEFS[cid];
      const isPlayer = (cid === this.playerCharId);
      this.historyStats[cid] = {
        id: cid,
        name: isPlayer ? (mode === 'auto' ? (def ? def.name : cid) : getPlayerDisplayName('player')) : (def ? def.name : cid),
        icon: isPlayer ? (mode === 'auto' ? (def ? def.icon : '👤') : '👤') : (def ? def.icon : '👤'),
        isPlayer: isPlayer && (mode === 'practice'),
        games: 0,
        df: 0, f: 0, h: 0, dh: 0,
        rankSum: 0
      };
    });

    document.getElementById('char-select-overlay').classList.remove('active');
    bgmMgr.setCharSelectPhase(false);
    bgmMgr.setBattleBaseSrc('bgm_normal.mp3');

    this.setupMatchRound(true);
  },

  setupMatchRound(isFirst = false) {
    if (this.nextMatchTimerId) {
      GameTimer.clear(this.nextMatchTimerId);
      this.nextMatchTimerId = null;
    }

    const pBadge = document.getElementById('practice-progress-badge');
    const pText = document.getElementById('practice-progress-text');
    const pIcon = document.getElementById('progress-mode-icon');
    if (pBadge && pText) {
      pBadge.classList.remove('is-hidden');
      pBadge.classList.remove('mode-badge-practice', 'mode-badge-auto', 'mode-badge-scenario');
      pBadge.classList.add(this.mode === 'auto' ? 'mode-badge-auto' : 'mode-badge-practice');

      const modeLabel = this.mode === 'auto' ? '観戦モード' : '練習モード';
      if (pIcon) pIcon.textContent = this.mode === 'auto' ? '🤖' : '⚔️';
      pText.textContent = `第 ${this.currentGame} / ${this.totalGames} 試合（${modeLabel}）`;
    }

    isAutoPlayMode = (this.mode === 'auto');
    if (this.mode !== 'auto') {
      hasPlayerUsedAutoInMatch = false;
      currentSpeed = 1;
      document.querySelectorAll('.btn-speed').forEach(b => b.classList.toggle('active', b.getAttribute('data-speed') === '1'));
    }
    isSpectatePaused = false;
    isProcessing = false;
    isExchangeTransitioning = false;

    const shouldShuffleSeats = isFirst || (!this.enableCardExchange);

    if (shouldShuffleSeats || this.currentSeatRoster.length === 0) {
      assignedCharacters.player = CHARACTER_DEFS[this.playerCharId];
      const shuffledCpuIds = shuffle([...this.selectedOpponentIds]);
      assignedCharacters.cpu1 = CHARACTER_DEFS[shuffledCpuIds[0]];
      assignedCharacters.cpu2 = CHARACTER_DEFS[shuffledCpuIds[1]];
      assignedCharacters.cpu3 = CHARACTER_DEFS[shuffledCpuIds[2]];

      this.currentSeatRoster = [
        this.playerCharId,
        shuffledCpuIds[0],
        shuffledCpuIds[1],
        shuffledCpuIds[2]
      ];
    } else {
      assignedCharacters.player = CHARACTER_DEFS[this.currentSeatRoster[0]];
      assignedCharacters.cpu1 = CHARACTER_DEFS[this.currentSeatRoster[1]];
      assignedCharacters.cpu2 = CHARACTER_DEFS[this.currentSeatRoster[2]];
      assignedCharacters.cpu3 = CHARACTER_DEFS[this.currentSeatRoster[3]];
    }

    updateCharacterUI();

    if (isFirst || !this.enableCardExchange) {
      previousRanks = {};
      daifugoStreakCounts = { player: 0, cpu1: 0, cpu2: 0, cpu3: 0 };
    }

    startNewGame();
  },

  recordStepLog(step) {
    if (!this.isActive) return;
    this.stepLogs.push({
      matchIndex: this.currentGame,
      totalGames: this.totalGames,
      mode: this.mode,
      ...step
    });
  },

  recordGameResult(statusMap) {
    const rankValues = { '大富豪': 1, '富豪': 2, '貧民': 3, '大貧民': 4 };
    const thisGameRanks = {};

    PLAYERS.forEach(p => {
      const charDef = assignedCharacters[p];
      if (!charDef) return;
      const cid = (p === 'player' && this.mode === 'practice') ? this.playerCharId : charDef.id;
      const r = statusMap[p];
      const rankNum = rankValues[r] || 4;

      thisGameRanks[cid] = rankNum;

      const s = this.historyStats[cid];
      if (s) {
        s.games++;
        s.rankSum += rankNum;
        if (r === '大富豪') s.df++;
        else if (r === '富豪') s.f++;
        else if (r === '貧民') s.h++;
        else if (r === '大貧民') s.dh++;
      }
    });

    this.rankHistory.push({
      gameIndex: this.currentGame,
      ranks: thisGameRanks
    });
  },

  nextMatch() {
    if (this.nextMatchTimerId) {
      GameTimer.clear(this.nextMatchTimerId);
      this.nextMatchTimerId = null;
    }
    const nModal = document.getElementById('next-game-modal');
    if (nModal) nModal.classList.remove('active');
    this.currentGame++;
    this.setupMatchRound(false);
  },

  getSortedResults() {
    const list = Object.values(this.historyStats).map(s => {
      const avg = s.games > 0 ? (s.rankSum / s.games).toFixed(2) : '-';
      const winRate = s.games > 0 ? ((s.df / s.games) * 100).toFixed(1) : '0.0';
      return { ...s, avg: avg, winRate: parseFloat(winRate) };
    });

    list.sort((a, b) => {
      const avgA = parseFloat(a.avg) || 99;
      const avgB = parseFloat(b.avg) || 99;
      if (avgA !== avgB) return avgA - avgB;
      return b.winRate - a.winRate;
    });

    return list;
  },

  showFinishModal() {
    const nextGameModal = document.getElementById('next-game-modal');
    if (nextGameModal) nextGameModal.classList.remove('active');

    const finishModal = document.getElementById('practice-finish-modal');
    const tableWrap = document.getElementById('practice-finish-table-wrap');
    const titleEl = document.getElementById('practice-finish-title');
    const subEl = document.getElementById('practice-finish-sub');
    const wImg = document.getElementById('practice-finish-winner-img');
    const wName = document.getElementById('practice-finish-winner-name');
    const wTitle = document.getElementById('practice-finish-winner-title');
    const winnerPlate = document.getElementById('practice-finish-winner-plate');

    if (!tableWrap) return;

    const modeStr = this.mode === 'auto' ? '観戦モード' : '練習モード';
    if (titleEl) titleEl.textContent = `🏆 ${modeStr} 総合決着 🏆`;
    if (subEl) subEl.textContent = `全 ${this.totalGames} 試合が終了しました！対戦ログは正常に記録されました。`;

    const list = this.getSortedResults();
    const champion = list[0] || { id: 'KING', name: '王 (King)' };

    if (winnerPlate) {
      winnerPlate.classList.remove('is-tier1-champion', 'is-tier3-champion');
      winnerPlate.classList.add('is-tier2-champion');
    }

    if (wImg) {
      const cImgSrc = (champion.isPlayer && typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive)
        ? ScenarioManager.getCurrentAvatar().image
        : (CHAR_IMAGES[champion.id] || 'fugo-絵柄/king.png');
      wImg.src = cImgSrc;
      wImg.onerror = () => { wImg.src = 'king.png'; };
    }

    if (wName) {
      wName.textContent = (champion.id === 'GILGAMESH') ? 'ギルガメッシュ' : champion.name;
    }
    if (wTitle) wTitle.textContent = `${this.mode === 'auto' ? '🤖 SPECTATE' : '👑 TOURNAMENT'} CHAMPION`;

    document.querySelectorAll('.champion-particle').forEach(p => p.remove());
    ScenarioManager.spawnGoldParticles(finishModal, 2);
    soundMgr.playFanfare(2);

    if (typeof ReplayManager !== 'undefined') {
      ReplayManager.setupAvailableEpisodes();
      ReplayManager.generateSeriesMacroWarChronicle();
    }
    const seriesStory = (typeof ReplayManager !== 'undefined' && ReplayManager.seriesMacroSummary) ? ReplayManager.seriesMacroSummary : '全試合の熱戦が終了しました。';

    let html = `
      <div style="background: rgba(10, 16, 26, 0.88); border: 1px solid rgba(212, 175, 55, 0.55); border-radius: 6px; padding: 6px 10px; margin-bottom: 8px; text-align: left;">
        <div style="color: #ffd700; font-weight: bold; font-size: 12px; margin-bottom: 3px; border-bottom: 1px solid rgba(212, 175, 55, 0.3); padding-bottom: 2px;">
          🏛️ 万象を統べる宮廷大占勝師のシリーズ総括評定（全 ${this.totalGames} 試合）
        </div>
        <div style="font-size: 11.5px; color: #fffadb; line-height: 1.4;">
          ${seriesStory}
        </div>
      </div>

      <table class="ranking-table">
        <thead>
          <tr>
            <th style="width: 32px; text-align: center;">順位</th>
            <th>参加者</th>
            <th style="text-align: right;">平均順位</th>
            <th style="text-align: right;">大富豪率</th>
            <th style="text-align: center; white-space: nowrap !important; min-width: 102px;">大 / 富 / 貧 / 大貧</th>
          </tr>
        </thead>
        <tbody>
    `;

    list.forEach((item, idx) => {
      const rankBadge = `<span class="rank-num-badge rank-num-${idx + 1}">${idx + 1}</span>`;
      const isPlayer = item.isPlayer;
      const rowStyle = isPlayer ? ' style="background: rgba(212,175,55,0.18); font-weight: bold;"' : '';
      const avatarEl = `<img src="${CHAR_IMAGES[item.id] || 'fugo-絵柄/king.png'}" onerror="this.onerror=null; this.src='${item.id.toLowerCase()}.png';" style="width: 20px; aspect-ratio: 2/3; border-radius: 3px; border: 1px solid rgba(212,175,55,0.4);" alt="">`;
      const formalName = (item.id === 'GILGAMESH') ? 'ギルガメッシュ' : item.name;
      const displayName = isPlayer ? getPlayerDisplayName('player', true) : `${item.icon} ${formalName}`;
      const foulSuffix = (typeof foulPlayers !== 'undefined' && foulPlayers[isPlayer ? 'player' : PLAYERS.find(pl => assignedCharacters[pl]?.id === item.id)]) ? ` <span class="foul-badge">(${foulPlayers[isPlayer ? 'player' : PLAYERS.find(pl => assignedCharacters[pl]?.id === item.id)]})</span>` : '';

      html += `
        <tr${rowStyle}>
          <td style="text-align: center;">${rankBadge}</td>
          <td>
            <div style="display: flex; align-items: center; gap: 4px;">
              ${avatarEl}
              <span style="color: ${isPlayer ? '#fff3a8' : '#e0e6ed'};">${displayName}</span>
            </div>
          </td>
          <td style="text-align: right; color: #ffd700; font-weight: 800;">${item.avg}位</td>
          <td style="text-align: right; color: #fff3a8;">${item.winRate}%</td>
          <td style="text-align: center; white-space: nowrap !important;">
            ${renderRankCountBadges(item.df, item.f, item.h, item.dh)}${foulSuffix}
          </td>
        </tr>
      `;
    });

    html += `</tbody></table>`;
    tableWrap.innerHTML = html;

    const msgEl = document.getElementById('practice-save-status-msg');
    if (!msgEl) return;
    msgEl.classList.add('is-hidden');

    if (finishModal) finishModal.classList.add('active');
    updateFullscreenButtonsUI();

    if (typeof renderSharedRankChart === 'function') {
      setTimeout(() => {
        renderSharedRankChart(
          document.getElementById('practice-finish-chart'),
          document.getElementById('practice-finish-chart-legend'),
          this.rankHistory,
          this.totalGames,
          this.playerCharId,
          this.selectedOpponentIds,
          false
        );
      }, 60);
    }
  },

  showStatusMessage(text) {
    const msgEl = document.getElementById('practice-save-status-msg');
    if (!msgEl) return;
    msgEl.textContent = text;
    msgEl.classList.remove('is-hidden');
    setTimeout(() => {
      if (msgEl) msgEl.classList.add('is-hidden');
    }, 4500);
  },

  copyResultsSummary() {
    const list = this.getSortedResults();
    let text = `【ROYAL DAIFUGO ${this.mode === 'auto' ? '観戦' : '練習'}結果（全${this.totalGames}試合）】\n`;
    list.forEach((item, idx) => {
      const formalName = (item.id === 'GILGAMESH') ? 'ギルガメッシュ' : item.name;
      text += `${idx + 1}位: ${formalName} (平均 ${item.avg}位 / 大富豪:${item.df} 富豪:${item.f} 貧民:${item.h} 大貧民:${item.dh})\n`;
    });

    navigator.clipboard.writeText(text).then(() => {
      const copyBtn = document.getElementById('btn-copy-practice-summary');
      if (copyBtn) {
        const orig = copyBtn.textContent;
        copyBtn.textContent = '✅ コピー完了！';
        setTimeout(() => copyBtn.textContent = orig, 2200);
      }
      this.showStatusMessage('📋 試合結果サマリーをクリップボードにコピーしました！');
    }).catch(() => {
      prompt('結果テキストをコピーしてください:', text);
    });
  },

  async downloadResultsCsv() {
    const list = this.getSortedResults();
    let csv = '順位,キャラクター名,平均順位,大富豪率(%),大富豪,富豪,貧民,大貧民\n';
    list.forEach((item, idx) => {
      const formalName = (item.id === 'GILGAMESH') ? 'ギルガメッシュ' : item.name;
      csv += `${idx + 1},"${formalName}",${item.avg},${item.winRate},${item.df},${item.f},${item.h},${item.dh}\n`;
    });

    const fileName = `match_ranking_${this.mode}_${this.totalGames}games_${getFormattedTimestamp()}.csv`;
    const bomCsv = '\uFEFF' + csv;

    await AIDataLogger.saveLogFile(bomCsv, fileName, (msg, isSuccess) => {
      this.showStatusMessage(msg);
      if (isSuccess) {
        const csvBtn = document.getElementById('btn-download-practice-csv');
        if (csvBtn) {
          const orig = csvBtn.textContent;
          csvBtn.textContent = '✅ 保存完了！';
          setTimeout(() => csvBtn.textContent = orig, 2505);
        }
      }
    });
  },

  async downloadLogs() {
    if (this.stepLogs.length === 0) {
      alert('保存可能な対戦ログがありません。');
      return;
    }

    const rankValues = { '大富豪': 1, '富豪': 2, '貧民': 3, '大貧民': 4 };
    const currentRanks = {};
    PLAYERS.forEach((p, idx) => {
      currentRanks[idx + 1] = rankValues[playerStatusMap[p]] || 4;
    });

    this.stepLogs.forEach(st => {
      if (st.finalRank === null && st.seat) {
        st.finalRank = currentRanks[st.seat] || 4;
        st.allSeatsFinalRank = { ...currentRanks };
      }
    });

    const jsonl = this.stepLogs.map(s => JSON.stringify(s)).join('\n');
    const fileName = `match_log_${this.mode}_${this.totalGames}games_${getFormattedTimestamp()}.jsonl`;

    await AIDataLogger.saveLogFile(jsonl, fileName, (msg, isSuccess) => {
      this.showStatusMessage(msg);
      if (isSuccess) {
        const dlBtn = document.getElementById('btn-download-practice-jsonl');
        if (dlBtn) {
          const orig = dlBtn.innerHTML;
          dlBtn.innerHTML = '✅ 保存完了！';
          setTimeout(() => dlBtn.innerHTML = orig, 2505);
        }
      }
    });
  },

  closeAndEnd() {
    soundMgr.playDeselect();

    const finishModal = document.getElementById('practice-finish-modal');
    if (finishModal) finishModal.classList.remove('active');

    if (this.nextMatchTimerId) {
      GameTimer.clear(this.nextMatchTimerId);
      this.nextMatchTimerId = null;
    }

    previousRanks = {};
    daifugoStreakCounts = { player: 0, cpu1: 0, cpu2: 0, cpu3: 0 };

    terminateCurrentSession(false);
    this.isActive = false;

    const pBadge = document.getElementById('practice-progress-badge');
    if (pBadge) pBadge.classList.add('is-hidden');

    bgmMgr.setBattleBaseSrc('bgm_normal.mp3');
    bgmMgr.setCharSelectPhase(true);
    document.getElementById('char-select-overlay').classList.add('active');

    if (typeof isFullscreenToggling !== 'undefined') isFullscreenToggling = false;
    updateFullscreenButtonsUI();
  }
};
MatchSeriesManager.init();

/* ============================================================
 * 11. オートセーブ＆復元マネージャー (SaveLoadManager)
 * ============================================================ */
const SaveLoadManager = {
  SAVE_KEY: 'royalDaifugoSaveData_v3',
  autoSaveTimer: null,

  showAutoSaveNotification() {
    const badge = document.getElementById('auto-save-badge');
    if (!badge) return;
    if (this.autoSaveTimer) clearTimeout(this.autoSaveTimer);

    badge.classList.add('show');
    this.autoSaveTimer = setTimeout(() => {
      badge.classList.remove('show');
    }, 1100);
  },

  sanitizeCardForSave(c) {
    if (!c) return null;
    const isJoker = !!(c.isJoker || c.rank === 'JOKER' || c.display === 'JOKER');
    const suit = c.suitSymbol || c.suit || (isJoker ? '★' : '♠');
    const rank = c.display || c.rank || (isJoker ? 'JOKER' : '3');
    const jId = isJoker ? (c.jokerId || (suit === '★' ? 'J1' : 'J2')) : null;
    return {
      suitSymbol: suit,
      suitClass: c.suitClass || '',
      display: rank,
      rank: rank,
      isJoker: isJoker,
      jokerId: jId,
      isReceivedCard: !!c.isReceivedCard,
      isGivingCard: !!c.isGivingCard
    };
  },

  updateLoadButtonState() {
    const loadBtn = document.getElementById('btn-load-game');
    const loadBtnText = document.getElementById('btn-load-game-text');
    if (!loadBtn) return;

    const hasData = this.hasSaveData();
    loadBtn.disabled = !hasData;

    if (loadBtnText) {
      if (hasData) {
        const sum = this.getSaveDataSummary();
        if (sum && sum.isMatch) {
          const modeStr = (sum.mode === 'auto') ? '観戦' : '練習';
          loadBtnText.textContent = `📂 ${modeStr}の続きから再開 (第${sum.currentGame}試合 / 第${sum.turn}手)`;
        } else if (sum) {
          loadBtnText.textContent = `📂 前回の対局から再開 (第${sum.turn}手)`;
        } else {
          loadBtnText.textContent = '📂 前回の続きから再開';
        }
      } else {
        loadBtnText.textContent = '前回の続きから再開 (セーブデータなし)';
      }
    }
  },

  saveGameState(isAutoTrigger = false, triggerAgent = 'player') {
    if (typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive) return false;

    const isMatchSeries = (typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive);
    if (typeof gameEnded !== 'undefined' && gameEnded && !isMatchSeries) return false;

    const currentTurnCount = AIDataLogger ? AIDataLogger.currentTurnCount : 1;

    const cleanHands = {};
    PLAYERS.forEach(p => {
      cleanHands[p] = (hands[p] || []).map(c => this.sanitizeCardForSave(c)).filter(Boolean);
    });

    const cleanField = (fieldCards || []).map(c => this.sanitizeCardForSave(c)).filter(Boolean);
    const cleanPendingReceivedCards = (pendingReceivedCards || []).map(c => this.sanitizeCardForSave(c)).filter(Boolean);

    const cleanAssigned = {};
    PLAYERS.forEach(p => {
      const def = assignedCharacters[p];
      if (def) cleanAssigned[p] = { id: def.id, name: def.name, icon: def.icon };
    });

    let matchData = null;
    if (isMatchSeries) {
      matchData = {
        mode: MatchSeriesManager.mode,
        currentGame: MatchSeriesManager.currentGame,
        totalGames: MatchSeriesManager.totalGames,
        enableCardExchange: MatchSeriesManager.enableCardExchange,
        playerCharId: MatchSeriesManager.playerCharId,
        selectedOpponentIds: [...MatchSeriesManager.selectedOpponentIds],
        currentSeatRoster: [...MatchSeriesManager.currentSeatRoster],
        roster: [...MatchSeriesManager.roster],
        historyStats: MatchSeriesManager.historyStats,
        rankHistory: MatchSeriesManager.rankHistory || []
      };
    }

    const saveData = {
      version: APP_VERSION,
      timestamp: Date.now(),
      isAutoPlayMode: typeof isAutoPlayMode !== 'undefined' ? isAutoPlayMode : false,
      enableCardExchange: typeof enableCardExchange !== 'undefined' ? enableCardExchange : true,
      forbiddenFinishAlert: (typeof GAME_SETTINGS !== 'undefined' && GAME_SETTINGS.forbiddenFinishAlert !== undefined) ? GAME_SETTINGS.forbiddenFinishAlert : true,
      agent: triggerAgent,
      turnCount: currentTurnCount,
      currentSpeed: typeof currentSpeed !== 'undefined' ? currentSpeed : 1,
      hands: cleanHands,
      playerPassCounts: { ...playerPassCounts },
      hasPassedInRound: { ...hasPassedInRound },
      fieldCards: cleanField,
      pendingReceivedCards: cleanPendingReceivedCards,
      lastPlayedPlayer: lastPlayedPlayer,
      currentTurnIndex: currentTurnIndex,
      consecutivePasses: consecutivePasses,
      finishedPlayers: [...finishedPlayers],
      playerStatusMap: { ...playerStatusMap },
      previousRanks: { ...previousRanks },
      daifugoStreakCounts: { ...daifugoStreakCounts },
      isRevolution: !!isRevolution,
      isElevenBack: !!isElevenBack,
      isExchangePhase: !!isExchangePhase,
      isPreExchangePhase: !!isPreExchangePhase,
      requiredExchangeCount: requiredExchangeCount,
      assignedCharacters: cleanAssigned,
      gameEnded: !!gameEnded,
      isMatchSeries: isMatchSeries,
      matchSeriesData: matchData
    };

    try {
      const serialized = JSON.stringify(saveData);
      localStorage.setItem(this.SAVE_KEY, serialized);

      if (isAutoTrigger) {
        this.showAutoSaveNotification();
      }
      this.updateLoadButtonState();
      return true;
    } catch (e) {
      console.warn('⚠️ [Storage Retry] 容量確保を試みます:', e.message);
      try {
        localStorage.removeItem('royalManualStepsLogs_v2');
        localStorage.setItem(this.SAVE_KEY, JSON.stringify(saveData));
        this.updateLoadButtonState();
        return true;
      } catch (err2) {
        console.error('❌ [CRITICAL SAVE ERROR]', err2);
        return false;
      }
    }
  },

  hasSaveData() {
    try {
      return !!localStorage.getItem(this.SAVE_KEY);
    } catch {
      return false;
    }
  },

  getSaveDataSummary() {
    try {
      const raw = localStorage.getItem(this.SAVE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      const isMatch = !!data.isMatchSeries;
      const turn = data.turnCount || 1;
      const mData = data.matchSeriesData;
      return {
        isMatch: isMatch,
        mode: mData ? mData.mode : (data.isAutoPlayMode ? 'auto' : 'practice'),
        currentGame: mData ? mData.currentGame : 1,
        totalGames: mData ? mData.totalGames : 10,
        turn: turn
      };
    } catch {
      return null;
    }
  },

  clearSaveData() {
    localStorage.removeItem(this.SAVE_KEY);
    this.updateLoadButtonState();
  },

  loadGameState(isAutoResume = false) {
    try {
      const raw = localStorage.getItem(this.SAVE_KEY);
      if (!raw) {
        if (!isAutoResume) alert('セーブデータが見つかりません。');
        return false;
      }
      const data = JSON.parse(raw);

      if (typeof ScenarioManager !== 'undefined') {
        ScenarioManager.isActive = false;
        const sMap = document.getElementById('screen-map');
        const sAvatar = document.getElementById('screen-avatar-select');
        if (sMap) { sMap.classList.add('is-hidden'); sMap.classList.remove('active'); }
        if (sAvatar) { sAvatar.classList.add('is-hidden'); sAvatar.classList.remove('active'); }
      }

      GameTimer.clearAll();
      isProcessing = false;

      document.querySelectorAll('.card-play-anim').forEach(c => c.remove());
      const fCardsEl = document.getElementById('field-cards');
      if (fCardsEl) fCardsEl.classList.remove('clear-animation');

      const isMatch = !!data.isMatchSeries && !!data.matchSeriesData;
      const isSpectateSeries = isMatch && data.matchSeriesData.mode === 'auto';

      isAutoPlayMode = (data.isAutoPlayMode !== undefined) ? !!data.isAutoPlayMode : false;
      hasPlayerUsedAutoInMatch = isAutoPlayMode;
      enableCardExchange = (data.enableCardExchange !== undefined) ? !!data.enableCardExchange : true;

      if (isSpectateSeries) {
        isSpectatePaused = true;
      } else {
        isSpectatePaused = false;
      }

      if (data.forbiddenFinishAlert !== undefined && typeof GAME_SETTINGS !== 'undefined') {
        GAME_SETTINGS.forbiddenFinishAlert = !!data.forbiddenFinishAlert;
        const onBtn = document.getElementById('btn-forbidden-assist-on');
        const offBtn = document.getElementById('btn-forbidden-assist-off');
        if (onBtn && offBtn) {
          onBtn.classList.toggle('active', GAME_SETTINGS.forbiddenFinishAlert);
          offBtn.classList.toggle('active', !GAME_SETTINGS.forbiddenFinishAlert);
        }
      }

      if (!isAutoPlayMode && !isSpectateSeries) {
        currentSpeed = 1;
      } else {
        currentSpeed = data.currentSpeed || 1;
      }

      hands = { player: [], cpu1: [], cpu2: [], cpu3: [] };
      PLAYERS.forEach(p => {
        const rawHand = data.hands ? data.hands[p] : [];
        hands[p] = (rawHand || []).map(c => this.sanitizeCardForSave(c)).filter(Boolean);
      });

      fieldCards = (data.fieldCards || []).map(c => this.sanitizeCardForSave(c)).filter(Boolean);
      pendingReceivedCards = (data.pendingReceivedCards || []).map(c => this.sanitizeCardForSave(c)).filter(Boolean);

      playerPassCounts = data.playerPassCounts || { player: 0, cpu1: 0, cpu2: 0, cpu3: 0 };
      hasPassedInRound = data.hasPassedInRound || { player: false, cpu1: false, cpu2: false, cpu3: false };
      lastPlayedPlayer = data.lastPlayedPlayer || null;
      currentTurnIndex = Number(data.currentTurnIndex || 0);
      consecutivePasses = data.consecutivePasses || 0;
      finishedPlayers = data.finishedPlayers || [];
      playerStatusMap = data.playerStatusMap || {};
      previousRanks = data.previousRanks || {};
      daifugoStreakCounts = data.daifugoStreakCounts || { player: 0, cpu1: 0, cpu2: 0, cpu3: 0 };

      isRevolution = !!data.isRevolution;
      isElevenBack = !!data.isElevenBack;
      isExchangePhase = !!data.isExchangePhase;
      isPreExchangePhase = !!data.isPreExchangePhase;
      isExchangeTransitioning = false;
      requiredExchangeCount = data.requiredExchangeCount || 0;
      pendingForbiddenConfirmation = false;
      foulPlayers = {};

      playedCardsHistory = [];
      currentRoundCards = [];
      clearedCardsHistory = [];
      cpuCooldowns = { player: 0, cpu1: 0, cpu2: 0, cpu3: 0 };
      selectedIndices = [];
      gameEnded = !!data.gameEnded;

      assignedCharacters = {};
      PLAYERS.forEach(p => {
        const savedChar = data.assignedCharacters ? data.assignedCharacters[p] : null;
        if (savedChar && CHARACTER_DEFS[savedChar.id]) {
          assignedCharacters[p] = CHARACTER_DEFS[savedChar.id];
        } else {
          assignedCharacters[p] = CHARACTER_DEFS.KING;
        }
      });

      const pBadge = document.getElementById('practice-progress-badge');
      const pText = document.getElementById('practice-progress-text');
      const pIcon = document.getElementById('progress-mode-icon');
      const autoBtn = document.getElementById('auto-play-btn');

      if (isMatch && typeof MatchSeriesManager !== 'undefined') {
        MatchSeriesManager.isActive = true;
        MatchSeriesManager.mode = data.matchSeriesData.mode || (isAutoPlayMode ? 'auto' : 'practice');
        MatchSeriesManager.currentGame = data.matchSeriesData.currentGame;
        MatchSeriesManager.totalGames = data.matchSeriesData.totalGames;
        MatchSeriesManager.enableCardExchange = data.matchSeriesData.enableCardExchange;
        MatchSeriesManager.playerCharId = data.matchSeriesData.playerCharId;
        MatchSeriesManager.selectedOpponentIds = data.matchSeriesData.selectedOpponentIds || [];
        MatchSeriesManager.currentSeatRoster = data.matchSeriesData.currentSeatRoster || [];
        MatchSeriesManager.roster = data.matchSeriesData.roster || [];
        MatchSeriesManager.historyStats = data.matchSeriesData.historyStats || {};
        MatchSeriesManager.rankHistory = data.matchSeriesData.rankHistory || [];

        if (pBadge && pText) {
          pBadge.classList.remove('is-hidden');
          pBadge.classList.remove('mode-badge-practice', 'mode-badge-auto', 'mode-badge-scenario');
          pBadge.classList.add(MatchSeriesManager.mode === 'auto' ? 'mode-badge-auto' : 'mode-badge-practice');

          const modeLabel = MatchSeriesManager.mode === 'auto' ? '観戦モード' : '練習モード';
          if (pIcon) pIcon.textContent = MatchSeriesManager.mode === 'auto' ? '🤖' : '⚔️';
          pText.textContent = `第 ${MatchSeriesManager.currentGame} / ${MatchSeriesManager.totalGames} 試合（${modeLabel}）`;
        }
      } else {
        if (typeof MatchSeriesManager !== 'undefined') MatchSeriesManager.isActive = false;
        if (pBadge) pBadge.classList.add('is-hidden');
      }

      if (autoBtn) {
        if (isSpectateSeries) {
          autoBtn.textContent = isSpectatePaused ? '▶ 再開' : '⏸ 一時停止';
          autoBtn.classList.remove('btn-gold-active', 'active');
          autoBtn.classList.toggle('btn-paused', isSpectatePaused);
        } else {
          autoBtn.textContent = isAutoPlayMode ? '🤖 代行: ON' : '🤖 代行: OFF';
          autoBtn.classList.toggle('btn-gold-active', isAutoPlayMode);
          autoBtn.classList.remove('btn-paused');
        }
      }

      if (fieldCards.length > 0 && fieldCards.some(c => normalizeCardRank(c) === '8')) {
        fieldCards = [];
        consecutivePasses = 0;
      }

      const speedControls = document.getElementById('speed-controls');
      if (speedControls) {
        if (isSpectateSeries) {
          speedControls.classList.remove('is-hidden');
        } else {
          speedControls.classList.add('is-hidden');
        }
      }

      document.querySelectorAll('.btn-speed').forEach(b => {
        b.classList.toggle('active', b.getAttribute('data-speed') === String(currentSpeed));
      });

      updateCharacterUI();
      updateStatusUI();
      bgmMgr.setCharSelectPhase(false);
      bgmMgr.setBattleBaseSrc('bgm_normal.mp3');
      bgmMgr.update(isRevolution, isElevenBack);

      document.getElementById('char-select-overlay').classList.remove('active');

      isGameSessionActive = true;
      render(true);

      const resumeTurn = data.turnCount || 1;
      const msgBox = document.getElementById('message-text');
      if (msgBox) {
        if (isSpectateSeries) {
          msgBox.innerHTML = `● 観戦モードを一時停止状態で再開しました（第${resumeTurn}手）。『▶ 再開』を押すと進行します。`;
        } else {
          msgBox.innerHTML = `● 前回の対局（第${resumeTurn}手）から再開しました`;
        }
        msgBox.classList.add('message-resume-active');
        setTimeout(() => msgBox.classList.remove('message-resume-active'), 2505);
      }

      soundMgr.playWin();

      if (gameEnded && isMatch) {
        renderFinalRanking();
        const promptEl = document.getElementById('next-game-prompt-text');
        const nextMatchBtnText = document.getElementById('next-match-btn-text');
        if (promptEl) {
          const exStr = MatchSeriesManager.enableCardExchange ? '（座席継続・カード交換あり）' : '（席替えシャッフル・直接配札）';
          promptEl.textContent = `第 ${MatchSeriesManager.currentGame} / ${MatchSeriesManager.totalGames} 試合が終了しました${exStr}。`;
        }
        if (nextMatchBtnText) {
          nextMatchBtnText.innerHTML = MatchSeriesManager.enableCardExchange
            ? '次の試合へ (座席継続・カード交換へ)'
            : '次の試合へ (席替えランダム・直接配札)';
        }

        renderNextGameInterimDashboard();
        const nModal = document.getElementById('next-game-modal');
        if (nModal) nModal.classList.add('active');
      } else if (isPreExchangePhase) {
        if (isAutoPlayMode && !isSpectatePaused) {
          setMessage('🤖 カードが配られました。AI同士が階級カードを交換します...');
          proceedToExchange();
        } else {
          setMessage('カードが配られました。下の「カード交換へ」を押してください。');
        }
      } else if (isExchangePhase) {
        if (PLAYERS[Number(currentTurnIndex)] === 'player') {
          if (isAutoPlayMode) {
            setMessage('🤖 AIが交換カードを選定中...');
          } else {
            setMessage('【カード交換】手札から渡すカードを選んで交換決定を押してください。');
          }
        }
      } else {
        if (isSpectateSeries) {
          updateControlsOnly();
        } else {
          setMessage(PLAYERS[Number(currentTurnIndex)] === 'player' ? `${getPlayerDisplayName('player')}の順番です。出すカードを選んでください。` : `${getPlayerDisplayName(PLAYERS[Number(currentTurnIndex)])}の順番です。`);
          checkTurn();
        }
      }

      if (typeof isFullscreenToggling !== 'undefined') isFullscreenToggling = false;
      updateFullscreenButtonsUI();
      return true;
    } catch (e) {
      console.error('⚠️ [LOAD FAILED]', e);
      if (!isAutoResume) alert('セーブデータの読み込みに失敗しました。');
      return false;
    }
  }
};

/* ============================================================
 * 12. イベントリスナー初期化 ＆ アプリ起動
 * ============================================================ */
function initEvents() {
  if (window._hasInitEvents) return;
  window._hasInitEvents = true;

  const rulesPanel = document.getElementById('rules-panel');
  const ruleModal = document.getElementById('rule-modal');
  const charModal = document.getElementById('char-modal');
  const statsModal = document.getElementById('stats-modal');
  const evalModal = document.getElementById('eval-modal');
  const nextGameModal = document.getElementById('next-game-modal');
  const versionModal = document.getElementById('version-modal');
  const logViewerModal = document.getElementById('log-viewer-modal');
  const debugLogModal = document.getElementById('debug-log-modal');

  document.querySelectorAll('.btn-fullscreen-toggle, #fullscreen-btn, #char-select-fullscreen-btn, #btn-fullscreen-toggle, #btn-map-fullscreen-toggle, #practice-finish-fullscreen-btn, #next-game-fullscreen-btn, #stage-clear-fullscreen-btn').forEach(b => {
    b.onclick = (e) => {
      e.stopPropagation();
      toggleFullScreen();
    };
  });

  const playBtn = document.getElementById('play-btn');
  if (playBtn) {
    playBtn.onclick = (e) => {
      e.stopPropagation();
      playerPlayCard();
    };
  }

  const passBtn = document.getElementById('pass-btn');
  if (passBtn) {
    passBtn.onclick = (e) => {
      e.stopPropagation();
      playerPass();
    };
  }

  const goExBtn = document.getElementById('go-exchange-btn');
  if (goExBtn) goExBtn.onclick = proceedToExchange;
  const exBtn = document.getElementById('exchange-btn');
  if (exBtn) exBtn.onclick = confirmExchange;

  const aiOrbBtn = document.getElementById('ai-status-orb');
  const debugBtn = document.getElementById('debug-log-btn');
  if (aiOrbBtn) aiOrbBtn.onclick = openDebugLogModal;
  if (debugBtn) debugBtn.onclick = openDebugLogModal;

  const loadBtn = document.getElementById('btn-load-game');
  if (loadBtn) {
    loadBtn.onclick = () => {
      soundMgr.playSelect();
      SaveLoadManager.loadGameState();
    };
  }

  const startMatchBtn = document.getElementById('btn-start-configured-match');
  if (startMatchBtn) {
    startMatchBtn.onclick = () => {
      StartSetupManager.startConfiguredGame();
    };
  }

  const randomOppBtn = document.getElementById('btn-opponents-random');
  if (randomOppBtn) {
    randomOppBtn.onclick = () => {
      StartSetupManager.pickRandomOpponents();
    };
  }

  const replayBtnNormal = document.getElementById('btn-open-replay-normal');
  const replayBtnPractice = document.getElementById('btn-open-replay-practice');
  const replayBtnScenario = document.getElementById('btn-open-replay-scenario');
  if (replayBtnNormal && typeof ReplayManager !== 'undefined') {
    replayBtnNormal.innerHTML = '📜 直前対局のリプレイ ＆ 勝敗因分析を見る';
    replayBtnNormal.onclick = () => ReplayManager.openReplayModal();
  }
  if (replayBtnPractice && typeof ReplayManager !== 'undefined') {
    replayBtnPractice.innerHTML = '📜 対局リプレイ ＆ 勝敗因分析を見る';
    replayBtnPractice.onclick = () => ReplayManager.openReplayModal();
  }
  if (replayBtnScenario && typeof ReplayManager !== 'undefined') {
    replayBtnScenario.innerHTML = '📜 対局リプレイ ＆ 勝敗因分析を見る';
    replayBtnScenario.onclick = () => ReplayManager.openReplayModal();
  }

  const btnReplayPrevGame = document.getElementById('btn-replay-prev-game');
  const btnReplayNextGame = document.getElementById('btn-replay-next-game');
  if (btnReplayPrevGame && typeof ReplayManager !== 'undefined') {
    btnReplayPrevGame.onclick = () => {
      soundMgr.playSelect();
      ReplayManager.changeEpisode(ReplayManager.selectedEpisodeIndex - 1);
    };
  }
  if (btnReplayNextGame && typeof ReplayManager !== 'undefined') {
    btnReplayNextGame.onclick = () => {
      soundMgr.playSelect();
      ReplayManager.changeEpisode(ReplayManager.selectedEpisodeIndex + 1);
    };
  }

  const btnReplayClose = document.getElementById('modal-replay-close-btn');
  const btnReplayCloseX = document.getElementById('modal-replay-close-x');
  if (btnReplayClose && typeof ReplayManager !== 'undefined') btnReplayClose.onclick = () => ReplayManager.closeModal();
  if (btnReplayCloseX && typeof ReplayManager !== 'undefined') btnReplayCloseX.onclick = () => ReplayManager.closeModal();

  const btnReplayFirst = document.getElementById('btn-replay-first');
  const btnReplayPrev = document.getElementById('btn-replay-prev');
  const btnReplayPlay = document.getElementById('btn-replay-play');
  const btnReplayNext = document.getElementById('btn-replay-next');
  const btnReplayLast = document.getElementById('btn-replay-last');
  const btnReplayBranch = document.getElementById('btn-replay-branch');
  const seekSlider = document.getElementById('replay-seek-slider');

  if (btnReplayFirst && typeof ReplayManager !== 'undefined') btnReplayFirst.onclick = () => { soundMgr.playSelect(); ReplayManager.first(); };
  if (btnReplayPrev && typeof ReplayManager !== 'undefined') btnReplayPrev.onclick = () => { soundMgr.playSelect(); ReplayManager.prev(); };
  if (btnReplayPlay && typeof ReplayManager !== 'undefined') btnReplayPlay.onclick = () => { soundMgr.playSelect(); ReplayManager.toggleAutoPlay(); };
  if (btnReplayNext && typeof ReplayManager !== 'undefined') btnReplayNext.onclick = () => { soundMgr.playSelect(); ReplayManager.next(); };
  if (btnReplayLast && typeof ReplayManager !== 'undefined') btnReplayLast.onclick = () => { soundMgr.playSelect(); ReplayManager.last(); };
  if (btnReplayBranch && typeof ReplayManager !== 'undefined') {
    btnReplayBranch.onclick = () => ReplayManager.jumpToBranch();
    btnReplayBranch.innerHTML = '🎯 好手・反省手へ';
  }

  if (seekSlider && typeof ReplayManager !== 'undefined') {
    seekSlider.oninput = (e) => {
      const idx = parseInt(e.target.value, 10) - 1;
      if (idx >= 0 && idx < ReplayManager.currentSteps.length) {
        ReplayManager.currentIndex = idx;
        ReplayManager.renderCurrentStep();
      }
    };
  }

  const btnNextMatchProceed = document.getElementById('btn-next-match-proceed');
  if (btnNextMatchProceed) {
    btnNextMatchProceed.onclick = () => {
      soundMgr.playSelect();
      if (typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive) {
        ScenarioManager.proceedNextScenarioMatch();
      } else if (MatchSeriesManager && MatchSeriesManager.isActive) {
        MatchSeriesManager.nextMatch();
      } else {
        if (nextGameModal) nextGameModal.classList.remove('active');
        resetGame(false, enableCardExchange);
      }
    };
  }

  const practiceJsonlBtn = document.getElementById('btn-download-practice-jsonl');
  if (practiceJsonlBtn) practiceJsonlBtn.onclick = () => MatchSeriesManager.downloadLogs();

  const scenarioJsonlBtn = document.getElementById('btn-scenario-download-jsonl');
  if (scenarioJsonlBtn) {
    scenarioJsonlBtn.onclick = () => {
      if (typeof ScenarioManager !== 'undefined') ScenarioManager.downloadLogs();
    };
  }

  const copyPracticeBtn = document.getElementById('btn-copy-practice-summary');
  if (copyPracticeBtn) copyPracticeBtn.onclick = () => MatchSeriesManager.copyResultsSummary();

  const downloadPracticeCsvBtn = document.getElementById('btn-download-practice-csv');
  if (downloadPracticeCsvBtn) downloadPracticeCsvBtn.onclick = () => MatchSeriesManager.downloadResultsCsv();

  const practiceCloseBtn = document.getElementById('btn-practice-finish-close');
  if (practiceCloseBtn) practiceCloseBtn.onclick = () => MatchSeriesManager.closeAndEnd();

  if (debugLogModal) {
    const dbgClose = document.getElementById('modal-debug-log-close-btn');
    if (dbgClose) dbgClose.onclick = () => { soundMgr.playDeselect(); debugLogModal.classList.remove('active'); updateFullscreenButtonsUI(); };
    const dbgCloseX = document.getElementById('modal-debug-log-close-x');
    if (dbgCloseX) dbgCloseX.onclick = () => { soundMgr.playDeselect(); debugLogModal.classList.remove('active'); updateFullscreenButtonsUI(); };
    const dbgClear = document.getElementById('btn-clear-logs');
    if (dbgClear) dbgClear.onclick = () => { soundMgr.playSelect(); InAppLogger.clear(); };
    const dbgCopy = document.getElementById('btn-copy-logs');
    if (dbgCopy) dbgCopy.onclick = () => { soundMgr.playSelect(); InAppLogger.copyAll(); };
  }

  if (logViewerModal) {
    const lvClose = document.getElementById('modal-log-viewer-close-btn');
    if (lvClose) lvClose.onclick = () => { soundMgr.playDeselect(); logViewerModal.classList.remove('active'); updateFullscreenButtonsUI(); };
    const lvCloseX = document.getElementById('modal-log-viewer-close-x');
    if (lvCloseX) lvCloseX.onclick = () => { soundMgr.playDeselect(); logViewerModal.classList.remove('active'); updateFullscreenButtonsUI(); };
    const lvPrev = document.getElementById('btn-log-prev');
    if (lvPrev && typeof updateLogViewerUI === 'function') lvPrev.onclick = () => { soundMgr.playSelect(); currentViewerEpisodeIndex--; updateLogViewerUI(); };
    const lvNext = document.getElementById('btn-log-next');
    if (lvNext && typeof updateLogViewerUI === 'function') lvNext.onclick = () => { soundMgr.playSelect(); currentViewerEpisodeIndex++; updateLogViewerUI(); };
    const lvSelect = document.getElementById('log-game-select');
    if (lvSelect && typeof updateLogViewerUI === 'function') lvSelect.onchange = (e) => { soundMgr.playSelect(); currentViewerEpisodeIndex = parseInt(e.target.value); updateLogViewerUI(); };
  }

  const vClose = document.getElementById('modal-version-close-btn');
  if (vClose) vClose.onclick = () => { soundMgr.playDeselect(); if (versionModal) versionModal.classList.remove('active'); updateFullscreenButtonsUI(); };
  const vCloseX = document.getElementById('modal-version-close-x');
  if (vCloseX) vCloseX.onclick = () => { soundMgr.playDeselect(); if (versionModal) versionModal.classList.remove('active'); updateFullscreenButtonsUI(); };

  const ruleToggleBtn = document.getElementById('rule-toggle-btn');
  if (ruleToggleBtn) {
    ruleToggleBtn.onclick = () => {
      soundMgr.playSelect();
      if (ScenarioManager && ScenarioManager.isActive) {
        ScenarioManager.openRulesModal();
      } else {
        if (rulesPanel && rulesPanel.classList.contains('open')) {
          rulesPanel.classList.remove('open');
          if (ruleModal) ruleModal.classList.add('active');
        } else if (rulesPanel) {
          rulesPanel.classList.add('open');
        }
      }
      updateFullscreenButtonsUI();
    };
  }

  const toggleSound = () => {
    isSoundMuted = !isSoundMuted;
    const label = isSoundMuted ? '🔇 BGM OFF' : '🔊 BGM ON';
    document.querySelectorAll('#sound-toggle-btn, #char-select-sound-btn, #btn-sound-toggle, #btn-map-sound-toggle').forEach(b => {
      b.textContent = label;
    });
    bgmMgr.audioA.muted = isSoundMuted;
    bgmMgr.audioB.muted = isSoundMuted;

    if (typeof OpeningManager !== 'undefined' && OpeningManager.bgmAudio) {
      OpeningManager.bgmAudio.muted = isSoundMuted;
    }

    if (!isSoundMuted) {
      soundMgr.playSelect();
      if (typeof OpeningManager !== 'undefined' && OpeningManager.isOpen) {
        OpeningManager.startBgm();
      } else {
        const rev = typeof isRevolution !== 'undefined' ? isRevolution : false;
        const eb = typeof isElevenBack !== 'undefined' ? isElevenBack : false;
        bgmMgr.update(rev, eb);
      }
      soundMgr.init();
    } else {
      bgmMgr.audioA.pause();
      bgmMgr.audioB.pause();
      if (typeof OpeningManager !== 'undefined' && OpeningManager.bgmAudio) {
        OpeningManager.bgmAudio.pause();
      }
      if (soundMgr.ctx && soundMgr.ctx.state === 'running') soundMgr.ctx.suspend();
    }
  };

  document.querySelectorAll('#sound-toggle-btn, #char-select-sound-btn, #btn-sound-toggle, #btn-map-sound-toggle').forEach(b => {
    b.onclick = toggleSound;
  });

  const csCharBtn = document.getElementById('char-select-char-btn');
  const csRuleBtn = document.getElementById('char-select-rule-btn');
  if (csCharBtn) {
    csCharBtn.onclick = () => {
      soundMgr.playSelect();
      updateCharIntroVisibility();
      if (charModal) charModal.classList.add('active');
      updateFullscreenButtonsUI();
    };
  }
  if (csRuleBtn) {
    csRuleBtn.onclick = () => {
      soundMgr.playSelect();
      if (ruleModal) ruleModal.classList.add('active');
      updateFullscreenButtonsUI();
    };
  }

  const mCloseBtn = document.getElementById('modal-close-btn');
  if (mCloseBtn) mCloseBtn.onclick = () => { soundMgr.playDeselect(); if (ruleModal) ruleModal.classList.remove('active'); updateFullscreenButtonsUI(); };
  const mCloseX = document.getElementById('modal-close-x');
  if (mCloseX) mCloseX.onclick = () => { soundMgr.playDeselect(); if (ruleModal) ruleModal.classList.remove('active'); updateFullscreenButtonsUI(); };

  const charHelpBtn = document.getElementById('char-help-btn');
  if (charHelpBtn) {
    charHelpBtn.onclick = () => {
      soundMgr.playSelect();
      if (ScenarioManager && ScenarioManager.isActive) {
        ScenarioManager.openCharsModal();
      } else {
        updateCharIntroVisibility();
        if (charModal) charModal.classList.add('active');
      }
      updateFullscreenButtonsUI();
    };
  }
  const mCharCloseBtn = document.getElementById('modal-char-close-btn');
  if (mCharCloseBtn) mCharCloseBtn.onclick = () => { soundMgr.playDeselect(); if (charModal) charModal.classList.remove('active'); updateFullscreenButtonsUI(); };
  const mCharCloseX = document.getElementById('modal-char-close-x');
  if (mCharCloseX) mCharCloseX.onclick = () => { soundMgr.playDeselect(); if (charModal) charModal.classList.remove('active'); updateFullscreenButtonsUI(); };

  const evalMeterBtn = document.getElementById('eval-meter-btn');
  if (evalMeterBtn) evalMeterBtn.onclick = () => { soundMgr.playSelect(); showEvalModal(); };
  const mEvalCloseBtn = document.getElementById('modal-eval-close-btn');
  if (mEvalCloseBtn) mEvalCloseBtn.onclick = () => { soundMgr.playDeselect(); if (evalModal) evalModal.classList.remove('active'); updateFullscreenButtonsUI(); };
  const mEvalCloseX = document.getElementById('modal-eval-close-x');
  if (mEvalCloseX) mEvalCloseX.onclick = () => { soundMgr.playDeselect(); if (evalModal) evalModal.classList.remove('active'); updateFullscreenButtonsUI(); };

  const statsBtn = document.getElementById('stats-btn');
  if (statsBtn) {
    statsBtn.onclick = () => {
      soundMgr.playSelect();
      currentStatsTab = 'my';
      document.querySelectorAll('.modal-tab-btn').forEach(b => b.classList.remove('active'));
      const targetTabBtn = document.getElementById('tab-my-stats-btn');
      if (targetTabBtn) targetTabBtn.classList.add('active');

      renderRankingModalContent();
      if (statsModal) statsModal.classList.add('active');
      updateFullscreenButtonsUI();
    };
  }

  const mStatsCloseBtn = document.getElementById('modal-stats-close-btn');
  if (mStatsCloseBtn) mStatsCloseBtn.onclick = () => { soundMgr.playDeselect(); if (statsModal) statsModal.classList.remove('active'); updateFullscreenButtonsUI(); };
  const mStatsCloseX = document.getElementById('modal-stats-close-x');
  if (mStatsCloseX) mStatsCloseX.onclick = () => { soundMgr.playDeselect(); if (statsModal) statsModal.classList.remove('active'); updateFullscreenButtonsUI(); };

  const tabMyStatsBtn = document.getElementById('tab-my-stats-btn');
  if (tabMyStatsBtn) {
    tabMyStatsBtn.onclick = () => {
      soundMgr.playSelect();
      currentStatsTab = 'my';
      document.querySelectorAll('.modal-tab-btn').forEach(b => b.classList.remove('active'));
      tabMyStatsBtn.classList.add('active');
      renderRankingModalContent();
    };
  }

  const tabAllRankingBtn = document.getElementById('tab-all-ranking-btn');
  if (tabAllRankingBtn) {
    tabAllRankingBtn.onclick = () => {
      soundMgr.playSelect();
      currentStatsTab = 'all';
      document.querySelectorAll('.modal-tab-btn').forEach(b => b.classList.remove('active'));
      tabAllRankingBtn.classList.add('active');
      renderRankingModalContent();
    };
  }

  const mStatsClearBtn = document.getElementById('modal-stats-clear-btn');
  if (mStatsClearBtn) {
    mStatsClearBtn.onclick = () => {
      if (currentStatsTab === 'my') {
        if (confirm('あなたの通算対戦成績を初期化しますか？\n（※宮廷総合格付けランキングは保持されます）')) {
          soundMgr.playSelect();
          GameStorage.clearPlayerOnly();
          renderRankingModalContent();
        }
      } else if (currentStatsTab === 'all') {
        if (confirm('宮廷総合格付け（全キャラクターの通算対戦記録）を初期化しますか？\n（※あなたの個人戦績は保持されます）')) {
          soundMgr.playSelect();
          GameStorage.clearRankingOnly();
          renderRankingModalContent();
        }
      }
    };
  }

  const btnExportAll = document.getElementById('btn-export-all-data');
  if (btnExportAll) {
    btnExportAll.onclick = () => DataBackupManager.exportAllData();
  }

  const btnImportAll = document.getElementById('btn-import-all-data');
  const fileImportAll = document.getElementById('file-import-all-data');
  if (btnImportAll && fileImportAll) {
    btnImportAll.onclick = () => {
      soundMgr.playSelect();
      fileImportAll.value = '';
      fileImportAll.click();
    };
    fileImportAll.onchange = (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) DataBackupManager.importAllData(file);
    };
  }

  document.querySelectorAll('.btn-speed').forEach(btn => {
    btn.addEventListener('click', function(e) {
      e.stopPropagation();
      soundMgr.playSelect();
      document.querySelectorAll('.btn-speed').forEach(b => b.classList.remove('active'));
      this.classList.add('active');
      const spd = parseInt(this.getAttribute('data-speed'), 10);
      currentSpeed = !isNaN(spd) ? spd : 1;
    });
  });

  const autoPlayBtn = document.getElementById('auto-play-btn');
  if (autoPlayBtn) {
    autoPlayBtn.onclick = () => {
      soundMgr.playSelect();

      const isScenario = (typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive);
      if (isScenario) return;

      const isSpectate = (typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive && MatchSeriesManager.mode === 'auto');

      if (isSpectate) {
        isSpectatePaused = !isSpectatePaused;
        updateControlsOnly();

        if (isSpectatePaused) {
          setMessage('⏸ 観戦を一時停止しました。「▶ 再開」を押すと対局を再開します。');
        } else {
          setMessage('▶ 観戦を再開しました。');
          lastTurnActivityTimestamp = Date.now();
          if (isGameSessionActive) {
            checkTurn();
          }
        }
        return;
      }

      isAutoPlayMode = !isAutoPlayMode;
      if (isAutoPlayMode) {
        hasPlayerUsedAutoInMatch = true;
        triggerAutoPlayReaction();
      }

      if (!isAutoPlayMode) {
        currentSpeed = 1;
        document.querySelectorAll('.btn-speed').forEach(b => b.classList.toggle('active', b.getAttribute('data-speed') === '1'));
        isProcessing = false;
        AIStatusUI.clearBrainDot('player');
      }

      updateCharacterUI();
      updateControlsOnly();

      if (isAutoPlayMode) {
        if (isPreExchangePhase) {
          proceedToExchange();
        } else if (isExchangePhase && PLAYERS[Number(currentTurnIndex)] === 'player') {
          if (previousRanks.player === '大富豪') autoSelectExchangeCards('player', 2);
          else if (previousRanks.player === '富豪') autoSelectExchangeCards('player', 1);
        } else if (PLAYERS[Number(currentTurnIndex)] === 'player' && isGameSessionActive && !gameEnded && !isExchangeTransitioning) {
          isProcessing = false;
          lastTurnActivityTimestamp = Date.now();
          render(false);
          checkTurn();
        }
      } else {
        if (PLAYERS[Number(currentTurnIndex)] === 'player' && isGameSessionActive && !gameEnded && !isExchangeTransitioning) {
          isProcessing = false;
          AIStatusUI.clearBrainDot('player');
          render(false);
        }
      }
    };
  }

  const menuBtn = document.getElementById('menu-btn');
  if (menuBtn) {
    menuBtn.onclick = () => {
      if (typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive && !gameEnded) {
        soundMgr.playDeselect();
        const ok = confirm('対局を中断してマップ画面へ戻りますか？\n（※現在の試合の進行状況は破棄されます）');
        if (!ok) return;
      }

      soundMgr.playSelect();

      try {
        if (typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive) {
          SaveLoadManager.saveGameState(true, 'player');
        } else if (!ScenarioManager || !ScenarioManager.isActive) {
          SaveLoadManager.clearSaveData();
        }
      } catch (err) {
        console.warn('⚠️ [MENU SAVE SAFEGUARD] タイトル復帰前セーブ例外（脱出を最優先）:', err);
      } finally {
        terminateCurrentSession(false);

        if (typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive) {
          ScenarioManager.isActive = false;
          ScenarioManager.data.currentMatchIndex = 1;
          ScenarioManager.data.stageMatchStats = {};
          if (typeof pendingReceivedCards !== 'undefined') pendingReceivedCards = [];
          previousRanks = {};
          ScenarioManager.save();
          bgmMgr.setBattleBaseSrc('bgm_normal.mp3');
          ScenarioManager.openMapScreen();
          return;
        }

        if (typeof MatchSeriesManager !== 'undefined') {
          MatchSeriesManager.isActive = false;
        }

        const pBadge = document.getElementById('practice-progress-badge');
        if (pBadge) pBadge.classList.add('is-hidden');

        previousRanks = {};
        daifugoStreakCounts = { player: 0, cpu1: 0, cpu2: 0, cpu3: 0 };
        bgmMgr.setBattleBaseSrc('bgm_normal.mp3');
        bgmMgr.setCharSelectPhase(true);
        SaveLoadManager.updateLoadButtonState();
        StartSetupManager.renderPlayerCharGrid();
        StartSetupManager.renderOpponentsGrid();
        document.getElementById('char-select-overlay').classList.add('active');

        if (typeof isFullscreenToggling !== 'undefined') isFullscreenToggling = false;
        updateFullscreenButtonsUI();
      }
    };
  }

  const btnAvatarDecide = document.getElementById('btn-avatar-decide');
  if (btnAvatarDecide) {
    btnAvatarDecide.onclick = () => {
      if (!ScenarioManager.data.avatarId) return;
      soundMgr.playWin();
      ScenarioManager.save();
      ScenarioManager.openMapScreen();
    };
  }

  document.querySelectorAll('.avatar-card-large').forEach(card => {
    card.onclick = () => {
      soundMgr.playSelect();
      document.querySelectorAll('.avatar-card-large').forEach(c => c.classList.remove('is-selected'));
      card.classList.add('is-selected');
      const avId = card.getAttribute('data-avatar-id');
      ScenarioManager.data.avatarId = avId;
      const dBtn = document.getElementById('btn-avatar-decide');
      if (dBtn) dBtn.disabled = false;
    };
  });

  document.querySelectorAll('.btn-scenario-game-count').forEach(btn => {
    btn.onclick = () => {
      soundMgr.playSelect();
      document.querySelectorAll('.btn-scenario-game-count').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const count = parseInt(btn.getAttribute('data-games'), 10) || 5;
      ScenarioManager.data.matchesPerStage = count;
      ScenarioManager.save();
      const hintEl = document.getElementById('scenario-games-hint');
      if (hintEl) hintEl.textContent = `（現在: ${count}試合勝負）`;
    };
  });

  const yScenarioExBtn = document.getElementById('btn-scenario-exchange-yes');
  const nScenarioExBtn = document.getElementById('btn-scenario-exchange-no');
  const scenarioExHint = document.getElementById('scenario-exchange-hint');
  if (yScenarioExBtn && nScenarioExBtn) {
    yScenarioExBtn.onclick = () => {
      soundMgr.playSelect();
      ScenarioManager.data.enableCardExchange = true;
      ScenarioManager.save();
      yScenarioExBtn.classList.add('active');
      nScenarioExBtn.classList.remove('active');
      if (scenarioExHint) scenarioExHint.textContent = '（現在: 交換あり・座席継続）';
    };
    nScenarioExBtn.onclick = () => {
      soundMgr.playSelect();
      ScenarioManager.data.enableCardExchange = false;
      ScenarioManager.save();
      nScenarioExBtn.classList.add('active');
      yScenarioExBtn.classList.remove('active');
      if (scenarioExHint) scenarioExHint.textContent = '（現在: 交換なし・毎回席替え）';
    };
  }

  const btnScenarioReset = document.getElementById('btn-scenario-reset');
  if (btnScenarioReset) {
    btnScenarioReset.onclick = () => {
      if (confirm('マイキャラを選び直して最初からやり直しますか？\n（シナリオの進行状況がリセットされますが、一度解放したキャラクターは保持されます）')) {
        terminateCurrentSession(false);
        ScenarioManager.reset();
      }
    };
  }

  const btnAvatarBackTitle = document.getElementById('btn-avatar-back-title');
  if (btnAvatarBackTitle) {
    btnAvatarBackTitle.onclick = () => {
      soundMgr.playSelect();
      terminateCurrentSession(false);
      if (typeof ScenarioManager !== 'undefined') ScenarioManager.isActive = false;
      const sAvatar = document.getElementById('screen-avatar-select');
      if (sAvatar) {
        sAvatar.classList.add('is-hidden');
        sAvatar.classList.remove('active');
      }
      previousRanks = {};
      daifugoStreakCounts = { player: 0, cpu1: 0, cpu2: 0, cpu3: 0 };
      StartSetupManager.renderPlayerCharGrid();
      StartSetupManager.renderOpponentsGrid();
      document.getElementById('char-select-overlay').classList.add('active');
      bgmMgr.setBattleBaseSrc('bgm_normal.mp3');
      bgmMgr.setCharSelectPhase(true);
      if (typeof isFullscreenToggling !== 'undefined') isFullscreenToggling = false;
      updateFullscreenButtonsUI();
    };
  }

  const btnScenarioBackTitle = document.getElementById('btn-scenario-back-title');
  if (btnScenarioBackTitle) {
    btnScenarioBackTitle.onclick = () => {
      soundMgr.playSelect();
      terminateCurrentSession(false);
      if (typeof ScenarioManager !== 'undefined') ScenarioManager.isActive = false;
      const sMap = document.getElementById('screen-map');
      if (sMap) { sMap.classList.add('is-hidden'); sMap.classList.remove('active'); }
      previousRanks = {};
      daifugoStreakCounts = { player: 0, cpu1: 0, cpu2: 0, cpu3: 0 };
      StartSetupManager.renderPlayerCharGrid();
      StartSetupManager.renderOpponentsGrid();
      document.getElementById('char-select-overlay').classList.add('active');
      bgmMgr.setBattleBaseSrc('bgm_normal.mp3');
      bgmMgr.setCharSelectPhase(true);
      if (typeof isFullscreenToggling !== 'undefined') isFullscreenToggling = false;
      updateFullscreenButtonsUI();
    };
  }

  const btnLaunchBattle = document.getElementById('btn-launch-battle');
  if (btnLaunchBattle) {
    btnLaunchBattle.onclick = () => {
      ScenarioManager.launchScenarioBattle();
    };
  }

  const btnScenarioProceedNext = document.getElementById('btn-scenario-proceed-next-game');
  if (btnScenarioProceedNext) {
    btnScenarioProceedNext.onclick = () => {
      soundMgr.playSelect();
      ScenarioManager.proceedNextScenarioMatch();
    };
  }

  const btnRestartScenario = document.getElementById('btn-restart-scenario');
  if (btnRestartScenario) {
    btnRestartScenario.onclick = () => {
      if (confirm('シナリオを最初からやり直しますか？\n（ステージ進行状況がリセットされますが、一度解放したキャラクターは保持されます）')) {
        const clearModal = document.getElementById('modal-stage-clear');
        if (clearModal) clearModal.classList.remove('active');
        terminateCurrentSession(false);
        ScenarioManager.reset();
      }
    };
  }

  const btnCharHelp2 = document.getElementById('btn-char-help');
  const btnMapCharHelp = document.getElementById('btn-map-char-help');
  const btnRuleHelp2 = document.getElementById('btn-rule-help');
  const btnMapRuleHelp = document.getElementById('btn-map-rule-help');

  if (btnCharHelp2) btnCharHelp2.onclick = () => ScenarioManager.openCharsModal();
  if (btnMapCharHelp) btnMapCharHelp.onclick = () => ScenarioManager.openCharsModal();
  if (btnRuleHelp2) btnRuleHelp2.onclick = () => ScenarioManager.openRulesModal();
  if (btnMapRuleHelp) btnMapRuleHelp.onclick = () => ScenarioManager.openRulesModal();

  const mScenarioCharsCloseX = document.getElementById('modal-scenario-chars-close-x');
  const btnScenarioCharsClose = document.getElementById('btn-scenario-chars-close');
  if (mScenarioCharsCloseX) mScenarioCharsCloseX.onclick = () => { soundMgr.playDeselect(); const m = document.getElementById('modal-scenario-chars'); if (m) m.classList.remove('active'); updateFullscreenButtonsUI(); };
  if (btnScenarioCharsClose) btnScenarioCharsClose.onclick = () => { soundMgr.playDeselect(); const m = document.getElementById('modal-scenario-chars'); if (m) m.classList.remove('active'); updateFullscreenButtonsUI(); };

  const mScenarioRulesCloseX = document.getElementById('modal-scenario-rules-close-x');
  const btnScenarioRulesClose = document.getElementById('btn-scenario-rules-close');
  if (mScenarioRulesCloseX) mScenarioRulesCloseX.onclick = () => { soundMgr.playDeselect(); const m = document.getElementById('modal-scenario-rules'); if (m) m.classList.remove('active'); updateFullscreenButtonsUI(); };
  if (btnScenarioRulesClose) btnScenarioRulesClose.onclick = () => { soundMgr.playDeselect(); const m = document.getElementById('modal-scenario-rules'); if (m) m.classList.remove('active'); updateFullscreenButtonsUI(); };

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      updateHandOverlap();
      updateFieldOverlap();
      ['cpu1', 'cpu2', 'cpu3'].forEach(c => renderCpuStack(c, hands[c].length));

      const nextGameModal = document.getElementById('next-game-modal');
      if (nextGameModal && nextGameModal.classList.contains('active')) {
        renderNextGameInterimDashboard();
      }

      const finishModal = document.getElementById('practice-finish-modal');
      if (finishModal && finishModal.classList.contains('active') && typeof renderSharedRankChart === 'function') {
        renderSharedRankChart(
          document.getElementById('practice-finish-chart'),
          document.getElementById('practice-finish-chart-legend'),
          MatchSeriesManager.rankHistory,
          MatchSeriesManager.totalGames,
          MatchSeriesManager.playerCharId,
          MatchSeriesManager.selectedOpponentIds,
          false
        );
      }
      if (typeof isFullscreenToggling !== 'undefined') isFullscreenToggling = false;
      updateFullscreenButtonsUI();
    }, 100);
  });
}

function initRuleTexts() {
  const rPass = document.getElementById('rule-list-pass');
  if (rPass) rPass.textContent = 'パス制限なし';
  const exRuleEl = document.getElementById('rule-list-exchange');
  if (exRuleEl) {
    exRuleEl.textContent = enableCardExchange ? 'カード交換: あり (座席継続)' : 'カード交換: なし (毎回席替え)';
  }
}

function startApp() {
  try {
    document.querySelectorAll('#char-modal img[data-char-img]').forEach(img => {
      img.src = CHAR_IMAGES[img.getAttribute('data-char-img')] || 'fugo-絵柄/king.png';
      img.onerror = () => { img.src = 'fugo-絵柄/king.png'; };
    });
    initRuleTexts();
    ScenarioManager.init();
    GameStorage.syncWithScenarioProgress(ScenarioManager.data);
    StartSetupManager.init();
    initEvents();
    SaveLoadManager.updateLoadButtonState();
    AIStatusUI.pingServer();

    if (typeof OpeningManager !== 'undefined') {
      OpeningManager.initOpening();
      if (!OpeningManager.isOpen) {
        bgmMgr.setCharSelectPhase(true);
      }
    } else {
      bgmMgr.setCharSelectPhase(true);
    }

    const badgeIds = [
      'version-badge',
      'char-select-version-badge',
      'scenario-version-badge-select',
      'scenario-version-badge-map',
      'adv-version-badge'
    ];

    badgeIds.forEach(id => {
      const el = document.getElementById(id);
      if (el && typeof APP_VERSION !== 'undefined') {
        el.textContent = `👑 Ver. ${APP_VERSION.replace('v', '')}`;
        el.onclick = () => {
          soundMgr.playSelect();
          renderVersionHistoryModal();
          const vModal = document.getElementById('version-modal');
          if (vModal) vModal.classList.add('active');
          updateFullscreenButtonsUI();
        };
      }
    });

    if (typeof isFullscreenToggling !== 'undefined') isFullscreenToggling = false;
    updateFullscreenButtonsUI();
    console.log(`[SYSTEM] アプリ初期化完了（${APP_VERSION} モジュール分割・完全整合版）`);
  } catch (err) {
    console.error('[CRITICAL] 起動初期化エラー:', err);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startApp);
} else {
  startApp();
}
