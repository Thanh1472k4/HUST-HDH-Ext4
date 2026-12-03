/**
 * APP.JS - Ứng dụng điều khiển trung tâm
 * Kết nối Terminal, Pipeline, Visualizer và UiKitController (UI 1..5)
 */

document.addEventListener('DOMContentLoaded', () => {
  // 0. Khởi tạo UI Kit Controller (Standby 4 + Setup 2 + 5 nấc UI)
  const uiKit = new UiKitController();
  uiKit.init();

  // 1. Khởi tạo Terminal Mirror
  const terminal = new TerminalMirror('terminalBody');

  // 2. Khởi tạo Data Pipeline (Đóng gói & Chuyển dữ liệu)
  const pipeline = new DataPipeline({
    nodesContainerId: 'pipelineNodes',
    inspectorTitleId: 'pipelineStepTitle',
    inspectorDescId: 'pipelineStepDesc',
    inspectorCodeId: 'pipelineStepCode',
    stepBadgeId: 'pipelineStepBadge',
    onStepChange: () => {
      const card1 = document.getElementById('cardPipeline');
      if (card1 && card1.classList.contains('collapsed')) {
        card1.classList.remove('collapsed');
      }
    }
  });

  // 3. Khởi tạo Visualizer
  const visualizer = new SystemVisualizer({
    inodeTableId: 'inodeTableBody',
    treeHeaderId: 'extentTreeHeader',
    treeLeavesId: 'extentTreeLeaves',
    diskStripId: 'diskBlockStrip',
    ext3CardId: 'ext3CompareCard',
    ext4CardId: 'ext4CompareCard'
  });

  let activeCaseKey = 'case1';
  let activeFsMode = (localStorage.getItem('ext4_fs_mode') === 'ext3') ? 'ext3' : 'ext4';
  let resetTimer = null;
  let liveReqSeq = 0;
  let liveAbortCtrl = null;

  function getActiveCaseData(caseKey = activeCaseKey, fsMode = activeFsMode) {
    if (typeof window.getCaseData === 'function') {
      return window.getCaseData(caseKey, fsMode);
    }
    return TEST_CASES_DATA[caseKey];
  }

  function applyLiveTelemetry(baseCase, tel) {
    if (!baseCase || !tel) return baseCase;
    const cloned = JSON.parse(JSON.stringify(baseCase));
    if (tel.inode) cloned.metadata.inode = tel.inode;
    if (tel.sizeBytes !== null && tel.sizeBytes !== undefined) cloned.metadata.sizeBytes = tel.sizeBytes;
    if (tel.sizeHuman) cloned.metadata.sizeHuman = tel.sizeHuman;
    if (tel.sectors512 !== null && tel.sectors512 !== undefined) cloned.metadata.sectors512 = tel.sectors512;
    if (tel.diskSizeHuman) cloned.metadata.diskSizeHuman = tel.diskSizeHuman;

    if (Array.isArray(tel.extents) && tel.extents.length > 0) {
      cloned.extentTree.extents = tel.extents;
      cloned.extentTree.header.entries = tel.extents.length;
      const totalBlks = tel.extents.reduce((acc, e) => acc + (e.status === 'DELALLOC' ? 0 : e.lengthBlocks), 0);
      if (cloned.isDelalloc && tel.extents.length >= 2) {
        const after = tel.extents[tel.extents.length - 1];
        cloned.evaluation.fragRate = `RAM (fe_physical=0) -> Disk (${after.physicalStart})`;
        if (cloned.pipelineSteps && cloned.pipelineSteps[4]) {
          const step5 = cloned.pipelineSteps[4];
          step5.sub = `Cờ DELALLOC biến mất, hiện Physical ${after.physicalStart}..${after.physicalEnd}`;
          if (step5.formula) {
            step5.formula.expr = `Before: PBN = 0 (DELALLOC)  --->  After fsync(): PBN = ${after.physicalStart}..${after.physicalEnd} (LAST)`;
            step5.formula.substituted = `Ext#0: Logical=${after.logicalStart}..${after.logicalEnd} | Physical=${after.physicalStart}..${after.physicalEnd} | Length=${after.lengthBytes} B`;
          }
          step5.structCode = `// Output LIVE vừa chạy trên Ubuntu sau fsync():\n// -> Ext#0: Logical=${after.logicalStart}..${after.logicalEnd} | Physical=${after.physicalStart}..${after.physicalEnd} | Flags=${after.flags.join(' ')}`;
        }
      } else {
        cloned.evaluation.totalBlocks = totalBlks || cloned.evaluation.totalBlocks;
        if (tel.gaps !== null && tel.gaps !== undefined) {
          cloned.evaluation.gaps = tel.gaps;
        }
      }
    }
    return cloned;
  }

  // 4. Thanh Kéo Co Giãn Chiều Rộng (Resizable Splitter Gutter)
  const gutter = document.getElementById('gutterResizer');
  const savedWidth = localStorage.getItem('ext4_term_width');
  if (savedWidth) {
    document.documentElement.style.setProperty('--left-pane-width', `${savedWidth}px`);
  }

  if (gutter) {
    let isResizing = false;

    gutter.addEventListener('mousedown', () => {
      isResizing = true;
      gutter.classList.add('resizing');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    });

    document.addEventListener('mousemove', (e) => {
      if (!isResizing) return;
      const minW = 320;
      const maxW = window.innerWidth - 380;
      const ui = document.documentElement.getAttribute('data-ui');
      const rawW = (ui === 'ui2') ? (window.innerWidth - e.clientX) : e.clientX;
      const newW = Math.max(minW, Math.min(rawW, maxW));
      document.documentElement.style.setProperty('--left-pane-width', `${newW}px`);
    });

    document.addEventListener('mouseup', () => {
      if (isResizing) {
        isResizing = false;
        gutter.classList.remove('resizing');
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        const currentW = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--left-pane-width'), 10);
        if (currentW) {
          localStorage.setItem('ext4_term_width', currentW);
        }
      }
    });
  }

  // 5. Đồng bộ Công Tắc Gạt Wrap text (cả trên Terminal lẫn trong Setup Modal)
  const wrapToggle = document.getElementById('termWrapToggle');
  const setupWrapToggle = document.getElementById('setupWrapToggle');
  const terminalBody = document.getElementById('terminalBody');

  function setWrapEnabled(enabled) {
    if (terminalBody) terminalBody.classList.toggle('wrap-enabled', enabled);
    if (wrapToggle) wrapToggle.checked = enabled;
    if (setupWrapToggle) setupWrapToggle.checked = enabled;
    try {
      localStorage.setItem('ext4_term_wrap', enabled ? 'true' : 'false');
    } catch (e) {}
  }

  setWrapEnabled(localStorage.getItem('ext4_term_wrap') === 'true');
  wrapToggle?.addEventListener('change', () => setWrapEnabled(wrapToggle.checked));
  setupWrapToggle?.addEventListener('change', () => setWrapEnabled(setupWrapToggle.checked));

  // 6. Accordion: Thu gọn / Mở rộng các ô bên phải (áp dụng cho UI 5 Classic, UI 4 hoặc tab 'Xem tất cả')
  document.querySelectorAll('.vis-card-header').forEach((header) => {
    header.addEventListener('click', () => {
      const ui = document.documentElement.getAttribute('data-ui');
      if (ui !== 'ui5' && ui !== 'ui4' && uiKit.activeTab !== 'all') return;
      const card = header.closest('.vis-card');
      if (card) card.classList.toggle('collapsed');
    });
  });

  document.getElementById('btnExpandAll')?.addEventListener('click', () => {
    document.querySelectorAll('.vis-card').forEach((card) => card.classList.remove('collapsed'));
  });

  document.getElementById('btnCollapseAll')?.addEventListener('click', () => {
    document.querySelectorAll('.vis-card').forEach((card) => card.classList.add('collapsed'));
  });

  // 7. Chuyển đổi Kịch bản kiểm thử & Chế độ Ext4 ⇄ Ext3
  function syncCaseBadges(mode) {
    document.querySelectorAll('[data-case-badge]').forEach((badge) => {
      const k = badge.getAttribute('data-case-badge');
      const d = getActiveCaseData(k, mode);
      if (!d) return;
      badge.textContent = d.badge;
      badge.className = `badge-pill ${d.badgeColor || 'info'}`;
    });
  }

  function setFsMode(mode, shouldReload = true) {
    activeFsMode = (mode === 'ext3') ? 'ext3' : 'ext4';
    document.documentElement.setAttribute('data-fs-mode', activeFsMode);
    document.querySelectorAll('[data-fs-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-fs-mode') === activeFsMode);
    });
    try {
      localStorage.setItem('ext4_fs_mode', activeFsMode);
    } catch (e) {}
    syncCaseBadges(activeFsMode);
    if (shouldReload) {
      switchCase(activeCaseKey, true);
    }
  }

  function switchCase(caseKey, autoRun = true) {
    if (resetTimer) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
    if (liveAbortCtrl) {
      liveAbortCtrl.abort();
      liveAbortCtrl = null;
    }
    liveReqSeq++;
    activeCaseKey = caseKey;
    const caseData = getActiveCaseData(caseKey, activeFsMode);
    if (!caseData) return;

    document.querySelectorAll('.case-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.case === caseKey);
    });
    document.querySelectorAll('[data-setup-case]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-setup-case') === caseKey);
    });

    pipeline.loadCase(caseData);
    visualizer.render(caseData);
    uiKit.updateCaseTelemetry(caseData);

    if (autoRun) {
      terminal.clear();
      runInspectionTerminal(caseData);
      pipeline.play();
    }
  }

  function runInspectionTerminal(caseData) {
    if (caseData.isUnsupportedExt3) {
      const lines = [
        "╔══════════════════════════════════════════════════════════════════════════════════╗",
        "║         HỆ ĐIỀU HÀNH - BTL ĐỀ TÀI 16: EXT3/EXT4 INODE & EXTENT INSPECTOR         ║",
        "║                    Kiểm chứng giới hạn kiến trúc trên EXT3                       ║",
        "╚══════════════════════════════════════════════════════════════════════════════════╝",
        "",
        `>> Mục tiêu: ${caseData.path}`,
        "",
        "[!] THỬ GỌI fallocate(fd, 0, 0, 2 * 1024 * 1024) TRÊN PHÂN VÙNG EXT3:",
        "    • Kết quả syscall : ret = -1, errno = EOPNOTSUPP (Operation not supported)",
        "    • Nguyên nhân gốc : Ext3 dùng 15 con trỏ i_block[15], KHÔNG có bit đánh dấu UNWRITTEN.",
        "                        Nếu cho giữ chỗ mà chưa xóa dữ liệu cũ trên block, đọc file sẽ làm",
        "                        lộ dữ liệu nhạy cảm còn sót lại của file trước đó!",
        "",
        "[*] GIẢI PHÁP BẮT BUỘC CỦA EXT3: posix_fallocate() -> ĐỔ SỐ 0 THẬT XUỐNG ĐĨA",
        "    • Gây ghi vật lý : 512 blocks × 4096 B = 2,097,152 bytes (0x00) + 8 KiB Indirect",
        "    • So sánh Ext4   : Ext4 dùng cờ UNWRITTEN (ee_len = 32768 + 512 = 33280), 0 byte I/O payload!",
        ""
      ];
      terminal.typeCommand(caseData.command, lines);
      return;
    }

    if (caseData.isDelallocExt3) {
      const lines = [
        "╔══════════════════════════════════════════════════════════════════════════════════╗",
        "║         HỆ ĐIỀU HÀNH - BTL ĐỀ TÀI 16: EXT3/EXT4 INODE & EXTENT INSPECTOR         ║",
        "║             So sánh Page Cache & Thời điểm cấp PBN: Ext3 vs Ext4 DELALLOC        ║",
        "╚══════════════════════════════════════════════════════════════════════════════════╝",
        "",
        `>> Mục tiêu: ${caseData.path}`,
        "",
        "[!] ĐIỂM KỸ THUẬT CỐT LÕI (TRÁNH NHẦM LẪN):",
        "    • Cả Ext3 và Ext4 ĐỀU dùng RAM Page Cache để giữ nội dung vừa write()!",
        "    • Khác biệt DUY NHẤT nằm ở THỜI ĐIỂM XIN SỐ BLOCK VẬT LÝ (PBN):",
        "",
        "  Bước 1: Gọi write() 256 KiB (64 blocks) trên EXT3 — CHƯA gọi fsync()...",
        "    -> Dữ liệu (payload) đang nằm trên RAM Page Cache (Dirty Pages).",
        "    -> NHƯNG Ext3 phải xin và CHỐT SẴN PBN ngay lúc write() (Allocate-on-Write)!",
        "  Bước 2: Soi IOCTL FS_IOC_FIEMAP (--no-sync):",
        "    -> Ext#0: Logical=0..11  | Physical=2950..2961 | Flags=ALLOC_AT_WRITE PBN_LOCKED",
        "    -> Ext#1: Logical=12..63 | Physical=2963..3014 | Flags=SINGLE_IND NO_DELALLOC LAST",
        "    [!] PBN != 0 NGAY LẬP TỨC — KHÔNG CÓ TRẠNG THÁI DELALLOC (fe_physical = 0)!",
        "",
        "  Bước 3: So sánh với EXT4 (gạt công tắc sang Ext4 để xem):",
        "    -> Ext4 trì hoãn cả việc xin PBN -> PBN = 0, Flags = DELALLOC | UNKNOWN_LOC.",
        "    -> Đợi tới lúc fsync() / flush mới xin 1 dải block liền mạch -> giảm phân mảnh tối đa!",
        ""
      ];
      terminal.typeCommand(caseData.command, lines);
      return;
    }

    if (caseData.isDelalloc) {
      const lines = [
        "╔══════════════════════════════════════════════════════════════════════════════════╗",
        "║         HỆ ĐIỀU HÀNH - BTL ĐỀ TÀI 16: EXT3/EXT4 INODE & EXTENT INSPECTOR         ║",
        "║          System API: statx() + FS_IOC_FIEMAP + FIBMAP Benchmark + DELALLOC       ║",
        "╚══════════════════════════════════════════════════════════════════════════════════╝",
        "",
        "[DELALLOC LIVE DEMO] BẮT SỐNG TRẠNG THÁI PAGE CACHE (RAM) -> DISK",
        `  Mục tiêu: ${caseData.path}`,
        "",
        "  Bước 1: Gọi write() ghi 256 KiB (64 blocks) — CHƯA gọi fsync()...",
        "  Bước 2: Gọi ioctl(FS_IOC_FIEMAP) với --no-sync (fm_flags = 0):",
        "    -> Ext#0: Logical=0..63 | Physical=0 | Length=262144 B | Flags=LAST UNKNOWN_LOC DELALLOC",
        "    [✓] ĐÃ BẮT SỐNG DELALLOC! Dữ liệu đang nằm trên RAM (Page Cache), fe_physical = 0.",
        "",
        "  Bước 3: Gọi fsync(fd) để xả Dirty Pages từ RAM xuống đĩa cứng...",
        "  Bước 4: Gọi lại ioctl(FS_IOC_FIEMAP) với FIEMAP_FLAG_SYNC:",
        "    -> Ext#0: Logical=0..63 | Physical=1349440..1349503 | Length=262144 B | Flags=LAST",
        "    [✓] Cờ DELALLOC đã biến mất — Physical Block thật đã được cấp phát trên đĩa!",
        ""
      ];
      terminal.typeCommand(caseData.command, lines);
      return;
    }

    if (caseData.isBenchmark) {
      const isExt3Bench = (caseData.fsMode === 'ext3');
      const lines = [
        "╔══════════════════════════════════════════════════════════════════════════════════╗",
        "║         HỆ ĐIỀU HÀNH - BTL ĐỀ TÀI 16: EXT3/EXT4 INODE & EXTENT INSPECTOR         ║",
        "║          System API: statx() + FS_IOC_FIEMAP + FIBMAP Benchmark + DELALLOC       ║",
        "╚══════════════════════════════════════════════════════════════════════════════════╝",
        "",
        `>> Đang phân tích mục tiêu: ${caseData.path}`,
        isExt3Bench
          ? ">> Lưu ý Kernel: Linux hiện đại VẪN chạy được FS_IOC_FIEMAP trên Ext3 (qua generic_block_fiemap)"
          : ">> Chế độ Ext4: Extent Tree gốc trên đĩa + FS_IOC_FIEMAP 64-bit",
        "",
        "[3] CẤU TRÚC EXTENT & ĐÁNH GIÁ PHÂN MẢNH ĐA CHIỀU (FS_IOC_FIEMAP)",
        "  Tổng số Extents: 1 (Syscalls: 2 | Thời gian: 13.8 µs)",
        "    • Chuỗi liên tục dài nhất     : 256 blocks (~1024 KiB)",
        "    • Khoảng nhảy đầu từ TB (ΔPBN): 0.0 blocks / lần nhảy",
        "    • Metadata Ext3 vs Ext4       : 4096 B vs 12 B (Tiết kiệm 99.7%)",
        "",
        "[4] ĐỐI CHỨNG HIỆU NĂNG SYSTEM CALL: FIBMAP (CŨ) vs FS_IOC_FIEMAP (MỚI)",
        "  ┌──────────────────────┬────────────────────┬────────────────────┬───────────────────┐",
        "  │ Cơ chế System API    │ Số lần Ring 3↔0    │ Thời gian (µs)     │ Ghi chú           │",
        "  ├──────────────────────┼────────────────────┼────────────────────┼───────────────────┤",
        "  │ FIBMAP (từng block)  │                256 │            ~312.50 │ O(N), 32-bit, cap │",
        "  │ FS_IOC_FIEMAP (dải)  │                  2 │              13.80 │ O(1), 64-bit, user│",
        "  └──────────────────────┴────────────────────┴────────────────────┴───────────────────┘",
        "  => FS_IOC_FIEMAP giảm 254 lần chuyển ngữ cảnh và nhanh hơn ~22.6x!",
        isExt3Bench
          ? "  => Về cấu trúc trên đĩa: Ext3 vẫn tốn 4096 B (1 Single Indirect Block) so với 12 B trên Ext4."
          : "  => Trên Ext4: vừa nhanh hơn 22.6x ở tầng Syscall, vừa tiết kiệm 99.7% Metadata trên đĩa!",
        ""
      ];
      terminal.typeCommand(caseData.command, lines);
      return;
    }

    if (caseData.isRawParser) {
      const lines = [
        "╔══════════════════════════════════════════════════════════════════════════════════╗",
        "║     HỆ ĐIỀU HÀNH - BTL ĐỀ TÀI 16: RAW ON-DISK PARSER (EXT3 & EXT4 .IMG)          ║",
        "║       Tự giải mã Superblock -> GDT -> Inode -> i_block[15] (KHÔNG dùng IOCTL)    ║",
        "╚══════════════════════════════════════════════════════════════════════════════════╝",
        "",
        `>> Mục tiêu ảnh đĩa: ${caseData.path}`,
        ""
      ];
      caseData.pipelineSteps.forEach((s) => {
        lines.push(`[BƯỚC ${s.step}] ${s.title.toUpperCase()}`);
        if (s.formula) {
          lines.push(`  • Công thức : ${s.formula.expr}`);
          lines.push(`  • Thay số   : ${s.formula.substituted}`);
          lines.push(`  • Kết quả   : ${s.formula.result}`);
        }
        lines.push("");
      });
      lines.push("  ┌──────┬─────────────────────────┬─────────────────────────┬──────────────┬────────────────────────┐");
      lines.push("  │ Run# │ Logical Offset [Blocks] │ Physical Offset [Blocks]│ Length (Blk) │ Trạng thái / Tầng      │");
      lines.push("  ├──────┼─────────────────────────┼─────────────────────────┼──────────────┼────────────────────────┤");
      caseData.extentTree.extents.forEach((e) => {
        const idxStr = String(e.index).padStart(4, ' ');
        const logStr = `${e.logicalStart}..${e.logicalEnd}`.padEnd(23, ' ');
        const physStr = `${e.physicalStart}..${e.physicalEnd}`.padEnd(23, ' ');
        const lenStr = String(e.lengthBlocks).padStart(12, ' ');
        const flagsStr = e.flags.join(' ').padEnd(22, ' ');
        lines.push(`  │ ${idxStr} │ ${logStr} │ ${physStr} │ ${lenStr} │ ${flagsStr} │`);
      });
      lines.push("  └──────┴─────────────────────────┴─────────────────────────┴──────────────┴────────────────────────┘");
      lines.push(`  => ${caseData.evaluation.status}`);
      lines.push("");
      terminal.typeCommand(caseData.command, lines);
      return;
    }

    const meta = caseData.metadata;
    const fs = caseData.filesystem;
    const tree = caseData.extentTree;
    const ev = caseData.evaluation;

    const lines = [
      "╔══════════════════════════════════════════════════════════════════════════════════╗",
      "║         HỆ ĐIỀU HÀNH - BTL ĐỀ TÀI 16: EXT4 INODE & EXTENT INSPECTOR              ║",
      "║                  System Call Interface: statx() + FS_IOC_FIEMAP                  ║",
      "╚══════════════════════════════════════════════════════════════════════════════════╝",
      "",
      `>> Đang phân tích mục tiêu: ${caseData.path}`,
      "",
      "[1] THÔNG TIN PHÂN VÙNG (FILESYSTEM INFORMATION)",
      `  Filesystem Magic Type       : ${fs.magic} (${fs.type})`,
      `  Block Size của Filesystem : ${fs.blockSize} bytes`,
      `  Tổng số blocks          : ${fs.totalBlocks.toLocaleString()} blocks (Khả dụng: ${fs.freeBlocks.toLocaleString()} blocks)`,
      `  Tổng số Inodes          : ${fs.totalInodes.toLocaleString()} inodes (Khả dụng: ${fs.freeInodes.toLocaleString()} inodes)`,
      "  Độ dài tên file tối đa: 255 ký tự",
      "",
      "[2] INODE & FILE METADATA (TRÍCH XUẤT TỪ statx)",
      `  Inode Number (i_ino)        : ${meta.inode}`,
      `  Quyền truy cập (Mode)   : ${meta.mode} (${meta.modeOctal})`,
      `  Sở hữu (Owner UID/GID)  : ${meta.owner}`,
      `  Số Hard Links (i_links_count): ${meta.links}`,
      `  Kích thước logic (Size) : ${meta.sizeHuman} (${meta.sizeBytes.toLocaleString()} bytes)`,
      `  Số blocks phân bổ (i_blocks): ${meta.sectors512} (Sector 512B) -> ~${meta.diskSizeHuman} đĩa thực tế`,
      `  Optimal I/O Block Size      : ${meta.optimalIoSize} bytes`,
      "  ── Các mốc thời gian (Timestamps - độ chính xác Nano-giây):",
      `    • Birth Time  (crtime) : ${meta.timestamps.btime}`,
      `    • Access Time (atime)  : ${meta.timestamps.atime}`,
      `    • Modify Time (mtime)  : ${meta.timestamps.mtime}`,
      `    • Change Time (ctime)  : ${meta.timestamps.ctime}`,
      "",
      "[3] CẤU TRÚC EXTENT & PHYSICAL BLOCK MAPPING (FS_IOC_FIEMAP)",
      `  Tổng số Extents: ${tree.extents.length}`,
      "  ┌──────┬─────────────────────────┬─────────────────────────┬──────────────┬────────────────────────┐",
      "  │ Ext# │ Logical Offset [Blocks] │ Physical Offset [Blocks]│ Length (Blk) │ Cờ thuộc tính (Flags)  │",
      "  ├──────┼─────────────────────────┼─────────────────────────┼──────────────┼────────────────────────┤"
    ];

    tree.extents.forEach((e) => {
      const idxStr = String(e.index).padStart(4, ' ');
      const logStr = `${e.logicalStart}..${e.logicalEnd}`.padEnd(23, ' ');
      const physStr = `${e.physicalStart}..${e.physicalEnd}`.padEnd(23, ' ');
      const lenStr = String(e.lengthBlocks).padStart(12, ' ');
      const flagsStr = e.flags.join(' ').padEnd(22, ' ');
      lines.push(`  │ ${idxStr} │ ${logStr} │ ${physStr} │ ${lenStr} │ ${flagsStr} │`);
    });

    lines.push("  └──────┴─────────────────────────┴─────────────────────────┴──────────────┴────────────────────────┘");
    lines.push("");
    lines.push("  [Đánh giá cấu trúc lưu trữ]");
    lines.push(`    • Tổng số block vật lý quản lý : ${ev.totalBlocks} blocks`);
    lines.push(`    • Số đoạn đứt gãy (Gaps)       : ${ev.gaps}`);
    lines.push(`    • Đánh giá phân mảnh           : ${ev.status} (${ev.fragRate} Fragmentation)`);
    lines.push("");
    lines.push("[4] HƯỚNG DẪN ĐỐI CHỨNG VỚI CÔNG CỤ HỆ THỐNG LINUX");
    lines.push(`  1. filefrag -v -b4096 ${caseData.path}`);
    lines.push(`  2. sudo debugfs -R "stat <${meta.inode}>" /dev/sda2`);
    lines.push("");

    terminal.typeCommand(caseData.command, lines);
  }

  document.querySelectorAll('[data-fs-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.getAttribute('data-fs-mode');
      setFsMode(m, true);
      uiKit.showToast(`Đã chuyển sang chế độ ${m === 'ext3' ? 'Ext3 (Indirect Pointers)' : 'Ext4 (Extent Tree)'}`);
    });
  });

  document.querySelectorAll('.case-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchCase(btn.dataset.case, true));
  });

  document.querySelectorAll('[data-setup-case]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.getAttribute('data-setup-case');
      switchCase(k, true);
      uiKit.showToast(`Đã chọn ${getActiveCaseData(k)?.name || k}`);
    });
  });

  // 8. Thanh điều khiển Play / Pause / Step / Reset & Tốc độ
  const speedSelect = document.getElementById('speedSelect');
  const setupSpeedRange = document.getElementById('range-setup-speed');
  const setupSpeedVal = document.getElementById('val-setup-speed');
  const SPEED_STEPS = [0.5, 1, 2, 4];

  function applySpeed(val) {
    pipeline.setSpeed(val);
    terminal.setSpeed(val);
    if (speedSelect) speedSelect.value = String(val);
    const idx = SPEED_STEPS.indexOf(val);
    if (setupSpeedRange && idx !== -1) setupSpeedRange.value = String(idx);
    if (setupSpeedVal) setupSpeedVal.textContent = `${val.toFixed(1)}x`;
  }

  document.getElementById('btnPlay')?.addEventListener('click', () => pipeline.play());
  document.getElementById('btnPause')?.addEventListener('click', () => pipeline.pause());
  document.getElementById('btnPrev')?.addEventListener('click', () => pipeline.prev());
  document.getElementById('btnNext')?.addEventListener('click', () => pipeline.next());
  document.getElementById('btnFormulaPrev')?.addEventListener('click', () => pipeline.prev());
  document.getElementById('btnFormulaNext')?.addEventListener('click', () => pipeline.next());
  document.getElementById('btnFormulaPause')?.addEventListener('click', () => {
    if (pipeline.isPlaying) {
      pipeline.pause();
    } else {
      pipeline.play();
    }
  });
  document.getElementById('btnReset')?.addEventListener('click', () => {
    if (resetTimer) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
    pipeline.pause();
    terminal.clear();
    pipeline.reset();
    const expectedCase = activeCaseKey;
    const expectedFs = activeFsMode;
    resetTimer = setTimeout(() => {
      resetTimer = null;
      if (activeCaseKey !== expectedCase || activeFsMode !== expectedFs) return;
      runInspectionTerminal(getActiveCaseData());
      pipeline.play();
    }, 120);
  });

  speedSelect?.addEventListener('change', (e) => applySpeed(parseFloat(e.target.value)));
  setupSpeedRange?.addEventListener('input', () => {
    const val = SPEED_STEPS[parseInt(setupSpeedRange.value, 10)] || 1;
    applySpeed(val);
  });

  // 9. Lệnh đối chứng nhanh dưới Terminal & Nút chạy C thật trên Ubuntu
  document.getElementById('cmdRunLive')?.addEventListener('click', async () => {
    const btn = document.getElementById('cmdRunLive');
    const oldText = btn ? btn.textContent : '';
    const reqCase = activeCaseKey;
    const reqFs = activeFsMode;
    const mySeq = ++liveReqSeq;
    if (liveAbortCtrl) {
      liveAbortCtrl.abort();
    }
    liveAbortCtrl = (typeof AbortController === 'function') ? new AbortController() : null;

    if (btn) {
      btn.textContent = '⏳ Đang chạy...';
      btn.disabled = true;
    }
    try {
      const fetchOpts = liveAbortCtrl ? { signal: liveAbortCtrl.signal } : {};
      const resp = await fetch(`/api/run?case=${encodeURIComponent(reqCase)}&fs=${encodeURIComponent(reqFs)}`, fetchOpts);
      const data = await resp.json();
      if (mySeq !== liveReqSeq || activeCaseKey !== reqCase || activeFsMode !== reqFs) return;
      if (data.ok && data.live) {
        const liveCaseData = applyLiveTelemetry(getActiveCaseData(reqCase, reqFs), data.telemetry);
        terminal.clear();
        terminal.typeCommand(data.command, data.lines);
        pipeline.loadCase(liveCaseData);
        visualizer.render(liveCaseData);
        uiKit.updateCaseTelemetry(liveCaseData);
        pipeline.play();
        uiKit.showToast(`LIVE Ubuntu: Đã chạy thật & đồng bộ đồ họa ${reqCase.toUpperCase()} (${reqFs.toUpperCase()})!`);
      } else {
        uiKit.showToast(data.error || 'Đang dùng chế độ mô phỏng Offline.');
        terminal.clear();
        runInspectionTerminal(getActiveCaseData(reqCase, reqFs));
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      if (mySeq !== liveReqSeq || activeCaseKey !== reqCase || activeFsMode !== reqFs) return;
      uiKit.showToast('Chế độ Offline/Windows — hiển thị kết quả thực nghiệm đã lưu.');
      terminal.clear();
      runInspectionTerminal(getActiveCaseData(reqCase, reqFs));
    } finally {
      if (btn) {
        btn.textContent = oldText || '⚡ Chạy C Thật';
        btn.disabled = false;
      }
    }
  });

  document.getElementById('cmdInspect')?.addEventListener('click', () => {
    terminal.clear();
    runInspectionTerminal(getActiveCaseData());
    pipeline.play();
  });

  document.getElementById('cmdFilefrag')?.addEventListener('click', () => {
    const caseData = getActiveCaseData();
    if (caseData.isUnsupportedExt3) {
      terminal.typeCommand(caseData.command, [
        'fallocate: fallocate failed: Operation not supported (EOPNOTSUPP)',
        '# Ext3 không hỗ trợ UNWRITTEN extent; file không thể preallocate tức thì bằng fallocate().'
      ]);
      return;
    }
    const lines = [
      'Filesystem type is: ef53',
      `File size of ${caseData.path} is ${caseData.metadata.sizeBytes} (${caseData.extentTree.extents.reduce((a, b) => a + b.lengthBlocks, 0)} blocks of 4096 bytes)`,
      ' ext:     logical_offset:        physical_offset: length:   expected: flags:'
    ];
    caseData.extentTree.extents.forEach((e) => {
      lines.push(`   ${e.index}:        ${e.logicalStart}..     ${e.logicalEnd}:    ${e.physicalStart}..   ${e.physicalEnd}:    ${e.lengthBlocks}:             ${e.flags.join(',')}`);
    });
    lines.push(`${caseData.path}: ${caseData.extentTree.extents.length} extent(s) found`);
    terminal.typeCommand(`filefrag -v -b4096 ${caseData.path}`, lines);
  });

  document.getElementById('cmdDebugfs')?.addEventListener('click', () => {
    const caseData = getActiveCaseData();
    const meta = caseData.metadata;
    const isRaw = Boolean(caseData.isRawParser);
    const isExt3 = (caseData.fsMode === 'ext3');
    const targetImg = (isRaw || isExt3)
      ? (isExt3 ? '~/ext4_test_suite/images/ext3.img' : '~/ext4_test_suite/images/ext4.img')
      : '/dev/sda2';
    const refExt = caseData.extentTree.extents.find((e) => e.physicalStart > 0) || caseData.extentTree.extents[0];
    const lines = [
      'debugfs 1.46.5 (30-Dec-2021)',
      `Inode: ${meta.inode}   Type: regular    Mode:  ${meta.modeOctal}   Flags: ${isExt3 ? '0x0 (indirect)' : '0x80000 (extents)'}`,
      'Generation: 1238912    Version: 0x00000000:00000001',
      `User:  ${isRaw || isExt3 ? '0' : '1000'}   Group:  ${isRaw || isExt3 ? '0' : '1000'}   Project:     0   Size: ${meta.sizeBytes}`,
      'File ACL: 0',
      `Links: ${meta.links}   Blockcount: ${meta.sectors512}`,
      'Fragment:  Address: 0    Number: 0    Size: 0',
      ` ctime: 0x67332c91:b2413244 -- ${meta.timestamps.ctime}`,
      ` atime: 0x67332c91:b2413244 -- ${meta.timestamps.atime}`,
      ` mtime: 0x67332c91:b2413244 -- ${meta.timestamps.mtime}`,
      `crtime: 0x67332c91:b2413244 -- ${meta.timestamps.btime}`,
      isExt3 ? 'BLOCKS:' : 'EXTENTS:',
      ` (0-${Math.max(0, refExt.lengthBlocks - 1)}): ${refExt.physicalStart}-${refExt.physicalEnd}`
    ];
    terminal.typeCommand(`${isRaw ? '' : 'sudo '}debugfs -R "stat <${meta.inode}>" ${targetImg}`, lines);
  });

  document.getElementById('btnClearTerm')?.addEventListener('click', () => terminal.clear());

  // 10. Nút Dừng Server Python
  const btnShutdown = document.getElementById('btnShutdown');
  if (btnShutdown) {
    btnShutdown.addEventListener('click', async () => {
      if (confirm('Bạn có muốn tắt hoàn toàn Python Server không?\nSau khi tắt, cổng 8080 sẽ được giải phóng và không còn tiến trình nào chạy ngầm.')) {
        btnShutdown.textContent = 'Đang dừng...';
        btnShutdown.disabled = true;
        let stopped = false;
        try {
          const resp = await fetch('/shutdown');
          stopped = resp.ok;
        } catch (e) {}
        if (stopped) {
          alert('Đã tắt Python Server thành công! Không còn tiến trình nào chạy ngầm.\nBạn có thể đóng tab trình duyệt này.');
          window.close();
        } else {
          alert('Server hiện tại không hỗ trợ /shutdown (có thể bạn đang chạy http.server tĩnh).\nHãy bấm nút Stop (■) ở góc trên phải VS Code hoặc Ctrl+C trong Terminal.');
          btnShutdown.textContent = '⏹ Dừng Server';
          btnShutdown.disabled = false;
        }
      }
    });
  }

  // Khởi động mặc định Case 1 & khôi phục chế độ Ext4/Ext3
  if (document.documentElement.getAttribute('data-ui') === 'ui5') {
    document.getElementById('cardInode')?.classList.add('collapsed');
    document.getElementById('cardCompare')?.classList.add('collapsed');
  }
  setFsMode(activeFsMode, false);
  switchCase('case1', true);
});
