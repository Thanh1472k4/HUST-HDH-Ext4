# Ý TƯỞNG NÂNG CẤP BTL HỆ ĐIỀU HÀNH - ĐỀ TÀI 16 (EXT2 / EXT3 / EXT4)

> Ghi chú định hướng từ giảng viên (xem thêm `Noteofme.md`):
> - Không chỉ gọi 1 API có sẵn ("ăn sẵn"), cần kết hợp nhiều phương pháp, đối chứng chéo và có tính "thiên biến vạn hóa", chuyên sâu hơn.

---

## HƯỚNG 1: Đa System API + Bắt trạng thái động + Đánh giá phân mảnh đa chiều
1. **Đối chứng 2 System API (`FIBMAP` vs `FS_IOC_FIEMAP`):**
   - Dùng cả `ioctl(fd, FIBMAP, &blk)` (cơ chế cũ từng block một, giống tư duy con trỏ block) và `ioctl(fd, FS_IOC_FIEMAP, ...)` (cơ chế hiện đại theo dải Extent).
   - Dùng `clock_gettime(CLOCK_MONOTONIC)` đo độ trễ và số lần chuyển ngữ cảnh Ring 3 $\leftrightarrow$ Ring 0: $O(N)$ syscalls của `FIBMAP` so với $2$ syscalls của `FS_IOC_FIEMAP`.
   - *Lưu ý kỹ thuật:* `FIBMAP` trên Linux yêu cầu quyền root (`CAP_SYS_RAWIO`); cần xử lý graceful fallback nếu chạy bằng user thường (báo rõ `EPERM` và gợi ý `sudo`).
2. **Bắt sống trạng thái `DELALLOC` (Delayed Allocation):**
   - Thêm cờ `--no-sync` (tắt `FIEMAP_FLAG_SYNC`).
   - Kịch bản demo tự động tránh bị kernel flush mất trước khi quan sát: `write()` $\rightarrow$ gọi ngay `FIEMAP` không sync (bắt cờ `FIEMAP_EXTENT_DELALLOC`, `fe_physical == 0`) $\rightarrow$ gọi `fsync()` $\rightarrow$ quét lại để thấy Physical Block được cấp phát thực tế.
3. **Thuật toán đánh giá phân mảnh đa chiều:**
   - Không chỉ đếm `gaps / num_extents`, bổ sung thêm:
     - **Average Physical Seek Distance ($\Delta\text{PBN}$):** Khoảng nhảy trung bình giữa các extent (đo mức độ nhảy đầu từ thực tế).
     - **Max Contiguous Run:** Chuỗi block liên tục dài nhất.
     - **Metadata Overhead Savings:** So sánh byte/block metadata giữa cấu trúc `i_block[15]` (Ext3) và `Extent` (Ext4) trên chính kích thước file đó.

---

## HƯỚNG 2: Tự viết Raw On-Disk Parser (`ext3.img` & `ext4.img`) + Đối chứng chéo *(Ưu tiên cao - "Không ăn sẵn")*
- **Mục tiêu:** Vá lỗ hổng hiện tại (tên đề tài có cả **ext3**, nhưng code mới chạy trên `ext4` qua Kernel API). Chương trình tự mở file ảnh đĩa ảo và tự giải mã từng byte nhị phân mà **không nhờ Kernel IOCTL**.
- **Quy trình triển khai an toàn (không đụng `/dev/sda2`):**
  1. Tạo 2 file ảnh đĩa ảo bằng `dd` + `mkfs.ext3` (`ext3.img`) và `mkfs.ext4` (`ext4.img`).
  2. Tự đọc **Superblock** tại byte offset `1024`:
     - Kiểm tra magic `0xEF53`, đọc `s_log_block_size`, `s_inodes_per_group`, `s_blocks_per_group`, `s_inode_size`, `s_desc_size`, `s_feature_incompat`.
  3. **Xử lý đúng các bẫy kỹ thuật:**
     - **Kích thước Block Group Descriptor:** Ext3 là `32 bytes`, nhưng Ext4 bật feature 64-bit (`0x80`) thường là `64 bytes` $\rightarrow$ bắt buộc đọc `s_desc_size` trong Superblock, không hardcode 32.
     - **Vị trí GDT phụ thuộc Block Size:** Với block `1KB` (`s_log_block_size == 0`), Superblock ở block `1`, GDT ở block `2`. Với block `4KB` (`s_log_block_size == 2`), offset `1024` nằm trong block `0`, nên GDT ở ngay block `1`.
  4. Tự tính Group & Offset của Inode $\rightarrow$ đọc cấu trúc `i_block[15]` (60 bytes):
     - **Trên `ext3.img`:** Tự duyệt con trỏ `Direct [0..11]`, `Single Indirect [12]`, `Double Indirect [13]`.
     - **Trên `ext4.img`:** Tự kiểm tra `ext4_extent_header` (`0xF30A`), đệ quy duyệt `ext4_extent_idx` (khi `eh_depth > 0`) xuống `ext4_extent` (node lá), ghép 48-bit physical block `(ee_start_hi << 32) | ee_start_lo`, tách bit `UNWRITTEN` (`ee_len > 32768`).
  5. **Đối chứng chéo:** Mount thử ảnh đĩa bằng `sudo mount -o loop` và so sánh kết quả Raw Parser tự code với `FS_IOC_FIEMAP` / `debugfs` để chứng minh khớp 100%.

---

## HƯỚNG 3: Cây Extent sâu (`eh_depth = 2`) + Live Bridge lên Web
1. **Kịch bản ép cây Extent lên độ sâu `eh_depth = 2`:**
   - Tính toán chuẩn với block `4KB`:
     - 1 leaf block chứa tối đa `(4096 - 12) / 12 = 340` extents.
     - Root trong Inode (60B) chứa tối đa `(60 - 12) / 12 = 4` `ext4_extent_idx`.
     - $\Rightarrow$ `depth = 1` đã chứa tối đa $4 \times 340 = 1,360$ extents!
     - Để ép cây đạt **`eh_depth = 2`** thực sự (Root $\rightarrow$ Index Layer $\rightarrow$ Leaf Layer), cần tạo kịch bản ép phân mảnh **$> 1,360$ extents** (ví dụ ~1,400–1,500 đoạn tách rời).
2. **Live Kernel Bridge (`run.py` + `ext4_inspect --json`):**
   - Thêm cờ `--json` cho `ext4_inspect.c` để xuất toàn bộ kết quả phân tích chuẩn JSON.
   - Nâng cấp `run.py` có API endpoint gọi trực tiếp `./ext4_inspect --json <file>` trên Ubuntu theo thời gian thực.
   - **Bắt buộc giữ chế độ Fallback dữ liệu mẫu (`data.js`):** Đảm bảo khi mở bằng `run_demo.bat` trên Windows hoặc mở trực tiếp `index.html`, web vẫn chạy hoàn hảo mà không bị lỗi phụ thuộc backend.
