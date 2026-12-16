# 南湖社大課程報名系統

NewPassword 專案中的南湖社大課程查詢與報名初版。新學員可註冊、查詢已發布課程及送出待處理報名；業管可建立、編輯與發布課程。平台管理初版另提供本人通知、租戶狀態、稽核、CORS、加密備份、有限排程、SSE 與 OpenAPI 主控台。

## 執行需求

- Node.js 24.x
- 不使用第三方執行期套件。
- 狀態存於 AES-256-GCM 加密檔案；本版本不使用資料庫，也沒有資料庫遷移。
- 目前單程序、本機綁定服務。正式對外部署、TLS 反向代理、容量與維運設定尚待確認。若部署於可信反向代理後，須將精確 proxy IP 加到 TRUSTED_PROXY_ADDRESSES；空白預設會忽略 X-Forwarded-For。邊界代理必須移除用戶端自帶的轉送值，或以實際連線資訊覆寫／正確延伸轉送鏈。

## 本機啟動（PowerShell）

在專案目錄開啟 PowerShell：

```powershell
$env:HOST = "127.0.0.1"
$env:PORT = "3000"
$env:APP_ORIGIN = "http://localhost:3000"
$env:COOKIE_SECURE = "false"
$env:DATA_FILE = ".\data\nanhu-state.enc"
$env:DATA_ENCRYPTION_KEY = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$env:INITIAL_SETUP_SECRET = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
npm start
```

第一次啟動時，使用初始化頁面建立第一位業管帳號。將 `INITIAL_SETUP_SECRET` 安全交給受信任的初始管理者；建立第一位業管後初始化入口會永久關閉。請妥善保管 `DATA_ENCRYPTION_KEY`，遺失後無法解密現有狀態檔。重啟時必須使用同一把金鑰與相同 `DATA_FILE`。

可參考 [.env.example](.env.example) 設定。應用程式不會自動載入 `.env` 檔；請透過執行環境安全注入設定，勿將實際金鑰或初始化密鑰提交至版本庫。

## 驗證

```powershell
npm test
```

測試使用 Node.js 內建 `node:test`，會建立暫存加密檔並在結束後清除。

## 文件

- [文件索引](docs/README.md)
- [需求](docs/nanhu-community-college-registration/01-requirements.md)
- [系統分析](docs/nanhu-community-college-registration/02-system-analysis.md)
- [開發計畫](docs/nanhu-community-college-registration/03-development-plan.md)
- [測試計畫](docs/nanhu-community-college-registration/04-test-plan.md)
- [驗收計畫](docs/nanhu-community-college-registration/05-acceptance.md)
- [OpenAPI 3.1](openapi.yaml) · 執行後可使用 `/api-console.html`

## 實作限制

報名重試 key 只保留在目前頁面的記憶體中；重新載入後會產生新 key。伺服器仍會拒絕同一學員對同一課程建立第二筆報名，但若上次送出已保存而回應遺失，重載後再次送出可能顯示重複報名錯誤。

需求與專案強制基線尚未全部驗收。完整 2FA／OAuth、跨租戶管理、分級日誌、備份還原、通用排程／事件可靠度、正式瀏覽器 AA／RWD、端對端、安全及效能測試仍未完成；詳見 [需求文件](docs/nanhu-community-college-registration/01-requirements.md)、[系統分析](docs/nanhu-community-college-registration/02-system-analysis.md) 與開發／測試計畫。初版課程、報名等暫定選擇不代表業務核定。
