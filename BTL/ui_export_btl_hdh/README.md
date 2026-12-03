# UI Reference Kit — Standby Layout 4 + Setup Layout 2 (Light / Dark / Neon)

Gói giao diện tham chiếu độc lập (100% HTML/CSS/JS thuần, không phụ thuộc backend hay Windows), trích xuất trực tiếp từ thiết kế **Standby Giao diện 4 (Siêu thoáng)** + **Setup Giao diện 2 (Bố cục 2:8 Sidebar + Content)** kèm đủ **3 chế độ màu: Sáng (Light) / Tối (Dark) / Neon (Cyberpunk)**.

Mục tiêu: Mang sang workspace **BTL Hệ Điều Hành (Ubuntu)** để tái sử dụng ngôn ngữ thiết kế, hoặc gửi trực tiếp cho AI Agent bên đó áp dụng vào giao diện dự án (Web UI / Electron / Tauri / Flask / FastAPI / Qt WebEngine...).

---

## 1. Cấu trúc thư mục

```text
ui_export_btl_hdh/
├── README.md        # Tài liệu thiết kế + Bảng màu 3 theme + Prompt mẫu cho Agent
├── preview.sh       # Script mở xem trước nhanh trên Ubuntu (Python http.server)
└── demo/
    ├── index.html   # Bản xem trước chạy độc lập (Standby 4 + Setup 2 + 3 theme)
    ├── style.css    # Toàn bộ CSS tinh gọn cho Standby 4 + Setup 2 + Light/Dark/Neon
    └── app.js       # Canvas hạt tỏa tròn, Pill Morph 3 bước, chuyển tab & đổi 3 theme
```

---

## 2. Cách xem trước trên Ubuntu

```bash
cd ui_export_btl_hdh
chmod +x preview.sh
./preview.sh
```

Hoặc mở trực tiếp không cần script:

```bash
python3 -m http.server 8080 --directory demo
# Sau đó mở trình duyệt tại: http://localhost:8080
```

> Phím tắt nhanh trong bản demo:
> - Nhấn **1**: Demo nút hành động chính (Primary CTA)
> - Nhấn **2**: Mở cửa sổ **Setup Layout 2**
> - Nhấn **Esc**: Đóng cửa sổ Setup
> - Nút **Sáng / Tối / Neon** góc trên-trái: Đổi 3 theme tức thì (lưu trong `localStorage`)

---

## 3. Đặc tả 2 màn hình cốt lõi

### A. Standby Layout 4 (Hero tối giản siêu thoáng)
- **Nền canvas hạt tỏa tròn (`#standby-layout4-particles`):**
  - 14 vòng đồng tâm các vạch ngắn (`roundRect`) xoay theo góc hướng tâm, tự đổi bảng màu theo `data-theme` (`light` / `dark` / `neon`).
  - Vẽ tĩnh 1 lần khi load / đổi theme / resize → **0% CPU khi đứng yên**.
- **Góc trên-trái & trên-phải (Floating Docks):** Nút pill nhỏ gọn đổi theme (`Sáng / Tối / Neon`), nút phát lại hiệu ứng nạp (`Replay Morph`), nút mở nhanh Cài đặt.
- **Khối trung tâm (Vertical Flex Center):**
  1. **Thanh trạng thái viên thuốc (Morph Pill, cao cố định `46px`):** Chạy tuần tự các bước khởi tạo (kiểu Dynamic Island `slide` dọc hoặc `flip` 3D), khi xong tự thu gọn (`is-morphed`) thành dòng trạng thái gọn.
  2. **Tiêu đề Hero:** Font `Be Vietnam Pro` / `Inter`, `clamp(30px, 4.4vw, 54px)`, `font-weight: 700`, `letter-spacing: -0.025em`.
  3. **Cặp nút viên thuốc (Pill CTAs):** `border-radius: 999px`, nút chính nổi bật + nút phụ dạng kính mờ (`backdrop-filter: blur(8px)`).
  4. **Dòng trạng thái nhanh phía dưới:** Hiển thị 3–4 thông số hệ thống gọn gàng trên 1 hàng ngang.

### B. Setup Layout 2 (Bố cục 2:8 — Sidebar trái + Nội dung phải)
- **Khung cửa sổ nổi (`width: min(1020px, 94vw)`, `height: min(680px, 86dvh)`):**
  - **Header:** Tiêu đề + mô tả ngắn bên trái; nút hành động chính + nút đóng `×` bên phải.
  - **Body Grid (`grid-template-columns: minmax(215px, 22%) minmax(0, 78%)`):**
    - **Sidebar trái:** Chia theo nhóm (`setup-nav-group-title`), các mục tab bo góc `8px` có icon SVG + trạng thái `.active` nổi bật.
    - **Content phải (`overflow-y: auto; scrollbar-gutter: stable`):** Header của pane hiện tại, hộp trạng thái tổng quan (`companion-box`, viền trái `3px`), các thẻ cài đặt phẳng (`dialog-card`), danh sách dòng kẻ mảnh (`setup-28-row`), thanh chọn phân đoạn (`segmented control`), công tắc gạt kiểu iOS (`ios-switch`, khi bật sẽ làm nổi bật cả card cha bằng `:has(.ios-switch input:checked)`), và thanh trượt (`range`).
  - **Footer:** Thanh hành động cố định dưới đáy (`Đóng` / `Bắt đầu`).
  - **Responsive:** Tự chuyển sidebar thành thanh ngang trên màn hình `< 780px`.

