CC = gcc
CFLAGS = -Wall -Wextra -O2 -std=gnu11
TARGET = ext4_inspect
RAW_TARGET = raw_ext_parser
SRC = ext4_inspect.c
RAW_SRC = raw_ext_parser.c
TEST_DIR ?= $(HOME)/ext4_test_suite

all: $(TARGET) $(RAW_TARGET)

$(TARGET): $(SRC)
	$(CC) $(CFLAGS) -o $(TARGET) $(SRC)

$(RAW_TARGET): $(RAW_SRC)
	$(CC) $(CFLAGS) -o $(RAW_TARGET) $(RAW_SRC)

clean:
	rm -f $(TARGET) $(RAW_TARGET)

test: $(TARGET)
	@chmod +x ./create_test_cases.sh
	@./create_test_cases.sh
	@./$(TARGET) $(TEST_DIR)/case1_contiguous.dat

test-all: $(TARGET)
	@chmod +x ./create_test_cases.sh
	@./create_test_cases.sh
	@echo "\n=== [TEST 1] CONTIGUOUS FILE ==="
	@./$(TARGET) $(TEST_DIR)/case1_contiguous.dat
	@echo "\n=== [TEST 2] SPARSE FILE (HOLES) ==="
	@./$(TARGET) $(TEST_DIR)/case2_sparse.dat
	@echo "\n=== [TEST 3] PREALLOCATED FILE (UNWRITTEN) ==="
	@./$(TARGET) $(TEST_DIR)/case3_preallocated.dat
	@echo "\n=== [TEST 4] FRAGMENTED FILE ==="
	@./$(TARGET) $(TEST_DIR)/case4_fragmented.dat

test-benchmark: $(TARGET)
	@echo "\n=== [HƯỚNG 1] BENCHMARK FIBMAP (CŨ) vs FS_IOC_FIEMAP (MỚI) ==="
	@mkdir -p $(TEST_DIR)
	@install -m 755 $(TARGET) $(TEST_DIR)/$(TARGET)
	@sudo $(TEST_DIR)/$(TARGET) --benchmark $(TEST_DIR)/case1_contiguous.dat

setup-caps: $(TARGET)
	@mkdir -p $(TEST_DIR)
	@install -m 755 $(TARGET) $(TEST_DIR)/$(TARGET)
	@sudo setcap cap_sys_rawio+ep $(TEST_DIR)/$(TARGET)
	@echo "[✓] Đã cấp cap_sys_rawio cho $(TEST_DIR)/$(TARGET) — chạy FIBMAP trên Web không cần sudo!"

test-delalloc: $(TARGET)
	@echo "\n=== [HƯỚNG 1] BẮT SỐNG TRẠNG THÁI DELALLOC (RAM PAGE CACHE -> DISK) ==="
	@./$(TARGET) --delalloc-demo $(TEST_DIR)/case_delalloc_live.dat

test-raw: $(RAW_TARGET)
	@chmod +x ./create_disk_images.sh
	@./create_disk_images.sh

setup: all test-all test-raw setup-caps test-delalloc
	@echo "[✓] Hoàn tất 100% cài đặt & tạo dữ liệu kiểm thử tại $(TEST_DIR)!"
	@echo "[*] Bước tiếp theo: chạy 'python3 ../run.py' (hoặc 'python3 web/run.py') để mở Web Visualizer."

run-case1: $(TARGET)
	@./$(TARGET) $(TEST_DIR)/case1_contiguous.dat

run-case2: $(TARGET)
	@./$(TARGET) $(TEST_DIR)/case2_sparse.dat

run-case3: $(TARGET)
	@./$(TARGET) $(TEST_DIR)/case3_preallocated.dat

run-case4: $(TARGET)
	@./$(TARGET) $(TEST_DIR)/case4_fragmented.dat

.PHONY: all clean test test-all test-benchmark setup-caps test-delalloc test-raw setup run-case1 run-case2 run-case3 run-case4
