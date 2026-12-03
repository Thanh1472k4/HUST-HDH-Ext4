/**
 * UI-KIT.JS — Quản lý độc lập Bố cục (UI 1..5) và Màu sắc (Sáng / Tối / Neon)
 * - Nút UI (ext4_ui_preset): Đổi bố cục thật sự (UI 1..4 mới, UI 5 mặc định cũ)
 * - Nút Theme (ext4_theme_mode): Đổi màu sắc Sáng / Tối / Neon cho UI 1..4
 */

const UI_PRESET_KEY = 'ext4_ui_preset';
const THEME_MODE_KEY = 'ext4_theme_mode';

const UI_ORDER = ['ui1', 'ui2', 'ui3', 'ui4', 'ui5'];
const THEME_ORDER = ['light', 'dark', 'neon', 'basic'];

const UI_PRESETS = {
  ui1: {
    id: 'ui1',
    shortLabel: 'UI 1',
    fullLabel: 'UI 1: Standby 4 + Tab Gọn',
    hasStandby: true,
    tabbed: true
  },
  ui2: {
    id: 'ui2',
    shortLabel: 'UI 2',
    fullLabel: 'UI 2: Đồ họa Trái · Terminal Phải',
    hasStandby: false,
    tabbed: true
  },
  ui3: {
    id: 'ui3',
    shortLabel: 'UI 3',
    fullLabel: 'UI 3: Đồ họa Trên · Terminal Dưới',
    hasStandby: false,
    tabbed: true
  },
  ui4: {
    id: 'ui4',
    shortLabel: 'UI 4',
    fullLabel: 'UI 4: Standby 4 + Dashboard Lưới 2×2',
    hasStandby: true,
    tabbed: false
  },
  ui5: {
    id: 'ui5',
    shortLabel: 'UI 5',
    fullLabel: 'UI 5: Giao diện Mặc định cũ (Classic)',
    hasStandby: false,
    tabbed: false,
    isClassic: true
  }
};

const THEME_MODES = {
  light: { id: 'light', shortLabel: 'Sáng',  fullLabel: 'Sáng (Light)' },
  dark:  { id: 'dark',  shortLabel: 'Tối',   fullLabel: 'Tối (Dark)' },
  neon:  { id: 'neon',  shortLabel: 'Neon',  fullLabel: 'Cyberpunk Neon' },
  basic: { id: 'basic', shortLabel: 'Basic', fullLabel: 'Basic (Slate Gốc)' }
};

class UiKitController {
  constructor() {
    this.currentPreset = this.loadSavedPreset();
    this.currentTheme = this.loadSavedTheme();
    this.inWorkspace = false;
    this.morphTimer = null;
    this.toastTimer = null;
    this.activeTab = 'cardPipeline';
  }

  loadSavedPreset() {
    try {
      const saved = localStorage.getItem(UI_PRESET_KEY);
      if (saved && UI_PRESETS[saved]) return saved;
    } catch (e) {}
    return 'ui1';
  }

  loadSavedTheme() {
    try {
      const saved = localStorage.getItem(THEME_MODE_KEY);
      if (saved && THEME_MODES[saved]) return saved;
    } catch (e) {}
    return 'light';
  }

  init() {
    this.bindEvents();
    this.applyState({ initial: true });
  }

