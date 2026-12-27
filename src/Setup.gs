/**
 * Setup.gs — Khởi tạo 1-click toàn bộ 6 tab Google Sheets DB với quy mô thực tế:
 *   - 10 Phòng ban & Dự án (+ Toàn tổ chức)
 *   - 20 Nhân viên ở các vai trò & phòng ban khác nhau (gồm 5 nhân vật chính + 15 nhân sự mở rộng)
 *   - 20 Tài liệu đa dạng thuộc 10 danh mục (Công khai, Nội bộ từng phòng, Onboarding, Quá hạn rà soát)
 *   - Khóa nhập tay Dropdown (setAllowInvalid(false)) & Checkbox cho toàn bộ trường cố định
 *   - Tự động sinh thư mục & file Google Docs thật trên Google Drive (createDemoDriveFoldersAndDocs)
 */

const VALIDATION_MAX_ROWS = 500;

const DROPDOWN_LISTS = {
  ROLES: ['STAFF', 'LEAD', 'EDITOR', 'ADMIN'],
  USER_STATUS: ['ACTIVE', 'INACTIVE'],
  GROUP_TYPES: ['ORG', 'DEPARTMENT', 'PROJECT'],
  CATEGORIES: [
    'Tài chính', 'Nhân sự', 'Chính sách', 'Dự án', 'Biểu mẫu',
    'Hành chính', 'Nội bộ phòng', 'Truyền thông', 'CNTT & Bảo mật', 'MERL & Báo cáo', 'Khác'
  ],
  VISIBILITY_SCOPES: ['PUBLIC', 'GROUP_ONLY'],
  DOC_STATUS: ['ACTIVE', 'ARCHIVED', 'REVIEW_DUE'],
  EVENT_TYPES: ['DOC_PUBLISHED', 'POLICY_UPDATED', 'DOC_ARCHIVED', 'DOC_REVIEW_DUE', 'USER_ONBOARDED', 'USER_OFFBOARDED'],
  DELIVERY_STATUS: ['PENDING', 'SENT_TO_N8N', 'HANDLED_BY_GAS', 'FAILED'],
};

