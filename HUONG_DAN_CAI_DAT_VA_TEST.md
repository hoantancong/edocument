# Hướng dẫn Cài đặt, Triển khai & Kiểm thử MVP (GAS Thuần)
**Thư mục mã nguồn:** `G:\N8N\gas-knowledge-hub\`  
**Thời gian cài đặt chạy thử:** ~5 phút (**Chi phí: \$0**)

---

## Phần 1: Hướng dẫn Cài đặt & Chạy thử trên Google Sheets (5 bước)

### Bước 1: Tạo Google Sheets làm Database
1. Tạo một file Google Sheets mới (đặt tên: `DB_Kho_Quy_Trinh_Noi_Bo`).
2. **Quan trọng (Bảo mật Zero-Leakage):** Không chia sẻ file Sheet này cho nhân viên — chỉ giữ ở chế độ *Riêng tư (chỉ mình tôi)* hoặc tài khoản Service Owner.
3. Trên thanh menu chọn **Tiện ích mở rộng (Extensions) → Apps Script**.

### Bước 2: Đưa mã nguồn vào Apps Script Editor
Trong thư mục `G:\N8N\gas-knowledge-hub\src\`, tạo các file tương ứng trong Apps Script Editor (bấm dấu `+` chọn **Script** cho `.gs` và **HTML** cho `.html`):

| Tên file trong Apps Script Editor | File nguồn cần copy |
| :--- | :--- |
| `Config` *(Script)* | `src/Config.gs` |
| `Setup` *(Script)* | `src/Setup.gs` |
| `AuthService` *(Script)* | `src/AuthService.gs` |
| `DocumentService` *(Script)* | `src/DocumentService.gs` |
| `WebhookDispatcher` *(Script)* | `src/WebhookDispatcher.gs` |
| `ViewSyncService` *(Script)* | `src/ViewSyncService.gs` |
| `UserManagementService` *(Script)* | `src/UserManagementService.gs` |
| `ApiRouter` *(Script)* | `src/ApiRouter.gs` |
| `Index` *(HTML)* | `src/Index.html` |
| `Styles` *(HTML)* | `src/Styles.html` |
| `ClientApp` *(HTML)* | `src/ClientApp.html` |

*(Tùy chọn: vào **Project Settings** → tích **Show "appsscript.json" manifest file in editor** và dán nội dung `appsscript.json` vào để giới hạn OAuth scopes tối thiểu).*

### Bước 3: Khởi tạo 6 Tab Database, Khóa Dropdown & Sinh 10 Tài liệu Google Docs thật (2 click)
1. Mở file `Setup.gs`, chọn hàm **`setupDatabaseAndDemoData`** trên thanh công cụ và bấm **Run (Chạy)**.
   - Cấp quyền cho script khi Google hỏi.
   - Hệ thống tự tạo đủ **6 tab** (`Users`, `Groups`, `Documents`, `Doc_Versions`, `Activity_Search_Logs`, `Event_Outbox`), áp dụng **Dropdown khóa nhập tay (`setAllowInvalid(false)`)** cho toàn bộ các trường cố định (`role`, `status`, `group_type`, `category`, `visibility_scope`, `allowed_group_id` liên kết động từ tab `Groups`, `event_type`, `delivery_status`) và **Checkbox** cho các cột `TRUE/FALSE` (`is_onboarding`, `contains_pii`, `ai_indexable`, `is_latest`).
   - Ghi lại `API_SECRET_KEY` trong **Execution Log** (dùng để test API cho n8n/AI ở Phần 3).
2. Ngay sau đó, vẫn trong `Setup.gs`, chọn hàm **`createDemoDriveFoldersAndDocs`** và bấm **Run (Chạy)** (chạy mất ~10–15 giây).
   - Hệ thống tự động tạo thư mục gốc **`BlueDragon_KnowledgeHub_Demo_Docs`** trên Google Drive gồm 4 thư mục con (`00_CongKhai_ToanToChuc`, `01_NoiBo_DuAn_AnhNam`, `02_NoiBo_Phong_AnhDuc`, `99_Archive_BanCu`).
   - Tự động sinh **10 file Google Docs thật** có nội dung mẫu (8 bản hiệu lực + 2 bản cũ lưu trữ) và **tự điền toàn bộ `file_url`, `drive_file_id`, `drive_folder_id` thật** vào Google Sheets (hàm chống tạo trùng nếu bấm chạy lại).
   - *(Mẹo kiểm tra khóa nhập tay)*: Thử gõ chữ linh tinh (VD: `"ABC"`) vào cột `role` của tab `Users` hoặc cột `visibility_scope` của tab `Documents` → Google Sheets sẽ **từ chối nhập tay** và bắt chọn đúng từ Dropdown!

### Bước 4: Triển khai Web App (Deploy)
1. Bấm **Deploy (Triển khai) → New deployment (Tùy chọn triển khai mới)**.
2. Chọn loại: **Web app (Ứng dụng web)**.
3. Cấu hình bắt buộc:
   - **Execute as (Thực thi dưới dạng):** `Me` *(Bắt buộc để giữ Zero-Leakage)*.
   - **Who has access (Người có quyền truy cập):**
     - Khi chạy Demo/Test nộp bài bằng Gmail cá nhân: chọn `Anyone` (với `DEMO_MODE = true` trong *Project Settings → Script Properties*).
     - Khi chạy thật trên Google Workspace tổ chức: chọn `Anyone within [Tên tổ chức]` và đổi `DEMO_MODE` thành `false` trong *Script Properties* để ép dùng Google SSO.
4. Bấm **Deploy** và mở đường dẫn **Web app URL** (`https://script.google.com/macros/s/.../exec`).

