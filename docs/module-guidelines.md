# 模組開發規範

| 模組 | 責任 | 主要契約 | 權限／資料範圍 | 事件與錯誤 |
|---|---|---|---|---|
| `core` | 共用錯誤、事件與驗證 | `AppError`、`EventBus` | 不持有學員個資 | 對外錯誤使用固定碼；事件需有版本、租戶、關聯及冪等識別 |
| `security` | 帳號驗證、權限目錄、租戶範圍 | `SessionService`、`PermissionCatalog` | 每次由伺服端驗證 | 拒絕越權並留下安全稽核事件 |
| `services/accounts` | 註冊、管理員首次設定、登入 | `registerStudent`、`bootstrapManager`、`authenticate` | 帳號本人或具管理權限角色 | 帳號衝突、驗證失敗、初始化關閉 |
| `services/courses` | 業管建立／更新、學員查詢 | `create`、`update`、`search` | 依租戶隔離；寫入需 `courses:manage` | 建立／更新操作事件；欄位驗證錯誤 |
| `services/enrollments` | 建立課程報名紀錄 | `submit` | 學員本人、同租戶 | 重複報名、課程不可見、保存失敗 |
| `services/notifications` | 本人站內通知查詢、狀態與刪除 | `list`、`markRead`、`remove` | 帳號本人、同租戶 | 留下精簡稽核事件，不複製憑證或個資 |
| `services/audit` | 有權限的租戶稽核查詢 | `listForTenant` | `audit:read:tenant`，同租戶 | 僅回傳明確白名單欄位 |
| `services/platform` | 狀態、CORS／備份設定與租戶管理 API | `handleApi`、`getAllowedOrigins` | 每路由在伺服端檢查共享權限目錄 | 設定、備份與管理操作寫稽核 |
| `services/scheduler` | 執行持久化的安全允許清單工作 | `schedule`、`cancel`、`restore` | 系統設定權限、同租戶；拒絕任意 Shell／SQL | 發布版本化狀態事件並記錄稽核 |
| `store` | 加密狀態與原子保存 | `load`、`read`、`update` | 不直接提供跨租戶查詢 | 完整性失敗不回報成功 |

路由只負責 HTTP 契約、輸入大小限制、身份與權限檢查、呼叫服務及回覆。模組不得讀取其他模組的私有狀態。公開 JSON 欄位新增或移除時同步更新 `openapi.yaml`。
