/**
 * VISUALIZER.JS - Ext4 Inode, Extent Tree & Disk Layout Renderer
 * Trực quan hóa cấu trúc dữ liệu trên đĩa và công cụ so sánh đối chứng
 */

class SystemVisualizer {
  constructor(containers) {
    this.inodeTable = document.getElementById(containers.inodeTableId);
    this.treeHeader = document.getElementById(containers.treeHeaderId);
    this.treeLeaves = document.getElementById(containers.treeLeavesId);
    this.diskStrip = document.getElementById(containers.diskStripId);
    this.ext3Card = document.getElementById(containers.ext3CardId);
    this.ext4Card = document.getElementById(containers.ext4CardId);
    this.bindTheoryAccordion();
  }

  bindTheoryAccordion() {
    document.querySelectorAll('#tradeoffAccordion .tradeoff-trigger').forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => {
        const item = btn.closest('.tradeoff-item');
        if (item) item.classList.toggle('is-open');
      });
    });
  }

  render(caseData) {
    this.syncSectionTitles(caseData);
    this.renderInode(caseData.metadata, caseData.filesystem, caseData);
    this.renderExtentTree(caseData.extentTree, caseData);
    this.renderDiskLayout(caseData);
    this.renderComparison(caseData.ext3Comparison, caseData);
    this.syncTheoryTab(caseData);
  }

  syncTheoryTab(caseData) {
    if (!caseData) return;
    const isExt3 = (caseData.fsMode === 'ext3');
    const caseId = caseData.id || 'case1';

    const ctxBadge = document.getElementById('theoryActiveContextBadge');
    if (ctxBadge) {
      ctxBadge.textContent = `★ Đồng bộ: ${caseId.toUpperCase()} (${isExt3 ? 'EXT3' : 'EXT4'})`;
      ctxBadge.className = `badge-pill ${isExt3 ? 'warning' : 'success'}`;
    }

    // Highlight nhánh Ext3 vs Ext4 trong sơ đồ Byte Map
    const bExt3 = document.getElementById('theoryBranchExt3');
    const bExt4 = document.getElementById('theoryBranchExt4');
    const badge3 = document.getElementById('branchBadgeExt3');
    const badge4 = document.getElementById('branchBadgeExt4');
    if (bExt3 && bExt4) {
      bExt3.classList.toggle('is-active-branch', isExt3);
      bExt4.classList.toggle('is-active-branch', !isExt3);
    }
    if (badge3) badge3.textContent = isExt3 ? '★ Đang xem • Indirect Pointers (32-bit)' : 'Indirect Pointers (32-bit)';
    if (badge4) badge4.textContent = !isExt3 ? '★ Đang xem • Extent Tree' : 'Extent Tree (48-bit)';

    const blockMap = {
      case1: { sections: ['theoryBlockFormulas', 'theoryBlockTradeoffs'], osRow: 'structure', topic: 'metadata-crossover', byteTarget: null },
      case2: { sections: ['theoryBlockFormulas', 'theoryBlockTradeoffs'], osRow: 'structure', topic: 'sparse-vs-unwritten', byteTarget: null },
      case3: { sections: ['theoryBlockOsMap', 'theoryBlockTradeoffs'], osRow: 'policy', topic: 'sparse-vs-unwritten', byteTarget: null },
      case4: { sections: ['theoryBlockFormulas', 'theoryBlockTradeoffs'], osRow: 'mechanism', topic: 'metadata-crossover', byteTarget: null },
      case5: { sections: ['theoryBlockOsMap', 'theoryBlockTradeoffs'], osRow: 'entry', topic: 'fiemap-ext3', byteTarget: null },
      case6: { sections: ['theoryBlockOsMap', 'theoryBlockTradeoffs'], osRow: 'policy', topic: 'page-cache', byteTarget: null },
      case7: { sections: ['theoryBlockByteMap', 'theoryBlockFormulas'], osRow: 'mechanism', topic: 'fiemap-ext3', byteTarget: 'both' }
    };
    const cfg = blockMap[caseId] || blockMap.case1;

    const secBadges = [
      ['theoryBlockByteMap', 'badgeTheoryByteMap'],
      ['theoryBlockFormulas', 'badgeTheoryFormulas'],
      ['theoryBlockOsMap', 'badgeTheoryOsMap'],
      ['theoryBlockTradeoffs', 'badgeTheoryTradeoffs']
    ];
    secBadges.forEach(([secId, badgeId]) => {
      const sec = document.getElementById(secId);
      const bd = document.getElementById(badgeId);
      const hit = cfg.sections.includes(secId);
      if (sec) sec.classList.toggle('is-context-active', hit);
      if (bd) bd.classList.toggle('hidden', !hit);
    });

    document.getElementById('byteBlockGdt')?.classList.toggle('is-highlight-byte', cfg.byteTarget === 'both');
    document.getElementById('byteBlockInode')?.classList.toggle('is-highlight-byte', cfg.byteTarget === 'both');

    document.querySelectorAll('.os-map-table tbody tr').forEach((tr) => {
      tr.classList.toggle('is-context-row', tr.getAttribute('data-os-row') === cfg.osRow);
    });

    document.querySelectorAll('#tradeoffAccordion .tradeoff-item').forEach((item) => {
      const match = (item.getAttribute('data-topic') === cfg.topic);
      item.classList.toggle('is-open', match);
      item.classList.toggle('is-context-match', match);
      const tBadge = item.querySelector('.topic-ctx-badge');
      if (tBadge) tBadge.classList.toggle('hidden', !match);
    });
  }

  syncSectionTitles(caseData) {
    const isExt3 = (caseData.fsMode === 'ext3');
    const tabInodeBtn = document.getElementById('tabInodeBtn');
    const pipelineTitle = document.getElementById('cardPipelineTitle');
    const pipelineTag = document.getElementById('cardPipelineTag');
    const inodeTitle = document.getElementById('cardInodeTitle');
    const inodeTag = document.getElementById('cardInodeTag');
    const inodeSub = document.getElementById('cardInodeSub');
    const inodeBadge = document.getElementById('inodeSizeBadge');
    const treeTitle = document.getElementById('treeBoxTitle');
    const treeSub = document.getElementById('treeBoxSub');
    const treeListLabel = document.getElementById('treeListLabel');
    const blocksTitle = document.getElementById('cardBlocksTitle');
    const blocksTag = document.getElementById('cardBlocksTag');
    const blocksSub = document.getElementById('cardBlocksSub');
    const compareBadge = document.getElementById('cardCompareActiveBadge');

    if (tabInodeBtn) tabInodeBtn.textContent = isExt3 ? '2. Inode & i_block[15]' : '2. Inode & Extent';
    if (pipelineTitle) {
      pipelineTitle.textContent = isExt3
        ? '1. Quy Trình Đọc / Ghi & Con Trỏ Indirect (Ext3)'
        : '1. Data Packaging & Transit Pipeline (Ext4)';
    }
    if (pipelineTag) pipelineTag.textContent = isExt3 ? 'EXT3 Indirect Flow' : 'EXT4 Extent Flow';

    if (inodeTitle) {
      inodeTitle.textContent = isExt3
        ? '2. Cấu Trúc Inode & Mảng 15 Con Trỏ (i_block[15])'
        : '2. Cấu Trúc Inode (256 Bytes) & Cây Extent (H-Tree)';
    }
    if (inodeTag) inodeTag.textContent = isExt3 ? 'EXT3 Indirect Pointers' : 'EXT4 Disk Metadata';
    if (inodeSub) {
      inodeSub.textContent = isExt3
        ? (caseData.isBenchmark ? 'generic_block_fiemap() + i_block[15]' : '12 Direct + Single / Double Indirect')
        : 'statx() + FS_IOC_FIEMAP';
    }
    if (inodeBadge) {
      inodeBadge.textContent = isExt3 ? '128B Gốc (256B mkfs)' : '256 Bytes';
      inodeBadge.style.color = isExt3 ? '#f59e0b' : '#10b981';
    }
    if (treeTitle) treeTitle.textContent = isExt3 ? 'Mảng Con Trỏ i_block[15]' : 'Cây Extent (i_data Root)';
    if (treeSub) {
      treeSub.textContent = isExt3 ? '15 × 32-bit Pointers (60B)' : '60 Bytes Root Node';
      treeSub.style.color = isExt3 ? '#f59e0b' : '#8b5cf6';
    }
    if (treeListLabel) {
      treeListLabel.textContent = isExt3
        ? 'Danh sách đoạn khối qua Con trỏ Direct / Indirect:'
        : 'Danh sách Node lá (Extents Mapping):';
    }

    if (blocksTitle) {
      blocksTitle.textContent = isExt3
        ? '3. Bản Đồ Block Ext3 (Data Blocks + Indirect Metadata Phụ)'
        : '3. Bản Đồ Khối Vật Lý & Quản Lý Đĩa (Block Allocation Map)';
    }
    if (blocksTag) blocksTag.textContent = isExt3 ? 'EXT3 Storage + Meta Overhead' : 'EXT4 Storage Layout';
    if (blocksSub) {
      blocksSub.textContent = isExt3
        ? 'Trục Ext3 [LBN] ➔ Hiển thị cả khối dữ liệu & các block Indirect Metadata phải tốn thêm'
        : 'Trục Khối Logic [LBN 0..N] ➔ Ánh xạ Khối Vật lý trên đĩa [PBN]';
    }
    if (compareBadge) {
      compareBadge.textContent = isExt3 ? 'Đang xem: EXT3 (Indirect)' : 'Đang xem: EXT4 (Extent)';
      compareBadge.style.color = isExt3 ? '#f59e0b' : '#10b981';
    }
  }

  renderInode(meta, fs, caseData) {
    const isExt3 = (caseData && caseData.fsMode === 'ext3');
    this.inodeTable.innerHTML = `
      <tr>
        <td class="label">Hệ tệp / Chuẩn đĩa</td>
        <td class="val" style="color:${isExt3 ? '#f59e0b' : '#10b981'}; font-weight:600;">${fs ? fs.type : (isExt3 ? 'EXT3' : 'EXT4')}</td>
      </tr>
      <tr>
        <td class="label">Inode Number (i_ino)</td>
        <td class="val">${meta.inode || 'N/A (EOPNOTSUPP)'}</td>
      </tr>
      <tr>
        <td class="label">Quyền (Mode)</td>
        <td class="val">${meta.mode} (${meta.modeOctal})</td>
      </tr>
      <tr>
        <td class="label">Chủ sở hữu (UID/GID)</td>
        <td class="val">${meta.owner}</td>
      </tr>
      <tr>
        <td class="label">Kích thước Logic</td>
        <td class="val">${meta.sizeHuman} (${meta.sizeBytes.toLocaleString()} bytes)</td>
      </tr>
      <tr>
        <td class="label">Khối đĩa thực (512B)</td>
        <td class="val">${meta.sectors512} sectors ➔ <b>${meta.diskSizeHuman}</b></td>
      </tr>
      <tr>
        <td class="label">Optimal I/O Block</td>
        <td class="val">${meta.optimalIoSize} bytes</td>
      </tr>
      <tr class="highlight">
        <td class="label">${isExt3 ? 'Vùng i_block[15] (60B)' : 'Vùng i_data[60]'}</td>
        <td class="val">${isExt3 ? '12 Direct + Single / Double / Triple Indirect (KHÔNG Extent)' : 'EXT4 Extent Root Header & Leaves'}</td>
      </tr>
      <tr>
        <td class="label">Birth Time (crtime)</td>
        <td class="val" style="color: ${isExt3 ? 'var(--text-muted)' : 'var(--color-brand)'}; font-weight:600;">${meta.timestamps.btime}</td>
      </tr>
      <tr>
        <td class="label">Modify Time (mtime)</td>
        <td class="val">${meta.timestamps.mtime}</td>
      </tr>
      <tr>
        <td class="label">Change Time (ctime)</td>
        <td class="val">${meta.timestamps.ctime}</td>
      </tr>
    `;
  }

  renderExtentTree(tree, caseData) {
    const isExt3 = (caseData && caseData.fsMode === 'ext3');
    const comp = caseData ? caseData.ext3Comparison : null;
    const hdr = tree.header;
    if (isExt3) {
      this.treeHeader.innerHTML = `
        <div><b>Cơ chế:</b> <span style="color:#f59e0b;">i_block[15]</span> (32-bit)</div>
        <div><b>Direct [0..11]:</b> ${comp ? comp.directBlocks : 0} blks</div>
        <div><b>Indirect Meta:</b> +${comp ? comp.metadataBlocksNeeded : 0} blks (${comp ? (comp.metadataBytes / 1024).toFixed(1) : '0.0'} KB)</div>
        <div><b>Extent Tree:</b> Không dùng</div>
      `;
    } else {
      this.treeHeader.innerHTML = `
        <div><b>eh_magic:</b> <span style="color:#10b981;">${hdr.magic}</span> (EXT4_EXT_MAGIC)</div>
        <div><b>eh_entries:</b> ${hdr.entries}</div>
        <div><b>eh_max:</b> ${hdr.maxEntries}</div>
        <div><b>eh_depth:</b> ${hdr.depth} (${hdr.depth === 0 ? 'Leaf Nodes' : 'Index Nodes'})</div>
      `;
    }

    this.treeLeaves.innerHTML = '';
    tree.extents.forEach((ext) => {
      const item = document.createElement('div');
      item.className = 'tree-leaf-item';
      
      let flagBadges = ext.flags.map(f => {
        if (f === 'LAST') return '<span class="badge-pill warning" style="font-size:9px;">LAST</span>';
        if (f === 'UNWRITTEN') return '<span class="badge-pill info" style="font-size:9px;">UNWRITTEN</span>';
        if (f === 'DELALLOC' || f === 'UNKNOWN_LOC' || f === 'EOPNOTSUPP' || f === 'MUST_ZERO_FILL' || f === 'NO_DELALLOC') {
          return '<span class="badge-pill danger" style="font-size:9px;">' + f + '</span>';
        }
        if (f === 'AFTER_FSYNC' || f === 'FIEMAP_2_CALLS' || f === 'RAW_48BIT_MATCH' || f === 'ALLOC_AT_WRITE' || f === 'PBN_LOCKED') {
          return '<span class="badge-pill success" style="font-size:9px;">' + f + '</span>';
        }
        if (f === 'VIA_SINGLE_IND' || f === 'VIA_DOUBLE_IND') {
          return '<span class="badge-pill warning" style="font-size:9px;">' + f + '</span>';
        }
        return '<span class="badge-pill" style="font-size:9px; background:var(--bg-secondary); color:var(--text-muted); border:1px solid var(--border-subtle);">' + f + '</span>';
      }).join(' ');

      const rowPrefix = isExt3 ? `Run #${ext.index}` : `#${ext.index}`;
      item.innerHTML = `
        <span style="color:var(--text-muted);">${rowPrefix}</span>
        <span style="color:var(--color-brand); font-weight:600;">Blk ${ext.logicalStart}..${ext.logicalEnd}</span>
        <span style="color:var(--color-contiguous); font-weight:600;">PBN ${ext.physicalStart}..${ext.physicalEnd}</span>
        <span style="color:var(--text-primary); font-weight:600;">${ext.lengthBlocks} blks</span>
        <div>${flagBadges}</div>
      `;
      this.treeLeaves.appendChild(item);
    });
  }

  renderDiskLayout(caseData) {
    this.diskStrip.innerHTML = '';
    const extents = caseData.extentTree.extents;
    const isExt3 = (caseData.fsMode === 'ext3');
    const comp = caseData.ext3Comparison;

    const createIndirectChip = (label, metaBlks, desc) => {
      const mChip = document.createElement('div');
      mChip.className = 'block-chip indirect-meta';
      mChip.innerHTML = `
        <div style="font-weight:700;">${label}</div>
        <div style="font-size:9px;">+${metaBlks} blk (${(metaBlks * 4)} KB)</div>
        <div class="block-tooltip">
          <b>Block Metadata Gián Tiếp của Ext3</b><br>
          • Tốn thêm ${metaBlks} block vật lý (${metaBlks * 4096} bytes) ngoài Inode<br>
          • ${desc}<br>
          • Trong khi Ext4 lưu gọn ngay trong Inode (0 block gián tiếp ngoài)!
        </div>
      `;
      return mChip;
    };

    if (isExt3 && comp && comp.metadataBlocksNeeded > 0 && !caseData.isUnsupportedExt3) {
      this.diskStrip.appendChild(
        createIndirectChip(
          'Ind Meta',
          comp.metadataBlocksNeeded,
          comp.explanation || 'Chứa các con trỏ 32-bit trỏ tới block dữ liệu'
        )
      );
    }

    for (let i = 0; i < extents.length; i++) {
      const ext = extents[i];

      // Trường hợp đặc biệt Case 6 (DELALLOC): hiển thị chuyển đổi Trước -> Sau fsync()
      if (caseData.isDelalloc && i > 0) {
        const fsyncArrow = document.createElement('div');
        fsyncArrow.className = 'gap-indicator';
        fsyncArrow.style.color = 'var(--color-contiguous)';
        fsyncArrow.style.borderColor = 'var(--color-contiguous)';
        fsyncArrow.style.background = 'var(--color-contiguous-bg)';
        fsyncArrow.innerHTML = '<div>➔ fsync()</div><div style="font-size:8.5px; opacity:0.9;">RAM → Đĩa</div>';
        this.diskStrip.appendChild(fsyncArrow);
      } else if (i > 0) {
        const prevExt = extents[i - 1];
        if (ext.logicalStart > prevExt.logicalEnd + 1) {
          const holeBlocks = ext.logicalStart - (prevExt.logicalEnd + 1);
          const holeChip = document.createElement('div');
          holeChip.className = 'block-chip sparse-hole';
          holeChip.innerHTML = `
            <div>HOLE</div>
            <div style="font-size:9px;">+${holeBlocks} blks rỗng</div>
            <div class="block-tooltip">Lỗ hổng Logic: Khối ${prevExt.logicalEnd + 1}..${ext.logicalStart - 1} (${(holeBlocks * 4).toLocaleString()} KB)<br>Không tốn block dữ liệu (Ext3 vẫn tốn block Indirect để bắc cầu!)</div>
          `;
          this.diskStrip.appendChild(holeChip);
        } else if (ext.physicalStart !== prevExt.physicalEnd + 1) {
          // Physical Gap (Fragmentation)
          const gapBlocks = ext.physicalStart - (prevExt.physicalEnd + 1);
          const gapDiv = document.createElement('div');
          gapDiv.className = 'gap-indicator';
          gapDiv.innerHTML = `<div>⇄ GAP</div><div style="font-size:8.5px; opacity:0.9;">+${Math.abs(gapBlocks).toLocaleString()} PBN</div>`;
          this.diskStrip.appendChild(gapDiv);
        }
      }

      // Render Extent / Pointer Block Chip
      const chip = document.createElement('div');
      let typeClass = 'contiguous';
      if (ext.status === 'DELALLOC') typeClass = 'delalloc';
      else if (ext.status === 'UNWRITTEN') typeClass = 'unwritten';
      else if (ext.status === 'EOPNOTSUPP') typeClass = 'eopnotsupp';
      else if (caseData.id === 'case4') typeClass = 'fragment';

      chip.className = `block-chip ${typeClass}`;
      const pbnText = (ext.status === 'DELALLOC')
        ? 'RAM (PBN=0)'
        : (ext.status === 'EOPNOTSUPP' ? 'Phải đổ 0x00 thật' : `${ext.physicalStart} .. ${ext.physicalEnd}`);

      let chipLabel = 'Ext #' + ext.index;
      if (ext.status === 'DELALLOC') chipLabel = 'RAM Cache';
      else if (ext.status === 'EOPNOTSUPP') chipLabel = 'EOPNOTSUPP';
      else if (isExt3) {
        if (ext.flags.some(f => f.includes('DOUBLE_IND'))) chipLabel = 'Double Ind';
        else if (ext.flags.some(f => f.includes('SINGLE_IND'))) chipLabel = 'Single Ind';
        else if (ext.flags.some(f => f.startsWith('DIRECT') || f.includes('ALLOC_AT_WRITE'))) chipLabel = 'Direct Ptr';
        else chipLabel = 'Run #' + ext.index;
      }

      chip.innerHTML = `
        <div style="font-weight:600;">${chipLabel}</div>
        <div style="font-size:9px;">${ext.lengthBlocks} blk</div>
        <div class="block-tooltip">
          <b>${isExt3 ? 'Đoạn Ext3' : 'Extent'} #${ext.index} (${ext.status})</b><br>
          • Logical Blocks: ${ext.logicalStart} .. ${ext.logicalEnd}<br>
          • Physical Blocks: ${pbnText}<br>
          • Kích thước: ${ext.lengthBlocks} blocks (${(ext.lengthBytes / 1024).toFixed(1)} KiB)<br>
          • Cờ: ${ext.flags.join(', ')}
        </div>
      `;
      this.diskStrip.appendChild(chip);
    }

    if (isExt3 && caseData.isUnsupportedExt3 && comp && comp.metadataBlocksNeeded > 0) {
      this.diskStrip.appendChild(
        createIndirectChip(
          'Nếu posix_fallocate',
          comp.metadataBlocksNeeded,
          'Phải ghi thật 512 blocks 0x00 + tốn 2 blocks Indirect!'
        )
      );
    }
  }

  renderComparison(comp, caseData) {
    const isExt3 = (caseData.fsMode === 'ext3');
    this.ext3Card.classList.toggle('is-selected', isExt3);
    this.ext3Card.classList.toggle('is-dimmed', !isExt3);
    this.ext4Card.classList.toggle('is-selected', !isExt3);
    this.ext4Card.classList.toggle('is-dimmed', isExt3);

    const ext3Badge = isExt3
      ? '<span class="badge-pill warning" style="font-size:10px;">ĐANG CHỌN • i_block[15]</span>'
      : '<span class="badge-pill" style="font-size:10px; background:var(--bg-secondary); color:var(--text-muted);">i_block[15]</span>';
    const ext4Badge = !isExt3
      ? '<span class="badge-pill success" style="font-size:10px;">ĐANG CHỌN • Extent Tree</span>'
      : '<span class="badge-pill" style="font-size:10px; background:var(--bg-secondary); color:var(--text-muted);">Extent Tree (H-Tree)</span>';

    let ext3Behavior = 'KHÔNG (Phải ghi đè số 0)';
    let ext4Behavior = 'Có UNWRITTEN + DELALLOC + 48-bit';
    if (caseData.id === 'case2') {
      ext3Behavior = `Tốn ${comp.metadataBlocksNeeded} block Indirect rỗng (${(comp.metadataBytes / 1024).toFixed(0)} KB)`;
      ext4Behavior = '0 block Indirect phụ (3 Extents = 36 B)';
    } else if (caseData.id === 'case5') {
      ext3Behavior = 'Kernel vẫn hỗ trợ FIEMAP trên Ext3';
      ext4Behavior = 'FIEMAP (2 calls) + Extent gốc (12 B)';
    } else if (caseData.id === 'case6') {
      ext3Behavior = 'Dùng RAM Page Cache, chốt PBN ngay write()';
      ext4Behavior = 'Dùng RAM Page Cache, hoãn PBN (DELALLOC=0)';
    }

    this.ext3Card.innerHTML = `
      <div class="compare-header">
        <h4 style="color:#f59e0b;">Kiến trúc Ext2 / Ext3</h4>
        ${ext3Badge}
      </div>
      <div class="compare-stat-row">
        <span class="stat-label">Cơ chế quản lý</span>
        <span class="stat-val">${comp.mechanism}</span>
      </div>
      <div class="compare-stat-row">
        <span class="stat-label">Con trỏ Direct (Trực tiếp)</span>
        <span class="stat-val">${comp.directBlocks} blocks (Tối đa 12)</span>
      </div>
      <div class="compare-stat-row">
        <span class="stat-label">Con trỏ Indirect (Cấp 1 / 2)</span>
        <span class="stat-val">${comp.indirectBlocks1} / ${comp.indirectBlocks2} blocks</span>
      </div>
      <div class="compare-stat-row">
        <span class="stat-label">Khối metadata phụ tốn thêm</span>
        <span class="stat-val" style="color:var(--color-fragment);">+${comp.metadataBlocksNeeded} blocks (${(comp.metadataBytes / 1024).toFixed(1)} KB)</span>
      </div>
      <div class="compare-stat-row">
        <span class="stat-label">Đặc trưng Case này (Ext3)</span>
        <span class="stat-val" style="color:#f59e0b;">${ext3Behavior}</span>
      </div>
      <div class="compare-note">${comp.explanation}</div>
    `;

    this.ext4Card.innerHTML = `
      <div class="compare-header">
        <h4 style="color:#10b981;">Kiến trúc Ext4 Hiện đại</h4>
        ${ext4Badge}
      </div>
      <div class="compare-stat-row">
        <span class="stat-label">Cơ chế quản lý</span>
        <span class="stat-val">Cây Extent [Logical, Physical, Len]</span>
      </div>
      <div class="compare-stat-row">
        <span class="stat-label">Số lượng Extents dùng</span>
        <span class="stat-val" style="color:#10b981;">${isExt3 ? 'So sánh: dùng Extent gọn hơn' : `${caseData.extentTree.extents.length} Extent(s) (Depth ${caseData.extentTree.header.depth})`}</span>
      </div>
      <div class="compare-stat-row">
        <span class="stat-label">Chi phí Metadata Extent</span>
        <span class="stat-val" style="color:#10b981;">Chỉ ${comp.ext4MetadataBytes} bytes (Gói gọn trong Inode)</span>
      </div>
      <div class="compare-stat-row">
        <span class="stat-label">Tiết kiệm Metadata I/O</span>
        <span class="stat-val" style="color:var(--color-brand);">Giảm ${comp.savedPercent} I/O overhead</span>
      </div>
      <div class="compare-stat-row">
        <span class="stat-label">Đặc trưng Case này (Ext4)</span>
        <span class="stat-val" style="color:#10b981;">${ext4Behavior}</span>
      </div>
      <div class="compare-note">Khối vật lý 48-bit, hỗ trợ cấp phát trễ (DELALLOC) và fallocate với cờ UNWRITTEN an toàn tuyệt đối.</div>
    `;
  }
}

window.SystemVisualizer = SystemVisualizer;