### Bước 5: Thử nghiệm mô hình Bảng tính Google Sheets Cá nhân Chỉ Đọc theo từng Nhân viên
1. **Cách test nhanh với 5 nhân vật mẫu (hoặc thay bằng Gmail thật của bạn):**
   - Trong tab `Users`, 5 nhân vật chính (Mai, Nam, Hà, Đức, Lan) đã được tích sẵn `need_sheet_view = TRUE`. *(Để test quyền khóa Gmail thật: bạn chỉ cần sửa cột `email` của 1 dòng — ví dụ dòng Chị Mai hoặc Anh Đức — thành 1 địa chỉ Gmail phụ thật của bạn).*
2. Trong file `ViewSyncService.gs`, chạy hàm **`provisionAndSyncAllPersonalSheets()`** (1 click):
   - Hệ thống tự động tạo thư mục **`98_Personal_Employee_Sheets`** trên Google Drive và sinh **1 file Google Sheets riêng cho từng nhân viên** có `need_sheet_view = TRUE`.
   - Với **Gmail thật**, hệ thống tự khóa `PRIVATE` và **chỉ cấp quyền VIEWER (chỉ đọc, không sửa/xóa)** cho đúng Gmail đó.
   - Link từng file tự động ghi vào cột `personal_sheet_url` trong tab `Users` và in ra **Execution Log**.
3. **Kiểm chứng phân quyền Zero-Leakage giữa 2 file Google Sheets cá nhân:**
   - Mở file của **Chị Mai** (`GRP_PRJ_NAM`): thấy **12 tài liệu** (10 `🌐 Toàn tổ chức` + 2 `🔒 Nội bộ: Dự án Bảo vệ Trẻ em A`), **tuyệt đối không thấy** tài liệu phòng Anh Đức!
   - Mở file của **Anh Đức** (`GRP_DEPT_DUC`): thấy **12 tài liệu** (10 `🌐 Toàn tổ chức` + 2 `🔒 Nội bộ: Phòng Kiểm soát & Pháp chế`), **tuyệt đối không thấy** tài liệu Dự án A!
4. **Bật tự động đồng bộ ngay khi Admin sửa tay trên DB Sheet:**
   - Chạy 1 lần hàm **`installDbAutoSyncTrigger()`** trong `ViewSyncService.gs`. Từ đó, mọi thay đổi trên tab `Documents` hoặc `Users` (đổi tên/phiên bản, chuyển phòng ban, hoặc đổi `status = INACTIVE` để thu hồi quyền) sẽ tự động đồng bộ sang các file Google Sheets cá nhân!
5. *(Tùy chọn)* Chạy **`installAutomatedTriggers()`** trong `WebhookDispatcher.gs` để tự động nhắc rà soát tài liệu quá hạn vào **8:00 sáng Thứ Hai hàng tuần**.

---

## Phần 2: Kịch bản Kiểm thử Chức năng & Bảo mật (8 Test Cases)

### TC1 — Chị Mai tìm quy trình trên điện thoại (Mobile-First & Tiếng Việt không dấu)
1. Mở Web App URL (bật chế độ giả lập điện thoại `375x812` trong DevTools `F12` hoặc mở trực tiếp trên điện thoại).
2. Chọn vai **Chị Mai (Nhân viên mới) [STAFF]** trên thanh Demo.
3. Gõ `tam ung` (không dấu) vào ô tìm kiếm.
4. **Kết quả mong đợi:** Hiện ngay *Quy trình xin tạm ứng & thanh toán công tác phí* kèm nhãn xanh `✓ Đang hiệu lực • v2.1`; nút `+ Thêm / Cập nhật` bị ẩn vì Chị Mai là `STAFF`.

