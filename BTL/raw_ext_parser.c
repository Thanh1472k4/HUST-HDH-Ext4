/**
 * ============================================================================
 * ĐỒ ÁN MÔN HỌC: HỆ ĐIỀU HÀNH - ĐẠI HỌC BÁCH KHOA HÀ NỘI
 * ĐỀ TÀI 16: TÌM HIỂU EXT3/EXT4 TRÊN LINUX — BỘ GIẢI MÃ ĐĨA THÔ (RAW PARSER)
 * ============================================================================
 * Sinh viên thực hiện: Lưu Thế Anh & Đỗ Minh Quân
 * Mã nguồn: raw_ext_parser.c (Hướng 2 — Không ăn sẵn, tự đọc từng byte nhị phân)
 *
 * Tính năng:
 *   1. Tự đọc Superblock (offset 1024), kiểm tra Magic 0xEF53, phân biệt Ext3 vs Ext4
 *      qua s_feature_incompat (EXT4_FEATURE_INCOMPAT_EXTENTS) & s_desc_size (32B vs 64B).
 *   2. Tự tính toán và in TƯỜNG MINH từng công thức thay số:
 *        - block_size = 1024 << s_log_block_size
 *        - group = (ino - 1) / s_inodes_per_group
 *        - local_idx = (ino - 1) % s_inodes_per_group
 *        - gdt_offset = (block_size == 1024 ? 2048 : block_size) + group * desc_size
 *        - inode_offset = bg_inode_table * block_size + local_idx * inode_size
 *   3. Tự giải mã 60 bytes i_block[15]:
 *        - Ext3: duyệt Direct [0..11] -> Single [12] -> Double [13] -> Triple [14].
 *        - Ext4: kiểm tra 0xF30A, đệ quy duyệt Index (eh_depth > 0) -> Leaf,
 *                ghép 48-bit (ee_start_hi << 32) | ee_start_lo, tách bit UNWRITTEN.
 *   4. Hỗ trợ --cross-check <file_da_mount> để đối chứng chéo 100% với FS_IOC_FIEMAP.
 *   5. Hỗ trợ --file <ten_file_o_root> (tự duyệt Inode #2) hoặc --inode <so_inode>.
 * ============================================================================
 */

#define _GNU_SOURCE
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <stdbool.h>
#include <string.h>
#include <errno.h>
#include <unistd.h>
#include <fcntl.h>
#include <sys/ioctl.h>
#include <linux/fs.h>
#include <linux/fiemap.h>

#define EXT_SUPER_MAGIC              0xEF53
#define EXT4_EXT_MAGIC               0xF30A
#define EXT4_FEATURE_INCOMPAT_EXTENTS 0x0040
#define EXT4_FEATURE_INCOMPAT_64BIT   0x0080
#define EXT4_EXTENTS_FL              0x00080000U
#define EXT4_INIT_MAX_LEN            32768U

/* ANSI Colors */
#define C_RESET   "\033[0m"
#define C_BOLD    "\033[1m"
#define C_RED     "\033[1;31m"
#define C_GREEN   "\033[1;32m"
#define C_YELLOW  "\033[1;33m"
#define C_BLUE    "\033[1;34m"
#define C_MAGENTA "\033[1;35m"
#define C_CYAN    "\033[1;36m"

/* Cấu trúc Extent On-Disk (đúng layout little-endian trên đĩa Ext4) */
typedef struct __attribute__((packed)) {
    uint16_t eh_magic;
    uint16_t eh_entries;
    uint16_t eh_max;
    uint16_t eh_depth;
    uint32_t eh_generation;
} ext4_extent_header_t;

typedef struct __attribute__((packed)) {
    uint32_t ei_block;
    uint32_t ei_leaf_lo;
    uint16_t ei_leaf_hi;
    uint16_t ei_unused;
} ext4_extent_idx_t;

typedef struct __attribute__((packed)) {
    uint32_t ee_block;
    uint16_t ee_len;
    uint16_t ee_start_hi;
    uint32_t ee_start_lo;
} ext4_extent_t;

/* Thông số Superblock trích xuất từ đĩa thô */
typedef struct {
    uint32_t inodes_count;
    uint32_t blocks_count_lo;
    uint32_t log_block_size;
    uint32_t block_size;
    uint32_t blocks_per_group;
    uint32_t inodes_per_group;
    uint16_t magic;
    uint32_t rev_level;
    uint16_t inode_size;
    uint32_t feature_incompat;
    uint16_t desc_size;
    bool     is_ext4_extents;
    bool     is_64bit;
} RawSuperblock;

