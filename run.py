#!/usr/bin/env python3
# ==============================================================================
# RUN.PY - 1-CLICK LAUNCHER & LIVE KERNEL BRIDGE CHO VS CODE, UBUNTU & WINDOWS
# - Tự động mở Web Visualizer
# - Cung cấp endpoint /api/run?case=... gọi trực tiếp ext4_inspect / raw_ext_parser trên Ubuntu
# - Có endpoint /shutdown để tắt sạch tiến trình từ giao diện Web
# ==============================================================================

import os
import sys
import re
import json
import platform
import subprocess
import webbrowser
import http.server
import socketserver
import threading
import time
from urllib.parse import urlparse, parse_qs

CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
if os.path.exists(os.path.join(CURRENT_DIR, "index.html")):
    WEB_DIR = CURRENT_DIR
    BTL_DIR = os.path.dirname(CURRENT_DIR)
elif os.path.exists(os.path.join(CURRENT_DIR, "BTL", "web", "index.html")):
    WEB_DIR = os.path.join(CURRENT_DIR, "BTL", "web")
    BTL_DIR = os.path.join(CURRENT_DIR, "BTL")
else:
    WEB_DIR = os.path.join(os.path.expanduser("~"), "Desktop", "HDH", "BTL", "web")
    BTL_DIR = os.path.join(os.path.expanduser("~"), "Desktop", "HDH", "BTL")

TEST_DIR = os.path.expanduser("~/ext4_test_suite")
ANSI_ESCAPE = re.compile(r"\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])")
LIVE_CASE_LOCK = threading.Lock()


def find_available_port(start_port=8080):
    import socket
    port = start_port
    while port < start_port + 20:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            if s.connect_ex(("localhost", port)) != 0:
                return port
        port += 1
    return start_port


PORT = find_available_port(8080)


def _exec_cmd(args):
    proc = subprocess.run(args, capture_output=True, text=True, timeout=10)
    raw_out = (proc.stdout or "") + (("\n" + proc.stderr) if proc.stderr else "")
    clean_out = ANSI_ESCAPE.sub("", raw_out)
    return proc.returncode, clean_out.splitlines()


