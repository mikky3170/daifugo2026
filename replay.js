/* ====================================================================
 * ROYAL DAIFUGO - replay.js
 * [Version: v4.1.9 - 観戦モード時（あなた）完全除去・戦況鑑定最適化版]
 * ※ファイル先頭（1行目）から末尾まで完全全文出力
 * ==================================================================== */

/* ============================================================
 * 1. 共通 順位推移Canvasチャート描画エンジン
 * ============================================================ */
function renderSharedRankChart(canvas, legendEl, rankHistory, totalGames, playerCharId, opponentIds, isScenario = false) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const w = rect.width || 600;
  const h = rect.height || 145;

  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  const padLeft = 44;
  const padRight = 20;
  const padTop = 18;
  const padBottom = 22;

  const chartW = w - padLeft - padRight;
  const chartH = h - padTop - padBottom;

  const rankY = {
    1: padTop,
    2: padTop + chartH * (1 / 3),
    3: padTop + chartH * (2 / 3),
    4: padTop + chartH
  };

  const rankLabels = { 1: '1位', 2: '2位', 3: '3位', 4: '4位' };

  [1, 2, 3, 4].forEach(r => {
    const y = rankY[r];
    ctx.beginPath();
    ctx.setLineDash(r === 1 ? [] : [3, 3]);
    ctx.strokeStyle = r === 1 ? 'rgba(255, 215, 0, 0.45)' : 'rgba(212, 175, 55, 0.18)';
    ctx.lineWidth = 1;
    ctx.moveTo(padLeft, y);
    ctx.lineTo(padLeft + chartW, y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = r === 1 ? '#ffd700' : '#8c9ba5';
    ctx.font = r === 1 ? 'bold 9px "Cinzel", "Noto Serif JP", serif' : '8.5px "Cinzel", "Noto Serif JP", serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(rankLabels[r], padLeft - 6, y);
  });

  const gamesCount = Math.max(1, rankHistory.length);
  const maxAxisGames = Math.max(gamesCount, Math.min(totalGames, 20));

  const getX = (gIdx) => {
    if (maxAxisGames <= 1) return padLeft + chartW / 2;
    return padLeft + ((gIdx - 1) / (maxAxisGames - 1)) * chartW;
  };

  const stepGame = maxAxisGames <= 10 ? 1 : 5;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#64748b';
  ctx.font = '8.5px "JetBrains Mono", monospace';

  for (let g = 1; g <= maxAxisGames; g++) {
    if (g === 1 || g === maxAxisGames || g % stepGame === 0) {
      const x = getX(g);
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.setLineDash([2, 4]);
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + chartH);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillText(`${g}戦`, x, padTop + chartH + 5);
    }
  }

  if (rankHistory.length === 0) return;

  const rosterKeys = [playerCharId, ...opponentIds];
  const colorPalette = ['#4caf50', '#00e5ff', '#ff4081', '#f59e0b'];
  const rosterColorMap = {};
  rosterColorMap[playerCharId] = '#ffd700';
  opponentIds.forEach((id, idx) => {
    rosterColorMap[id] = colorPalette[idx % colorPalette.length];
  });

  if (legendEl) {
    let lhtml = '';
    rosterKeys.forEach(cid => {
      const isPlayer = (cid === playerCharId);
      const def = isPlayer
        ? (isScenario && typeof ScenarioManager !== 'undefined' ? ScenarioManager.getCurrentAvatar() : CHARACTER_DEFS[cid])
        : CHARACTER_DEFS[cid];
      const name = isPlayer ? (typeof getPlayerDisplayName === 'function' ? getPlayerDisplayName('player') : 'あなた') : (def?.name || cid);
      const icon = isPlayer ? (isScenario && typeof ScenarioManager !== 'undefined' ? (ScenarioManager.getCurrentAvatar()?.icon || '👤') : '👤') : (def?.icon || '⚔️');
      const color = rosterColorMap[cid] || '#d4af37';
      lhtml += `
        <div class="practice-chart-legend-item">
          <span class="practice-chart-legend-dot" style="background: ${color}; color: ${color};"></span>
          <span>${icon} ${name}</span>
        </div>
      `;
    });
    legendEl.innerHTML = lhtml;
  }

  rosterKeys.forEach(cid => {
    const isPlayer = (cid === playerCharId);
    const color = rosterColorMap[cid] || '#d4af37';
    const points = [];

    rankHistory.forEach(h => {
      const r = h.ranks[cid] || 4;
      points.push({ x: getX(h.gameIndex), y: rankY[r] });
    });

    if (points.length === 0) return;

    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = isPlayer ? 2.8 : 1.6;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    if (isPlayer) {
      ctx.shadowColor = 'rgba(255, 215, 0, 0.7)';
      ctx.shadowBlur = 6;
    } else {
      ctx.shadowBlur = 0;
    }

    points.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.stroke();
    ctx.shadowBlur = 0;

    points.forEach(pt => {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isPlayer ? 4 : 2.5, 0, Math.PI * 2);
      ctx.fillStyle = isPlayer ? '#ffffff' : color;
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = isPlayer ? '#ffd700' : '#0a101a';
      ctx.stroke();
    });
  });
}

/* ============================================================
 * 2. 対局リプレイ ＆ 勝敗因分析マネージャー (ReplayManager)
 * ============================================================ */
