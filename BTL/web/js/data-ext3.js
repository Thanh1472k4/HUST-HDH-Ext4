/**
 * DATA-EXT3.JS — Dữ liệu chế độ Ext3 (Indirect Pointers) cho Case 1..7
 * Cho phép bấm nút gạt [Ext4 ⇄ Ext3] để đối chứng trực tiếp từng kịch bản.
 * Chuẩn xác kiến trúc nhân Linux:
 *  - Case 2: Ext3 tốn thêm 3 block Indirect trung gian (12 KB) toàn số 0 để bắc cầu tới offset 4MB & 10MB.
 *  - Case 3: Ext3 KHÔNG hỗ trợ fallocate UNWRITTEN (EOPNOTSUPP) — phải đổ 0 thật xuống đĩa.
 *  - Case 5: Linux Kernel VẪN chạy được FS_IOC_FIEMAP trên Ext3 (gom tạm từ i_block); so sánh FIBMAP vs FIEMAP & chi phí metadata.
 *  - Case 6: Cả Ext3 & Ext4 ĐỀU dùng RAM Page Cache; khác ở chỗ Ext3 chốt sẵn PBN != 0 ngay lúc write(), không có DELALLOC.
 *  - Case 7: Raw Parser tự đọc ext3.img (GDT 32B, Direct + Single + Double Indirect).
 */

