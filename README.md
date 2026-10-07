# ViClickStance Dashboard

Web app quản lý quy trình xây dựng dataset ViClickStance, dựng bằng Next.js App Router, TypeScript, Tailwind CSS và Supabase.

Ứng dụng hỗ trợ các giai đoạn chính:

- PM giao batch, theo dõi nhân sự và tiến độ.
- Role 1 thu thập raw article, ảnh, crawl log và handoff batch con.
- Role 2 xử lý snapshot/raw, kiểm tra chất lượng và tạo processed sample.
- Role 3 gán nhãn theo assignment.
- QC/final theo dõi conflict, quyết định cuối và xuất dataset.
- Kho dữ liệu hiển thị cấu trúc Drive/Supabase/file/field ở chế độ chỉ xem.

## Chạy local

```bash
npm install
npm run dev
```

Mở `http://localhost:18912/`.

## Biến môi trường

Copy `.env.example` thành `.env.local`, sau đó điền Supabase, Google Drive OAuth và DeepSeek nếu cần.

Không commit `.env.local`, service role key, Google refresh token hoặc API key lên Git.

### Quyền ghi Google Drive

- Thư mục trong My Drive phải dùng OAuth của tài khoản Google có quyền ghi. Service account chỉ dùng với thư mục thuộc Shared Drive; quyền đọc hoặc `canAddChildren` trên My Drive không cấp dung lượng cho service account.
- Khi có cấu hình OAuth, ứng dụng luôn dùng OAuth. Token hết hạn, bị thu hồi hoặc cấu hình OAuth thiếu sẽ chặn đồng bộ và yêu cầu PM kiểm tra, không âm thầm chuyển sang service account.
- OAuth app External ở trạng thái Testing có refresh token hết hạn sau 7 ngày khi dùng scope Drive. Kiểm tra trạng thái trong Google Cloud Console → Google Auth Platform → Audience; cân nhắc publishing phù hợp trước khi cấp lại quyền. Không có cam kết token tồn tại vĩnh viễn: người dùng vẫn có thể thu hồi quyền.
- Sau khi khôi phục OAuth, cập nhật môi trường local/production một cách bảo mật và deploy lại; kiểm tra kết nối trước khi phục hồi các job bị ảnh hưởng. Không đưa token vào log, script hay Git.
- Nộp Role 2 kiểm tra quyền ghi thư mục gốc trước khi xuất. Nếu Drive bị chặn, dữ liệu đã xử lý vẫn giữ nguyên; chỉ chuyển sang READY_FOR_ANNOTATION sau khi xuất thành công.

## Kiểm tra trước khi deploy

```bash
npm run typecheck
npm run build
```

## Vận hành hàng retry Drive

- Cron `/api/system/cron/retry-drive` chạy mỗi 10 phút. Role 3 chỉ ghi submission và xếp job; không chạy worker chung trong request nộp bài có giới hạn 60 giây.
- Worker kiểm tra kết nối Drive trước khi nhận job. Lỗi OAuth hoặc khóa manifest không tiêu lượt retry của nội dung raw.
- Lỗi service account không có storage quota cũng được phân loại là lỗi xác thực/cấu hình, không tiêu lượt retry. Worker không nhận job khi preflight bị chặn; phân công batch dùng cùng chính sách yêu cầu PM kết nối lại.
- Worker nhận từng job, dừng nhận việc khi còn dưới 120 giây trong ngân sách request; phần chưa nhận nằm nguyên trong hàng chờ. Manifest phân công được chạy sau worker, dùng cùng ngân sách thời gian.
- Job RUNNING quá 15 phút và job FAILED hết lượt vì OAuth/khóa manifest được phục hồi tối đa 3 chu kỳ. Raw đã SUCCESS chỉ cần đối soát job COMPLETED, không tải lại. Sau 3 chu kỳ vẫn kẹt, job chuyển FAILED để PM kiểm tra.
- PM có thể gọi `POST /api/system/retry-jobs` với `{ "recoverOnly": true, "limit": 20, "jobIds": ["UUID cần phục hồi"] }` để phục hồi đúng phạm vi. API yêu cầu phiên PM; không ghi token vào file hay log.
- Audit phân biệt “thiếu thật” với “chưa xác minh được”. Cả hai đều chặn bàn giao cho đến khi xử lý, nhưng lỗi kết nối không chứng minh file đã mất.

## Deploy production

Production hiện dùng Vercel. Khi repo GitHub được liên kết với Vercel, mỗi lần push nhánh production/main có thể tự build và deploy theo cấu hình Vercel.