def parse_live_telemetry(lines, case_id, fs_mode):
    """Extract live inode, sizes, extents/runs, and PBNs from C CLI output."""
    tel = {
        "inode": None,
        "sizeBytes": None,
        "sizeHuman": None,
        "sectors512": None,
        "diskSizeHuman": None,
        "extents": [],
        "gaps": None,
    }
    block_size = 4096

    for line in lines:
        if tel["inode"] is None:
            m = (
                re.search(r"Inode Number \(i_ino\)\s*:\s*(\d+)", line)
                or re.search(r"Metadata Inode #(\d+):", line)
                or re.search(r"->\s*Inode #(\d+)", line)
            )
            if m:
                tel["inode"] = int(m.group(1))

        m_size = re.search(r"Kích thước logic \(Size\)\s*:\s*(.+?)\s*\((\d+)\s*bytes\)", line)
        if m_size:
            tel["sizeHuman"] = m_size.group(1).strip()
            tel["sizeBytes"] = int(m_size.group(2))
        else:
            m_raw_sz = re.search(r"Size=(\d+)\s*bytes", line)
            if m_raw_sz:
                sz = int(m_raw_sz.group(1))
                tel["sizeBytes"] = sz
                tel["sizeHuman"] = f"{sz / (1024 * 1024):.2f} MiB" if sz >= 1024 * 1024 else f"{sz / 1024:.2f} KiB"

        m_blk = re.search(r"Số blocks phân bổ \(i_blocks\):\s*(\d+)\s*\(Sector 512B\)\s*->\s*~?(.+)$", line)
        if m_blk:
            tel["sectors512"] = int(m_blk.group(1))
            tel["diskSizeHuman"] = m_blk.group(2).strip()

        m_del = re.search(
            r"->\s*Ext#(\d+):\s*Logical=(\d+)\.\.(\d+)\s*\|\s*Physical=(\d+)(?:\.\.(\d+))?\s*\|\s*Length=(\d+)\s*B\s*\|\s*Flags=(.+)$",
            line,
        )
        if m_del:
            l_start = int(m_del.group(2))
            l_end = int(m_del.group(3))
            p_start = int(m_del.group(4))
            p_end = int(m_del.group(5)) if m_del.group(5) is not None else p_start
            length_bytes = int(m_del.group(6))
            flags = [f for f in m_del.group(7).strip().split() if f]
            is_delalloc = ("DELALLOC" in flags) or (p_start == 0)
            tel["extents"].append({
                "index": len(tel["extents"]),
                "logicalStart": l_start,
                "logicalEnd": l_end,
                "physicalStart": 0 if is_delalloc else p_start,
                "physicalEnd": 0 if is_delalloc else p_end,
                "lengthBlocks": max(1, l_end - l_start + 1),
                "lengthBytes": length_bytes,
                "flags": flags,
                "status": "DELALLOC" if is_delalloc else "WRITTEN",
                "isLast": ("LAST" in flags) and not is_delalloc,
            })
            continue

        m_tbl = re.search(
            r"^\s*│\s*(\d+)\s*│\s*(\d+)\.\.(\d+)\s*│\s*(\d+)\.\.(\d+)\s*│\s*(\d+)\s*│\s*([^│]+?)\s*│",
            line,
        )
        if m_tbl:
            idx = int(m_tbl.group(1))
            l_start = int(m_tbl.group(2))
            l_end = int(m_tbl.group(3))
            p_start = int(m_tbl.group(4))
            p_end = int(m_tbl.group(5))
            l_blks = int(m_tbl.group(6))
            flags = [f for f in m_tbl.group(7).strip().split() if f] or ["WRITTEN"]
            status = "UNWRITTEN" if "UNWRITTEN" in flags else ("DELALLOC" if "DELALLOC" in flags else "WRITTEN")
            if case_id == "case5" and fs_mode == "ext3" and idx == 0 and tel["extents"]:
                tel["extents"] = []
                tel["gaps"] = None
            tel["extents"].append({
                "index": idx,
                "logicalStart": l_start,
                "logicalEnd": l_end,
                "physicalStart": p_start,
                "physicalEnd": p_end,
                "lengthBlocks": l_blks,
                "lengthBytes": l_blks * block_size,
                "flags": flags,
                "status": status,
                "isLast": "LAST" in flags,
            })
            continue

        m_gaps = re.search(r"Số đoạn đứt gãy \(Gaps\)\s*:\s*(\d+)", line)
        if m_gaps:
            tel["gaps"] = int(m_gaps.group(1))

    if tel["extents"] and tel["gaps"] is None and not (case_id == "case6" and fs_mode == "ext4"):
        gaps = 0
        for i in range(1, len(tel["extents"])):
            prev_e = tel["extents"][i - 1]
            curr_e = tel["extents"][i]
            if curr_e["logicalStart"] > prev_e["logicalEnd"] + 1 or curr_e["physicalStart"] != prev_e["physicalEnd"] + 1:
                gaps += 1
        tel["gaps"] = gaps

    return tel