/* 1 đoạn ánh xạ (Logical -> Physical) sau khi giải mã */
typedef struct {
    uint64_t logical_start;
    uint64_t physical_start;
    uint64_t length_blocks;
    bool     unwritten;
} ParsedRun;

typedef struct {
    ParsedRun *items;
    size_t     count;
    size_t     capacity;
    /* Thống kê riêng cho Ext3 vs Ext4 */
    uint64_t   direct_ptrs_used;
    uint64_t   single_ind_ptrs_used;
    uint64_t   double_ind_ptrs_used;
    uint64_t   triple_ind_ptrs_used;
    uint64_t   indirect_meta_blocks;
    uint16_t   extent_tree_depth;
    uint32_t   extent_index_nodes;
} RunList;

static uint16_t read_le16(const uint8_t *p) {
    return (uint16_t)p[0] | ((uint16_t)p[1] << 8);
}

static uint32_t read_le32(const uint8_t *p) {
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) |
           ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

static bool pread_exact(int fd, void *buf, size_t len, uint64_t offset) {
    uint8_t *dst = (uint8_t *)buf;
    size_t done = 0;
    while (done < len) {
        ssize_t n = pread(fd, dst + done, len - done, (off_t)(offset + done));
        if (n <= 0) return false;
        done += (size_t)n;
    }
    return true;
}

static void runlist_add(RunList *rl, uint64_t log_blk, uint64_t phys_blk, uint64_t len, bool unwritten) {
    /* Gộp liền mạch nếu Ext3 đọc từng block liên tiếp */
    if (rl->count > 0) {
        ParsedRun *last = &rl->items[rl->count - 1];
        if (last->unwritten == unwritten &&
            last->logical_start + last->length_blocks == log_blk &&
            last->physical_start + last->length_blocks == phys_blk) {
            last->length_blocks += len;
            return;
        }
    }
    if (rl->count == rl->capacity) {
        size_t new_cap = (rl->capacity == 0) ? 32 : rl->capacity * 2;
        ParsedRun *nitems = (ParsedRun *)realloc(rl->items, new_cap * sizeof(ParsedRun));
        if (!nitems) return;
        rl->items = nitems;
        rl->capacity = new_cap;
    }
    rl->items[rl->count++] = (ParsedRun){
        .logical_start = log_blk,
        .physical_start = phys_blk,
        .length_blocks = len,
        .unwritten = unwritten
    };
}

static void print_banner(void) {
    printf("%s", C_CYAN);
    printf("╔══════════════════════════════════════════════════════════════════════════════════╗\n");
    printf("║     HỆ ĐIỀU HÀNH - BTL ĐỀ TÀI 16: RAW ON-DISK PARSER (EXT3 & EXT4 .IMG)          ║\n");
    printf("║       Tự giải mã Superblock -> GDT -> Inode -> i_block[15] (KHÔNG dùng IOCTL)    ║\n");
    printf("╚══════════════════════════════════════════════════════════════════════════════════╝\n");
    printf("%s\n", C_RESET);
}

static void print_usage(const char *prog) {
    fprintf(stderr, "%sSử dụng:%s\n", C_BOLD, C_RESET);
    fprintf(stderr, "  %s <ảnh_đĩa.img> --inode <số_inode> [--cross-check <file_đã_mount>]\n", prog);
    fprintf(stderr, "  %s <ảnh_đĩa.img> --file <tên_file_ở_root> [--cross-check <file_đã_mount>]\n", prog);
    fprintf(stderr, "  %s <ảnh_đĩa.img> --list-root\n\n", prog);
    fprintf(stderr, "Ví dụ:\n");
    fprintf(stderr, "  %s ext3.img --file test_10mb.dat\n", prog);
    fprintf(stderr, "  %s ext4.img --file test_10mb.dat --cross-check /mnt/btl_ext4/test_10mb.dat\n\n", prog);
}