const ReplayManager = {
  currentEpisodes: [],
  selectedEpisodeIndex: 0,
  currentSteps: [],
  currentIndex: 0,
  branchIndices: [],
  playerFinalRank: 4,
  handPotential: 'EVEN',
  handPotentialDesc: '',
  matchDiagnosis: null,
  macroWarChronicle: null,
  seriesMacroSummary: '',
  fullHandsSnapshot: [],
  allowSeriesOverview: false,
  autoPlayTimer: null,
  isPlaying: false,
  previousModalId: null,

  openReplayModal() {
    try {
      if (typeof soundMgr !== 'undefined') soundMgr.playSelect();

      this.previousModalId = null;
      ['practice-finish-modal', 'modal-stage-clear', 'next-game-modal', 'modal-scenario-next-match'].forEach(id => {
        const m = document.getElementById(id);
        if (m && m.classList.contains('active')) {
          this.previousModalId = id;
          m.classList.remove('active');
        }
      });

      const allEpisodes = (typeof AIDataLogger !== 'undefined' && AIDataLogger.episodeLogs) ? AIDataLogger.episodeLogs : [];
      if (allEpisodes.length === 0) {
        alert('対戦データがまだありません。対局終了後にご利用いただけます。');
        this.restorePreviousModal();
        return;
      }

      this.setupAvailableEpisodes();

      if (this.currentEpisodes.length === 0) {
        alert('手番ステップの記録がありません。');
        this.restorePreviousModal();
        return;
      }

      const isFinishTrigger = (this.previousModalId === 'practice-finish-modal' || this.previousModalId === 'modal-stage-clear');
      this.allowSeriesOverview = (isFinishTrigger && this.currentEpisodes.length >= 2);

      if (this.allowSeriesOverview) {
        this.generateSeriesMacroWarChronicle();
        this.selectedEpisodeIndex = -1;
      } else {
        this.selectedEpisodeIndex = this.currentEpisodes.length - 1;
      }

      const titleEl = document.getElementById('replay-modal-title');
      if (titleEl) {
        titleEl.textContent = '📜 対局リプレイ ＆ 勝敗因分析（振り返り）';
      }

      this.renderGameSelectorUI();
      this.loadSelectedEpisode();

      const replayModal = document.getElementById('replay-modal');
      if (replayModal) {
        replayModal.classList.add('active');
      }
      if (typeof updateFullscreenButtonsUI === 'function') {
        updateFullscreenButtonsUI();
      }
    } catch (err) {
      console.error('[Replay Error]', err);
      alert('対戦データの展開中にエラーが発生しました: ' + err.message);
      this.restorePreviousModal();
    }
  },

  setupAvailableEpisodes() {
    const all = (typeof AIDataLogger !== 'undefined' && AIDataLogger.episodeLogs) ? AIDataLogger.episodeLogs : [];
    const isScenario = (typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive);
    const isMatchSeries = (typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive);

    if (isScenario) {
      const matchCount = ScenarioManager.data.matchesPerStage || ScenarioManager.data.currentMatchIndex || 1;
      const targetCount = Math.min(all.length, matchCount);
      this.currentEpisodes = all.slice(all.length - targetCount);
    } else if (isMatchSeries) {
      const currentMatch = MatchSeriesManager.currentGame || 1;
      const targetCount = Math.min(all.length, currentMatch);
      this.currentEpisodes = all.slice(all.length - targetCount);
    } else {
      this.currentEpisodes = [...all];
    }
  },

  renderGameSelectorUI() {
    const container = document.querySelector('.replay-game-nav-col');
    const prevBtn = document.getElementById('btn-replay-prev-game');
    const nextBtn = document.getElementById('btn-replay-next-game');
    if (!container) return;

    const nativeSelect = document.getElementById('replay-game-select');
    if (nativeSelect) nativeSelect.classList.add('is-hidden-native');

    let customWrap = container.querySelector('.custom-replay-dropdown');
    if (!customWrap) {
      customWrap = document.createElement('div');
      customWrap.className = 'custom-replay-dropdown';
      if (nativeSelect && nativeSelect.nextSibling) {
        container.insertBefore(customWrap, nativeSelect.nextSibling);
      } else {
        container.appendChild(customWrap);
      }
    }

    const isSpectate = (typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive && MatchSeriesManager.mode === 'auto');
    const isScenario = (typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive);
    const pAvatar = isScenario ? ScenarioManager.getCurrentAvatar() : null;
    
    // 観戦モード時はキャラ名のみ表示（あなた を付与しない）
    let actorPrefix = 'あなた';
    if (isSpectate) {
      const pDef = assignedCharacters.player;
      actorPrefix = pDef ? pDef.name : '席1';
    } else if (pAvatar) {
      actorPrefix = pAvatar.shortName;
    }

    const optionsData = [];

    if (this.allowSeriesOverview) {
      optionsData.push({
        val: -1,
        label: `👑【全 ${this.currentEpisodes.length} 試合の通算総括戦記（シリーズ総決算）】`
      });
    }

    this.currentEpisodes.forEach((ep, idx) => {
      const winnerSeat = ep.seats ? ep.seats.find(s => s.finalRank === 1) : null;
      const winnerName = winnerSeat ? winnerSeat.charName : '未確定';
      const seat1 = ep.seats ? ep.seats.find(s => s.seat === 1) : null;
      const seat1Title = seat1 ? seat1.rankTitle : '';
      const label = `第 ${idx + 1} 試合 / 全${this.currentEpisodes.length}試合 (${winnerName}大富豪 / ${actorPrefix}:${seat1Title})`;
      optionsData.push({ val: idx, label: label });
    });

    const currentItem = optionsData.find(o => o.val === this.selectedEpisodeIndex) || optionsData[0];
    const triggerLabel = currentItem ? currentItem.label : '試合を選択';

    let menuItemsHtml = '';
    optionsData.forEach(item => {
      const isSelected = (item.val === this.selectedEpisodeIndex);
      menuItemsHtml += `
        <div class="custom-dropdown-item${isSelected ? ' is-selected' : ''}" data-val="${item.val}">
          ${item.label}
        </div>
      `;
    });

    customWrap.innerHTML = `
      <div class="custom-dropdown-trigger" id="custom-replay-dropdown-trigger">
        ${triggerLabel}
      </div>
      <div class="custom-dropdown-menu" id="custom-replay-dropdown-menu">
        ${menuItemsHtml}
      </div>
    `;

    const triggerEl = customWrap.querySelector('#custom-replay-dropdown-trigger');
    const menuEl = customWrap.querySelector('#custom-replay-dropdown-menu');

    if (triggerEl && menuEl) {
      triggerEl.onclick = (e) => {
        e.stopPropagation();
        if (typeof soundMgr !== 'undefined') soundMgr.playSelect();
        menuEl.classList.toggle('is-open');
      };

      menuEl.querySelectorAll('.custom-dropdown-item').forEach(itemEl => {
        itemEl.onclick = (e) => {
          e.stopPropagation();
          if (typeof soundMgr !== 'undefined') soundMgr.playSelect();
          const val = parseInt(itemEl.getAttribute('data-val'), 10);
          menuEl.classList.remove('is-open');
          this.changeEpisode(val);
        };
      });
    }

    if (!window._hasReplayDropdownDocClick) {
      window._hasReplayDropdownDocClick = true;
      document.addEventListener('click', () => {
        document.querySelectorAll('.custom-dropdown-menu.is-open').forEach(m => m.classList.remove('is-open'));
      });
    }

    const minIdx = this.allowSeriesOverview ? -1 : 0;
    if (prevBtn) prevBtn.disabled = (this.selectedEpisodeIndex <= minIdx);
    if (nextBtn) nextBtn.disabled = (this.selectedEpisodeIndex >= this.currentEpisodes.length - 1);
  },

  changeEpisode(newIndex) {
    const minIdx = this.allowSeriesOverview ? -1 : 0;
    if (newIndex < minIdx || newIndex >= this.currentEpisodes.length) return;
    this.selectedEpisodeIndex = newIndex;
    this.renderGameSelectorUI();
    this.loadSelectedEpisode();
  },

  loadSelectedEpisode() {
    this.stopAutoPlay();

    const stageBoard = document.getElementById('replay-stage-board') || document.querySelector('.replay-stage-board');
    const ctrlBar = document.getElementById('replay-controller-bar') || document.querySelector('.replay-controller-bar');

    if (this.selectedEpisodeIndex === -1) {
      this.currentSteps = [];
      this.branchIndices = [];
      this.fullHandsSnapshot = [];
      this.currentIndex = 0;
      this.matchDiagnosis = null;

      if (stageBoard) stageBoard.classList.add('is-hidden');
      if (ctrlBar) ctrlBar.classList.add('is-hidden');

      const modeBadge = document.getElementById('replay-meta-mode');
      const winnerBadge = document.getElementById('replay-meta-winner');
      if (modeBadge) modeBadge.textContent = '👑 シリーズ総決算';
      if (winnerBadge) winnerBadge.textContent = `全 ${this.currentEpisodes.length} 試合の激闘譜`;

      this.renderSeriesOverviewMode();
      return;
    }

    if (stageBoard) stageBoard.classList.remove('is-hidden');
    if (ctrlBar) ctrlBar.classList.remove('is-hidden');

    const ep = this.currentEpisodes[this.selectedEpisodeIndex];
    if (!ep) return;

    const rawSteps = (typeof AIDataLogger !== 'undefined') ? (AIDataLogger.getStepsByGameId(ep.gameId) || []) : [];
    this.currentSteps = rawSteps.filter(s => s.action !== 'GAME_END');
    if (this.currentSteps.length === 0) this.currentSteps = rawSteps;

    const mySeatResult = ep.seats ? ep.seats.find(s => s.seat === 1) : null;
    this.playerFinalRank = mySeatResult ? (mySeatResult.finalRank || 4) : 4;

    this.buildFullHandsHistory(ep);
    this.evaluateStartingHandPotential();
    this.buildMatchDiagnosis(ep);

    this.generateMatchMacroWarChronicle(ep);
    this.analyzeBranches(ep);
    this.currentIndex = 0;

    const slider = document.getElementById('replay-seek-slider');
    if (slider) {
      slider.min = 1;
      slider.max = Math.max(1, this.currentSteps.length);
      slider.value = 1;
    }

    const modeBadge = document.getElementById('replay-meta-mode');
    const winnerBadge = document.getElementById('replay-meta-winner');
    const isSpectate = (typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive && MatchSeriesManager.mode === 'auto');
    const isScenario = (typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive);
    const pAvatar = isScenario ? ScenarioManager.getCurrentAvatar() : null;

    if (modeBadge) {
      let modeText = '練習モード';
      if (isScenario) modeText = 'シナリオモード';
      else if (isSpectate) modeText = '観戦モード';
      modeBadge.textContent = modeText;
    }
    if (winnerBadge) {
      const winnerSeat = ep.seats ? ep.seats.find(s => s.finalRank === 1) : null;
      const seat1 = ep.seats ? ep.seats.find(s => s.seat === 1) : null;
      const seat1Name = isSpectate
        ? (seat1 ? seat1.charName : '席1')
        : (pAvatar ? `${pAvatar.shortName}（あなた）` : 'あなた');
      winnerBadge.textContent = `結果: ${seat1Name}【${seat1 ? seat1.rankTitle : '---'}】 (勝者: ${winnerSeat ? winnerSeat.charName : '---'})`;
    }

    this.renderCurrentStep();
  },

  restorePreviousModal() {
    if (this.previousModalId) {
      const pm = document.getElementById(this.previousModalId);
      if (pm) pm.classList.add('active');
      this.previousModalId = null;
    }
    if (typeof updateFullscreenButtonsUI === 'function') {
      updateFullscreenButtonsUI();
    }
  },

  calculateHandPowerScore(cards) {
    if (!cards || cards.length === 0) return 0;
    let score = 0;
    const jCount = cards.filter(c => c && (c.isJoker || normalizeCardRank(c) === 'JOKER')).length;
    const twoCount = cards.filter(c => c && !c.isJoker && normalizeCardRank(c) === '2').length;
    const eightCount = cards.filter(c => c && !c.isJoker && normalizeCardRank(c) === '8').length;
    const aceCount = cards.filter(c => c && !c.isJoker && normalizeCardRank(c) === 'A').length;

    const groups = {};
    cards.forEach(c => {
      if (c && !c.isJoker && normalizeCardRank(c) !== 'JOKER') {
        const k = normalizeCardRank(c);
        groups[k] = (groups[k] || 0) + 1;
      }
    });

    const multiCards = Object.values(groups).filter(cnt => cnt >= 2).reduce((a, b) => a + b, 0);

    score += jCount * 80;
    score += twoCount * 45;
    score += eightCount * 30;
    score += aceCount * 18;
    score += multiCards * 8;

    const isolatedLowCount = cards.filter(c => c && !c.isJoker && ['3', '4', '5', '6', '7'].includes(normalizeCardRank(c)) && groups[normalizeCardRank(c)] === 1).length;
    score -= isolatedLowCount * 12;
    return score;
  },

  buildMatchDiagnosis(ep) {
    const isPlayerWin = (this.playerFinalRank === 1);
    const myInitCards = this.fullHandsSnapshot[0]?.seat_1 || [];
    const myScore = this.calculateHandPowerScore(myInitCards);

    const winnerSeat = ep.seats ? ep.seats.find(s => s.finalRank === 1) : null;
    const winnerName = winnerSeat ? winnerSeat.charName : '勝者';
    const winnerSeatKey = winnerSeat ? `seat_${winnerSeat.seat}` : 'seat_2';
    const winnerInitCards = this.fullHandsSnapshot[0]?.[winnerSeatKey] || [];
    const winnerScore = this.calculateHandPowerScore(winnerInitCards);
    const totalTurns = ep.totalTurns || this.currentSteps.length;

    const seat1Steps = this.currentSteps.filter(s => s.seat === 1 || s.player === 'player');
    const lastPlayerStep = seat1Steps[seat1Steps.length - 1];
    const currentRev = (typeof isRevolution !== 'undefined' ? !!isRevolution : false);
    const isPlayerFoulFinish = lastPlayerStep && lastPlayerStep.chosenMove && (typeof isForbiddenFinish === 'function' && isForbiddenFinish(lastPlayerStep.chosenMove, currentRev)) && (lastPlayerStep.hand && lastPlayerStep.hand.length === lastPlayerStep.chosenMove.length);

    if (isPlayerFoulFinish) {
      this.matchDiagnosis = {
        category: 'FOUL_FORBIDDEN_FINISH',
        forcePct: 0,
        badgeHtml: '<span class="eval-status-danger" style="font-size:10px; padding:2px 7px; background:#dc2626; color:#fff;">⚠️ 致命的敗因: 禁止あがり (反則負け失格)</span>',
        summaryText: '手札の最後の1手として禁止カード（2・8・JOKER等）を出してしまったため、ルール上即座に反則負け・大貧民確定となりました。あがり手およびその1手前に詰みルートを避ける手順の改善が最重要課題です。',
        allowBlame: true
      };
      return;
    }

    if (isPlayerWin) {
      this.matchDiagnosis = {
        category: 'WIN_COMPLETE',
        forcePct: 0,
        badgeHtml: '<span class="eval-status-leader" style="font-size:10px; padding:2px 7px;">👑 実力戴冠: 堂々の完全勝利</span>',
        summaryText: '初期手札の好機を最大限に活かし、序盤の温存から中盤の制空権奪取、終盤の確定詰みまで一切の隙を見せぬ盤石の横綱相撲でした！',
        allowBlame: false
      };
      return;
    }

    const isWinnerGodHand = (winnerScore >= 115);
    const isWinnerFaster = (winnerScore > myScore + 18);
    const isMyHandHard = (this.handPotential === 'HARD' || myScore <= 35);
    const isSpeedGame = (totalTurns <= 58);
    const isDaihinmin = (this.playerFinalRank === 4);
    const isHinmin = (this.playerFinalRank === 3);

    if ((isWinnerGodHand && isWinnerFaster) || (isMyHandHard && isSpeedGame) || (isWinnerFaster && myScore <= 55)) {
      let text = '';
      if (isDaihinmin) {
        text = `大富豪となった **${winnerName}** の初期手札戦力と展開速度が圧倒的であり、完全な不可抗力の局でした。相手の猛攻を受け止める手立てがなく押し切られた不運の試合です。カード選択ミスによる敗北ではありません。次局の反撃に期待します。`;
      } else if (isHinmin) {
        text = `大富豪となった **${winnerName}** の初期手札戦力と展開速度が圧倒的でしたが、最悪の大貧民転落を回避し貧民に踏みとどまった損切り巧者の立ち回りでした。完全な不可抗力であり、カード選択ミスではありません。`;
      } else {
        text = `大富豪となった **${winnerName}** の初期手札戦力とあがり速度が圧倒的であり、完全な不可抗力の局でした。カード選択ミスによる敗北ではありません。堂々の富豪（2位）死守であり、「あの打ち方で正解だった」と自信を持って次局へ挑んでください。`;
      }

      this.matchDiagnosis = {
        category: 'A_FORCE_MAJEURE',
        forcePct: 90,
        badgeHtml: '<span class="eval-status-chase" style="font-size:10px; padding:2px 7px; background:#0284c7; color:#fff;">🛡️ 本局の要因: 不可抗力 90% (天命の逆境)</span>',
        summaryText: text,
        allowBlame: false
      };
    } else if (myScore >= 90 && myScore >= winnerScore - 10) {
      let text = '';
      if (isDaihinmin) {
        text = `初期手札の戦力は十分に大富豪を狙える強力な布陣でした。しかし、中盤以降の親権争いで後手に回り、手札の連携を活かせず大貧民に沈んでしまった悔やまれる局です。`;
      } else {
        text = `初期手札の戦力は大富豪を十分に狙える強力な布陣でした。致命的なミスというよりは、終盤の親権争いで相手にわずかに先行を許したことが惜敗の要因です。`;
      }

      this.matchDiagnosis = {
        category: 'C_CHANCE_LOST',
        forcePct: 30,
        badgeHtml: '<span class="eval-status-even" style="font-size:10px; padding:2px 7px; background:#d97706; color:#fff;">⚔️ 本局の要因: 立ち回り 70% (勝機のあった局)</span>',
        summaryText: text,
        allowBlame: true
      };
    } else {
      let text = '';
      if (isDaihinmin) {
        text = `双方の手札戦力は拮抗していましたが、相手の決定打が一歩先行し、苦しい押し引きの末に大貧民となってしまった惜敗の局です。`;
      } else {
        text = `双方の手札戦力は拮抗していましたが、相手の決定打が一歩先行した惜敗です。最悪の大貧民転落を冷静に回避し、上位に踏みとどまった損切り巧者の立ち回りは見事でした。`;
      }

      this.matchDiagnosis = {
        category: 'B_CLOSE_CALL',
        forcePct: 60,
        badgeHtml: '<span class="eval-status-even" style="font-size:10px; padding:2px 7px; background:#475569; color:#fff;">⚖️ 本局の要因: 不可抗力 60% (紙一重の激突)</span>',
        summaryText: text,
        allowBlame: false
      };
    }
  },

  analyzeCountingAtStep(stepIdx, playerHand, isEffectiveRev) {
    const steps = this.currentSteps || [];
    const playedCards = [];

    for (let i = 0; i < stepIdx; i++) {
      const st = steps[i];
      if (st && st.chosenMove && st.chosenMove.length > 0) {
        playedCards.push(...st.chosenMove);
      }
    }

    const countCard = (rank) => playedCards.filter(c => c && !c.isJoker && normalizeCardRank(c) === rank).length;
    const jokerPlayed = playedCards.filter(c => c && (c.isJoker || normalizeCardRank(c) === 'JOKER')).length;

    const myJokers = playerHand.filter(c => c && (c.isJoker || normalizeCardRank(c) === 'JOKER'));

    let absoluteHighestRanks = [];
    let adviceType = null;
    let cardKeyName = '';

    if (!isEffectiveRev) {
      const twoPlayed = countCard('2');
      const acePlayed = countCard('A');
      const isJokerAllGone = (jokerPlayed + myJokers.length >= 2);
      const isTwoAllGone = (twoPlayed + playerHand.filter(c => normalizeCardRank(c) === '2').length >= 4);
      const isAceAllGone = (acePlayed + playerHand.filter(c => normalizeCardRank(c) === 'A').length >= 4);

      if (isJokerAllGone && isTwoAllGone && isAceAllGone) {
        absoluteHighestRanks = ['K'];
      } else if (isJokerAllGone && isTwoAllGone) {
        absoluteHighestRanks = ['A'];
      } else if (isJokerAllGone) {
        absoluteHighestRanks = ['2'];
      } else {
        absoluteHighestRanks = ['JOKER'];
      }

      const highestCardInHand = playerHand.find(c => {
        if ((c.isJoker || normalizeCardRank(c) === 'JOKER') && absoluteHighestRanks.includes('JOKER')) return true;
        const r = normalizeCardRank(c);
        return absoluteHighestRanks.includes(r);
      });

      if (highestCardInHand) {
        cardKeyName = (highestCardInHand.isJoker || normalizeCardRank(highestCardInHand) === 'JOKER') ? '🃏JOKER' : `${normalizeCardSuit(highestCardInHand)}${normalizeCardRank(highestCardInHand)}`;
        adviceType = 'PROMOTED_HIGHEST';
      }
    } else {
      const threePlayed = countCard('3');
      const isJokerAllGone = (jokerPlayed + myJokers.length >= 2);
      const isThreeAllGone = (threePlayed + playerHand.filter(c => normalizeCardRank(c) === '3').length >= 4);

      if (isJokerAllGone && isThreeAllGone) {
        absoluteHighestRanks = ['4'];
      } else if (isJokerAllGone) {
        absoluteHighestRanks = ['3'];
      } else {
        absoluteHighestRanks = ['3', 'JOKER'];
      }

      const highestCardInHand = playerHand.find(c => {
        if ((c.isJoker || normalizeCardRank(c) === 'JOKER') && absoluteHighestRanks.includes('JOKER')) return true;
        const r = normalizeCardRank(c);
        return absoluteHighestRanks.includes(r);
      });

      if (highestCardInHand) {
        cardKeyName = (highestCardInHand.isJoker || normalizeCardRank(highestCardInHand) === 'JOKER') ? '🃏JOKER' : `${normalizeCardSuit(highestCardInHand)}${normalizeCardRank(highestCardInHand)}`;
        adviceType = 'REVERSE_PROMOTED_HIGHEST';
      }
    }

    return {
      playedCardsCount: playedCards.length,
      absoluteHighestRanks,
      adviceType,
      cardKeyName
    };
  },

  buildFullHandsHistory(ep) {
    this.fullHandsSnapshot = [];
    const steps = this.currentSteps || [];
    if (steps.length === 0) return;

    const initialHands = { seat_1: [], seat_2: [], seat_3: [], seat_4: [] };
    [1, 2, 3, 4].forEach(seatNum => {
      const firstStep = steps.find(s => (s.seat === seatNum) && s.hand && s.hand.length > 0);
      if (firstStep) {
        initialHands[`seat_${seatNum}`] = firstStep.hand.map(c => ({ ...c }));
      }
    });

    const currentSimHands = {
      seat_1: initialHands.seat_1.map(c => ({ ...c })),
      seat_2: initialHands.seat_2.map(c => ({ ...c })),
      seat_3: initialHands.seat_3.map(c => ({ ...c })),
      seat_4: initialHands.seat_4.map(c => ({ ...c }))
    };

    for (let i = 0; i < steps.length; i++) {
      const st = steps[i];
      const seatKey = `seat_${st.seat}`;

      this.fullHandsSnapshot.push({
        seat_1: currentSimHands.seat_1.map(c => ({ ...c })),
        seat_2: currentSimHands.seat_2.map(c => ({ ...c })),
        seat_3: currentSimHands.seat_3.map(c => ({ ...c })),
        seat_4: currentSimHands.seat_4.map(c => ({ ...c }))
      });

      if (st.chosenMove && st.chosenMove.length > 0 && currentSimHands[seatKey]) {
        st.chosenMove.forEach(playedCard => {
          const idx = currentSimHands[seatKey].findIndex(c => isSameCard(c, playedCard));
          if (idx !== -1) {
            currentSimHands[seatKey].splice(idx, 1);
          }
        });
      }
    }
  },

  generateSeriesMacroWarChronicle() {
    const eps = this.currentEpisodes || [];
    if (eps.length === 0) {
      this.seriesMacroSummary = '';
      return;
    }

    const isSpectate = (typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive && MatchSeriesManager.mode === 'auto');
    const isScenario = (typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive);
    const pAvatar = isScenario ? ScenarioManager.getCurrentAvatar() : null;
    let seat1Wins = 0;
    const rankHistory = [];
    const winnerNames = [];
    
    let seat1CharName = 'あなた';
    if (isSpectate) {
      const seat1 = eps[0]?.seats ? eps[0].seats.find(s => s.seat === 1) : null;
      seat1CharName = seat1 ? seat1.charName : '席1';
    } else if (pAvatar) {
      seat1CharName = `${pAvatar.shortName}（あなた）`;
    }

    eps.forEach((e) => {
      const seat1 = e.seats ? e.seats.find(s => s.seat === 1) : null;
      if (seat1) {
        if (!pAvatar && !isSpectate) seat1CharName = seat1.charName;
        const rank = seat1.finalRank || 4;
        rankHistory.push(rank);
        if (rank === 1) seat1Wins++;
      }

      const winnerSeat = e.seats ? e.seats.find(s => s.finalRank === 1) : null;
      if (winnerSeat) winnerNames.push(winnerSeat.charName);
    });

    const totalGames = eps.length;
    if (totalGames === 1) {
      this.seriesMacroSummary = '第1試合の単独決着です。ドロップダウンより各手番の詳細な戦記をご覧ください。';
      return;
    }

    const winCounts = {};
    winnerNames.forEach(name => {
      if (name !== seat1CharName && !name.includes('あなた')) {
        winCounts[name] = (winCounts[name] || 0) + 1;
      }
    });

    const topRival = Object.keys(winCounts).sort((a, b) => winCounts[b] - winCounts[a])[0] || '敵陣営の精鋭';
    const actorLabel = isSpectate ? seat1CharName : seat1CharName;

    let storyText = '';
    if (seat1Wins >= 2 && rankHistory[rankHistory.length - 1] === 1) {
      storyText = `全 ${totalGames} 戦の激闘のクライマックスにおいて、${actorLabel}が見事に怒涛の【大富豪戴冠】を達成！ 前半に猛威を振るった${topRival}の進撃を完膚なきまでに打ち破り、宮廷の真の覇者として堂々たる勝利を収めた英雄譜です。`;
    } else if (seat1Wins >= 1) {
      storyText = `全 ${totalGames} 戦の激闘譜。${topRival}ら手強いライバルたちの熾烈な猛攻を耐え忍び、見事に大富豪を奪取して確かな勝鬨を上げました。随所に光る冷静な自制と決定打が刻まれた見応えあるシリーズです。`;
    } else {
      storyText = `全 ${totalGames} 戦の苦闘録。${topRival}ら敵陣営の電撃的な攻勢に押される逆境の連続でしたが、大貧民転落を回避する粘り強い立ち回りで次なる逆襲の布石を築き上げました。`;
    }

    this.seriesMacroSummary = storyText;
  },

  evaluateStartingHandPotential() {
    const startHand = this.fullHandsSnapshot[0]?.seat_1 || [];
    const score = this.calculateHandPowerScore(startHand);

    if (score >= 115) this.handPotential = 'BLESSED';
    else if (score <= 25) this.handPotential = 'HARD';
    else this.handPotential = 'EVEN';

    const jCount = startHand.filter(c => c && (c.isJoker || normalizeCardRank(c) === 'JOKER')).length;
    const twoCount = startHand.filter(c => c && !c.isJoker && normalizeCardRank(c) === '2').length;
    const eightCount = startHand.filter(c => c && !c.isJoker && normalizeCardRank(c) === '8').length;
    const jEightCount = startHand.filter(c => c && !c.isJoker && normalizeCardRank(c) === 'J').length;

    const rankGroups = {};
    startHand.forEach(c => {
      if (c && !c.isJoker && normalizeCardRank(c) !== 'JOKER') {
        const k = normalizeCardRank(c);
        rankGroups[k] = (rankGroups[k] || 0) + 1;
      }
    });

    const pairs = Object.entries(rankGroups).filter(([_, cnt]) => cnt === 2);
    const tripples = Object.entries(rankGroups).filter(([_, cnt]) => cnt === 3);
    const quads = Object.entries(rankGroups).filter(([_, cnt]) => cnt >= 4);

    const isolatedLows = startHand.filter(c => c && !c.isJoker && ['3', '4', '5', '6'].includes(normalizeCardRank(c)) && rankGroups[normalizeCardRank(c)] === 1);

    let strengthText = '';
    if (jCount >= 1 && twoCount >= 1) strengthText = '🃏JOKERと最強の「2」という絶対的支配札を兼ね備え';
    else if (jCount >= 1) strengthText = '万能の切り札「🃏JOKER」を擁し';
    else if (twoCount >= 2) strengthText = '最強札「2」を複数抱える高い支配力を持ち';
    else if (quads.length >= 1) strengthText = '一撃で戦況を反転させる【革命の火種（4枚同数）】を秘め';
    else if (tripples.length >= 1 && pairs.length >= 1) strengthText = '3カードやペアなど重装セットが豊富で高い手札圧縮力を誇り';
    else if (pairs.length >= 2) strengthText = '複数のペアによって手札をスムーズに減らせる展開力を備え';
    else if (eightCount >= 2) strengthText = '親権を強制奪還する「8切り」を複数枚保持し';
    else strengthText = '標準的な戦力バランスを保ち';

    let challengeText = '';
    if (isolatedLows.length >= 3) {
      const lowNames = isolatedLows.map(c => normalizeCardRank(c)).join('・');
      challengeText = `低ランクの孤立端札（${lowNames}）が多く、親権を失うと処分に苦しむ手札構造でした。`;
    } else if (twoCount === 0 && jCount === 0 && eightCount === 0) {
      challengeText = '場を強制清算する決定打（2/JOKER/8）が極めて乏しく、親権維持に苦戦を強いられる手札でした。';
    } else if (pairs.length === 0 && tripples.length === 0) {
      challengeText = '手札がほぼ単騎に偏っており、相手の複数枚出し（ペア等）への対応力が問われる布陣でした。';
    } else if (jEightCount >= 2) {
      challengeText = '11バックの奇襲発動タイミングが上位進出の命運を握る布陣でした。';
    } else {
      challengeText = '隙のないバランス配分となっており、立ち回り次第で戴冠を狙える手札でした。';
    }

    const conjunction = (this.handPotential === 'BLESSED' || challengeText.includes('隙のない')) ? 'ており、' : 'つつも、';
    this.handPotentialDesc = `${strengthText}${conjunction}${challengeText}`;
  },

  generateMatchMacroWarChronicle(ep) {
    const isSpectate = (typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive && MatchSeriesManager.mode === 'auto');
    const isScenario = (typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive);
    const pAvatar = isScenario ? ScenarioManager.getCurrentAvatar() : null;
    const isPlayerWin = (this.playerFinalRank === 1);
    const mySeat = ep.seats ? ep.seats.find(s => s.seat === 1) : null;
    const totalTurns = ep.totalTurns || this.currentSteps.length;
    
    // 観戦モード時は「（あなた）」を完全除去
    const seat1Name = isSpectate
      ? (mySeat ? mySeat.charName : '席1')
      : (pAvatar ? `${pAvatar.shortName}（あなた）` : 'あなた');

    const winnerSeat = ep.seats ? ep.seats.find(s => s.finalRank === 1) : null;
    const winnerName = winnerSeat ? winnerSeat.charName : '勝者';

    const diag = this.matchDiagnosis || {
      category: 'B_CLOSE_CALL',
      badgeHtml: '',
      summaryText: '',
      allowBlame: false
    };

    let threatTitle = '【敵軍の動向と自軍の制圧】';
    let mainEnemyThreatHtml = '';

    if (isPlayerWin) {
      threatTitle = '【敵軍の動向と自軍の制圧】';
      mainEnemyThreatHtml = `敵陣営も猛追を仕掛けてきましたが、${seat1Name}の隙のない手札管理と勝負所での的確な踏み込みが終始盤面を圧倒しました。`;
    } else {
      threatTitle = `【勝者（${winnerName}）の決め手】`;
      let winnerClimaxCombo = null;
      let winnerClimaxStepIdx = null;

      if (winnerSeat) {
        const winnerSteps = this.currentSteps.map((s, idx) => ({ s, idx })).filter(item => item.s.seat === winnerSeat.seat);
        const winnerPlays = winnerSteps.filter(item => item.s.chosenMove && item.s.chosenMove.length > 0);
        const lastPlays = winnerPlays.slice(-2);

        const eightCutPlay = lastPlays.find(item => item.s.chosenMove.some(c => c && normalizeCardRank(c) === '8'));
        const revPlay = winnerPlays.find(item => item.s.chosenMove.length >= 4);
        const multiPlay = lastPlays.find(item => item.s.chosenMove.length >= 2);
        const jokerSolo = lastPlays.find(item => item.s.chosenMove.length === 1 && (item.s.chosenMove[0]?.isJoker || normalizeCardRank(item.s.chosenMove[0]) === 'JOKER'));
        const twoSolo = lastPlays.find(item => item.s.chosenMove.length === 1 && !item.s.chosenMove[0]?.isJoker && normalizeCardRank(item.s.chosenMove[0]) === '2');

        if (revPlay) {
          winnerClimaxCombo = `敢行した【4枚出し革命】で力関係を逆転させ、そのまま一気に駆け抜け`;
          winnerClimaxStepIdx = revPlay.idx;
        } else if (eightCutPlay) {
          winnerClimaxCombo = `絶妙なタイミングで繰り出した【8切り架け橋】`;
          winnerClimaxStepIdx = eightCutPlay.idx;
        } else if (jokerSolo) {
          winnerClimaxCombo = `決定打として投じた【🃏JOKER単騎】による絶対制圧`;
          winnerClimaxStepIdx = jokerSolo.idx;
        } else if (twoSolo) {
          winnerClimaxCombo = `最強札【2】による力づくのねじ伏せ`;
          winnerClimaxStepIdx = twoSolo.idx;
        } else if (multiPlay) {
          winnerClimaxCombo = `中盤以降の【強固なペア連打による制圧】`;
          winnerClimaxStepIdx = multiPlay.idx;
        } else if (lastPlays.length > 0) {
          winnerClimaxCombo = `支配札を温存した盤石の逃げ切り`;
          winnerClimaxStepIdx = lastPlays[0].idx;
        }
      }

      const jumpBtnHtml = (winnerClimaxStepIdx !== null)
        ? `<button type="button" class="btn btn-sub btn-inline-jump" onclick="ReplayManager.jumpToStep(${winnerClimaxStepIdx})">👉 第 ${winnerClimaxStepIdx + 1} 手へ飛ぶ</button>`
        : '';
      mainEnemyThreatHtml = `大富豪となった **${winnerName}** が${winnerClimaxCombo ? winnerClimaxCombo : '放った強力なカード'}を決定打とし、そのまま逃げ切りを許しました。 ${jumpBtnHtml}`;
    }

    let turningPointText = '';
    const revolutionStep = this.currentSteps.map((s, idx) => ({ s, idx })).find(item => item.s.chosenMove && item.s.chosenMove.length >= 4);
    const elevenBackStep = this.currentSteps.map((s, idx) => ({ s, idx })).find(item => item.s.chosenMove && item.s.chosenMove.some(c => c && normalizeCardRank(c) === 'J'));
    const eightCutStep = this.currentSteps.map((s, idx) => ({ s, idx })).find(item => (item.s.player === 'player' || item.s.seat === 1) && item.s.chosenMove && item.s.chosenMove.some(c => c && normalizeCardRank(c) === '8'));
    const blockStep = this.currentSteps.map((s, idx) => ({ s, idx })).find(item => (item.s.player === 'player' || item.s.seat === 1) && item.s.chosenMove && item.s.chosenMove.some(c => c && (c.isJoker || normalizeCardRank(c) === '2' || normalizeCardRank(c) === 'JOKER')));

    if (revolutionStep) {
      turningPointText = `第${revolutionStep.idx + 1}手で勃発した【革命】により盤面の力関係が一変し、低ランク牌を持つ陣営へ一気に風向きが傾いた決定的な山場 <button type="button" class="btn btn-sub btn-inline-jump" onclick="ReplayManager.jumpToStep(${revolutionStep.idx})">👉 第 ${revolutionStep.idx + 1} 手へ</button>`;
    } else if (eightCutStep) {
      turningPointText = `第${eightCutStep.idx + 1}手で繰り出した【8切り】によって相手の猛攻を強制切断し、自陣営へ主導権を手繰り寄せた決定的な山場 <button type="button" class="btn btn-sub btn-inline-jump" onclick="ReplayManager.jumpToStep(${eightCutStep.idx})">👉 第 ${eightCutStep.idx + 1} 手へ</button>`;
    } else if (elevenBackStep) {
      turningPointText = `第${elevenBackStep.idx + 1}手で炸裂した【11バック】により一時的に力関係が逆転し、戦況の主導権争いが激化した山場 <button type="button" class="btn btn-sub btn-inline-jump" onclick="ReplayManager.jumpToStep(${elevenBackStep.idx})">👉 第 ${elevenBackStep.idx + 1} 手へ</button>`;
    } else if (blockStep) {
      turningPointText = `第${blockStep.idx + 1}手で支配札を投入し、相手の進撃を物理的に封殺して場を流した防衛の山場 <button type="button" class="btn btn-sub btn-inline-jump" onclick="ReplayManager.jumpToStep(${blockStep.idx})">👉 第 ${blockStep.idx + 1} 手へ</button>`;
    } else {
      turningPointText = `${seat1Name}が相手の猛攻に対して冷静にパスでいなし、敵同士に最強カード（2・JOKER）をぶつけ合わせて消耗させた自制の立ち回り`;
    }

    let finishClimaxText = '終盤の主導権争いを制した的確なカード処理';
    const playerSteps = this.currentSteps.filter(s => s.player === 'player' || s.seat === 1);
    const lastThree = playerSteps.slice(-3);
    const hasTripple = lastThree.some(s => s.chosenMove && s.chosenMove.length >= 3);
    const hasEight = lastThree.some(s => s.chosenMove && s.chosenMove.some(c => c && normalizeCardRank(c) === '8'));
    const lastMove = lastThree[lastThree.length - 1];
    const isPairFinish = lastMove && lastMove.chosenMove && lastMove.chosenMove.length === 2;

    if (isPlayerWin) {
      if (hasTripple && hasEight && isPairFinish) {
        finishClimaxText = '残り6枚からの【3カード制圧 ➔ 8切り親権継続 ➔ ペア即ゴール】という教科書通りの確定詰みコンボ';
      } else if (hasEight) {
        finishClimaxText = '終盤の親権を決定づけた【8切り架け橋】からの鮮やかなゴールイン';
      } else if (isPairFinish) {
        finishClimaxText = '手札を温存した強固な【ペア連打】による完全封殺';
      } else {
        finishClimaxText = '切り札の優位性を活かしきった盤石のフィニッシュ';
      }
    }

    let winningPrescriptionHtml = null;

    if (!isPlayerWin && winnerSeat) {
      if (diag.category === 'A_FORCE_MAJEURE' || diag.category === 'B_CLOSE_CALL') {
        winningPrescriptionHtml = null;
      } else {
        const candidateSteps = [];
        for (let i = 0; i < this.currentSteps.length; i++) {
          const st = this.currentSteps[i];
          if (!st || (st.player !== 'player' && st.seat !== 1)) continue;
          const handNow = this.fullHandsSnapshot[i]?.seat_1 || [];
          const counts = st.remainingCounts || {};
          const winnerRem = counts[`seat_${winnerSeat.seat}`] || 99;

          if (handNow.length <= 6 || winnerRem <= 3) {
            candidateSteps.push({ st, idx: i, handNow, winnerRem });
          }
        }

        for (let k = candidateSteps.length - 1; k >= 0; k--) {
          const item = candidateSteps[k];
          const i = item.idx;
          const st = item.st;
          const handNow = item.handNow;
          const winnerRem = item.winnerRem;
          const isRevNow = (st.isRevolution !== st.isElevenBack);
          const counting = this.analyzeCountingAtStep(i, handNow, isRevNow);
          const field = st.fieldCards || [];
          const isPass = !!st.isPass || (!st.chosenMove || st.chosenMove.length === 0);
          const valid = st.validMoves || [];

          if (winnerRem <= 2 && isPass && valid.length > 0) {
            const strongBlock = valid.find(m => Array.isArray(m) && m.some(c => c && (c.isJoker || normalizeCardRank(c) === '2' || normalizeCardRank(c) === '8' || normalizeCardRank(c) === 'JOKER')));
            if (strongBlock) {
              const cardName = strongBlock.map(c => (c.isJoker || normalizeCardRank(c) === 'JOKER') ? '🃏JOKER' : `${normalizeCardSuit(c)}${normalizeCardRank(c)}`).join(' ');
              winningPrescriptionHtml = `
                大富豪となった **${winnerName}** が残り${winnerRem}枚のリーチ状態でした！ 手元の【${cardName}】を出し惜しみせずぶつけて場を流すのが最善の防衛手でした。
                <button type="button" class="btn btn-sub btn-inline-jump" onclick="ReplayManager.jumpToStep(${i})">👉 第 ${i + 1} 手へ飛んで検証</button>
              `;
              break;
            }
          }

          if (!isRevNow && counting.absoluteHighestRanks.includes('A') && isPass && valid.length > 0) {
            const playableA = valid.find(m => Array.isArray(m) && m.length === (field.length || 1) && m.some(c => normalizeCardRank(c) === 'A'));
            if (playableA) {
              const cardName = playableA.map(c => `${normalizeCardSuit(c)}${normalizeCardRank(c)}`).join(' ');
              winningPrescriptionHtml = `
                この時点で既に「2」と「JOKER」が出尽くしていたため、手札の【${cardName}】は**誰にも返されない『絶対最強札（確定親権）』**でした！ ここで切って親権を確定奪取していれば、相手に逃げ切りを許さず自力であがりきれていました。
                <button type="button" class="btn btn-sub btn-inline-jump" onclick="ReplayManager.jumpToStep(${i})">👉 第 ${i + 1} 手へ飛んで検証</button>
              `;
              break;
            }
          }
        }
      }
    }

    this.macroWarChronicle = {
      isWin: isPlayerWin,
      rankTitle: mySeat ? mySeat.rankTitle : '大富豪',
      forceMajeureBadge: diag.badgeHtml,
      potentialDesc: this.handPotentialDesc,
      threatTitle: threatTitle,
      threatHtml: mainEnemyThreatHtml,
      turningHtml: turningPointText,
      finishText: finishClimaxText,
      summaryText: diag.summaryText,
      prescriptionHtml: winningPrescriptionHtml,
      totalTurns: totalTurns
    };
  },

  analyzeBranches(ep) {
    this.branchIndices = [];
    const steps = this.currentSteps || [];
    const isWin = (this.playerFinalRank === 1);
    const diag = this.matchDiagnosis;
    const allowMistakeDetection = !isWin && diag && diag.allowBlame;

    for (let i = 0; i < steps.length; i++) {
      const st = steps[i];
      if (!st) continue;

      const isTargetActor = (st.player === 'player' || st.seat === 1);
      if (!isTargetActor) continue;

      const hand = this.fullHandsSnapshot[i]?.seat_1 || st.hand || [];
      const field = st.fieldCards || [];
      const chosen = st.chosenMove || [];
      const valid = st.validMoves || [];
      const isPass = !!st.isPass || chosen.length === 0;

      const counts = st.remainingCounts || {};
      const enemyCounts = [counts['seat_2'], counts['seat_3'], counts['seat_4']].filter(c => c !== undefined && c > 0);
      const minEnemyLen = enemyCounts.length > 0 ? Math.min(...enemyCounts) : 99;
      const isEnemyReach = (minEnemyLen <= 2);

      const currentRevState = (typeof isRevolution !== 'undefined') ? !!isRevolution : false;
      if (!isPass && chosen.length === hand.length && typeof isForbiddenFinish === 'function' && isForbiddenFinish(chosen, currentRevState)) {
        this.branchIndices.push({
          index: i,
          isBest: false,
          title: '⚠️ 【致命的反省点：禁止あがり失格】',
          reason: 'この手番で禁止カードを出してあがってしまったため、即座に反則負け（最下位確定）となりました。'
        });
        continue;
      }

      if (!isPass && typeof willLeaveOnlyForbiddenCards === 'function' && willLeaveOnlyForbiddenCards(chosen, hand, currentRevState)) {
        this.branchIndices.push({
          index: i,
          isBest: false,
          title: '⚠️ 【敗因の根本分岐点：禁止カード詰み】',
          reason: 'この手番でカードを出したことにより、手元が禁止カードのみとなり、次回以降どうあがいても反則負けになる詰み状態を生み出してしまいました。'
        });
        continue;
      }

      if (isWin) {
        if (!isPass && chosen.some(c => c && normalizeCardRank(c) === '8')) {
          const isFinishNext = (hand.length - chosen.length <= 2);
          this.branchIndices.push({
            index: i,
            isBest: true,
            title: isFinishNext ? '✨ 【勝因の決定打：8切り即ゴール架け橋】' : '✨ 【勝因の決定打：8切り親権奪取】',
            reason: '場の主導権を「8切り」で即座に清算・奪取しました。相手の追撃を断ち切り、自らの確定あがりルートへ直結させた見事な一手です。'
          });
          continue;
        }

        if (!isPass && ((st.isElevenBack && chosen.some(c => ['3','4','5','6','7'].includes(normalizeCardRank(c)))) || (st.isRevolution && chosen.some(c => ['3','4','5','6'].includes(normalizeCardRank(c)))))) {
          this.branchIndices.push({
            index: i,
            isBest: true,
            title: '✨ 【好手・勝因ハイライト】',
            reason: '強弱反転（11バック・革命）の好機を逃さず、手元で腐りかけていた低ランク札を有利札として鮮やかに消化しました。'
          });
          continue;
        }

        if (!isPass && chosen.length >= 3) {
          this.branchIndices.push({
            index: i,
            isBest: true,
            title: '✨ 【好手・勝因ハイライト】',
            reason: '3枚以上の複数枚出しで盤面を完全に制圧し、他プレイヤー全員にパスを強要して手札を劇的に圧縮しました。'
          });
          continue;
        }

        if (!isPass && isEnemyReach && field.length > 0) {
          const isStrongPlay = chosen.some(c => c && (c.isJoker || normalizeCardRank(c) === '2' || normalizeCardRank(c) === '8' || normalizeCardRank(c) === 'JOKER'));
          if (isStrongPlay) {
            this.branchIndices.push({
              index: i,
              isBest: true,
              title: '✨ 【好手・勝因ハイライト】',
              reason: '対戦相手のリーチ（残り1〜2枚）を察知し、出し惜しみせず強力な支配札を投入してあがりを物理的に阻止しました。'
            });
            continue;
          }
        }
      } else if (allowMistakeDetection) {
        if (isPass && isEnemyReach && field.length > 0 && valid.length > 0) {
          const canBlock = valid.some(m => Array.isArray(m) && m.some(c => c && (normalizeCardRank(c) === '8' || normalizeCardRank(c) === '2' || c.isJoker || normalizeCardRank(c) === 'JOKER')));
          if (canBlock) {
            this.branchIndices.push({
              index: i,
              isBest: false,
              title: '⚠️ 【反省・要検討の一手】',
              reason: '対戦相手が残り1〜2枚のリーチ状態であり、手札に止められるカード（8切りや2、JOKER）があったにもかかわらずパスを選択してしまい、そのままゴールを許す原因となりました。'
            });
            continue;
          }
        }

        if (!isPass && chosen.length >= 4) {
          const rem = hand.filter(c => !chosen.some(cc => isSameCard(c, cc)));
          const highCount = rem.filter(c => c && (c.isJoker || ['2','A','K','Q'].includes(normalizeCardRank(c)))).length;
          const lowCount = rem.filter(c => c && !c.isJoker && ['3','4','5','6'].includes(normalizeCardRank(c))).length;
          if (highCount >= 3 && lowCount <= 1) {
            this.branchIndices.push({
              index: i,
              isBest: false,
              title: '⚠️ 【反省・要検討の一手】',
              reason: '手元に高ランクの支配札（2やA）が多く残っている段階で革命を起こしてしまい、自分の手札を一瞬で最弱化させてしまいました。'
            });
            continue;
          }
        }
      }
    }
  },

  renderSeriesOverviewMode() {
    const advisorText = document.getElementById('replay-advisor-text');
    const evalRate = document.getElementById('replay-eval-rate');
    const turnBadge = document.getElementById('replay-turn-badge');
    const actorName = document.getElementById('replay-actor-name');
    const actionDesc = document.getElementById('replay-action-desc');
    const branchIndicator = document.getElementById('replay-branch-indicator');

    if (turnBadge) turnBadge.textContent = `全 ${this.currentEpisodes.length} 試合 通算総括`;
    if (actorName) actorName.textContent = '宮廷大占勝師';
    if (actionDesc) actionDesc.textContent = '👑 シリーズ総決算 評定中';
    if (branchIndicator) branchIndicator.classList.add('is-hidden');
    if (evalRate) evalRate.textContent = '戦歴: 🏛️ 全試合総覧';

    if (advisorText) {
      advisorText.innerHTML = `
        <div style="text-align: left; padding: 2px 4px; font-size: 11.5px; line-height: 1.45; color: #e2e8f0;">
          <div style="color: #ffd700; font-weight: bold; font-size: 12px; border-bottom: 1px solid rgba(212,175,55,0.35); padding-bottom: 2px; margin-bottom: 4px;">
            🏛️ 万象を統べる宮廷大占勝師のシリーズ通算総括戦記（全 ${this.currentEpisodes.length} 試合）
          </div>
          <div style="margin-bottom: 5px; color: #fffadb;">
            　${this.seriesMacroSummary}
          </div>
          <div style="font-size: 10.5px; color: #94a3b8; border-top: 1px dashed rgba(212,175,55,0.25); padding-top: 2px;">
            ※上部のドロップダウンより「第1試合」「第2試合」等を選択いただくと、各試合の詳細な盤面再現および現場検証（1手送り・好手/反省手ジャンプ）が展開されます。
          </div>
        </div>
      `;
    }
  },

  renderCurrentStep() {
    if (!this.currentSteps || this.currentSteps.length === 0) return;
    const st = this.currentSteps[this.currentIndex];
    if (!st) return;

    const isSpectate = (typeof MatchSeriesManager !== 'undefined' && MatchSeriesManager.isActive && MatchSeriesManager.mode === 'auto');
    const isScenario = (typeof ScenarioManager !== 'undefined' && ScenarioManager.isActive);
    const pAvatar = isScenario ? ScenarioManager.getCurrentAvatar() : null;

    const turnBadge = document.getElementById('replay-turn-badge');
    const actorName = document.getElementById('replay-actor-name');
    const actionDesc = document.getElementById('replay-action-desc');
    const branchIndicator = document.getElementById('replay-branch-indicator');
    const slider = document.getElementById('replay-seek-slider');
    const envBadge = document.getElementById('replay-field-env');

    if (turnBadge) turnBadge.textContent = `第 ${this.currentIndex + 1} / ${this.currentSteps.length} 手`;
    
    const isSeat1Actor = (st.player === 'player' || st.seat === 1);
    let actualActorName = st.playerCharName || st.player;
    if (isSeat1Actor) {
      if (isSpectate) {
        const pDef = assignedCharacters.player;
        actualActorName = pDef ? pDef.name : (st.playerCharName || '席1');
      } else {
        actualActorName = pAvatar ? `${pAvatar.shortName}（あなた）` : `${st.playerCharName || 'あなた'}（あなた）`;
      }
    }
    if (actorName) actorName.textContent = actualActorName;
    if (slider) slider.value = this.currentIndex + 1;

    const chosen = st.chosenMove || [];
    const isPass = !!st.isPass || chosen.length === 0;

    if (actionDesc) {
      if (isPass) {
        actionDesc.textContent = '❌ パス';
      } else {
        const cStr = chosen.map(c => (c?.isJoker || normalizeCardRank(c) === 'JOKER') ? '🃏JOKER' : `${normalizeCardSuit(c)}${normalizeCardRank(c)}`).join(' ');
        actionDesc.textContent = `🃏 「${cStr}」を打牌`;
      }
    }

    if (envBadge) {
      if (st.isRevolution && !st.isElevenBack) {
        envBadge.textContent = '🔥 革命中';
      } else if (!st.isRevolution && st.isElevenBack) {
        envBadge.textContent = '⚡ 11バック';
      } else if (st.isRevolution && st.isElevenBack) {
        envBadge.textContent = '🌀 革命+11バック';
      } else {
        envBadge.textContent = '⚜️ 平時';
      }
    }

    const branchInfo = this.branchIndices.find(b => b.index === this.currentIndex);
    if (branchIndicator) {
      branchIndicator.classList.toggle('is-hidden', !branchInfo);
      if (branchInfo) {
        branchIndicator.textContent = branchInfo.isBest ? '✨ 好手ハイライト' : '⚠️ 反省ハイライト';
        branchIndicator.className = branchInfo.isBest ? 'replay-branch-badge badge-best-move' : 'replay-branch-badge badge-mistake-move';
      }
    }

    ['top', 'left', 'right', 'bottom'].forEach(pos => {
      const seatEl = document.getElementById(`replay-seat-${pos}`);
      if (seatEl) seatEl.classList.remove('is-active-turn');
    });

    const activeSeatNum = st.seat || (PLAYERS.indexOf(st.player) + 1);
    if (activeSeatNum === 1) {
      const s = document.getElementById('replay-seat-bottom');
      if (s) s.classList.add('is-active-turn');
    } else if (activeSeatNum === 2) {
      const s = document.getElementById('replay-seat-left');
      if (s) s.classList.add('is-active-turn');
    } else if (activeSeatNum === 3) {
      const s = document.getElementById('replay-seat-top');
      if (s) s.classList.add('is-active-turn');
    } else if (activeSeatNum === 4) {
      const s = document.getElementById('replay-seat-right');
      if (s) s.classList.add('is-active-turn');
    }

    const handsNow = this.fullHandsSnapshot[this.currentIndex] || {
      seat_1: [], seat_2: [], seat_3: [], seat_4: []
    };

    const ep = this.currentEpisodes[this.selectedEpisodeIndex];
    const getSeatFoulType = (seatNum) => {
      if (!ep || !ep.seats) return null;
      const s = ep.seats.find(item => item.seat === seatNum);
      if (!s) return null;
      if (typeof foulPlayers !== 'undefined' && foulPlayers && foulPlayers[PLAYERS[seatNum - 1]]) {
        return foulPlayers[PLAYERS[seatNum - 1]];
      }
      return null;
    };

    const nameTop = document.getElementById('replay-name-top');
    const countTop = document.getElementById('replay-count-top');
    const handTop = document.getElementById('replay-hand-top');
    if (nameTop) nameTop.textContent = typeof getPlayerDisplayName === 'function' ? getPlayerDisplayName('cpu2', true) : 'CPU2';
    const topCards = handsNow.seat_3 || [];
    if (countTop) {
      const fType = getSeatFoulType(3);
      if (fType === '反則負け') {
        countTop.innerHTML = '<span class="replay-status-foul">⚠️ 反則負け</span>';
      } else if (fType === '都落ち') {
        countTop.innerHTML = '<span class="replay-status-capital-fall">🏛️ 都落ち</span>';
      } else {
        countTop.textContent = `残り ${topCards.length}枚`;
      }
    }
    this.renderSeatCardsOpen(handTop, topCards, activeSeatNum === 3 ? chosen : [], getSeatFoulType(3));

    const nameLeft = document.getElementById('replay-name-left');
    const countLeft = document.getElementById('replay-count-left');
    const handLeft = document.getElementById('replay-hand-left');
    if (nameLeft) nameLeft.textContent = typeof getPlayerDisplayName === 'function' ? getPlayerDisplayName('cpu1', true) : 'CPU1';
    const leftCards = handsNow.seat_2 || [];
    if (countLeft) {
      const fType = getSeatFoulType(2);
      if (fType === '反則負け') {
        countLeft.innerHTML = '<span class="replay-status-foul">⚠️ 反則負け</span>';
      } else if (fType === '都落ち') {
        countLeft.innerHTML = '<span class="replay-status-capital-fall">🏛️ 都落ち</span>';
      } else {
        countLeft.textContent = `残り ${leftCards.length}枚`;
      }
    }
    this.renderSeatCardsOpen(handLeft, leftCards, activeSeatNum === 2 ? chosen : [], getSeatFoulType(2));

    const nameRight = document.getElementById('replay-name-right');
    const countRight = document.getElementById('replay-count-right');
    const handRight = document.getElementById('replay-hand-right');
    if (nameRight) nameRight.textContent = typeof getPlayerDisplayName === 'function' ? getPlayerDisplayName('cpu3', true) : 'CPU3';
    const rightCards = handsNow.seat_4 || [];
    if (countRight) {
      const fType = getSeatFoulType(4);
      if (fType === '反則負け') {
        countRight.innerHTML = '<span class="replay-status-foul">⚠️ 反則負け</span>';
      } else if (fType === '都落ち') {
        countRight.innerHTML = '<span class="replay-status-capital-fall">🏛️ 都落ち</span>';
      } else {
        countRight.textContent = `残り ${rightCards.length}枚`;
      }
    }
    this.renderSeatCardsOpen(handRight, rightCards, activeSeatNum === 4 ? chosen : [], getSeatFoulType(4));

    const nameBottom = document.getElementById('replay-name-bottom');
    const countBottom = document.getElementById('replay-count-bottom');
    const handBottom = document.getElementById('replay-hand-cards');
    
    // 観戦モード時は「（あなた）」を付与しない
    let bottomDisplayName = 'あなた';
    if (isSpectate) {
      const pDef = assignedCharacters.player;
      bottomDisplayName = pDef ? pDef.name : '席1';
    } else if (pAvatar) {
      bottomDisplayName = `${pAvatar.shortName}（あなた）`;
    } else if (typeof getPlayerDisplayName === 'function') {
      bottomDisplayName = getPlayerDisplayName('player');
    }
    if (nameBottom) nameBottom.textContent = `${bottomDisplayName} の手札`;

    const bottomCards = handsNow.seat_1 || [];
    if (countBottom) {
      const fType = getSeatFoulType(1);
      if (fType === '反則負け') {
        countBottom.innerHTML = '<span class="replay-status-foul">⚠️ 反則負け</span>';
      } else if (fType === '都落ち') {
        countBottom.innerHTML = '<span class="replay-status-capital-fall">🏛️ 都落ち</span>';
      } else {
        countBottom.textContent = `残り ${bottomCards.length}枚`;
      }
    }

    if (handBottom) {
      handBottom.innerHTML = '';
      const fType = getSeatFoulType(1);
      if (bottomCards.length === 0) {
        if (fType === '反則負け') {
          handBottom.innerHTML = '<span style="font-size:11px; color:#f87171; font-weight:800;">⚠️ 反則負け（失格・大貧民確定）</span>';
        } else if (fType === '都落ち') {
          handBottom.innerHTML = '<span style="font-size:11px; color:#ffd700; font-weight:800;">🏛️ 都落ち（大貧民転落・離脱）</span>';
        } else {
          handBottom.innerHTML = '<span style="font-size:11px; color:#ffd700; font-weight:800;">👑 上がり！</span>';
        }
      } else {
        bottomCards.forEach(c => {
          if (!c) return;
          const isThisPlayed = (activeSeatNum === 1) && chosen.some(pc => isSameCard(pc, c));
          handBottom.appendChild(this.createRoyalCardEl(c, isThisPlayed, false));
        });
        if (fType === '都落ち') {
          const foulOverlay = document.createElement('div');
          foulOverlay.className = 'replay-foul-overlay';
          foulOverlay.innerHTML = '<span class="replay-status-capital-fall">🏛️ 都落ち離脱（手札保持）</span>';
          handBottom.appendChild(foulOverlay);
        } else if (fType === '反則負け') {
          const foulOverlay = document.createElement('div');
          foulOverlay.className = 'replay-foul-overlay';
          foulOverlay.innerHTML = '<span class="replay-status-foul">⚠️ 反則負け失格</span>';
          handBottom.appendChild(foulOverlay);
        }
      }
    }

    const fieldCardsEl = document.getElementById('replay-field-cards');
    const actionActor = document.getElementById('replay-action-actor');
    const actionCards = document.getElementById('replay-action-cards');

    if (fieldCardsEl) {
      fieldCardsEl.innerHTML = '';
      const fCards = st.fieldCards || [];
      if (fCards.length === 0) {
        fieldCardsEl.innerHTML = '<span style="color:#64748b; font-size:11px;">(場にカードなし・親番)</span>';
      } else {
        fCards.forEach(c => {
          if (c) fieldCardsEl.appendChild(this.createRoyalCardEl(c, false, false));
        });
      }
    }

    if (actionActor) actionActor.textContent = `【${actualActorName}】`;
    if (actionCards) {
      if (isPass) {
        actionCards.innerHTML = '<span style="color:#94a3b8; font-size:11px;">パス を選択</span>';
      } else {
        const cStr = chosen.map(c => (c?.isJoker || normalizeCardRank(c) === 'JOKER') ? '🃏JOKER' : `${normalizeCardSuit(c)}${normalizeCardRank(c)}`).join(' ');
        actionCards.innerHTML = `<span style="color:#ffd700; font-size:11.5px;">${cStr}</span> を打牌`;
      }
    }

    const advisorText = document.getElementById('replay-advisor-text');
    const evalRate = document.getElementById('replay-eval-rate');
    const chronicle = this.macroWarChronicle;

    if (evalRate) {
      const myRemLen = bottomCards.length;
      const enemyRemLens = [topCards.length, leftCards.length, rightCards.length].filter(l => l > 0);
      const minEnemyLen = enemyRemLens.length > 0 ? Math.min(...enemyRemLens) : 99;

      if (myRemLen === 0) {
        evalRate.textContent = '戦況: 👑 1位ゴール達成';
      } else if (myRemLen <= 2 && minEnemyLen >= 4) {
        evalRate.textContent = '戦況: 👑 独走態勢';
      } else if (myRemLen <= minEnemyLen) {
        evalRate.textContent = '戦況: 🔥 首位リード';
      } else if (minEnemyLen <= 2 && myRemLen >= 5) {
        evalRate.textContent = '戦況: 🛡️ 危機的防衛';
      } else {
        evalRate.textContent = '戦況: ⚖️ 拮抗推移';
      }
    }

    let macroHeaderHtml = '';
    if (chronicle) {
      const crownIcon = chronicle.isWin ? '👑' : (this.playerFinalRank === 2 ? '🥈' : '📜');
      const resultColor = chronicle.isWin ? '#ffd700' : (this.playerFinalRank === 2 ? '#38bdf8' : '#67e8f9');
      macroHeaderHtml = `
        <div style="text-align: left; background: rgba(10, 16, 26, 0.88); border: 1px solid rgba(212, 175, 55, 0.45); border-radius: 5px; padding: 4px 8px; margin-bottom: 4px; font-size: 11px; line-height: 1.4;">
          <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid rgba(212,175,55,0.3); padding-bottom:2px; margin-bottom:3px;">
            <span style="font-weight:bold; color:${resultColor}; font-size:11.5px;">${crownIcon} 宮廷大占勝師の戦記総括（第 ${this.selectedEpisodeIndex + 1} 試合 / 【${chronicle.rankTitle}】確定）</span>
            <div style="display:flex; align-items:center; gap:6px;">
              ${chronicle.forceMajeureBadge || ''}
              <span style="color:#94a3b8; font-size:10px;">総手数: ${chronicle.totalTurns}手</span>
            </div>
          </div>

          <div style="margin-bottom:3px;">
            <div style="color:#ffd700; font-weight:bold;">【初期手札の運命】</div>
            <div style="color:#e2e8f0;">　${chronicle.potentialDesc}</div>
          </div>

          <div style="margin-bottom:3px;">
            <div style="color:#f87171; font-weight:bold;">${chronicle.threatTitle}</div>
            <div style="color:#e2e8f0;">　${chronicle.threatHtml}</div>
          </div>

          <div style="margin-bottom:3px;">
            <div style="color:#38bdf8; font-weight:bold;">【勝敗を分けた最大の山場】</div>
            <div style="color:#e2e8f0;">　${chronicle.turningHtml}</div>
          </div>

          ${chronicle.isWin ? `
          <div style="margin-bottom:3px;">
            <div style="color:#4ade80; font-weight:bold;">【終盤の詰み】</div>
            <div style="color:#e2e8f0;">　${chronicle.finishText}</div>
          </div>` : ''}

          ${chronicle.prescriptionHtml ? `
          <div style="margin-bottom:3px; background:rgba(212,175,55,0.12); border:1px solid rgba(212,175,55,0.45); border-radius:4px; padding:3px 6px;">
            <div style="color:#f59e0b; font-weight:bold;">👑 【大富豪戴冠への処方箋（もしものIF分岐）】</div>
            <div style="color:#fffadb; margin-top:1px;">　${chronicle.prescriptionHtml}</div>
          </div>` : ''}

          <div style="margin-top:3px; border-top:1px dashed rgba(212,175,55,0.25); padding-top:2px;">
            <div style="color:#ffd700; font-weight:bold;">🏛️ 天意の総評:</div>
            <div style="color:#fff3a8;">　${chronicle.summaryText}</div>
          </div>
        </div>
      `;
    }

    if (branchInfo) {
      if (advisorText) {
        const titleColor = branchInfo.isBest ? '#ffd700' : '#ff6b6b';
        advisorText.innerHTML = `
          ${macroHeaderHtml}
          <div style="text-align: left; margin-top: 3px; background: rgba(0,0,0,0.4); padding: 5px 8px; border-radius: 4px; border-left: 3px solid ${titleColor};">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span style="color:${titleColor}; font-weight:bold; font-size:11.5px;">${branchInfo.title}</span>
              <button type="button" class="btn btn-sub btn-inline-jump" onclick="ReplayManager.jumpToStep(${branchInfo.index})">👉 この手番 (${branchInfo.index + 1}) へ</button>
            </div>
            <div style="color:#e2e8f0; font-size:11px; line-height:1.4; margin-top: 2px;">　${branchInfo.reason}</div>
          </div>
        `;
      }
    } else {
      if (advisorText) {
        let stepText = '';
        if (isSeat1Actor) {
          const isRevNow = (st.isRevolution !== st.isElevenBack);
          const stepCounting = this.analyzeCountingAtStep(this.currentIndex, bottomCards, isRevNow);

          if (stepCounting.adviceType === 'PROMOTED_HIGHEST') {
            stepText = `場に出た2やJOKERの消化により、手札の【${stepCounting.cardKeyName}】が誰にも返されない『絶対最強札』に昇格しています。親権奪取の最大の武器です。`;
          } else if (stepCounting.adviceType === 'REVERSE_PROMOTED_HIGHEST') {
            stepText = `強弱反転中につき、手札の低ランク札【${stepCounting.cardKeyName}】が『逆転最強札』となっています。`;
          } else if (this.handPotential === 'HARD' && this.playerFinalRank <= 3) {
            stepText = '過酷な手札を冷静に受け流し、大貧民転落を回避する見事な損切り巧者の立ち回りです。';
          } else if (chronicle && chronicle.isWin) {
            stepText = '手札の巡りと盤面の呼吸が合致しています。詰みを見据えた盤石のカード選択です。';
          } else {
            stepText = '場の枚数と残存カードの強弱を測りつつ、次なる好機を窺う立ち回りです。';
          }
        } else {
          stepText = isPass ? `${actualActorName} は出せる手がないか、後半を見据えてパスを選択しました。` : `${actualActorName} は手札の圧縮または親権奪取を狙った打牌を行いました。`;
        }

        advisorText.innerHTML = `
          ${macroHeaderHtml}
          <div style="text-align: left; font-size:11px; color:#e2e8f0; line-height:1.4; margin-top:2px;">
            <div style="color:#93c5fd; font-weight:bold;">【第 ${this.currentIndex + 1} 手：カード選択鑑定（${actualActorName}）】</div>
            <div>　${stepText}</div>
          </div>
        `;
      }
    }
    if (typeof updateFullscreenButtonsUI === 'function') {
      updateFullscreenButtonsUI();
    }
  },

  renderSeatCardsOpen(containerEl, cards, chosen, foulType = null) {
    if (!containerEl) return;
    containerEl.innerHTML = '';
    if (!cards || cards.length === 0) {
      if (foulType === '反則負け') {
        containerEl.innerHTML = '<span style="font-size:9.5px; color:#f87171; font-weight:800;">⚠️ 反則負け</span>';
      } else if (foulType === '都落ち') {
        containerEl.innerHTML = '<span style="font-size:9.5px; color:#ffd700; font-weight:800;">🏛️ 都落ち</span>';
      } else {
        containerEl.innerHTML = '<span style="font-size:9.5px; color:#ffd700; font-weight:800;">👑 上がり！</span>';
      }
      return;
    }

    cards.forEach(c => {
      const isThisPlayed = chosen && chosen.some(pc => isSameCard(pc, c));
      containerEl.appendChild(this.createRoyalCardEl(c, isThisPlayed, true));
    });

    if (foulType === '都落ち') {
      const foulOverlay = document.createElement('div');
      foulOverlay.className = 'replay-foul-overlay';
      foulOverlay.innerHTML = '<span class="replay-status-capital-fall">🏛️ 都落ち離脱</span>';
      containerEl.appendChild(foulOverlay);
    } else if (foulType === '反則負け') {
      const foulOverlay = document.createElement('div');
      foulOverlay.className = 'replay-foul-overlay';
      foulOverlay.innerHTML = '<span class="replay-status-foul">⚠️ 反則負け失格</span>';
      containerEl.appendChild(foulOverlay);
    }
  },

  createRoyalCardEl(card, isPlayed = false, isMini = false) {
    const el = document.createElement('div');
    if (!card) return el;

    const isJoker = !!card.isJoker || normalizeCardRank(card) === 'JOKER';
    const miniClass = isMini ? ' is-mini-seat' : '';
    const playedClass = isPlayed ? ' is-played' : '';

    if (isJoker) {
      const isSun = (card.jokerId === 'J1' || normalizeCardSuit(card) === '★');
      const jType = isSun ? 'joker-sun' : 'joker-moon';
      const jIcon = isSun ? '🃏' : '🎭';
      el.className = `replay-card ${jType}${miniClass}${playedClass}`;
      el.innerHTML = `
        <div class="replay-card-top">
          <span class="replay-card-suit">${isSun ? '★' : '☆'}</span>
          <span class="replay-card-rank">JOKER</span>
        </div>
        <span class="replay-card-center-icon">${jIcon}</span>
      `;
    } else {
      const suitSym = normalizeCardSuit(card) || '♠';
      const disp = normalizeCardRank(card) || '3';
      const sClass = (suitSym === '♥') ? 'heart' : (suitSym === '♦' ? 'diamond' : (suitSym === '♣' ? 'club' : 'spade'));
      el.className = `replay-card ${sClass}${miniClass}${playedClass}`;
      el.innerHTML = `
        <div class="replay-card-top">
          <span class="replay-card-suit">${suitSym}</span>
          <span class="replay-card-rank">${disp}</span>
        </div>
        <div class="replay-card-watermark">${suitSym}</div>
      `;
    }

    return el;
  },

  jumpToStep(stepIdx) {
    if (typeof soundMgr !== 'undefined') soundMgr.playSelect();
    if (this.selectedEpisodeIndex === -1) return;
    if (stepIdx >= 0 && stepIdx < this.currentSteps.length) {
      this.currentIndex = stepIdx;
      this.renderCurrentStep();
    }
  },

  next() {
    if (this.selectedEpisodeIndex === -1) return;
    if (this.currentIndex < this.currentSteps.length - 1) {
      this.currentIndex++;
      this.renderCurrentStep();
    } else {
      this.stopAutoPlay();
    }
  },

  prev() {
    if (this.selectedEpisodeIndex === -1) return;
    if (this.currentIndex > 0) {
      this.currentIndex--;
      this.renderCurrentStep();
    }
  },

  first() {
    if (this.selectedEpisodeIndex === -1) return;
    this.currentIndex = 0;
    this.renderCurrentStep();
  },

  last() {
    if (this.selectedEpisodeIndex === -1) return;
    this.currentIndex = Math.max(0, this.currentSteps.length - 1);
    this.renderCurrentStep();
  },

  jumpToBranch() {
    if (typeof soundMgr !== 'undefined') soundMgr.playSelect();
    if (this.selectedEpisodeIndex === -1) return;

    const advisorText = document.getElementById('replay-advisor-text');

    if (this.branchIndices.length === 0) {
      if (advisorText) {
        const diag = this.matchDiagnosis;
        const msg = (diag && diag.category === 'A_FORCE_MAJEURE')
          ? '🏛️ 【宮廷の託宣】本局は相手の圧倒的速度による完全な不可抗力であり、反省すべき悪手はありません。全員が手札に応じた堅実な立ち回りを行った試合でした。'
          : '🏛️ 【宮廷の託宣】本局は大きな失着（悪手）はなく、全員が手札に応じたセオリー通りの立ち回りを行った極めて堅実な局でした。';

        advisorText.innerHTML = `
          <div style="text-align: left; background: rgba(10, 16, 26, 0.92); border: 1px solid rgba(212, 175, 55, 0.45); border-radius: 5px; padding: 6px 10px; margin-bottom: 4px; font-size: 11.5px; line-height: 1.45; color: #fffadb;">
            <div style="color: #ffd700; font-weight: bold; border-bottom: 1px solid rgba(212, 175, 55, 0.3); padding-bottom: 2px; margin-bottom: 3px;">
              🎯 好手・反省手ハイライトの検証
            </div>
            <div>${msg}</div>
          </div>
        `;
      }
      return;
    }

    const nextBranch = this.branchIndices.find(b => b.index > this.currentIndex);
    if (nextBranch) {
      this.currentIndex = nextBranch.index;
    } else {
      this.currentIndex = this.branchIndices[0].index;
    }
    this.renderCurrentStep();
  },

  toggleAutoPlay() {
    if (this.selectedEpisodeIndex === -1) return;
    if (this.isPlaying) {
      this.stopAutoPlay();
    } else {
      this.startAutoPlay();
    }
  },

  startAutoPlay() {
    if (this.selectedEpisodeIndex === -1) return;
    this.isPlaying = true;
    const playBtn = document.getElementById('btn-replay-play');
    if (playBtn) playBtn.textContent = '⏸ 一時停止';

    if (this.currentIndex >= this.currentSteps.length - 1) {
      this.currentIndex = 0;
    }

    this.autoPlayTimer = setInterval(() => {
      if (this.currentIndex < this.currentSteps.length - 1) {
        this.next();
      } else {
        this.stopAutoPlay();
      }
    }, 1200);
  },

  stopAutoPlay() {
    this.isPlaying = false;
    if (this.autoPlayTimer) {
      clearInterval(this.autoPlayTimer);
      this.autoPlayTimer = null;
    }
    const playBtn = document.getElementById('btn-replay-play');
    if (playBtn) playBtn.textContent = '▶ 再生';
  },

  closeModal() {
    if (typeof soundMgr !== 'undefined') soundMgr.playDeselect();
    this.stopAutoPlay();
    const m = document.getElementById('replay-modal');
    if (m) m.classList.remove('active');
    this.restorePreviousModal();
    if (typeof isFullscreenToggling !== 'undefined') isFullscreenToggling = false;
    if (typeof updateFullscreenButtonsUI === 'function') {
      updateFullscreenButtonsUI();
    }
  }
};

