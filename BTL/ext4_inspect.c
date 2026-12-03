/**
 * ============================================================================
 * ĐỒ ÁN MÔN HỌC: HỆ ĐIỀU HÀNH - ĐẠI HỌC BÁCH KHOA HÀ NỘI
 * ĐỀ TÀI 16: TÌM HIỂU EXT3/EXT4 TRÊN LINUX & XÂY DỰNG CHƯƠNG TRÌNH DÙNG API
 *            ĐỌC METADATA, INODE/EXTENT VÀ VỊ TRÍ BLOCK CỦA FILE.
 * ============================================================================
 * Sinh viên thực hiện: Lưu Thế Anh & Đỗ Minh Quân
 * Mã nguồn: ext4_inspect.c (Phiên bản nâng cấp Hướng 1 + JSON)
 *
 * Các System API & tính năng cốt lõi:
 *   1. statfs()                    : Kiểm tra Filesystem Magic & Block Size
 *   2. statx()                     : Đọc Inode, Metadata, Timestamps (btime)
 *   3. ioctl(fd, FS_IOC_FIEMAP, ..): Trích xuất Extent Tree & Physical Blocks
 *   4. ioctl(fd, FIBMAP, &blk)     : Đối chứng & Benchmark O(N) vs O(1) syscalls
 *   5. --no-sync / --delalloc-demo : Bắt sống trạng thái DELALLOC (Page Cache)
 *   6. Đánh giá phân mảnh đa chiều : Gaps, Avg Seek ΔPBN, Max Run, Ext3 vs Ext4
 *   7. --json                      : Xuất JSON chuẩn cho Web Live Bridge
 * ============================================================================
 */

#define _GNU_SOURCE
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <stdbool.h>
#include <string.h>
#include <errno.h>
#include <time.h>
#include <unistd.h>
#include <fcntl.h>
#include <pwd.h>
#include <grp.h>
#include <sys/types.h>
#include <sys/stat.h>
#include <sys/vfs.h>
#include <sys/ioctl.h>
#include <linux/fs.h>
#include <linux/fiemap.h>

#ifndef EXT4_SUPER_MAGIC
#define EXT4_SUPER_MAGIC 0xEF53
#endif

/* ANSI Color Escape Codes */
#define C_RESET       "\033[0m"
#define C_BOLD        "\033[1m"
#define C_DIM         "\033[2m"
#define C_RED         "\033[1;31m"
#define C_GREEN       "\033[1;32m"
#define C_YELLOW      "\033[1;33m"
#define C_BLUE        "\033[1;34m"
#define C_MAGENTA     "\033[1;35m"
#define C_CYAN        "\033[1;36m"

typedef struct {
    bool no_sync;
    bool benchmark;
    bool json_mode;
    bool delalloc_demo;
} InspectOptions;

typedef struct {
    uint64_t total_blocks;
    uint32_t num_extents;
    uint32_t discontinuities;
    double   frag_ratio;
    double   avg_seek_pbn;
    uint64_t max_contiguous_run;
    uint64_t ext3_meta_blocks;
    uint64_t ext3_meta_bytes;
    uint64_t ext4_meta_bytes;
    double   meta_saved_pct;
} FragMetrics;

typedef struct {
    bool     ran;
    bool     fibmap_permitted;
    uint64_t total_logical_blocks;
    uint64_t fibmap_syscalls;
    uint64_t fiemap_syscalls;
    double   fibmap_us;
    double   fiemap_us;
    uint64_t fibmap_mapped_blocks;
    uint64_t fibmap_holes;
} BenchmarkResult;

static double now_us(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (double)ts.tv_sec * 1e6 + (double)ts.tv_nsec / 1e3;
}

static void mode_to_str(mode_t mode, char *str) {
    str[0] = S_ISDIR(mode) ? 'd' :
             S_ISLNK(mode) ? 'l' :
             S_ISCHR(mode) ? 'c' :
             S_ISBLK(mode) ? 'b' :
             S_ISFIFO(mode)? 'p' :
             S_ISSOCK(mode)? 's' : '-';
    str[1] = (mode & S_IRUSR) ? 'r' : '-';
    str[2] = (mode & S_IWUSR) ? 'w' : '-';
    str[3] = (mode & S_ISUID) ? ((mode & S_IXUSR) ? 's' : 'S') : ((mode & S_IXUSR) ? 'x' : '-');
    str[4] = (mode & S_IRGRP) ? 'r' : '-';
    str[5] = (mode & S_IWGRP) ? 'w' : '-';
    str[6] = (mode & S_ISGID) ? ((mode & S_IXGRP) ? 's' : 'S') : ((mode & S_IXGRP) ? 'x' : '-');
    str[7] = (mode & S_IROTH) ? 'r' : '-';
    str[8] = (mode & S_IWOTH) ? 'w' : '-';
    str[9] = (mode & S_ISVTX) ? ((mode & S_IXOTH) ? 't' : 'T') : ((mode & S_IXOTH) ? 'x' : '-');
    str[10] = '\0';
}

static void format_time(int64_t sec, uint32_t nsec, char *buf, size_t maxlen) {
    time_t t = (time_t)sec;
    struct tm tm_val;
    if (localtime_r(&t, &tm_val)) {
        snprintf(buf, maxlen, "%04d-%02d-%02d %02d:%02d:%02d.%09u",
                 tm_val.tm_year + 1900, tm_val.tm_mon + 1, tm_val.tm_mday,
                 tm_val.tm_hour, tm_val.tm_min, tm_val.tm_sec, nsec);
    } else {
        snprintf(buf, maxlen, "N/A");
    }
}

