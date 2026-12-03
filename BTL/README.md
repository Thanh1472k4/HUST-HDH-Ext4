# BÁO CÁO KỸ THUẬT & HƯỚNG DẪN THỰC NGHIỆM ĐỀ TÀI 16
## TÌM HIỂU EXT3/EXT4 TRÊN LINUX VÀ TRÍCH XUẤT INODE/EXTENT BẰNG SYSTEM API

- **Môn học**: Hệ điều hành (BTL Đề tài 16 - Độ khó 5/5)
- **Sinh viên**: Lưu Thế Anh & Đỗ Minh Quân
- **Cơ sở đào tạo**: Đại học Bách Khoa Hà Nội

---

## 1. Cơ sở lý thuyết cốt lõi (Phục vụ báo cáo & Phản biện Vấn đáp)

### 1.1. Cấu trúc Inode trong Linux
Inode (Index Node) là cấu trúc dữ liệu trên đĩa đại diện cho một đối tượng file hệ thống (không chứa tên file hay nội dung file).
- **Ext3**: Inode mặc định có kích thước 128 bytes.
- **Ext4**: Inode mặc định có kích thước 256 bytes (hoặc lớn hơn), cho phép lưu thêm:
  - Timestamp độ phân giải **nanosecond** (thay vì 1 giây như ext3).
  - Mốc thời gian tạo file: **Creation/Birth Time (btime / crtime)** (ext3 hoàn toàn không có).
  - Vùng mở rộng inode (`extra_isize`) hỗ trợ Extended Attributes (xattr).

### 1.2. So sánh Cốt lõi: Quản lý khối đĩa Ext3 vs Ext4

| Tiêu chí | Ext3 (Indirect Block Pointers) | Ext4 (Extent Tree Structure) |
| :--- | :--- | :--- |
| **Cơ chế lưu trữ** | 15 con trỏ trong Inode (`i_block[15]`):<br>• 12 con trỏ trực tiếp (Direct)<br>• 1 con trỏ gián tiếp cấp 1 (Indirect)<br>• 1 con trỏ gián tiếp cấp 2 (Double Indirect)<br>• 1 con trỏ gián tiếp cấp 3 (Triple Indirect) | **Cây Extent (Extent Tree - H-Tree / B-Tree biến thể)**.<br>Mỗi Extent đại diện cho một dải khối liên tục: `[Logical Block, Physical Block, Length]`. |
| **Kích thước file tối đa** | Giới hạn 2 TiB (với block size 4 KiB, đánh số 32-bit). | Lên tới 16 TiB (hoặc 1 EiB với 64-bit feature). |
| **Địa chỉ hóa khối vật lý** | 32-bit Block Numbers. | **48-bit Block Numbers** (khả năng đánh địa chỉ cực lớn). |
| **Chi phí Metadata** | File 100 MB liên tục cần hàng chục ngàn con trỏ 4-byte riêng lẻ trong các Indirect blocks $\rightarrow$ Tốn I/O đĩa. | File 100 MB liên tục chỉ cần **1 Extent duy nhất** (12 bytes) $\rightarrow$ Giảm metadata tới 99%. |
| **Độ dài Extent tối đa** | Không có khái niệm extent. | 1 Extent chuẩn có thể dài tới $2^{15} = 32,768$ blocks (128 MiB với block 4KB). |
| **Cấp phát trước (Preallocation)** | Không hỗ trợ hiệu quả (phải ghi đè 0 ra đĩa). | Hỗ trợ cờ `UNWRITTEN` (qua `fallocate`) $\rightarrow$ Khối được đánh dấu cấp phát nhưng chưa ghi, không sợ rò rỉ dữ liệu cũ. |

