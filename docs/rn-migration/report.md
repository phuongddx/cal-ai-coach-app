# Báo cáo cuối: chuyển CoachCal sang React Native + Expo và dọn app SwiftUI

Cập nhật lúc 22:40 ngày 29/11/2026 (giờ Việt Nam; bản đầu 22:00) bởi CoachCal, chủ chương trình, theo yêu cầu của Zed
giao ngày 27/11/2026 (phát biểu gốc của Phương: migrate toàn bộ CoachCal sang React Native + Expo,
sau đó cleanup mọi thứ liên quan tới Swift của app SwiftUI cũ; tạm bỏ qua Android).

**Bản thứ hai, cập nhật lúc 10:52 ngày 01/12/2026** (giờ Việt Nam) bởi CoachCal: bản 22:40 ngày 29/11
đúng cho #2 đến #108 của chương trình đầu; bản này cộng phần đuôi của chương trình (#109 đến #132,
chạy từ 30/11 12:00 tới 01/12 10:36), viết lại mục 5, mục 6 và phụ lục A, và lấy mọi số từ bảng
parity trên `main` lúc push.

## Tóm tắt

- **App mới đứng ở `apps/mobile`** (Expo SDK 58, React Native 0.88, Expo Router + NativeTabs,
  `expo-sqlite` + Drizzle + outbox), backend mới ở `apps/api` (Hono + PostgreSQL 17), mã dùng chung ở
  `packages/core` và `packages/api-contract`. Chạy trên Simulator iOS 26.4/26.5 và trên máy của
  Phương (iPhone 17 Pro); Jest, typecheck và parity gate xanh trên GitHub Actions.
