# ViClickStance - Ke hoach hoan thanh 14 ngay

> Lap ngay: 21/09/2026 (Asia/Ho_Chi_Minh)
>
> Han cung: 23:59 ngay 05/10/2026
>
> Pham vi: hoan tat du lieu den het thang 07/2026.

## 1. Muc tieu

- Sua triet de loi Google Drive tao trung thu muc batch truoc khi giao them thang 03-07/2026.
- Thu them toi thieu khoang 6.800 raw de dat moc 11.000 raw theo guide.
- Xu ly va gan nhan cuon chieu, khong don backlog ve cuoi ky.
- Ket thuc voi du lieu da QC va doi soat DB - Drive; khong tinh target giao viec la san luong.

## 2. Hien trang 21/09/2026

| Chi so | Hien co | Con lai |
|---|---:|---:|
| Raw | khoang 4.192 | khoang 6.800 |
| Processed VALID | khoang 3.188 | xu ly backlog va raw moi |
| Annotation submissions | khoang 6.033 | tiep tuc theo mau hop le |
| Thang chua giao | 03-07/2026 | 5 x 900 = 4.500 raw |
| Thieu trong batch den 02/2026 | - | khoang 2.898 raw |

Nhip gan day khoang 124 raw/ngay, 144 processed/ngay va 248 annotation/ngay. Muon kip han can tang cong suat khoang 3-4 lan; chi doi con so KPI tren giao dien la khong du.

## 3. Bao tri toi 21/09/2026

1. Bat maintenance, tam dung giao batch va ghi du lieu.
2. Commit code hien tai de co diem rollback.
3. Snapshot Supabase va luu map Drive ID cua batch 01/2026, 02/2026.
4. Sua luong tao batch:
   - Tao mot batch root canonical truoc.
   - Tao cac stage folder mot lan.
   - Truyen folder ID vao luong tao assignment.
   - Them single-flight/lock cho `find -> create` cung duong dan.
   - Khong cho cac worker song song tu tao cung mot folder.
5. Them hau kiem: mot root, mot folder moi stage, manifest deu nam duoi root canonical.
6. Sua 01/2026 va 02/2026: gom file dung ve root canonical, cap nhat `file_manifest`, chuyen folder trung vao `07_Archive/Drive_Repairs/2026-09-21/`; khong xoa vinh vien.
7. Test ba request dong thoi; ket qua van phai chi co mot root.
8. Typecheck, build va smoke test Role 1, Role 2, Role 3, PM/Van hanh.
9. Deploy Vercel, Audit Drive va doi soat DB - Drive.
10. Chi tat maintenance khi tat ca gate dat.

### Tai khoan QC bo sung

- Tao hai tai khoan rieng `QC_MEMBER` de chia tai hang QC Role 2 va Role 3.
- Mo quyen co gioi han cho `QC_MEMBER`: xem hang doi, PASS, Reject, gan lai, mo conflict va phan xu.
- Khong cap quyen maintenance, personnel, cau hinh Drive, giao batch hoac quan tri he thong.
- Moi quyet dinh phai luu `decided_by`, thoi gian, ly do va du lieu truoc/sau de truy vet.
- Neu muon mot thanh vien hien tai vua lam role chinh vua QC, dung permission `can_qc` rieng; khong doi role chinh cua ho sang QC vi se lam mat workspace cu.

### Regression test evidence tieng Viet

- Chuan hoa headline va evidence bang Unicode NFC truoc khi so sanh.
- Test ca chu go truc tiep, chu copy tu headline va chu o dang Unicode decomposed.
- Case bat buoc: headline `Toi muon MTV`, evidence tach bang dau cham phay va evidence la mot cum lien tuc deu phai nop duoc.
- Sau deploy, dang nhap tai khoan Annotation va nop lai case thuc te; chi dong loi khi production khong con bao sai evidence.

### Gate bat buoc

- Khong tai tao folder trung khi chay dong thoi.
- Manifest DB tro dung file/folder vat ly tren Drive.
- Cac role luu va doc du lieu binh thuong.
- Tab Van hanh khong phat sinh retry/lai loi Drive sau smoke test.
- Co rollback point va nhat ky sua chua.

## 4. KPI tang toc 22/09-04/10/2026

### Role 1