### 1.3. Cấu trúc chi tiết của Cây Extent trong Ext4
Trong ext4, mảng 60-byte (`i_data` hay `i_block[15]` của inode cũ) được chuyển thành cấu trúc Extent Root:
1. **`ext4_extent_header`** (12 bytes):
   - `eh_magic`: `0xF30A` (Magic xác nhận đây là cây extent)
   - `eh_entries`: Số lượng phần tử hiện tại
   - `eh_max`: Số phần tử tối đa chứa được
   - `eh_depth`: Độ sâu của cây ($0$ = Node lá chứa dữ liệu trực tiếp, $>0$ = Node chỉ mục nội bộ)
2. **`ext4_extent` (Node lá - Leaf)** (12 bytes):
   - `ee_block` (32-bit): Khối logic bắt đầu trong file
   - `ee_len` (16-bit): Số lượng khối trong dải (nếu $\le 32768$ là khối đã ghi; nếu $> 32768$ là khối `UNWRITTEN`)
   - `ee_start_hi` (16-bit) + `ee_start_lo` (32-bit): Ghép thành **48-bit Physical Block Number** trên đĩa.
3. **`ext4_extent_idx` (Node chỉ mục - Index)** (12 bytes):
   - Dùng khi file lớn vượt quá 4 extents ở Root, trỏ tới block khác chứa các nhánh lá tiếp theo.

### 1.4. Cơ chế hoạt động của System API: `statx()`, `FS_IOC_FIEMAP` & `FIBMAP`
- **`statx()`**: Được Linux Kernel bổ sung từ phiên bản 4.11 (`<sys/stat.h>`), thay thế `stat()` truyền thống. Hỗ trợ trường `stx_btime` (Birth time), `stx_attributes` và cho phép chọn mặt nạ truy vấn `STATX_ALL` với độ trễ tối ưu.
- **`FS_IOC_FIEMAP`**: Là ioctl chuẩn của Linux VFS định nghĩa trong `<linux/fiemap.h>`.
  - Trên **Ext4**, kernel gọi `ext4_fiemap()` duyệt cây Extent; trên **Ext3**, Linux hiện đại **vẫn chạy được `FS_IOC_FIEMAP`** (kernel dùng `generic_block_fiemap()` duyệt `i_block[15]` rồi gom tạm thành extent).
  - So với **`FIBMAP`** cũ (phải lặp $O(N)$ từng block, địa chỉ 32-bit, cần quyền `CAP_SYS_RAWIO`), `FS_IOC_FIEMAP` chỉ tốn **2 syscalls** cho mọi kích thước extent và chạy với quyền user thường.
  - Cờ `FIEMAP_FLAG_SYNC` ép kernel flush dirty pages từ RAM Page Cache xuống đĩa trước khi đọc; bỏ cờ này (`--no-sync`, `fm_flags = 0`) cho phép bắt sống **`DELALLOC`** (`fe_physical = 0`) trên Ext4. (Lưu ý: cả Ext3 và Ext4 đều dùng RAM Page Cache khi `write()`, nhưng Ext3 chốt sẵn `PBN != 0` ngay lúc `write()`, không có `DELALLOC`.)

### 1.5. Hướng 2: Raw On-Disk Parser (`raw_ext_parser.c`)
- Tự đọc byte thô trực tiếp từ file ảnh đĩa `.img` bằng `pread()` (**không dùng `ioctl`**):
  - **Superblock** tại offset `1024` → tính `block_size = 1024 << s_log_block_size`, kiểm tra `0xEF53` và feature flags (`EXTENTS`, `64BIT`).
  - **GDT**: đọc động `s_desc_size` (`32B` trên Ext3, `64B` trên Ext4 64-bit).
  - **Inode & Block Mapping**: tự giải mã `i_block[15]` (Direct + Single + Double Indirect trên Ext3) và `ext4_extent_header` `0xF30A` + ghép Physical Block **48-bit** + tách bit **`UNWRITTEN`** (`ee_len > 32768`) trên Ext4, sau đó đối chứng 1-1 (`--cross-check`) với `FS_IOC_FIEMAP` của Kernel.

---

## 2. Các Kịch Bản Kiểm Thử (Test Suite)