/* ============================================================
 * 3. 試合データ詳細ログビューア
 * ============================================================ */
let currentViewerEpisodeIndex = 0;
async function openUnifiedLogViewer() {
  if (typeof soundMgr !== 'undefined') soundMgr.playSelect();

  if (!AIDataLogger || !AIDataLogger.episodeLogs || AIDataLogger.episodeLogs.length === 0) {
    alert('対戦データがまだありません。\n「練習モード」または「観戦モード」を実行してください。');
    return;
  }

  currentViewerEpisodeIndex = AIDataLogger.episodeLogs.length - 1;
  updateLogViewerUI();
  document.getElementById('log-viewer-modal').classList.add('active');
  if (typeof updateFullscreenButtonsUI === 'function') {
    updateFullscreenButtonsUI();
  }
}

function updateLogViewerUI() {
  if (!AIDataLogger || !AIDataLogger.episodeLogs) return;
  const episodes = AIDataLogger.episodeLogs;
  if (episodes.length === 0) return;

  if (currentViewerEpisodeIndex < 0) currentViewerEpisodeIndex = 0;
  if (currentViewerEpisodeIndex >= episodes.length) currentViewerEpisodeIndex = episodes.length - 1;

  const ep = episodes[currentViewerEpisodeIndex];
  const selectEl = document.getElementById('log-game-select');
  const prevBtn = document.getElementById('btn-log-prev');
  const nextBtn = document.getElementById('btn-log-next');
  const summaryEl = document.getElementById('log-episode-summary');
  const tableWrap = document.getElementById('modal-step-table-wrap');

  const getModeLabel = (p) => {
    if (p === 'SERIES_MANUAL') return '⚔️ 練習モード';
    if (p === 'SERIES_AUTO') return '🤖 観戦モード';
    if (p === 'SCENARIO_BATTLE') return '📜 シナリオ';
    if (p === 'MANUAL_GAME') return '👤 手動対戦';
    if (p === 'OBSERVE_AUTO') return '🤖 自動観戦';
    return p || '対戦';
  };

  if (selectEl) {
    selectEl.innerHTML = episodes.map((e, idx) =>
      `<option value="${idx}" ${idx === currentViewerEpisodeIndex ? 'selected' : ''}>試合 ${idx + 1} / ${episodes.length} [${getModeLabel(e.pattern)}]</option>`
    ).join('');
  }

  if (prevBtn) prevBtn.disabled = (currentViewerEpisodeIndex === 0);
  if (nextBtn) nextBtn.disabled = (currentViewerEpisodeIndex === episodes.length - 1);

  if (summaryEl && ep.seats) {
    const rankSortedSeats = [...ep.seats].sort((a, b) => a.finalRank - b.finalRank);
    summaryEl.innerHTML = `
      <div><strong>🏆 決着結果:</strong> ${rankSortedSeats.map(s => `<span style="color:#ffd700; font-weight:800;">${s.finalRank}位:</span> ${s.charName} (席${s.seat})`).join(' ｜ ')}</div>
      <div><span style="color:#fff3a8; font-family:'Cinzel',serif; font-weight:800;">総手数: ${ep.totalTurns}手</span></div>
    `;
  }

  const steps = AIDataLogger.getStepsByGameId(ep.gameId);
  if (!tableWrap) return;

  if (steps.length === 0) {
    tableWrap.innerHTML = '<div style="padding:18px; text-align:center; color:#8c9ba5;">手番データがありません。</div>';
    return;
  }

  const renderMiniCardTokens = (cards) => {
    if (!cards || cards.length === 0) return '';
    return `<div class="mini-cards-wrap">${cards.map(c => {
      if (c.isJoker || normalizeCardRank(c) === 'JOKER') {
        const jId = c.jokerId || (normalizeCardSuit(c) === '★' ? 'J1' : 'J2');
        const tokenClass = (jId === 'J1') ? 'token-joker-sun' : 'token-joker-moon';
        return `<span class="mini-card-token ${tokenClass}">${normalizeCardSuit(c) || '★'}JOKER</span>`;
      }
      const s = normalizeCardSuit(c);
      let suitClass = 'token-spade';
      if (s === '♥') suitClass = 'token-heart';
      else if (s === '♦') suitClass = 'token-diamond';
      else if (s === '♣') suitClass = 'token-club';
      return `<span class="mini-card-token ${suitClass}">${s}${normalizeCardRank(c)}</span>`;
    }).join('')}</div>`;
  };

  let thtml = `
    <table class="step-table">
      <thead>
        <tr>
          <th style="text-align:center; width: 48px;">手数</th>
          <th style="text-align:center; width: 44px;">座席</th>
          <th>キャラクター</th>
          <th style="text-align:center; width: 52px;">種別</th>
          <th style="text-align:center; width: 60px;">残手札</th>
          <th>場のカード</th>
          <th>選択手 (打牌/パス)</th>
          <th style="text-align:center; width: 84px; background:#1b2838; color:#ffd700;">確定順位</th>
        </tr>
      </thead>
      <tbody>
  `;

  steps.forEach(st => {
    const cardTokensHtml = st.chosenMove && st.chosenMove.length > 0
      ? renderMiniCardTokens(st.chosenMove)
      : '<span class="step-pass-badge">パス</span>';

    const fieldTokensHtml = st.fieldCards && st.fieldCards.length > 0
      ? renderMiniCardTokens(st.fieldCards)
      : '<span style="color:#64748b; font-size:10px;">(場なし)</span>';

    const rankBadge = `<span class="step-rank-badge srb-${st.finalRank}">${st.finalRank}位 (${st.rankTitle})</span>`;
    const isHuman = (st.isManual === true);
    const actorBadge = isHuman
      ? `<span class="step-actor-badge step-actor-human">👤 手動</span>`
      : `<span class="step-actor-badge step-actor-ai">🤖 AI</span>`;

    const rowBg = isHuman ? ' style="background:rgba(212,175,55,0.07);"' : '';

    thtml += `
      <tr${rowBg}>
        <td style="text-align:center; color:#94a3b8; font-family:'JetBrains Mono',monospace;">#${st.turnNumber}</td>
        <td style="text-align:center; font-weight:bold; color:#fff3a8;">席${st.seat}</td>
        <td><strong style="color:${isHuman ? '#ffd700' : '#e2e8f0'};">${st.playerCharName || st.playerChar}</strong></td>
        <td style="text-align:center;">${actorBadge}</td>
        <td style="text-align:center; font-weight:700; color:#fffadb;">${st.hand ? st.hand.length : 0}枚</td>
        <td>${fieldTokensHtml}</td>
        <td>${cardTokensHtml}</td>
        <td style="text-align:center; background:rgba(212,175,55,0.06);">${rankBadge}</td>
      </tr>
    `;
  });

  thtml += `</tbody></table>`;
  tableWrap.innerHTML = thtml;
}