function setupDatabaseAndDemoData() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('Hãy mở script từ Google Sheets (Extensions -> Apps Script) trước khi chạy setup.');
  }

  const props = PropertiesService.getScriptProperties();
  props.setProperty('DB_SHEET_ID', ss.getId());
  if (!props.getProperty('API_SECRET_KEY')) {
    props.setProperty('API_SECRET_KEY', 'hub-secret-' + Utilities.getUuid().slice(0, 12));
  }
  if (!props.getProperty('DEMO_MODE')) {
    props.setProperty('DEMO_MODE', 'true');
  }

  const today = new Date();
  const sixMonthsLater = formatDateOnly(addDays(today, 180));
  const overdueDate1 = formatDateOnly(addDays(today, -15));
  const overdueDate2 = formatDateOnly(addDays(today, -32));
  const nowStr = formatDateTime(today);

  // 1. TAB USERS: 20 nhân viên trải đều 10 phòng ban & dự án
  // Cột 8 (need_sheet_view): tích TRUE cho 5 nhân vật chính để test tạo Personal Sheet ngay
  resetAndSeedSheet_(ss, TABS.USERS,
    ['user_id', 'email', 'full_name', 'title', 'role', 'group_ids', 'status', 'need_sheet_view', 'personal_sheet_id', 'personal_sheet_url'],
    [
      // 5 nhân vật chính trong đề bài (bật sẵn need_sheet_view = true để test ngay)
      ['U001', 'mai@demo.org', 'Chị Mai (Nhân viên mới)', 'Cán bộ địa bàn - Dự án A', 'STAFF', 'GRP_ALL,GRP_PRJ_NAM', 'ACTIVE', true, '', ''],
      ['U002', 'nam@demo.org', 'Anh Nam (Trưởng dự án)', 'Trưởng Dự án Bảo vệ Trẻ em A', 'LEAD', 'GRP_ALL,GRP_PRJ_NAM', 'ACTIVE', true, '', ''],
      ['U003', 'ha@demo.org', 'Chị Hà (Nhân sự)', 'Chuyên viên Nhân sự (HR)', 'EDITOR', 'GRP_ALL,GRP_HR', 'ACTIVE', true, '', ''],
      ['U004', 'duc@demo.org', 'Anh Đức (Trưởng phòng)', 'Trưởng Phòng Kiểm soát & Pháp chế', 'LEAD', 'GRP_ALL,GRP_DEPT_DUC', 'ACTIVE', true, '', ''],
      ['U005', 'lan@demo.org', 'Chị Lan (Hành chính)', 'Cán bộ Hành chính Tổng hợp', 'EDITOR', 'GRP_ALL,GRP_ADMIN', 'ACTIVE', true, '', ''],

      // 15 nhân viên mở rộng across 10 phòng ban / dự án
      ['U006', 'minh.it@demo.org', 'Anh Minh (Chuyển đổi số)', 'Digital Transformation Lead', 'ADMIN', 'GRP_ALL,GRP_IT,GRP_MERL', 'ACTIVE', false, '', ''],
      ['U007', 'tuan.fin@demo.org', 'Anh Tuấn (Tài chính)', 'Trưởng Phòng Tài chính & Kế toán', 'LEAD', 'GRP_ALL,GRP_FIN', 'ACTIVE', false, '', ''],
      ['U008', 'thao.fin@demo.org', 'Chị Thảo (Kế toán)', 'Kế toán thanh toán & Tạm ứng', 'STAFF', 'GRP_ALL,GRP_FIN', 'ACTIVE', false, '', ''],
      ['U009', 'linh.comms@demo.org', 'Chị Linh (Truyền thông)', 'Trưởng Phòng Truyền thông & Gây quỹ', 'LEAD', 'GRP_ALL,GRP_COMMS', 'ACTIVE', false, '', ''],
      ['U010', 'huy.fund@demo.org', 'Anh Huy (Gây quỹ)', 'Chuyên viên Chăm sóc Nhà tài trợ', 'STAFF', 'GRP_ALL,GRP_COMMS', 'ACTIVE', false, '', ''],
      ['U011', 'trang.merl@demo.org', 'Chị Trang (MERL)', 'Trưởng nhóm Giám sát & Đánh giá', 'LEAD', 'GRP_ALL,GRP_MERL', 'ACTIVE', false, '', ''],
      ['U012', 'khoa.data@demo.org', 'Anh Khoa (Dữ liệu)', 'Chuyên viên Phân tích Dữ liệu MERL', 'STAFF', 'GRP_ALL,GRP_MERL,GRP_IT', 'ACTIVE', false, '', ''],
      ['U013', 'hung.sw@demo.org', 'Anh Hùng (Công tác XH)', 'Trưởng Phòng Công tác Xã hội & Cứu hộ', 'LEAD', 'GRP_ALL,GRP_SOCIAL', 'ACTIVE', false, '', ''],
      ['U014', 'nhung.sw@demo.org', 'Chị Nhung (Tâm lý)', 'Chuyên viên Tâm lý & Hỗ trợ Khẩn cấp', 'STAFF', 'GRP_ALL,GRP_SOCIAL,GRP_PRJ_NAM', 'ACTIVE', false, '', ''],
      ['U015', 'quang.edu@demo.org', 'Anh Quang (Giáo dục)', 'Trưởng Chương trình Giáo dục & Hướng nghiệp', 'LEAD', 'GRP_ALL,GRP_EDU', 'ACTIVE', false, '', ''],
      ['U016', 'yen.edu@demo.org', 'Chị Yến (Giáo dục)', 'Điều phối Học bổng & Ký túc xá', 'STAFF', 'GRP_ALL,GRP_EDU', 'ACTIVE', false, '', ''],
      ['U017', 'phuc.hr@demo.org', 'Anh Phúc (Tuyển dụng)', 'Chuyên viên Tuyển dụng & Tình nguyện viên', 'STAFF', 'GRP_ALL,GRP_HR', 'ACTIVE', false, '', ''],
      ['U018', 'binh.legal@demo.org', 'Anh Bình (Pháp chế)', 'Chuyên viên Pháp chế (Phòng Anh Đức)', 'STAFF', 'GRP_ALL,GRP_DEPT_DUC', 'ACTIVE', false, '', ''],
      ['U019', 'ngoc.admin@demo.org', 'Chị Ngọc (Hậu cần)', 'Nhân viên Hậu cần & Điều phối Xe', 'STAFF', 'GRP_ALL,GRP_ADMIN', 'ACTIVE', false, '', ''],
      ['U020', 'nghi.viec@demo.org', 'Cựu nhân viên (Đã nghỉ)', 'Tài khoản test Offboarding (INACTIVE)', 'STAFF', 'GRP_ALL,GRP_DEPT_DUC', 'INACTIVE', false, '', ''],
    ]
  );

  // 2. TAB GROUPS: Toàn tổ chức + 10 Phòng ban & Dự án
  resetAndSeedSheet_(ss, TABS.GROUPS,
    ['group_id', 'group_name', 'group_type', 'lead_email', 'drive_folder_id'],
    [
      ['GRP_ALL', 'Toàn tổ chức', 'ORG', 'lan@demo.org', ''],
      ['GRP_PRJ_NAM', 'Dự án Bảo vệ Trẻ em A (Anh Nam)', 'PROJECT', 'nam@demo.org', ''],
      ['GRP_HR', 'Phòng Nhân sự (Chị Hà)', 'DEPARTMENT', 'ha@demo.org', ''],
      ['GRP_DEPT_DUC', 'Phòng Kiểm soát & Pháp chế (Anh Đức)', 'DEPARTMENT', 'duc@demo.org', ''],
      ['GRP_ADMIN', 'Phòng Hành chính Tổng hợp (Chị Lan)', 'DEPARTMENT', 'lan@demo.org', ''],
      ['GRP_FIN', 'Phòng Tài chính & Kế toán', 'DEPARTMENT', 'tuan.fin@demo.org', ''],
      ['GRP_COMMS', 'Phòng Truyền thông & Gây quỹ', 'DEPARTMENT', 'linh.comms@demo.org', ''],
      ['GRP_MERL', 'Phòng Giám sát & Đánh giá (MERL)', 'DEPARTMENT', 'trang.merl@demo.org', ''],
      ['GRP_IT', 'Tổ Chuyển đổi số & CNTT', 'DEPARTMENT', 'minh.it@demo.org', ''],
      ['GRP_SOCIAL', 'Phòng Công tác Xã hội & Cứu hộ', 'DEPARTMENT', 'hung.sw@demo.org', ''],
      ['GRP_EDU', 'Chương trình Giáo dục & Hướng nghiệp', 'PROJECT', 'quang.edu@demo.org', ''],
    ]
  );

  // 3. TAB DOCUMENTS: 20 văn bản đa dạng (Công khai, Nội bộ từng phòng, Onboarding, Quá hạn rà soát)
  resetAndSeedSheet_(ss, TABS.DOCUMENTS,
    [
      'doc_id', 'title', 'summary', 'keywords', 'category',
      'visibility_scope', 'allowed_group_id', 'current_version', 'status',
      'file_url', 'drive_file_id', 'is_onboarding', 'onboarding_order',
      'owner_email', 'last_updated_at', 'next_review_date',
      'contains_pii', 'ai_indexable', 'open_count'
    ],
    [
      // --- TÀI LIỆU CÔNG KHAI TOÀN TỔ CHỨC (PUBLIC) ---
      [
        'DOC-SAFE-001', 'Chính sách Bảo vệ Trẻ em (Child Safeguarding Policy)',
        'Bộ quy tắc ứng xử bắt buộc đối với 100% nhân viên, tư vấn viên và tình nguyện viên khi làm việc với trẻ em.',
        'bao ve tre em, child safeguarding, quy tac ung xu, khan cap, 111', 'Chính sách',
        'PUBLIC', 'GRP_ALL', 'v2.0', 'ACTIVE',
        '', '', true, 1, 'ha@demo.org', nowStr, sixMonthsLater, false, true, 18
      ],
      [
        'DOC-FIN-001', 'Quy trình xin tạm ứng & thanh toán công tác phí',
        'Hướng dẫn 3 bước xin tạm ứng đi địa bàn, hạn mức 10 triệu VNĐ và mẫu đề nghị tạm ứng chuẩn mới nhất.',
        'tam ung, ung tien, thanh toan, cong tac phi, di dia ban, advance payment', 'Tài chính',
        'PUBLIC', 'GRP_ALL', 'v2.1', 'ACTIVE',
        '', '', true, 2, 'lan@demo.org', nowStr, sixMonthsLater, false, true, 24
      ],
      [
        'DOC-HR-001', 'Chính sách nghỉ phép & chế độ phúc lợi 2026',
        'Quy định 15 ngày phép năm, cách xin nghỉ trực tiếp trên điện thoại và quyền lợi bảo hiểm sức khỏe.',
        'nghi phep, phep nam, om dau, thai san, phuc loi, nhan su, hr', 'Nhân sự',
        'PUBLIC', 'GRP_ALL', 'v3.0', 'ACTIVE',
        '', '', true, 3, 'ha@demo.org', nowStr, sixMonthsLater, false, true, 15
      ],
      [
        'DOC-IT-001', 'Hướng dẫn bảo mật tài khoản Google Workspace & 2FA',
        'Cách bật xác thực 2 lớp, nhận diện email lừa đảo (phishing) và quy tắc không gửi dữ liệu trẻ em lên AI công khai.',
        'bao mat, 2fa, mat khau, google workspace, phishing, an toan du lieu, it', 'CNTT & Bảo mật',
        'PUBLIC', 'GRP_ALL', 'v1.4', 'ACTIVE',
        '', '', true, 4, 'minh.it@demo.org', nowStr, sixMonthsLater, false, true, 9
      ],
      [
        'DOC-ADM-001', 'Hướng dẫn đặt xe công tác & phòng họp văn phòng',
        'Quy trình đăng ký xe đi tỉnh trước 48h và đặt phòng họp qua Google Calendar (Tài liệu đang quá hạn rà soát).',
        'dat xe, phong hop, calendar, hanh chinh, xe cong tac, hau can', 'Hành chính',
        'PUBLIC', 'GRP_ALL', 'v1.0', 'ACTIVE',
        '', '', false, 99, 'lan@demo.org', '2025-12-01 09:00:00', overdueDate1, false, true, 7
      ],
      [
        'DOC-FIN-002', 'Quy định mua sắm thiết bị & lấy báo giá nhà cung cấp',
        'Ngưỡng giá trị cần lấy 1 hoặc 3 báo giá cạnh tranh, biểu mẫu đề xuất mua sắm và nghiệm thu tài sản.',
        'mua sam, bao gia, nha cung cap, thiet bi, procurement, tai chinh', 'Tài chính',
        'PUBLIC', 'GRP_ALL', 'v1.5', 'ACTIVE',
        '', '', false, 99, 'tuan.fin@demo.org', nowStr, sixMonthsLater, false, true, 5
      ],
      [
        'DOC-HR-002', 'Quy trình tuyển dụng 4 bước & tiếp nhận Tình nguyện viên',
        'Chuẩn hóa 4 bước tuyển dụng (Hồ sơ -> Phỏng vấn -> Tham chiếu -> Offer) và kiểm tra lý lịch Safeguarding.',
        'tuyen dung, tinh nguyen vien, volunteer, phong van, onboarding, hr', 'Nhân sự',
        'PUBLIC', 'GRP_ALL', 'v2.2', 'ACTIVE',
        '', '', false, 99, 'ha@demo.org', nowStr, sixMonthsLater, false, true, 6
      ],
      [
        'DOC-COMMS-001', 'Hướng dẫn chụp ảnh & kể chuyện có đạo đức (Trauma-informed)',
        'Nguyên tắc bảo vệ danh tính trẻ em khi chụp ảnh, viết bài truyền thông và làm việc với báo chí.',
        'chup anh, truyen thong, bao chi, ke chuyen, trauma informed, media', 'Truyền thông',
        'PUBLIC', 'GRP_ALL', 'v1.3', 'ACTIVE',
        '', '', false, 99, 'linh.comms@demo.org', nowStr, sixMonthsLater, false, true, 4
      ],
      [
        'DOC-SAFE-002', 'Quy trình tiếp nhận & xử lý Khiếu nại (Complaints Policy)',
        'Kênh tiếp nhận khiếu nại độc lập (complaint@org.org), thời hạn phản hồi và nguyên tắc bảo vệ người tố cáo.',
        'khieu nai, complaint, phan hoi, to cao, chinh sach, minh bach', 'Chính sách',
        'PUBLIC', 'GRP_ALL', 'v1.1', 'ACTIVE',
        '', '', false, 99, 'duc@demo.org', nowStr, sixMonthsLater, false, true, 3
      ],
      [
        'DOC-ADM-002', 'Biểu mẫu đề xuất cấp văn phòng phẩm & sửa chữa thiết bị',
        'Link mẫu đăng ký nhanh văn phòng phẩm và báo hỏng máy in/laptop tại văn phòng (Đang quá hạn rà soát).',
        'van phong pham, sua chua, may in, laptop, bieu mau, hanh chinh', 'Biểu mẫu',
        'PUBLIC', 'GRP_ALL', 'v1.0', 'ACTIVE',
        '', '', false, 99, 'lan@demo.org', '2025-11-10 09:00:00', overdueDate2, false, true, 11
      ],

      // --- TÀI LIỆU NỘI BỘ TỪNG PHÒNG BAN / DỰ ÁN (GROUP_ONLY — ZERO-LEAKAGE) ---
      [
        'DOC-PRJ-001', 'Sổ tay nhân viên mới — Dự án Bảo vệ Trẻ em A',
        'Tổng quan mục tiêu dự án, bản đồ địa bàn hoạt động và danh bạ đầu mối hỗ trợ nhanh cho người mới.',
        'so tay du an, du an a, nguoi moi, dia ban, anh nam', 'Dự án',
        'GROUP_ONLY', 'GRP_PRJ_NAM', 'v1.2', 'ACTIVE',
        '', '', true, 1, 'nam@demo.org', nowStr, sixMonthsLater, false, false, 12
      ],
      [
        'DOC-PRJ-002', 'Biểu mẫu báo cáo nhanh sau chuyến đi địa bàn',
        'Mẫu ghi nhận nhanh tình hình thực địa (điền trên điện thoại trong 5 phút sau mỗi chuyến công tác).',
        'bao cao dia ban, bieu mau, thuc dia, field report, du an a', 'Biểu mẫu',
        'GROUP_ONLY', 'GRP_PRJ_NAM', 'v1.0', 'ACTIVE',
        '', '', true, 2, 'nam@demo.org', nowStr, sixMonthsLater, false, false, 14
      ],
      [
        'DOC-DUC-001', '[NỘI BỘ] Kế hoạch thanh tra & kiểm soát nội bộ Quý 1',
        'Tài liệu mật chỉ dành cho thành viên Phòng Kiểm soát & Pháp chế. Người ngoài phòng tuyệt đối không thấy kể cả tên.',
        'thanh tra, kiem soat noi bo, mat, phong duc, audit', 'Nội bộ phòng',
        'GROUP_ONLY', 'GRP_DEPT_DUC', 'v1.0', 'ACTIVE',
        '', '', false, 99, 'duc@demo.org', nowStr, sixMonthsLater, false, false, 3
      ],
      [
        'DOC-DUC-002', '[NỘI BỘ] Hồ sơ đánh giá rủi ro pháp lý đối tác 2026',
        'Đánh giá tuân thủ nội bộ phòng Anh Đức — ẩn hoàn toàn ở tầng server và chặn AI index.',
        'phap ly, rui ro, doi tac, mat, phong duc', 'Nội bộ phòng',
        'GROUP_ONLY', 'GRP_DEPT_DUC', 'v1.1', 'ACTIVE',
        '', '', false, 99, 'duc@demo.org', nowStr, sixMonthsLater, false, false, 2
      ],
      [
        'DOC-FIN-003', '[NỘI BỘ] Sổ tay đối soát cổng quyên góp Givecloud đa quốc gia',
        'Hướng dẫn đối soát giao dịch Stripe/PayPal/GiftAid giữa 5 cổng quốc tế (AU/US/UK/VN/Global) và sổ kế toán.',
        'doi soat, givecloud, stripe, paypal, quyen gop, ke toan, noi bo tai chinh', 'Tài chính',
        'GROUP_ONLY', 'GRP_FIN', 'v2.0', 'ACTIVE',
        '', '', true, 1, 'tuan.fin@demo.org', nowStr, sixMonthsLater, false, false, 8
      ],
      [
        'DOC-COMMS-002', '[NỘI BỘ] Kịch bản chăm sóc nhà tài trợ lớn & Doanh nghiệp',
        'Quy trình phản hồi lead doanh nghiệp (SLA 24h), mẫu thư cảm ơn Dragon Wings và lịch chiến dịch cuối năm.',
        'nha tai tro, doanh nghiep, dragon wings, gay quy, fundraising, comms', 'Truyền thông',
        'GROUP_ONLY', 'GRP_COMMS', 'v1.2', 'ACTIVE',
        '', '', true, 1, 'linh.comms@demo.org', nowStr, sixMonthsLater, false, false, 5
      ],
      [
        'DOC-MERL-001', '[NỘI BỘ] Quy chuẩn ẩn danh hóa dữ liệu trẻ em trước khi phân tích',
        'Hướng dẫn mã hóa định danh (pseudonymization) khi xuất dữ liệu từ BlueCare sang báo cáo tác động MERL.',
        'an danh hoa, merl, du lieu tre em, bluecare, bao cao tac dong, kpi', 'MERL & Báo cáo',
        'GROUP_ONLY', 'GRP_MERL', 'v1.5', 'ACTIVE',
        '', '', true, 1, 'trang.merl@demo.org', nowStr, sixMonthsLater, false, false, 6
      ],
      [
        'DOC-IT-002', '[NỘI BỘ] Sổ đăng ký hệ thống, API Key & Workflow n8n (Runbook)',
        'Danh mục phần mềm nội bộ, cấu hình n8n, quy trình xử lý sự cố P1/P2 và hướng dẫn review dev tình nguyện.',
        'n8n, api, runbook, software register, he thong, it, chuyen doi so', 'CNTT & Bảo mật',
        'GROUP_ONLY', 'GRP_IT', 'v1.0', 'ACTIVE',
        '', '', true, 1, 'minh.it@demo.org', nowStr, sixMonthsLater, false, false, 4
      ],
      [
        'DOC-SOC-001', '[NỘI BỘ] Quy trình ứng phó khẩn cấp & phối hợp giải cứu thực địa',
        'Hướng dẫn đánh giá an toàn hiện trường, kết nối công an địa phương và hỗ trợ tâm lý ban đầu cho nạn nhân.',
        'giai cuu, khan cap, cong tac xa hoi, tam ly, bao ve nan nhan, thuc dia', 'Dự án',
        'GROUP_ONLY', 'GRP_SOCIAL', 'v2.3', 'ACTIVE',
        '', '', true, 1, 'hung.sw@demo.org', nowStr, sixMonthsLater, false, false, 9
      ],
      [
        'DOC-EDU-001', '[NỘI BỘ] Tiêu chí xét duyệt học bổng & hỗ trợ sinh viên 2026',
        'Thang điểm đánh giá hoàn cảnh, định mức học phí/sinh hoạt phí và lịch theo dõi kết quả học tập từng kỳ.',
        'hoc bong, sinh vien, giao duc, huong nghiep, xet duyet, edu', 'Dự án',
        'GROUP_ONLY', 'GRP_EDU', 'v1.1', 'ACTIVE',
        '', '', true, 1, 'quang.edu@demo.org', nowStr, sixMonthsLater, false, false, 4
      ],
    ]
  );

  // 4. TAB DOC_VERSIONS: Lịch sử phiên bản (kèm bản cũ để test cảnh báo của Chị Hà)
  resetAndSeedSheet_(ss, TABS.VERSIONS,
    ['version_id', 'doc_id', 'version_number', 'file_url', 'change_note', 'updated_by', 'updated_at', 'is_latest'],
    [
      ['VER-001', 'DOC-FIN-001', 'v1.0', '', 'Bản phát hành đầu tiên (ĐÃ HẾT HIỆU LỰC - hạn mức cũ 5 triệu)', 'lan@demo.org', '2025-01-15 09:00:00', false],
      ['VER-002', 'DOC-FIN-001', 'v2.1', '', 'Tăng hạn mức tạm ứng lên 10 triệu và bỏ bước ký giấy', 'lan@demo.org', nowStr, true],
      ['VER-003', 'DOC-HR-001', 'v2.0', '', 'Chính sách cũ 2025 (ĐÃ THAY THẾ)', 'ha@demo.org', '2025-02-01 09:00:00', false],
      ['VER-004', 'DOC-HR-001', 'v3.0', '', 'Cập nhật 15 ngày phép năm 2026 & đăng ký trên điện thoại', 'ha@demo.org', nowStr, true],
    ]
  );

  resetAndSeedSheet_(ss, TABS.LOGS,
    ['timestamp', 'user_email', 'action', 'detail', 'result_count'],
    [
      [nowStr, 'system', 'SETUP', 'Khởi tạo 10 phòng ban, 20 nhân sự, 20 tài liệu & khóa Dropdown', 20],
    ]
  );

  resetAndSeedSheet_(ss, TABS.OUTBOX,
    ['event_id', 'created_at', 'event_type', 'payload_json', 'delivery_status', 'retry_count'],
    []
  );

  applyStrictSheetValidations(ss);
  invalidateDocsCache();

  Logger.log('=== KHỞI TẠO THÀNH CÔNG: 10 PHÒNG BAN, 20 NHÂN VIÊN, 20 TÀI LIỆU ===');
  Logger.log('DB_SHEET_ID: ' + ss.getId());
  Logger.log('API_SECRET_KEY: ' + props.getProperty('API_SECRET_KEY'));
  Logger.log('TIẾP THEO: Chạy hàm "createDemoDriveFoldersAndDocs" để tạo thư mục & 22 file Google Docs thật trên Drive!');
}

