# edocument — Internal Knowledge & SOP Hub (Google Apps Script MVP)

Hệ thống **Kho Quy trình, Chính sách & Tri thức Nội bộ** xây dựng bằng **Google Apps Script (GAS) thuần + Google Sheets + Google Drive**, thiết kế tối ưu chi phí (\$0/tháng) cho tổ chức ~200 nhân sự, áp dụng bảo mật **Zero-Leakage RBAC** và sẵn sàng mở rộng tích hợp **n8n + AI RAG** ở Phase 2.

## Tính năng chính
- **Tra cứu tức thì 0ms (Mobile-first):** Tìm kiếm tiếng Việt không dấu tối ưu cho nhân viên đi địa bàn trên điện thoại.
- **Bảo mật phân quyền Zero-Leakage RBAC:** Lọc quyền 100% ở phía server GAS (`Execute as: Me`), chống IDOR, ẩn hoàn toàn tên tài liệu nội bộ phòng ban với người ngoài, chặn tài khoản `INACTIVE`.
- **Quản lý phiên bản & Vòng đời tài liệu:** Tự động tăng version (`v2.1 -> v2.2`), cảnh báo đỏ khi mở nhầm link bản cũ, nút `Ngừng áp dụng (Archive)` giữ lịch sử kiểm toán, và đếm lượt mở/tải (`open_count`).
- **Quy trình Onboarding & Bảng tính Cá nhân Chỉ Đọc:** Tạo tài khoản nhân sự mới (kiểm tra trùng Email & Họ tên), tự động cấp phát Personal Google Sheet Chỉ Đọc khóa theo đúng Gmail & quyền phòng ban cho nhóm nhân sự lớn tuổi.
- **Sẵn sàng n8n & AI RAG (Phase 2):** Tích hợp `Event_Outbox` + `WebhookDispatcher.gs` và `doPost` JSON API (`EXPORT_AI_INDEXABLE_DOCS` chỉ xuất tài liệu `PUBLIC` & `contains_pii = FALSE`).

## Cấu trúc mã nguồn
- `appsscript.json` — Manifest V8 & OAuth scopes.
- `src/Config.gs` — Unified `CacheService`, `ScriptProperties`, hàm chuẩn hóa tiếng Việt.
- `src/Setup.gs` — Khởi tạo 1-click 6 tab Sheets, khóa Dropdown/Checkbox & tự động sinh bộ Google Docs thật.
- `src/AuthService.gs` — Xác thực Google SSO / Demo mode & Zero-Leakage RBAC.
- `src/DocumentService.gs` — Tra cứu, Versioning, Archive, Onboarding pin & đếm lượt mở.
- `src/UserManagementService.gs` — Tạo mới nhân sự kèm kiểm tra trùng lặp 2 lớp.
- `src/ViewSyncService.gs` — Cấp phát & đồng bộ Personal Google Sheets Chỉ Đọc + Trigger `onEdit`.
- `src/WebhookDispatcher.gs` — Event Outbox & Trigger nhắc rà soát tài liệu định kỳ.
- `src/ApiRouter.gs` — `doGet` Web App & `doPost` JSON REST API cho n8n/AI.
- `src/Index.html`, `src/Styles.html`, `src/ClientApp.html` — Giao diện Mobile-first chống XSS.

## Hướng dẫn cài đặt & kiểm thử
Xem chi tiết từng bước tại [HUONG_DAN_CAI_DAT_VA_TEST.md](./HUONG_DAN_CAI_DAT_VA_TEST.md).

## Quy trình nhánh Git
- `main`: Phiên bản ổn định dùng cho triển khai Production.
- `dev`: Nhánh phát triển các tính năng mới & tích hợp n8n/AI Phase 2.