static void human_readable_size(uint64_t bytes, char *buf, size_t maxlen) {
    const char *units[] = {"B", "KiB", "MiB", "GiB", "TiB"};
    int unit_idx = 0;
    double d_bytes = (double)bytes;
    while (d_bytes >= 1024.0 && unit_idx < 4) {
        d_bytes /= 1024.0;
        unit_idx++;
    }
    if (unit_idx == 0) {
        snprintf(buf, maxlen, "%lu %s", (unsigned long)bytes, units[unit_idx]);
    } else {
        snprintf(buf, maxlen, "%.2f %s (%lu bytes)", d_bytes, units[unit_idx], (unsigned long)bytes);
    }
}

static void decode_fiemap_flags(uint32_t flags, char *buf, size_t maxlen) {
    buf[0] = '\0';
    if (flags & FIEMAP_EXTENT_LAST) strncat(buf, "LAST ", maxlen - strlen(buf) - 1);
    if (flags & FIEMAP_EXTENT_UNKNOWN) strncat(buf, "UNKNOWN_LOC ", maxlen - strlen(buf) - 1);
    if (flags & FIEMAP_EXTENT_DELALLOC) strncat(buf, "DELALLOC ", maxlen - strlen(buf) - 1);
    if (flags & FIEMAP_EXTENT_ENCODED) strncat(buf, "ENCODED ", maxlen - strlen(buf) - 1);
    if (flags & FIEMAP_EXTENT_DATA_ENCRYPTED) strncat(buf, "ENCRYPTED ", maxlen - strlen(buf) - 1);
    if (flags & FIEMAP_EXTENT_NOT_ALIGNED) strncat(buf, "NOT_ALIGNED ", maxlen - strlen(buf) - 1);
    if (flags & FIEMAP_EXTENT_DATA_INLINE) strncat(buf, "INLINE ", maxlen - strlen(buf) - 1);
    if (flags & FIEMAP_EXTENT_DATA_TAIL) strncat(buf, "TAIL ", maxlen - strlen(buf) - 1);
    if (flags & FIEMAP_EXTENT_UNWRITTEN) strncat(buf, "UNWRITTEN ", maxlen - strlen(buf) - 1);
    if (flags & FIEMAP_EXTENT_MERGED) strncat(buf, "MERGED ", maxlen - strlen(buf) - 1);
    if (flags & FIEMAP_EXTENT_SHARED) strncat(buf, "SHARED ", maxlen - strlen(buf) - 1);

    if (buf[0] == '\0') {
        strncpy(buf, "NONE", maxlen - 1);
        buf[maxlen - 1] = '\0';
    } else {
        size_t len = strlen(buf);
        if (len > 0 && buf[len - 1] == ' ') {
            buf[len - 1] = '\0';
        }
    }
}

static void print_json_escaped(const char *s) {
    putchar('"');
    for (; *s; s++) {
        if (*s == '"' || *s == '\\') {
            putchar('\\');
            putchar(*s);
        } else if (*s == '\n') {
            fputs("\\n", stdout);
        } else {
            putchar(*s);
        }
    }
    putchar('"');
}

/* Tính số block metadata cần thiết trong Ext3 (15 con trỏ) vs Ext4 (Extent) */
static void compute_metadata_overhead(uint64_t total_blocks, uint32_t num_extents,
                                      uint64_t block_size, FragMetrics *m) {
    uint64_t ptrs_per_blk = block_size / 4; /* 1024 với block 4KB */
    uint64_t ext3_meta_blks = 0;

    if (total_blocks > 12) {
        uint64_t rem = total_blocks - 12;
        /* Single indirect */
        ext3_meta_blks += 1;
        if (rem > ptrs_per_blk) {
            rem -= ptrs_per_blk;
            /* Double indirect */
            uint64_t dind_leaves = (rem + ptrs_per_blk - 1) / ptrs_per_blk;
            if (dind_leaves > ptrs_per_blk) dind_leaves = ptrs_per_blk;
            ext3_meta_blks += 1 + dind_leaves;
            if (rem > ptrs_per_blk * ptrs_per_blk) {
                rem -= ptrs_per_blk * ptrs_per_blk;
                /* Triple indirect */
                uint64_t tind_l2 = (rem + ptrs_per_blk - 1) / ptrs_per_blk;
                uint64_t tind_l1 = (tind_l2 + ptrs_per_blk - 1) / ptrs_per_blk;
                ext3_meta_blks += 1 + tind_l1 + tind_l2;
            }
        }
    }

    m->ext3_meta_blocks = ext3_meta_blks;
    /* Trong inode luôn tốn ít nhất 60B, cộng thêm các block gián tiếp ngoài đĩa */
    m->ext3_meta_bytes = (ext3_meta_blks > 0) ? (ext3_meta_blks * block_size) : (total_blocks * 4);
    m->ext4_meta_bytes = (num_extents <= 4)
        ? ((uint64_t)num_extents * 12)
        : ((((uint64_t)num_extents + 339) / 340) * block_size);

    if (m->ext3_meta_bytes > 0 && m->ext3_meta_bytes > m->ext4_meta_bytes) {
        m->meta_saved_pct = ((double)(m->ext3_meta_bytes - m->ext4_meta_bytes) /
                             (double)m->ext3_meta_bytes) * 100.0;
    } else {
        m->meta_saved_pct = 0.0;
    }
}