const EXT3_CASES_DATA = {
  case1: {
    id: "case1",
    fsMode: "ext3",
    isRawParser: true,
    rawFile: "case1_contiguous.dat",
    name: "Case 1 (Ext3): Contiguous 1MB trên ext3.img (Indirect Block)",
    path: "/home/thanh/ext4_test_suite/images/ext3.img :: case1_contiguous.dat",
    command: "./raw_ext_parser ~/ext4_test_suite/images/ext3.img --file case1_contiguous.dat",
    badge: "12 Direct + 1 Indirect (4KB phụ)",
    badgeColor: "warning",
    description: "Chế độ Ext3: File 1MB (256 blocks) vượt quá 12 con trỏ Direct (48 KB) -> Ext3 phải cấp thêm 1 block Single Indirect (4096 B) chỉ để lưu 244 con trỏ 32-bit còn lại. Trên Ext4 chỉ tốn đúng 1 Extent (12 B) trong Inode!",
    layerLabels: [
      "1. Superblock Ext3",
      "2. GDT 32-bit",
      "3. Inode Offset",
      "4. Direct+Indirect",
      "5. So sánh Ext4"
    ],
    filesystem: {
      magic: "0xEF53",
      type: "EXT3 Raw Image (NO EXTENTS — 15 con trỏ i_block)",
      blockSize: 4096,
      totalBlocks: 12288,
      freeBlocks: 9200,
      totalInodes: 12288,
      freeInodes: 12270
    },
    metadata: {
      inode: 13,
      mode: "-rw-r--r--",
      modeOctal: "0644",
      owner: "root (0) / root (0)",
      links: 1,
      sizeBytes: 1048576,
      sizeHuman: "1.00 MiB",
      sectors512: 2056,
      diskSizeHuman: "1028 KiB (gồm 4 KiB Indirect)",
      optimalIoSize: 4096,
      timestamps: {
        btime: "Không hỗ trợ (Ext3 không có Birth Time)",
        atime: "2026-12-03 09:20:00.000000000",
        mtime: "2026-12-03 09:20:00.000000000",
        ctime: "2026-12-03 09:20:00.000000000"
      }
    },
    extentTree: {
      header: { magic: "N/A (Ext3)", entries: 2, maxEntries: 15, depth: 1, generation: 0 },
      extents: [
        { index: 0, logicalStart: 0, logicalEnd: 11, physicalStart: 1024, physicalEnd: 1035, lengthBlocks: 12, lengthBytes: 49152, flags: ["DIRECT_0..11"], status: "WRITTEN", isLast: false },
        { index: 1, logicalStart: 12, logicalEnd: 255, physicalStart: 1037, physicalEnd: 1280, lengthBlocks: 244, lengthBytes: 999424, flags: ["SINGLE_INDIRECT_12", "LAST"], status: "WRITTEN", isLast: true }
      ]
    },
    evaluation: {
      totalBlocks: 256,
      gaps: 1,
      fragRate: "Tốn 1 Block Indirect phụ (4096 B)",
      status: "EXT3 INDIRECT — XEN 1 BLOCK SỔ CHỈ ĐƯỜNG"
    },
    ext3Comparison: {
      mechanism: "15 con trỏ i_block[15] (12 Direct + 244 Single Indirect)",
      directBlocks: 12,
      indirectBlocks1: 244,
      indirectBlocks2: 0,
      indirectBlocks3: 0,
      metadataBlocksNeeded: 1,
      metadataBytes: 4096,
      ext4MetadataBytes: 12,
      savedPercent: "99.7%",
      explanation: "Ext3 mất 1 block vật lý (#1036) chỉ để làm sổ chỉ đường trỏ tới 244 block còn lại. Nếu bật sang Ext4, toàn bộ 256 blocks gom gọn vào đúng 1 Extent (12 bytes) ngay trong Inode!"
    },
    pipelineSteps: [
      {
        step: 1,
        title: "1. Đọc Superblock Ext3",
        sub: "Xác nhận s_feature_incompat không có cờ EXTENTS",
        detail: "Mở ext3.img bằng pread(), kiểm tra magic 0xEF53, block_size = 4096, cờ EXT4_FEATURE_INCOMPAT_EXTENTS = 0 -> chế độ Ext3 Indirect.",
        formula: {
          label: "Công thức 1: Kiểm tra ngưỡng Direct Blocks của Ext3",
          expr: "Direct_Max = 12 × block_size ;  Blocks_Needed = file_size / block_size",
          substituted: "Direct_Max = 12 × 4096 = 48 KiB ;  Blocks_Needed = 1,048,576 / 4096 = 256",
          result: "256 > 12 -> Bắt buộc dùng tầng Single Indirect (i_block[12])",
          note: "Mọi file > 48 KiB trên Ext3 đều không thể chứa đủ trong Inode."
        },
        structCode: `// Ext3 i_block[15]:
// i_block[0..11] -> 12 Data Blocks đầu tiên (48 KiB)
// i_block[12]    -> Trỏ tới 1 Block Indirect chứa 244 con trỏ 32-bit`
      },
      {
        step: 2,
        title: "2. Đọc GDT 32-bit & Định vị Inode",
        sub: "Tính tọa độ Inode trên ext3.img",
        detail: "Đọc Group Descriptor (s_desc_size = 32B) để tìm bg_inode_table và trích xuất 60 bytes i_block[15].",
        formula: {
          label: "Công thức 2: Định vị GDT 32-bit",
          expr: "gdt_off = block_size + group × 32",
          substituted: "gdt_off = 4096 + 0 × 32 = 4096 (0x1000)",
          result: "Lấy được bg_inode_table và đọc 60 bytes i_block[15]",
          note: "Ext3 không có Birth Time (btime) độ phân giải nanosecond như Ext4."
        },
        structCode: `// 12 Direct blocks + 1 Single Indirect pointer`
      },
      {
        step: 3,
        title: "3. Đọc 12 Con Trỏ Direct [0..11]",
        sub: "Lấy 48 KiB đầu tiên của file",
        detail: "12 con trỏ 32-bit đầu trỏ thẳng ra 12 data blocks. Ngay sau block thứ 12 là block Indirect #1036 (chứa danh sách địa chỉ).",
        formula: {
          label: "Công thức 3: Dữ liệu phủ bởi Direct Pointers",
          expr: "Direct_Bytes = 12 × 4096",
          substituted: "Direct_Bytes = 49,152 bytes (48 KiB)",
          result: "Còn lại 256 - 12 = 244 blocks phải đọc gián tiếp",
          note: "Mỗi con trỏ 32-bit trong Ext3 tốn 4 bytes."
        },
        structCode: `for (int i = 0; i < 12; i++) read_le32(iblock + i * 4);`
      },
      {
        step: 4,
        title: "4. Nhảy Sang Single Indirect [12] Đọc 244 Con Trỏ",
        sub: "Tốn thêm 1 thao tác đọc block metadata 4096B",
        detail: "Đọc block #1036 để lấy 244 số hiệu block tiếp theo (#1037..#1280). Vì có block metadata chen giữa, mạch dữ liệu bị ngắt bởi 1 block sổ chỉ đường.",
        formula: {
          label: "Công thức 4: Chi phí Metadata của Ext3 vs Ext4",
          expr: "Meta_Ext3 = 4096 B (1 Indirect Block)  vs  Meta_Ext4 = 12 B (1 Extent)",
          substituted: "Tiết kiệm khi sang Ext4 = (1 - 12 / 4096) × 100%",
          result: "Ext4 tiết kiệm 99.7% chi phí Metadata I/O",
          note: "Bấm nút '⚡ Chạy C Thật' dưới Terminal để chạy raw_ext_parser trực tiếp trên ext3.img!"
        },
        structCode: `// Block #1036 chứa: [1037, 1038, 1039, ..., 1280, 0, 0, ...]`
      },
      {
        step: 5,
        title: "5. Kết Luận So Sánh Contiguous Ext3 vs Ext4",
        sub: "Cùng file 1MB liên tục — chênh lệch rõ rệt",
        detail: "Ext3 tốn 1 block metadata phụ (4 KiB) và 256 con trỏ riêng lẻ; Ext4 gom vào 1 Extent 12 bytes nằm luôn trong Inode.",
        formula: {
          label: "Công thức 5: Tóm tắt đối chứng",
          expr: "Ext3: 256 pointers + 1 Indirect Block  ⇄  Ext4: 1 Extent (depth = 0)",
          substituted: "Ext3 Disk = 1028 KiB (1024+4)  |  Ext4 Disk = 1024 KiB",
          result: "Ext4 nhanh hơn & không tốn thêm Disk I/O cho Metadata",
          note: "Hãy gạt công tắc sang Ext4 ở trên để đối chiếu trực tiếp!"
        },
        structCode: `// Ext3: 256 data blocks + 1 indirect metadata block = 257 blocks trên đĩa!`
      }
    ]
  },

  case2: {
    id: "case2",
    fsMode: "ext3",
    isRawParser: true,
    rawFile: "case2_sparse.dat",
    name: "Case 2 (Ext3): Sparse File trên ext3.img (Tốn 3 Block Indirect 12KB!)",
    path: "/home/thanh/ext4_test_suite/images/ext3.img :: case2_sparse.dat",
    command: "./raw_ext_parser ~/ext4_test_suite/images/ext3.img --file case2_sparse.dat",
    badge: "3 Data Blk + 3 Indirect (12KB rỗng!)",
    badgeColor: "danger",
    description: "Điểm yếu chí mạng của Ext3 với Sparse File: Dù chỉ ghi 3 block dữ liệu ở offset 0, 1000 (4MB) và 2500 (10MB), Ext3 vẫn BẮT BUỘC phải cấp phát thêm 3 block Indirect trung gian (12 KB gần như toàn số 0) chỉ để bắc cầu tới block 1000 & 2500 — trong khi Ext4 tốn 0 byte block phụ!",
    layerLabels: [
      "1. Superblock Ext3",
      "2. Direct[0] = Blk 0",
      "3. Single Ind (Blk 1000)",
      "4. Double Ind (Blk 2500)",
      "5. Lãng phí 12KB vs 0B"
    ],
    filesystem: {
      magic: "0xEF53",
      type: "EXT3 Raw Image (Sparse File với Indirect Pointers)",
      blockSize: 4096,
      totalBlocks: 12288,
      freeBlocks: 9190,
      totalInodes: 12288,
      freeInodes: 12269
    },
    metadata: {
      inode: 14,
      mode: "-rw-r--r--",
      modeOctal: "0644",
      owner: "root (0) / root (0)",
      links: 1,
      sizeBytes: 10244096,
      sizeHuman: "9.77 MiB",
      sectors512: 48,
      diskSizeHuman: "24 KiB (12KB Data + 12KB Indirect rỗng!)",
      optimalIoSize: 4096,
      timestamps: {
        btime: "Không hỗ trợ (Ext3 không có Birth Time)",
        atime: "2026-12-03 09:20:00.000000000",
        mtime: "2026-12-03 09:20:00.000000000",
        ctime: "2026-12-03 09:20:00.000000000"
      }
    },
    extentTree: {
      header: { magic: "N/A (Ext3)", entries: 3, maxEntries: 15, depth: 2, generation: 0 },
      extents: [
        { index: 0, logicalStart: 0, logicalEnd: 0, physicalStart: 1281, physicalEnd: 1281, lengthBlocks: 1, lengthBytes: 4096, flags: ["DIRECT_0"], status: "WRITTEN", isLast: false },
        { index: 1, logicalStart: 1000, logicalEnd: 1000, physicalStart: 1283, physicalEnd: 1283, lengthBlocks: 1, lengthBytes: 4096, flags: ["VIA_SINGLE_IND (+4KB)"], status: "WRITTEN", isLast: false },
        { index: 2, logicalStart: 2500, logicalEnd: 2500, physicalStart: 1286, physicalEnd: 1286, lengthBlocks: 1, lengthBytes: 4096, flags: ["VIA_DOUBLE_IND (+8KB)", "LAST"], status: "WRITTEN", isLast: true }
      ]
    },
    evaluation: {
      totalBlocks: 3,
      gaps: 2,
      fragRate: "Tốn thêm 3 Indirect Blocks (12 KB toàn số 0)",
      status: "EXT3 SPARSE — PHẢI BẮC CẦU 3 BLOCK INDIRECT (12 KB)"
    },
    ext3Comparison: {
      mechanism: "15 con trỏ (tốn 1 Single + 2 Double Indirect Blocks toàn số 0)",
      directBlocks: 1,
      indirectBlocks1: 1,
      indirectBlocks2: 2,
      indirectBlocks3: 0,
      metadataBlocksNeeded: 3,
      metadataBytes: 12288,
      ext4MetadataBytes: 36,
      savedPercent: "99.7%",
      explanation: "Để trỏ tới đúng 1 block ở vị trí 1000 và 1 block ở vị trí 2500, Ext3 bị ép cấp phát 3 block trung gian (12.288 bytes) gần như toàn số 0 chỉ để bắc cầu. Ext4 tốn 0 byte block phụ (3 Extent 36B nằm gọn trong Inode)!"
    },
    pipelineSteps: [
      {
        step: 1,
        title: "1. Ghi 3 Mẩu 4KB tại Offset 0, 1000, 2500",
        sub: "Thử thách Sparse File trên Ext3",
        detail: "Logic file dài ~10MB (2501 blocks) nhưng chỉ có 3 blocks dữ liệu thực tại vị trí 0, 1000 và 2500.",
        formula: {
          label: "Công thức 1: Phân vùng chỉ số của 3 block trên Ext3",
          expr: "Direct [0..11] | Single [12..1035] | Double [1036..1049611]",
          substituted: "Blk 0 ∈ Direct ;  Blk 1000 ∈ Single ;  Blk 2500 ∈ Double",
          result: "Bắt buộc mở cả Single Indirect lẫn Double Indirect!",
          note: "Dù ở giữa không có dữ liệu, Ext3 vẫn phải có cầu nối con trỏ tới được vị trí 1000 và 2500."
        },
        structCode: `// Blk 0    -> i_block[0] (Direct)
// Blk 1000 -> i_block[12] (Single Indirect, index 1000-12 = 988)
// Blk 2500 -> i_block[13] (Double Indirect -> L1[1] -> L2[440])`
      },
      {
        step: 2,
        title: "2. Block 0 -> Nằm Ngay Tại Direct[0]",
        sub: "i_block[0] trỏ thẳng Data Block #0",
        detail: "Block đầu tiên dùng con trỏ i_block[0]. Các con trỏ i_block[1..11] mang giá trị 0 (biểu diễn lỗ hổng).",
        formula: {
          label: "Công thức 2: Trạng thái 12 con trỏ Direct",
          expr: "i_block[0] != 0 ;  i_block[1..11] == 0 (Hole 44 KiB)",
          substituted: "Direct data = 1 block (4 KiB) | Holes = 11 blocks",
          result: "Tới block 1000 phải nhảy qua i_block[12]",
          note: "Tại đây vẫn chưa tốn block trung gian."
        },
        structCode: `// i_block[0] = PBN #1281, i_block[1..11] = 0`
      },
      {
        step: 3,
        title: "3. Tốn 1 Block Single Indirect (4KB) Chỉ Cho 1 Con Trỏ Blk 1000",
        sub: "1023 con trỏ còn lại trong block này toàn số 0!",
        detail: "Ext3 phải cấp 1 block vật lý 4KB cho i_block[12]. Trong 1024 ô của block này, chỉ duy nhất ô số [988] chứa địa chỉ Block 1000, 1023 ô còn lại là số 0 lãng phí!",
        formula: {
          label: "Công thức 3: Tính vị trí trong Single Indirect Block",
          expr: "idx = target_blk - 12",
          substituted: "idx = 1000 - 12 = 988 (chỉ 4 bytes có ích / 4096 bytes!)",
          result: "Lãng phí 99.9% dung lượng block Single Indirect (tốn 4 KB)",
          note: "Nếu không có Extent, mọi bước nhảy xa đều phải rải 'giấy trắng' chứa toàn số 0."
        },
        structCode: `// Single Indirect Block:
// [0..987] = 0, [988] = PBN #1283, [989..1023] = 0`
      },
      {
        step: 4,
        title: "4. Tốn Thêm 2 Block Double Indirect (8KB) Chỉ Cho Blk 2500",
        sub: "Cấp 1 block L1 (4KB) + 1 block L2 (4KB) để vươn tới block 2500",
        detail: "Vì 2500 >= 1036, Ext3 bắt buộc nhảy qua i_block[13] -> cấp 1 block L1 (4KB) -> cấp tiếp 1 block L2 (4KB) để đặt đúng 1 con trỏ cho Block 2500!",
        formula: {
          label: "Công thức 4: Tính tọa độ trong tầng Double Indirect",
          expr: "offset = 2500 - 1036 ;  L1_idx = offset / 1024 ;  L2_idx = offset % 1024",
          substituted: "offset = 1464 ;  L1_idx = 1 ;  L2_idx = 440",
          result: "Tổng cộng Ext3 tốn: 1 + 2 = 3 Indirect Blocks (12 KiB toàn số 0!)",
          note: "Thực tế kiểm tra qua raw_ext_parser trên ext3.img thấy ngay 3 Indirect Blocks!"
        },
        structCode: `// Double Indirect (i_block[13]):
// L1[1] -> L2 Block -> L2[440] = PBN #1286`
      },
      {
        step: 5,
        title: "5. Chốt Hạ: Ext3 Tốn 12 KB Metadata vs Ext4 Tốn 0 Byte",
        sub: "Bằng chứng đắt giá nhất chứng minh ưu thế của Ext4",
        detail: "Cùng 12 KB dữ liệu thật: Ext3 mất thêm 12 KB block phụ trên đĩa (tổng 24 KB, tăng gấp đôi dung lượng đĩa!), trong khi Ext4 dùng 3 Extent nhét gọn trong Inode (0 byte block phụ).",
        formula: {
          label: "Công thức 5: So sánh tổng đĩa chiếm dụng (Sparse 10MB)",
          expr: "Ext3_Disk = 12KB (Data) + 12KB (3 Indirect)  vs  Ext4_Disk = 12KB (Data) + 0B",
          substituted: "Ext3 = 24 KiB (48 sectors)  |  Ext4 = 12 KiB (24 sectors)",
          result: "Ext3 tốn GẤP ĐÔI dung lượng đĩa thật so với Ext4!",
          note: "Bấm '⚡ Chạy C Thật' để xem raw_ext_parser tự đếm đúng 3 Indirect Blocks trên ext3.img!"
        },
        structCode: `// Ext3: 3 Data Blocks + 3 Indirect Metadata Blocks = 24 KiB trên đĩa!
// Ext4: 3 Data Blocks + 0 Metadata Blocks          = 12 KiB trên đĩa!`
      }
    ]
  },

  case3: {
    id: "case3",
    fsMode: "ext3",
    isUnsupportedExt3: true,
    name: "Case 3 (Ext3): KHÔNG Hỗ Trợ UNWRITTEN (EOPNOTSUPP)",
    path: "/mnt/btl_ext3_demo/case3_prealloc.dat (ext3.img)",
    command: "fallocate -l 2M /mnt/btl_ext3_demo/case3_prealloc.dat  # => EOPNOTSUPP",
    badge: "EOPNOTSUPP (Phải đổ số 0)",
    badgeColor: "danger",
    description: "Giới hạn kiến trúc của Ext3: Ext3 KHÔNG có khái niệm cờ UNWRITTEN. Khi gọi system call fallocate() trên phân vùng Ext3, Linux Kernel trả thẳng lỗi EOPNOTSUPP (Operation not supported). Nếu ứng dụng dùng posix_fallocate(), thư viện buộc phải ghi thật 512 blocks toàn số 0 (2 MiB) xuống đĩa!",
    layerLabels: [
      "1. Gọi fallocate(2MB)",
      "2. Kernel check Ext3",
      "3. Lỗi EOPNOTSUPP",
      "4. Fallback: Đổ 0 thật",
      "5. Kết luận vs Ext4"
    ],
    filesystem: {
      magic: "0xEF53",
      type: "EXT3 (KHÔNG hỗ trợ fallocate UNWRITTEN)",
      blockSize: 4096,
      totalBlocks: 12288,
      freeBlocks: 9200,
      totalInodes: 12288,
      freeInodes: 12270
    },
    metadata: {
      inode: 0,
      mode: "N/A (EOPNOTSUPP)",
      modeOctal: "----",
      owner: "thanh (1000) / thanh (1000)",
      links: 0,
      sizeBytes: 2097152,
      sizeHuman: "2.00 MiB (Nếu đổ 0 thật)",
      sectors512: 4096,
      diskSizeHuman: "Phải ghi thật 2048 KiB số 0",
      optimalIoSize: 4096,
      timestamps: {
        btime: "Không hỗ trợ (Ext3)",
        atime: "N/A",
        mtime: "N/A",
        ctime: "N/A"
      }
    },
    extentTree: {
      header: { magic: "UNSUPPORTED", entries: 1, maxEntries: 15, depth: 1, generation: 0 },
      extents: [
        { index: 0, logicalStart: 0, logicalEnd: 511, physicalStart: 0, physicalEnd: 0, lengthBlocks: 512, lengthBytes: 2097152, flags: ["EOPNOTSUPP", "MUST_ZERO_FILL"], status: "EOPNOTSUPP", isLast: true }
      ]
    },
    evaluation: {
      totalBlocks: 512,
      gaps: 0,
      fragRate: "EOPNOTSUPP — Không có UNWRITTEN",
      status: "EXT3 KHÔNG HỖ TRỢ PREALLOCATION TỨC THÌ"
    },
    ext3Comparison: {
      mechanism: "Không có cờ UNWRITTEN trong i_block[15]",
      directBlocks: 12,
      indirectBlocks1: 500,
      indirectBlocks2: 0,
      indirectBlocks3: 0,
      metadataBlocksNeeded: 2,
      metadataBytes: 8192,
      ext4MetadataBytes: 12,
      savedPercent: "99.8%",
      explanation: "Vì Ext3 không có bit đánh dấu 'đã cấp block nhưng chưa ghi', nếu cho phép giữ chỗ mà không xóa trắng dữ liệu cũ thì tiến trình đọc file sẽ thấy dữ liệu rác bảo mật của người khác! Vì vậy Ext3 buộc phải từ chối fallocate (EOPNOTSUPP) hoặc ghi đè thật 2MB số 0."
    },
    pipelineSteps: [
      {
        step: 1,
        title: "1. Yêu Cầu Đặt Chỗ Trước 2 MiB (fallocate)",
        sub: "fallocate(fd, 0, 0, 2 * 1024 * 1024) trên Ext3",
        detail: "Ứng dụng (như Database hoặc tải game Steam) gọi fallocate() để xí sẵn 512 blocks liên tục trên đĩa nhằm tránh phân mảnh.",
        formula: {
          label: "Công thức 1: So sánh yêu cầu I/O cần thiết",
          expr: "Ext4: Chỉ sửa Metadata (1 Extent)  vs  Ext3: Không có chỗ ghi bit UNWRITTEN",
          substituted: "fallocate(fd, 0, 0, 2097152) trên phân vùng ext3",
          result: "Driver Ext3 kiểm tra không hỗ trợ i_op->fallocate",
          note: "Ext3 dùng mảng 15 con trỏ 32-bit, không dư bit nào để đánh dấu trạng thái UNWRITTEN."
        },
        structCode: `int ret = fallocate(fd, 0, 0, 2 * 1024 * 1024);
// Trên Ext3: ret == -1, errno == EOPNOTSUPP (95)!`
      },
      {
        step: 2,
        title: "2. Kernel Trả Lỗi EOPNOTSUPP (Operation Not Supported)",
        sub: "Ngăn chặn lỗ hổng rò rỉ dữ liệu cũ trên đĩa",
        detail: "Nếu cấp block vật lý mà không đánh dấu UNWRITTEN và không ghi 0, khi đọc file sẽ đọc nhầm dữ liệu nhạy cảm của file cũ vừa bị xóa ở đúng block đó!",
        formula: {
          label: "Công thức 2: Nguyên tắc bảo mật dữ liệu đĩa",
          expr: "No UNWRITTEN Flag  =>  Cannot allocate uninitialized blocks safely",
          substituted: "errno = EOPNOTSUPP (Operation not supported)",
          result: "Từ chối fallocate() trên Ext3 để bảo vệ an toàn dữ liệu",
          note: "Đây là lý do thiết kế sống còn buộc Ext4 phải dành 1 bit trong ee_len (> 32768) cho cờ UNWRITTEN."
        },
        structCode: `// Kết quả thực tế khi chạy fallocate trên mount ext3.img:
// fallocate: fallocate failed: Operation not supported`
      },
      {
        step: 3,
        title: "3. Giải Pháp Bắt Buộc Của Ext3: posix_fallocate (Đổ Số 0 Thật)",
        sub: "Ghi 512 blocks toàn 0x00 xuống ổ cứng (Chậm & hao mòn SSD)",
        detail: "Nếu dùng hàm thư viện posix_fallocate(), glibc tự mở vòng lặp ghi thật 2 MiB toàn byte 0x00 xuống đĩa + tốn thêm 2 block Indirect metadata!",
        formula: {
          label: "Công thức 3: Chi phí I/O ghi đè số 0 trên Ext3",
          expr: "Disk_Write_Ext3 = File_Size + Indirect_Metadata_Blocks",
          substituted: "Disk_Write_Ext3 = 2048 KiB (512 blocks 0x00) + 8 KiB (2 Indirect)",
          result: "Tốn 2,056 KiB ghi vật lý thực tế (gấp hàng trăm lần Ext4!)",
          note: "Với file 10 GB: Ext4 mất < 0.01 giây; Ext3 phải mất hàng chục giây để ghi thật 10 GB số 0!"
        },
        structCode: `// Fallback của glibc posix_fallocate() trên Ext3:
for (off = 0; off < 2MB; off += 4096) write(fd, zero_page, 4096);`
      },
      {
        step: 4,
        title: "4. So Sánh Trực Diện Với Cờ UNWRITTEN Của Ext4",
        sub: "Ext4 xử lý trong nháy mắt bằng 1 bit trong ee_len",
        detail: "Trên Ext4, ee_len = 32768 + 512 = 33280: khối đã có sổ đỏ trên đĩa nhưng đọc ra trả 0 ngay tại VFS mà không tốn 1 byte ghi payload nào.",
        formula: {
          label: "Công thức 4: Mã hóa UNWRITTEN trên Ext4 (Ext3 không có)",
          expr: "Ext4: ee_len = 32768 + 512 = 33280  ⇄  Ext3: Không có cơ chế này",
          substituted: "Ext4 Write = 12 bytes (Inode)  |  Ext3 Write = 2,105,344 bytes",
          result: "Ext4 nhanh hơn & chống mòn SSD tuyệt đối",
          note: "Gạt công tắc lên Ext4 để xem lại Case 3 với cờ UNWRITTEN thực tế!"
        },
        structCode: `// Ext4: 1 Extent (ee_len = 33280) -> UNWRITTEN (0 byte payload I/O)
// Ext3: EOPNOTSUPP hoặc phải đổ 2,097,152 bytes 0x00 xuống đĩa.`
      },
      {
        step: 5,
        title: "5. Kết Luận Giới Hạn Kiến Trúc",
        sub: "Lý do thực tế phải nâng cấp từ Ext3 lên Ext4",
        detail: "Đây là minh chứng rõ nhất: không phải Ext4 chỉ thêm Extent cho gọn, mà chính Extent mới mở khóa được tính năng Preallocation an toàn.",
        formula: {
          label: "Công thức 5: Tổng kết Case 3",
          expr: "Ext3 Prealloc = EOPNOTSUPP / Zero-Fill I/O  ⇄  Ext4 Prealloc = UNWRITTEN Instant",
          substituted: "Trạng thái: Không hỗ trợ trên Ext3",
          result: "[!] Đã chứng minh giới hạn cố hữu của Ext3",
          note: "Khi bảo vệ trước thầy, hãy nhấn mạnh đúng lỗi EOPNOTSUPP này!"
        },
        structCode: `// Ext3: fallocate() -> -EOPNOTSUPP`
      }
    ]
  },

  case4: {
    id: "case4",
    fsMode: "ext3",
    isRawParser: true,
    rawFile: "case4_fragmented.dat",
    name: "Case 4 (Ext3): Fragmented trên ext3.img (Con trỏ rời rạc)",
    path: "/home/thanh/ext4_test_suite/images/ext3.img :: case4_fragmented.dat",
    command: "./raw_ext_parser ~/ext4_test_suite/images/ext3.img --file case4_fragmented.dat",
    badge: "Ext3 Phân mảnh (Indirect)",
    badgeColor: "danger",
    description: "Chế độ Ext3: File bị ghi xen kẽ 12 lần + sync giống hệt Case 4. Do không có Extent Tree lẫn DELALLOC, các khối bị chia cắt và từng block lẻ 4KB đều phải liệt kê bằng con trỏ 32-bit qua Single Indirect.",
    layerLabels: [
      "1. Superblock Ext3",
      "2. GDT 32-bit",
      "3. Inode Offset",
      "4. Giải mã Runs",
      "5. Đối chiếu Ext4"
    ],
    filesystem: {
      magic: "0xEF53",
      type: "EXT3 Raw Image (Fragmented Interleaving)",
      blockSize: 4096,
      totalBlocks: 12288,
      freeBlocks: 8200,
      totalInodes: 12288,
      freeInodes: 12268
    },
    metadata: {
      inode: 15,
      mode: "-rw-r--r--",
      modeOctal: "0644",
      owner: "root (0) / root (0)",
      links: 1,
      sizeBytes: 1638400,
      sizeHuman: "1.56 MiB",
      sectors512: 1552,
      diskSizeHuman: "776 KiB (gồm Indirect Metadata)",
      optimalIoSize: 4096,
      timestamps: {
        btime: "Không hỗ trợ (Ext3)",
        atime: "2026-12-03 09:20:00.000000000",
        mtime: "2026-12-03 09:20:00.000000000",
        ctime: "2026-12-03 09:20:00.000000000"
      }
    },
    extentTree: {
      header: { magic: "N/A (Ext3)", entries: 12, maxEntries: 15, depth: 1, generation: 0 },
      extents: [
        { index: 0, logicalStart: 32,  logicalEnd: 47,  physicalStart: 2400, physicalEnd: 2415, lengthBlocks: 16, lengthBytes: 65536, flags: ["SINGLE_IND"], status: "WRITTEN", isLast: false },
        { index: 1, logicalStart: 64,  logicalEnd: 79,  physicalStart: 2448, physicalEnd: 2463, lengthBlocks: 16, lengthBytes: 65536, flags: ["SINGLE_IND"], status: "WRITTEN", isLast: false },
        { index: 2, logicalStart: 96,  logicalEnd: 111, physicalStart: 2496, physicalEnd: 2511, lengthBlocks: 16, lengthBytes: 65536, flags: ["SINGLE_IND"], status: "WRITTEN", isLast: false },
        { index: 3, logicalStart: 128, logicalEnd: 143, physicalStart: 2544, physicalEnd: 2559, lengthBlocks: 16, lengthBytes: 65536, flags: ["SINGLE_IND"], status: "WRITTEN", isLast: false },
        { index: 4, logicalStart: 160, logicalEnd: 175, physicalStart: 2592, physicalEnd: 2607, lengthBlocks: 16, lengthBytes: 65536, flags: ["SINGLE_IND"], status: "WRITTEN", isLast: false },
        { index: 5, logicalStart: 192, logicalEnd: 207, physicalStart: 2640, physicalEnd: 2655, lengthBlocks: 16, lengthBytes: 65536, flags: ["SINGLE_IND"], status: "WRITTEN", isLast: false },
        { index: 6, logicalStart: 224, logicalEnd: 239, physicalStart: 2688, physicalEnd: 2703, lengthBlocks: 16, lengthBytes: 65536, flags: ["SINGLE_IND"], status: "WRITTEN", isLast: false },
        { index: 7, logicalStart: 256, logicalEnd: 271, physicalStart: 2736, physicalEnd: 2751, lengthBlocks: 16, lengthBytes: 65536, flags: ["SINGLE_IND"], status: "WRITTEN", isLast: false },
        { index: 8, logicalStart: 288, logicalEnd: 303, physicalStart: 2784, physicalEnd: 2799, lengthBlocks: 16, lengthBytes: 65536, flags: ["SINGLE_IND"], status: "WRITTEN", isLast: false },
        { index: 9, logicalStart: 320, logicalEnd: 335, physicalStart: 2832, physicalEnd: 2847, lengthBlocks: 16, lengthBytes: 65536, flags: ["SINGLE_IND"], status: "WRITTEN", isLast: false },
        { index: 10, logicalStart: 352, logicalEnd: 367, physicalStart: 2880, physicalEnd: 2895, lengthBlocks: 16, lengthBytes: 65536, flags: ["SINGLE_IND"], status: "WRITTEN", isLast: false },
        { index: 11, logicalStart: 384, logicalEnd: 399, physicalStart: 2928, physicalEnd: 2943, lengthBlocks: 16, lengthBytes: 65536, flags: ["SINGLE_IND", "LAST"], status: "WRITTEN", isLast: true }
      ]
    },
    evaluation: {
      totalBlocks: 192,
      gaps: 11,
      fragRate: "91.7% (12 đoạn rời rạc + Indirect)",
      status: "EXT3 BỊ PHÂN MẢNH NẶNG (Tỷ lệ đứt gãy: 91.7%)"
    },
    ext3Comparison: {
      mechanism: "15 con trỏ (tốn block Indirect liệt kê cả các ô trống = 0 ở giữa)",
      directBlocks: 0,
      indirectBlocks1: 192,
      indirectBlocks2: 0,
      indirectBlocks3: 0,
      metadataBlocksNeeded: 1,
      metadataBytes: 4096,
      ext4MetadataBytes: 144,
      savedPercent: "96.5%",
      explanation: "Dù bị xé thành 12 đoạn (mỗi đoạn 16 blocks), Ext4 chỉ cần 144 bytes (12 Extents) trong khi Ext3 phải cấp block Single Indirect 4096 bytes và liệt kê đủ 192 con trỏ + các lỗ trống 0 xen kẽ."
    },
    pipelineSteps: [
      {
        step: 1,
        title: "1. Đọc Superblock & Phát Hiện Ext3",
        sub: "pread() từ ext3.img",
        detail: "Kiểm tra s_magic = 0xEF53, không có cờ EXTENTS -> giải mã i_block[15] dạng 15 con trỏ.",
        formula: {
          label: "Công thức 1: Phân tích ngưỡng khối logic",
          expr: "Max_Logical_Block = 399 (< 1036) => Nằm trong vùng Single Indirect",
          substituted: "Direct[0..11] == 0 (Hole 0..31) ;  Single[12] quản lý 32..399",
          result: "Dữ liệu phân tán qua 12 đoạn trong block Single Indirect",
          note: "Bấm '⚡ Chạy C Thật' để raw_ext_parser đọc thật case4_fragmented.dat trong ext3.img!"
        },
        structCode: `// i_block[0..11] = 0 (do seek 32 blocks đầu tiên)`
      },
      {
        step: 2,
        title: "2. Đọc GDT 32B & Inode Offset",
        sub: "Đọc mảng 60 bytes i_block[15]",
        detail: "Lấy i_block[12] trỏ tới Single Indirect Block.",
        formula: {
          label: "Công thức 2: Định vị Inode Table trên Ext3",
          expr: "inode_offset = bg_inode_table × 4096 + local_idx × s_inode_size",
          substituted: "Đọc i_block[12] (con trỏ gián tiếp cấp 1)",
          result: "Truy xuất mảng 1024 con trỏ 32-bit",
          note: "Ext3 không có tính năng chống phân mảnh trực tuyến e4defrag mạnh như Ext4."
        },
        structCode: `uint32_t single_ind_blk = read_le32(iblock + 12 * 4);`
      },
      {
        step: 3,
        title: "3. Gom Nhóm Các Block Liên Tiếp (Run Detection)",
        sub: "Raw Parser gom các con trỏ sát nhau thành 12 Runs",
        detail: "Khác với Ext4 lưu sẵn 12 Extent, Ext3 lưu 192 con trỏ rời rạc. Parser tự quét xem con trỏ nào liền kề (+1) để gom lại thành 12 đoạn.",
        formula: {
          label: "Công thức 3: Thuật toán gom Run của Raw Parser",
          expr: "if (p_curr == p_prev + 1 && log_curr == log_prev + 1) -> Gộp vào Run hiện tại",
          substituted: "192 con trỏ rời rạc -> Gom thành 12 đoạn (mỗi đoạn 16 blocks)",
          result: "Phát hiện 11 khoảng nhảy (Gaps) giữa 12 đoạn",
          note: "Trên đĩa cơ HDD, mỗi đoạn đứt gãy gây tốn thêm 1 lần seek đầu từ."
        },
        structCode: `// Trên Ext3, Inode không biết các đoạn dài 16 blks;
// nó lưu đủ 192 con trỏ 4-byte rời nhau!`
      },
      {
        step: 4,
        title: "4. So Sánh Khả Năng Chống Phân Mảnh (Ext3 vs Ext4)",
        sub: "Cảnh báo bẫy 'Worst-Case' khi bảo vệ",
        detail: "Ext4 có Delayed Allocation + Multiblock Allocator nên file bình thường rất khó bị phân mảnh; còn trong trường hợp ép phân mảnh thành 12 đoạn (16 blks/đoạn), Ext4 vẫn gọn hơn Ext3 tới 96.5% metadata!",
        formula: {
          label: "Công thức 4: Tính Metadata Ext3 vs Ext4 (12 đoạn × 16 blks)",
          expr: "Ext3 = 4096 B (1 Indirect Block)  vs  Ext4 = 12 × 12 B = 144 B",
          substituted: "Tiết kiệm = (1 - 144 / 4096) × 100%",
          result: "Ext4 tiết kiệm 96.5% metadata (nhưng nếu 100% lẻ từng 1 block thì Ext3 lại gọn hơn!)",
          note: "Nhớ kỹ câu bẫy vấn đáp: nếu file nát vụn 1 block/nơi thì Ext4 (12B/block) tốn gấp 3 lần Ext3 (4B/block)!"
        },
        structCode: `// Lưu ý câu hỏi xoáy của thầy:
// Trung bình mỗi đoạn >= 4 blocks -> Ext4 luôn gọn hơn Ext3.`
      },
      {
        step: 5,
        title: "5. Hoàn Tất Đối Chứng Phân Mảnh Trên Ext3",
        sub: "Sẵn sàng chạy trực tiếp trên ext3.img",
        detail: "Bấm '⚡ Chạy C Thật' để chứng minh kết quả Raw Parser trên case4_fragmented.dat của ảnh đĩa ext3.img.",
        formula: {
          label: "Công thức 5: Tỷ lệ đứt gãy vật lý",
          expr: "Frag_Ratio = (Gaps / Total_Runs) × 100%",
          substituted: "Frag_Ratio = (11 / 12) × 100%",
          result: "91.7% đứt gãy trên đĩa Ext3",
          note: "Hoàn thành đối chứng giữa Ext3 và Ext4 cho Case 4."
        },
        structCode: `// Tổng block: 192 | Số đoạn: 12 | Gaps: 11`
      }
    ]
  },

  case5: {
    id: "case5",
    fsMode: "ext3",
    isBenchmark: true,
    name: "Case 5 (Ext3): Benchmark FIBMAP vs FIEMAP & Chi phí Metadata Ext3",
    path: "/mnt/btl_ext3_demo/case1_contiguous.dat (ext3.img)",
    command: "sudo /home/thanh/ext4_test_suite/ext4_inspect --benchmark /home/thanh/ext4_test_suite/case1_contiguous.dat",
    badge: "Kernel vẫn chạy FIEMAP trên Ext3",
    badgeColor: "info",
    description: "Lưu ý kỹ thuật chuẩn 100%: Trên Linux hiện đại, Kernel VẪN hỗ trợ chạy ioctl(FS_IOC_FIEMAP) ngay trên phân vùng Ext3 (Kernel tự duyệt các con trỏ i_block[15] của Ext3 rồi gom tạm thành danh sách Extent trả về). Ở chế độ Ext3, ta so sánh API cũ FIBMAP (256 syscalls) vs FIEMAP (2 syscalls) VÀ đối chứng chi phí metadata trên đĩa của Ext3 (4096 B) vs Ext4 (12 B)!",
    layerLabels: [
      "1. Chuẩn bị Ext3",
      "2. FIBMAP O(N)",
      "3. FIEMAP trên Ext3",
      "4. Metadata Disk I/O",
      "5. Kết luận Benchmark"
    ],
    filesystem: {
      magic: "0xEF53",
      type: "EXT3 (Kernel VFS hỗ trợ cả FIBMAP và generic FIEMAP)",
      blockSize: 4096,
      totalBlocks: 12288,
      freeBlocks: 9200,
      totalInodes: 12288,
      freeInodes: 12270
    },
    metadata: {
      inode: 13,
      mode: "-rw-r--r--",
      modeOctal: "0644",
      owner: "root (0) / root (0)",
      links: 1,
      sizeBytes: 1048576,
      sizeHuman: "1.00 MiB",
      sectors512: 2056,
      diskSizeHuman: "1028 KiB (gồm 4 KiB Indirect)",
      optimalIoSize: 4096,
      timestamps: {
        btime: "Không hỗ trợ (Ext3)",
        atime: "2026-12-03 09:20:00.000000000",
        mtime: "2026-12-03 09:20:00.000000000",
        ctime: "2026-12-03 09:20:00.000000000"
      }
    },
    extentTree: {
      header: { magic: "N/A (Ext3)", entries: 2, maxEntries: 15, depth: 1, generation: 0 },
      extents: [
        { index: 0, logicalStart: 0, logicalEnd: 11, physicalStart: 1024, physicalEnd: 1035, lengthBlocks: 12, lengthBytes: 49152, flags: ["DIRECT_0..11"], status: "WRITTEN", isLast: false },
        { index: 1, logicalStart: 12, logicalEnd: 255, physicalStart: 1037, physicalEnd: 1280, lengthBlocks: 244, lengthBytes: 999424, flags: ["SINGLE_INDIRECT_12", "LAST"], status: "WRITTEN", isLast: true }
      ]
    },
    evaluation: {
      totalBlocks: 256,
      gaps: 1,
      fragRate: "FIBMAP 256 vs FIEMAP 2 (Ext3 tốn 4KB Meta)",
      status: "KERNEL CHẠY ĐƯỢC CẢ 2 API TRÊN EXT3 — EXT3 TỐN METADATA ĐĨA HƠN"
    },
    ext3Comparison: {
      mechanism: "generic_block_fiemap() duyệt con trỏ Ext3 rồi gom trả về User Space",
      directBlocks: 12,
      indirectBlocks1: 244,
      indirectBlocks2: 0,
      indirectBlocks3: 0,
      metadataBlocksNeeded: 1,
      metadataBytes: 4096,
      ext4MetadataBytes: 12,
      savedPercent: "99.7%",
      explanation: "Dù Kernel vẫn hỗ trợ FS_IOC_FIEMAP trên Ext3 (giảm syscalls từ 256 xuống 2), nhưng ở tầng đĩa cứng bên dưới, Kernel Ext3 vẫn phải đọc 256 con trỏ 32-bit + 1 block Indirect (4096 B) mới gom lại được — nặng hơn nhiều so với Ext4 chỉ đọc 1 Extent 12 B!"
    },
    pipelineSteps: [
      {
        step: 1,
        title: "1. Phá Giải Hiểu Nhầm Về FIEMAP Trên Ext3",
        sub: "FS_IOC_FIEMAP hoạt động ở lớp VFS — hỗ trợ CẢ Ext3!",
        detail: "Không phải Ext3 chỉ dùng được FIBMAP! Linux Kernel cung cấp hàm generic_block_fiemap() cho Ext3: tự duyệt i_block[15] trong Kernel rồi gom tạm thành fiemap_extent trả ra User Space.",
        formula: {
          label: "Công thức 1: Phân biệt 2 tầng (Syscall Interface vs On-Disk Format)",
          expr: "Syscall (FIBMAP vs FIEMAP)  ≠  Cấu trúc đĩa (Indirect vs Extent)",
          substituted: "Ext3 vẫn gọi được FIEMAP (2 syscalls), nhưng đĩa vẫn là i_block[15]",
          result: "Giảm syscalls Ring 3↔0, nhưng Kernel vẫn phải duyệt cây Indirect!",
          note: "Đây là điểm phân biệt cực chuẩn để không bị thầy bắt bẻ khi bảo vệ."
        },
        structCode: `// Trong Linux Kernel:
// Ext3 gọi generic_block_fiemap() -> duyệt từng con trỏ i_block[15]
// Ext4 gọi ext4_fiemap()           -> đọc thẳng Extent Tree 0xF30A`
      },
      {
        step: 2,
        title: "2. API Cũ FIBMAP Trên Ext3 (256 Syscalls)",
        sub: "Vòng lặp 256 lần gọi ioctl(FIBMAP) từng block",
        detail: "Dù là Ext3 hay Ext4, FIBMAP đều bắt User Space nhảy qua ranh giới Ring 3 ↔ Ring 0 tới 256 lần cho file 1MB (yêu cầu CAP_SYS_RAWIO).",
        formula: {
          label: "Công thức 2: Số lần chuyển ngữ cảnh FIBMAP",
          expr: "Syscalls_FIBMAP = N_blocks = 256 (tốn chi phí Ring 3 ↔ Ring 0)",
          substituted: "256 lần bmap() vào Kernel cho mỗi 4 KB",
          result: "Chậm hơn hàng chục lần so với FS_IOC_FIEMAP",
          note: "Nếu cài setcap cap_sys_rawio+ep, user thường vẫn chạy được FIBMAP!"
        },
        structCode: `for (int i = 0; i < 256; i++) ioctl(fd, FIBMAP, &blk);`
      },
      {
        step: 3,
        title: "3. API Mới FS_IOC_FIEMAP Trên Ext3 (2 Syscalls)",
        sub: "Kernel duyệt hộ i_block[15] rồi trả về 2 runs gom gọn",
        detail: "Gọi FIEMAP trên Ext3 chỉ mất 2 syscalls như Ext4, nhưng bên trong Kernel phải tự đi theo con trỏ Single Indirect #1036 để đọc 244 con trỏ.",
        formula: {
          label: "Công thức 3: So sánh công việc nội bộ của Kernel",
          expr: "Ext3_FIEMAP: Đọc Inode + 1 Indirect Block (4096 B)  vs  Ext4_FIEMAP: Đọc Inode (12 B)",
          substituted: "Ext3 Kernel work = 256 pointer lookups | Ext4 Kernel work = 1 extent lookup",
          result: "Ext4 nhẹ hơn ở CẢ tầng Syscall lẫn tầng Driver đọc đĩa!",
          note: "File càng to (ví dụ 1 GB), Ext3 càng phải đọc hàng trăm Indirect blocks trong Kernel."
        },
        structCode: `// Ext3 bên dưới: i_block[0..11] + block #1036 (4096 B)`
      },
      {
        step: 4,
        title: "4. Định Lượng Chi Phí Metadata Trên Đĩa",
        sub: "Ext3 (4096 bytes) vs Ext4 (12 bytes)",
        detail: "So sánh trực diện chi phí lưu trữ metadata trên đĩa cho cùng file 1MB: Ext3 tốn 4096 B (1 block phụ), Ext4 chỉ tốn 12 B nằm sẵn trong Inode.",
        formula: {
          label: "Công thức 4: Tiết kiệm Metadata trên đĩa",
          expr: "Meta_Saved = (1 - 12 / 4096) × 100%",
          substituted: "Ext3 = 4096 B  |  Ext4 = 12 B",
          result: "Ext4 tiết kiệm 99.7% dung lượng metadata trên đĩa",
          note: "Con số này khớp với bảng đánh giá đa chiều trong ext4_inspect.c!"
        },
        structCode: `// ext4_inspect tự tính cho mọi file:
// Metadata Ext3 (i_block[15]) : 4096 bytes (1 indirect blocks)
// Metadata Ext4 (Extent Tree) : 12 bytes (Tiết kiệm 99.7%)`
      },
      {
        step: 5,
        title: "5. Tổng Kết So Sánh Hai Tầng (API × Filesystem)",
        sub: "Bảng ma trận 2×2 hoàn chỉnh cho thầy xem",
        detail: "Tối ưu nhất là dùng FS_IOC_FIEMAP (API mới) trên Ext4 (cấu trúc đĩa mới): chỉ tốn 2 syscalls và 12 bytes metadata.",
        formula: {
          label: "Công thức 5: Tổng kết Benchmark",
          expr: "(FIBMAP: 256 calls, 32-bit) -> (FIEMAP: 2 calls, 64-bit) × (Ext3: 4KB meta -> Ext4: 12B)",
          substituted: "Giảm 99.2% Syscall (FIBMAP->FIEMAP) & Giảm 99.7% Metadata (Ext3->Ext4)",
          result: "[✓] Kết hợp cả 2 nâng cấp cho hiệu năng tối đa",
          note: "Gạt sang Ext4 và bấm '⚡ Chạy C Thật' để chạy benchmark trực tiếp!"
        },
        structCode: `// Best Combination: FS_IOC_FIEMAP + EXT4 Extent Tree`
      }
    ]
  },

  case6: {
    id: "case6",
    fsMode: "ext3",
    isDelallocExt3: true,
    name: "Case 6 (Ext3): RAM Page Cache Có Dùng, Nhưng Chốt PBN Ngay (Không DELALLOC)",
    path: "/mnt/btl_ext3_demo/case6_write_demo.dat (ext3.img)",
    command: "./ext4_inspect --no-sync <file_on_ext3>  # PBN != 0 ngay khi write() (Không DELALLOC)",
    badge: "Dùng RAM Cache • Chốt PBN ngay",
    badgeColor: "warning",
    description: "Điểm kỹ thuật chuẩn 100%: CẢ Ext3 và Ext4 ĐỀU giữ nội dung vừa write() trên RAM Page Cache trước khi xả xuống đĩa! Khác biệt cốt lõi chỉ nằm ở THỜI ĐIỂM XIN SỐ BLOCK VẬT LÝ (PBN): Ext3 vừa write() là phải xin và chốt ngay PBN != 0 (không có cờ DELALLOC), còn Ext4 (DELALLOC) trì hoãn luôn việc xin PBN (PBN = 0) tới tận lúc flush!",
    layerLabels: [
      "1. write() vào RAM",
      "2. Ext3 xin PBN ngay",
      "3. Soi --no-sync",
      "4. fsync() xả payload",
      "5. So sánh DELALLOC"
    ],
    filesystem: {
      magic: "0xEF53",
      type: "EXT3 (Page Cache Enabled, NO Delayed Allocation)",
      blockSize: 4096,
      totalBlocks: 12288,
      freeBlocks: 9200,
      totalInodes: 12288,
      freeInodes: 12270
    },
    metadata: {
      inode: 16,
      mode: "-rw-r--r--",
      modeOctal: "0644",
      owner: "root (0) / root (0)",
      links: 1,
      sizeBytes: 262144,
      sizeHuman: "256.00 KiB",
      sectors512: 520,
      diskSizeHuman: "260 KiB (đã chốt PBN ngay)",
      optimalIoSize: 4096,
      timestamps: {
        btime: "Không hỗ trợ (Ext3)",
        atime: "2026-12-03 09:20:00.000000000",
        mtime: "2026-12-03 09:20:00.000000000",
        ctime: "2026-12-03 09:20:00.000000000"
      }
    },
    extentTree: {
      header: { magic: "N/A (Ext3)", entries: 2, maxEntries: 15, depth: 1, generation: 0 },
      extents: [
        { index: 0, logicalStart: 0, logicalEnd: 11, physicalStart: 2950, physicalEnd: 2961, lengthBlocks: 12, lengthBytes: 49152, flags: ["ALLOC_AT_WRITE", "PBN_LOCKED"], status: "WRITTEN", isLast: false },
        { index: 1, logicalStart: 12, logicalEnd: 63, physicalStart: 2963, physicalEnd: 3014, lengthBlocks: 52, lengthBytes: 212992, flags: ["SINGLE_IND", "NO_DELALLOC", "LAST"], status: "WRITTEN", isLast: true }
      ]
    },
    evaluation: {
      totalBlocks: 64,
      gaps: 1,
      fragRate: "Chốt PBN != 0 ngay lúc write() (Không DELALLOC)",
      status: "EXT3: DÙNG RAM PAGE CACHE NHƯNG CHỐT BLOCK NGAY LÚC WRITE()"
    },
    ext3Comparison: {
      mechanism: "Allocate-on-Write (Xin PBN ngay trong hàm write(), dữ liệu vẫn chờ trên RAM)",
      directBlocks: 12,
      indirectBlocks1: 52,
      indirectBlocks2: 0,
      indirectBlocks3: 0,
      metadataBlocksNeeded: 1,
      metadataBytes: 4096,
      ext4MetadataBytes: 12,
      savedPercent: "99.7%",
      explanation: "Đừng nhầm là Ext3 không dùng RAM Page Cache! Cả Ext3 lẫn Ext4 đều giữ dữ liệu mới ghi trên RAM Page Cache. Nhưng Ext3 phải tìm chỗ & chốt số PBN ngay lúc write() -> dễ bị phân mảnh nếu nhiều file ghi xen kẽ; Ext4 để PBN = 0 (DELALLOC) đợi tới lúc xả RAM mới cấp 1 cục."
    },
    pipelineSteps: [
      {
        step: 1,
        title: "1. Gọi write() 256 KiB — Giữ Dữ Liệu Trên RAM Page Cache",
        sub: "Cả Ext3 và Ext4 ĐỀU dùng RAM Page Cache!",
        detail: "Khi app gọi write(), Kernel chép 256 KiB vào vùng RAM Page Cache (Dirty Pages) để trả điều khiển nhanh cho tiến trình, chưa ghi payload ngay xuống đĩa.",
        formula: {
          label: "Công thức 1: Điểm giống nhau giữa Ext3 & Ext4",
          expr: "write() -> Copy dữ liệu vào RAM Page Cache (Dirty Pages)",
          substituted: "256 KiB (64 pages) nằm trên RAM ở cả Ext3 và Ext4",
          result: "Payload dữ liệu chưa xuống đĩa cứng ngay",
          note: "Tuyệt đối nhớ: Ext3 VẪN dùng RAM Page Cache, chỉ khác thời điểm xin PBN!"
        },
        structCode: `// Giống nhau ở bước nhận dữ liệu vào RAM:
write(fd, buf, 256 * 1024); // Dữ liệu vào Page Cache (RAM)`
      },
      {
        step: 2,
        title: "2. Khác Biệt Cốt Lõi: Ext3 Xin & Chốt PBN Ngay Lúc write()",
        sub: "Allocate-on-Write (Không có Delayed Allocation)",
        detail: "Ngay bên trong hàm write(), Ext3 gọi bộ cấp phát tìm sẵn 64 blocks trống trên Block Bitmap và ghi luôn số PBN != 0 vào i_block[15] (dù nội dung vẫn đang chờ trên RAM!).",
        formula: {
          label: "Công thức 2: Thời điểm cấp phát PBN",
          expr: "Ext3: write() => Chốt ngay PBN != 0  |  Ext4: write() => Để trống PBN = 0 (DELALLOC)",
          substituted: "Ext3 đã gán PBN 2950..3014 ngay khi write() vừa xong",
          result: "Chưa cần fsync() đã thấy PBN != 0 (Không có cờ DELALLOC!)",
          note: "Nếu nhiều tiến trình ghi xen kẽ từng 4KB, Ext3 cấp phát lắt nhắt ngay lập tức -> dễ phân mảnh."
        },
        structCode: `// Ext3 block_write_begin():
// Gọi get_block() cấp phát PBN NGAY LẬP TỨC trước khi xả RAM!`
      },
      {
        step: 3,
        title: "3. Soi Với --no-sync (fm_flags = 0)",
        sub: "Ext3 trả về PBN thật, KHÔNG có cờ DELALLOC",
        detail: "Khi gọi FS_IOC_FIEMAP với --no-sync ngay sau write(), trên Ext4 ta bắt được PBN = 0 + cờ DELALLOC; còn trên Ext3 ta thấy luôn PBN 2950..3014 (cờ DELALLOC = 0).",
        formula: {
          label: "Công thức 3: Kết quả soi --no-sync ngay sau write()",
          expr: "Ext3(--no-sync): PBN = 2950..3014 (NO DELALLOC)  ⇄  Ext4(--no-sync): PBN = 0 (DELALLOC)",
          substituted: "fe_flags & FIEMAP_EXTENT_DELALLOC == 0 (trên Ext3)",
          result: "Ext3 chốt địa chỉ vật lý sớm hơn, không biết trước tổng size file",
          note: "Đây là câu trả lời ăn điểm tuyệt đối khi thầy hỏi bản chất DELALLOC."
        },
        structCode: `// Soi --no-sync trên Ext3:
// Ext#0: Logical=0..11 | Physical=2950..2961 | Flags=NONE (Đã chốt PBN!)`
      },
      {
        step: 4,
        title: "4. Gọi fsync(fd) — Xả Payload Từ RAM Xuống Đĩa",
        sub: "Ghi nội dung từ Page Cache xuống đúng PBN đã chốt trước đó",
        detail: "Khi gọi fsync(), Ext3 chỉ việc ghi dữ liệu từ RAM xuống các PBN 2950..3014 đã xí sẵn từ bước 2 (còn Ext4 lúc này mới chọn PBN lần đầu!).",
        formula: {
          label: "Công thức 4: Vai trò của fsync() trên 2 hệ tệp",
          expr: "Ext3 fsync(): Chỉ xả Data xuống PBN đã chốt  |  Ext4 fsync(): Chọn PBN + Xả Data",
          substituted: "Ext3: Ghi vào 2950..3014 | Ext4: mballoc chọn 1 vùng rộng liền mạch mới",
          result: "Ext4 gom được cả cụm lớn -> giảm mạnh phân mảnh đĩa",
          note: "Lưu ý: Trước fsync(), cả 2 đều có thể mất dữ liệu payload nếu rút điện đột ngột!"
        },
        structCode: `fsync(fd); // Xả Dirty Pages từ RAM xuống đĩa`
      },
      {
        step: 5,
        title: "5. Chốt Hạ: RAM Page Cache vs Thời Điểm Xin PBN",
        sub: "Không bao giờ nhầm 'Ext3 không dùng RAM'",
        detail: "Gạt qua lại giữa Ext4 và Ext3 ở Case 6 để thấy rõ: Ext4 có bước PBN=0 (DELALLOC) trên sơ đồ khối, còn Ext3 chốt luôn PBN!=0 ngay lúc write().",
        formula: {
          label: "Công thức 5: Tóm tắt Ext3 vs Ext4 Delayed Allocation",
          expr: "Cả 2 dùng RAM Page Cache  |  Ext3: PBN sớm (lúc write)  |  Ext4: PBN trễ (lúc flush)",
          substituted: "Ext3 = Allocate-on-Write  ⇄  Ext4 = Delayed Allocation (DELALLOC)",
          result: "[✓] Hiểu chuẩn 100% cơ chế Page Cache & Block Allocation",
          note: "Gạt sang Ext4 ở trên để xem lại trạng thái DELALLOC thật!"
        },
        structCode: `// Ext4 DELALLOC = Trì hoãn CẤP PHÁT BLOCK, không chỉ trì hoãn ghi!`
      }
    ]
  },

  case7: {
    id: "case7",
    fsMode: "ext3",
    isRawParser: true,
    rawFile: "test_5mb.dat",
    name: "Case 7 (Ext3): Raw Disk Parser — ext3.img (Tự đọc byte thô 5MB)",
    path: "/home/thanh/ext4_test_suite/images/ext3.img :: test_5mb.dat",
    command: "./raw_ext_parser ~/ext4_test_suite/images/ext3.img --file test_5mb.dat --cross-check /mnt/btl_ext3_demo/test_5mb.dat",
    badge: "Raw Ext3 • Indirect",
    badgeColor: "warning",
    description: "Hướng 2 (Không ăn sẵn — Ext3): Tự mở ảnh đĩa ext3.img bằng pread(), tự tính byte offset từ Superblock -> GDT (32B) -> Inode #12 (Block #5, 0x5B00) -> duyệt Direct [0..11] + Single [12] + Double Indirect [13] -> đối chứng khớp 100% với Kernel.",
    layerLabels: [
      "1. Superblock (1024)",
      "2. GDT Lookup (32B)",
      "3. Inode Offset",
      "4. Ext3 Indirect",
      "5. Cross-Check"
    ],
    filesystem: {
      magic: "0xEF53",
      type: "EXT3 Raw Image (s_feature_incompat: 0x00000006 — NO EXTENTS)",
      blockSize: 4096,
      totalBlocks: 12288,
      freeBlocks: 9200,
      totalInodes: 12288,
      freeInodes: 12270
    },
    metadata: {
      inode: 12,
      mode: "-rw-r--r--",
      modeOctal: "0644",
      owner: "root (0) / root (0)",
      links: 1,
      sizeBytes: 5242880,
      sizeHuman: "5.00 MiB",
      sectors512: 10264,
      diskSizeHuman: "5132 KiB",
      optimalIoSize: 4096,
      timestamps: {
        btime: "Không hỗ trợ (Ext3 không dùng Extent/crtime)",
        atime: "2026-12-03 09:20:00.000000000",
        mtime: "2026-12-03 09:20:00.000000000",
        ctime: "2026-12-03 09:20:00.000000000"
      }
    },
    extentTree: {
      header: { magic: "N/A (Ext3)", entries: 7, maxEntries: 15, depth: 2, generation: 0 },
      extents: [
        { index: 0, logicalStart: 0,    logicalEnd: 15,   physicalStart: 1548, physicalEnd: 1563, lengthBlocks: 16,  lengthBytes: 65536,   flags: ["DIRECT+INDIRECT"], status: "WRITTEN", isLast: false },
        { index: 1, logicalStart: 16,   logicalEnd: 63,   physicalStart: 2096, physicalEnd: 2143, lengthBlocks: 48,  lengthBytes: 196608,  flags: ["SINGLE_INDIRECT"], status: "WRITTEN", isLast: false },
        { index: 2, logicalStart: 64,   logicalEnd: 127,  physicalStart: 2176, physicalEnd: 2239, lengthBlocks: 64,  lengthBytes: 262144,  flags: ["SINGLE_INDIRECT"], status: "WRITTEN", isLast: false },
        { index: 3, logicalStart: 128,  logicalEnd: 255,  physicalStart: 2304, physicalEnd: 2431, lengthBlocks: 128, lengthBytes: 524288,  flags: ["SINGLE_INDIRECT"], status: "WRITTEN", isLast: false },
        { index: 4, logicalStart: 256,  logicalEnd: 511,  physicalStart: 2560, physicalEnd: 2815, lengthBlocks: 256, lengthBytes: 1048576, flags: ["SINGLE_INDIRECT"], status: "WRITTEN", isLast: false },
        { index: 5, logicalStart: 512,  logicalEnd: 1023, physicalStart: 3072, physicalEnd: 3583, lengthBlocks: 512, lengthBytes: 2097152, flags: ["SINGLE_INDIRECT"], status: "WRITTEN", isLast: false },
        { index: 6, logicalStart: 1024, logicalEnd: 1279, physicalStart: 4096, physicalEnd: 4351, lengthBlocks: 256, lengthBytes: 1048576, flags: ["DOUBLE_INDIRECT", "LAST"], status: "WRITTEN", isLast: true }
      ]
    },
    evaluation: {
      totalBlocks: 1280,
      gaps: 6,
      fragRate: "7 Runs / 3 Metadata Blocks",
      status: "EXT3 RAW PARSED — KHỚP 100% VỚI KERNEL"
    },
    ext3Comparison: {
      mechanism: "15 con trỏ i_block[15] (12 Direct + 1 Single + 1 Double)",
      directBlocks: 12,
      indirectBlocks1: 1024,
      indirectBlocks2: 244,
      indirectBlocks3: 0,
      metadataBlocksNeeded: 3,
      metadataBytes: 12288,
      ext4MetadataBytes: 24,
      savedPercent: "99.8%",
      explanation: "File 5MB = 1.280 blocks vượt quá Direct (12) + Single Indirect (1.024) = 1.036 blocks, nên Ext3 bắt buộc nhảy lên tầng Double Indirect (tốn 3 block metadata = 12 KiB)."
    },
    pipelineSteps: [
      {
        step: 1,
        title: "1. Đọc Superblock thô tại Byte 1024",
        sub: "pread(fd, raw, 1024, 1024) — Nhận diện Ext3",
        detail: "Không dùng statfs(). Code C nhảy thẳng tới byte 1024, kiểm tra magic 0xEF53, đọc s_log_block_size = 2 và s_feature_incompat = 0x00000006 (không có cờ EXTENTS) -> xác nhận ảnh đĩa Ext3.",
        formula: {
          label: "Công thức 1: Tính Block Size & Nhận diện Ext3",
          expr: "block_size = 1024 << s_log_block_size",
          substituted: "block_size = 1024 << 2 ;  s_feature_incompat = 0x00000006",
          result: "4096 bytes | s_inode_size = 256 B | s_desc_size = 32 B",
          note: "s_magic = 0xEF53, cờ EXT4_FEATURE_INCOMPAT_EXTENTS = 0 -> Rẽ nhánh giải mã 15 con trỏ Ext3."
        },
        structCode: `uint32_t block_size = 1024U << s_log_block_size; // 4096
bool is_ext4 = (s_feature_incompat & 0x0040) != 0; // false (Ext3)
uint16_t desc_size = 32;`
      },
      {
        step: 2,
        title: "2. Định vị Block Group & Đọc GDT (32B)",
        sub: "Tìm bg_inode_table cho Inode #12",
        detail: "Tra bảng thư mục gốc (Inode #2) được test_5mb.dat -> Inode #12. Tính số quận (group) và chỉ số nội bộ (local_idx) để nhảy tới đúng dòng trong bảng GDT tại Block 1.",
        formula: {
          label: "Công thức 2: Tìm Block Group & Offset trong GDT",
          expr: "group = (ino - 1) / s_inodes_per_group ;  gdt_off = block_size + group × s_desc_size",
          substituted: "group = (12 - 1) / s_inodes_per_group = 0 ;  local_idx = 11 ;  gdt_off = 4096 + 0 × 32",
          result: "gdt_off = 4096 (0x1000) -> bg_inode_table = Block #5",
          note: "Vì block_size = 4096 (> 1024), Superblock nằm trong Block 0 nên GDT nằm ngay Block 1."
        },
        structCode: `uint64_t gdt_off = 4096 + group * 32; // bg_inode_table = 5`
      },
      {
        step: 3,
        title: "3. Tính Tọa Độ Byte Của Inode #12",
        sub: "Nhảy tới Inode Table & đọc 60 bytes i_block[15]",
        detail: "Từ bg_inode_table = Block #5, nhân với 4096 bytes và cộng thêm 11 × 256 để lấy chính xác byte offset 23296 (0x5B00).",
        formula: {
          label: "Công thức 3: Tính chính xác Byte Offset của Inode #12",
          expr: "inode_offset = (bg_inode_table × block_size) + (local_idx × s_inode_size)",
          substituted: "inode_offset = (5 × 4096) + (11 × 256) = 20480 + 2816",
          result: "inode_offset = 23296 (0x5B00) | i_flags = 0x00000000 (EXT3)",
          note: "Cờ EXT4_EXTENTS_FL (0x80000) == 0 -> giải mã mảng 15 con trỏ 32-bit."
        },
        structCode: `uint64_t inode_offset = 5ULL * 4096 + 11ULL * 256; // 23296 (0x5B00)`
      },
      {
        step: 4,
        title: "4. Duyệt Đệ Quy Direct -> Single -> Double Indirect",
        sub: "Giải mã 1.280 blocks của file 5MB trên Ext3",
        detail: "Mỗi block 4KB chứa 4096/4 = 1.024 con trỏ 32-bit. File 5MB (1.280 blocks) vượt qua 12 Direct + 1.024 Single = 1.036 blocks -> nhảy vào tầng Double Indirect đọc thêm 244 blocks.",
        formula: {
          label: "Công thức 4: Phân tầng 15 con trỏ Ext3 cho 1.280 Blocks",
          expr: "ptrs_per_block = block_size / 4 ;  Double_Needed = Total - 12 - ptrs_per_block",
          substituted: "ptrs_per_block = 4096 / 4 = 1024 ;  Double_Needed = 1280 - 12 - 1024",
          result: "12 Direct + 1.024 Single + 244 Double (3 block metadata = 12 KiB)",
          note: "Các khối dữ liệu trên ext3.img chia thành các đoạn và tốn 3 block metadata phụ."
        },
        structCode: `// Tốn 3 Indirect Metadata Blocks (Single + Double L1 + Double L2)`
      },
      {
        step: 5,
        title: "5. Đối Chứng Chéo Với Kernel (FS_IOC_FIEMAP)",
        sub: "Mount loop ext3.img & kiểm chứng từng block",
        detail: "Mount ext3.img, gọi ioctl(FS_IOC_FIEMAP) của Linux Kernel rồi so sánh từng đoạn (Logical, Physical, Length) với kết quả Raw Parser vừa tự giải mã.",
        formula: {
          label: "Công thức 5: Đối chứng chéo Raw Parser vs Kernel FIEMAP",
          expr: "∀i: Raw[i].(Log, Phys, Len) == Kernel_FIEMAP[i].(Log, Phys, Len)",
          substituted: "Raw Runs (1280 blks)  ===  Kernel FIEMAP (1280 blks)",
          result: "[✓] MATCH 100% — TỰ GIẢI MÃ KHỚP TUYỆT ĐỐI VỚI LINUX KERNEL",
          note: "Bấm '⚡ Chạy C Thật' để chạy raw_ext_parser trực tiếp trên ext3.img!"
        },
        structCode: `// => KẾT LUẬN: [✓] KHỚP 100% TỪNG BLOCK VẬT LÝ!`
      }
    ]
  }
};

/**
 * Helper lấy dữ liệu theo cặp (caseKey, fsMode = 'ext4' | 'ext3')
 */
window.getCaseData = function (caseKey, fsMode) {
  if (fsMode === 'ext3' && EXT3_CASES_DATA[caseKey]) {
    return EXT3_CASES_DATA[caseKey];
  }
  return TEST_CASES_DATA[caseKey];
};
window.EXT3_CASES_DATA = EXT3_CASES_DATA;
