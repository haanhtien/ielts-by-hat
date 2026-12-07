# IELTS by HAT — Nền tảng Thi thật & Luyện tập 4 kỹ năng IELTS

Ứng dụng web đầy đủ cho Giáo viên và Học sinh IELTS, hỗ trợ đầy đủ 4 kỹ năng **Listening, Reading, Writing, Speaking** với 2 chế độ **Thi thật (Mock Exam)** và **Luyện tập (Practice)**, kèm tính năng **đọc file PDF đề thi & đáp án để tự động tạo đề**.

## Tính năng chính

1. **4 Kỹ năng & 2 Thể loại (Thi thật / Luyện tập)**
   - Mỗi kỹ năng đều có 2 mục riêng biệt: **Thi thật** và **Luyện tập**.
   - **Thi thật**: Đếm ngược thời gian chuẩn đi thi thật, bắt buộc toàn màn hình, cảnh báo và ghi nhận vi phạm nếu học sinh chuyển sang tab/cửa sổ web khác (vi phạm 3 lần tự động nộp bài), Listening chỉ phát 1 lần không tua/tạm dừng, Writing tắt kiểm tra chính tả, Speaking chỉ thu âm 1 lần/phần.
   - **Luyện tập**: Học sinh được chọn **Theo thời gian thi thật** hoặc **Không giới hạn thời gian**; thoải mái nghe lại audio, thu âm lại, xem đáp án và giải thích ngay sau khi nộp.

2. **Giao diện chuẩn thi máy CD-IELTS (Listening, Reading, Writing)**
   - Chia đôi màn hình có thanh kéo điều chỉnh kích thước.
   - Hỗ trợ **Highlight màu vàng** trực tiếp lên đoạn đọc Reading và đề Writing.
   - Cài đặt **Cỡ chữ** (Chuẩn / Lớn / Rất lớn) và **Độ tương phản màu** (Đen/Trắng, Trắng/Đen, Vàng/Đen) giống hệt phòng thi thật.
   - Thanh điều hướng câu hỏi ở dưới cùng hiển thị trạng thái đã làm / chưa làm / đánh dấu cờ xem lại.
   - Writing đếm số từ (Word Count) trực tiếp và phóng to biểu đồ Task 1.

3. **Phòng thu âm Speaking gửi Giáo viên**
   - Hỗ trợ đầy đủ Part 1, Part 2 (Cue Card + đồng hồ 1 phút chuẩn bị + giấy nháp + 2 phút nói), Part 3.
   - Hiển thị thanh đo mức âm thanh micro trực tiếp, thu âm bằng trình duyệt và tự động gửi file audio lên máy chủ để giáo viên nghe lại và chấm điểm.

4. **Cổng Giáo viên (Quản lý đề, Đáp án & Chấm bài)**
   - Mã truy cập mặc định: `teacher123` (có thể đổi trong tab Cài đặt).
   - Tạo/Sửa/Xóa đề thi và đáp án cho cả 4 kỹ năng; tải lên file audio MP3/WAV cho Listening và ảnh biểu đồ cho Writing.
   - Đáp án được ẩn hoàn toàn khỏi API học sinh trong lúc làm bài.
   - Tự động chấm điểm & quy đổi IELTS Band Score cho Listening/Reading; nghe lại file thu âm Speaking, đọc bài Writing, xem nhật ký vi phạm chuyển tab và gửi Band Score + nhận xét chi tiết cho học sinh.

## Cách chạy ứng dụng

```bash
cd C:\Users\PC\.gemini\antigravity\scratch\ielts-master-app
npm start
```

Sau đó mở trình duyệt tại: **http://localhost:3001**

> **Lưu ý khi phát triển giao diện:**
> - Chạy backend: `npm run dev:server` (cổng `3001`)
> - Chạy frontend dev: `npm run dev:client` (cổng `5173`)
> - Build lại frontend cho production (`dist/`): `npm run build`