/* BƯỚC 1: Đọc Superblock tại byte offset 1024 */
static bool parse_superblock(int fd, RawSuperblock *sb, bool verbose) {
    uint8_t raw[1024];
    if (!pread_exact(fd, raw, sizeof(raw), 1024)) {
        fprintf(stderr, C_RED "[-] Lỗi đọc Superblock tại offset 1024.\n" C_RESET);
        return false;
    }

    sb->inodes_count     = read_le32(raw + 0);
    sb->blocks_count_lo  = read_le32(raw + 4);
    sb->log_block_size   = read_le32(raw + 24);
    sb->block_size       = 1024U << sb->log_block_size;
    sb->blocks_per_group = read_le32(raw + 32);
    sb->inodes_per_group = read_le32(raw + 40);
    sb->magic            = read_le16(raw + 56);
    sb->rev_level        = read_le32(raw + 76);
    sb->inode_size       = (sb->rev_level == 0) ? 128 : read_le16(raw + 88);
    sb->feature_incompat = read_le32(raw + 96);
    sb->is_ext4_extents  = (sb->feature_incompat & EXT4_FEATURE_INCOMPAT_EXTENTS) != 0;
    sb->is_64bit         = (sb->feature_incompat & EXT4_FEATURE_INCOMPAT_64BIT) != 0;
    uint16_t raw_desc_sz = read_le16(raw + 254);
    sb->desc_size        = (sb->is_64bit && raw_desc_sz >= 64) ? raw_desc_sz : 32;

    if (sb->magic != EXT_SUPER_MAGIC) {
        fprintf(stderr, C_RED "[-] Magic sai: 0x%04X (không phải Ext3/Ext4 0xEF53)!\n" C_RESET, sb->magic);
        return false;
    }

    if (verbose) {
        printf("%s[BƯỚC 1] ĐỌC SUPERBLOCK TẠI BYTE OFFSET 1024%s\n", C_BOLD, C_RESET);
        printf("  • Công thức Block Size : block_size = 1024 << s_log_block_size\n");
        printf("    => Thay số           : 1024 << %u = %s%u bytes%s\n",
               sb->log_block_size, C_GREEN, sb->block_size, C_RESET);
        printf("  • s_magic              : %s0x%04X%s (Hợp lệ - Họ Ext)\n", C_GREEN, sb->magic, C_RESET);
        printf("  • s_feature_incompat   : 0x%08X -> %s%s%s\n",
               sb->feature_incompat,
               sb->is_ext4_extents ? C_CYAN : C_YELLOW,
               sb->is_ext4_extents ? "EXT4 (Bật EXT4_FEATURE_INCOMPAT_EXTENTS)" : "EXT3 (Dùng 15 con trỏ Indirect)",
               C_RESET);
        printf("  • s_inodes_per_group   : %u | s_blocks_per_group: %u\n",
               sb->inodes_per_group, sb->blocks_per_group);
        printf("  • s_inode_size         : %u bytes | s_desc_size (GDT): %u bytes (%s)\n\n",
               sb->inode_size, sb->desc_size, sb->is_64bit ? "64-bit GDT" : "32-bit GDT");
    }
    return true;
}

/* BƯỚC 2 & 3: Tìm tọa độ Inode và đọc buffer Inode thô */
static bool read_raw_inode(int fd, const RawSuperblock *sb, uint32_t ino,
                           uint8_t *inode_buf, size_t buf_len, bool verbose) {
    if (ino == 0 || ino > sb->inodes_count) {
        fprintf(stderr, C_RED "[-] Số Inode #%u nằm ngoài phạm vi (1..%u).\n" C_RESET,
                ino, sb->inodes_count);
        return false;
    }

    uint32_t group     = (ino - 1) / sb->inodes_per_group;
    uint32_t local_idx = (ino - 1) % sb->inodes_per_group;
    uint64_t gdt_base  = (sb->block_size == 1024) ? 2048ULL : (uint64_t)sb->block_size;
    uint64_t gdt_off   = gdt_base + (uint64_t)group * sb->desc_size;

    uint8_t gd[64];
    memset(gd, 0, sizeof(gd));
    if (!pread_exact(fd, gd, sb->desc_size, gdt_off)) {
        fprintf(stderr, C_RED "[-] Lỗi đọc Group Descriptor tại offset %llu.\n" C_RESET,
                (unsigned long long)gdt_off);
        return false;
    }

    uint64_t inode_table_blk = read_le32(gd + 8);
    if (sb->desc_size >= 64) {
        inode_table_blk |= ((uint64_t)read_le32(gd + 40) << 32);
    }

    uint64_t inode_offset = inode_table_blk * sb->block_size + (uint64_t)local_idx * sb->inode_size;
    size_t to_read = (sb->inode_size < buf_len) ? sb->inode_size : buf_len;
    if (!pread_exact(fd, inode_buf, to_read, inode_offset)) {
        fprintf(stderr, C_RED "[-] Lỗi đọc Inode #%u tại byte offset %llu.\n" C_RESET,
                ino, (unsigned long long)inode_offset);
        return false;
    }

    if (verbose) {
        printf("%s[BƯỚC 2] ĐỊNH VỊ BLOCK GROUP & ĐỌC GROUP DESCRIPTOR TABLE (GDT)%s\n", C_BOLD, C_RESET);
        printf("  • Công thức Group      : group = (ino - 1) / s_inodes_per_group\n");
        printf("    => Thay số           : (%u - 1) / %u = %sGroup #%u%s\n",
               ino, sb->inodes_per_group, C_YELLOW, group, C_RESET);
        printf("  • Công thức Local Idx  : local_idx = (ino - 1) %% s_inodes_per_group\n");
        printf("    => Thay số           : (%u - 1) %% %u = %s%u%s\n",
               ino, sb->inodes_per_group, C_YELLOW, local_idx, C_RESET);
        printf("  • Công thức GDT Offset : gdt_off = gdt_base + group * s_desc_size\n");
        printf("    => Thay số           : %llu + %u * %u = %llu (0x%llX)\n",
               (unsigned long long)gdt_base, group, sb->desc_size,
               (unsigned long long)gdt_off, (unsigned long long)gdt_off);
        printf("  • Kết quả đọc GDT      : bg_inode_table = %sBlock #%llu%s\n\n",
               C_GREEN, (unsigned long long)inode_table_blk, C_RESET);

        printf("%s[BƯỚC 3] TÍNH TỌA ĐỘ BYTE CỦA INODE #%u TRONG INODE TABLE%s\n", C_BOLD, ino, C_RESET);
        printf("  • Công thức Byte Offset: inode_offset = bg_inode_table * block_size + local_idx * s_inode_size\n");
        printf("    => Thay số           : %llu * %u + %u * %u = %s%llu (0x%llX)%s\n\n",
               (unsigned long long)inode_table_blk, sb->block_size, local_idx, sb->inode_size,
               C_GREEN, (unsigned long long)inode_offset, (unsigned long long)inode_offset, C_RESET);
    }
    return true;
}