| Thanh vien | KPI/ngay |
|---|---:|
| C01 | 160 raw |
| C02 | 160 raw |
| C03 | 170 raw |
| Tong | 490 raw/ngay |

Ty le luu Drive phai tu 99,5%. URL trung, sai thang, sai nguon hoac thieu noi dung khong tinh KPI.

### Role 2

| Thanh vien | KPI/ngay |
|---|---:|
| P01 | 135 mau |
| P02 | 135 mau |
| P03 | 135 mau |
| P04 | 135 mau |
| Tong | 540 mau/ngay |

Muc tieu VALID tu 90%; REVIEW + REJECTED khong vuot 10% neu khong co loi nguon bat thuong.

### Role 3

| Thanh vien | KPI/ngay |
|---|---:|
| A02-A07 | trung binh 150 luot/nguoi |
| Tong | 900 luot/ngay |

Ty le can review khong vuot 8%. A01 chi quay lai sau khi dat bai kiem tra guide 20 mau.

### PM/QC

- Xu ly toi thieu 80 conflict/ngay trong giai doan dau.
- QC theo lo 20-50 mau, khong duyet hang loat neu chua xem evidence.
- Audit Drive luc 12:00 va 23:30 moi ngay.
- Chot bao cao ngay sau Audit Drive buoi toi.

## 5. Cong suat nhan su khuyen nghi

- Role 1: 6 nguoi x 85 raw/ngay = khoang 510/ngay.
- Role 2: 8 nguoi x 70 mau/ngay = khoang 560/ngay.
- Role 3: 10 nguoi x 90 luot/ngay = khoang 900/ngay.

Neu khong bo sung nguoi, ca lam hoac cong cu ho tro, can lui deadline hoac dieu chinh cam ket 8.000 mau final. Khong ha tieu chuan QC de bu so luong.

## 6. Lich giao batch 03-07/2026

Chi giao sau khi ban sua Drive qua test va audit production.

| Ngay du kien | Batch |
|---|---|
| 22/09 | 03/2026; audit xong moi giao 04/2026 |
| 23/09 | 05/2026 |
| 24/09 | 06/2026 |
| 25/09 | 07/2026 |

Moi thang la mot project batch rieng, target 900 raw. Moi lan chi tao mot batch, doi Drive sync, Audit Drive va kiem tra cac role roi moi tao batch tiep theo. Batch cu van la uu tien.

## 7. Moc kiem soat

| Han | Raw moi luy ke | Processed luy ke | Annotation moi luy ke |
|---|---:|---:|---:|
| 23/09 23:59 | 980 | 1.080 | 1.800 |
| 26/09 23:59 | 2.450 | 2.700 | 4.500 |
| 29/09 23:59 | 3.920 | 4.320 | 7.200 |
| 02/10 23:59 | 5.390 | 5.940 | 9.900 |
| 04/10 12:00 | 6.800 | xu ly het mau du dieu kien | hoan tat target phat sinh |
| 05/10 23:59 | audit final | audit final | dong conflict/QC |

### Go/No-Go luc 23:59 ngay 23/09

- GO neu dat it nhat 85% KPI, Drive on dinh va chat luong trong nguong.
- NO-GO neu duoi 85%, Drive con tao trung, hoac REVIEW/REJECTED/conflict tang nhanh hon kha nang QC.
- Neu NO-GO: bo sung ca/nguoi ngay 24/09, cham giao batch moi va uu tien cong doan dang nghen.

## 8. Nhip dieu hanh hang ngay

- 08:00: cong bo backlog va KPI tung nguoi.
- 12:00: checkpoint 1 va Audit Drive.
- 17:30: checkpoint 2, dieu chuyen batch neu co nguoi bi ket.
- 22:30: dung nhan viec moi neu backlog cong doan sau vuot nguong.
- 23:30: Audit Drive, dong KPI ngay va luu lich su.
- 00:00: reset KPI ngay; khong xoa lich su va tong luy ke.

## 9. Dieu kien ket thuc 05/10/2026

- Phu du lieu den het 07/2026 theo roadmap source/category.
- Tong raw dat toi thieu 11.000 hoac co bien ban giai trinh.
- Raw du dieu kien da qua Role 2 va Role 3.
- Conflict, review va retry Drive da dong hoac co ngoai le duoc phe duyet.
- Audit DB - manifest - Drive khop vat ly.
- Dataset final chi tinh mau dat final/QC, khong tinh batch target.
