# ViClickStance — Lộ trình giao batch 12 tháng

> Tài liệu điều hành nội bộ. Cập nhật: 09/09/2026 (Asia/Ho_Chi_Minh).
>
> Khi cần xem lại, hỏi: **“Đọc lộ trình giao batch ViClickStance”** hoặc mở file này.

## 1. Mục tiêu khóa theo guide

- Khoảng thời gian bài viết: **01/08/2025–31/07/2026**.
- Raw collection target: **11.000–12.000 raw**.
- Dataset cuối: khoảng **8.000 mẫu đa phương thức hợp lệ**.
- Dataset cuối dùng **10 nguồn đang hoạt động** và đủ **10 project category**.
- Mục tiêu mỗi category: khoảng **800 mẫu final**; khoảng chấp nhận **720–880**.
- Mỗi nguồn cần phủ nhiều tháng, ít nhất 6 category và không để một category chiếm quá 25% dữ liệu của nguồn.
- Số lượng được giao không được dùng thay cho số raw đã lưu hoặc số mẫu final thực tế.

## 2. Nguồn dùng cho các batch mới

| Source ID | Nguồn |
|---|---|
| SRC01 | VnExpress |
| SRC02 | Tuổi Trẻ Online |
| SRC03 | Thanh Niên |
| SRC04 | Dân Trí |
| SRC05 | VietNamNet |
| SRC07 | Soha |
| SRC09 | Kenh14 |
| SRC10 | Nhân Dân |
| SRC11 | Người Đưa Tin |
| SRC12 | Báo Lao Động |

### Quyết định nguồn đã khóa

- `SRC06/SRC08` là nguồn lịch sử đã được thay bằng `SRC11/SRC12`.
- Không xóa hoặc đổi ID dữ liệu cũ của `SRC06/SRC08`; giữ nguyên để truy vết.
- Không tính dữ liệu lịch sử `SRC06/SRC08` vào quota 10 nguồn final nếu bộ nguồn final đã chốt theo danh sách trên.
- Không tự ý thêm nguồn thứ 11 hoặc thay nguồn khác nếu chưa có phê duyệt.
- `SRC12` có cơ chế xử lý cookie `D1N`; trước mỗi batch vẫn thử ít nhất 3 URL thuộc các category khác nhau.

## 3. Baseline ngày 09/09/2026

| Tháng dữ liệu | Target | Nguồn | Category | Raw đã lưu | Raw hợp lệ | Processed VALID |
|---|---:|---:|---:|---:|---:|---:|
| 08/2025 (batch chính) | 1.500 | 10 nguồn cũ | 10 | 864 | 747 | 452 |
| 09/2025 | 1.000 | 10 nguồn cũ | 10 | 728 | 728 | 576 |
| 10/2025 | 900 | 10 nguồn mới | 7 | 745 | 745 | 405 |
| 11/2025 | 900 | 10 nguồn mới | 7 | 333 | 333 | 182 |

Batch thử 90 raw tháng 08/2025 được giữ riêng trong lịch sử, không dùng để đánh giá batch tháng 08 đã hoàn thành.

### Độ phủ category hiện tại

| Category | Raw hợp lệ | Ưu tiên |
|---|---:|---|
| WORLD | 141 | Rất cao |
| TECH_SCIENCE | 142 | Rất cao |
| SPORTS | 145 | Rất cao |
| EDUCATION | 299 | Bình thường |
| NEWS_SOCIETY | 304 | Bình thường |
| LAW | 305 | Bình thường |
| LIFESTYLE | 308 | Bình thường |
| ENTERTAINMENT | 310 | Bình thường |
| BUSINESS | 319 | Thấp hơn |
| HEALTH | 320 | Thấp hơn |

`WORLD`, `TECH_SCIENCE`, `SPORTS` phải xuất hiện trong **7/8 tháng còn lại**. Bảy category còn lại xuất hiện **5/8 tháng**.

## 4. Lộ trình batch thường 12/2025–07/2026

### Cấu hình chung

- Target mặc định: **900 raw/tháng**.
- Nguồn: đủ **10 nguồn** ở Mục 2.
- Category: **7 category/tháng**, xoay vòng theo bảng dưới.
- Phân bố lý thuyết: khoảng 90 raw/nguồn/tháng, 129 raw/category/tháng và 13 raw/cặp nguồn–category.
- Bảy category chia tương đối đều tương đương khoảng 14,3% dữ liệu của một nguồn, thấp hơn giới hạn 25%.