| Tên Test Case | Kịch bản thực tế | Hiện tượng quan sát trên Extent Inspector |
| :--- | :--- | :--- |
| **Case 1: Contiguous** | Ghi file 1MB tuần tự | **1 Extent duy nhất** dài 256 blocks, 0% phân mảnh. |
| **Case 2: Sparse File** | Nhảy cách quãng (seek) ghi vài KB ở các offset xa | Dung lượng logic ~10MB nhưng dung lượng đĩa thực tế chỉ 12KB (3 blocks). Các khoảng trống giữa các extent là **Lỗ hổng (Hole)**. |
| **Case 3: Preallocation** | Dùng `fallocate` cấp trước 2MB | Cờ **`UNWRITTEN`** xuất hiện (Ext4); còn Ext3 báo `EOPNOTSUPP`. |
| **Case 4: Fragmented** | Ghi xen kẽ ngắt quãng giữa 2 file | Bị đứt gãy thành **12 Extents**, tỷ lệ đứt gãy đĩa > 90%. |
| **Case 5: Benchmark API** | So sánh `FIBMAP` vs `FS_IOC_FIEMAP` | Đối chứng $O(N)$ (256 syscalls) vs $O(1)$ (2 syscalls) & metadata Ext3 vs Ext4. |
| **Case 6: Live DELALLOC** | `write()` với `--no-sync` vs `fsync()` | Bắt sống `DELALLOC` (`fe_physical = 0`) trên RAM Page Cache trước khi flush xuống đĩa. |
| **Case 7: Raw Disk Parser** | Tự giải mã `.img` (`ext4.img` / `ext3.img`) | Đọc byte thô Superblock → GDT → Inode → Extent / Indirect, đối chứng 1-1 với Kernel. |

---

## 3. Cách Biên Dịch & Tạo File Ảo Kiểm Thử (Sau khi `git clone` trên Ubuntu)

> **Lưu ý quan trọng:** Toàn bộ file kiểm thử và ảnh đĩa `.img` được script tạo tại `~/ext4_test_suite` (nằm trên phân vùng ext4 gốc của Ubuntu), nên vẫn chạy chuẩn kể cả khi bạn clone repo trong thư mục share với Windows (`vmhgfs-fuse`).

```bash
# 1. Cài các gói cần thiết (nếu máy Ubuntu mới chưa có)
sudo apt update && sudo apt install -y gcc make e2fsprogs util-linux libcap2-bin python3

# 2. Vào thư mục BTL
cd BTL

# 3. Một lệnh cài đặt tất cả: biên dịch C + tạo Case 1-4 + tạo ảnh đĩa ext3.img/ext4.img (48 MiB) + cấp setcap cho FIBMAP
make setup

# (Hoặc chạy lẻ từng bước nếu cần:)
# make clean && make       # Biên dịch ext4_inspect và raw_ext_parser
# make test-all            # Tạo case1..4 trong ~/ext4_test_suite và chạy ext4_inspect
# make test-raw            # Tạo ext3.img & ext4.img (48 MiB) và đối chứng chéo
# make setup-caps          # Gán cap_sys_rawio+ep cho ~/ext4_test_suite/ext4_inspect (FIBMAP không cần sudo)
# make test-delalloc       # Chạy demo bắt sống DELALLOC (--no-sync)

# 4. Khởi chạy Web Visualizer (tự mở trình duyệt + bật công tắc Ext4 ⇄ Ext3 + nút "⚡ Chạy C Thật")
python3 web/run.py
# Hoặc đứng ở thư mục gốc repo: python3 run.py
```

> Trong lần chạy `make setup`, terminal sẽ hỏi mật khẩu `sudo` **1 lần** để mount loop `ext3.img`/`ext4.img` lúc tạo dữ liệu bên trong và gán `cap_sys_rawio+ep` cho `~/ext4_test_suite/ext4_inspect`.

Đối chứng thêm bằng công cụ Linux chuẩn:
```bash
filefrag -v -b4096 ~/ext4_test_suite/case1_contiguous.dat
```