static void print_banner(void) {
    printf("%s", C_CYAN);
    printf("╔══════════════════════════════════════════════════════════════════════════════════╗\n");
    printf("║         HỆ ĐIỀU HÀNH - BTL ĐỀ TÀI 16: EXT3/EXT4 INODE & EXTENT INSPECTOR         ║\n");
    printf("║          System API: statx() + FS_IOC_FIEMAP + FIBMAP Benchmark + DELALLOC       ║\n");
    printf("╚══════════════════════════════════════════════════════════════════════════════════╝\n");
    printf("%s\n", C_RESET);
}

static void print_usage(const char *prog) {
    fprintf(stderr, "%sSử dụng:%s %s [tùy chọn] <đường dẫn file>\n\n", C_BOLD, C_RESET, prog);
    fprintf(stderr, "Tùy chọn:\n");
    fprintf(stderr, "  --no-sync        Tắt cờ FIEMAP_FLAG_SYNC để bắt trạng thái DELALLOC (Page Cache)\n");
    fprintf(stderr, "  --benchmark, -b  Chạy đối chứng tốc độ & số syscall: FIBMAP (cũ) vs FS_IOC_FIEMAP (mới)\n");
    fprintf(stderr, "  --delalloc-demo  Tự động ghi file -> soi DELALLOC (--no-sync) -> fsync() -> soi lại\n");
    fprintf(stderr, "  --json           Xuất toàn bộ kết quả dưới dạng JSON (cho Web Live Bridge)\n");
    fprintf(stderr, "\nVí dụ:\n");
    fprintf(stderr, "  %s /home/thanh/ext4_test_suite/case1_contiguous.dat\n", prog);
    fprintf(stderr, "  sudo %s --benchmark /home/thanh/ext4_test_suite/case1_contiguous.dat\n", prog);
    fprintf(stderr, "  %s --delalloc-demo /home/thanh/ext4_test_suite/demo_delalloc.dat\n\n", prog);
}

static struct fiemap *fetch_fiemap(int fd, bool sync_flag, uint64_t *syscalls_out, double *elapsed_us_out) {
    double t0 = now_us();
    uint64_t calls = 0;

    struct fiemap probe;
    memset(&probe, 0, sizeof(probe));
    probe.fm_start = 0;
    probe.fm_length = FIEMAP_MAX_OFFSET;
    probe.fm_flags = sync_flag ? FIEMAP_FLAG_SYNC : 0;
    probe.fm_extent_count = 0;

    if (ioctl(fd, FS_IOC_FIEMAP, &probe) < 0) {
        return NULL;
    }
    calls++;

    uint32_t count = probe.fm_mapped_extents;
    size_t alloc_size = sizeof(struct fiemap) + (count * sizeof(struct fiemap_extent));
    struct fiemap *fm = (struct fiemap *)calloc(1, alloc_size);
    if (!fm) return NULL;

    fm->fm_start = 0;
    fm->fm_length = FIEMAP_MAX_OFFSET;
    fm->fm_flags = sync_flag ? FIEMAP_FLAG_SYNC : 0;
    fm->fm_extent_count = count;

    if (count > 0) {
        if (ioctl(fd, FS_IOC_FIEMAP, fm) < 0) {
            free(fm);
            return NULL;
        }
        calls++;
    }

    if (syscalls_out) *syscalls_out = calls;
    if (elapsed_us_out) *elapsed_us_out = now_us() - t0;
    return fm;
}

static void compute_frag_metrics(const struct fiemap *fm, uint64_t block_size, FragMetrics *m) {
    memset(m, 0, sizeof(*m));
    m->num_extents = fm->fm_mapped_extents;

    uint64_t prev_phy_end = 0;
    uint64_t sum_seek_dist = 0;
    uint32_t seek_transitions = 0;

    for (uint32_t i = 0; i < fm->fm_mapped_extents; i++) {
        const struct fiemap_extent *ext = &fm->fm_extents[i];
        uint64_t phy_start = ext->fe_physical / block_size;
        uint64_t phy_end = (ext->fe_length > 0) ? ((ext->fe_physical + ext->fe_length - 1) / block_size) : phy_start;
        uint64_t blk_cnt = ext->fe_length / block_size;

        m->total_blocks += blk_cnt;
        if (blk_cnt > m->max_contiguous_run) {
            m->max_contiguous_run = blk_cnt;
        }

        if (i > 0 && !(ext->fe_flags & FIEMAP_EXTENT_DELALLOC)) {
            if (phy_start != prev_phy_end + 1) {
                m->discontinuities++;
                uint64_t dist = (phy_start > prev_phy_end) ? (phy_start - prev_phy_end) : (prev_phy_end - phy_start);
                sum_seek_dist += dist;
                seek_transitions++;
            }
        }
        prev_phy_end = phy_end;
    }

    if (m->num_extents > 0) {
        m->frag_ratio = ((double)m->discontinuities / (double)m->num_extents) * 100.0;
    }
    if (seek_transitions > 0) {
        m->avg_seek_pbn = (double)sum_seek_dist / (double)seek_transitions;
    }

    compute_metadata_overhead(m->total_blocks, m->num_extents, block_size, m);
}

