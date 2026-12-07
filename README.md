# Lịch Làm Việc Cá Nhân (DOE ROSTER)

Công cụ web tĩnh phân tích file lịch làm việc (`DOE ROSTER`) định dạng `.csv` hoặc `.xlsx`/`.xls`, hiển thị trực quan theo dạng lịch tháng với **Lý Ngọc Thông** làm trọng tâm và liệt kê chi tiết đồng nghiệp làm cùng ca / khác ca theo từng ngày.

## Tính năng chính
- **Hiển thị dạng Lịch tháng**: Xem nhanh ca làm, vị trí (`ALL`, `HT`, `NT`...) và số người làm cùng ca trong từng ngày.
- **Trọng tâm Lý Ngọc Thông**: Tự động ghim **Lý Ngọc Thông** làm nhân vật chính (có thể đổi sang nhân viên khác nếu cần).
- **Xem làm chung với ai**: Bấm vào bất kỳ ngày nào để xem:
  - Nhóm **Làm CÙNG CA** (ưu tiên trên cùng, kèm vị trí và SĐT).
  - Nhóm **Làm KHÁC CA** (gom nhóm theo từng khung giờ).
  - Nhóm **Nghỉ tuần (NT)**.
  - Tìm kiếm nhanh theo tên/SĐT hoặc lọc theo vị trí (`ALL`, `HT`, `HD`, `QR`, `QRF`, `MAIL`...).
- **Tải lên & Lưu trữ lâu dài**:
  - Kéo thả hoặc chọn file `.csv`, `.xlsx`, `.xls` (hoặc dán trực tiếp nội dung CSV).
  - Tự động lưu trên trình duyệt (`localStorage`), tự gộp nhiều kỳ lịch trong cùng tháng (VD: kỳ 1–15 và 16–31).
  - Hỗ trợ **Xuất / Nhập file sao lưu `.json`** để đồng bộ giữa điện thoại và máy tính.

## Cách đưa lên GitHub Pages
1. Tạo repository mới trên GitHub (VD: `lich-lam-viec`).
2. Đẩy toàn bộ các file (`index.html`, `styles.css`, `app.js`, `parser.js`, `sample-data.js`, `README.md`) lên nhánh `main`.
3. Vào **Settings** → **Pages** → **Build and deployment**:
   - Source: **Deploy from a branch**
   - Branch: **main** / **`/ (root)`** → **Save**.
4. Đợi khoảng 1 phút rồi truy cập link GitHub Pages của bạn để dùng online.