/* Giải mã Ext3: Duyệt đệ quy con trỏ gián tiếp cấp 1, 2, 3 */
static void parse_ext3_indirect(int fd, const RawSuperblock *sb, uint32_t ind_blk,
                                int level, uint64_t *cur_log_blk, uint64_t max_log_blks,
                                RunList *rl) {
    if (ind_blk == 0 || *cur_log_blk >= max_log_blks) {
        uint64_t ptrs = sb->block_size / 4;
        uint64_t span = 1;
        for (int i = 0; i < level; i++) span *= ptrs;
        *cur_log_blk += span;
        return;
    }

    rl->indirect_meta_blocks++;
    uint8_t *blk_buf = (uint8_t *)malloc(sb->block_size);
    if (!blk_buf) return;

    if (!pread_exact(fd, blk_buf, sb->block_size, (uint64_t)ind_blk * sb->block_size)) {
        free(blk_buf);
        return;
    }

    uint32_t ptrs = sb->block_size / 4;
    for (uint32_t i = 0; i < ptrs && *cur_log_blk < max_log_blks; i++) {
        uint32_t p = read_le32(blk_buf + i * 4);
        if (level == 1) {
            if (p != 0) {
                runlist_add(rl, *cur_log_blk, p, 1, false);
                rl->single_ind_ptrs_used++;
            }
            (*cur_log_blk)++;
        } else {
            if (p != 0) {
                if (level == 2) rl->double_ind_ptrs_used++;
                if (level == 3) rl->triple_ind_ptrs_used++;
            }
            parse_ext3_indirect(fd, sb, p, level - 1, cur_log_blk, max_log_blks, rl);
        }
    }
    free(blk_buf);
}