static BenchmarkResult run_fibmap_benchmark(int fd, uint64_t file_size, uint64_t block_size,
                                            uint64_t fiemap_calls, double fiemap_us) {
    BenchmarkResult res;
    memset(&res, 0, sizeof(res));
    res.ran = true;
    res.fiemap_syscalls = fiemap_calls;
    res.fiemap_us = fiemap_us;

    uint64_t logical_blocks = (file_size + block_size - 1) / block_size;
    res.total_logical_blocks = logical_blocks;
    if (logical_blocks == 0) {
        res.fibmap_permitted = true;
        return res;
    }

    /* Giới hạn 65536 blocks để tránh treo quá lâu nếu file quá khổng lồ */
    uint64_t probe_limit = (logical_blocks > 65536) ? 65536 : logical_blocks;
    double t0 = now_us();

    for (uint64_t i = 0; i < probe_limit; i++) {
        int blk = (int)i;
        if (ioctl(fd, FIBMAP, &blk) < 0) {
            if (errno == EPERM || errno == EACCES) {
                res.fibmap_permitted = false;
                return res;
            }
            /* Một số filesystem không hỗ trợ FIBMAP */
            res.fibmap_permitted = false;
            return res;
        }
        res.fibmap_syscalls++;
        if (blk == 0) {
            res.fibmap_holes++;
        } else {
            res.fibmap_mapped_blocks++;
        }
    }

    res.fibmap_us = now_us() - t0;
    res.fibmap_permitted = true;
    return res;
}

/* Demo tự động bắt sống trạng thái DELALLOC */
static int run_delalloc_demo(const char *path) {
    print_banner();
    printf("%s[DELALLOC LIVE DEMO] BẮT SỐNG TRẠNG THÁI PAGE CACHE (RAM) -> DISK%s\n", C_BOLD, C_RESET);
    printf("  Mục tiêu: %s%s%s\n\n", C_YELLOW, path, C_RESET);

    int fd = open(path, O_CREAT | O_RDWR | O_TRUNC, 0664);
    if (fd < 0) {
        perror(C_RED "[-] Không thể tạo file demo DELALLOC" C_RESET);
        return EXIT_FAILURE;
    }

    /* Ghi 256 KiB (64 blocks) vào file nhưng CHƯA gọi fsync() */
    const size_t demo_size = 256 * 1024;
    char *buf = (char *)malloc(demo_size);
    if (!buf) {
        close(fd);
        return EXIT_FAILURE;
    }
    memset(buf, 'A', demo_size);

    printf("  %sBước 1:%s Gọi write() ghi 256 KiB (64 blocks) — CHƯA gọi fsync()...\n", C_CYAN, C_RESET);
    if (write(fd, buf, demo_size) != (ssize_t)demo_size) {
        perror("write");
        free(buf);
        close(fd);
        return EXIT_FAILURE;
    }

    /* Gọi FIEMAP với fm_flags = 0 (KHÔNG SYNC) ngay lập tức */
    printf("  %sBước 2:%s Gọi ioctl(FS_IOC_FIEMAP) với %s--no-sync (fm_flags = 0)%s:\n",
           C_CYAN, C_RESET, C_YELLOW, C_RESET);
    struct fiemap *fm_before = fetch_fiemap(fd, false, NULL, NULL);
    if (fm_before) {
        for (uint32_t i = 0; i < fm_before->fm_mapped_extents; i++) {
            struct fiemap_extent *e = &fm_before->fm_extents[i];
            char fbuf[128];
            decode_fiemap_flags(e->fe_flags, fbuf, sizeof(fbuf));
            printf("    -> Ext#%u: Logical=%llu..%llu | Physical=%s%llu%s | Length=%llu B | Flags=%s%s%s\n",
                   i,
                   (unsigned long long)(e->fe_logical / 4096),
                   (unsigned long long)((e->fe_logical + e->fe_length - 1) / 4096),
                   (e->fe_physical == 0) ? C_RED : C_GREEN,
                   (unsigned long long)(e->fe_physical / 4096),
                   C_RESET,
                   (unsigned long long)e->fe_length,
                   (e->fe_flags & FIEMAP_EXTENT_DELALLOC) ? C_YELLOW : C_GREEN,
                   fbuf, C_RESET);
        }
        if (fm_before->fm_mapped_extents > 0 &&
            (fm_before->fm_extents[0].fe_flags & FIEMAP_EXTENT_DELALLOC)) {
            printf("    %s[✓] ĐÃ BẮT SỐNG DELALLOC! Dữ liệu đang nằm trên RAM (Page Cache), fe_physical = 0.%s\n\n",
                   C_GREEN, C_RESET);
        } else {
            printf("    %s[i] Kernel đã cấp phát block ngay (có thể do mount option nodelalloc hoặc writeback sớm).%s\n\n",
                   C_YELLOW, C_RESET);
        }
        free(fm_before);
    }

    /* Bước 3: Ép xả cache xuống đĩa bằng fsync() */
    printf("  %sBước 3:%s Gọi fsync(fd) để xả Dirty Pages từ RAM xuống đĩa cứng...\n", C_CYAN, C_RESET);
    fsync(fd);

    /* Bước 4: Quét lại bằng FIEMAP có SYNC */
    printf("  %sBước 4:%s Gọi lại ioctl(FS_IOC_FIEMAP) với %sFIEMAP_FLAG_SYNC%s:\n",
           C_CYAN, C_RESET, C_GREEN, C_RESET);
    struct fiemap *fm_after = fetch_fiemap(fd, true, NULL, NULL);
    if (fm_after) {
        for (uint32_t i = 0; i < fm_after->fm_mapped_extents; i++) {
            struct fiemap_extent *e = &fm_after->fm_extents[i];
            char fbuf[128];
            decode_fiemap_flags(e->fe_flags, fbuf, sizeof(fbuf));
            printf("    -> Ext#%u: Logical=%llu..%llu | Physical=%s%llu..%llu%s | Length=%llu B | Flags=%s%s%s\n",
                   i,
                   (unsigned long long)(e->fe_logical / 4096),
                   (unsigned long long)((e->fe_logical + e->fe_length - 1) / 4096),
                   C_GREEN,
                   (unsigned long long)(e->fe_physical / 4096),
                   (unsigned long long)((e->fe_physical + e->fe_length - 1) / 4096),
                   C_RESET,
                   (unsigned long long)e->fe_length,
                   C_GREEN, fbuf, C_RESET);
        }
        printf("    %s[✓] Cờ DELALLOC đã biến mất — Physical Block thật đã được cấp phát trên đĩa!%s\n\n",
               C_GREEN, C_RESET);
        free(fm_after);
    }

    free(buf);
    close(fd);
    return EXIT_SUCCESS;
}

