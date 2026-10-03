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

## Kiểm tra trước khi deploy

```bash
npm run typecheck
npm run build
```

## Vận hành hàng retry Drive

- Cron `/api/system/cron/retry-drive` chạy mỗi 10 phút. Role 3 chỉ ghi submission và xếp job; không chạy worker chung trong request nộp bài có giới hạn 60 giây.
- Worker kiểm tra kết nối Drive trước khi nhận job. Lỗi OAuth hoặc khóa manifest không tiêu lượt retry của nội dung raw.
- Worker nhận từng job, dừng nhận việc khi còn dưới 120 giây trong ngân sách request; phần chưa nhận nằm nguyên trong hàng chờ. Manifest phân công được chạy sau worker, dùng cùng ngân sách thời gian.
- Job RUNNING quá 15 phút và job FAILED hết lượt vì OAuth/khóa manifest được phục hồi tối đa 3 chu kỳ. Raw đã SUCCESS chỉ cần đối soát job COMPLETED, không tải lại. Sau 3 chu kỳ vẫn kẹt, job chuyển FAILED để PM kiểm tra.
- PM có thể gọi `POST /api/system/retry-jobs` với `{ "recoverOnly": true, "limit": 20, "jobIds": ["UUID cần phục hồi"] }` để phục hồi đúng phạm vi. API yêu cầu phiên PM; không ghi token vào file hay log.
- Audit phân biệt “thiếu thật” với “chưa xác minh được”. Cả hai đều chặn bàn giao cho đến khi xử lý, nhưng lỗi kết nối không chứng minh file đã mất.

## Deploy production

Production hiện dùng Vercel. Khi repo GitHub được liên kết với Vercel, mỗi lần push nhánh production/main có thể tự build và deploy theo cấu hình Vercel.
