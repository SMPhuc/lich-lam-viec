# Lịch sử phát hành (Release Notes)

## Phiên bản v1.3 (Đồng hồ Android) / Web v33 — 18/12/2026

### Tính năng & Cải tiến mới
- **Bản Đồng hồ Android (`490px × 580px`)**:
  - **Thiết kế vừa vùng an toàn 4 góc bo cong**: Căn giữa thanh điều khiển tháng, loại bỏ nút thừa để cả lưới lịch tháng và dòng trạng thái nằm trọn trong 1 khung màn hình.
  - **Chạm 2 lần thông minh**: Nút `Hôm nay` chỉ chọn đúng ngày hôm nay trên lưới lịch; chạm lần 1 vào ngày khác để di chuyển khung chọn, chạm lần 2 để mở trang chi tiết ngày.
  - **Dòng xem nhanh ngay dưới lịch**: Hiển thị tóm tắt ca làm, vị trí và khung giờ gặp nhau của ngày đang chọn.
  - **Chạm để đồng bộ lại**: Chạm trực tiếp vào dòng `☁️ Đã đồng bộ (... kỳ lịch)` để kéo lại dữ liệu từ Firebase.
  - **Gom nhóm `Làm KHÁC CA`**: Hiển thị theo từng khung giờ kèm nhãn số giờ trùng.
  - **Bấm giữ để sao chép SĐT**: Bấm giữ (~0.5 giây) vào thẻ đồng nghiệp để copy số điện thoại (không tự gọi điện).
  - **Vuốt quay về Lịch & Chống thoát nhầm**: Vuốt từ trái sang phải trong trang Chi tiết để về Lịch tháng; ở màn hình Lịch tháng cần vuốt/bấm Back 2 lần trong 2 giây mới thoát app (`"Vuốt/bấm lại lần nữa để thoát"`).
  - **Cập nhật OTA + Offline**: Tự động nhận giao diện mới qua GitHub Pages và lưu cache Service Worker để xem khi mất mạng.
- **Khung giờ ca tối mới**:
  - `17h–00h`, `18h–01h`, `20h–02h`, `22h–04h`, `0h–6h`.
- **Màu sắc tương phản cao**:
  - Ca sáng (**Vàng**), Ca trưa/chiều (**Xanh dương**), Ca tối/đêm (**Hồng đậm**), Nghỉ tuần (**Xám**) giúp phân biệt rõ ràng, không bị lẫn màu.
- **Web (Điện thoại & Máy tính)**:
  - Đồng bộ thời gian thực qua **Firebase Firestore** (không cần Token/Gist ID).
  - Đổi ca với đồng nghiệp cụ thể qua popup, lưu **Lịch sử đổi ca** và hỗ trợ **Hoàn tác** theo thứ tự từ mới nhất.
  - Tự động tính **💑 Giờ gặp nhau** dựa trên lịch cố định (`T2–T6: 08h–17h`, `T2/T4` đánh cầu đến `19h–20h`, cuối tuần nghỉ).

### Cài đặt / Truy cập
- **Web (Điện thoại & Máy tính)**: https://smphuc.github.io/lich-lam-viec/
- **Tải APK Đồng hồ Android (`v1.3`)**: https://smphuc.github.io/lich-lam-viec/LichLamViec-Watch.apk
