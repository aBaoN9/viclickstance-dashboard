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

## Deploy

Production hiện dùng Vercel. Khi repo GitHub được liên kết với Vercel, mỗi lần push nhánh production/main có thể tự build và deploy theo cấu hình Vercel.
