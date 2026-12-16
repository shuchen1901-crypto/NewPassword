# 文件索引

## 南湖社大報名系統

專案：NewPassword  
狀態：核心流程與平台管理初版已實作；最近一次完整 `node --test` 34 項通過，包含 SSE 工作階段撤銷、儀表板即時更新與程式日誌案例。業務需求仍是草稿，未決規則未核定；強制安全／品質基線、正式部署與使用者驗收尚未完成。

請依序閱讀，後一份文件承接前一份文件，需求編號、測試情境與驗收條件互相追溯。

1. [01 需求文件](nanhu-community-college-registration/01-requirements.md) — 目標、範圍、需求、限制與待確認事項
2. [02 系統分析](nanhu-community-college-registration/02-system-analysis.md) — 使用流程、系統邊界、資料、權限、安全與失敗情境
3. [03 開發計畫](nanhu-community-college-registration/03-development-plan.md) — 工作分解、相依性、里程碑、風險與交付
4. [04 測試計畫](nanhu-community-college-registration/04-test-plan.md) — 測試層級、情境、需求涵蓋與完成條件
5. [05 驗收文件](nanhu-community-college-registration/05-acceptance.md) — 可觀察驗收條件及對應需求與測試

本次實作授權不代表需求、平台或 Gate 已核定；任何需要改變暫定業務行為的功能仍須回到需求文件先確認。

依需求方「略過其他門檻，按草稿直接開發」指示，本次未等待 Gate／OpenSpec 流程放行；這不構成 Gate 證據或 OpenSpec 執行紀錄。未建立或執行資料庫遷移；任何遷移仍需需求方另行審核並明確批准。

基線核對：已讀取 `docs/開發與資安規則.md`，但該文件引用的 `requirements/USER_MANDATORY_REQUIREMENTS_BASELINE.md` 不在工作區；原始 baseline／digest 追溯與完整強制基線驗收因此標記 BLOCKED。此項不回溯阻止使用者明確要求的草稿實作，但不可據此宣稱完整符合規則。

## 實作支援文件

- [實作計畫](superpowers/plans/2026-12-16-nanhu-registration.md) — 以本次明確指示為範圍的程式工作分解
- [合併前審查修正計畫](superpowers/plans/2026-12-16-premerge-review-fixes.md) — 記錄 API 日誌、可信代理限流與報名重試修正及驗證狀態
- [設計模式決策](design-patterns.md) — 模組解耦、事件匯流與保存策略
- [模組開發規範](module-guidelines.md) — 模組責任、介面、權限及錯誤契約
- [異常對應表](exception-matrix.md) — 對外錯誤與內部處理方式
- [暫定選擇與待決事項](assumptions-and-open-decisions.md) — 實作假設與尚未取得的業務決策