def run_live_case(case_id, fs_mode="ext4"):
    if platform.system() != "Linux":
        return {
            "ok": False,
            "live": False,
            "error": "Đang mở trên Windows — tự động dùng dữ liệu thực nghiệm đã lưu (Fallback)."
        }

    fs_mode = "ext3" if fs_mode == "ext3" else "ext4"
    ext4_bin_caps = os.path.join(TEST_DIR, "ext4_inspect")
    ext4_bin_local = os.path.join(BTL_DIR, "ext4_inspect")
    ext4_bin = ext4_bin_caps if os.path.exists(ext4_bin_caps) else ext4_bin_local
    raw_bin = os.path.join(BTL_DIR, "raw_ext_parser")
    ext3_img = os.path.join(TEST_DIR, "images", "ext3.img")
    ext4_img = os.path.join(TEST_DIR, "images", "ext4.img")

    if fs_mode == "ext3":
        if case_id == "case3":
            return {
                "ok": False,
                "live": False,
                "error": "Ext3 không hỗ trợ fallocate UNWRITTEN (EOPNOTSUPP) — hiển thị phân tích chuẩn kernel."
            }
        if case_id == "case6":
            return {
                "ok": False,
                "live": False,
                "error": "Ext3 vẫn dùng RAM Page Cache nhưng chốt PBN ngay lúc write() (không có DELALLOC) — hiển thị phân tích đối chứng."
            }
        if case_id == "case5":
            if not os.path.exists(ext4_bin):
                return {"ok": False, "live": False, "error": f"Chưa tìm thấy file thực thi: {ext4_bin}. Hãy chạy 'make' trong thư mục BTL."}
            try:
                rc, lines = _exec_cmd([ext4_bin, "--benchmark", os.path.join(TEST_DIR, "case1_contiguous.dat")])
                header = [
                    "[CHẾ ĐỘ EXT3] Lưu ý Kernel: Linux vẫn hỗ trợ FS_IOC_FIEMAP trên Ext3 (generic_block_fiemap).",
                    "Bên dưới là benchmark thực tế FIBMAP vs FIEMAP; ở tầng đĩa, Ext3 tốn 4096B indirect block (vs 12B Ext4):"
                ]
                extra_lines = []
                if os.path.exists(raw_bin) and os.path.exists(ext3_img):
                    rc_raw, raw_lines = _exec_cmd([raw_bin, ext3_img, "--file", "case1_contiguous.dat"])
                    if rc_raw != 0:
                        rc_raw, raw_lines = _exec_cmd([raw_bin, ext3_img, "--file", "test_5mb.dat"])
                    if rc_raw == 0:
                        extra_lines = ["", "=== ĐỐI CHỨNG METADATA TRÊN ẢNH ĐĨA EXT3.IMG ==="] + raw_lines
                full_lines = header + [""] + lines + extra_lines
                return {
                    "ok": True,
                    "live": True,
                    "returncode": rc,
                    "command": f"{ext4_bin} --benchmark ~/ext4_test_suite/case1_contiguous.dat  # + raw ext3.img",
                    "lines": full_lines,
                    "telemetry": parse_live_telemetry(full_lines, case_id, fs_mode)
                }
            except Exception as exc:
                return {"ok": False, "live": False, "error": str(exc)}

        ext3_file_map = {
            "case1": "case1_contiguous.dat",
            "case2": "case2_sparse.dat",
            "case4": "case4_fragmented.dat",
            "case7": "test_5mb.dat",
        }
        if case_id not in ext3_file_map:
            return {"ok": False, "live": False, "error": f"Case không hợp lệ: {case_id}"}
        if not os.path.exists(raw_bin):
            return {"ok": False, "live": False, "error": f"Chưa tìm thấy {raw_bin}. Hãy chạy 'make' trong BTL."}
        if not os.path.exists(ext3_img):
            return {"ok": False, "live": False, "error": "Chưa có ~/ext4_test_suite/images/ext3.img — hãy chạy 'make test-raw' trong BTL."}
        target_name = ext3_file_map[case_id]
        args = [raw_bin, ext3_img, "--file", target_name]
        display_cmd = f"./raw_ext_parser ~/ext4_test_suite/images/ext3.img --file {target_name}"
        try:
            rc, lines = _exec_cmd(args)
            if rc != 0 and target_name != "test_5mb.dat":
                return {
                    "ok": False,
                    "live": False,
                    "error": f"Ảnh ext3.img hiện tại chưa có '{target_name}'. Hãy chạy 'cd ~/Desktop/HDH/BTL && make test-raw' để tạo ảnh 48 MiB đầy đủ Case 1, 2, 4!"
                }
            return {
                "ok": True,
                "live": True,
                "returncode": rc,
                "command": display_cmd,
                "lines": lines,
                "telemetry": parse_live_telemetry(lines, case_id, fs_mode)
            }
        except Exception as exc:
            return {"ok": False, "live": False, "error": str(exc)}

    cmd_map = {
        "case1": ([ext4_bin, os.path.join(TEST_DIR, "case1_contiguous.dat")], "./ext4_inspect ~/ext4_test_suite/case1_contiguous.dat"),
        "case2": ([ext4_bin, os.path.join(TEST_DIR, "case2_sparse.dat")], "./ext4_inspect ~/ext4_test_suite/case2_sparse.dat"),
        "case3": ([ext4_bin, os.path.join(TEST_DIR, "case3_preallocated.dat")], "./ext4_inspect ~/ext4_test_suite/case3_preallocated.dat"),
        "case4": ([ext4_bin, os.path.join(TEST_DIR, "case4_fragmented.dat")], "./ext4_inspect ~/ext4_test_suite/case4_fragmented.dat"),
        "case5": ([ext4_bin, "--benchmark", os.path.join(TEST_DIR, "case1_contiguous.dat")], f"{ext4_bin} --benchmark ~/ext4_test_suite/case1_contiguous.dat"),
        "case6": ([ext4_bin, "--delalloc-demo", os.path.join(TEST_DIR, "case_delalloc_live.dat")], "./ext4_inspect --delalloc-demo ~/ext4_test_suite/case_delalloc_live.dat"),
        "case7": ([raw_bin, ext4_img, "--file", "test_5mb.dat"], "./raw_ext_parser ~/ext4_test_suite/images/ext4.img --file test_5mb.dat"),
    }

    if case_id not in cmd_map:
        return {"ok": False, "live": False, "error": f"Case không hợp lệ: {case_id}"}

    args, display_cmd = cmd_map[case_id]
    if not os.path.exists(args[0]):
        return {"ok": False, "live": False, "error": f"Chưa tìm thấy file thực thi: {args[0]}. Hãy chạy 'make' trong thư mục BTL."}

    try:
        if case_id == "case6":
            with LIVE_CASE_LOCK:
                rc, lines = _exec_cmd(args)
        else:
            rc, lines = _exec_cmd(args)
        return {
            "ok": True,
            "live": True,
            "returncode": rc,
            "command": display_cmd,
            "lines": lines,
            "telemetry": parse_live_telemetry(lines, case_id, fs_mode)
        }
    except Exception as exc:
        return {"ok": False, "live": False, "error": str(exc)}


class CustomHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=WEB_DIR, **kwargs)

    def log_message(self, format, *args):
        pass

    def send_json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urlparse(self.path)

        if parsed.path == "/shutdown":
            self.send_json({"status": "stopped"})
            print("\n[+] Đã nhận tín hiệu tắt từ Web. Đang tắt tiến trình Python và giải phóng cổng...")
            threading.Thread(target=lambda: (time.sleep(0.4), os._exit(0)), daemon=True).start()
            return

        if parsed.path == "/api/run":
            qs = parse_qs(parsed.query)
            case_id = qs.get("case", ["case1"])[0]
            fs_mode = qs.get("fs", ["ext4"])[0]
            self.send_json(run_live_case(case_id, fs_mode))
            return

        super().do_GET()


def launch_browser():
    time.sleep(0.8)
    url = f"http://localhost:{PORT}/index.html"
    print(f"\n[+] Đang tự động mở trình duyệt: {url}")
    try:
        webbrowser.open(url)
    except Exception as e:
        print(f"[!] Không thể mở trình duyệt tự động ({e}), vui lòng mở thủ công.")


if __name__ == "__main__":
    print("=" * 66)
    print("       KHỞI CHẠY EXT4 KERNEL INTERNALS & DATA FLOW VISUALIZER")
    print(f"       Thư mục Web : {WEB_DIR}")
    print(f"       Địa chỉ     : http://localhost:{PORT}")
    print("=" * 66)

    threading.Thread(target=launch_browser, daemon=True).start()

    socketserver.ThreadingTCPServer.allow_reuse_address = True
    socketserver.ThreadingTCPServer.daemon_threads = True
    try:
        with socketserver.ThreadingTCPServer(("", PORT), CustomHandler) as httpd:
            print(f"[*] Server HTTP đa luồng đã sẵn sàng tại http://localhost:{PORT}")
            print("[*] Khi xong việc, bạn có thể bấm nút [⏹ Dừng Server] trên web hoặc bấm Ctrl+C tại đây.")
            httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n[*] Đã dừng Server an toàn. Tạm biệt!")
        sys.exit(0)
