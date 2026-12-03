/**
 * DATA.JS - Dữ liệu thực nghiệm trích xuất từ đĩa EXT4 trên máy Ubuntu
 * Đồ án Môn học Hệ Điều Hành - Đề tài 16 (Bách Khoa Hà Nội)
 */

const TEST_CASES_DATA = {
  case1: {
    id: "case1",
    name: "Case 1: Contiguous File (Tệp tuần tự liên tục 1MB)",
    path: "/home/thanh/ext4_test_suite/case1_contiguous.dat",
    command: "./ext4_inspect /home/thanh/ext4_test_suite/case1_contiguous.dat",
    badge: "100% Liên tục",
    badgeColor: "success",
    description: "File 1MB được ghi tuần tự bằng lệnh dd. Toàn bộ dữ liệu nằm trên một dải khối vật lý liên tục duy nhất, độ sâu cây extent = 0.",
    filesystem: {
      magic: "0xEF53",
      type: "EXT4 (Chuẩn hỗ trợ Extent Tree)",
      blockSize: 4096,
      totalBlocks: 5115796,
      freeBlocks: 1328786,
      totalInodes: 1310720,
      freeInodes: 1125066
    },
    metadata: {
      inode: 1053889,
      mode: "-rw-rw-r--",
      modeOctal: "0664",
      owner: "thanh (1000) / thanh (1000)",
      links: 1,
      sizeBytes: 1048576,
      sizeHuman: "1.00 MiB",
      sectors512: 2048,
      diskSizeHuman: "1024 KiB",
      optimalIoSize: 4096,
      timestamps: {
        btime: "2026-11-12 15:37:06.899322513",
        atime: "2026-11-12 15:37:06.899322513",
        mtime: "2026-11-12 15:47:05.746091414",
        ctime: "2026-11-12 15:47:05.746091414"
      }
    },
    extentTree: {
      header: {
        magic: "0xF30A",
        entries: 1,
        maxEntries: 4,
        depth: 0,
        generation: 0
      },
      extents: [
        {
          index: 0,
          logicalStart: 0,
          logicalEnd: 255,
          physicalStart: 4433152,
          physicalEnd: 4433407,
          lengthBlocks: 256,
          lengthBytes: 1048576,
          flags: ["LAST"],
          status: "WRITTEN",
          isLast: true
        }
      ]
    },
    evaluation: {
      totalBlocks: 256,
      gaps: 0,
      fragRate: "0.0%",
      status: "HOÀN HẢO (100% liên tục trên đĩa)"
    },
    ext3Comparison: {
      mechanism: "15 con trỏ i_block[15]",
      directBlocks: 12,
      indirectBlocks1: 244,
      indirectBlocks2: 0,
      indirectBlocks3: 0,
      metadataBlocksNeeded: 1,
      metadataBytes: 4096,
      ext4MetadataBytes: 12,
      savedPercent: "99.7%",
      explanation: "Ext3 cần dùng 12 con trỏ trực tiếp + 1 con trỏ gián tiếp cấp 1 dẫn tới 1 block gián tiếp phụ (tốn 4KB metadata). Ext4 chỉ cần duy nhất 1 extent 12 bytes nằm gọn ngay trong Inode!"
    },
    pipelineSteps: [
      {
        step: 1,
        title: "1. Khởi tạo & Đóng gói tại User Space",
        sub: "Chuẩn bị tham số và cấp phát cấu trúc dữ liệu",
        detail: "Chương trình ext4_inspect mở file qua open(path, O_RDONLY | O_LARGEFILE). Cấp phát struct statx stx và struct fiemap fm trên Stack.",
        structCode: `// User-Space: Cấu trúc fiemap yêu cầu thăm dò (Probe Phase)
struct fiemap fm = {
    .fm_start = 0,
    .fm_length = FIEMAP_MAX_OFFSET,
    .fm_flags = FIEMAP_FLAG_SYNC, // Ép xả dirty cache xuống đĩa
    .fm_extent_count = 0          // 0 để hỏi Kernel số lượng extents
};`
      },
      {
        step: 2,
        title: "2. Chuyển tiếp Ring 3 -> Ring 0 (Syscall Boundary)",
        sub: "Thực hiện system call statx() và ioctl()",
        detail: "CPU chuyển từ chế độ User mode sang Kernel mode qua lệnh gọi ngắt/syscall. VFS định vị tệp qua dentry cache và gắn với Inode 1053889.",
        structCode: `// Chuyển giao điều khiển cho nhân Linux
statx(AT_FDCWD, path, AT_SYMLINK_NOFOLLOW, STATX_ALL, &stx);
ioctl(fd, FS_IOC_FIEMAP, &fm);`
      },
      {
        step: 3,
        title: "3. Ext4 Driver & Duyệt Cây Extent",
        sub: "Xử lý tại hàm ext4_fiemap() trong Kernel",
        detail: "Ext4 kiểm tra cờ FIEMAP_FLAG_SYNC -> xả các trang dirty. Kernel đọc cấu trúc 60-byte i_data của Inode: eh_magic = 0xF30A, eh_depth = 0. Nhánh lá chứa ngay dải 256 blocks.",
        structCode: `// Kernel Subsystem: ext4_extent_header tại offset i_data
struct ext4_extent_header {
    __le16 eh_magic = 0xF30A; // Xác thực cây Extent
    __le16 eh_entries = 1;     // Có 1 extent duy nhất
    __le16 eh_max = 4;         // Sức chứa Inode root: 4 entries
    __le16 eh_depth = 0;       // Depth 0 = Node lá trực tiếp
};`
      },
      {
        step: 4,
        title: "4. Truy vấn hai giai đoạn & Sao chép dữ liệu",
        sub: "Kernel copy cấu trúc fiemap_extent ra User Space",
        detail: "Kernel trả về fm_mapped_extents = 1. User space cấp phát bộ nhớ động buffer, ioctl lần 2 để copy dải [4433152..4433407] về vùng nhớ tiến trình.",
        structCode: `// Kernel copy kết quả ra struct fiemap_extent:
struct fiemap_extent fe = {
    .fe_logical = 0,               // Offset logic = 0 bytes
    .fe_physical = 4433152 * 4096, // 18,158,190,592 bytes (Vật lý)
    .fe_length = 256 * 4096,       // 1,048,576 bytes (1MB)
    .fe_flags = FIEMAP_EXTENT_LAST // Extent cuối cùng
};`
      },
      {
        step: 5,
        title: "5. Định vị Khối Vật Lý & Xuất Terminal",
        sub: "Quy đổi địa chỉ byte sang số hiệu block và tính phân mảnh",
        detail: "ext4_inspect chia địa chỉ byte cho block size (4096) -> Physical Block 4433152..4433407. Đánh giá: 0 gaps -> 0% fragmentation.",
        structCode: `// Thuật toán kiểm tra tính liên tục:
uint64_t curr_phys = fe.fe_physical / block_size;
uint64_t length_blocks = fe.fe_length / block_size;
// Không có đứt gãy giữa các block -> Đánh giá HOÀN HẢO`
      }
    ]
  },

  case2: {
    id: "case2",
    name: "Case 2: Sparse File (Tệp thưa có Lỗ hổng - Holes)",
    path: "/home/thanh/ext4_test_suite/case2_sparse.dat",
    command: "./ext4_inspect /home/thanh/ext4_test_suite/case2_sparse.dat",
    badge: "Lỗ hổng (Hole) 10MB vs 12KB",
    badgeColor: "warning",
    description: "File có kích thước logic ~10MB (10,244,096 bytes) nhưng dung lượng thực tế trên đĩa chỉ tốn 12KB (3 blocks). Giữa các khối ghi là các khoảng trống logic khổng lồ không tốn block đĩa.",
    filesystem: {
      magic: "0xEF53",
      type: "EXT4 (Chuẩn hỗ trợ Extent Tree)",
      blockSize: 4096,
      totalBlocks: 5115796,
      freeBlocks: 1331439,
      totalInodes: 1310720,
      freeInodes: 1125052
    },
    metadata: {
      inode: 1053890,
      mode: "-rw-rw-r--",
      modeOctal: "0664",
      owner: "thanh (1000) / thanh (1000)",
      links: 1,
      sizeBytes: 10244096,
      sizeHuman: "9.77 MiB",
      sectors512: 24,
      diskSizeHuman: "12 KiB",
      optimalIoSize: 4096,
      timestamps: {
        btime: "2026-11-12 15:47:05.763091485",
        atime: "2026-11-12 15:47:05.763091485",
        mtime: "2026-11-12 15:47:05.771091519",
        ctime: "2026-11-12 15:47:05.771091519"
      }
    },
    extentTree: {
      header: {
        magic: "0xF30A",
        entries: 3,
        maxEntries: 4,
        depth: 0,
        generation: 0
      },
      extents: [
        {
          index: 0,
          logicalStart: 0,
          logicalEnd: 0,
          physicalStart: 1976320,
          physicalEnd: 1976320,
          lengthBlocks: 1,
          lengthBytes: 4096,
          flags: ["NONE"],
          status: "WRITTEN",
          isLast: false
        },
        {
          index: 1,
          logicalStart: 1000,
          logicalEnd: 1000,
          physicalStart: 1977320,
          physicalEnd: 1977320,
          lengthBlocks: 1,
          lengthBytes: 4096,
          flags: ["NONE"],
          status: "WRITTEN",
          isLast: false
        },
        {
          index: 2,
          logicalStart: 2500,
          logicalEnd: 2500,
          physicalStart: 1972223,
          physicalEnd: 1972223,
          lengthBlocks: 1,
          lengthBytes: 4096,
          flags: ["LAST"],
          status: "WRITTEN",
          isLast: true
        }
      ]
    },
    evaluation: {
      totalBlocks: 3,
      gaps: 2,
      fragRate: "66.7%",
      status: "BỊ PHÂN MẢNH DO LỖ HỔNG (Sparse Holes)"
    },
    ext3Comparison: {
      mechanism: "15 con trỏ i_block[15]",
      directBlocks: 1,
      indirectBlocks1: 0,
      indirectBlocks2: 2,
      indirectBlocks3: 0,
      metadataBlocksNeeded: 3,
      metadataBytes: 12288,
      ext4MetadataBytes: 36,
      savedPercent: "99.7%",
      explanation: "Ở Ext3, để trỏ đến block 1000 và 2500, hệ thống buộc phải cấp phát các block trung gian gián tiếp cấp 1 và cấp 2 để lưu mảng con trỏ rỗng (toàn số 0). Ext4 không tốn 1 byte đĩa nào cho lỗ hổng, chỉ lưu 3 extent trong Inode!"
    },
    pipelineSteps: [
      {
        step: 1,
        title: "1. Khởi tạo Sparse File",
        sub: "Lệnh lseek nhảy cách quãng (Offset 0, 1000, 2500)",
        detail: "Chương trình ghi 4KB ở offset 0, lseek nhảy đến block 1000 (4MB) ghi 4KB, nhảy đến block 2500 (10MB) ghi 4KB.",
        structCode: `// Tạo lỗ hổng (Sparse File creation)
lseek(fd, 0, SEEK_SET);      write(fd, buf, 4096);
lseek(fd, 1000 * 4096, SEEK_SET); write(fd, buf, 4096);
lseek(fd, 2500 * 4096, SEEK_SET); write(fd, buf, 4096);`
      },
      {
        step: 2,
        title: "2. statx() Đọc kích thước Logic vs Thực tế",
        sub: "Phát hiện chênh lệch stx_size và stx_blocks",
        detail: "stx_size báo 10,244,096 bytes (9.77 MiB). Tuy nhiên stx_blocks chỉ là 24 sector 512B -> Đúng 12 KiB đĩa thực tế (3 khối 4096B).",
        structCode: `// So sánh dung lượng:
uint64_t logic_size = stx.stx_size; // 10,244,096 bytes
uint64_t disk_bytes = stx.stx_blocks * 512; // 12,288 bytes (~12 KiB)
// Tiết kiệm hơn 99.8% không gian lưu trữ vật lý!`
      },
      {
        step: 3,
        title: "3. Ext4 Duyệt Cây Extent & Bỏ Qua Lỗ Hổng",
        sub: "Cơ chế quản lý Hole của Extent Tree",
        detail: "Cây Extent chỉ lưu các khoảng có dữ liệu thực: Extent 0 (block 0), Extent 1 (block 1000), Extent 2 (block 2500). Khoảng cách 1..999 và 1001..2499 được biểu diễn tự nhiên bằng sự vắng mặt của extent.",
        structCode: `// Extent Tree Node lá lưu 3 entries:
[0]: ee_block = 0,    ee_len = 1, ee_start = 1976320
[1]: ee_block = 1000, ee_len = 1, ee_start = 1977320
[2]: ee_block = 2500, ee_len = 1, ee_start = 1972223`
      },
      {
        step: 4,
        title: "4. FS_IOC_FIEMAP Trích xuất & Báo cáo Gaps",
        sub: "Xác nhận các đoạn đứt gãy logic và vật lý",
        detail: "Kernel copy 3 fiemap_extents. Thuật toán ext4_inspect phát hiện giữa Extent 0 và 1 có khoảng hổng 999 blocks; giữa Extent 1 và 2 có khoảng hổng 1499 blocks.",
        structCode: `// Phát hiện Hole trong thuật toán Inspector:
if (curr_ext.fe_logical > prev_ext.fe_logical + prev_ext.fe_length) {
    uint64_t hole_blocks = (curr_ext.fe_logical - (prev_ext.fe_logical + prev_ext.fe_length)) / 4096;
    printf("Phát hiện LỖ HỔNG (Hole): %lu blocks\\n", hole_blocks);
}`
      },
      {
        step: 5,
        title: "5. Kết luận Quản lý Khối Thưa",
        sub: "Ext4 xử lý Sparse File ưu việt hoàn hảo",
        detail: "Không cần cấp phát khối lưu con trỏ 0 như ext2/3. Đọc vùng hole kernel trả về mảng byte 0 ngay trong bộ nhớ mà không cần I/O đĩa.",
        structCode: `// Khi tiến trình đọc vùng Hole:
// Kernel VFS điền trang bộ nhớ toàn số 0 mà không đọc từ đĩa vật lý.`
      }
    ]
  },

  case3: {
    id: "case3",
    name: "Case 3: Preallocated File (fallocate - Cờ UNWRITTEN)",
    path: "/home/thanh/ext4_test_suite/case3_preallocated.dat",
    command: "./ext4_inspect /home/thanh/ext4_test_suite/case3_preallocated.dat",
    badge: "Cờ UNWRITTEN (fallocate)",
    badgeColor: "info",
    description: "File 2MB được cấp phát trước trên đĩa qua system call fallocate() nhưng chưa ghi nội dung. Khối đĩa đã được giữ chỗ trước, mang cờ UNWRITTEN để ngăn chặn đọc rò rỉ dữ liệu cũ.",
    filesystem: {
      magic: "0xEF53",
      type: "EXT4 (Chuẩn hỗ trợ Extent Tree)",
      blockSize: 4096,
      totalBlocks: 5115796,
      freeBlocks: 1331030,
      totalInodes: 1310720,
      freeInodes: 1125050
    },
    metadata: {
      inode: 1053891,
      mode: "-rw-rw-r--",
      modeOctal: "0664",
      owner: "thanh (1000) / thanh (1000)",
      links: 1,
      sizeBytes: 2097152,
      sizeHuman: "2.00 MiB",
      sectors512: 4096,
      diskSizeHuman: "2048 KiB",
      optimalIoSize: 4096,
      timestamps: {
        btime: "2026-11-12 15:47:05.779091552",
        atime: "2026-11-12 15:47:05.779091552",
        mtime: "2026-11-12 15:47:05.779359827",
        ctime: "2026-11-12 15:47:05.779359827"
      }
    },
    extentTree: {
      header: {
        magic: "0xF30A",
        entries: 1,
        maxEntries: 4,
        depth: 0,
        generation: 0
      },
      extents: [
        {
          index: 0,
          logicalStart: 0,
          logicalEnd: 511,
          physicalStart: 938496,
          physicalEnd: 939007,
          lengthBlocks: 512,
          lengthBytes: 2097152,
          flags: ["LAST", "UNWRITTEN"],
          status: "UNWRITTEN",
          isLast: true
        }
      ]
    },
    evaluation: {
      totalBlocks: 512,
      gaps: 0,
      fragRate: "0.0%",
      status: "HOÀN HẢO (100% liên tục, Trạng thái: Cấp trước Chưa ghi)"
    },
    ext3Comparison: {
      mechanism: "15 con trỏ i_block[15]",
      directBlocks: 12,
      indirectBlocks1: 500,
      indirectBlocks2: 0,
      indirectBlocks3: 0,
      metadataBlocksNeeded: 2,
      metadataBytes: 8192,
      ext4MetadataBytes: 12,
      savedPercent: "99.8%",
      explanation: "Ext3 KHÔNG hỗ trợ cờ UNWRITTEN. Để cấp phát trước 2MB trong ext3, hệ thống bắt buộc phải ghi đè 2MB số 0 xuống đĩa vật lý (gây tốn I/O và hao mòn đĩa). Ext4 chỉ cần đánh dấu bit UNWRITTEN trên extent mà không cần ghi số 0!"
    },
    pipelineSteps: [
      {
        step: 1,
        title: "1. Kích hoạt Cấp phát Trước (Preallocation)",
        sub: "System call fallocate(fd, mode, 0, 2MB)",
        detail: "Hệ thống gọi fallocate yêu cầu nhân Linux cấp phát ngay 512 blocks (2MB) liên tục trên đĩa vật lý nhưng không ghi dữ liệu payload.",
        structCode: `// Cấp phát trước 2MB liên tục:
int ret = fallocate(fd, 0, 0, 2 * 1024 * 1024);
// Không phát sinh bất kỳ thao tác ghi payload dữ liệu nào!`
      },
      {
        step: 2,
        title: "2. Ext4 Đánh Dấu Cờ UNWRITTEN trong Inode",
        sub: "Mã hóa bit quy ước trong trường ee_len",
        detail: "Trong cấu trúc ext4_extent, nếu ee_len > 32768, khối đó được hiểu là UNWRITTEN (độ dài thực = ee_len - 32768). Ở đây: ee_len = 32768 + 512 = 33280.",
        structCode: `// Ext4 Kernel Convention:
// Bit cao nhất của ee_len xác định trạng thái UNWRITTEN
if (extent->ee_len > EXT_INIT_MAX_LEN) { // > 32768
    flag |= FIEMAP_EXTENT_UNWRITTEN;
    actual_length = extent->ee_len - 32768; // 512 blocks
}`
      },
      {
        step: 3,
        title: "3. ioctl FS_IOC_FIEMAP Giải Mã Cờ",
        sub: "Nhân trả về cờ FIEMAP_EXTENT_UNWRITTEN (0x00000800)",
        detail: "ext4_inspect kiểm tra fe_flags & FIEMAP_EXTENT_UNWRITTEN. Phát hiện cờ hợp lệ, xuất thông báo cảnh báo an ninh: File đã được đặt chỗ nhưng chưa ghi.",
        structCode: `// Giải mã cờ trong ext4_inspect:
if (ext->fe_flags & FIEMAP_EXTENT_UNWRITTEN) {
    strcat(flags_str, "UNWRITTEN ");
    // Khối vật lý an toàn, không bị rò rỉ dữ liệu cũ của tiến trình khác!
}`
      },
      {
        step: 4,
        title: "4. Cơ chế Bảo Mật An Ninh Dữ Liệu Cũ",
        sub: "Ngăn chặn rò rỉ dữ liệu (Information Leakage)",
        detail: "Nếu tiến trình khác đọc file lúc này, Kernel trả về toàn số 0. Chỉ khi tiến trình thực sự ghi dữ liệu vào, extent mới được chuyển đổi (split/convert) thành WRITTEN.",
        structCode: `// Kernel read intercept:
// Mặc dù khối vật lý có thể chứa dữ liệu cũ trên đĩa,
// cờ UNWRITTEN chặn đọc trực tiếp và chỉ trả về 0.`
      },
      {
        step: 5,
        title: "5. Kết Quả Khảo Sát",
        sub: "Khối vật lý 938496..939007 được bảo lưu trọn vẹn",
        detail: "2048 KiB đĩa được cấp phát thực tế, 0% phân mảnh, sẵn sàng cho việc ghi tải trọng lớn (như Database, Virtual Machine Image).",
        structCode: `// File 100% liên tục, tối ưu I/O ghi sau này!`
      }
    ]
  },

  case4: {
    id: "case4",
    name: "Case 4: Fragmented File (Tệp đứt gãy 12 Extents phân mảnh)",
    path: "/home/thanh/ext4_test_suite/case4_fragmented.dat",
    command: "./ext4_inspect /home/thanh/ext4_test_suite/case4_fragmented.dat",
    badge: "Phân mảnh 91.7% (12 Extents)",
    badgeColor: "danger",
    description: "File được ép phân mảnh bằng kỹ thuật ghi xen kẽ liên tục giữa 2 file (interleaving writes). Tệp bị xé thành 12 extents phân tán trên các vùng đĩa vật lý cách xa nhau.",
    filesystem: {
      magic: "0xEF53",
      type: "EXT4 (Chuẩn hỗ trợ Extent Tree)",
      blockSize: 4096,
      totalBlocks: 5115796,
      freeBlocks: 1330602,
      totalInodes: 1310720,
      freeInodes: 1125050
    },
    metadata: {
      inode: 1053893,
      mode: "-rw-rw-r--",
      modeOctal: "0664",
      owner: "thanh (1000) / thanh (1000)",
      links: 1,
      sizeBytes: 1638400,
      sizeHuman: "1.56 MiB",
      sectors512: 1544,
      diskSizeHuman: "772 KiB",
      optimalIoSize: 4096,
      timestamps: {
        btime: "2026-11-12 15:47:05.790091598",
        atime: "2026-11-12 15:47:05.790091598",
        mtime: "2026-11-12 15:47:05.949092263",
        ctime: "2026-11-12 15:47:05.949092263"
      }
    },
    extentTree: {
      header: {
        magic: "0xF30A",
        entries: 12,
        maxEntries: 12,
        depth: 1,
        generation: 0
      },
      extents: [
        { index: 0,  logicalStart: 32,  logicalEnd: 47,  physicalStart: 4251632, physicalEnd: 4251647, lengthBlocks: 16, lengthBytes: 65536, flags: ["NONE"], status: "WRITTEN", isLast: false },
        { index: 1,  logicalStart: 64,  logicalEnd: 79,  physicalStart: 4236720, physicalEnd: 4236735, lengthBlocks: 16, lengthBytes: 65536, flags: ["NONE"], status: "WRITTEN", isLast: false },
        { index: 2,  logicalStart: 96,  logicalEnd: 111, physicalStart: 4237648, physicalEnd: 4237663, lengthBlocks: 16, lengthBytes: 65536, flags: ["NONE"], status: "WRITTEN", isLast: false },
        { index: 3,  logicalStart: 128, logicalEnd: 143, physicalStart: 4238128, physicalEnd: 4238143, lengthBlocks: 16, lengthBytes: 65536, flags: ["NONE"], status: "WRITTEN", isLast: false },
        { index: 4,  logicalStart: 160, logicalEnd: 175, physicalStart: 4239184, physicalEnd: 4239199, lengthBlocks: 16, lengthBytes: 65536, flags: ["NONE"], status: "WRITTEN", isLast: false },
        { index: 5,  logicalStart: 192, logicalEnd: 207, physicalStart: 4239264, physicalEnd: 4239279, lengthBlocks: 16, lengthBytes: 65536, flags: ["NONE"], status: "WRITTEN", isLast: false },
        { index: 6,  logicalStart: 224, logicalEnd: 239, physicalStart: 4239600, physicalEnd: 4239615, lengthBlocks: 16, lengthBytes: 65536, flags: ["NONE"], status: "WRITTEN", isLast: false },
        { index: 7,  logicalStart: 256, logicalEnd: 271, physicalStart: 4240112, physicalEnd: 4240127, lengthBlocks: 16, lengthBytes: 65536, flags: ["NONE"], status: "WRITTEN", isLast: false },
        { index: 8,  logicalStart: 288, logicalEnd: 303, physicalStart: 4247024, physicalEnd: 4247039, lengthBlocks: 16, lengthBytes: 65536, flags: ["NONE"], status: "WRITTEN", isLast: false },
        { index: 9,  logicalStart: 320, logicalEnd: 335, physicalStart: 4247520, physicalEnd: 4247535, lengthBlocks: 16, lengthBytes: 65536, flags: ["NONE"], status: "WRITTEN", isLast: false },
        { index: 10, logicalStart: 352, logicalEnd: 367, physicalStart: 4248192, physicalEnd: 4248207, lengthBlocks: 16, lengthBytes: 65536, flags: ["NONE"], status: "WRITTEN", isLast: false },
        { index: 11, logicalStart: 384, logicalEnd: 399, physicalStart: 4248560, physicalEnd: 4248575, lengthBlocks: 16, lengthBytes: 65536, flags: ["LAST"], status: "WRITTEN", isLast: true }
      ]
    },
    evaluation: {
      totalBlocks: 192,
      gaps: 11,
      fragRate: "91.7%",
      status: "BỊ PHÂN MẢNH NẶNG (Tỷ lệ đứt gãy đĩa: 91.7%)"
    },
    ext3Comparison: {
      mechanism: "15 con trỏ i_block[15]",
      directBlocks: 12,
      indirectBlocks1: 180,
      indirectBlocks2: 0,
      indirectBlocks3: 0,
      metadataBlocksNeeded: 2,
      metadataBytes: 8192,
      ext4MetadataBytes: 144,
      savedPercent: "98.2%",
      explanation: "Dù bị phân mảnh thành 12 extents, Ext4 vẫn lưu trữ cực kỳ gọn gàng với 12 extent (144 bytes). Đối với đĩa cơ (HDD), 11 gaps này sẽ làm đầu đọc nhảy 11 lần, làm giảm tốc độ I/O nghiêm trọng!"
    },
    pipelineSteps: [
      {
        step: 1,
        title: "1. Kịch bản Ghi Xen Kẽ (Interleaving Writes)",
        sub: "Cố tình ép bộ cấp phát khối mballoc chia cắt dữ liệu",
        detail: "Script create_test_cases.sh thực hiện vòng lặp 12 lần ghi xen kẽ giữa case4 và dummy_interleave, gọi sync ép Kernel commit xuống đĩa.",
        structCode: `for i in $(seq 1 12); do
    dd if=/dev/urandom of=case4_fragmented.dat bs=64K count=1 seek=$((i * 2)) conv=notrunc
    dd if=/dev/urandom of=dummy_interleave.dat bs=128K count=1 seek=$i conv=notrunc
    sync
done`
      },
      {
        step: 2,
        title: "2. Ext4 Extent Tree Tăng Độ Sâu (Depth = 1)",
        sub: "Vượt quá sức chứa 4 extents tại Inode Root",
        detail: "Khi số extents > 4, 60 bytes i_data tại Inode biến thành Index Node (eh_depth = 1) chứa cấu trúc ext4_extent_idx trỏ tới các block lá khác trên đĩa.",
        structCode: `// Cây Extent phân nhánh 2 cấp:
struct ext4_extent_idx {
    __le32 ei_block;   // Khối logic nhánh bắt đầu
    __le32 ei_leaf_lo; // Khối vật lý chứa các node lá
    __le16 ei_leaf_hi;
    __u16  ei_unused;
};`
      },
      {
        step: 3,
        title: "3. ioctl FS_IOC_FIEMAP Trích Xuất 12 Extents",
        sub: "Kernel duyệt toàn bộ các nhánh cây",
        detail: "Kernel copy toàn bộ mảng 12 extents ra user space buffer. Mỗi extent đại diện cho 1 dải 16 blocks (64 KiB).",
        structCode: `// fm_mapped_extents = 12
// Mỗi extent nằm cách xa nhau hàng ngàn block vật lý!`
      },
      {
        step: 4,
        title: "4. Thuật toán Đo lường Phân Mảnh",
        sub: "Tính toán số điểm nhảy vật lý (Physical Gaps)",
        detail: "ext4_inspect so sánh physical_end của extent trước với physical_start của extent sau. Nếu không liên tiếp -> Đếm 1 Gap. Tổng cộng 11 gaps trên 12 extents.",
        structCode: `// Tính toán định lượng:
if (curr.physicalStart != prev.physicalEnd + 1) {
    gaps++;
}
frag_rate = ((float)gaps / total_extents) * 100.0f; // 91.7%`
      },
      {
        step: 5,
        title: "5. Cảnh báo Hiệu Năng & Khắc Phục",
        sub: "Tác động I/O và công cụ chống phân mảnh",
        detail: "Đối với HDD, 11 gaps gây ra 11 seek operations (độ trễ ~10ms mỗi lần). Trên Ext4, có thể dùng công cụ e4defrag để gom các extents lại thành 1.",
        structCode: `// Lệnh tối ưu hoá phân mảnh trên Linux:
// sudo e4defrag /home/thanh/ext4_test_suite/case4_fragmented.dat`
      }
    ]
  },

  case5: {
    id: "case5",
    isBenchmark: true,
    name: "Case 5: Benchmark System API (FIBMAP vs FS_IOC_FIEMAP)",
    path: "/home/thanh/ext4_test_suite/case1_contiguous.dat",
    command: "sudo /home/thanh/ext4_test_suite/ext4_inspect --benchmark /home/thanh/ext4_test_suite/case1_contiguous.dat",
    badge: "256 Syscalls vs 2",
    badgeColor: "info",
    description: "Hướng 1 (Đa System API & Benchmark): Tự viết vòng lặp đo thời gian clock_gettime() và đếm số lần chuyển ngữ cảnh Ring 3 ↔ Ring 0 giữa ioctl(FIBMAP) cũ (từng block) và ioctl(FS_IOC_FIEMAP) mới (theo dải Extent).",
    layerLabels: [
      "1. Chuẩn bị Test",
      "2. FIBMAP O(N)",
      "3. FIEMAP O(1)",
      "4. Phân mảnh đa chiều",
      "5. Kết luận Benchmark"
    ],
    filesystem: {
      magic: "0xEF53",
      type: "EXT4 (Benchmark System API trên /dev/sda2)",
      blockSize: 4096,
      totalBlocks: 5115796,
      freeBlocks: 1078593,
      totalInodes: 1310720,
      freeInodes: 1109170
    },
    metadata: {
      inode: 1053889,
      mode: "-rw-rw-r--",
      modeOctal: "0664",
      owner: "thanh (1000) / thanh (1000)",
      links: 1,
      sizeBytes: 1048576,
      sizeHuman: "1.00 MiB",
      sectors512: 2048,
      diskSizeHuman: "1024 KiB",
      optimalIoSize: 4096,
      timestamps: {
        btime: "2026-11-12 15:37:06.899322513",
        atime: "2026-11-12 15:37:06.899322513",
        mtime: "2026-12-02 12:02:17.516450250",
        ctime: "2026-12-02 12:02:17.516450250"
      }
    },
    extentTree: {
      header: {
        magic: "0xF30A",
        entries: 1,
        maxEntries: 4,
        depth: 0,
        generation: 0
      },
      extents: [
        {
          index: 0,
          logicalStart: 0,
          logicalEnd: 255,
          physicalStart: 4528896,
          physicalEnd: 4529151,
          lengthBlocks: 256,
          lengthBytes: 1048576,
          flags: ["LAST", "FIEMAP_2_CALLS"],
          status: "WRITTEN",
          isLast: true
        }
      ]
    },
    evaluation: {
      totalBlocks: 256,
      gaps: 0,
      fragRate: "0.0% (256 Syscalls vs 2)",
      status: "FS_IOC_FIEMAP GIẢM 254 LẦN CHUYỂN NGỮ CẢNH"
    },
    ext3Comparison: {
      mechanism: "ioctl(FIBMAP) từng block 32-bit (yêu cầu CAP_SYS_RAWIO / root)",
      directBlocks: 12,
      indirectBlocks1: 244,
      indirectBlocks2: 0,
      indirectBlocks3: 0,
      metadataBlocksNeeded: 1,
      metadataBytes: 4096,
      ext4MetadataBytes: 12,
      savedPercent: "99.7%",
      explanation: "FIBMAP phải lặp 256 lần chuyển Ring 3 ↔ Ring 0 để hỏi từng block (tốn chi phí context switch và đòi hỏi quyền root). FS_IOC_FIEMAP chỉ tốn đúng 2 syscalls với quyền user thường!"
    },
    pipelineSteps: [
      {
        step: 1,
        title: "1. Mở File & Khởi Tạo Bộ Đếm Thời Gian Nanosecond",
        sub: "clock_gettime(CLOCK_MONOTONIC) tại User Space",
        detail: "Mở case1_contiguous.dat (1.00 MiB = 256 blocks × 4096B). Chuẩn bị bộ đếm thời gian độ phân giải microsecond/nanosecond để đo chính xác độ trễ của hai cơ chế ioctl.",
        formula: {
          label: "Công thức 1: Tính tổng số Block cần khảo sát",
          expr: "N_blocks = ceil(stx_size / block_size)",
          substituted: "N_blocks = 1,048,576 / 4096",
          result: "256 logical blocks (1.00 MiB)",
          note: "Nếu là file 100 MiB thì N = 25,600 blocks — chênh lệch giữa O(N) và O(1) sẽ tăng lên hàng trăm lần!"
        },
        structCode: `static double now_us(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (double)ts.tv_sec * 1e6 + (double)ts.tv_nsec / 1e3;
}`
      },
      {
        step: 2,
        title: "2. Chạy Vòng Lặp FIBMAP (Cơ chế cũ O(N))",
        sub: "256 lần nhảy Ring 3 ↔ Ring 0 (Yêu cầu sudo)",
        detail: "Gọi vòng lặp for từ block 0 đến 255. Mỗi vòng thực hiện 1 syscall ioctl(fd, FIBMAP, &blk) để hỏi Kernel tọa độ vật lý của đúng 1 block đơn lẻ (giới hạn 32-bit, bắt buộc CAP_SYS_RAWIO).",
        formula: {
          label: "Công thức 2: Chi phí chuyển ngữ cảnh của FIBMAP",
          expr: "Syscalls_FIBMAP = N_blocks (mỗi block 1 lần trap Ring 3 -> Ring 0)",
          substituted: "for (i = 0; i < 256; i++) ioctl(fd, FIBMAP, &blk);",
          result: "256 syscalls | Chỉ hỗ trợ địa chỉ 32-bit | Cần root",
          note: "Mỗi lần syscall đều phải lưu thanh ghi, đổi stack sang Kernel Mode và kiểm tra bảo mật -> tích tụ độ trễ lớn."
        },
        structCode: `for (uint64_t i = 0; i < 256; i++) {
    int blk = (int)i;
    if (ioctl(fd, FIBMAP, &blk) < 0) { /* EPERM nếu không có sudo */ }
    fibmap_syscalls++;
}`
      },
      {
        step: 3,
        title: "3. Chạy FS_IOC_FIEMAP (Cơ chế mới O(1))",
        sub: "Chỉ đúng 2 lần nhảy Ring 3 ↔ Ring 0 (User thường)",
        detail: "Lần 1 thăm dò số lượng Extent (fm_extent_count = 0) -> Kernel trả về 1. Lần 2 nhận trọn dải [0..255 -> 4528896..4529151]. Không cần quyền root, hỗ trợ 64-bit và các cờ Ext4.",
        formula: {
          label: "Công thức 3: Chi phí chuyển ngữ cảnh của FS_IOC_FIEMAP",
          expr: "Syscalls_FIEMAP = 2 (1 Probe + 1 Fetch trọn cây Extent)",
          substituted: "ioctl(fd, FS_IOC_FIEMAP, &probe) + ioctl(fd, FS_IOC_FIEMAP, fm)",
          result: "2 syscalls | Thời gian đo thực tế: ~13.8 µs | User thường chạy OK",
          note: "Bất kể file 1 MB hay 10 GB liên tục, FS_IOC_FIEMAP vẫn chỉ tốn đúng 2 syscalls!"
        },
        structCode: `// Two-phase FIEMAP: chỉ 2 lần gọi Kernel
ioctl(fd, FS_IOC_FIEMAP, &fiemap_probe); // Trả về fm_mapped_extents = 1
ioctl(fd, FS_IOC_FIEMAP, fiemap);        // Trả trọn dải 256 blocks`
      },
      {
        step: 4,
        title: "4. Thuật Toán Phân Mảnh Đa Chiều",
        sub: "Tính Max Contiguous Run, ΔPBN & Tiết kiệm Metadata",
        detail: "Thay vì chỉ đếm Gaps đơn thuần, thuật toán tự duyệt mảng extent để tính chuỗi liên tục dài nhất (256 blks), khoảng nhảy đầu từ trung bình ΔPBN (0.0 blks) và % tiết kiệm metadata (99.7%).",
        formula: {
          label: "Công thức 4: Các chỉ số phân mảnh đa chiều",
          expr: "ΔPBN = Σ|curr.phys_start - (prev.phys_end + 1)| / gaps ;  Meta_Saved = (1 - 12/4096) × 100%",
          substituted: "MaxRun = 256 blks ;  ΔPBN = 0.0 ;  Ext3 = 4096 B vs Ext4 = 12 B",
          result: "Tiết kiệm 99.7% Metadata | Độ liên tục 100%",
          note: "Kết hợp đa chỉ số giúp đánh giá chính xác cả hiệu năng đọc tuần tự lẫn chi phí seek đầu từ."
        },
        structCode: `// Tính trong compute_frag_metrics():
// • Max Contiguous Run     : 256 blocks (~1024 KiB)
// • Avg Seek Distance ΔPBN : 0.0 blocks / lần nhảy
// • Ext3 Meta vs Ext4 Meta : 4096 B vs 12 B (Tiết kiệm 99.7%)`
      },
      {
        step: 5,
        title: "5. Tổng Kết Đối Chứng Hiệu Năng Ring 3 ↔ Ring 0",
        sub: "Chứng minh thực nghiệm sự vượt trội của Extent API",
        detail: "Với file 1 MB: FS_IOC_FIEMAP giảm 254 lần chuyển ngữ cảnh so với FIBMAP (giảm ~99.2% số syscall). Số liệu đo thật bằng clock_gettime được in trực tiếp trong bảng đối chứng.",
        formula: {
          label: "Công thức 5: Tỷ lệ giảm chuyển ngữ cảnh System Call",
          expr: "Reduction = (FIBMAP_calls - FIEMAP_calls) / FIBMAP_calls × 100%",
          substituted: "Reduction = (256 - 2) / 256 × 100%",
          result: "Giảm 254 syscalls (99.2% số lần chuyển Ring 3 ↔ Ring 0)",
          note: "Bấm nút '⚡ Chạy C Thật (Ubuntu)' bên dưới Terminal để chạy binary ext4_inspect trực tiếp!"
        },
        structCode: `// FIBMAP (từng block)  : 256 syscalls | O(N), 32-bit, cần sudo
// FS_IOC_FIEMAP (dải)  :   2 syscalls | O(1), 64-bit, user thường
// => Giảm 254 lần chuyển ngữ cảnh Ring 3 <-> Ring 0!`
      }
    ]
  },

  case6: {
    id: "case6",
    id_short: "DELALLOC",
    isDelalloc: true,
    name: "Case 6: Live DELALLOC (RAM Page Cache -> Disk)",
    path: "/home/thanh/ext4_test_suite/case_delalloc_live.dat",
    command: "./ext4_inspect --delalloc-demo /home/thanh/ext4_test_suite/case_delalloc_live.dat",
    badge: "RAM Cache -> Disk",
    badgeColor: "warning",
    description: "Hướng 1 (Bắt sống Delayed Allocation): Vừa write() 256 KiB xong lập tức gọi FIEMAP với --no-sync (fm_flags = 0) để bắt cờ DELALLOC khi dữ liệu còn trên RAM (fe_physical = 0), rồi gọi fsync() để thấy Physical Block thật.",
    layerLabels: [
      "1. write() 256 KiB",
      "2. --no-sync (RAM)",
      "3. Bắt cờ DELALLOC",
      "4. fsync() Flush",
      "5. Physical Block thật"
    ],
    filesystem: {
      magic: "0xEF53",
      type: "EXT4 (Delayed Allocation Enabled - mặc định Linux)",
      blockSize: 4096,
      totalBlocks: 5115796,
      freeBlocks: 1076144,
      totalInodes: 1310720,
      freeInodes: 1109165
    },
    metadata: {
      inode: 1053895,
      mode: "-rw-rw-r--",
      modeOctal: "0664",
      owner: "thanh (1000) / thanh (1000)",
      links: 1,
      sizeBytes: 262144,
      sizeHuman: "256.00 KiB",
      sectors512: 512,
      diskSizeHuman: "256 KiB",
      optimalIoSize: 4096,
      timestamps: {
        btime: "2026-12-02 23:57:55.102441800",
        atime: "2026-12-02 23:57:55.102441800",
        mtime: "2026-12-02 23:57:55.104112920",
        ctime: "2026-12-02 23:57:55.104112920"
      }
    },
    extentTree: {
      header: {
        magic: "0xF30A",
        entries: 2,
        maxEntries: 4,
        depth: 0,
        generation: 0
      },
      extents: [
        {
          index: 0,
          logicalStart: 0,
          logicalEnd: 63,
          physicalStart: 0,
          physicalEnd: 0,
          lengthBlocks: 64,
          lengthBytes: 262144,
          flags: ["DELALLOC", "UNKNOWN_LOC"],
          status: "DELALLOC",
          isLast: false
        },
        {
          index: 1,
          logicalStart: 0,
          logicalEnd: 63,
          physicalStart: 1349440,
          physicalEnd: 1349503,
          lengthBlocks: 64,
          lengthBytes: 262144,
          flags: ["LAST", "AFTER_FSYNC"],
          status: "WRITTEN",
          isLast: true
        }
      ]
    },
    evaluation: {
      totalBlocks: 64,
      gaps: 0,
      fragRate: "RAM (fe_physical=0) -> Disk (1349440)",
      status: "ĐÃ BẮT SỐNG DELALLOC & XÁC NHẬN SAU FSYNC()"
    },
    ext3Comparison: {
      mechanism: "Ext3 không có Delayed Allocation (Cấp phát block ngay lúc write)",
      directBlocks: 12,
      indirectBlocks1: 52,
      indirectBlocks2: 0,
      indirectBlocks3: 0,
      metadataBlocksNeeded: 1,
      metadataBytes: 4096,
      ext4MetadataBytes: 12,
      savedPercent: "99.7%",
      explanation: "Ext3 phải cấp phát block vật lý ngay lập tức khi write() nên dễ gây phân mảnh khi nhiều file cùng ghi xen kẽ. Ext4 giữ tạm trên RAM Page Cache (DELALLOC) để gom cụm trước khi chọn bãi đất liền mạch trên đĩa!"
    },
    pipelineSteps: [
      {
        step: 1,
        title: "1. Ghi 256 KiB Vào Page Cache (Chưa fsync)",
        sub: "write(fd, buf, 262144) — Dữ liệu nằm trên RAM",
        detail: "Chương trình tạo file mới và gọi write() ghi 64 blocks (256 KiB) nhưng cố tình KHÔNG gọi fsync(). Kernel chỉ chép dữ liệu vào vùng RAM Page Cache (Dirty Pages) chứ chưa chạm xuống ổ cứng.",
        formula: {
          label: "Công thức 1: Lượng Dirty Pages đang giữ trên RAM",
          expr: "Dirty_Blocks = write_bytes / block_size",
          substituted: "Dirty_Blocks = 262,144 / 4096",
          result: "64 blocks đang nằm trên RAM (Volatile Page Cache)",
          note: "Nếu rút phích cắm điện ngay lúc này, 256 KiB này sẽ mất sạch vì chưa ghi xuống ổ cứng!"
        },
        structCode: `int fd = open(path, O_CREAT | O_RDWR | O_TRUNC, 0664);
write(fd, buf, 256 * 1024); // Ghi xong, CHƯA gọi fsync()!`
      },
      {
        step: 2,
        title: "2. Gọi FIEMAP Với --no-sync (fm_flags = 0)",
        sub: "Tắt cờ FIEMAP_FLAG_SYNC để không ép Kernel xả RAM",
        detail: "Khác với chế độ mặc định (có FIEMAP_FLAG_SYNC ép flush trước khi đọc), ta truyền fm_flags = 0 ngay sau write() để quan sát trạng thái thực sự trước khi Kernel writeback.",
        formula: {
          label: "Công thức 2: So sánh Cờ điều khiển IOCTL",
          expr: "Default: fm_flags = FIEMAP_FLAG_SYNC (0x01)  vs  --no-sync: fm_flags = 0x00",
          substituted: "ioctl(fd, FS_IOC_FIEMAP, &fm) với fm.fm_flags = 0",
          result: "Kernel KHÔNG flush RAM -> Trả nguyên trạng thái Page Cache",
          note: "Bẫy dễ gặp: Nếu để chậm vài giây, tiến trình nền kworker của Linux sẽ tự xả cache xuống đĩa!"
        },
        structCode: `struct fiemap fm = {
    .fm_start = 0,
    .fm_length = FIEMAP_MAX_OFFSET,
    .fm_flags = 0 // <-- TẮT SYNC (--no-sync) để bắt DELALLOC!
};`
      },
      {
        step: 3,
        title: "3. Bắt Sống Cờ DELALLOC & fe_physical = 0",
        sub: "Bằng chứng dữ liệu chưa được cấp Physical Block",
        detail: "Kernel trả về Ext#0 với fe_logical = 0..63, fe_physical = 0 và cờ FIEMAP_EXTENT_DELALLOC | UNKNOWN_LOC. Nghĩa là Ext4 đang trì hoãn cấp phát đất trên đĩa.",
        formula: {
          label: "Công thức 3: Nhận diện trạng thái DELALLOC trong Kernel",
          expr: "(fe_flags & FIEMAP_EXTENT_DELALLOC) != 0  &&  fe_physical == 0",
          substituted: "Ext#0: Logical=0..63 | Physical=0 | Flags=LAST UNKNOWN_LOC DELALLOC",
          result: "[✓] ĐÃ BẮT SỐNG DELALLOC! Dữ liệu vẫn ở RAM Page Cache",
          note: "Nhờ trì hoãn cấp phát này mà Ext4 biết tổng dung lượng file trước khi chọn vị trí ghi -> giảm mạnh phân mảnh!"
        },
        structCode: `// Output thực tế trên Ubuntu trước khi fsync():
// -> Ext#0: Logical=0..63 | Physical=0 | Length=262144 B
//    Flags=LAST UNKNOWN_LOC DELALLOC`
      },
      {
        step: 4,
        title: "4. Gọi fsync(fd) Ép Xả Từ RAM Xuống Đĩa",
        sub: "Kích hoạt mballoc (Multiblock Allocator) cấp phát thực tế",
        detail: "Gọi fsync(fd) buộc Kernel phải xả toàn bộ Dirty Pages xuống đĩa cứng. Lúc này bộ cấp phát khối mballoc của Ext4 mới thực sự tìm 64 blocks liên tục trên đĩa và ghi dữ liệu xuống.",
        formula: {
          label: "Công thức 4: Chuyển giao RAM Page Cache -> Block Layer",
          expr: "fsync(fd)  =>  mballoc(64 blocks)  +  Flush Dirty Pages -> Disk",
          substituted: "fsync(fd) -> Ext4 tìm vùng trống liền mạch cho 64 blocks",
          result: "Cấp phát xong 64 blocks liên tục trên /dev/sda2",
          note: "Đây là bước đồng bộ dữ liệu tương đương thao tác 'Safely Remove' trước khi rút USB."
        },
        structCode: `fsync(fd); // Ép Kernel cấp phát block vật lý và ghi thật xuống đĩa!`
      },
      {
        step: 5,
        title: "5. Quét Lại Với FIEMAP_FLAG_SYNC -> Có Physical Block",
        sub: "Cờ DELALLOC biến mất, hiện Physical 1349440..1349503",
        detail: "Gọi lại ioctl(FS_IOC_FIEMAP) có cờ SYNC: cờ DELALLOC biến mất hoàn toàn, thay bằng cờ LAST và dải Physical Block thật 1349440..1349503 (64 blocks = 256 KiB liên tục).",
        formula: {
          label: "Công thức 5: Đối chiếu trước & sau fsync()",
          expr: "Before: PBN = 0 (DELALLOC)  --->  After fsync(): PBN = 1349440..1349503 (LAST)",
          substituted: "Ext#0: Logical=0..63 | Physical=1349440..1349503 | Length=262144 B",
          result: "[✓] Cờ DELALLOC biến mất — Physical Block thật đã xuất hiện!",
          note: "Bấm nút '⚡ Chạy C Thật (Ubuntu)' dưới Terminal để chạy lại --delalloc-demo trực tiếp trên máy!"
        },
        structCode: `// Output thực tế trên Ubuntu sau khi fsync():
// -> Ext#0: Logical=0..63 | Physical=1349440..1349503 | Flags=LAST`
      }
    ]
  },

  case7: {
    id: "case7",
    isRawParser: true,
    name: "Case 7: Raw Disk Parser — ext4.img (Extent 48-bit + Cross-Check)",
    path: "/home/thanh/ext4_test_suite/images/ext4.img :: test_5mb.dat",
    command: "./raw_ext_parser ~/ext4_test_suite/images/ext4.img --file test_5mb.dat --cross-check /mnt/btl_ext4_demo/test_5mb.dat",
    badge: "Raw Ext4 • 48-bit",
    badgeColor: "success",
    description: "Hướng 2 (Không ăn sẵn): Tự đọc byte thô trên ext4.img, xử lý GDT 64-bit, Inode 256B, giải mã ext4_extent_header (0xF30A), tự dịch bit ghép 48-bit Physical Block và đối chứng 100% với Kernel.",
    layerLabels: [
      "1. Superblock (1024)",
      "2. GDT 64-bit",
      "3. Inode 256B",
      "4. Extent 48-bit",
      "5. Cross-Check"
    ],
    filesystem: {
      magic: "0xEF53",
      type: "EXT4 Raw Image (EXTENTS + 64BIT Enabled)",
      blockSize: 4096,
      totalBlocks: 8192,
      freeBlocks: 6012,
      totalInodes: 8192,
      freeInodes: 8179
    },
    metadata: {
      inode: 13,
      mode: "-rw-r--r--",
      modeOctal: "0644",
      owner: "root (0) / root (0)",
      links: 1,
      sizeBytes: 5242880,
      sizeHuman: "5.00 MiB",
      sectors512: 10240,
      diskSizeHuman: "5120 KiB",
      optimalIoSize: 4096,
      timestamps: {
        btime: "2026-12-03 00:00:00.000000000",
        atime: "2026-12-03 00:00:00.000000000",
        mtime: "2026-12-03 00:00:00.000000000",
        ctime: "2026-12-03 00:00:00.000000000"
      }
    },
    extentTree: {
      header: {
        magic: "0xF30A",
        entries: 2,
        maxEntries: 4,
        depth: 0,
        generation: 0
      },
      extents: [
        {
          index: 0,
          logicalStart: 0,
          logicalEnd: 15,
          physicalStart: 1581,
          physicalEnd: 1596,
          lengthBlocks: 16,
          lengthBytes: 65536,
          flags: ["RAW_48BIT_MATCH"],
          status: "WRITTEN",
          isLast: false
        },
        {
          index: 1,
          logicalStart: 16,
          logicalEnd: 1279,
          physicalStart: 2093,
          physicalEnd: 3356,
          lengthBlocks: 1264,
          lengthBytes: 5177344,
          flags: ["LAST", "RAW_48BIT_MATCH"],
          status: "WRITTEN",
          isLast: true
        }
      ]
    },
    evaluation: {
      totalBlocks: 1280,
      gaps: 1,
      fragRate: "2 Extents (depth = 0)",
      status: "EXT4 RAW PARSED — 2 EXTENTS (KHỚP 100%)"
    },
    ext3Comparison: {
      mechanism: "Cây Extent 48-bit (2 Leaf Extents = 24 bytes nằm gọn trong Inode)",
      directBlocks: 12,
      indirectBlocks1: 1024,
      indirectBlocks2: 244,
      indirectBlocks3: 0,
      metadataBlocksNeeded: 3,
      metadataBytes: 12288,
      ext4MetadataBytes: 24,
      savedPercent: "99.8%",
      explanation: "Cùng file 5MB (1.280 blocks): Ext3 tốn 3 block gián tiếp (12.288 bytes) và đứt thành 7 đoạn; Ext4 chỉ cần 2 Extents (24 bytes, depth = 0) gói gọn ngay trong Inode, tiết kiệm 99.8% metadata!"
    },
    pipelineSteps: [
      {
        step: 1,
        title: "1. Đọc Superblock & Phát Hiện Feature 64-bit",
        sub: "pread(fd, raw, 1024, 1024) — Nhận diện Ext4",
        detail: "Đọc Superblock tại byte 1024: magic 0xEF53, s_feature_incompat = 0x000022C6 có cả cờ EXTENTS (0x40) và 64BIT (0x80) -> đọc động s_desc_size = 64 bytes (tránh bẫy hardcode 32B).",
        formula: {
          label: "Công thức 1: Block Size & Kiểm tra Feature Flags Ext4",
          expr: "block_size = 1024 << s_log_block_size ;  is_64bit = (incompat & 0x80)",
          substituted: "block_size = 1024 << 2 = 4096 ;  s_feature_incompat = 0x000022C6",
          result: "EXT4 (64-bit) | s_inode_size = 256 B | s_desc_size = 64 B",
          note: "Ext4 có s_inode_size = 256 bytes nên chứa thêm được Birth Time (btime) độ phân giải nanosecond."
        },
        structCode: `// Tránh bẫy kỹ thuật GDT 64-bit của Ext4:
bool is_64bit = (s_feature_incompat & 0x0080) != 0; // true
uint16_t desc_size = (is_64bit && raw_desc_sz >= 64) ? raw_desc_sz : 32; // 64B`
      },
      {
        step: 2,
        title: "2. Định vị Block Group & Đọc GDT 64 Bytes",
        sub: "Ghép 64-bit bg_inode_table (lo + hi) cho Inode #13",
        detail: "Tra thư mục gốc thấy test_5mb.dat -> Inode #13. Đọc Group Descriptor 64 bytes tại Block 1 (offset 0x1000), ghép phần thấp (+8) và cao (+40) ra bg_inode_table = Block #37.",
        formula: {
          label: "Công thức 2: Định vị GDT 64-bit cho Inode #13",
          expr: "gdt_off = block_size + group × 64 ;  inode_tbl = (hi << 32) | lo",
          substituted: "group = (13 - 1) / 8192 = 0 ;  local_idx = 12 ;  gdt_off = 4096 + 0 × 64",
          result: "gdt_off = 4096 (0x1000) -> bg_inode_table = Block #37",
          note: "Đọc đúng 64 bytes theo s_desc_size giúp parser chạy ổn định cả trên phân vùng Ext4 dung lượng hàng chục TB."
        },
        structCode: `uint64_t gdt_off = 4096 + group * 64; // 4096 (0x1000)
uint64_t inode_table_blk = read_le32(gd + 8) | ((uint64_t)read_le32(gd + 40) << 32);
// => bg_inode_table = 37`
      },
      {
        step: 3,
        title: "3. Tính Tọa Độ Byte Của Inode #13 (256B)",
        sub: "Nhảy thẳng tới Inode Table & kiểm tra EXT4_EXTENTS_FL",
        detail: "Nhân bg_inode_table = 37 với 4096 và cộng 12 × 256 (kích thước Inode Ext4) để đọc đúng 256 bytes của Inode #13 tại offset 154624 (0x25C00), thấy cờ EXT4_EXTENTS_FL (0x80000) = 1.",
        formula: {
          label: "Công thức 3: Tọa độ Byte của Inode #13 trên ext4.img",
          expr: "inode_offset = (bg_inode_table × block_size) + (local_idx × 256)",
          substituted: "inode_offset = (37 × 4096) + (12 × 256) = 151552 + 3072",
          result: "inode_offset = 154624 (0x25C00) | i_flags = 0x00080000 (EXTENTS = 1)",
          note: "Cờ EXT4_EXTENTS_FL bật -> 60 bytes i_block[15] tại offset +40 chính là Extent Tree Root."
        },
        structCode: `uint64_t inode_offset = 37ULL * 4096 + 12ULL * 256; // 154624 (0x25C00)
pread(fd, inode_raw, 256, inode_offset);
bool uses_extents = (i_flags & 0x00080000U) != 0; // true!`
      },
      {
        step: 4,
        title: "4. Giải Mã Extent 0xF30A & Ghép Địa Chỉ 48-bit",
        sub: "Dịch bit (ee_start_hi << 32) | ee_start_lo & tách cờ UNWRITTEN",
        detail: "Đọc 12B ext4_extent_header (eh_magic = 0xF30A, eh_entries = 2, eh_depth = 0). Giải mã 2 ext4_extent lá: Leaf[0] tại PBN 1581 (16 blks) và Leaf[1] tại PBN 2093 (1264 blks).",
        formula: {
          label: "Công thức 4: Ghép Physical Block 48-bit & Tách cờ UNWRITTEN",
          expr: "phys = (ee_start_hi << 32) | ee_start_lo ;  len = (ee_len > 32768) ? ee_len - 32768 : ee_len",
          substituted: "Leaf[0]: (0<<32)|1581 (len=16) ;  Leaf[1]: (0<<32)|2093 (len=1264)",
          result: "0..15 -> PBN 1581..1596 | 16..1279 -> PBN 2093..3356 (WRITTEN)",
          note: "Với file test_prealloc.dat (Inode #14), ee_len = 33280 > 32768 -> tách ngay UNWRITTEN, len thật = 512 blks (2 MiB)!"
        },
        structCode: `// 2 Extents (24 bytes) quản lý trọn 5MB (1280 blocks):
// Leaf[0]: phys = (0 << 32) | 1581 = 1581 | ee_len = 16   (WRITTEN)
// Leaf[1]: phys = (0 << 32) | 2093 = 2093 | ee_len = 1264 (WRITTEN)`
      },
      {
        step: 5,
        title: "5. Đối Chứng Chéo Với Kernel (FS_IOC_FIEMAP)",
        sub: "So sánh Raw Parser vs Linux Kernel từng con số",
        detail: "Mount ext4.img vào /mnt/btl_ext4_demo, gọi FS_IOC_FIEMAP lên test_5mb.dat và đối chiếu 1-1 với kết quả Raw Parser tự tính từ đĩa thô.",
        formula: {
          label: "Công thức 5: Đối chứng chéo Raw Parser vs Kernel FIEMAP",
          expr: "Raw_Parser(ext4.img)  ===  Kernel_FS_IOC_FIEMAP(/mnt/btl_ext4_demo)",
          substituted: "Ext[0]: P[1581..1596] & Ext[1]: P[2093..3356] (1280 blks)  ===  MATCH",
          result: "[✓] MATCH 100% — TIẾT KIỆM 99.8% METADATA SO VỚI EXT3",
          note: "Cùng file 5MB trên 2 ảnh đĩa: Ext3 cần 12.288 bytes metadata (7 đoạn), Ext4 chỉ cần 24 bytes (2 extents)!"
        },
        structCode: `// Tổng kết đối chứng:
// • Raw Parser (pread byte thô) : 2 Extents (1280 blks)
// • Kernel FS_IOC_FIEMAP        : 2 Extents (1280 blks)
// => KHỚP 100% TỪNG BLOCK VẬT LÝ & CỜ UNWRITTEN!`
      }
    ]
  }
};