### TC2 — Anh Nam quản lý mục "Bắt đầu tại đây" (Onboarding theo Dự án)
1. Chuyển sang vai **Anh Nam (Trưởng dự án) [LEAD]**.
2. Kiểm tra khối **⭐ Bắt đầu tại đây** hiển thị đúng 2 tài liệu dự án A (*Sổ tay nhân viên mới*, *Biểu mẫu báo cáo nhanh*) cùng tài liệu chung.
3. Bấm nút **Bỏ ghim Đọc trước** / **⭐ Ghim Đọc trước** trên 1 tài liệu dự án A → kiểm tra thay đổi tức thời và mở lại vai Chị Mai thấy cập nhật tương ứng.

### TC3 — Chị Hà kiểm tra cảnh báo mở nhầm link bản cũ
1. Ở bất kỳ vai nào (ví dụ Chị Mai), bấm nút **🧪 Thử mở link bản cũ** trên thẻ *Quy trình xin tạm ứng* (hoặc mở trực tiếp URL `<WEB_APP_URL>?doc=DOC-FIN-001&v=v1.0`).
2. **Kết quả mong đợi:** Hiện banner đỏ **⚠️ CẢNH BÁO BẢN CŨ (`v1.0`)**, tự động trỏ nút mở sang bản mới nhất **`v2.1`** và hiển thị đầy đủ lịch sử phiên bản bên dưới.

### TC4 — Bảo mật Zero-Leakage khi tìm kiếm (Anh Đức vs Chị Mai)
1. Chọn vai **Chị Mai (STAFF)**.
2. Gõ đúng từ khóa của tài liệu mật phòng Anh Đức: `thanh tra` hoặc `DOC-DUC-001` hoặc `phap ly`.
3. **Kết quả mong đợi:**
   - Giao diện trả về **0 kết quả**.
   - Mở `F12 → Network`, kiểm tra response của lời gọi GAS: **tuyệt đối không xuất hiện** tên hay mã `DOC-DUC-001` / `DOC-DUC-002`.
4. Chuyển sang vai **Anh Đức (LEAD)** → thấy ngay 2 thẻ có nhãn tím **`🔒 Nội bộ: Phòng Kiểm soát & Pháp chế (Anh Đức)`**.

### TC5 — Chống tấn công IDOR qua DevTools Console
1. Đang ở vai **Chị Mai**, mở `F12 → Console` (chọn đúng iframe của Web App nếu GAS chạy trong iframe) hoặc mở URL `<WEB_APP_URL>?doc=DOC-DUC-001`.
2. **Kết quả mong đợi:**
   - Hệ thống trả về thông báo chung *"Không tìm thấy tài liệu yêu cầu"* (`error: NOT_FOUND`), không xác nhận file mật có tồn tại.
   - Mở tab `Activity_Search_Logs` trên Google Sheets thấy ghi nhận 1 dòng **`ACCESS_DENIED`** với `mai@demo.org` và `Attempted docId: DOC-DUC-001`.

### TC6 — Chị Lan cập nhật phiên bản mới < 1 phút & Xác nhận tài liệu quá hạn
1. Chuyển sang vai **Chị Lan (Hành chính) [EDITOR]**.
2. Kiểm tra thấy banner vàng cảnh báo `⏰ Bạn có 1 tài liệu đã đến hạn rà soát định kỳ` (*Hướng dẫn đặt xe công tác*, `DOC-ADM-001`).
3. Bấm **`✓ Xác nhận còn hiệu lực`** → nhãn quá hạn biến mất, hạn rà soát tự động gia hạn thêm 6 tháng.
4. Bấm **`✏️ Cập nhật bản mới`** trên *Quy trình xin tạm ứng* (`v2.1`), nhập ghi chú thay đổi và bấm **Xuất bản bản mới**.
5. **Kết quả mong đợi:** Tự động tăng thành **`v2.2`**, lưu bản cũ `v2.1` thành `is_latest = FALSE` trong `Doc_Versions`, và ghi 1 sự kiện **`POLICY_UPDATED`** vào tab `Event_Outbox`.

### TC7 — Chống truy cập tài khoản đã nghỉ việc (Offboarding)
1. Trên Google Sheets tab `Users`, đổi cột `status` của `mai@demo.org` thành `INACTIVE` (hoặc thử gọi với `nghi.viec@demo.org`).
2. Tải lại Web App → **bị chặn truy cập ngay lập tức** (`UNAUTHORIZED`) và ghi `ACCESS_DENIED_INACTIVE` vào log. *(Sau khi test xong đổi lại `ACTIVE` cho `mai@demo.org`).*