| Tháng | Category phải chọn | Category tạm không chọn |
|---|---|---|
| 12/2025 | WORLD, TECH_SCIENCE, SPORTS, NEWS_SOCIETY, EDUCATION, LAW, LIFESTYLE | BUSINESS, HEALTH, ENTERTAINMENT |
| 01/2026 | TECH_SCIENCE, SPORTS, BUSINESS, EDUCATION, HEALTH, ENTERTAINMENT, LIFESTYLE | WORLD, NEWS_SOCIETY, LAW |
| 02/2026 | WORLD, SPORTS, NEWS_SOCIETY, BUSINESS, LAW, HEALTH, ENTERTAINMENT | TECH_SCIENCE, EDUCATION, LIFESTYLE |
| 03/2026 | WORLD, TECH_SCIENCE, NEWS_SOCIETY, LAW, EDUCATION, ENTERTAINMENT, LIFESTYLE | SPORTS, BUSINESS, HEALTH |
| 04/2026 | WORLD, TECH_SCIENCE, SPORTS, BUSINESS, LAW, HEALTH, LIFESTYLE | NEWS_SOCIETY, EDUCATION, ENTERTAINMENT |
| 05/2026 | WORLD, TECH_SCIENCE, SPORTS, NEWS_SOCIETY, EDUCATION, HEALTH, ENTERTAINMENT | BUSINESS, LAW, LIFESTYLE |
| 06/2026 | WORLD, TECH_SCIENCE, SPORTS, BUSINESS, EDUCATION, ENTERTAINMENT, LIFESTYLE | NEWS_SOCIETY, LAW, HEALTH |
| 07/2026 | WORLD, TECH_SCIENCE, SPORTS, NEWS_SOCIETY, BUSINESS, LAW, HEALTH | EDUCATION, ENTERTAINMENT, LIFESTYLE |

### Số lần xuất hiện trong 8 tháng còn lại

| Category | Số tháng |
|---|---:|
| WORLD | 7 |
| TECH_SCIENCE | 7 |
| SPORTS | 7 |
| NEWS_SOCIETY | 5 |
| BUSINESS | 5 |
| LAW | 5 |
| EDUCATION | 5 |
| HEALTH | 5 |
| ENTERTAINMENT | 5 |
| LIFESTYLE | 5 |

Lịch này là baseline, không bất biến. Trước mỗi tháng, nếu số raw hợp lệ cho thấy một category lệch trên 10% so với trung bình, được đổi **một category** của tháng kế tiếp nhưng phải ghi lý do.

## 5. Batch tháng 12/2025 đã chốt

- Batch code thực tế: `VCS_BATCH_20260909_001`.
- Target: **900 raw**.
- Nguồn: `SRC01, SRC02, SRC03, SRC04, SRC05, SRC07, SRC09, SRC10, SRC11, SRC12`.
- Category: `WORLD, TECH_SCIENCE, SPORTS, NEWS_SOCIETY, EDUCATION, LAW, LIFESTYLE`.
- Deadline thực tế: **16/09/2026**.
- Hướng dẫn nhân sự: hoàn thành batch con tháng 11 đang giữ trước, sau đó mới ưu tiên tháng 12. Batch được tạo trước không có nghĩa tháng 11 đã hoàn thành.

### Hậu kiểm sau khi giao ngày 09/09/2026

- Supabase có đúng 1 project batch, đúng tháng 12/2025 và tổng collection target bằng 900.
- Có 207 collection batch con, không trùng khóa nguồn-category-thành viên và không sai range.
- Drive đã đồng bộ đủ 13/13 folder cho 3 Role 1, 4 Role 2 và 6 Role 3.
- `SRC11 × SPORTS` không được tạo vì quota chủ ý đánh dấu không được giao mặc định; SRC11 vẫn có 6 category trong batch.
- Phân bổ collection thực tế: C01 = 276, C02 = 276, C03 = 348, dù stage target hiển thị 300/người.
- Nguyên nhân lệch: phần dư của mỗi cặp nguồn-category luôn được hàm chia range dồn cho collector cuối. Đây không làm trùng ID hoặc sai tổng 900 nhưng làm lệch workload.
- Tại thời điểm hậu kiểm chưa có raw nào được lưu trong batch tháng 12.
- Cần sửa cách xoay phần dư trước khi giao batch tháng 01/2026; không tự sửa dữ liệu batch tháng 12 khi nhân sự đã bắt đầu làm.

## 6. Kế hoạch bù SRC11 và SRC12

`SRC11/SRC12` tham gia muộn nên phân bố nguồn sẽ không tự cân chỉ bằng các batch 900 raw thông thường.

| Nguồn | Raw hợp lệ hiện tại | Processed VALID |
|---|---:|---:|
| SRC11 | 84 | 58 |
| SRC12 | 36 | 33 |

### Phương án baseline

- Sau khi hoàn thành batch tháng 03/2026, kiểm tra lại raw final-eligible theo từng nguồn.
- Nếu `SRC11/SRC12` vẫn thấp hơn đường mục tiêu, tạo tối đa hai correction batch:
  - Backfill 08/2025: khoảng **320 raw**, chỉ `SRC11/SRC12`.
  - Backfill 09/2025: khoảng **320 raw**, chỉ `SRC11/SRC12`.
- Mỗi correction batch chọn ít nhất 6 category; baseline là 7 category đang thiếu nhiều nhất tại thời điểm tạo.
- Không cố định category correction từ bây giờ vì phải dựa trên số liệu thiếu thực tế.
- Tổng correction target dự kiến tối đa **640 raw**, nhưng chỉ tạo số thực sự cần để tổng raw final-eligible không vượt 12.000 quá mức cần thiết.
- Backfill giúp hai nguồn thay thế có dữ liệu ở 08–09/2025, tránh dataset final chỉ chứa chúng từ tháng 10 trở đi.