function applyStrictSheetValidations(ssParam) {
  const ss = ssParam || getSpreadsheet();

  const makeStrictListRule = function (values, helpText) {
    return SpreadsheetApp.newDataValidation()
      .requireValueInList(values, true)
      .setAllowInvalid(false)
      .setHelpText(helpText || ('Chỉ được chọn trong danh sách: ' + values.join(', ')))
      .build();
  };

  const makeCheckboxRule = function () {
    return SpreadsheetApp.newDataValidation().requireCheckbox().build();
  };

  const usersSheet = ss.getSheetByName(TABS.USERS);
  if (usersSheet) {
    usersSheet.getRange(2, 5, VALIDATION_MAX_ROWS, 1)
      .setDataValidation(makeStrictListRule(DROPDOWN_LISTS.ROLES, 'Chọn vai trò: STAFF, LEAD, EDITOR hoặc ADMIN'));
    usersSheet.getRange(2, 7, VALIDATION_MAX_ROWS, 1)
      .setDataValidation(makeStrictListRule(DROPDOWN_LISTS.USER_STATUS, 'Chọn trạng thái: ACTIVE hoặc INACTIVE'));
    usersSheet.getRange(2, 8, VALIDATION_MAX_ROWS, 1)
      .setDataValidation(makeCheckboxRule());
  }

  const groupsSheet = ss.getSheetByName(TABS.GROUPS);
  if (groupsSheet) {
    groupsSheet.getRange(2, 3, VALIDATION_MAX_ROWS, 1)
      .setDataValidation(makeStrictListRule(DROPDOWN_LISTS.GROUP_TYPES, 'Chọn loại nhóm: ORG, DEPARTMENT hoặc PROJECT'));
  }

  const docsSheet = ss.getSheetByName(TABS.DOCUMENTS);
  if (docsSheet && groupsSheet) {
    docsSheet.getRange(2, 5, VALIDATION_MAX_ROWS, 1)
      .setDataValidation(makeStrictListRule(DROPDOWN_LISTS.CATEGORIES, 'Chọn đúng danh mục có sẵn'));
    docsSheet.getRange(2, 6, VALIDATION_MAX_ROWS, 1)
      .setDataValidation(makeStrictListRule(DROPDOWN_LISTS.VISIBILITY_SCOPES, 'Chọn PUBLIC hoặc GROUP_ONLY'));

    const groupRule = SpreadsheetApp.newDataValidation()
      .requireValueInRange(groupsSheet.getRange('A2:A100'), true)
      .setAllowInvalid(false)
      .setHelpText('Chỉ được chọn group_id có sẵn trong tab Groups')
      .build();
    docsSheet.getRange(2, 7, VALIDATION_MAX_ROWS, 1).setDataValidation(groupRule);

    docsSheet.getRange(2, 9, VALIDATION_MAX_ROWS, 1)
      .setDataValidation(makeStrictListRule(DROPDOWN_LISTS.DOC_STATUS, 'Chọn ACTIVE, ARCHIVED hoặc REVIEW_DUE'));
    docsSheet.getRange(2, 12, VALIDATION_MAX_ROWS, 1).setDataValidation(makeCheckboxRule());
    docsSheet.getRange(2, 17, VALIDATION_MAX_ROWS, 1).setDataValidation(makeCheckboxRule());
    docsSheet.getRange(2, 18, VALIDATION_MAX_ROWS, 1).setDataValidation(makeCheckboxRule());
  }

  const verSheet = ss.getSheetByName(TABS.VERSIONS);
  if (verSheet) {
    verSheet.getRange(2, 8, VALIDATION_MAX_ROWS, 1).setDataValidation(makeCheckboxRule());
  }

  const outboxSheet = ss.getSheetByName(TABS.OUTBOX);
  if (outboxSheet) {
    outboxSheet.getRange(2, 3, VALIDATION_MAX_ROWS, 1)
      .setDataValidation(makeStrictListRule(DROPDOWN_LISTS.EVENT_TYPES));
    outboxSheet.getRange(2, 5, VALIDATION_MAX_ROWS, 1)
      .setDataValidation(makeStrictListRule(DROPDOWN_LISTS.DELIVERY_STATUS));
  }
}

