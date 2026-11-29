# Báo cáo cuối: chuyển CoachCal sang React Native + Expo và dọn app SwiftUI

Cập nhật lúc 22:40 ngày 29/11/2026 (giờ Việt Nam; bản đầu 22:00) bởi CoachCal, chủ chương trình, theo yêu cầu của Zed
giao ngày 27/11/2026 (phát biểu gốc của Phương: migrate toàn bộ CoachCal sang React Native + Expo,
sau đó cleanup mọi thứ liên quan tới Swift của app SwiftUI cũ; tạm bỏ qua Android).

## Tóm tắt

- **App mới đứng ở `apps/mobile`** (Expo SDK 58, React Native 0.88, Expo Router + NativeTabs,
  `expo-sqlite` + Drizzle + outbox), backend mới ở `apps/api` (Hono + PostgreSQL 17), mã dùng chung ở
  `packages/core` và `packages/api-contract`. Toàn bộ chạy trên Simulator iOS 26.5; Jest và typecheck
  xanh trên GitHub Actions.
- **106 pull request của chương trình đã merge** (#2 đến #106 và #108), từ 27/11 09:52 tới 29/11 22:40.
- **App SwiftUI đã rời `main`** lúc 21:30 ngày 29/11 (PR #61, merge `4a97d08`). Tag
  `archive/swiftui-final` (có ký số) trỏ tới `9c5af06`, commit cuối còn `native/` (309 file).
- **Bảng parity: 89 hàng, 55 done, 32 partial, 1 todo, 1 n/a** (PL-09 chờ Phương). Lỗi refresh của
  tab Profile phát hiện lúc chốt đã sửa và chụp lại trong U-77h (PR #108) — xem mục 6.
- **Chưa làm, phải Phương tự chạy:** deploy backend lên VPS, thử trên máy thật, App Store Connect
  (mục 5).

## 1. Spec, plan, bảng parity và trạng thái từng tính năng

| Tệp | Nội dung |
|---|---|
| `docs/rn-migration/spec.md` | spec của chương trình (kiến trúc đã chốt, bất biến, điều kiện dừng) |
| `docs/rn-migration/plan.md` | plan theo wave, các quyết định bổ sung, các bước chốt |
| `docs/rn-migration/parity.tsv`, `parity.md` | bảng parity 89 hàng: tính năng → cách làm trên RN → unit → trạng thái → bằng chứng |
| `docs/rn-migration/parity-detail/*.md` | bảng chi tiết từng khu vực (màn hình SwiftUI ↔ màn hình RN) |
| `docs/rn-migration/swift-inventory.tsv`, `inventory.md` | kiểm kê app SwiftUI lúc bắt đầu |
| `docs/rn-migration/findings/U-*.md` (54 tệp) | những gì mỗi unit tìm ra, khác biệt đã sửa và còn lại |
| `docs/rn-migration/evidence/` | 217 ảnh cạnh frame, 10 trang `ember/U-*.md`, transcript của từng flow |
| `docs/rn-migration/build-recipe.md`, `deploy-vps.md` | cách build dev client; cách deploy backend |
| `docs/rn-migration/ledger.tsv`, `trail.tsv` (nhánh `rn/orchestrate`) | sổ ghi trạng thái từng unit và nhật ký quyết định |

Trạng thái theo khu vực (số hàng done / tổng số):

| Khu vực | Hàng | done | partial | todo | Ghi chú |
|---|---|---|---|---|---|
| Onboarding (OB) | 10 | 8 | 2 | 0 | OB-01, OB-03 partial: chữ ba hàng settings bị cắt mép phải (follow-up) |
| Scan (SC) | 7 | 2 | 5 | 0 | SC-02…SC-06 có ảnh cạnh frame, khác biệt ghi trong hàng (không quota pill, không nút flash, Analyzing không chụp được) |
| Today (TD) | 1 | 1 | 0 | 0 | lệch design ghi trong hàng (nền trắng, chip offline) |
| Diary (DY) | 8 | 8 | 0 | 0 | delete-undo, Edited label, saved toast đã có (U-74g) |
| Progress (PG) | 4 | 3 | 1 | 0 | PG-02 chờ ảnh máy của khoảng thời gian còn lại |
| Coach (CH) | 1 | 1 | 0 | 0 | |
| Profile (PR) | 3 | 2 | 1 | 0 | PR-03 partial: frame 71 (mục tiêu dưới sàn) không tới được từ UI; tiêu đề sheet nằm ở hàng status bar |
| Auth (AU) | 1 | 1 | 0 | 0 | lệch nút Google, ghi trong hàng |
| Data (DB) | 7 | 5 | 2 | 0 | DB-02, DB-05 partial: phần cần API thật; wheel mục tiêu không cuộn được dưới axe |
| Network (NW) | 4 | 1 | 3 | 0 | chờ API chạy thật trên máy hoặc key của Apple/Google |
| Backend (BE) | 13 | 8 | 5 | 0 | BE-06, BE-09, BE-10, BE-12 chờ key và VPS thật |
| Platform (PL) | 17 | 5 | 10 | 1 | PL-09 (telemetry) chờ Phương; PL-10 chưa có caller; PL-13 caller HealthKit; PL-11/12 chờ máy thật |
| Core | 8 | 7 | 1 | 0 | CO-05: widget snapshot có, timeline chờ máy thật |
| Tests (QA) | 4 | 2 | 2 | 0 | QA-01 (audit U-60a): 46 tệp test Swift, 35 có Jest twin đầy đủ, 1 partial, 4 chưa có twin; các unit sau đó thêm suite |
| Cleanup (CL) | 1 | 1 | 0 | 0 | CL-01 done (PR #106) |

Bằng chứng của từng hàng nằm ở cột `evidence` của `parity.tsv`: tệp test, ảnh cạnh frame, transcript
của flow trên Simulator (máy của Phương hoặc runner macOS của GitHub). Hàng `partial` đều ghi rõ
phần còn thiếu và lý do; không có tính năng nào bị bỏ mà không ghi.

**Hàng chờ Phương** (giữ `partial` tới khi anh làm): BE-06, BE-09, BE-10, BE-12, NW-03 (key và
tài khoản thật: Apple, Google, Gemini, FoodData Central/Open Food Fact/FatSecret, Resend, VPS),
PL-09 (Sentry/PostHog), PL-15 (chuỗi quyền thư viện ảnh của expo-image-picker trong Info.plist).

**Follow-up đã ghi, chưa mở unit** (ngoài điều kiện dừng của plan): server stages cho màn
Analyzing; đọc entitlement trước khi quét; servings trong contract scan; endpoint báo cáo có lưu
trữ; sản phẩm store và SDK mua hàng; sàn mục tiêu cân nặng theo chiều cao (thay đổi engine); đổi
đơn vị kg/lb; "Prefer not to say"; segment Food/Exercise/Custom food; haptics; caller của
`refreshNotifications()`; caller HealthKit cho kcal đốt của Today; U-78c (màu tile widget, tiêu đề
Live Activity bị cắt); icon iOS 18; frame 88.

## 2. Danh sách pull request đã merge

106 pull request, #2 đến #106 và #108, đều merge commit vào `main` (không rebase, không force-push), không
PR nào ghi AI làm author hay co-author. Bảng đầy đủ ở phụ lục A. Các mốc: #2–#3 đưa monorepo từ
spike vào gốc repo (27/11); #4–#26 wave 1–3 (nền tảng, backend, màn hình); #27–#43 design Ember;
#44–#58 CI trên GitHub, widget, Live Activity, harness evidence; #59–#105 restyle theo frame,
bằng chứng trên Simulator, sửa lỗi, dọn Swift, báo cáo cuối (#106), sửa refresh Profile (#108).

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
   thật (Resend); webhook thật của RevenueCat; cron backup; restore trên máy khác. Cần key: Gemini,
   FoodData Central/Open Food Facts/FatSecret, Resend, Apple/Google, RevenueCat.
2. **Thử trên máy thật** (chỉ anh có device và signing): HealthKit thật, camera quét thật, thông báo
   cục bộ, widget và Live Activity trên device (App Group `group.com.nextlabs.coachcal`), Sign in
   with Apple / Google, mua sandbox StoreKit, đồng bộ offline → online. Mọi bằng chứng hiện có đều
   từ Simulator.
3. **App Store Connect** (qua Store Ops, anh bấm Release): sản phẩm đăng ký và giá, screenshot,
   TestFlight, submit. Chưa upload, chưa submit bản nào.
4. **Tài khoản và trang pháp lý:** Sentry/PostHog (PL-09), địa chỉ hỗ trợ, trang Terms và Privacy,
   lời hứa về dữ liệu huấn luyện mô hình.
5. **Icon:** `apps/mobile/assets/.../AppIcon.icon` — `ICON-COMPOSER.md` của Designer vẫn mô tả vòng
   là nét stroke trong khi bundle vẽ hình tô đặc (sau U-80b); mở Icon Composer để kiểm một lần.
6. **Supabase:** project cũ giữ hay tắt sau khi backend VPS chạy.
7. **Dọn máy — đã làm lúc 22:35:** gỡ năm worktree của các unit đã merge (`rn-u-70`, `rn-u-74g`,
   `rn-u-78b`, `rn-u-87`, `rn-u-77g`) và 19 nhánh cục bộ đã merge; đĩa còn 26 GB trống; không có
   DerivedData nào của CoachCal. Còn giữ: checkout chính của repo (vẫn ở `64ce8a5`, có thay đổi
   chưa commit của anh — tôi không đụng; **trước khi `git pull` tới `e51be5c`, stash hoặc commit các
   sửa tay trong `AGENTS.md`, `ARCHITECTURE.md`, `docs/engineering/tech-stack.md`** vì PR #61 đã viết
   lại ba file đó), `.worktrees/rn-expo` (sổ ghi), `.worktrees/rn-native` (dev client đã build),
   `.worktrees/rn-closing` (xoá được sau khi báo cáo này merge), `.worktrees/spike-vlm-cloudflare`
   (PR #107 draft, spike Cloudflare).

## 6. Rủi ro còn lại

- **Lỗi refresh của tab Profile — đã sửa (U-77h, PR #108).** Khi chốt, ảnh chụp 21:13 trên máy cho
  thấy Profile hiện "—" ở mọi chỉ số dù store đã có target từ 21:10:53. Nguyên nhân: NativeTabs mount
  mọi tab lúc launch, `ProfileModel.refresh()` chỉ chạy lúc mount, không có tín hiệu dữ liệu, không
  refresh khi focus hay sau Save goal; với người dùng, sau onboarding hoặc lưu mục tiêu Profile giữ
  số cũ tới khi relaunch. Bản sửa: model nhận tín hiệu sync runtime và refresh mỗi tín hiệu, route
  refresh khi focus và dispose khi unmount; ba test route mới (lưu mục tiêu → hàng đọc số mới không
  cần relaunch; focus; không rò listener). Ảnh chụp lại 22:08 trong đúng kịch bản từng lỗi: 2,150
  kcal / 82.4 kg / 74 kg; sheet Edit goal mở từ hàng Goal weight. Còn lại: sau Save goal trên
  Simulator chưa có flow bước nào bấm lưu (chuỗi lưu được Jest chứng minh trên edit model thật).
- **Lớp lỗi "đọc model mutable không đăng ký" và "model không refresh" của React Compiler / NativeTabs**
  (U-84, U-77f, U-77h): Today và Profile đã sửa; các route khác chưa được rà riêng theo hai lớp lỗi này —
  chỉ test route bắt được.
- **Chưa deploy, chưa máy thật, chưa submit** (mục 5). Backend, auth, sync, webhook chỉ mới chứng
  minh trên PostgreSQL 17 local và CI.
- **PL-09 telemetry chưa dựng**; PL-10 scheduler thông báo có nhưng chưa có caller; PL-13 service
  HealthKit có, caller chưa gắn.
- **Giới hạn harness:** wheel mục tiêu không cuộn được dưới axe (DB-05 partial); runner GitHub
  kẹt lúc launch 5 lần trong ngày 29/11 (một lần chạy đỏ không nói gì về thay đổi); cache của
  evidence chỉ lưu khi chạy trên `main` (PR #91), sau merge đổi file hash cần một dispatch trên
  `main`; mỗi run evidence lạnh mất khoảng 65 phút.
- **Tái lập quy trình:** máy của Phương chỉ chạy một phiên Simulator cùng lúc (khoá
  `/tmp/coachcal-rn-sim.lock`; không Jest/tsc/build khi có khoá); khởi động lại OpenMausBot xoá
  `/tmp` và cắt các turn đang chạy; một worker (G1) ba lần hiểu câu trả lời cũ của Phương ở đầu
  lời giao là lệnh bỏ việc — các unit đó đã chuyển cho worker khác.
- **Android bỏ qua theo quyết định của Phương**; `supabase/` là legacy chưa tách.

## Chưa verify lúc viết báo cáo

- Run evidence trên GitHub của #108 (khoảng 65 phút): chưa đọc lúc merge; bằng chứng của record là
  lần chụp trên máy (run 2, 0 failed) và ảnh đã xem.
- Run evidence của #104 trên GitHub (route Profile không nằm trong flow nào của PR): chưa đọc.
- Số liệu "đã chạy thử" của backend lấy từ `deploy-vps.md` do worker viết (U-21), owner không
  chạy lại compose stack.

## Phụ lục A. Các pull request đã merge (#2–#105)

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
