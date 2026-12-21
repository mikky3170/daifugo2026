/* ====================================================================
 * ROYAL DAIFUGO - opening.js
 * [Version: v4.1.7 - オープニング・プロローグ演出専任モジュール]
 * ※ファイル先頭（1行目）から末尾まで完全全文出力
 * ==================================================================== */

/* ============================================================
 * 統合オープニングマネージャー (OpeningManager)
 * ============================================================ */
const OpeningManager = {
  STORAGE_KEY: 'royalLastOpeningSeenTime',
  ONE_WEEK_MS: 7 * 24 * 60 * 60 * 1000,
  currentStep: 0,
  totalSteps: 5,
  autoTimer: null,
  carouselTimer: null,
  bgmAudio: null,
  isAudioPlaying: false,
  hasRequestedFullscreen: false,
  isOpen: false,

  SCRIPT_DATA: {
    1: [
      { role: "勝機まで牙を隠す、重鎮の温存術", quote: "焦るな……最強の札は、最後に切るものだ。" },
      { role: "王者の威厳・冷徹なる盤面支配", quote: "我が宮廷の掟、容易く破れると思うなよ。" },
      { role: "愚直一徹・最弱札からの正攻法", quote: "小細工はいらぬ！弱い札から正々堂々と攻めるのみ！" },
      { role: "優雅なるパス・無駄な消耗の回避", quote: "無理な小競り合いは美しくない。ここは引かせていただくよ。" },
      { role: "算盤の駆け引き・鉄壁のペア構築", quote: "札は単発で捨てちゃ損。ペアで揃えてこそ価値が出るのさ！" },
      { role: "天地逆転・一撃必殺の革命魔", quote: "強者が勝つ時代は終わりだ……すべてをひっくり返してやる！" }
    ],
    2: [
      { role: "次代を担う俊英・電光石火の読み", quote: "父上の時代は終わった。この盤面、僕が支配してみせる！" },
      { role: "宮廷政治の真髄・冷徹な手札管理", quote: "あなたの手札、すべてお見通しよ。無駄なあがきはおやめなさい。" },
      { role: "深謀遠慮・場に出た札の完全記録", quote: "あの札がもう出尽くしたなら……私の勝ち筋はここにある。" },
      { role: "絶望を超越せし、王族最強の到達点", quote: "幾多の敗北を越えてきた。貴様の次の一手、すべて看破したぞ。" }
    ],
    3: [
      { role: "あなたの分身・華麗なる支配", isHero: false, quote: "ふふ、そんな熱い視線を向けられたら……全部奪いたくなっちゃうわ。" },
      { role: "あなたの分身・若き天才の知謀", isHero: false, quote: "盤面を支配する理は、僕の手の中にある。" },
      { role: "あなたの分身・底知れぬ直感", isHero: false, quote: "カードの声が聞こえる……あなたの次の一手もね。" },
      { role: "あなたの分身・百戦錬磨の勝負勘", isHero: false, quote: "小細工はいらねぇ。修羅場をくぐった数がモノを言うのさ。" },
      { role: "あなたの分身・おてんば策士の奇襲", isHero: false, quote: "ふふん！ シャーロットちゃんに勝てると思ってんの？ 負けないんだから！" },
      { role: "あなたの分身・狂気の論理方程式", isHero: false, quote: "ククク……勝利の方程式は完成している。実験を開始しよう！" },
      { role: "立ちはだかる覇王・天下布武の連打", isHero: true, quote: "8切りで親を奪い、一気に畳み掛ける！天下を獲る札は揃うた！" },
      { role: "神話の頂点・原初の英雄王", isHero: true, quote: "上がりを狙うなど片腹痛い！王の宝物庫の前にひれ伏すがよい！" },
      { role: "法家統制・徹底した手札圧縮", isHero: true, quote: "法に従い整然と札を刈り取る。天下統一の盤面を見よ。" },
      { role: "完全傾聴・大調和カウンター", isHero: true, quote: "和を以て貴しと為す……だがジョーカー単騎には容赦せぬ。" },
      { role: "不敗の重装ファランクス進軍", isHero: true, quote: "我が進軍を遮る壁などない！最短の手数で駆け抜けてみせよう！" }
    ]
  },

  trackPointers: { 1: 1, 2: 1, 3: 1 },

  checkShouldAutoPlay() {
    try {
      const lastSeen = localStorage.getItem(this.STORAGE_KEY);
      const now = Date.now();
      if (!lastSeen || (now - parseInt(lastSeen, 10) > this.ONE_WEEK_MS)) {
        return true;
      }
    } catch (e) {}
    return false;
  },

  initOpening() {
    this.createGoldSpecks();
    this.setupEvents();

    if (this.checkShouldAutoPlay()) {
      this.openOpening();
    }
  },

  openOpening() {
    this.isOpen = true;
    this.currentStep = 0;
    this.hasRequestedFullscreen = false;

    const screen = document.getElementById('screen-opening');
    if (screen) {
      screen.classList.remove('is-hidden');
    }

    if (typeof bgmMgr !== 'undefined' && bgmMgr) {
      bgmMgr.setCharSelectPhase(false);
      if (bgmMgr.audioA) bgmMgr.audioA.pause();
      if (bgmMgr.audioB) bgmMgr.audioB.pause();
    }

    this.renderStep(0);
    if (typeof updateFullscreenButtonsUI === 'function') {
      updateFullscreenButtonsUI();
    }
  },

  startBgm() {
    if (this.isAudioPlaying) return;
    if (typeof isSoundMuted !== 'undefined' && isSoundMuted) return;

    if (!this.bgmAudio) {
      this.bgmAudio = new Audio();
      this.bgmAudio.loop = true;
      this.bgmAudio.volume = 0.55;

      const candidates = ['bgm_opening.mp3', 'bgm-opening.mp3', 'bgm_normal.mp3'];
      let cursor = 0;

      const tryPlay = () => {
        if (cursor >= candidates.length) return;
        this.bgmAudio.src = candidates[cursor];
        this.bgmAudio.play().then(() => {
          this.isAudioPlaying = true;
          this.updatePrompt();
        }).catch(err => {
          cursor++;
          if (cursor < candidates.length) {
            tryPlay();
          } else {
            console.warn('初回BGM自動再生ブロック:', err);
          }
        });
      };

      tryPlay();
    } else {
      this.bgmAudio.play().then(() => {
        this.isAudioPlaying = true;
        this.updatePrompt();
      }).catch(() => {});
    }
  },

  tryFullscreen() {
    if (this.hasRequestedFullscreen) return;
    this.hasRequestedFullscreen = true;
    try {
      const docEl = document.documentElement;
      const req = docEl.requestFullscreen || docEl.webkitRequestFullscreen || docEl.mozRequestFullScreen || docEl.msRequestFullscreen;
      if (req && typeof isFullscreenActive === 'function' && !isFullscreenActive()) {
        req.call(docEl).catch(() => {});
      }
    } catch (e) {}
  },

  createGoldSpecks() {
    const box = document.getElementById('opening-stage-box');
    if (!box) return;
    for (let i = 0; i < 30; i++) {
      const s = document.createElement('div');
      s.className = 'gold-speck';
      const sz = Math.floor(Math.random() * 5) + 3;
      s.style.width = `${sz}px`;
      s.style.height = `${sz}px`;
      s.style.left = `${Math.random() * 98}%`;
      s.style.animationDuration = `${(Math.random() * 3 + 3.8)}s`;
      s.style.animationDelay = `${(Math.random() * 4)}s`;
      box.appendChild(s);
    }
  },

  shiftCarousel(actId) {
    const rail = document.getElementById(`rail-act-${actId}`);
    if (!rail) return;
    const cards = rail.querySelectorAll('.plaque-box');
    const total = cards.length;
    if (total < 3) return;

    this.trackPointers[actId] = (this.trackPointers[actId] + 1) % total;
    const center = this.trackPointers[actId];
    const left = (center - 1 + total) % total;
    const right = (center + 1) % total;

    cards.forEach((card, idx) => {
      card.classList.remove('pos-left', 'pos-center', 'pos-right', 'pos-back');
      if (idx === center) card.classList.add('pos-center');
      else if (idx === left) card.classList.add('pos-left');
      else if (idx === right) card.classList.add('pos-right');
      else card.classList.add('pos-back');
    });

    const dataArr = this.SCRIPT_DATA[actId];
    if (dataArr && dataArr[center]) {
      const rEl = document.getElementById(`role-act-${actId}`);
      const qEl = document.getElementById(`quote-act-${actId}`);
      if (rEl && qEl) {
        rEl.style.opacity = '0';
        qEl.style.opacity = '0';
        setTimeout(() => {
          rEl.textContent = dataArr[center].role;
          if (dataArr[center].isHero) rEl.classList.add('hero-rival');
          else rEl.classList.remove('hero-rival');
          qEl.textContent = dataArr[center].quote;
          rEl.style.opacity = '1';
          qEl.style.opacity = '1';
        }, 220);
      }
    }
  },

  launchCarousel(actId) {
    this.stopCarousel();
    if (actId < 1 || actId > 3) return;
    this.carouselTimer = setInterval(() => {
      this.shiftCarousel(actId);
    }, 4800);
  },

  stopCarousel() {
    if (this.carouselTimer) {
      clearInterval(this.carouselTimer);
      this.carouselTimer = null;
    }
  },

  updatePrompt() {
    const pr = document.getElementById('opening-guide-text');
    if (!pr) return;
    if (this.currentStep === 4) {
      pr.textContent = '👑 入城するかタップで最初へ ↺';
    } else if (!this.isAudioPlaying) {
      pr.textContent = 'タップして開宴 ＆ 次へ ▼';
    } else {
      pr.textContent = 'TAP / クリックで進む ▼';
    }
  },

  renderStep(idx) {
    if (idx < 0 || idx >= this.totalSteps) return;
    this.currentStep = idx;

    for (let i = 0; i < this.totalSteps; i++) {
      const sc = document.getElementById(`opening-act-${i}`);
      if (sc) sc.classList.toggle('active', i === this.currentStep);
    }

    const dots = document.querySelectorAll('.opening-dot-item');
    dots.forEach((dot, i) => {
      dot.classList.toggle('active', i === this.currentStep);
    });

    if (this.currentStep >= 1 && this.currentStep <= 3) {
      this.launchCarousel(this.currentStep);
    } else {
      this.stopCarousel();
    }

    this.updatePrompt();
    this.scheduleNext();
  },

  advanceStep() {
    this.startBgm();
    this.tryFullscreen();
    if (this.currentStep < this.totalSteps - 1) {
      this.renderStep(this.currentStep + 1);
    } else {
      this.renderStep(0);
    }
  },

  scheduleNext() {
    if (this.autoTimer) clearTimeout(this.autoTimer);
    let wait = 11000;
    if (this.currentStep === 0) wait = 9000;
    else if (this.currentStep === 4) wait = 12000;
    this.autoTimer = setTimeout(() => this.advanceStep(), wait);
  },

  exitToGame() {
    if (this.autoTimer) clearTimeout(this.autoTimer);
    this.stopCarousel();
    this.isOpen = false;

    try {
      localStorage.setItem(this.STORAGE_KEY, String(Date.now()));
    } catch (e) {}

    if (this.bgmAudio) {
      try {
        this.bgmAudio.pause();
        this.bgmAudio.currentTime = 0;
      } catch (e) {}
    }
    this.isAudioPlaying = false;

    const screen = document.getElementById('screen-opening');
    if (screen) {
      screen.classList.add('is-hidden');
    }

    if (typeof isFullscreenToggling !== 'undefined') isFullscreenToggling = false;
    if (typeof updateFullscreenButtonsUI === 'function') {
      updateFullscreenButtonsUI();
    }

    if (typeof bgmMgr !== 'undefined' && bgmMgr && (typeof isSoundMuted === 'undefined' || !isSoundMuted)) {
      bgmMgr.setBattleBaseSrc('bgm_normal.mp3');
      bgmMgr.setCharSelectPhase(true);
    }
  },

  setupEvents() {
    const box = document.getElementById('opening-stage-box');
    if (!box) return;
    box.addEventListener('click', (e) => {
      if (!this.isOpen) return;
      if (e.target && (e.target.id === 'btn-enter-palace' || e.target.closest('#btn-enter-palace'))) return;
      if (e.target.closest('.plaque-box')) {
        e.stopPropagation();
        this.startBgm();
        this.tryFullscreen();
        if (this.currentStep >= 1 && this.currentStep <= 3) {
          this.shiftCarousel(this.currentStep);
          this.launchCarousel(this.currentStep);
        }
        return;
      }
      this.advanceStep();
    });

    const btnSkip = document.getElementById('btn-skip-gate');
    if (btnSkip) {
      btnSkip.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof soundMgr !== 'undefined') soundMgr.playSelect();
        this.exitToGame();
      });
    }

    const btnEnter = document.getElementById('btn-enter-palace');
    if (btnEnter) {
      btnEnter.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof soundMgr !== 'undefined') soundMgr.playWin();
        this.exitToGame();
      });
    }

    const startPrompt = document.getElementById('opening-start-prompt');
    if (startPrompt) {
      startPrompt.addEventListener('click', (e) => {
        e.stopPropagation();
        this.startBgm();
        this.tryFullscreen();
        this.advanceStep();
      });
    }

    const dots = document.querySelectorAll('.opening-dot-item');
    dots.forEach(dot => {
      dot.addEventListener('click', (e) => {
        e.stopPropagation();
        this.startBgm();
        this.tryFullscreen();
        const target = parseInt(dot.getAttribute('data-step'), 10);
        this.renderStep(target);
      });
    });

    const prologueBtn = document.getElementById('btn-open-prologue');
    if (prologueBtn) {
      prologueBtn.onclick = () => {
        if (typeof soundMgr !== 'undefined') soundMgr.playSelect();
        this.openOpening();
      };
    }

    document.addEventListener('visibilitychange', () => {
      if (!this.isOpen) return;
      if (document.hidden) {
        if (this.autoTimer) clearTimeout(this.autoTimer);
        this.stopCarousel();
        if (this.bgmAudio) { try { this.bgmAudio.pause(); } catch (e) {} }
      } else {
        this.scheduleNext();
        if (this.currentStep >= 1 && this.currentStep <= 3) this.launchCarousel(this.currentStep);
        if (this.bgmAudio && this.isAudioPlaying && (typeof isSoundMuted === 'undefined' || !isSoundMuted)) {
          try { this.bgmAudio.play(); } catch (e) {}
        }
      }
    });
  }
};