/**
 * TỰ ĐỘNG TẠO THƯ MỤC & GOOGLE DOCS THẬT CHO TOÀN BỘ 20 TÀI LIỆU + 2 BẢN CŨ TRÊN GOOGLE DRIVE
 * (Tự đọc danh sách từ tab Groups & Documents, chống tạo trùng nếu chạy lại nhiều lần)
 */
function createDemoDriveFoldersAndDocs() {
  const ss = getSpreadsheet();
  const rootName = 'BlueDragon_KnowledgeHub_Demo_Docs';

  let rootFolder;
  const existing = DriveApp.getFoldersByName(rootName);
  rootFolder = existing.hasNext() ? existing.next() : DriveApp.createFolder(rootName);

  const getOrCreateSubFolder = function (parent, name) {
    const it = parent.getFoldersByName(name);
    return it.hasNext() ? it.next() : parent.createFolder(name);
  };

  // 1. Tạo thư mục con cho từng nhóm trong tab Groups + thư mục Archive bản cũ
  const groupsSheet = ss.getSheetByName(TABS.GROUPS);
  const groupRows = sheetToObjects(TABS.GROUPS);
  const groupFolderObjMap = {};

  groupRows.forEach(g => {
    const gid = String(g.group_id);
    const folderLabel = gid === 'GRP_ALL'
      ? '00_CongKhai_ToanToChuc'
      : gid + '_' + String(g.group_name).replace(/[\\/:*?"<>|]/g, '').slice(0, 35);
    const sub = getOrCreateSubFolder(rootFolder, folderLabel);
    groupFolderObjMap[gid] = sub;
    groupsSheet.getRange(g._rowIndex, 5).setValue(sub.getId());
  });

  const folderArchive = getOrCreateSubFolder(rootFolder, '99_Archive_BanCu');

  const createRealGoogleDoc = function (folder, fileName, lines) {
    const existingFiles = folder.getFilesByName(fileName);
    if (existingFiles.hasNext()) {
      const f = existingFiles.next();
      return { id: f.getId(), url: f.getUrl() };
    }
    const doc = DocumentApp.create(fileName);
    const body = doc.getBody();
    body.appendParagraph(fileName).setHeading(DocumentApp.ParagraphHeading.HEADING1);
    lines.forEach(line => body.appendParagraph(line));
    doc.saveAndClose();
    const file = DriveApp.getFileById(doc.getId());
    file.moveTo(folder);
    return { id: file.getId(), url: file.getUrl() };
  };

  // 2. Tạo Google Docs thật cho tất cả 20 dòng trong tab Documents
  const docsSheet = ss.getSheetByName(TABS.DOCUMENTS);
  const verSheet = ss.getSheetByName(TABS.VERSIONS);
  const docRows = sheetToObjects(TABS.DOCUMENTS);
  const verRows = sheetToObjects(TABS.VERSIONS);

  docRows.forEach(d => {
    const gid = String(d.allowed_group_id || 'GRP_ALL');
    const targetFolder = groupFolderObjMap[gid] || groupFolderObjMap.GRP_ALL || rootFolder;
    const fileName = '[' + d.current_version + '] ' + d.title;
    const scopeNote = String(d.visibility_scope) === 'GROUP_ONLY'
      ? 'PHẠM VI BẢO MẬT: CHỈ NỘI BỘ NHÓM ' + gid + ' (Zero-Leakage & Chặn AI Index)'
      : 'PHẠM VI: CÔNG KHAI TOÀN TỔ CHỨC';

    const created = createRealGoogleDoc(targetFolder, fileName, [
      'MÃ TÀI LIỆU: ' + d.doc_id + ' | PHIÊN BẢN HIỆU LỰC: ' + d.current_version + ' | DANH MỤC: ' + d.category,
      scopeNote,
      'NGƯỜI PHỤ TRÁCH (OWNER): ' + d.owner_email + ' | HẠN RÀ SOÁT TIẾP THEO: ' + String(d.next_review_date).slice(0, 10),
      '--- TÓM TẮT NỘI DUNG ---',
      String(d.summary || ''),
      '--- HƯỚNG DẪN ÁP DỤNG (MẪU DEMO) ---',
      '1. Nhân viên luôn tra cứu và sử dụng phiên bản mới nhất trên Cổng Quy trình Nội bộ.',
      '2. Không chia sẻ tài liệu gắn nhãn [NỘI BỘ] ra ngoài phạm vi phòng ban/dự án được cấp quyền.',
      '3. Khi có thắc mắc hoặc đề xuất chỉnh sửa, liên hệ trực tiếp người phụ trách: ' + d.owner_email + '.',
    ]);

    docsSheet.getRange(d._rowIndex, 10).setValue(created.url);
    docsSheet.getRange(d._rowIndex, 11).setValue(created.id);

    // Đồng bộ link vào bản mới nhất tương ứng trong Doc_Versions (nếu có)
    const verMatch = verRows.find(v => String(v.doc_id) === String(d.doc_id) && String(v.version_number) === String(d.current_version));
    if (verMatch) {
      verSheet.getRange(verMatch._rowIndex, 4).setValue(created.url);
    }
  });

  // 3. Tạo 2 file bản cũ trong thư mục 99_Archive_BanCu
  const archiveVersions = verRows.filter(v => !toBool(v.is_latest));
  archiveVersions.forEach(v => {
    const fileName = '[LƯU TRỮ - HẾT HIỆU LỰC ' + v.version_number + '] ' + v.doc_id;
    const created = createRealGoogleDoc(folderArchive, fileName, [
      '⚠️ CẢNH BÁO: ĐÂY LÀ PHIÊN BẢN CŨ (' + v.version_number + ') ĐÃ HẾT HIỆU LỰC.',
      'Ghi chú: ' + v.change_note,
      'Vui lòng quay lại Cổng Quy trình Nội bộ để sử dụng phiên bản mới nhất!',
    ]);
    verSheet.getRange(v._rowIndex, 4).setValue(created.url);
  });

  invalidateDocsCache();
  try { syncSeniorViewSheet(); } catch (e) {}
  try { provisionAndSyncAllPersonalSheets(); } catch (e) {}
  Logger.log('=== HOÀN TẤT: ĐÃ TẠO THƯ MỤC & ' + (docRows.length + archiveVersions.length) + ' FILE GOOGLE DOCS THẬT ===');
  Logger.log('Mở thư mục gốc trên Google Drive: ' + rootFolder.getUrl());
}

function resetAndSeedSheet_(ss, tabName, headers, rows) {
  let sheet = ss.getSheetByName(tabName);
  if (!sheet) {
    sheet = ss.insertSheet(tabName);
  } else {
    // Xóa sạch Data Validation trên toàn bộ sheet TRƯỚC KHI clear() để tránh bị luật cũ chặn dữ liệu mới
    sheet.getRange(1, 1, sheet.getMaxRows(), sheet.getMaxColumns()).clearDataValidations();
    sheet.clear();
  }
  sheet.appendRow(headers);
  if (rows && rows.length > 0) {
    sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  }
  sheet.getRange(1, 1, 1, headers.length)
    .setFontWeight('bold')
    .setBackground('#0F3D6E')
    .setFontColor('#FFFFFF');
  sheet.setFrozenRows(1);
}
