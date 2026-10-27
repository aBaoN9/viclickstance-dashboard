# Seed tài khoản Supabase cho ViClickStance

File này dùng khi cần tạo nhanh 1 tài khoản quản lý và toàn bộ tài khoản nhân sự dự án.

## Tài khoản được tạo

- Quản lý: `PM01` (`pm01@vcs.vn`)
- Thu thập: `C01`–`C04` (`c01@vcs.vn`–`c04@vcs.vn`)
- Xử lý: `P01`–`P04` (`p01@vcs.vn`–`p04@vcs.vn`)
- Gán nhãn: `A01`–`A07` (`a01@vcs.vn`–`a07@vcs.vn`)

`A08`–`A12` là tài khoản hỗ trợ Role 3. Tạo riêng bằng
`node scripts/add-annotation-support-accounts.mjs --env <duong-dan-env-local> --apply`;
script chỉ tạo tài khoản chưa tồn tại và lưu mật khẩu riêng trong
`supabase/annotation-support-accounts.local.json` (đã gitignore).
Không chạy lại seed tổng vì nó cập nhật mật khẩu tài khoản hiện hữu.

## Cách chạy

1. Mở terminal tại thư mục app Next.js.
2. Kiểm tra `.env.local` có đủ:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
3. Chạy:

```bash
node scripts/seed-supabase-users.mjs
```

4. Sau khi chạy xong, tài khoản/mật khẩu nằm trong file local:

```text
supabase/seeded-auth-accounts.local.json
```

File này đã được đưa vào `.gitignore`; không đưa lên GitHub/Vercel.

## Nếu chạy trong Supabase Dashboard

Script này dùng Supabase Admin API nên không dán trực tiếp vào SQL Editor. Nếu muốn seed bảng nhân sự bằng SQL, dùng file:

```text
supabase/migrations/003_viclickstance_project_personnel.sql
```

Nhưng tài khoản đăng nhập trong `auth.users` vẫn nên tạo bằng script Admin API ở trên.
