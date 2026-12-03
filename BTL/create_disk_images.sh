#!/usr/bin/env bash
# ==============================================================================
# Script tự động tạo 2 ảnh đĩa ảo ext3.img và ext4.img (48 MiB, block 4096B)
# Chứa đầy đủ bộ file test (test_5mb, case1, case2_sparse, case4_fragmented, prealloc)
# để chạy Raw On-Disk Parser & Đối chứng chéo 100% với Kernel Linux.
# ==============================================================================
set -e

IMG_DIR="${HOME}/ext4_test_suite/images"
MNT_EXT3="/mnt/btl_ext3_demo"
MNT_EXT4="/mnt/btl_ext4_demo"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PARSER="${SCRIPT_DIR}/raw_ext_parser"

mkdir -p "$IMG_DIR"
sudo mkdir -p "$MNT_EXT3" "$MNT_EXT4"

cleanup() {
    sudo umount "$MNT_EXT3" 2>/dev/null || true
    sudo umount "$MNT_EXT4" 2>/dev/null || true
}
trap cleanup EXIT

echo "=================================================================="
echo "  KHỞI TẠO ẢNH ĐĨA ẢO EXT3 & EXT4 (HÀNG THẬT 100%)"
echo "  Thư mục lưu ảnh đĩa: $IMG_DIR"
echo "=================================================================="

# 1. Tạo ảnh đĩa ext3.img (48MB, block size 4096)
echo "[+] 1. Tạo và format ext3.img (48 MiB, block 4096 bytes)..."
dd if=/dev/zero of="${IMG_DIR}/ext3.img" bs=1M count=48 status=none
mkfs.ext3 -F -b 4096 -q "${IMG_DIR}/ext3.img"

# 2. Tạo ảnh đĩa ext4.img (48MB, block size 4096)
echo "[+] 2. Tạo và format ext4.img (48 MiB, block 4096 bytes)..."
dd if=/dev/zero of="${IMG_DIR}/ext4.img" bs=1M count=48 status=none
mkfs.ext4 -F -b 4096 -q "${IMG_DIR}/ext4.img"

# 3. Mount loop để ghi đầy đủ bộ file kiểm thử lên cả 2 ảnh đĩa
echo "[+] 3. Mount loop ext3.img và ext4.img để tạo toàn bộ test cases..."
sudo mount -o loop "${IMG_DIR}/ext3.img" "$MNT_EXT3"
sudo mount -o loop "${IMG_DIR}/ext4.img" "$MNT_EXT4"

# (a) Case 7: File 5MB liền mạch (Ext3 nhảy tới Double Indirect, Ext4 dùng Extent Tree)
echo "    - Tạo test_5mb.dat (5 MiB) trên cả Ext3 và Ext4..."
sudo dd if=/dev/urandom of="${MNT_EXT3}/test_5mb.dat" bs=1M count=5 status=none
sudo dd if=/dev/urandom of="${MNT_EXT4}/test_5mb.dat" bs=1M count=5 status=none

# (b) Case 1: File tuần tự 1MB trên cả Ext3 và Ext4
echo "    - Tạo case1_contiguous.dat (1 MiB) trên cả Ext3 và Ext4..."
sudo dd if=/dev/urandom of="${MNT_EXT3}/case1_contiguous.dat" bs=64K count=16 status=none
sudo dd if=/dev/urandom of="${MNT_EXT4}/case1_contiguous.dat" bs=64K count=16 status=none

# (c) Case 2: Sparse File (offset 0, block 1000, block 2500 -> logic ~10MB, đĩa 12KB + Indirect Ext3)
echo "    - Tạo case2_sparse.dat (Sparse 10MB/12KB) trên cả Ext3 và Ext4..."
for MNT in "$MNT_EXT3" "$MNT_EXT4"; do
    sudo dd if=/dev/urandom of="${MNT}/case2_sparse.dat" bs=4K count=1 seek=0 conv=notrunc status=none
    sudo dd if=/dev/urandom of="${MNT}/case2_sparse.dat" bs=4K count=1 seek=1000 conv=notrunc status=none
    sudo dd if=/dev/urandom of="${MNT}/case2_sparse.dat" bs=4K count=1 seek=2500 conv=notrunc status=none
done

# (d) Case 4: Fragmented File (ghi xen kẽ 12 lần + sync) trên cả Ext3 và Ext4
echo "    - Tạo case4_fragmented.dat (Phân mảnh xen kẽ) trên cả Ext3 và Ext4..."
for MNT in "$MNT_EXT3" "$MNT_EXT4"; do
    for i in $(seq 1 12); do
        sudo dd if=/dev/urandom of="${MNT}/case4_fragmented.dat" bs=64K count=1 seek=$((i * 2)) conv=notrunc status=none
        sudo dd if=/dev/urandom of="${MNT}/dummy_interleave.dat" bs=128K count=1 seek=$i conv=notrunc status=none
        sudo sync
    done
done

# (e) Preallocated 2MB trên Ext4 (Ext3 không hỗ trợ fallocate UNWRITTEN)
echo "    - Tạo test_prealloc.dat (fallocate 2 MiB) trên Ext4..."
sudo fallocate -l 2M "${MNT_EXT4}/test_prealloc.dat"

# Ép đồng bộ toàn bộ cache xuống file ảnh đĩa trước khi Raw Parser đọc byte thô
sync
sudo sync -f "${MNT_EXT3}/test_5mb.dat" "${MNT_EXT4}/test_5mb.dat"

echo ""
echo "=================================================================="
echo "  CHẠY RAW PARSER & ĐỐI CHỨNG CHÉO VỚI KERNEL (FS_IOC_FIEMAP)"
echo "=================================================================="

if [ -x "$PARSER" ]; then
    echo ""
    echo ">>> [A] EXT3.IMG — File 5MB (Direct + Single Indirect + Double Indirect):"
    "$PARSER" "${IMG_DIR}/ext3.img" --file test_5mb.dat --cross-check "${MNT_EXT3}/test_5mb.dat"

    echo ""
    echo ">>> [B] EXT3.IMG — Sparse File case2_sparse.dat (Xem Ext3 tốn Indirect Blocks):"
    "$PARSER" "${IMG_DIR}/ext3.img" --file case2_sparse.dat --cross-check "${MNT_EXT3}/case2_sparse.dat"

    echo ""
    echo ">>> [C] EXT4.IMG — File 5MB (Extent Tree 48-bit, depth = 0):"
    "$PARSER" "${IMG_DIR}/ext4.img" --file test_5mb.dat --cross-check "${MNT_EXT4}/test_5mb.dat"

    echo ""
    echo ">>> [D] EXT4.IMG — File Preallocated 2MB (Tách bit UNWRITTEN ee_len > 32768):"
    "$PARSER" "${IMG_DIR}/ext4.img" --file test_prealloc.dat --cross-check "${MNT_EXT4}/test_prealloc.dat"
else
    echo "[!] Chưa biên dịch raw_ext_parser. Hãy chạy: make raw_ext_parser"
fi

echo "=================================================================="
echo "  HOÀN TẤT! Ảnh đĩa đã được lưu lại tại: $IMG_DIR"
echo "  Danh sách file mẫu sẵn sàng chạy trực tiếp không cần sudo:"
echo "    • ext3.img : test_5mb.dat, case1_contiguous.dat, case2_sparse.dat, case4_fragmented.dat"
echo "    • ext4.img : test_5mb.dat, case1_contiguous.dat, case2_sparse.dat, case4_fragmented.dat, test_prealloc.dat"
echo "=================================================================="