static void parse_ext3_iblock(int fd, const RawSuperblock *sb, const uint8_t *iblock,
                              uint64_t file_size, RunList *rl, bool verbose) {
    uint64_t max_log_blks = (file_size + sb->block_size - 1) / sb->block_size;
    uint64_t cur_log = 0;

    if (verbose) {
        printf("%s[BƯỚC 4A] GIẢI MÃ 60 BYTES i_block[15] THEO CHUẨN EXT3 (15 CON TRỎ)%s\n", C_BOLD, C_RESET);
        printf("  • Mỗi Block chứa: block_size / 4 = %u / 4 = %u con trỏ 32-bit\n",
               sb->block_size, sb->block_size / 4);
    }

    /* 12 con trỏ Direct [0..11] */
    for (int i = 0; i < 12 && cur_log < max_log_blks; i++) {
        uint32_t p = read_le32(iblock + i * 4);
        if (p != 0) {
            runlist_add(rl, cur_log, p, 1, false);
            rl->direct_ptrs_used++;
        }
        cur_log++;
    }

    /* Single Indirect [12] */
    if (cur_log < max_log_blks) {
        uint32_t p12 = read_le32(iblock + 12 * 4);
        parse_ext3_indirect(fd, sb, p12, 1, &cur_log, max_log_blks, rl);
    }
    /* Double Indirect [13] */
    if (cur_log < max_log_blks) {
        uint32_t p13 = read_le32(iblock + 13 * 4);
        parse_ext3_indirect(fd, sb, p13, 2, &cur_log, max_log_blks, rl);
    }
    /* Triple Indirect [14] */
    if (cur_log < max_log_blks) {
        uint32_t p14 = read_le32(iblock + 14 * 4);
        parse_ext3_indirect(fd, sb, p14, 3, &cur_log, max_log_blks, rl);
    }

    if (verbose) {
        printf("  • Direct [0..11] đã dùng : %llu blocks\n", (unsigned long long)rl->direct_ptrs_used);
        printf("  • Indirect Block Metadata: %llu blocks phụ (~%llu KiB sổ chỉ đường)\n\n",
               (unsigned long long)rl->indirect_meta_blocks,
               (unsigned long long)(rl->indirect_meta_blocks * sb->block_size / 1024));
    }
}

/* Giải mã Ext4: Đệ quy duyệt Cây Extent (Root -> Index -> Leaf) */
static void parse_ext4_extent_node(int fd, const RawSuperblock *sb, const uint8_t *node_buf,
                                   bool is_root, RunList *rl, bool verbose) {
    ext4_extent_header_t hdr;
    memcpy(&hdr, node_buf, sizeof(hdr));

    if (hdr.eh_magic != EXT4_EXT_MAGIC) {
        fprintf(stderr, C_RED "[-] Sai magic Extent Header: 0x%04X (kỳ vọng 0xF30A)!\n" C_RESET,
                hdr.eh_magic);
        return;
    }

    if (is_root) {
        rl->extent_tree_depth = hdr.eh_depth;
        if (verbose) {
            printf("%s[BƯỚC 4B] GIẢI MÃ 60 BYTES i_block[15] THEO CHUẨN EXT4 (EXTENT TREE)%s\n", C_BOLD, C_RESET);
            printf("  • ext4_extent_header: eh_magic=%s0x%04X%s | eh_entries=%u | eh_max=%u | eh_depth=%s%u%s\n",
                   C_GREEN, hdr.eh_magic, C_RESET, hdr.eh_entries, hdr.eh_max,
                   C_YELLOW, hdr.eh_depth, C_RESET);
        }
    }

    if (hdr.eh_depth == 0) {
        for (uint16_t i = 0; i < hdr.eh_entries; i++) {
            ext4_extent_t ext;
            memcpy(&ext, node_buf + sizeof(ext4_extent_header_t) + i * sizeof(ext4_extent_t), sizeof(ext));

            uint64_t phys = ((uint64_t)ext.ee_start_hi << 32) | (uint64_t)ext.ee_start_lo;
            bool unwritten = (ext.ee_len > EXT4_INIT_MAX_LEN);
            uint64_t len = unwritten ? (ext.ee_len - EXT4_INIT_MAX_LEN) : ext.ee_len;

            if (verbose && i < 6) {
                printf("  • Leaf[%u]: phys = (%u << 32) | %u = %s%llu%s | ee_len=%u => len=%llu (%s)\n",
                       i, ext.ee_start_hi, ext.ee_start_lo,
                       C_GREEN, (unsigned long long)phys, C_RESET,
                       ext.ee_len, (unsigned long long)len,
                       unwritten ? "UNWRITTEN (ee_len > 32768)" : "WRITTEN");
            }
            runlist_add(rl, ext.ee_block, phys, len, unwritten);
        }
        if (verbose && hdr.eh_entries > 6) {
            printf("  • (... còn %u leaf extents nữa, xem đầy đủ ở bảng bên dưới ...)\n",
                   hdr.eh_entries - 6);
        }
    } else {
        uint8_t *child_buf = (uint8_t *)malloc(sb->block_size);
        if (!child_buf) return;
        for (uint16_t i = 0; i < hdr.eh_entries; i++) {
            ext4_extent_idx_t idx;
            memcpy(&idx, node_buf + sizeof(ext4_extent_header_t) + i * sizeof(ext4_extent_idx_t), sizeof(idx));
            uint64_t child_blk = ((uint64_t)idx.ei_leaf_hi << 32) | (uint64_t)idx.ei_leaf_lo;
            rl->extent_index_nodes++;
            if (verbose && i < 4) {
                printf("  • Index[%u] (depth %u -> %u): ei_block=%u -> nhảy sang Block #%llu\n",
                       i, hdr.eh_depth, hdr.eh_depth - 1, idx.ei_block, (unsigned long long)child_blk);
            }
            if (pread_exact(fd, child_buf, sb->block_size, child_blk * sb->block_size)) {
                parse_ext4_extent_node(fd, sb, child_buf, false, rl, verbose);
            }
        }
        free(child_buf);
    }
    if (is_root && verbose) printf("\n");
}

