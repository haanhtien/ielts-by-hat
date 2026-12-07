# Hướng dẫn đưa IELTS by HAT lên mạng miễn phí 24/7 (Vercel + Supabase)

Tổng thời gian thiết lập: **~5–10 phút**, chi phí **0 đồng/tháng**, có sẵn **HTTPS** (học sinh thu âm Speaking bằng micro mượt mà từ nhà) và hỗ trợ upload file MP3/PDF lớn tới **50MB** (vượt qua giới hạn 4.5MB của Vercel nhờ cơ chế Signed Upload trực tiếp lên Supabase Storage).

---

## Bước 1: Tạo Database & Kho lưu file miễn phí trên Supabase (2 phút)
1. Truy cập https://supabase.com → đăng nhập bằng tài khoản GitHub/Google → bấm **New Project**.
2. Đặt tên dự án (VD: `ielts-by-hat`), chọn Region gần Việt Nam nhất (**Singapore**), đặt mật khẩu DB bất kỳ → bấm **Create new project** (chờ ~1 phút).
3. Ở menu bên trái, vào **SQL Editor** → bấm **New query**.
4. Copy toàn bộ nội dung trong file `supabase/schema.sql` dán vào rồi bấm **Run** (thấy thông báo `Success` là xong!).
5. Lấy 2 khóa kết nối: vào **Project Settings** (hình bánh răng góc dưới trái) → **API**:
   - Copy **Project URL** (dạng `https://xxxx.supabase.co`) → đây là `SUPABASE_URL`.
   - Copy **`service_role` secret** (bấm *Reveal* rồi copy — **tuyệt đối không chia sẻ cho học sinh**) → đây là `SUPABASE_SERVICE_ROLE_KEY`.

---

## Bước 2: Đẩy mã nguồn lên GitHub (2 phút)
1. Tạo 1 repository **Private** mới trên https://github.com (VD: `ielts-by-hat`).
2. Mở PowerShell trong thư mục `C:\Users\PC\.gemini\antigravity\scratch\ielts-master-app` và chạy:
   ```powershell
   git init
   git add .
   git commit -m "Deploy IELTS by HAT to Vercel + Supabase"
   git branch -M main
   git remote add origin https://github.com/<TEN_GITHUB_CUA_BAN>/ielts-by-hat.git
   git push -u origin main
   ```

---

## Bước 3: Deploy lên Vercel (2 phút)
1. Truy cập https://vercel.com → đăng nhập bằng GitHub → bấm **Add New... → Project**.
2. Chọn repository `ielts-by-hat` vừa đẩy → bấm **Import**.
3. Giữ nguyên cấu hình mặc định (Vercel tự đọc `vercel.json`!).
4. Mở mục **Environment Variables** và thêm 4 biến sau:
   - `SUPABASE_URL` = *(Project URL vừa copy ở Bước 1)*
   - `SUPABASE_SERVICE_ROLE_KEY` = *(khóa `service_role` vừa copy ở Bước 1)*
   - `AUTH_SECRET` = *(gõ 1 chuỗi ngẫu nhiên dài ~30 ký tự, VD: `hat-ielts-secret-2026-x9k2p8m4q7`)*
   - `TEACHER_INVITE_CODE` = *(mã mời tạo tài khoản giáo viên, VD: `HAT2026`)*
5. Bấm **Deploy** và chờ ~1 phút!

---

## Bước 4: Kiểm tra & Dùng thật
1. Khi Vercel báo xong, mở đường link của bạn (VD: `https://ielts-by-hat.vercel.app`).
2. Kiểm tra nhanh backend bằng cách mở `https://<link-cua-ban>.vercel.app/api/health` — nếu thấy `"storageMode": "supabase"` là kết nối thành công 100%!
3. Đăng nhập tài khoản giáo viên mặc định:
   - **Email:** `teacher@ieltsbyhat.com`
   - **Password:** `teacher123`
4. Vào ngay tab **Accounts & Settings** → đổi mật khẩu giáo viên của bạn và gửi đường link cho 5–6 học sinh tự bấm **Register (Student)** để vào học!