### TC8 — Phòng Hành chính (Chị Lan) tạo nhân sự mới + Kiểm tra trùng lặp + Tự tạo Personal Sheet
1. Chuyển sang vai **Chị Lan (Hành chính) [EDITOR]** (hoặc **Chị Hà [EDITOR]** / **Anh Minh [ADMIN]**).
2. Bấm nút vàng **`👤 + Nhân sự mới`** ở góc trên phải *(kiểm tra lại khi đổi sang vai Chị Mai `[STAFF]`, nút này bị ẩn hoàn toàn)*.
3. **Test chặn trùng Email:** Nhập thử Email đã tồn tại (`mai@demo.org`) → hệ thống **chặn cứng** với thông báo đỏ kèm mã NV và trạng thái hiện có.
4. **Test cảnh báo trùng Họ tên:** Nhập Họ tên `Chị Mai (Nhân viên mới)` với 1 email mới chưa tồn tại → hệ thống hiện **cảnh báo vàng** và yêu cầu bấm *"Xác nhận vẫn tạo (người khác trùng tên)"* để tránh tạo nhầm 1 người 2 email.
5. **Test tạo mới thành công:** Nhập Họ tên mới, 1 **Gmail phụ thật của bạn**, tích chọn phòng ban (VD: `Phòng Tài chính & Kế toán`), giữ tích **Tự động tạo Bảng tính cá nhân** → bấm **Tạo tài khoản & Bảng tính**.
6. **Kết quả mong đợi:** Tự sinh mã `U021`, lưu vào tab `Users`, tự tạo file Google Sheets chỉ đọc gắn đúng Gmail đó (gồm 10 tài liệu `PUBLIC` + 1 tài liệu nội bộ Phòng Tài chính = 11 tài liệu, **không có** tài liệu mật Phòng Anh Đức), gửi email chào mừng và hiển thị nút **📊 Mở Bảng tính cá nhân vừa tạo** ngay trên màn hình!

---

## Phần 3: Kiểm thử API `doPost` Sẵn sàng Tích hợp n8n & AI RAG (TC8)

Mở PowerShell trên Windows, thay `<WEB_APP_URL>` và `<API_SECRET_KEY>` (lấy từ Execution Log ở Bước 3) rồi chạy các lệnh sau:

### 1. Test kiểm tra kết nối (`HEALTH_CHECK`)
```powershell
$url = "https://script.google.com/macros/s/DAN_WEB_APP_URL_VAO_DAY/exec"
$key = "DAN_API_SECRET_KEY_VAO_DAY"

$body = @{ api_key = $key; action = "HEALTH_CHECK" } | ConvertTo-Json
Invoke-RestMethod -Uri $url -Method Post -ContentType "application/json" -Body $body
```

### 2. Test hàng rào an toàn cho AI RAG (`EXPORT_AI_INDEXABLE_DOCS`)
```powershell
$body = @{ api_key = $key; action = "EXPORT_AI_INDEXABLE_DOCS" } | ConvertTo-Json
$res = Invoke-RestMethod -Uri $url -Method Post -ContentType "application/json" -Body $body
$res.items | Select-Object doc_id, title, version
```
- **Kết quả kiểm chứng bảo mật AI:** Danh sách trả về **CHỈ chứa** các tài liệu `PUBLIC` & `ai_indexable = TRUE` (`DOC-FIN-001`, `DOC-SAFE-001`, `DOC-HR-001`, `DOC-ADM-001`). **Tuyệt đối không có** `DOC-DUC-001`, `DOC-DUC-002` (mật phòng Anh Đức) hay `DOC-PRJ-001` (nội bộ dự án Nam).

### 3. Test từ chối khi sai `api_key`
```powershell
$badBody = @{ api_key = "sai-key"; action = "EXPORT_AI_INDEXABLE_DOCS" } | ConvertTo-Json
Invoke-RestMethod -Uri $url -Method Post -ContentType "application/json" -Body $badBody
```
- **Kết quả mong đợi:** Trả về `{ status: "error", code: 401, message: "Unauthorized: invalid api_key" }` và ghi `API_UNAUTHORIZED` vào `Activity_Search_Logs`.

### 4. Cách cắm n8n Local (`G:\N8N\n8n-gas-demo\Demo_n8n_Local`) ở Phase 2
1. Bật n8n local bằng `docker compose up -d` trong `G:\N8N\n8n-gas-demo\Demo_n8n_Local`.
2. Tạo 1 Webhook node trong n8n (ví dụ `/webhook/knowledge-hub-events`).
3. Vào **Apps Script → Project Settings → Script Properties**, thêm thuộc tính:
   - `N8N_WEBHOOK_URL` = `https://<tunnel-hoac-domain>/webhook/knowledge-hub-events`
4. Ngay lập tức, mỗi khi Chị Lan/Chị Hà cập nhật tài liệu, `WebhookDispatcher.gs` sẽ tự động chuyển từ `HANDLED_BY_GAS` sang **`SENT_TO_N8N`** mà không cần sửa bất kỳ dòng code nào!