/* Duyệt thư mục gốc (Inode #2) để tìm tên file -> số Inode */
static uint32_t find_inode_in_root(int fd, const RawSuperblock *sb, const char *target_name, bool list_only) {
    uint8_t root_ino[512];
    if (!read_raw_inode(fd, sb, 2, root_ino, sizeof(root_ino), false)) return 0;

    uint32_t i_flags = read_le32(root_ino + 32);
    uint64_t i_size  = read_le32(root_ino + 4);
    RunList rl;
    memset(&rl, 0, sizeof(rl));
    if (i_flags & EXT4_EXTENTS_FL) {
        parse_ext4_extent_node(fd, sb, root_ino + 40, true, &rl, false);
    } else {
        parse_ext3_iblock(fd, sb, root_ino + 40, i_size, &rl, false);
    }

    uint32_t found_ino = 0;
    uint8_t *blk = (uint8_t *)malloc(sb->block_size);
    if (!blk) { free(rl.items); return 0; }

    if (list_only) {
        printf("%s[DANH SÁCH FILE TRONG THƯ MỤC GỐC (INODE #2)]%s\n", C_BOLD, C_RESET);
        printf("  ┌──────────┬────────────────────────────────────────┐\n");
        printf("  │ Inode #  │ Tên file (nằm trong Directory Entry)   │\n");
        printf("  ├──────────┼────────────────────────────────────────┤\n");
    }

    for (size_t r = 0; r < rl.count && !found_ino; r++) {
        for (uint64_t b = 0; b < rl.items[r].length_blocks && !found_ino; b++) {
            uint64_t pblk = rl.items[r].physical_start + b;
            if (!pread_exact(fd, blk, sb->block_size, pblk * sb->block_size)) continue;
            uint32_t off = 0;
            while (off + 8 <= sb->block_size) {
                uint32_t d_ino  = read_le32(blk + off);
                uint16_t rec_len = read_le16(blk + off + 4);
                uint8_t  name_len = blk[off + 6];
                if (rec_len == 0) break;
                if (d_ino != 0 && name_len > 0 && off + 8 + name_len <= sb->block_size) {
                    char name[256];
                    memcpy(name, blk + off + 8, name_len);
                    name[name_len] = '\0';
                    if (list_only) {
                        printf("  │ %8u │ %-38s │\n", d_ino, name);
                    } else if (target_name && strcmp(name, target_name) == 0) {
                        found_ino = d_ino;
                        break;
                    }
                }
                off += rec_len;
            }
        }
    }

    if (list_only) {
        printf("  └──────────┴────────────────────────────────────────┘\n\n");
    }

    free(blk);
    free(rl.items);
    return found_ino;
}