  applyState(opts = {}) {
    const uiCfg = UI_PRESETS[this.currentPreset] || UI_PRESETS.ui1;
    const themeCfg = THEME_MODES[this.currentTheme] || THEME_MODES.light;

    document.documentElement.setAttribute('data-ui', uiCfg.id);
    document.documentElement.setAttribute('data-theme', themeCfg.id);

    try {
      localStorage.setItem(UI_PRESET_KEY, uiCfg.id);
      localStorage.setItem(THEME_MODE_KEY, themeCfg.id);
    } catch (e) {}

    // Cập nhật text các nút UI & Theme
    document.querySelectorAll('.ui-cycle-label').forEach((el) => {
      el.textContent = uiCfg.shortLabel;
    });
    document.querySelectorAll('.theme-cycle-label').forEach((el) => {
      el.textContent = themeCfg.shortLabel;
    });

    const snapUi = document.getElementById('snapshot-ui-name');
    if (snapUi) snapUi.textContent = uiCfg.shortLabel;
    const snapTheme = document.getElementById('snapshot-theme-name');
    if (snapTheme) snapTheme.textContent = themeCfg.shortLabel;

    // Đồng bộ nút Segmented trong Setup Modal
    document.querySelectorAll('[data-set-ui]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-set-ui') === uiCfg.id);
    });
    document.querySelectorAll('[data-set-theme]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-set-theme') === themeCfg.id);
    });

    // Điều khiển Standby vs Workspace
    if (!uiCfg.hasStandby) {
      this.enterWorkspace(true);
    } else if (opts.showStandby || opts.initial) {
      this.enterStandby();
    }

    // Xử lý hiển thị thẻ bên phải theo UI
    if (uiCfg.isClassic) {
      // UI 5: Giữ nguyên bản cũ (Card 2, Card 4 và Sổ tay thu gọn mặc định)
      document.querySelectorAll('.vis-card').forEach((c) => c.classList.remove('tab-hidden'));
      document.getElementById('cardPipeline')?.classList.remove('collapsed');
      document.getElementById('cardBlocks')?.classList.remove('collapsed');
      document.getElementById('cardInode')?.classList.add('collapsed');
      document.getElementById('cardCompare')?.classList.add('collapsed');
      document.getElementById('cardTheory')?.classList.add('collapsed');
    } else if (!uiCfg.tabbed) {
      // UI 4 (Lưới 2x2): Bung 4 thẻ thực nghiệm; thu gọn thẻ 5 ở dưới cùng để giữ nguyên lưới 2x2
      document.querySelectorAll('.vis-card').forEach((c) => {
        c.classList.remove('collapsed', 'tab-hidden');
      });
      document.getElementById('cardTheory')?.classList.add('collapsed');
    } else {
      // UI 1, 2, 3: Hiển thị theo Tab gọn
      document.querySelectorAll('.vis-card').forEach((c) => c.classList.remove('collapsed'));
      this.setWorkspaceTab(this.activeTab);
    }

    this.renderHeroParticles();
  }

  setPreset(presetId, opts = {}) {
    if (!UI_PRESETS[presetId]) return;
    this.currentPreset = presetId;
    const uiCfg = UI_PRESETS[presetId];
    const shouldStayStandby = !this.inWorkspace && uiCfg.hasStandby;
    this.applyState({ showStandby: opts.forceStandby ?? shouldStayStandby });
    if (!opts.silent) {
      this.showToast(`Bố cục: ${uiCfg.fullLabel}`);
    }
  }

  cyclePreset() {
    const idx = UI_ORDER.indexOf(this.currentPreset);
    const nextId = UI_ORDER[(idx + 1) % UI_ORDER.length];
    this.setPreset(nextId);
  }

  setTheme(themeId, opts = {}) {
    if (!THEME_MODES[themeId]) return;
    this.currentTheme = themeId;
    this.applyState();
    if (!opts.silent) {
      this.showToast(`Theme màu: ${THEME_MODES[themeId].fullLabel}`);
    }
  }

  cycleTheme() {
    const idx = THEME_ORDER.indexOf(this.currentTheme);
    const nextTheme = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    this.setTheme(nextTheme);
  }

  enterStandby() {
    const standby = document.getElementById('standby-screen');
    if (!standby) return;
    this.inWorkspace = false;
    standby.classList.remove('hidden');
    this.renderHeroParticles();
    this.runMorphDemo();
  }

  enterWorkspace(silent = false) {
    const standby = document.getElementById('standby-screen');
    if (standby) standby.classList.add('hidden');
    this.inWorkspace = true;
    if (!silent) {
      this.showToast('Đã vào Workspace Phân tích Ext4');
    }
  }

  setWorkspaceTab(tabKey) {
    this.activeTab = tabKey;
    document.querySelectorAll('.ws-tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-ws-tab') === tabKey);
    });

    const uiCfg = UI_PRESETS[this.currentPreset];
    if (uiCfg && !uiCfg.tabbed) return;

    document.querySelectorAll('.vis-card').forEach((card) => {
      card.classList.remove('collapsed');
      if (tabKey === 'all') {
        // Khi bấm "Xem tất cả": hiện trọn 4 thẻ thực nghiệm, ẩn Tab 5 để không rối màn hình
        card.classList.toggle('tab-hidden', card.id === 'cardTheory');
      } else {
        card.classList.toggle('tab-hidden', card.id !== tabKey);
      }
    });
  }

  updateCaseTelemetry(caseData) {
    if (!caseData) return;
    const meta = caseData.metadata;
    const tree = caseData.extentTree;
    const ev = caseData.evaluation;
    const isExt3 = (caseData.fsMode === 'ext3');
    const comp = caseData.ext3Comparison;

    const sumInode = document.getElementById('sumInodeVal');
    const sumSize = document.getElementById('sumSizeVal');
    const sumExtentsLbl = document.getElementById('sumExtentsLabel');
    const sumExtents = document.getElementById('sumExtentsVal');
    const sumFrag = document.getElementById('sumFragVal');

    if (sumInode) sumInode.textContent = meta.inode ? `#${meta.inode}` : 'EOPNOTSUPP';
    if (sumSize) sumSize.textContent = `${meta.sizeHuman} / ${meta.diskSizeHuman}`;
    if (sumExtentsLbl) sumExtentsLbl.textContent = isExt3 ? 'Con trỏ i_block[15]' : 'Số Extents';
    if (sumExtents) {
      if (isExt3) {
        const metaBlks = comp ? comp.metadataBlocksNeeded : 0;
        sumExtents.textContent = `${tree.extents.length} Runs (+${metaBlks} Ind Blk)`;
      } else {
        sumExtents.textContent = `${tree.extents.length} (Depth ${tree.header.depth})`;
      }
    }
    if (sumFrag) sumFrag.textContent = `${ev.fragRate} (${ev.gaps} gaps)`;

    const setupInode = document.getElementById('setupTelInode');
    const setupExt = document.getElementById('setupTelExtents');
    const setupFrag = document.getElementById('setupTelFrag');
    if (setupInode) setupInode.textContent = meta.inode ? `Inode ${meta.inode}` : 'EOPNOTSUPP';
    if (setupExt) {
      setupExt.textContent = isExt3
        ? `${tree.extents.length} Runs (Ext3)`
        : `${tree.extents.length} Extent(s)`;
    }
    if (setupFrag) setupFrag.textContent = ev.fragRate;
  }

  renderHeroParticles() {
    const canvas = document.getElementById('standby-layout4-particles');
    if (!canvas) return;
    const standby = document.getElementById('standby-screen');
    if (standby && standby.classList.contains('hidden')) return;

    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const theme = this.currentTheme || 'light';
    const cx = w * 0.5;
    const cy = h * 0.48;
    const minR = Math.min(w, h) * 0.25;
    const maxR = Math.hypot(w, h) * 0.58;
    const rings = 14;

    for (let rIdx = 0; rIdx < rings; rIdx++) {
      const tR = rIdx / (rings - 1);
      const baseR = minR + (maxR - minR) * Math.pow(tR, 1.06);
      const count = Math.round(28 + rIdx * 5);

      for (let i = 0; i < count; i++) {
        const jitterA = ((rIdx * 37 + i * 19) % 13 - 6) * 0.004;
        const jitterR = ((rIdx * 23 + i * 41) % 19 - 9) * 1.4;
        const angle = (i / count) * Math.PI * 2 + rIdx * 0.21 + jitterA;
        const radius = baseR + jitterR;
        const px = cx + Math.cos(angle) * radius * 1.12;
        const py = cy + Math.sin(angle) * radius * 0.92;
        if (px < -10 || px > w + 10 || py < -10 || py > h + 10) continue;

        const ratioX = Math.max(0, Math.min(1, px / w));
        let color;
        if (theme === 'neon') {
          color = ratioX < 0.45 ? 'rgba(0, 242, 254, 0.72)' : (ratioX < 0.75 ? 'rgba(168, 85, 247, 0.72)' : 'rgba(244, 63, 94, 0.72)');
        } else if (theme === 'basic') {
          color = ratioX < 0.45 ? 'rgba(56, 189, 248, 0.62)' : (ratioX < 0.75 ? 'rgba(16, 185, 129, 0.58)' : 'rgba(139, 92, 246, 0.55)');
        } else if (theme === 'dark') {
          color = ratioX < 0.45 ? 'rgba(96, 165, 250, 0.58)' : (ratioX < 0.75 ? 'rgba(129, 140, 248, 0.55)' : 'rgba(192, 132, 252, 0.52)');
        } else {
          color = ratioX < 0.52 ? 'rgba(37, 99, 235, 0.78)' : (ratioX < 0.78 ? 'rgba(99, 102, 241, 0.72)' : 'rgba(190, 24, 93, 0.65)');
        }

        const dashLen = 4.5 + tR * 4.5;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(angle);
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.35 + (1 - Math.abs(tR - 0.55)) * 0.55;
        ctx.beginPath();
        if (ctx.roundRect) {
          ctx.roundRect(-dashLen * 0.5, -1.25, dashLen, 2.5, 1.25);
        } else {
          ctx.rect(-dashLen * 0.5, -1.25, dashLen, 2.5);
        }
        ctx.fill();
        ctx.restore();
      }
    }
  }

  runMorphDemo() {
    if (this.morphTimer) clearInterval(this.morphTimer);

    const box = document.getElementById('morph-box');
    const cards = Array.from(document.querySelectorAll('.l4-track-card'));
    if (!box || cards.length === 0) return;

    box.classList.remove('is-morphed');
    cards.forEach((c, idx) => {
      c.classList.remove('is-active', 'is-exiting', 'is-done');
      if (idx === 0) c.classList.add('is-active');
      const fill = c.querySelector('.l4-track-fill');
      const pct = c.querySelector('.l4-track-pct');
      if (fill) fill.style.width = '0%';
      if (pct) pct.textContent = '0%';
    });

    let activeIdx = 0;
    let progress = 0;
    let holdTicks = 0;

    this.morphTimer = setInterval(() => {
      const card = cards[activeIdx];
      if (!card) return;

      if (progress < 100) {
        progress = Math.min(100, progress + 5.5);
        const fill = card.querySelector('.l4-track-fill');
        const pct = card.querySelector('.l4-track-pct');
        if (fill) fill.style.width = `${progress}%`;
        if (pct) pct.textContent = `${Math.round(progress)}%`;
        if (progress >= 100) card.classList.add('is-done');
      } else {
        holdTicks += 1;
        if (holdTicks >= 8) {
          card.classList.remove('is-active');
          card.classList.add('is-exiting');
          activeIdx += 1;
          progress = 0;
          holdTicks = 0;

          if (activeIdx < cards.length) {
            cards[activeIdx].classList.add('is-active');
          } else {
            clearInterval(this.morphTimer);
            this.morphTimer = null;
            box.classList.add('is-morphed');
          }
        }
      }
    }, 28);
  }

  openSetupModal() {
    document.getElementById('setup-backdrop')?.classList.remove('hidden');
  }

  closeSetupModal() {
    document.getElementById('setup-backdrop')?.classList.add('hidden');
  }

  showToast(msg) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.remove('hidden');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.add('hidden'), 2200);
  }

  bindEvents() {
    // 1. Nút đổi BỐ CỤC (UI 1 -> UI 2 -> UI 3 -> UI 4 -> UI 5 -> UI 1)
    document.querySelectorAll('.js-cycle-ui').forEach((btn) => {
      btn.addEventListener('click', () => this.cyclePreset());
    });

    // 2. Nút đổi THEME MÀU riêng biệt (Sáng -> Tối -> Neon -> Sáng)
    document.querySelectorAll('.js-cycle-theme').forEach((btn) => {
      btn.addEventListener('click', () => this.cycleTheme());
    });

    // Chọn trực tiếp từng UI & Theme trong Setup 2
    document.querySelectorAll('[data-set-ui]').forEach((btn) => {
      btn.addEventListener('click', () => this.setPreset(btn.getAttribute('data-set-ui')));
    });
    document.querySelectorAll('[data-set-theme]').forEach((btn) => {
      btn.addEventListener('click', () => this.setTheme(btn.getAttribute('data-set-theme')));
    });

    // Standby CTA buttons
    document.getElementById('btn-primary-cta')?.addEventListener('click', () => this.enterWorkspace());
    document.getElementById('btn-replay-morph')?.addEventListener('click', () => this.runMorphDemo());
    document.getElementById('btn-open-setup')?.addEventListener('click', () => this.openSetupModal());
    document.getElementById('btn-open-setup-top')?.addEventListener('click', () => this.openSetupModal());

    // Workspace header buttons (Standby & Setup)
    document.getElementById('btnBackStandby')?.addEventListener('click', () => {
      if (!UI_PRESETS[this.currentPreset]?.hasStandby) {
        this.setPreset('ui1', { forceStandby: true });
      } else {
        this.enterStandby();
      }
    });
    document.getElementById('btnOpenSetupWs')?.addEventListener('click', () => this.openSetupModal());

    // Setup Modal controls
    document.getElementById('btn-close-setup')?.addEventListener('click', () => this.closeSetupModal());
    document.getElementById('btn-close-setup-x')?.addEventListener('click', () => this.closeSetupModal());
    document.getElementById('btn-setup-launch')?.addEventListener('click', () => {
      this.closeSetupModal();
      this.enterWorkspace();
    });
    document.getElementById('btn-footer-launch')?.addEventListener('click', () => {
      this.closeSetupModal();
      this.enterWorkspace();
    });
    document.getElementById('setup-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'setup-backdrop') this.closeSetupModal();
    });

    // Setup Sidebar tabs
    document.querySelectorAll('.setup-nav-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-pane');
        document.querySelectorAll('.setup-nav-item').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.setup-pane').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(targetId)?.classList.add('active');
      });
    });

    // Morph animation style (Slide / Flip)
    document.querySelectorAll('[data-set-anim]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const anim = btn.getAttribute('data-set-anim');
        document.querySelectorAll('[data-set-anim]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById('morph-pill')?.setAttribute('data-anim', anim);
        this.showToast(`Hiệu ứng Pill Morph: ${anim.toUpperCase()}`);
      });
    });

    // Workspace Tabs
    document.querySelectorAll('.ws-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setWorkspaceTab(btn.getAttribute('data-ws-tab'));
      });
    });

    document.getElementById('btnShutdownStandby')?.addEventListener('click', () => {
      document.getElementById('btnShutdown')?.click();
    });

    window.addEventListener('keydown', (e) => {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (e.key === 'Escape') this.closeSetupModal();
      if (e.key === '2' && !e.ctrlKey && !e.altKey) this.openSetupModal();
      if (e.key === '1' && !e.ctrlKey && !e.altKey) {
        this.closeSetupModal();
        this.enterWorkspace();
      }
    });

    window.addEventListener('resize', () => this.renderHeroParticles());
  }
}

window.UiKitController = UiKitController;