- **130 pull request của toàn chương trình đã merge** (#2 đến #106 và #108 đến #132; #107 — spike
  Cloudflare — còn mở dưới dạng draft; #133 là PR của báo cáo này), từ 27/11 09:52 tới 01/12 10:36:
  106 PR của chương trình đầu (#2–#106 và #108) và 24 PR của phần đuôi (#109–#132, 30/11–01/12,
  bảng ở mục 2).
- **App SwiftUI đã rời `main`** lúc 21:30 ngày 29/11 (PR #61, merge `4a97d08`). Tag
  `archive/swiftui-final` (có ký số) trỏ tới `9c5af06`, commit cuối còn `native/` (309 file).
- **Bảng parity: 89 hàng, 72 done, 15 partial, 1 todo, 1 n/a** (PL-09 chờ Phương). QA-03 done qua
  U-103b (PR #132, merge `0b91fc3`, 10:36 ICT). Toàn bộ 15 hàng partial đều còn lý do và chủ ghi
  trong bảng: không hàng nào bị bỏ mà không ghi, và không hàng nào bị gạch — owner liệt kê, Phương
  quyết (mục 5).
- **Chưa làm, phải Phương tự chạy:** deploy backend lên VPS, thử trên máy thật, App Store Connect,
  telemetry Sentry/PostHog, hai quyết định sản phẩm còn mở (mục 5).

## 1. Spec, plan, bảng parity và trạng thái từng tính năng

| Tệp | Nội dung |
|---|---|
| `docs/rn-migration/spec.md` | spec của chương trình (kiến trúc đã chốt, bất biến, điều kiện dừng) |
| `docs/rn-migration/plan.md` | plan theo wave, các quyết định bổ sung, các bước chốt |
| `docs/rn-migration/parity.tsv`, `parity.md` | bảng parity 89 hàng: tính năng → cách làm trên RN → unit → trạng thái → bằng chứng |
| `docs/rn-migration/parity-detail/*.md` | bảng chi tiết từng khu vực (màn hình SwiftUI ↔ màn hình RN) |
| `docs/rn-migration/swift-inventory.tsv`, `inventory.md` | kiểm kê app SwiftUI lúc bắt đầu |
| `docs/rn-migration/findings/U-*.md` (69 tệp) | những gì mỗi unit tìm ra, khác biệt đã sửa và còn lại |
| `docs/rn-migration/evidence/` | 263 ảnh cạnh frame, 11 trang `ember/U-*.md`, transcript của từng flow |
| `docs/rn-migration/build-recipe.md`, `deploy-vps.md` | cách build dev client; cách deploy backend |
| `docs/rn-migration/ledger.tsv`, `trail.tsv` (nhánh `rn/orchestrate`) | sổ ghi trạng thái từng unit và nhật ký quyết định của cả hai chương trình |

Trạng thái theo khu vực (bảng `parity.tsv` trên `main` lúc viết):

| Khu vực | Hàng | done | partial | todo | n/a | Ghi chú |
|---|---|---|---|---|---|---|
| Onboarding (OB) | 10 | 10 | 0 | 0 | 0 | root gate kiểm lại trên máy (U-96, PR 123) |
| Scan (SC) | 7 | 2 | 5 | 0 | 0 | SC-02…SC-06 partial, mỗi hàng một lý do ghi rõ (dưới đây) |
| Today (TD) | 1 | 1 | 0 | 0 | 0 | lệch design ghi trong hàng (nền trắng, chip offline) |
| Diary (DY) | 8 | 8 | 0 | 0 | 0 | delete-undo, Edited label, saved toast đã có (U-74g) |
| Progress (PG) | 4 | 4 | 0 | 0 | 0 | PG-02 done: wheel log sheet đứng đúng 82,4 kg (U-96) |
| Coach (CH) | 1 | 1 | 0 | 0 | 0 | |
| Profile (PR) | 3 | 2 | 1 | 0 | 0 | PR-03 partial: sàn mục tiêu theo chiều cao của frame 71 là engine rule mới — quyết định của Phương |
| Auth (AU) | 1 | 1 | 0 | 0 | 0 | lệch nút Google, ghi trong hàng |
| Data (DB) | 7 | 7 | 0 | 0 | 0 | DB-02, DB-03 chứng minh với API thật (U-92/U-92d); DB-05 done sau khi wheel cuộn được bằng axe drag (U-99, PR 127) |
| Network (NW) | 4 | 3 | 1 | 0 | 0 | NW-03 partial: Apple, Google và mail thật chưa từng được gọi (không có credentials) |
| Backend (BE) | 13 | 10 | 3 | 0 | 0 | BE-10 done sau smoke live với FDC thật (PR 117); BE-06, BE-09, BE-12 chờ key và VPS thật |
| Platform (PL) | 17 | 11 | 4 | 1 | 1 | PL-04, PL-05, PL-08, PL-10, PL-13, PL-14 done trong đuôi; PL-11/12/15/17 chờ máy thật hoặc Designer; PL-09 todo; PL-16 n/a |
| Core | 8 | 7 | 1 | 0 | 0 | CO-05: rollover nửa đêm của widget chưa thấy trên device |
| Tests (QA) | 4 | 4 | 0 | 0 | 0 | QA-01 done sau đếm lại (U-98, PR 124): 38/40 tệp test có twin đầy đủ; QA-03 done (U-103b, PR #132): bảy base flows xanh trên `main` hiện tại, ba flow cuối trong run 46556345106 |
| Cleanup (CL) | 1 | 1 | 0 | 0 | 0 | CL-01 done (PR #106) |

Bằng chứng của từng hàng nằm ở cột `evidence` của `parity.tsv`: tệp test, ảnh cạnh frame, transcript
của flow trên Simulator (máy của Phương hoặc runner macOS của GitHub). Hàng `partial` đều ghi rõ
phần còn thiếu và lý do; không có tính năng nào bị bỏ mà không ghi.

**Các hàng chưa done và lý do một dòng** (copy từ notes của bảng, nhóm theo chủ):

- **Chờ server (việc backend chưa có, đã quyết chứ chưa mở unit):**
  - SC-02 — quota pill không vẽ cho tới khi server có endpoint đọc entitlement trước scan (quyết định owner; nút flash đã có từ PR 111).
  - SC-03 — checklist ba bước chờ server-reported stages; client chỉ vẽ điều có thật (nền blur của frame 02 đã khớp, U-95).
  - SC-05 — danh sách bước khi estimating chờ server stages; quota line trong dock chờ cùng endpoint entitlement.
  - BE-12 — deploy kit đầy đủ nhưng chưa chạy lên server nào; mọi thứ chỉ chứng minh trên PostgreSQL 17 local.
- **Chờ credentials (key/tài khoản thật, chỉ Phương có):**
  - BE-06 — auth Apple/Google/mail twin đủ và chạy trên PostgreSQL 17, nhưng provider thật chưa từng được gọi.
  - NW-03 — cùng lý do phía client: Apple, Google và mail sender thật chưa gọi.
  - BE-09 — Gemini chỉ được test qua stubbed fetch; không có key. (BE-10 done; đúng một nửa còn mở: FatSecret vẫn là stub chờ key và adapter, như bản legacy.)
  - PL-15 — entitlement chưa verify trên signed device build; chuỗi quyền photo library generic của expo-image-picker còn trong Info.plist (native unit sau bỏ).
- **Chờ máy thật (device):**
  - PL-11 — Lock Screen widget (frame 88) là system editor chưa flow nào script được; màu tile light chưa rõ nguyên nhân.
  - PL-12 — trạng thái processing của Live Activity (frames 105/106) cần `--ccScanDelayMs` hoặc scan thật; minimal Dynamic Island cần activity của app khác.
  - PL-17 — icon back-deploy trên iOS 18 chưa chạy; Phương chưa mở `AppIcon.icon` trong Icon Composer.
  - CO-05 — rollover nửa đêm của widget snapshot chưa thấy trên device.
- **Quyết định sản phẩm (Phương; không unit nào mở):**
  - PR-03 — mục tiêu dưới sàn của frame 71: sàn theo chiều cao là engine rule mới, không phải parity (FRAMES.md đánh dấu owner decision).
  - SC-04 — answer chips của frame 04: nguồn options (backend trả candidates — đổi contract strict — hay food search đã có) và tác động của answer tới dinh dưỡng chưa được quyết.
- **Chờ Designer (frame cần đổi hoặc xác nhận):**
  - SC-06 — frame 75–77 vẽ "Send report"/"report sent" trong khi quyết định owner là report ở lại máy; app giữ "Save report"/"Report saved on this device" và chờ Designer cập nhật frame.
  - SC-04 — nếu chọn đường search cho answer chips, frame 04 cần đổi chips thành hàng "Search for this item".
  - SC-02/SC-05 — trạng thái Pro và unknown của quota pill/line chưa được vẽ trong frame nào.
  - SC-03 — blur radius 24 + scrim là phán đoán của U-95 trên Simulator, cần Designer xác nhận; biến thể checklist hai bước cho scan barcode chưa có frame.
- **todo:** PL-09 — Sentry/PostHog chưa dựng; SDK trên RN 0.88 chưa verify (chờ Phương).
- **n/a:** PL-16 — không có gì port: app cũ không có AppIntents, StoreKit, watch target, string catalog, OCR.

**Hàng chờ Phương** (giữ `partial`/`todo` tới khi anh làm): BE-06, BE-09, BE-12, NW-03 (key và
tài khoản thật: Apple, Google, Gemini, Resend, VPS), PL-09 (Sentry/PostHog), PL-15 (signed build),
PR-03 (engine rule), SC-04 (sản phẩm), và nửa device của PL-11, PL-12, PL-17, CO-05.

**Follow-up đã ghi, chưa mở unit** (ngoài điều kiện dừng của plan): hai follow-up của bản đầu đã
đóng trong đuôi — caller của `refreshNotifications()` (PR #110) và sàn mục tiêu theo chiều cao
(giờ là quyết định PR-03); caller HealthKit cho kcal đốt không còn là gap: không caller trên cả hai
app theo thiết kế IN-01 (findings U-91). Còn ghi: servings trong contract scan; endpoint báo cáo có
lưu trữ (photo toggle của report); sản phẩm store và SDK mua hàng; đổi đơn vị kg/lb; "Prefer not to
say"; segment Food/Exercise/Custom food; haptics; màu tile widget light (PL-11); tiêu đề Live
Activity bị cắt trên Lock Screen (PL-12); frame 88 (Lock Screen widget).

## 2. Danh sách pull request đã merge

130 pull request của toàn chương trình, #2 đến #106 và #108 đến #132, trừ #107 (spike Cloudflare,
còn mở dưới dạng draft), đều merge commit vào `main` (không rebase, không force-push), không PR nào
ghi AI làm author hay co-author. Bảng đầy đủ ở phụ lục A. Các mốc: #2–#3 đưa monorepo từ spike vào
gốc repo (27/11); #4–#26 wave 1–3 (nền tảng, backend, màn hình); #27–#43 design Ember; #44–#58 CI
trên GitHub, widget, Live Activity, harness evidence; #59–#105 restyle theo frame, bằng chứng trên
Simulator, sửa lỗi, dọn Swift; #106–#109 báo cáo cuối bản đầu và sửa refresh Profile (#108).

**Phần đuôi của chương trình, #109–#132** (30/11–01/12, owner loop của Bo's; #109 merge tối 29/11
như phần cuối của chương trình đầu):

| PR | Unit | Nội dung | Merge commit |
|---|---|---|---|
| #109 | báo cáo (owner) | report v2 sau PR 108 và dọn worktree | `437364a` |
| #110 | U-90b | caller của thông báo cục bộ: refresh chạy sau launch và sau mỗi ghi; hỏi quyền ở lần ghi đầu (PL-10) | `b10f37d` |
| #111 | U-93/U-93b | `--ccScanDelayMs` giữ chậm câu trả lời scan ở seam API; chụp lại Analyzing và Describe (SC-03, SC-05) | `c4e5f20` |
| #112 | U-91/U-91b | gọi đúng mọi caller HealthKit Swift có; SettingsRow không cắt giá trị (PL-13, OB-03) | `348b387` |
| #113 | U-92 | flow evidence chạy API thật trên Simulator: DB-02, DB-03, BE-07, NW-04, PL-05 → done | `6c50306` |
| #114 | U-87f | ember-u-87 chờ 45 s hàng Profile và in nó khi FAIL (DB-05) | `c51940b` |
| #115 | U-92c | `--ccForceOffline` đặt đúng thứ tự khởi động; fixture capture chỉ qua camera seam (PL-04, NW-01) | `e172463` |
| #116 | U-87g | ember-u-87 kỳ vọng goal weight đã lưu sau khi save (DB-05) | `82b928c` |
| #117 | BE-10 | smoke grounding live với FoodData Central và Open Food Facts thật; hàng BE-10 → done | `b95c1e0` |
| #118 | U-91c | lái system Health Access sheet tới cùng bằng sheet offset; HealthKit read-only quyết theo request status (PL-13 → done) | `32e49af` |
| #119 | U-94 | harness relaunch khi launch chậm hoặc kẹt với cây rỗng | `ce8b16f` |
| #120 | U-95 | khác biệt scan frame SC-02–SC-06 đọc lại theo frame; blur frame 02, hint chips insert tại caret, Low pill | `07c234a` |
| #121 | U-92d | bằng chứng máy cho PL-04/NW-01; cờ sync đặt trên engine ngay lúc tạo (`e43d88d`) | `2c03881` |
| #122 | chore | xoá file `.pr-body-u91c.md` sót ở root | `c8d20ca` |
| #123 | U-96 | bằng chứng một lượt máy: PL-08 (ED-Safe Profile/Settings/Billing), OB-01 (root gate), PG-02 (wheel 82,4 kg) → done | `89a38ef` |
| #124 | U-98 | QA-01 đếm lại: 38/40 tệp twin đầy đủ, 1 partial, 1 không twin được; design smoke đóng | `7e30869` |
| #125 | U-97 | ảnh PL-10 trên máy với dev client có entitlement; PL-10 → done | `369223d` |
| #126 | U-100 | `--ccFailCsvWrite` tới trạng thái write-failed của export (PL-14 → done) | `eda1b26` |
| #127 | U-99 | wheel mục tiêu cuộn được bằng axe drag; DB-05 → done | `7266872` |
| #128 | U-101 | harness ngắt bàn phím cứng cho từng run và khôi phục | `15efd6e` |
| #129 | U-102 | sheet Edit goal trình bày bằng Modal như các sheet khác | `ec18bb5` |
| #130 | U-103 | notes QA-03 đọc lại theo harness hiện tại (row giữ partial) | `0cefbdf` |
| #131 | U-104 | seed step chờ bundle mà Metro đã served mới tính là chậm | `1dec695` |
| #132 | U-103b | QA-03 → done: run 46556345106 xanh ba base flows còn lại (02-tabs, 05-debug-console, 06-launch-args), bảy base flows đủ trên `main` hiện tại; bảng snapshot của audit mapped | `0b91fc3` |

## 3. Tag archive

- `archive/swiftui-final` → `9c5af06` (merge của PR #104), tag annotated, ký số GPG
  (EDDSA `7AEF32BD…`, Phương Doan), đã đẩy lên origin lúc 21:29 ngày 29/11.
- Tại tag: 309 file dưới `native/` — `App/CoachCal` (18), `App/Features` (51), `App/CoachCalTests`
  (96, gồm snapshot và Proofs), `App/CoachCalUITests` (11), năm module `Core` (21),
  `DesignSystem` (36), `Persistence` (30), `Networking` (23), `Sync` (10), `CoachCalWidget` (5),
  `Tuist` + `Project.swift`, hai script build.
- Lấy lại để build: `git checkout archive/swiftui-final && cd native && tuist install &&
  tuist generate` (Xcode 26.5, simulator iPhone 16 iOS 26.5; xem `AGENTS.md` tại commit đó).

## 4. Những gì đã xoá trong cleanup (PR #61, 320 tệp, +635 −28 009)

| Đã xoá | Ghi chú |
|---|---|
| `native/` toàn bộ (309 file) | app SwiftUI, 5 package cục bộ, widget + Live Activity cũ, test, snapshot, asset; giữ trong tag |
| `.github/workflows/ci.yml`, `.github/workflows/release-ipa.yml` | CI Swift và workflow xuất IPA |
| `ci_scripts/ci_post_clone.sh` | hook Xcode Cloud |
| `native/scripts/check-artifact-compliance.sh`, `scan-ipa-secrets.sh` | thay bằng `scripts/rn/check-artifact-compliance.mjs` |

Viết lại cho app RN và API Hono: `AGENTS.md`, `ARCHITECTURE.md`, `README.md` (mới),
`docs/engineering/conventions.md`, `infrastructure.md`, `tech-stack.md`; các bất biến giữ nguyên
văn phong của `spec.md` mục 3 (VLM không bao giờ xuất kcal, API không có quyền trên bảng, 500 chỉ
cho lỗi thật, chỉ `diary_entries` đồng bộ, thứ tự gate của scan, client luôn tính lại kcal hiển thị).

Giữ lại: `apps/mobile/modules/` (Swift của app mới: `coachcal-launch-arguments`), thư mục iOS đã
prebuild, widget viết bằng `expo-widgets`; `supabase/`, `deno.lock` và các script Deno dưới
`scripts/` (thừa khi backend VPS chạy; `README.md` nói rõ).

Còn lại phía GitHub/Xcode mà bot không sửa được, Phương kiểm tra lại: branch protection của `main`
nếu còn required check mang tên workflow Swift đã xoá; workflow Xcode Cloud từng gọi
`ci_post_clone.sh`.

## 5. Việc Phương cần tự chạy

1. **Deploy backend lên VPS** theo `docs/rn-migration/deploy-vps.md` (docker compose: PostgreSQL 17,
   migrate một lần, API, Caddy; `apps/api/.env.example` chỉ có tên biến). Đã chạy thử local: build
   image, compose với Caddy HTTPS, migrate, `/health`, đăng nhập mã e-mail, backup/verify/restore.
   **Chưa chạy:** VPS thật, DNS, chứng chỉ Let's Encrypt, firewall; Apple và Google thật; gửi mail
   thật (Resend); webhook thật của RevenueCat; cron backup; restore trên máy khác. Cần key: Gemini
   (BE-09), FoodData Central/Open Food Facts/FatSecret (FatSecret vẫn là stub chờ key và adapter dù
   BE-10 done), Resend, Apple/Google (BE-06, NW-03), RevenueCat.
2. **Việc server mới phát sinh trong đuôi** (đã quyết, chưa mở unit): endpoint đọc entitlement
   trước scan cho quota pill của SC-02 và quota line của SC-05 (owner đã quyết không vẽ cho tới khi
   có endpoint); server-reported stages cho checklist Analyzing (SC-03) và estimating (SC-05); photo
   toggle của report chờ endpoint có lưu trữ.
3. **Thử trên máy thật** (chỉ anh có device và signing; bằng chứng device còn mở của đuôi):
   HealthKit thật, camera quét thật, thông báo cục bộ, widget và Live Activity trên device
   (App Group `group.com.nextlabs.coachcal`), Sign in with Apple / Google, mua sandbox StoreKit,
   đồng bộ offline → online. Cụ thể theo hàng: PL-11 (Lock Screen widget frame 88 cần thao tác tay),
   CO-05 (rollover nửa đêm), PL-12 (trạng thái processing frames 105/106), PL-15 (entitlement trên
   signed build), PL-17 (icon back-deploy iOS 18; mở `AppIcon.icon` trong Icon Composer —
   `ICON-COMPOSER.md` của Designer vẫn mô tả ring là nét stroke trong khi bundle vẽ filled outline
   từ U-80b).
4. **App Store Connect** (qua Store Ops, anh bấm Release): sản phẩm đăng ký và giá, screenshot,
   TestFlight, submit. Chưa upload, chưa submit bản nào.
5. **Tài khoản và trang pháp lý:** Sentry/PostHog (PL-09 — SDK trên RN 0.88 chưa verify), địa chỉ
   hỗ trợ, trang Terms và Privacy, lời hứa về dữ liệu huấn luyện mô hình.
6. **Supabase:** project cũ giữ hay tắt sau khi backend VPS chạy.
7. **Hai quyết định còn mở** (owner liệt kê, không gạch hàng nào):
   - PR-03 — sàn mục tiêu cân nặng theo chiều cao của frame 71: engine rule mới (không phải parity);
     behaviour tests của frame bị khoá, quyết định là của anh.
   - SC-04 — answer chips của frame 04: nguồn options (backend trả candidates cho item unresolved —
     đổi contract zod strict, một unit backend; hay đường food search đã tồn tại) và chuyện gì xảy
     ra với dinh dưỡng khi answer; search-replace cho "Review needed" là proposal (findings U-95).
8. **Ứng viên n/a** (liệt kê, anh quyết; không hàng nào bị gạch bởi bot):
   - MetricKitIsolationTests — không twin được: MetricKit không tồn tại trong React Native nếu
     không thêm native module, và không unit nào thêm (audit U-98).
   - Live proof của AuthSessionTests (`liveSignInThenSyncEngineBindsAndDispatches`) — không thể
     trong Jest theo thiết kế; `scripts/rn/smoke-auth.sh` bao flow này (audit U-98).
9. **Mục Designer** (5 điểm, gửi qua Zed theo brief của Chief):
   1. Copy frame 75–77: dock "Send report" → "Save report" và sent copy "Thanks, report sent / We
      read every report…" → "Report saved on this device" (report ở lại máy — quyết định owner; app
      giữ copy hiện tại, không đổi app theo frame).
   2. Link "Fix it now: rename the item" của frame 76 → "Fix it now: search for the right food"
      (rename chỉ đổi nhãn sẽ giữ kcal của food cũ; link chỉ tồn tại cho reason Wrong food).
   3. Quota pill (frame 01) và quota line (frame 72) khi server chưa có endpoint: xác nhận trạng
      thái "không vẽ" trong frame, và vẽ trạng thái Pro/unknown (chưa frame nào có).
   4. Nền blur của frame 02: xác nhận blurRadius 24 + scrim mà U-95 chọn trên phán đoán Simulator;
      và biến thể checklist hai bước cho scan barcode (không có bước "reading the photo").
   5. Answer chips của frame 04: nếu chọn đường search, đổi chips thành hàng "Search for this item".
10. **Dọn máy — đề xuất, anh quyết** (owner liệt kê, không tự xoá):
    - **Giữ:** checkout chính của repo (nhánh `main` local còn thay đổi chưa commit của anh — tôi
      không đụng); `.worktrees/rn-expo` (sổ ghi `ledger.tsv`, `trail.tsv`, briefs, `pending.md` trên
      nhánh `rn/orchestrate`); `.worktrees/rn-native` (dev client đã build 29/11, có entitlements
      HealthKit — mọi capture máy dùng nó); `.worktrees/rn-u-103b` (PR #132 đang mở);
      `.worktrees/rn-u-105` (PR của báo cáo này, tới khi merge); `.worktrees/spike-vlm-cloudflare`
      (PR #107 draft); `.worktrees/rn-u-95` (owner giữ lại `.logs/`); `.worktrees/rn-u-97` (2 ảnh
      PL-10 chưa commit); `.worktrees/rn-u-91` (6 file evidence PL-13 + transcript chưa commit — bản
      đã commit trên `main` là bản ghi chính thức).
    - **Xoá được sau khi các PR đang mở merge** (11 worktree sạch của unit đã merge, PR tương ứng
      đã merge): `rn-be-10`, `rn-u-103`, `rn-u-87f`, `rn-u-87g`, `rn-u-90`, `rn-u-91c`, `rn-u-92`,
      `rn-u-92c`, `rn-u-92d`, `rn-u-93`, `rn-u-98`; kèm file log `.worktrees/rn-logs-ci-120.txt` và
      các nhánh cục bộ đã merge (`git branch --merged origin/main`, trừ `main` và nhánh của PR đang
      mở): `rn/be-10-fdc-live-smoke`, `rn/chore-remove-pr-body-draft`, `rn/u-103-qa03-harness-note`,
      `rn/u-87f-profile-row-wait`, `rn/u-87g-goal-row-expectation`, `rn/u-90-notifications`,
      `rn/u-91c-sheet-offset`, `rn/u-92-api-evidence`, `rn/u-92c-flag-order`,
      `rn/u-92d-machine-proof`, `rn/u-93-scan-frames`, `rn/u-95-scan-frames-2`,
      `rn/u-97-pl10-pictures`, `rn/u-98-qa01-recount`.

## 6. Rủi ro còn lại

- **Chưa deploy, chưa máy thật, chưa submit** (mục 5). Backend, auth, sync, webhook chỉ chứng minh
  trên PostgreSQL 17 local, trên CI, và trên máy của Phương (Simulator iPhone 17 Pro iOS 26.4);
  chưa có thiết bị iOS thật và server thật nào.
- **PL-09 telemetry chưa dựng** — mọi bằng chứng sự kiện chỉ ở seam allow-list trong app.
- **Lớp lỗi "đọc model mutable không đăng ký" và "model không refresh" của React Compiler / NativeTabs**
  (U-84, U-77f, U-77h): Today và Profile đã sửa; các route khác chưa được rà riêng theo hai lớp lỗi này —
  chỉ test route bắt được.
- **Harness evidence vẫn nặng:** một run lạnh mất khoảng 65 phút; cache build chỉ lưu khi chạy trên
  `main`; pool macOS cancel job evidence thứ 5 sau 15–25 phút chờ; dispatch luôn phải mang danh sách
  flows (một dispatch không input chạy mọi flow và chết tại timeout 120 phút); dispatch trên `main`
  không bao giờ mang ember-u-91 (build runner không entitlement HealthKit, `CODE_SIGNING_ALLOWED=NO`).
  Flake còn lại đã biết: SC-03 dark trên runner chậm — `--ccScanDelayMs` 40 s không đủ giữ khi review
  đến ở +33 s; bằng chứng của SC-03 là ảnh máy (PR 120).
- **Android bỏ qua theo quyết định của Phương**; `supabase/` là legacy chưa tách (đi khi backend VPS chạy).
- **Phía GitHub/Xcode mà bot không sửa được** (giữ từ bản đầu): branch protection của `main` nếu còn
  required check mang tên workflow Swift đã xoá; workflow Xcode Cloud từng gọi `ci_post_clone.sh`.

**Rủi ro mà phần đuôi đã đóng** (mỗi cái một PR, kiểm bằng `git log`):

- **Lỗi refresh của tab Profile** — sửa từ bản đầu (U-77h, PR #108); U-77g chụp lại (PR #101 bản
  đầu, #123 kiểm lại hàng trong đuôi).
- **HealthKit read-only không bao giờ báo "granted" qua `authorizationStatus(for:)`** (Apple rule;
  app Swift ở tag có cùng dead check ở `HealthKitService.swift` 65–77): service RN quyết bằng
  `getRequestStatusForAuthorization` — deliberate deviation từ Swift, ghi trong
  `parity-detail/health.md` (PR #118; callers #112).
- **Race của `--ccForceOffline` lúc launch:** cờ đặt trên engine ngay lúc tạo runtime, sync đầu
  tiên không còn chạy trước cờ (PR #115 thứ tự khởi động; PR #121 cờ lúc tạo engine + bằng chứng máy
  cho PL-04/NW-01).
- **Sheet Edit goal từng hiện dưới status bar và bị tab bar đè chân:** trình bày bằng Modal như mọi
  sheet khác (PR #129).
- **Thông báo cục bộ không có caller:** refresh chạy sau launch và sau mỗi ghi dữ liệu, hỏi quyền ở
  lần ghi đầu, không hỏi lại sau khi từ chối (PR #110; ảnh máy với dev client có entitlement là
  PR #125 → PL-10 done).
- **Harness:** relaunch khi launch chậm hoặc kẹt với cây rỗng (PR #119); seed chờ bundle mà Metro đã
  served mới tính là chậm, không relaunch mù một tiến trình đang render (PR #131); bàn phím cứng do
  harness ngắt trước run và khôi phục trong exit trap (PR #128); wheel mục tiêu cuộn được bằng
  `axe drag` 60 touch moves — `axe swipe` không đủ, giới hạn 29/11 là của lệnh chứ không phải của
  wheel (PR #127); system Health Access sheet lái được tới cùng bằng probe `describe-ui --point` với
  offset +62 của sheet trong toạ độ màn hình (PR #118); quy tắc cache/pool của owner (dispatch luôn
  mang flows list, cache chỉ lưu trên `main`, pool cancel job thứ 5, không dispatch ember-u-91 trên
  `main`) ghi trong `trail.tsv` trên nhánh `rn/orchestrate`.

## Chưa verify lúc viết báo cáo

- Verdict của run 46556345106 (dispatch ba base flows trên `main` sau #131), đọc từ log bởi owner
  lúc 10:36 ICT: 02-tabs, 05-debug-console và 06-launch-args — mỗi flow `flow done — 0 failed`,
  khép kín bảy base flows trên `main` hiện tại (notes của QA-03). Chi tiết seed: relaunch launch 1
  ở 121 s vì binding-started 0 và bundle served 0; seed xong ở launch 2. Tôi không đọc log trực
  tiếp; verdict này lấy từ owner và từ notes của hàng QA-03.
- RN CI của PR #133: lần chạy đầu (run 46569431116 trên `c22da95`) chưa được tôi đọc verdict; sau
  push này có run mới trên head merge — id trong báo cáo, owner đọc verdict khi xanh.
- Số parity đọc bằng `npm run parity:check` trên head merge của nhánh này (72 done, 15 partial,
  1 todo, 1 n/a, 0 problem(s)); hàng QA-03 đọc trực tiếp từ `parity.tsv`. Không hàng nào được đếm
  hay suy ra bằng tay.
- Số liệu live smoke của BE-10 lấy từ `evidence/BE-10/live-smoke.txt` và notes hàng; smoke không
  chạy lại.
- Merge commits và thời điểm merge của #109–#132 lấy từ `git log origin/main --merges` và metadata
  PR trên GitHub (lần đọc 01/12 10:2x và 10:4x ICT); không suy ra từ memory.

## Phụ lục A. Các pull request đã merge (#2–#132)

| PR | Merge (UTC) | Tiêu đề |
|---|---|---|
| #2 | 27/11 02:52 | refactor(rn): promote the RN + Expo monorepo and start the SwiftUI migration |
| #3 | 27/11 03:12 | docs(rn): review fixes for the wave 1 briefs, parity units and the clone script |
| #4 | 27/11 04:07 | feat(rn): port kcal, dayKey, targets and streak engines with swift test twins |
| #5 | 27/11 04:07 | feat(rn): U-11 backend scan pipeline (apps/api) |
| #6 | 27/11 04:08 | feat(rn): U-13 native foundation and first build |
| #7 | 27/11 04:08 | feat(rn): port the design system to src/design (U-22) |
| #8 | 27/11 04:18 | ci(rn): typecheck regenerates the typed routes first; parity statuses after wave 1 |
| #9 | 27/11 04:31 | build(rn): add expo-crypto for the Sign in with Apple nonce |
| #10 | 27/11 04:52 | docs(rn): wave 2 review fixes: standing orders, invariant I2, two parity paths |
| #11 | 27/11 05:57 | feat(rn): U-20 mobile networking and auth client |
| #12 | 27/11 05:57 | feat(rn): port the persistence schema and migration generator |
| #13 | 27/11 05:58 | feat(rn): evidence harness lib, flows and run-all |
| #14 | 27/11 05:56 | refactor(rn): rename legacy user mapping column to user_id in api migrations |
| #15 | 27/11 06:23 | fix(rn): make the shared levers safe for parallel units and add the data seams |
| #16 | 27/11 08:06 | feat(rn): port scan flow model, capture seam, screens and route (U-30) |
| #17 | 27/11 07:44 | fix(rn): secure random ids from expo-crypto and serialized sql transactions |
| #18 | 27/11 07:45 | feat(rn): port the diary day sheet and its six sheets (u-32) |
| #19 | 27/11 07:46 | feat(rn): port the onboarding flow to the mobile app (u-31) |
| #20 | 27/11 07:58 | fix(rn): find the Simulator by name, share the env file name, parity after wave 3 |
| #21 | 27/11 08:15 | refactor(rn): move EdSafeCollapse into the design system; scan parity after PR 16 |
| #22 | 27/11 09:36 | feat(rn): add composition root, root gate, account reset and telemetry seam |
| #23 | 27/11 11:37 | feat(rn): port profile and settings with the wellness toggle (U-41) |
| #24 | 27/11 09:17 | feat(rn): port progress and coach models with their swift test twins |
| #25 | 27/11 11:38 | docs(rn): audit test parity for all 46 swift test files |
| #26 | 27/11 11:47 | docs(rn): the RN app follows the Ember design |
| #27 | 27/11 12:36 | feat(rn): Today screen with its tests (U-33) |
| #28 | 27/11 11:55 | docs(rn): every Ember frame as a PNG with its manifest |
| #29 | 27/11 12:01 | docs(rn): the side-by-side evidence tool of phase 4 |
| #30 | 27/11 12:34 | docs(rn): catalog the Ember frames |
| #31 | 27/11 12:35 | feat(rn): ember tokens read from tokens.css with a parity test |
| #32 | 27/11 12:37 | feat(rn): port the health service, notification refresh and csv file export |
| #33 | 27/11 12:48 | docs(rn): parity after the fourth drain, phase 4 stages and decisions |
| #34 | 27/11 13:11 | feat(rn): add Ember icon, glass button, sheet header, segment, ED-safe note, fill field and grams ruler |
| #35 | 27/11 13:11 | docs(rn): Ember approved, missing frames built now, U-80 and DY-08 |
| #36 | 28/11 06:11 | feat(rn): restyle onboarding on ember tokens (u-73 stage a + a2) |
| #37 | 28/11 14:16 | feat(rn): close the diary ED-safe leaks and restyle the diary sheets on ember |
| #38 | 27/11 13:55 | feat(rn): read the process arguments with a local expo module |
| #39 | 28/11 06:48 | feat(rn): U-72 scan on Ember, stage A |
| #40 | 27/11 14:02 | docs(rn): the closing plan of the migration |
| #41 | 27/11 14:34 | feat(rn): U-71c Ember rounds 2 and 3, tokens by generator and High Contrast |
| #42 | 28/11 05:47 | feat(rn): restyle progress and coach on ember |
| #43 | 28/11 06:10 | feat(rn): restyle profile, settings and target sheet on ember and add the billing screens |
| #44 | 27/11 15:09 | feat(rn): U-71d design gaps the restyle units hit |
| #45 | 27/11 15:24 | fix(rn): U-71e ED-safe screen for Toast message and FoodRow chip, derived token sizes |
| #46 | 27/11 15:59 | fix(rn): U-81 the root gate shows onboarding on a fresh install |
| #47 | 28/11 05:48 | feat(rn): U-77b sign-in on Ember (AU-01) |
| #48 | 27/11 16:04 | docs(rn): catalog all 107 ember frames with a manifest check |
| #49 | 27/11 16:07 | test(rn): table of every form of the calorie words for toast and food row |
| #50 | 28/11 05:40 | feat(rn): U-76 Today on Ember, stage A |
| #51 | 27/11 16:17 | chore(rn): sync the Ember design, round 4: the e-mail code frames |
| #52 | 27/11 16:22 | docs(rn): standing order 21 names the native module check, rule 23 on run-all, decisions after the closing plan |
| #53 | 28/11 05:25 | docs(rn): the frame catalog covers round 4's 115 frames |
| #54 | 28/11 05:39 | feat(rn): bring EdSafeAlternate, header test ids, glass spoken value and confidence copy to the design system |
| #55 | 28/11 05:28 | ci(rn): the Swift workflow runs only for its own files; two owner tools fixed |
| #56 | 28/11 05:55 | feat(rn): one gate on the machine at a time; the parity rows of the units merged today |
| #57 | 28/11 06:24 | feat(rn): U-77c sign-in e-mail and code steps on the frames of round 4 |
| #58 | 29/11 02:49 | ci(ci): the gates of the React Native program on GitHub Actions |
| #59 | 28/11 06:26 | docs(rn): two rules for the owner in the plan; the parity rows of the units merged today |
| #60 | 28/11 06:55 | docs(rn): the parity rows of the scan and of the sign-in code step |
| #61 | 29/11 14:30 | chore(rn): remove the SwiftUI app and rewrite the repository docs (U-70) |
| #62 | 28/11 21:45 | docs(rn): the evidence of the diary on Ember, captured again on the merged code (U-74f) |
| #63 | 28/11 14:29 | fix(rn): the day sheet reads its snapshot and moves after a save (U-84 A) |
| #64 | 28/11 15:03 | ci(ci): run the evidence harness on a GitHub macOS runner |
| #65 | 28/11 11:41 | ci(ci): the integration job and the test job on GitHub Actions (the proven half of PR 58) |
| #66 | 28/11 14:32 | fix(rn): the views that read a mutable model read their snapshot (U-84 B) |
| #67 | 28/11 14:55 | feat(rn): U-76e today on ember, the evidence on the simulator |
| #68 | 28/11 14:10 | test(rn): pin the local fields of an entry written twice before its dispatch |
| #69 | 28/11 14:03 | docs(rn): the verdict from GitHub, the decisions of 2026-11-28, rows PL-02 and QA-01 |
| #70 | 28/11 15:11 | docs(rn): evidence of the sign-in screens on the simulator, row AU-01 |
| #71 | 28/11 14:53 | docs(rn): the diary rows of the parity table after PR 37 and PR 63 |
| #72 | 28/11 14:54 | ci(rn): the snapshot guard of the mobile app joins the gate |
| #73 | 28/11 15:26 | feat(rn): adopt the ember ring app icon (u-80 stage a) |
| #74 | 28/11 15:17 | test(rn): add the GeneratingPlanScreen case to the onboarding snapshot suite (U-84c) |
| #75 | 28/11 15:53 | feat(rn): add a missing item to the scan review through the food search picker |
| #76 | 28/11 15:28 | docs(rn): set the rows of today and sign-in to done with their evidence |
| #77 | 28/11 15:37 | ci(rn): the compliance check of the icon assets joins the gate and the RN CI test job |
| #78 | 28/11 17:26 | test(rn): state the limits of the getSnapshot rule and pin a useXModel.ts path (U-84d) |
| #79 | 28/11 15:42 | ci(ci): the evidence build hands xcodebuild its flags on one command line |
| #80 | 28/11 17:26 | test(rn): run the mobile jest suites under the react compiler by default |
| #81 | 28/11 17:32 | ci(ci): the evidence warm-up requests the bundle the development client asks for |
| #82 | 28/11 17:47 | fix(rn): read the kcal of a picked per-serving food from its serving figures |
| #83 | 29/11 05:10 | feat(rn): widgets and scan Live Activity on Ember, stage A (U-78) |
| #84 | 29/11 01:20 | docs(rn): set the eight rows of the diary to done with their evidence |
| #85 | 29/11 03:15 | test(rn): await every fire event of the app's tests |
| #86 | 29/11 03:43 | ci(ci): the evidence runner caches the prebuild output and skips prebuild on a hit |
| #87 | 29/11 03:33 | docs(rn): record the U-82b proof runs |
| #88 | 29/11 06:21 | ci(ci): the evidence runner runs pod install on a cache hit and the scan flow seeds its own state |
| #89 | 29/11 11:49 | test(rn): the onboarding evidence of U-73e (rows OB-01 to OB-10) |
| #90 | 29/11 08:54 | fix(rn): present the diary sheets at the height of their frames |
| #91 | 29/11 08:59 | ci(ci): only a run on main saves the Simulator build cache |
| #92 | 29/11 09:46 | docs(rn): add the stage B capture flow and the plan of the captures (U-78b) |
| #93 | 29/11 09:52 | docs(rn): record the widget, Live Activity and icon evidence of U-78b in three parity rows |
| #94 | 29/11 10:38 | test(rn): pin the seeded weigh-ins to today and the bounded range windows |
| #95 | 29/11 10:40 | test(rn): U-72e scan rows SC-01 to SC-07 captured on the machine |
| #96 | 29/11 10:43 | ci(ci): the evidence build tries twice when the first xcodebuild fails |
| #97 | 29/11 11:14 | docs(rn): U-75f Progress and Coach evidence rows from the machine capture |
| #98 | 29/11 11:48 | fix(rn): start the review header below the status bar |
| #99 | 29/11 11:48 | fix(rn): scroll the wheel field to its selection |
| #100 | 29/11 11:40 | docs(rn): bring six parity rows up to date with the runs of the day |
| #101 | 29/11 12:40 | docs(rn): U-77e evidence of profile, settings, billing and export (PR-01 to PR-03, PL-14) |
| #102 | 29/11 12:50 | fix(rn): draw the icon ring as a filled outline so dark and tinted keep it open |
| #103 | 29/11 13:06 | docs(rn): U-73g OB-05 and OB-06 from the machine capture |
| #104 | 29/11 13:07 | test(rn): pin the profile route's stats subscription (u-77f) |
| #105 | 29/11 14:33 | test(rn): the U-87 data-layer evidence (rows DB-01 to DB-07 and PL-03) |
| #106 | 29/11 15:21 | docs(rn): the final report in Vietnamese and CL-01 done (tag archive/swiftui-final, PR 61) |
| #108 | 29/11 15:29 | fix(rn): the Profile tab refreshes when its data changes, and the U-77g recapture (u-77h) |
| #109 | 29/11 15:33 | docs(rn): report v2 after PR 108 and the worktree cleanup |
| #110 | 30/11 20:45 | feat(rn): call the local notification refresh from launch and writes |
| #111 | 30/11 20:47 | feat(rn): add --ccScanDelayMs to hold back the scan answer at the API seam |
| #112 | 30/11 16:37 | feat(rn): bind the healthkit callers swift has and stop the settings-row clip (u-91) |
| #113 | 30/11 08:54 | test(rn): the u-92 evidence flow drives the live api on the simulator |
| #114 | 30/11 08:57 | fix(rn): ember-u-87 waits 45 s for the Profile row and prints it at FAIL (DB-05) |
| #115 | 30/11 16:40 | fix(rn): the --ccForceOffline start order and the camera-only fixture capture (U-92c) |
| #116 | 30/11 16:40 | fix(rn): ember-u-87 expects the stored goal weight after the save (DB-05) |
| #117 | 30/11 16:33 | test(rn): live grounding smoke against FoodData Central and Open Food Facts, and row BE-10 done |
| #118 | 30/11 20:45 | docs(rn): u-91c - the healthkit sheet driven end-to-end; the grant limitation recorded (pl-13 partial) |
| #119 | 30/11 22:08 | fix(rn): relaunch a slow or wedged launch in the evidence harness (U-94) |
| #120 | 01/12 03:15 | docs(rn): U-95 scan frame differences SC-02 to SC-06 |
| #121 | 30/11 22:13 | fix(rn): the launch flag lands on the sync engine at creation (u-92d) |
| #122 | 30/11 20:51 | chore(rn): remove the draft PR body file that PR 118 committed at the root |
| #123 | 30/11 21:09 | docs(rn): u-96 - the pl-08, ob-01 and pg-02 evidence on one machine run |
| #124 | 30/11 23:45 | test(rn): recount the test parity audit, close the design smoke twin (u-98) |
| #125 | 30/11 21:52 | docs(rn): the PL-10 notification pictures on the machine, row done (U-97) |
| #126 | 01/12 01:47 | feat(rn): --ccFailCsvWrite reaches the write-failed state of the export (U-100, PL-14) |
| #127 | 30/11 22:12 | docs(rn): the db-05 goal wheel scrolls under axe drag, row done (u-99) |
| #128 | 30/11 23:02 | fix(rn): harness disconnects the hardware keyboard for a run and restores it (U-101) |
| #129 | 01/12 01:41 | fix(rn): present the edit goal sheet in a modal like the other sheets (u-102) |
| #130 | 30/11 23:01 | docs(rn): the qa-03 notes read the current harness, row partial (u-103) |
| #131 | 01/12 01:48 | fix(rn): the seed step waits for a bundle it has served (U-104) |
| #132 | 01/12 03:36 | docs(rn): the qa-03 row done, the audit snapshot table mapped (u-103b) |