/* BƯỚC 5: Đối chứng chéo với Kernel FS_IOC_FIEMAP trên file đã mount loop */
static void run_cross_check(const char *mounted_file, uint32_t block_size, const RunList *raw_rl) {
    printf("%s[BƯỚC 5] ĐỐI CHỨNG CHÉO: RAW PARSER (BYTE THÔ) vs KERNEL (FS_IOC_FIEMAP)%s\n", C_BOLD, C_RESET);
    int mfd = open(mounted_file, O_RDONLY | O_LARGEFILE);
    if (mfd < 0) {
        fprintf(stderr, C_RED "  [-] Không thể mở file đối chứng '%s': %s\n" C_RESET,
                mounted_file, strerror(errno));
        return;
    }

    struct fiemap probe;
    memset(&probe, 0, sizeof(probe));
    probe.fm_start = 0;
    probe.fm_length = FIEMAP_MAX_OFFSET;
    probe.fm_flags = FIEMAP_FLAG_SYNC;
    probe.fm_extent_count = 0;
    if (ioctl(mfd, FS_IOC_FIEMAP, &probe) < 0) {
        perror(C_RED "  [-] Lỗi gọi FS_IOC_FIEMAP trên file đã mount" C_RESET);
        close(mfd);
        return;
    }

    size_t sz = sizeof(struct fiemap) + probe.fm_mapped_extents * sizeof(struct fiemap_extent);
    struct fiemap *fm = (struct fiemap *)calloc(1, sz);
    fm->fm_start = 0;
    fm->fm_length = FIEMAP_MAX_OFFSET;
    fm->fm_flags = FIEMAP_FLAG_SYNC;
    fm->fm_extent_count = probe.fm_mapped_extents;
    if (probe.fm_mapped_extents > 0 && ioctl(mfd, FS_IOC_FIEMAP, fm) < 0) {
        perror("  [-] Lỗi lấy mảng extents");
        free(fm);
        close(mfd);
        return;
    }

    bool match = (raw_rl->count == fm->fm_mapped_extents);
    size_t min_cnt = (raw_rl->count < fm->fm_mapped_extents) ? raw_rl->count : fm->fm_mapped_extents;
    for (size_t i = 0; i < min_cnt; i++) {
        const ParsedRun *r = &raw_rl->items[i];
        const struct fiemap_extent *k = &fm->fm_extents[i];
        uint64_t k_log  = k->fe_logical / block_size;
        uint64_t k_phys = k->fe_physical / block_size;
        uint64_t k_len  = k->fe_length / block_size;
        bool     k_unw  = (k->fe_flags & FIEMAP_EXTENT_UNWRITTEN) != 0;
        if (r->logical_start != k_log || r->physical_start != k_phys ||
            r->length_blocks != k_len || r->unwritten != k_unw) {
            match = false;
            printf("  %s[!] Sai khác tại mục #%zu: Raw=(L:%llu,P:%llu,Len:%llu,Unw:%d) vs Kernel=(L:%llu,P:%llu,Len:%llu,Unw:%d)%s\n",
                   C_RED, i,
                   (unsigned long long)r->logical_start, (unsigned long long)r->physical_start,
                   (unsigned long long)r->length_blocks, r->unwritten ? 1 : 0,
                   (unsigned long long)k_log, (unsigned long long)k_phys,
                   (unsigned long long)k_len, k_unw ? 1 : 0, C_RESET);
        }
    }

    printf("  • Số đoạn Raw Parser tự đọc : %zu\n", raw_rl->count);
    printf("  • Số đoạn Kernel FIEMAP trả : %u\n", fm->fm_mapped_extents);
    if (match) {
        printf("  • KẾT LUẬN ĐỐI CHỨNG        : %s[✓] KHỚP 100%% TỪNG BLOCK VẬT LÝ & CỜ UNWRITTEN!%s\n\n",
               C_GREEN, C_RESET);
    } else {
        printf("  • KẾT LUẬN ĐỐI CHỨNG        : %s[✗] CÓ SAI KHÁC (Kiểm tra lại xem ảnh đĩa đã sync chưa)%s\n\n",
               C_RED, C_RESET);
    }

    free(fm);
    close(mfd);
}