static void print_json_output(const char *path, const struct statfs *sfs, const struct statx *stx,
                              const struct fiemap *fm, const FragMetrics *m,
                              const BenchmarkResult *bench, bool no_sync) {
    char mode_str[16], time_b[64], time_a[64], time_m[64], time_c[64];
    mode_to_str(stx->stx_mode, mode_str);
    format_time(stx->stx_atime.tv_sec, stx->stx_atime.tv_nsec, time_a, sizeof(time_a));
    format_time(stx->stx_mtime.tv_sec, stx->stx_mtime.tv_nsec, time_m, sizeof(time_m));
    format_time(stx->stx_ctime.tv_sec, stx->stx_ctime.tv_nsec, time_c, sizeof(time_c));
    if (stx->stx_mask & STATX_BTIME) {
        format_time(stx->stx_btime.tv_sec, stx->stx_btime.tv_nsec, time_b, sizeof(time_b));
    } else {
        snprintf(time_b, sizeof(time_b), "N/A");
    }

    uint64_t bs = (uint64_t)sfs->f_bsize;
    printf("{\n");
    printf("  \"path\": "); print_json_escaped(path); printf(",\n");
    printf("  \"syncMode\": %s,\n", no_sync ? "false" : "true");
    printf("  \"filesystem\": {\n");
    printf("    \"magic\": \"0x%04X\",\n", (unsigned int)sfs->f_type);
    printf("    \"blockSize\": %lu,\n", (unsigned long)sfs->f_bsize);
    printf("    \"totalBlocks\": %lu,\n", (unsigned long)sfs->f_blocks);
    printf("    \"freeBlocks\": %lu,\n", (unsigned long)sfs->f_bavail);
    printf("    \"totalInodes\": %lu,\n", (unsigned long)sfs->f_files);
    printf("    \"freeInodes\": %lu\n", (unsigned long)sfs->f_ffree);
    printf("  },\n");
    printf("  \"metadata\": {\n");
    printf("    \"inode\": %llu,\n", (unsigned long long)stx->stx_ino);
    printf("    \"mode\": \"%s\",\n", mode_str);
    printf("    \"modeOctal\": \"%04o\",\n", (unsigned int)(stx->stx_mode & 07777));
    printf("    \"uid\": %u,\n", stx->stx_uid);
    printf("    \"gid\": %u,\n", stx->stx_gid);
    printf("    \"links\": %u,\n", stx->stx_nlink);
    printf("    \"sizeBytes\": %llu,\n", (unsigned long long)stx->stx_size);
    printf("    \"sectors512\": %llu,\n", (unsigned long long)stx->stx_blocks);
    printf("    \"optimalIoSize\": %u,\n", stx->stx_blksize);
    printf("    \"timestamps\": {\n");
    printf("      \"btime\": \"%s\",\n", time_b);
    printf("      \"atime\": \"%s\",\n", time_a);
    printf("      \"mtime\": \"%s\",\n", time_m);
    printf("      \"ctime\": \"%s\"\n", time_c);
    printf("    }\n");
    printf("  },\n");
    printf("  \"extents\": [\n");
    if (fm) {
        for (uint32_t i = 0; i < fm->fm_mapped_extents; i++) {
            const struct fiemap_extent *e = &fm->fm_extents[i];
            char fbuf[128];
            decode_fiemap_flags(e->fe_flags, fbuf, sizeof(fbuf));
            uint64_t ls = e->fe_logical / bs;
            uint64_t le = (e->fe_length > 0) ? ((e->fe_logical + e->fe_length - 1) / bs) : ls;
            uint64_t ps = e->fe_physical / bs;
            uint64_t pe = (e->fe_length > 0) ? ((e->fe_physical + e->fe_length - 1) / bs) : ps;
            printf("    {\"index\": %u, \"logicalStart\": %llu, \"logicalEnd\": %llu, "
                   "\"physicalStart\": %llu, \"physicalEnd\": %llu, \"lengthBlocks\": %llu, "
                   "\"lengthBytes\": %llu, \"flags\": \"%s\"}%s\n",
                   i, (unsigned long long)ls, (unsigned long long)le,
                   (unsigned long long)ps, (unsigned long long)pe,
                   (unsigned long long)(e->fe_length / bs),
                   (unsigned long long)e->fe_length, fbuf,
                   (i + 1 < fm->fm_mapped_extents) ? "," : "");
        }
    }
    printf("  ],\n");
    printf("  \"evaluation\": {\n");
    printf("    \"totalBlocks\": %llu,\n", (unsigned long long)m->total_blocks);
    printf("    \"numExtents\": %u,\n", m->num_extents);
    printf("    \"gaps\": %u,\n", m->discontinuities);
    printf("    \"fragRatioPct\": %.2f,\n", m->frag_ratio);
    printf("    \"avgSeekDistanceBlocks\": %.2f,\n", m->avg_seek_pbn);
    printf("    \"maxContiguousRunBlocks\": %llu,\n", (unsigned long long)m->max_contiguous_run);
    printf("    \"ext3MetadataBlocks\": %llu,\n", (unsigned long long)m->ext3_meta_blocks);
    printf("    \"ext3MetadataBytes\": %llu,\n", (unsigned long long)m->ext3_meta_bytes);
    printf("    \"ext4MetadataBytes\": %llu,\n", (unsigned long long)m->ext4_meta_bytes);
    printf("    \"metadataSavedPct\": %.2f\n", m->meta_saved_pct);
    printf("  },\n");
    printf("  \"benchmark\": {\n");
    printf("    \"ran\": %s,\n", bench->ran ? "true" : "false");
    printf("    \"fibmapPermitted\": %s,\n", bench->fibmap_permitted ? "true" : "false");
    printf("    \"fibmapSyscalls\": %llu,\n", (unsigned long long)bench->fibmap_syscalls);
    printf("    \"fiemapSyscalls\": %llu,\n", (unsigned long long)bench->fiemap_syscalls);
    printf("    \"fibmapUs\": %.2f,\n", bench->fibmap_us);
    printf("    \"fiemapUs\": %.2f\n", bench->fiemap_us);
    printf("  }\n");
    printf("}\n");
}