---

## 4. Bảng Token màu cho 3 Theme (`data-theme="light" | "dark" | "neon"`)

| Thành phần | `light` (Sáng sạch) | `dark` (Tối dịu mắt) | `neon` (Cyberpunk Neon) |
| :--- | :--- | :--- | :--- |
| **Nền Standby 4** | `#ffffff` | `#06090e` | `radial-gradient(circle, #1b0735 0%, #070012 100%)` |
| **Chữ Hero chính** | `#111827` | `#f8fafc` | `#ffffff` |
| **Chữ phụ / mô tả** | `#475569` / `#64748b` | `#94a3b8` / `#a1a1aa` | `#cbd5e1` |
| **Nút CTA chính** | Nền `#111827`, chữ `#ffffff` | Nền `#f8fafc`, chữ `#090d16` | Gradient `#00ff88 → #00c896`, chữ `#05140c`, glow xanh |
| **Nút CTA phụ** | Nền `#f1f5f9`, viền `#e2e8f0` | Nền `rgba(15,23,42,0.72)`, viền `#94a3b852` | Nền `rgba(255,0,127,0.16)`, viền `#ff007f`, chữ `#ff66b2` |
| **Cửa sổ Setup 2** | Nền `#ffffff`, viền `#e2e8f0` | Nền `#18181b`, viền `rgba(255,255,255,0.12)` | Nền `#120624`, viền `rgba(0,255,204,0.48)`, glow cyan/pink |
| **Sidebar Setup 2** | Nền `#f6f7f9`, active `#ffffff` | Nền `#141417`, active `rgba(255,255,255,0.12)` | Nền `#0d031b`, active `rgba(0,255,204,0.16)` chữ `#00ffcc` |
| **Card bật Switch** | Nền `#eff6ff`, viền `#2563eb` | Nền `rgba(30,64,175,0.22)`, viền `#38bdf8` | Nền `rgba(0,255,204,0.10)`, viền `#00ffcc` |
| **Hạt tỏa tròn** | Xanh `#2563eb` → Tím `#6366f1` → Hồng `#be185d` | Xanh `#60a5fa` → `#818cf8` → `#c084fc` | Cyan `#00f2fe` → Tím `#a855f7` → Hồng `#f43f5e` |

- **Typography:** `Be Vietnam Pro`, `Inter` (nội dung & tiêu đề sạch), `Chakra Petch` / `JetBrains Mono` (số liệu kỹ thuật).
- **Chống nháy theme khi F5:** Đọc `localStorage` và gán `document.documentElement.setAttribute('data-theme', ...)` bằng `<script>` inline ngay trong `<head>` trước khi nạp CSS.

---

## 5. Prompt mẫu gửi cho Agent ở workspace BTL Hệ Điều Hành

Bạn có thể copy đoạn dưới đây gửi trực tiếp cho Agent bên workspace mới:

> Hãy đọc thư mục `ui_export_btl_hdh/` (đặc biệt là `README.md` và bản mẫu chạy được trong `demo/index.html`, `demo/style.css`, `demo/app.js`).
> Áp dụng đúng ngôn ngữ thiết kế của **Standby Layout 4** (màn hình chờ/chào mừng tối giản với nền canvas hạt tỏa tròn + thanh pill trạng thái morph + tiêu đề hero + cặp nút viên thuốc) và **Setup Layout 2** (cửa sổ cấu hình/điều khiển bố cục 2:8 có sidebar bên trái và vùng nội dung thẻ phẳng bên phải) cho dự án BTL Hệ Điều Hành hiện tại trên Ubuntu.
> Yêu cầu bắt buộc:
> 1. Giữ đầy đủ 3 chế độ giao diện **Sáng (`light`) / Tối (`dark`) / Neon (`neon`)** chuyển qua thuộc tính `data-theme` và lưu vào `localStorage`.
> 2. Tái sử dụng đúng bảng màu, bo góc, kiểu chữ `Be Vietnam Pro` / `Inter`, hiệu ứng `ios-switch`, `segmented control`, và canvas hạt tỏa tròn không tốn CPU.
> 3. Thay toàn bộ nội dung demo bằng các chức năng thực tế của BTL Hệ Điều Hành trong workspace này.
