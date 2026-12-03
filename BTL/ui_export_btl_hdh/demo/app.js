/* ==============================================================================
   UI REFERENCE KIT — STANDBY LAYOUT 4 + SETUP LAYOUT 2 (STANDALONE JS)
   ============================================================================== */

const THEME_STORAGE_KEY = 'ui_kit_theme';
const THEMES = ['light', 'dark', 'neon'];
const THEME_LABELS = { light: 'SÁNG', dark: 'TỐI', neon: 'NEON' };
const THEME_NAMES = { light: 'Light', dark: 'Dark', neon: 'Neon' };

function getTheme() {
    const attr = document.documentElement.getAttribute('data-theme');
    return THEMES.includes(attr) ? attr : 'light';
}

function applyTheme(theme) {
    const active = THEMES.includes(theme) ? theme : 'light';
    document.documentElement.setAttribute('data-theme', active);
    try { localStorage.setItem(THEME_STORAGE_KEY, active); } catch (e) {}

    const lbl = document.getElementById('theme-label');
    if (lbl) lbl.textContent = THEME_LABELS[active];

    const snap = document.getElementById('snapshot-theme-name');
    if (snap) snap.textContent = THEME_NAMES[active];

    document.querySelectorAll('[data-set-theme]').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-set-theme') === active);
    });

    renderHeroParticles();
}

function cycleTheme() {
    const cur = getTheme();
    const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
    applyTheme(next);
}

/* ------------------------------------------------------------------------------
   STANDBY 4 — RADIAL PARTICLE FIELD (0% CPU KHI ĐỨNG YÊN)
   ------------------------------------------------------------------------------ */
function renderHeroParticles() {
    const canvas = document.getElementById('standby-layout4-particles');
    if (!canvas) return;

    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const theme = getTheme();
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
            ctx.roundRect(-dashLen * 0.5, -1.25, dashLen, 2.5, 1.25);
            ctx.fill();
            ctx.restore();
        }
    }
}

/* ------------------------------------------------------------------------------
   STANDBY 4 — PILL MORPH 3-TRACK LOADING DEMO
   ------------------------------------------------------------------------------ */
let morphTimer = null;

function runMorphDemo() {
    if (morphTimer) clearInterval(morphTimer);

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

    morphTimer = setInterval(() => {
        const card = cards[activeIdx];
        if (!card) return;

        if (progress < 100) {
            progress = Math.min(100, progress + 4.5);
            const fill = card.querySelector('.l4-track-fill');
            const pct = card.querySelector('.l4-track-pct');
            if (fill) fill.style.width = `${progress}%`;
            if (pct) pct.textContent = `${Math.round(progress)}%`;
            if (progress >= 100) card.classList.add('is-done');
        } else {
            holdTicks += 1;
            if (holdTicks >= 10) {
                card.classList.remove('is-active');
                card.classList.add('is-exiting');
                activeIdx += 1;
                progress = 0;
                holdTicks = 0;

                if (activeIdx < cards.length) {
                    cards[activeIdx].classList.add('is-active');
                } else {
                    clearInterval(morphTimer);
                    morphTimer = null;
                    box.classList.add('is-morphed');
                }
            }
        }
    }, 30);
}

/* ------------------------------------------------------------------------------
   SETUP LAYOUT 2 — MODAL & TAB SWITCHING
   ------------------------------------------------------------------------------ */
function openSetupModal() {
    const el = document.getElementById('setup-backdrop');
    if (el) el.classList.remove('hidden');
}

function closeSetupModal() {
    const el = document.getElementById('setup-backdrop');
    if (el) el.classList.add('hidden');
}

let toastTimer = null;
function showToast(msg) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), 2200);
}

/* ------------------------------------------------------------------------------
   BOOTSTRAP
   ------------------------------------------------------------------------------ */
window.addEventListener('DOMContentLoaded', () => {
    applyTheme(getTheme());
    runMorphDemo();

    document.getElementById('btn-cycle-theme')?.addEventListener('click', cycleTheme);
    document.getElementById('btn-replay-morph')?.addEventListener('click', runMorphDemo);
    document.getElementById('btn-open-setup')?.addEventListener('click', openSetupModal);
    document.getElementById('btn-open-setup-top')?.addEventListener('click', openSetupModal);
    document.getElementById('btn-close-setup')?.addEventListener('click', closeSetupModal);
    document.getElementById('btn-close-setup-x')?.addEventListener('click', closeSetupModal);

    const launchAction = () => {
        closeSetupModal();
        showToast('Đã kích hoạt hành động chính [Phím 1]');
    };
    document.getElementById('btn-primary-cta')?.addEventListener('click', launchAction);
    document.getElementById('btn-setup-launch')?.addEventListener('click', launchAction);
    document.getElementById('btn-footer-launch')?.addEventListener('click', launchAction);

    // Click backdrop to close
    document.getElementById('setup-backdrop')?.addEventListener('click', (e) => {
        if (e.target.id === 'setup-backdrop') closeSetupModal();
    });

    // Sidebar tab navigation
    document.querySelectorAll('.setup-nav-item').forEach((btn) => {
        btn.addEventListener('click', () => {
            const targetId = btn.getAttribute('data-pane');
            document.querySelectorAll('.setup-nav-item').forEach((b) => b.classList.remove('active'));
            document.querySelectorAll('.setup-pane').forEach((p) => p.classList.remove('active'));
            btn.classList.add('active');
            document.getElementById(targetId)?.classList.add('active');
        });
    });

    // Segmented Theme buttons inside Setup
    document.querySelectorAll('[data-set-theme]').forEach((btn) => {
        btn.addEventListener('click', () => applyTheme(btn.getAttribute('data-set-theme')));
    });

    // Segmented Pill Morph animation style
    document.querySelectorAll('[data-set-anim]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const anim = btn.getAttribute('data-set-anim');
            document.querySelectorAll('[data-set-anim]').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            document.getElementById('morph-pill')?.setAttribute('data-anim', anim);
            showToast(`Kiểu hiệu ứng Pill Morph: ${anim.toUpperCase()}`);
        });
    });

    // Sample sliders
    const rangeQuantum = document.getElementById('range-quantum');
    const valQuantum = document.getElementById('val-quantum');
    rangeQuantum?.addEventListener('input', () => {
        if (valQuantum) valQuantum.textContent = `${rangeQuantum.value} ms`;
    });

    const rangeFrames = document.getElementById('range-frames');
    const valFrames = document.getElementById('val-frames');
    rangeFrames?.addEventListener('input', () => {
        if (valFrames) valFrames.textContent = `${rangeFrames.value} frames`;
    });

    // Keyboard shortcuts: 1, 2, Escape
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeSetupModal();
        if (e.key === '2' && !e.ctrlKey && !e.altKey) openSetupModal();
        if (e.key === '1' && !e.ctrlKey && !e.altKey) launchAction();
    });

    window.addEventListener('resize', renderHeroParticles);
});