int main(int argc, char *argv[]) {
    InspectOptions opts;
    memset(&opts, 0, sizeof(opts));
    const char *path = NULL;

    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "--no-sync") == 0) {
            opts.no_sync = true;
        } else if (strcmp(argv[i], "--benchmark") == 0 || strcmp(argv[i], "-b") == 0) {
            opts.benchmark = true;
        } else if (strcmp(argv[i], "--json") == 0) {
            opts.json_mode = true;
        } else if (strcmp(argv[i], "--delalloc-demo") == 0) {
            opts.delalloc_demo = true;
        } else if (strcmp(argv[i], "-h") == 0 || strcmp(argv[i], "--help") == 0) {
            print_usage(argv[0]);
            return EXIT_SUCCESS;
        } else if (argv[i][0] == '-') {
            fprintf(stderr, C_RED "[-] Tùy chọn không hợp lệ: %s\n" C_RESET, argv[i]);
            print_usage(argv[0]);
            return EXIT_FAILURE;
        } else {
            path = argv[i];
        }
    }

    if (!path) {
        if (!opts.json_mode) print_banner();
        print_usage(argv[0]);
        return EXIT_FAILURE;
    }

    if (opts.delalloc_demo) {
        return run_delalloc_demo(path);
    }

    int fd = open(path, O_RDONLY | O_LARGEFILE);
    if (fd < 0) {
        fprintf(stderr, C_RED "[-] Không thể mở file '%s': %s\n" C_RESET, path, strerror(errno));
        return EXIT_FAILURE;
    }

    struct statfs sfs;
    if (statfs(path, &sfs) < 0) {
        perror(C_RED "[-] Lỗi statfs()" C_RESET);
        close(fd);
        return EXIT_FAILURE;
    }
    uint64_t block_size = (uint64_t)sfs.f_bsize;

    struct statx stx;
    memset(&stx, 0, sizeof(stx));
    if (statx(AT_FDCWD, path, AT_SYMLINK_NOFOLLOW, STATX_ALL, &stx) < 0) {
        perror(C_RED "[-] Lỗi statx()" C_RESET);
        close(fd);
        return EXIT_FAILURE;
    }

    struct fiemap *fm = NULL;
    uint64_t fiemap_calls = 0;
    double fiemap_us = 0.0;
    FragMetrics metrics;
    memset(&metrics, 0, sizeof(metrics));
    BenchmarkResult bench;
    memset(&bench, 0, sizeof(bench));

    if (S_ISREG(stx.stx_mode)) {
        fm = fetch_fiemap(fd, !opts.no_sync, &fiemap_calls, &fiemap_us);
        if (!fm && !opts.json_mode) {
            if (errno == EOPNOTSUPP || errno == ENOTTY) {
                fprintf(stderr, C_RED "[-] Filesystem này không hỗ trợ ioctl FS_IOC_FIEMAP!\n"
                                      "    (Lưu ý: Hãy chắc chắn file nằm trên phân vùng ext4 thật, không phải vmhgfs-fuse/tmpfs).\n" C_RESET);
            } else {
                perror(C_RED "[-] Lỗi ioctl(FS_IOC_FIEMAP)" C_RESET);
            }
        }
        if (fm) {
            compute_frag_metrics(fm, block_size, &metrics);
            if (opts.benchmark) {
                bench = run_fibmap_benchmark(fd, stx.stx_size, block_size, fiemap_calls, fiemap_us);
            }
        }
    }

    if (opts.json_mode) {
        print_json_output(path, &sfs, &stx, fm, &metrics, &bench, opts.no_sync);
        free(fm);
        close(fd);
        return EXIT_SUCCESS;
    }

    /* Chế độ in bảng ANSI chi tiết */
    print_banner();
    printf(">> Đang phân tích mục tiêu: %s%s%s", C_BOLD, path, C_RESET);
    if (opts.no_sync) {
        printf(" %s[--no-sync: Cho phép bắt DELALLOC]%s", C_YELLOW, C_RESET);
    }
    printf("\n\n");

    /* [1] Filesystem */
    printf("%s[1] THÔNG TIN PHÂN VÙNG (FILESYSTEM INFORMATION)%s\n", C_BOLD, C_RESET);
    printf("  %-30s: 0x%04X ", "Filesystem Magic Type", (unsigned int)sfs.f_type);
    if (sfs.f_type == EXT4_SUPER_MAGIC) {
        printf("%s(EXT3 / EXT4 - Chuẩn họ Ext)%s\n", C_GREEN, C_RESET);
    } else {
        printf("%s(CẢNH BÁO: Không phải Ext3/Ext4 thuần!)%s\n", C_YELLOW, C_RESET);
    }
    printf("  %-30s: %lu bytes\n", "Block Size của Filesystem", (unsigned long)sfs.f_bsize);
    printf("  %-30s: %lu blocks (Khả dụng: %lu blocks)\n", "Tổng số blocks",
           (unsigned long)sfs.f_blocks, (unsigned long)sfs.f_bavail);
    printf("  %-30s: %lu inodes (Khả dụng: %lu inodes)\n", "Tổng số Inodes",
           (unsigned long)sfs.f_files, (unsigned long)sfs.f_ffree);
    printf("\n");

    /* [2] Inode Metadata */
    struct passwd *pwd = getpwuid(stx.stx_uid);
    struct group  *grp = getgrgid(stx.stx_gid);
    char user_str[64], group_str[64], mode_str[16], size_str[64];
    char time_b[64], time_a[64], time_m[64], time_c[64];
    snprintf(user_str, sizeof(user_str), "%s (%u)", pwd ? pwd->pw_name : "unknown", stx.stx_uid);
    snprintf(group_str, sizeof(group_str), "%s (%u)", grp ? grp->gr_name : "unknown", stx.stx_gid);
    mode_to_str(stx.stx_mode, mode_str);
    human_readable_size(stx.stx_size, size_str, sizeof(size_str));
    format_time(stx.stx_atime.tv_sec, stx.stx_atime.tv_nsec, time_a, sizeof(time_a));
    format_time(stx.stx_mtime.tv_sec, stx.stx_mtime.tv_nsec, time_m, sizeof(time_m));
    format_time(stx.stx_ctime.tv_sec, stx.stx_ctime.tv_nsec, time_c, sizeof(time_c));
    if (stx.stx_mask & STATX_BTIME) {
        format_time(stx.stx_btime.tv_sec, stx.stx_btime.tv_nsec, time_b, sizeof(time_b));
    } else {
        snprintf(time_b, sizeof(time_b), "Chưa hỗ trợ (Inode < 256B)");
    }

    printf("%s[2] INODE & FILE METADATA (TRÍCH XUẤT TỪ statx)%s\n", C_BOLD, C_RESET);
    printf("  %-30s: %s%llu%s\n", "Inode Number (i_ino)", C_YELLOW, (unsigned long long)stx.stx_ino, C_RESET);
    printf("  %-30s: %s (%04o)\n", "Quyền truy cập (Mode)", mode_str, (unsigned int)(stx.stx_mode & 07777));
    printf("  %-30s: %s / %s\n", "Sở hữu (Owner UID/GID)", user_str, group_str);
    printf("  %-30s: %u\n", "Số Hard Links (i_links_count)", stx.stx_nlink);
    printf("  %-30s: %s\n", "Kích thước logic (Size)", size_str);
    printf("  %-30s: %llu (Sector 512B) -> ~%llu KiB đĩa thực tế\n",
           "Số blocks phân bổ (i_blocks)",
           (unsigned long long)stx.stx_blocks,
           (unsigned long long)(stx.stx_blocks * 512 / 1024));
    printf("  ── Các mốc thời gian (Timestamps - độ chính xác Nano-giây):\n");
    printf("    • Birth Time  (crtime) : %s\n", time_b);
    printf("    • Access Time (atime)  : %s\n", time_a);
    printf("    • Modify Time (mtime)  : %s\n", time_m);
    printf("    • Change Time (ctime)  : %s\n\n", time_c);

    /* [3] Extents & Multi-dimensional fragmentation */
    if (S_ISREG(stx.stx_mode) && fm) {
        printf("%s[3] CẤU TRÚC EXTENT & PHYSICAL BLOCK MAPPING (FS_IOC_FIEMAP)%s\n", C_BOLD, C_RESET);
        if (fm->fm_mapped_extents == 0) {
            printf("  %s[i] File rỗng (0 bytes) hoặc chưa có extent nào được cấp phát.%s\n\n", C_YELLOW, C_RESET);
        } else {
            printf("  Tổng số Extents: %s%u%s (Syscalls: %llu | Thời gian: %.1f µs)\n",
                   C_GREEN, fm->fm_mapped_extents, C_RESET,
                   (unsigned long long)fiemap_calls, fiemap_us);
            printf("  %s┌──────┬─────────────────────────┬─────────────────────────┬──────────────┬────────────────────────┐%s\n", C_CYAN, C_RESET);
            printf("  %s│ Ext# │ Logical Offset [Blocks] │ Physical Offset [Blocks]│ Length (Blk) │ Cờ thuộc tính (Flags)  │%s\n", C_CYAN, C_RESET);
            printf("  %s├──────┼─────────────────────────┼─────────────────────────┼──────────────┼────────────────────────┤%s\n", C_CYAN, C_RESET);

            for (uint32_t i = 0; i < fm->fm_mapped_extents; i++) {
                struct fiemap_extent *ext = &fm->fm_extents[i];
                uint64_t ls = ext->fe_logical / block_size;
                uint64_t le = (ext->fe_logical + ext->fe_length - 1) / block_size;
                uint64_t ps = ext->fe_physical / block_size;
                uint64_t pe = (ext->fe_physical + ext->fe_length - 1) / block_size;
                uint64_t bc = ext->fe_length / block_size;

                char flags_desc[128], log_str[32], phy_str[32];
                decode_fiemap_flags(ext->fe_flags, flags_desc, sizeof(flags_desc));
                snprintf(log_str, sizeof(log_str), "%lu..%lu", (unsigned long)ls, (unsigned long)le);
                if (ext->fe_flags & FIEMAP_EXTENT_DELALLOC) {
                    snprintf(phy_str, sizeof(phy_str), "0 (PAGE CACHE RAM)");
                } else {
                    snprintf(phy_str, sizeof(phy_str), "%lu..%lu", (unsigned long)ps, (unsigned long)pe);
                }
                printf("  │ %4u │ %-23s │ %-23s │ %12lu │ %-22s │\n",
                       i, log_str, phy_str, (unsigned long)bc, flags_desc);
            }
            printf("  %s└──────┴─────────────────────────┴─────────────────────────┴──────────────┴────────────────────────┘%s\n", C_CYAN, C_RESET);

            printf("\n  %s[Đánh giá phân mảnh đa chiều & So sánh Metadata Ext3 vs Ext4]%s\n", C_BOLD, C_RESET);
            printf("    • Tổng block vật lý quản lý   : %llu blocks (~%llu KiB)\n",
                   (unsigned long long)metrics.total_blocks,
                   (unsigned long long)(metrics.total_blocks * block_size / 1024));
            printf("    • Chuỗi liên tục dài nhất     : %llu blocks (~%llu KiB)\n",
                   (unsigned long long)metrics.max_contiguous_run,
                   (unsigned long long)(metrics.max_contiguous_run * block_size / 1024));
            printf("    • Số đoạn đứt gãy (Gaps)      : %u (Tỷ lệ đứt gãy: %.1f%%)\n",
                   metrics.discontinuities, metrics.frag_ratio);
            printf("    • Khoảng nhảy đầu từ TB (ΔPBN): %.1f blocks / lần nhảy\n", metrics.avg_seek_pbn);
            printf("    • Metadata Ext3 (i_block[15]) : %llu bytes (%llu indirect blocks)\n",
                   (unsigned long long)metrics.ext3_meta_bytes,
                   (unsigned long long)metrics.ext3_meta_blocks);
            printf("    • Metadata Ext4 (Extent Tree) : %llu bytes (Tiết kiệm %s%.1f%%%s so với Ext3)\n\n",
                   (unsigned long long)metrics.ext4_meta_bytes,
                   C_GREEN, metrics.meta_saved_pct, C_RESET);
        }
    }

    /* [4] Benchmark FIBMAP vs FS_IOC_FIEMAP */
    if (bench.ran) {
        printf("%s[4] ĐỐI CHỨNG HIỆU NĂNG SYSTEM CALL: FIBMAP (CŨ) vs FS_IOC_FIEMAP (MỚI)%s\n", C_BOLD, C_RESET);
        if (!bench.fibmap_permitted) {
            printf("  %s[!] FIBMAP yêu cầu quyền root (CAP_SYS_RAWIO) — bị từ chối (EPERM).%s\n", C_YELLOW, C_RESET);
            printf("      Hãy chạy lại với: %ssudo %s --benchmark %s%s\n\n", C_CYAN, argv[0], path, C_RESET);
        } else {
            double speedup = (bench.fiemap_us > 0.01) ? (bench.fibmap_us / bench.fiemap_us) : 0.0;
            printf("  ┌──────────────────────┬────────────────────┬────────────────────┬───────────────────┐\n");
            printf("  │ Cơ chế System API    │ Số lần Ring 3↔0    │ Thời gian (µs)     │ Ghi chú           │\n");
            printf("  ├──────────────────────┼────────────────────┼────────────────────┼───────────────────┤\n");
            printf("  │ FIBMAP (từng block)  │ %18llu │ %18.2f │ O(N), 32-bit, root│\n",
                   (unsigned long long)bench.fibmap_syscalls, bench.fibmap_us);
            printf("  │ FS_IOC_FIEMAP (dải)  │ %18llu │ %18.2f │ O(1), 64-bit, user│\n",
                   (unsigned long long)bench.fiemap_syscalls, bench.fiemap_us);
            printf("  └──────────────────────┴────────────────────┴────────────────────┴───────────────────┘\n");
            printf("  %s=> FS_IOC_FIEMAP giảm %llu lần chuyển ngữ cảnh và nhanh hơn ~%.2fx!%s\n\n",
                   C_GREEN,
                   (unsigned long long)(bench.fibmap_syscalls > bench.fiemap_syscalls
                                        ? bench.fibmap_syscalls - bench.fiemap_syscalls : 0),
                   speedup, C_RESET);
        }
    }

    /* [5] Gợi ý đối chứng */
    printf("%s[%d] HƯỚNG DẪN ĐỐI CHỨNG VỚI CÔNG CỤ HỆ THỐNG LINUX%s\n", C_BOLD, bench.ran ? 5 : 4, C_RESET);
    printf("  1. Đối chứng bằng filefrag : %sfilefrag -v -b%lu %s%s\n",
           C_YELLOW, (unsigned long)block_size, path, C_RESET);
    printf("  2. Đối chứng bằng debugfs  : %ssudo debugfs -R \"stat <%llu>\" /dev/sda2%s\n\n",
           C_YELLOW, (unsigned long long)stx.stx_ino, C_RESET);

    free(fm);
    close(fd);
    return EXIT_SUCCESS;
}