int main(int argc, char *argv[]) {
    print_banner();
    if (argc < 3) {
        print_usage(argv[0]);
        return EXIT_FAILURE;
    }

    const char *img_path = argv[1];
    uint32_t target_ino = 0;
    const char *target_file = NULL;
    const char *cross_check_path = NULL;
    bool list_root = false;

    for (int i = 2; i < argc; i++) {
        if (strcmp(argv[i], "--inode") == 0 && i + 1 < argc) {
            target_ino = (uint32_t)strtoul(argv[++i], NULL, 10);
        } else if (strcmp(argv[i], "--file") == 0 && i + 1 < argc) {
            target_file = argv[++i];
        } else if (strcmp(argv[i], "--cross-check") == 0 && i + 1 < argc) {
            cross_check_path = argv[++i];
        } else if (strcmp(argv[i], "--list-root") == 0) {
            list_root = true;
        }
    }

    int fd = open(img_path, O_RDONLY | O_LARGEFILE);
    if (fd < 0) {
        fprintf(stderr, C_RED "[-] Không thể mở ảnh đĩa '%s': %s\n" C_RESET, img_path, strerror(errno));
        return EXIT_FAILURE;
    }

    RawSuperblock sb;
    if (!parse_superblock(fd, &sb, true)) {
        close(fd);
        return EXIT_FAILURE;
    }

    if (list_root) {
        find_inode_in_root(fd, &sb, NULL, true);
        close(fd);
        return EXIT_SUCCESS;
    }

    if (target_file && target_ino == 0) {
        target_ino = find_inode_in_root(fd, &sb, target_file, false);
        if (target_ino == 0) {
            fprintf(stderr, C_RED "[-] Không tìm thấy file '%s' trong thư mục gốc của %s!\n" C_RESET,
                    target_file, img_path);
            close(fd);
            return EXIT_FAILURE;
        }
        printf(">> Tra bảng thư mục gốc (Inode #2): '%s' -> %sInode #%u%s\n\n",
               target_file, C_YELLOW, target_ino, C_RESET);
    }

    if (target_ino == 0) {
        print_usage(argv[0]);
        close(fd);
        return EXIT_FAILURE;
    }

    uint8_t inode_raw[512];
    memset(inode_raw, 0, sizeof(inode_raw));
    if (!read_raw_inode(fd, &sb, target_ino, inode_raw, sizeof(inode_raw), true)) {
        close(fd);
        return EXIT_FAILURE;
    }

    uint16_t i_mode  = read_le16(inode_raw + 0);
    uint32_t i_size_lo = read_le32(inode_raw + 4);
    uint32_t i_size_hi = read_le32(inode_raw + 108);
    uint64_t full_size = ((i_mode & 0xF000) == 0x8000)
                         ? (((uint64_t)i_size_hi << 32) | i_size_lo)
                         : i_size_lo;
    uint32_t i_flags = read_le32(inode_raw + 32);
    bool uses_extents = (i_flags & EXT4_EXTENTS_FL) != 0;

    printf("  • Metadata Inode #%u: i_mode=0%04o | Size=%llu bytes | i_flags=0x%08X (%s)\n\n",
           target_ino, i_mode & 07777, (unsigned long long)full_size, i_flags,
           uses_extents ? "EXT4_EXTENTS_FL = 1" : "EXT3 INDIRECT POINTERS");

    RunList rl;
    memset(&rl, 0, sizeof(rl));
    if (uses_extents) {
        parse_ext4_extent_node(fd, &sb, inode_raw + 40, true, &rl, true);
    } else {
        parse_ext3_iblock(fd, &sb, inode_raw + 40, full_size, &rl, true);
    }

    /* In bảng kết quả tổng hợp */
    printf("%s[KẾT QUẢ ÁNH XẠ KHỐI VẬT LÝ TỰ GIẢI MÃ TỪ ĐĨA THÔ]%s\n", C_BOLD, C_RESET);
    printf("  Tổng số đoạn liên tục (Runs/Extents): %s%zu%s\n", C_GREEN, rl.count, C_RESET);
    printf("  %s┌──────┬─────────────────────────┬─────────────────────────┬──────────────┬──────────────────┐%s\n", C_CYAN, C_RESET);
    printf("  %s│ Run# │ Logical Offset [Blocks] │ Physical Offset [Blocks]│ Length (Blk) │ Trạng thái       │%s\n", C_CYAN, C_RESET);
    printf("  %s├──────┼─────────────────────────┼─────────────────────────┼──────────────┼──────────────────┤%s\n", C_CYAN, C_RESET);

    uint64_t total_blks = 0;
    for (size_t i = 0; i < rl.count; i++) {
        const ParsedRun *r = &rl.items[i];
        total_blks += r->length_blocks;
        char lstr[32], pstr[32];
        snprintf(lstr, sizeof(lstr), "%llu..%llu",
                 (unsigned long long)r->logical_start,
                 (unsigned long long)(r->logical_start + r->length_blocks - 1));
        snprintf(pstr, sizeof(pstr), "%llu..%llu",
                 (unsigned long long)r->physical_start,
                 (unsigned long long)(r->physical_start + r->length_blocks - 1));
        printf("  │ %4zu │ %-23s │ %-23s │ %12llu │ %-16s │\n",
               i, lstr, pstr, (unsigned long long)r->length_blocks,
               r->unwritten ? "UNWRITTEN" : "WRITTEN");
    }
    printf("  %s└──────┴─────────────────────────┴─────────────────────────┴──────────────┴──────────────────┘%s\n", C_CYAN, C_RESET);
    printf("  Tổng số block vật lý: %llu blocks (~%llu KiB)\n\n",
           (unsigned long long)total_blks, (unsigned long long)(total_blks * sb.block_size / 1024));

    if (cross_check_path) {
        run_cross_check(cross_check_path, sb.block_size, &rl);
    }

    free(rl.items);
    close(fd);
    return EXIT_SUCCESS;
}