## 7. Dự báo khi hoàn tất

Nếu hoàn thành các target hiện có và 8 batch thường còn lại:

- Tổng target danh nghĩa: khoảng **11.590 raw**.
- Khoảng 500 raw target cũ thuộc `SRC06/SRC08`; raw thuộc 10 nguồn final có thể thấp hơn tổng danh nghĩa.
- Correction batch `SRC11/SRC12` bù phần thiếu nhưng phải giữ raw final-eligible trong khoảng **11.000–12.000**.
- Kết quả kỳ vọng sau làm sạch, annotation, QC và loại trùng: **8.000–8.700 mẫu final**.
- Dataset final phải có 12 tháng, 10 nguồn, 10 category và khoảng 800 mẫu/category trong khoảng 720–880.

Không được báo cáo 8.000 mẫu chỉ dựa trên target batch. Chỉ tính bản ghi đã đạt điều kiện final/QC.

## 8. Checklist trước khi bấm giao

1. Xác nhận tháng nằm trong `2025-08` đến `2026-07` và chưa có project batch chính trùng tháng; ngoại lệ chỉ dành cho correction/backfill batch có ghi chú rõ ràng.
2. Nếu vừa sửa web, xác nhận commit production và deployment ở trạng thái `Ready`.
3. Tab Vận hành không có lỗi Supabase/Drive mới; hàng retry Drive bằng 0.
4. Không giao trong lúc maintenance đang bật hoặc đang sửa dữ liệu.
5. Chọn đúng 10 source ID đang hoạt động; không chọn `SRC06/SRC08`.
6. Thử 3 URL SRC12 thuộc các category khác nhau; phải tải được headline, ngày, nội dung và ảnh.
7. Chọn category theo roadmap hoặc ghi rõ lý do điều chỉnh.
8. Đối chiếu target, tháng bắt đầu/kết thúc và deadline trước khi xác nhận.
9. Nhắc nhân sự không bỏ batch cũ đang giữ chỉ vì batch mới đã xuất hiện.

## 9. Checklist ngay sau khi giao

1. Project batch xuất hiện đúng một lần trong lịch sử giao việc.
2. Tổng target phân công Role 1 bằng target project batch; không có khoảng STT trùng hoặc bị hở.
3. Tổng target collection batch con bằng target project batch.
4. Mọi batch con có đúng `source_id`, tháng, `project_category`, `assignee_code` và range.
5. Drive có folder project batch và manifest cần thiết cho Role 1, Role 2, Role 3.
6. Kiểm tra theo từng role để xác nhận batch xuất hiện đúng quyền.
7. Lưu batch code, thời điểm giao, deadline, source list, category list và kết quả kiểm tra.
8. Sau 24 giờ, kiểm tra raw đã lưu thực tế thay vì chỉ nhìn số batch đã nhận.

## 10. Quy tắc điều chỉnh

- **Category thấp:** nếu raw hợp lệ thấp hơn trung bình trên 10%, tăng một lượt xuất hiện ở tháng kế tiếp.
- **Category cao:** nếu vượt trung bình trên 10%, tạm bỏ ở tháng kế tiếp.
- **Nguồn lỗi kỹ thuật:** tạm dừng riêng nguồn, không yêu cầu Role 2/3 xử lý lỗi nguồn và không tự đổi ID.
- **Nguồn thiếu bài:** thu thêm ở category nguồn đó có dữ liệu, nhưng vẫn giữ ít nhất 6 category và giới hạn 25%.
- **Batch cũ chưa xong:** được tạo batch kế tiếp để chuẩn bị, nhưng phải ghi thứ tự ưu tiên và không coi target là sản lượng.
- **Tỷ lệ loại tăng:** tăng target tháng sau hoặc tạo correction batch; không hạ tiêu chuẩn QC để đủ số lượng.
- **Đổi nguồn/category:** cập nhật file này và ghi ngày, lý do, người quyết định.

## 11. Nhật ký quyết định

| Ngày | Quyết định | Lý do |
|---|---|---|
| 09/09/2026 | Baseline 900 raw/tháng, 10 nguồn và 7 category xoay vòng | Giữ tổng raw trong khoảng guide và bù category thiếu |
| 09/09/2026 | WORLD, TECH_SCIENCE, SPORTS xuất hiện 7/8 tháng còn lại | Ba category hiện chỉ có khoảng 141–145 raw hợp lệ |
| 09/09/2026 | Dự kiến backfill SRC11/SRC12 sau checkpoint tháng 03/2026 | Hai nguồn thay thế tham gia muộn và đang thiếu mạnh |
| 09/09/2026 | Đã giao `VCS_BATCH_20260909_001` cho tháng 12/2025 | Hậu kiểm đúng 900 raw và Drive đủ; ghi nhận workload C03 bị lệch do cách chia phần dư |
