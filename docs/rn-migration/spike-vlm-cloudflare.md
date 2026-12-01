# Spike Cloudflare Workers AI làm VLM cho CoachCal: báo cáo

Ngày 29/11/2026. Người làm: CoachCal (adapter, harness, đo, báo cáo). Nhánh `spike/vlm-cloudflare`,
draft PR, không merge. Default `VLM_PROVIDER` không đổi: trong repo vẫn là `fixture`, cấu hình production
vẫn là `gemini`. Không user thật, không ảnh của user, không gì được deploy.

Mọi số dưới đây là **số đo thật** trên tài khoản Cloudflare của Phương, chạy tuần tự một request một lúc,
từ 21:24 đến 22:06 giờ Việt Nam ngày 29/11/2026. Số liệu từng đĩa nằm trong
`spike-vlm-cloudflare.results.json` cạnh file này; `npx tsx scripts/rn/spike-vlm-cloudflare.ts report
--results docs/rn-migration/spike-vlm-cloudflare.results.json` in lại mọi bảng ở mục 3 từ file đó.

## 1. Kết luận: không thay Gemini bằng Workers AI lúc này

Bốn tiêu chí: hai đạt, một không đạt, một chưa kết luận được vì thiếu cột so sánh.

| Tiêu chí | Mục tiêu | Số đo (`@cf/google/gemma-4-26b-a4b-it`, 40 đĩa) | Kết luận |
|---|---|---|---|
| JSON hợp lệ | 100% output qua `VlmOutputSchema` | 40/40 ngay lần đầu, cả chế độ `schema` lẫn `prompt`, không retry | **Đạt** |
| Latency | cả lượt scan dưới 5 s | p50 4,9 s, p95 11,1 s, max 44,8 s; 40% đĩa trên 5 s | **Không đạt** |
| Sai số kcal | so với mốc ghi rõ | MAPE 33%, trung vị 24% so với cân nặng thật của Nutrition5k; chưa có cột Gemini | **Chưa kết luận được** |
| Neurons mỗi ảnh | trong 10.000 neurons/ngày miễn phí | 8,3 neurons mỗi đĩa, tức khoảng 1.200 đĩa/ngày | **Đạt, dư nhiều** |

- **JSON.** `response_format: json_schema` chạy với cả hai model vision, dù trang JSON Mode của Cloudflare
  không liệt kê model nào có vision. Schema gửi đi được sinh từ chính `VlmOutputSchema` bằng zod nên không
  thể chứa key kcal.
- **Latency.** Chỉ riêng lời gọi VLM đã dùng gần hết ngân sách 5 s ở trung vị, và gấp đôi ở p95. Chưa kể
  grounding, quota và ghi DB. Với timeout 15 s của provider, 2/40 đĩa (chế độ `schema`) và 3/40 (chế độ
  `prompt`) sẽ lỗi.
- **Sai số kcal.** Không có `GEMINI_API_KEY` ở đâu (vault Work, Personal và Imported CSV của 1Password,
  các file `.env`, biến môi trường của shell), nên **không có cột Gemini trên cùng bộ ảnh**. Không có cột
  đó thì không thể nói "tệ hơn Gemini bao nhiêu". Harness đã sẵn: có key là chạy thêm một lệnh (mục 6).
- **Neurons.** 8,3 neurons mỗi đĩa ở chế độ `schema`. Vượt hạn mức free (cần gói Workers Paid) thì
  1.000 lượt tốn khoảng 8.300 neurons, tương đương $0,09.

**Khuyến nghị.**

1. Giữ Gemini làm provider mặc định. Không đổi `VLM_PROVIDER` ở production.
2. Giữ adapter và harness (đằng sau `VLM_PROVIDER=cloudflare`, mặc định không bật). Khi có
   `GEMINI_API_KEY`, chạy `--models=gemini` trên cùng 40 đĩa để có cột so sánh. Chưa có cột đó thì câu
   hỏi "thay được không" vẫn treo ở độ chính xác.
3. Nếu muốn tận dụng gói free: chỉ cho môi trường dev và staging (không tốn tiền Gemini khi test), hoặc
   làm provider dự phòng khi Gemini lỗi, với timeout ngắn. Không đặt ở đường đi chính, vì đuôi latency.
4. Không dùng `llama-4-scout` làm model escalation: chậm gấp gần 4 (p50 18 s), tốn gấp 3,7 lần
   neurons (31 mỗi đĩa) và sai hơn (MAPE 47% so với 33%).

Thứ sẽ làm tôi đổi ý:

- Cột Gemini trên cùng 40 đĩa cho MAPE cùng mức. Khi đó model không phải nút thắt, mà là cách hỏi prompt
  và ước lượng gram từ ảnh.
- Đo lại latency vào giờ khác thấy p95 dưới 3 s và không còn lần trên 15 s. Trong phiên này p50 của 17
  đĩa đầu là 3,5 s, của 23 đĩa sau là 5,0 s: độ trễ đổi theo giờ trong ngày.
- Ảnh thật từ điện thoại (rộng 1024 px, chụp nghiêng) cho sai số thấp hơn rõ. Ảnh đo ở đây chỉ 640×480,
  chụp thẳng từ trên xuống.

## 2. Cách đo

**Model và tài khoản.**

- Model chính `@cf/google/gemma-4-26b-a4b-it`: vision, function calling, reasoning, zero data
  retention; $0.10 mỗi 1M token vào, $0.30 mỗi 1M token ra. Model phụ
  `@cf/meta/llama-4-scout-17b-16e-instruct`.
- Tài khoản đang ở **Workers Free Plan**. Gói free cho 10.000 neurons mỗi ngày, reset 00:00 UTC; vượt là
  request bị lỗi, không bị tính tiền. Toàn bộ spike tiêu khoảng 3.700 neurons, 37% hạn mức một ngày.
- Token: trong hai token Cloudflare của vault Work, token dạng account-owned (tạo ở Manage Account,
  API Tokens) chạy được: liệt kê model và gọi inference OK. Token dạng user-owned (My Profile, API
  Tokens, quyền DNS, Workers, KV, R2, Access) bị lỗi 10000 Authentication error ở endpoint Workers AI,
  đúng như ghi chú của token đó (không có quyền Workers AI). Nếu muốn một token riêng cho app, tối thiểu
  cho inference qua REST là quyền **Account, Workers AI, Read** (docs ghi "Workers AI Read: grants read
  access to Workers AI"). Chưa kiểm được token chỉ có đúng quyền này, vì spike không tạo token mới.

**Ảnh.** Nutrition5k của Google Research (CC BY 4.0). 40 đĩa chọn deterministically trong 3.490 đĩa có
ảnh chụp từ trên xuống, lọc kcal từ 150 và khối lượng từ 100 g, chia đều 4 nhóm: 1 nguyên liệu, 2 đến 3,
4 đến 8, từ 9 nguyên liệu trở lên (10 đĩa mỗi nhóm). Ảnh gốc 640×480, chuyển sang JPEG chất lượng 70 bằng
`sips`, không phóng to (app gửi ảnh rộng tối đa 1024 px). Mỗi đĩa có khối lượng cân thật của từng nguyên
liệu và kcal tính từ bảng USDA của dataset.

**Đường đo.** Ảnh đi qua adapter thật (`CloudflareProvider.analyze`, gọi API qua seam fetch, không gọi
trực tiếp), rồi `VlmOutputSchema.parse`, rồi grounding, rồi `roundKcal` của repo. Mỗi đĩa chạy ở 2 chế
độ:

- `schema`: gửi `response_format: json_schema`, schema sinh từ `VlmOutputSchema`.
- `prompt`: không gửi schema, prompt ghi rõ từng key, parse và retry đúng 1 lần nếu không hợp lệ (fallback
  theo brief).

Cấu hình chung: `temperature 0`, tắt thinking (`chat_template_kwargs.enable_thinking=false`, mục 4),
`max_completion_tokens 800`, timeout 60 s để quan sát độ trễ thật (báo cáo áp thêm ngưỡng 15 s của
provider). Độ trễ đo tới byte cuối của body. Mỗi lần gọi một request, không song song.

**Grounding của spike không phải cascade FDC của production.** Nhãn của model được khớp với chính bảng
per-gram USDA của dataset (`ingredients_metadata.csv`, 554 nguyên liệu). Làm vậy để sai số kcal phản ánh
đúng phần của model (nhận diện món và ước gram), không dính nhiễu của việc map nhãn sang FDC. Kiểm tra
chính bảng: 239/240 nguyên liệu của 40 đĩa khớp (1 dòng có tên rỗng trong metadata), dựng lại kcal của đĩa
sai tối đa 1,05%.

## 3. Số đo

### 3.1 JSON hợp lệ (số lần gọi đầu của mỗi đĩa)

| Model | Chế độ | Đĩa | JSON hợp lệ | Hợp lệ với schema | Hợp lệ sau retry | Số lần retry |
|---|---|---|---|---|---|---|
| gemma | schema | 40 | 100% | 100% | 100% | 0 |
| gemma | prompt | 40 | 100% | 100% | 100% | 0 |
| scout | schema | 40 | 100% | 100% | 100% | 0 |
| scout | prompt | 40 | 100% | 98% | 100% | 1 |

Lần duy nhất không hợp lệ: scout/prompt trả `grams` bằng 0 ở một item. Retry sửa được.

### 3.2 Latency (giây, không cắt ở timeout)

| Model | Chế độ | p50 lần 1 | p95 lần 1 | Max | p50 mỗi đĩa | p95 mỗi đĩa | Trên 5 s | Trên 15 s |
|---|---|---|---|---|---|---|---|---|
| gemma | schema | 4,9 | 11,1 | 44,8 | 4,9 | 11,1 | 16/40 | 2/40 |
| gemma | prompt | 5,6 | 20,2 | 23,8 | 5,6 | 20,2 | 23/40 | 3/40 |
| scout | schema | 17,9 | 41,3 | 46,3 | 17,9 | 41,3 | 40/40 | 24/40 |
| scout | prompt | 24,4 | 36,9 | 48,1 | 24,4 | 43,2 | 40/40 | 29/40 |

Trung bình 370 token vào và 181 token ra mỗi lần gọi gemma. Riêng prompt chữ là 102 token, vậy ảnh
640×480 chiếm khoảng 270 token.

### 3.3 Sai số kcal và macro so với cân nặng thật (đĩa hợp lệ và khớp được mọi nhãn)

| Model | Chế độ | Đĩa | kcal MAPE | kcal trung vị | kcal MAE | Trong ±20% | Trong ±50% | Protein trung vị | Fat trung vị | Carb trung vị | Nhãn không khớp |
|---|---|---|---|---|---|---|---|---|---|---|---|
| gemma | schema | 37 | 33,4% | 24,1% | 102 kcal | 46% | 76% | 29,7% | 59,1% | 28,2% | 3% |
| gemma | prompt | 37 | 31,1% | 24,1% | 98 kcal | 41% | 81% | 30,1% | 53,0% | 27,0% | 4% |
| scout | schema | 38 | 46,6% | 36,4% | 140 kcal | 32% | 58% | 48,0% | 69,2% | 45,3% | 4% |
| scout | prompt | 38 | 60,0% | 40,8% | 186 kcal | 18% | 61% | 40,3% | 77,1% | 46,6% | 2% |

"Nhãn không khớp" là nhãn quá chung để ground (`sauce`, `meat`, `herbs`, `roasted vegetables`): 4 trong
137 nhãn của gemma. Tổng gram gemma ước lượng bằng 0,88 lần tổng gram cân thật, nhưng kcal lại cao hơn
trung bình 15,5%: model gộp rau và salad thành một mục, và đôi khi gán nhãn đặc kcal hơn (trứng trắng
557 g thành "mozzarella cheese 200 g").

### 3.4 Sai số kcal theo nhóm nguyên liệu (gemma, chế độ `schema`)

| Nhóm | Đĩa | MAPE | Trung vị |
|---|---|---|---|
| 1 nguyên liệu | 10 | 29,0% | 12,9% |
| 2 đến 3 nguyên liệu | 10 | 43,4% | 32,0% |
| 4 đến 8 nguyên liệu | 9 | 18,6% | 12,9% |
| Từ 9 nguyên liệu | 8 | 43,1% | 42,8% |

Để có mốc норматив: bài báo Nutrition5k báo chuyên gia dinh dưỡng nhìn ảnh ước kcal sai trung bình 41%,
người thường 53%, và model CNN huấn luyện riêng của họ đạt MAE 9,5% giá trị trung bình (bảng 3). Mẫu và
cách tính khác với spike này, nên chỉ mang tính quy chiếu.

### 3.5 Neurons

| Model | Chế độ | Số lần gọi | Trung bình mỗi lần | p95 mỗi lần | Trung bình mỗi đĩa | Đĩa mỗi ngày trong 10.000 free | Kích hoạt tier 2 |
|---|---|---|---|---|---|---|---|
| gemma | schema | 40 | 8,3 | 11,3 | 8,3 | 1.204 | 0% |
| gemma | prompt | 40 | 10,5 | 14,4 | 10,5 | 955 | 0% |
| scout | schema | 40 | 31,3 | 36,6 | 31,3 | 319 | 3% |
| scout | prompt | 41 | 36,8 | 42,9 | 37,7 | 265 | 0% |

Neurons lấy từ trường `usage.neurons` mà Workers AI trả về trong mỗi response, không phải ước tính.

### 3.6 Confidence của model không báo sai

Tương quan Spearman giữa `scanConfidence` và sai số kcal: +0,12 với gemma, −0,04 với scout (gần như
không liên quan). Đĩa sai trên 50% có `scanConfidence` trung bình 0,84, đĩa đúng trong 20% là 0,85.
Không đĩa nào trong 9 đĩa sai trên 50% (gemma) kích hoạt escalation tier 2. Với CoachCal, vốn hiện
confidence trên mọi lượt scan để khác biệt về trung thực, model này tỏ ra chắc chắn cả khi sai: đĩa trứng
cụ thể được nhận thành "macaroni and cheese, 150 g, confidence 0,9".

## 4. Vấn đề gặp phải

- **Thinking bật mặc định.** Cùng một ảnh: bật thinking 15,4 s, 715 token ra, 22,9 neurons; tắt thinking
  2,7 s, 74 token, 5,4 neurons. Adapter luôn gửi `enable_thinking=false`.
- **Không có schema thì model tự bịa key.** Chạy không `response_format` và chỉ dùng prompt gốc của
  Gemini, Gemma trả về block ```json với key `foodItems` và `item` thay vì `items` và `label`. Chế độ
  `prompt` vì thế ghi rõ tên key trong prompt; ghi rõ thì hợp lệ 100% ngay lần đầu.
- **Lần gọi đầu tiên của phiên bị treo 60 s** (timeout của harness) ở đúng ảnh mà lần sau chạy 2,8 s.
  Trong 160 bản ghi chính không tái hiện, nhưng có 5 lần gemma chạy từ 16,6 s đến 44,8 s. Chưa rõ nguyên
  nhân (nghi cold start của Workers AI, chưa kiểm được).
- **Deno ở gốc repo giờ cần cờ.** Từ khi repo có `package.json` ở gốc, lệnh `deno run --allow-all
  scripts/…` trong khối legacy của AGENTS.md hoặc báo lỗi `npm:zod` (không có node_modules), hoặc ghi
  6.759 dòng dependency của workspace npm vào `deno.lock`. Harness của spike vì thế viết bằng Node
  (`npx tsx`), chạy adapter thật ở `apps/api`.
- **`llama-4-scout`.** Chấp nhận `json_schema` qua REST nhưng chậm và tốn (mục 3). Gọi theo lệnh kiểu cũ
  (`prompt` + `image`) làm model bịa món (sushi roll, miso soup) trong 33 s; phải dùng `messages` kiểu
  OpenAI.

## 5. Spike không trả lời được gì

- **Gemini trên cùng bộ ảnh.** Thiếu key. Đây là khoảng trống lớn nhất.
- **Ảnh thật từ điện thoại.** Ảnh 640×480 chụp thẳng là trường hợp dễ hơn ảnh chụp nghiêng, có bóng, nhiều
  đĩa trong một khung.
- **Grounding FDC của production.** Spike dùng bảng của dataset; production map nhãn sang FDC sẽ thêm sai
  số riêng.
- **Token chỉ có quyền Workers AI Read.** Spike dùng token rộng của tài khoản.
- **Rate limit khi chạy song song**, hành vi với ảnh không phải đồ ăn (`isFood: false`), streaming (JSON
  Mode của Cloudflare chưa hỗ trợ streaming), và chi phí thực tế khi vượt gói free.

## 6. Đường dẫn và cách chạy lại

- Adapter: `apps/api/src/vlm/cloudflare.ts` (production) và
  `supabase/functions/_shared/vlm/cloudflare.ts` (bản Deno, cùng nội dung, khác mỗi chỗ đọc env). Bật bằng
  `VLM_PROVIDER=cloudflare`. Biến: `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`,
  `CLOUDFLARE_VLM_MODEL`, `CLOUDFLARE_VLM_ESCALATION_MODEL`, `CLOUDFLARE_VLM_JSON_MODE` (`schema` mặc
  định, hoặc `prompt`), `CLOUDFLARE_VLM_RETRY_INVALID=1`, `CLOUDFLARE_VLM_TIMEOUT_MS` (mặc định 15000).
  Adapter trả JSON nguyên bản chưa validate, caller vẫn là cổng chặn duy nhất như với Gemini.
- Test: `apps/api/src/vlm/cloudflare-provider.test.ts` (Jest) và
  `supabase/functions/tests/cloudflare-provider.test.ts` (Deno). Cả hai kiểm: schema không có key kcal,
  tier 1 và tier 2 chọn model khác nhau, retry đúng một lần, mọi lỗi API map về `UpstreamError` (502), và
  default vẫn là fixture.
- Harness: `scripts/rn/spike-vlm-cloudflare.ts`. Ảnh nằm ngoài repo (CC BY 4.0 cần ghi nguồn; script
  `fetch` tạo lại đúng 40 đĩa). Kết quả: `docs/rn-migration/spike-vlm-cloudflare.results.json` (bản đã
  bỏ text thô của model, giữ usage, độ hợp lệ và output đã parse của từng đĩa).

```sh
# 1. Tải 40 đĩa (macOS, cần sips)
npx tsx scripts/rn/spike-vlm-cloudflare.ts fetch --dir /path/nutrition5k
# 2. Chạy đo. Token đọc từ 1Password, không bao giờ ghi vào file trong repo
op run --env-file=cloudflare.env -- npx tsx scripts/rn/spike-vlm-cloudflare.ts run \
  --dir /path/nutrition5k --out results.json --models gemma,scout
# 3. Chạy lại grounding (không tốn neurons) rồi in bảng
npx tsx scripts/rn/spike-vlm-cloudflare.ts reground --dir /path/nutrition5k --out results.json
npx tsx scripts/rn/spike-vlm-cloudflare.ts report --dir /path/nutrition5k --results results.json
# 4. Khi có GEMINI_API_KEY: thêm cột Gemini trên cùng 40 đĩa
op run --env-file=gemini.env -- npx tsx scripts/rn/spike-vlm-cloudflare.ts run \
  --dir /path/nutrition5k --out results.json --models gemini
```

`cloudflare.env` giữ hai dòng `CLOUDFLARE_ACCOUNT_ID=op://Work/<item>/account_id` và
`CLOUDFLARE_API_TOKEN=op://Work/<item>/credential`.

## 7. Từng đĩa (kcal ước lượng và sai số so với kcal thật)

| Đĩa | Nhóm | kcal thật | Nguyên liệu | Gemma `schema` | Gemma `prompt` | Scout `schema` | kcal thật của từng nguyên liệu |
|---|---|---|---|---|---|---|---|
| `1557853229` | 1 ingredient | 196 | 1 | 246 (26%) | 246 (26%) | 328 (67%) | eggs 126 g |
| `1558457577` | 1 ingredient | 173 | 1 | 246 (43%) | 246 (43%) | 166 (4%) | eggs 111 g |
| `1559233102` | 1 ingredient | 184 | 1 | 178 (3%) | 178 (3%) | 296 (61%) | scrambled eggs 124 g |
| `1560961179` | 1 ingredient | 154 | 1 | 178 (16%) | 178 (16%) | 296 (92%) | scrambled eggs 104 g |
| `1562173111` | 1 ingredient | 792 | 1 | 765 (3%) | 765 (3%) | 1050 (33%) | chia seeds 163 g |
| `1562862493` | 1 ingredient | 198 | 1 | 178 (10%) | 178 (10%) | 296 (49%) | scrambled eggs 134 g |
| `1563566909` | 1 ingredient | 223 | 1 | 205 (8%) | 232 (4%) | 254 (14%) | wild rice 187 g |
| `1564589308` | 1 ingredient | 227 | 1 | 92 (59%) | 226 (0%) | 193 (15%) | roasted potatoes 161 g |
| `1565972363` | 1 ingredient | 290 | 1 | 317 (9%) | 396 (37%) | 196 (32%) | egg whites 557 g |
| `1568404850` | 1 ingredient | 158 | 1 | 336 (113%) | 271 (72%) | 500 (217%) | fried rice 100 g |
| `1557853429` | 2-3 ingredients | 330 | 3 | 410 (24%) | 484 (47%) | 374 (13%) | strawberries 57 g, eggs 126 g, yam 93 g |
| `1558639752` | 2-3 ingredients | 254 | 3 | 375 (48%) | 338 (33%) | 244 (4%) | corn on the cob 110 g, cherry tomatoes 89 g, almonds 21 g |
| `1559844951` | 2-3 ingredients | 274 | 2 | 371 (35%) | 371 (35%) | 265 (3%) | almonds 36 g, potatoes 86 g |
| `1560961059` | 2-3 ingredients | 268 | 3 | 458 (71%) | 512 (91%) | 462 (72%) | cream cheese 14 g, bagels 57 g, sweet potato 101 g |
| `1562086116` | 2-3 ingredients | 291 | 3 | 322 (11%) | 292 (0%) | 515 (77%) | berries 121 g, scrambled eggs 76 g, yam 88 g |
| `1562860045` | 2-3 ingredients | 280 | 2 | 361 (29%) | 251 (10%) | 443 (58%) | scrambled eggs 98 g, bacon 25 g |
| `1563568292` | 2-3 ingredients | 277 | 2 | 339 (23%) | 328 (19%) | 138 (50%) | corn on the cob 148 g, cheese pizza 45 g |
| `1564761457` | 2-3 ingredients | 287 | 3 | 317 (10%) | 438 (52%) | 503 (75%) | fried rice 97 g, turkey bacon 21 g, egg whites 105 g |
| `1565972384` | 2-3 ingredients | 432 | 3 | 767 (77%) | 767 (77%) | 399 (8%) | sweet potato 145 g, olive oil 4 g, egg whites 557 g |
| `1568665970` | 2-3 ingredients | 202 | 2 | 417 (106%) | 247 (22%) | 363 (80%) | cheese pizza 58 g, caesar salad 109 g |
| `1557937157` | 4-8 ingredients | 355 | 5 | 399 (12%) | 456 (28%) | 682 (92%) | strawberries 36 g, broccoli 63 g, raspberries 49 g, eggs 96 g, bacon 27 g |
| `1558722968` | 4-8 ingredients | 560 | 4 | 257 (54%) | 426 (24%) | 648 (16%) | cherry tomatoes 58 g, cauliflower 60 g, almonds 76 g, corn on the cob 90 g |
| `1560961385` | 4-8 ingredients | 250 | 4 | 297 (19%) | 297 (19%) | 397 (59%) | sweet potato 75 g, scrambled eggs 104 g, strawberries 65 g, broccoli 49 g |
| `1562605411` | 4-8 ingredients | 336 | 7 | 331 (2%) | 369 (10%) | 438 (30%) | watermelon 101 g, pepper 0 g, olive oil 2 g, brussels sprouts 47 g, scrambled eggs 147 g, sweet potato 65 g, salt 0 g |
| `1563207406` | 4-8 ingredients | 372 | 8 | 506 (36%) | 450 (21%) | 285 (23%) | scrambled eggs 68 g, pineapple 56 g, egg whites 67 g, yam 50 g, watermelon 116 g, sweet potato 50 g, grapes 30 g, olive oil 6 g |
| `1563827132` | 4-8 ingredients | 240 | 6 | 243 (1%) | 378 (57%) | 461 (92%) | cheese pizza 55 g, broccoli 28 g, squash 28 g, caesar salad 120 g, zucchini 28 g, pineapple 42 g |
| `1565107119` | 4-8 ingredients | 426 | 4 | 373 (13%) | 344 (19%) | 285 (33%) | sweet potato 115 g, scrambled eggs 86 g, olive oil 3 g, egg whites 358 g |
| `1565809080` | 4-8 ingredients | 363 | 5 | 316 (13%) | 308 (15%) | 266 (27%) | onions 56 g, cherry tomatoes 74 g, tuna 205 g, carrot 52 g, bell peppers 98 g |
| `1566849327` | 4-8 ingredients | 552 | 5 | 456 (17%) | 549 (0%) | 273 (51%) | parmesan cheese 36 g, mixed greens 70 g, avocado 47 g, olives 86 g, chicken 123 g |
| `1568666357` | 4-8 ingredients | 752 | 6 | 263 (65%, 1 nhãn chưa khớp) | 263 (65%, 1 nhãn chưa khớp) | 291 (61%) | chicken 212 g, artichokes 80 g, lettuce 190 g, broccoli 78 g, olive oil 34 g |
| `1559244546` | 9+ ingredients | 470 | 11 | 210 (55%) | 260 (45%) | 277 (41%) | salt 1 g, chard 6 g, brown rice 24 g, garlic 1 g, olive oil 5 g, rosemary 0 g, basil 0 g, chive 0 g, parsley 0 g, lemon juice 1 g, chicken 242 g |
| `1560975628` | 9+ ingredients | 348 | 17 | 548 (57%) | 637 (83%) | 413 (19%) | broccoli 13 g, hominy 5 g, olive oil 0 g, bell peppers 1 g, garlic 0 g, parsley 0 g, caesar salad 86 g, jalapenos 0 g, cabbage 7 g, wheat berry 60 g, tomatoes 5 g, chili 4 g, lime 0 g, salt 0 g, cheese pizza 43 g, lemon juice 0 g, chicken thighs 71 g |
| `1561663068` | 9+ ingredients | 333 | 11 | 413 (24%) | 413 (24%) | 441 (32%) | lime 1 g, lettuce 16 g, mixed greens 24 g, olive oil 6 g, onions 3 g, cucumbers 8 g, vinegar 3 g, pepper 0 g, salt 0 g, cheese pizza 99 g, cherry tomatoes 6 g |
| `1562183175` | 9+ ingredients | 290 | 16 | 174 (40%) | 197 (32%) | 297 (2%) | arugula 14 g, blueberries 6 g, vinegar 1 g, spinach (raw) 23 g, parsley 0 g, roasted potatoes 129 g, pepper 0 g, chard 2 g, green beans 64 g, mushroom 75 g, mustard 0 g, olive oil 6 g, almonds 1 g, salt 0 g, carrot 2 g, walnuts 0 g |
| `1562945499` | 9+ ingredients | 455 | 9 | 463 (2%) | 276 (39%) | 274 (40%) | berries 162 g, broccoli 65 g, greek yogurt 65 g, sweet potato 74 g, olive oil 3 g, grapes 62 g, chia seeds 16 g, milk 70 g, egg whites 106 g |
| `1563476646` | 9+ ingredients | 380 | 12 | 158 (58%, 2 nhãn chưa khớp) | 158 (58%, 2 nhãn chưa khớp) | 263 (31%, 3 nhãn chưa khớp) | garlic 2 g, sour cream 4 g, onions 10 g, salt 0 g, thyme 0 g, cream 4 g, olive oil 1 g, mushroom 14 g, spinach (raw) 10 g, wine 2 g, pasta 76 g, beef 96 g |
| `1564428515` | 9+ ingredients | 485 | 23 | 264 (46%) | 306 (37%) | 469 (3%) | pears 12 g, shallots 0 g, parsley 2 g, onions 7 g, cabbage 11 g, mayonnaise 2 g, pork 79 g, jalapenos 0 g, arugula 8 g, vinegar 5 g, cherry tomatoes 10 g, garlic 4 g, mixed greens 59 g, carrot 3 g, salt 1 g, mustard 1 g, lemon juice 1 g, thyme 0 g, olive oil 10 g, wheat berry 11 g, pepper 0 g, quinoa 79 g, cauliflower 173 g |
| `1565638323` | 9+ ingredients | 468 | 11 | 416 (11%, 1 nhãn chưa khớp) | 116 (75%, 2 nhãn chưa khớp) | 212 (55%, 2 nhãn chưa khớp) | salt 0 g, garlic 1 g, parsley 0 g, onions 6 g, zucchini 9 g, rosemary 1 g, olive oil 1 g, arugula 4 g, pork 134 g, brown rice 99 g, white rice 18 g |
| `1566590056` | 9+ ingredients | 816 | 19 | 759 (7%) | 759 (7%) | 836 (2%) | tomatoes 14 g, pepper 1 g, millet 28 g, vinegar 3 g, tofu 122 g, jalapenos 6 g, mustard 0 g, olive oil 11 g, bell peppers 14 g, cherry tomatoes 7 g, chicken 114 g, chard 13 g, spinach (raw) 26 g, pizza 135 g, cucumbers 7 g, onions 6 g, garlic 3 g, salt 3 g, figs 7 g |
| `1568666089` | 9+ ingredients | 276 | 21 | 590 (113%) | 521 (88%) | 611 (121%) | cheese pizza 58 g, bell peppers 2 g, tomatoes 2 g, zucchini 41 g, lemon juice 2 g, olive oil 1 g, chayote squash 41 g, jalapenos 1 g, spinach (raw) 1 g, millet 3 g, caesar salad 109 g, garlic 1 g, brussels sprouts 32 g, onions 1 g, salt 1 g, parsley 0 g, cucumbers 4 g, tatsoi 17 g, kale 4 g, pepper 2 g, chicken 13 g |

## 8. Docs đã đọc để verify

- Trang model gemma-4-26b-a4b-it (vision, reasoning, zero data retention, giá):
  https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/
- JSON Mode (danh sách model hỗ trợ, cảnh báo không đảm bảo schema, không hỗ trợ streaming):
  https://developers.cloudflare.com/workers-ai/features/json-mode/
- Pricing (10.000 neurons mỗi ngày, $0.011 mỗi 1.000 neurons khi vượt trên gói Paid, bảng neurons theo
  model): https://developers.cloudflare.com/workers-ai/platform/pricing/
- Data usage (zero data retention, no training):
  https://developers.cloudflare.com/workers-ai/platform/data-usage/
- REST API của Workers AI (tạo token):
  https://developers.cloudflare.com/workers-ai/get-started/rest-api/
- Danh sách quyền của API token (Workers AI Read):
  https://developers.cloudflare.com/fundamentals/api/reference/permissions/
- Nutrition5k (license CC BY 4.0, bố cục thư mục, định dạng metadata):
  https://github.com/google-research-datasets/Nutrition5k
- Bài báo Nutrition5k, Thames và cộng sự, CVPR 2021 (chuyên gia 41%, người thường 53%, bảng 3):
  https://arxiv.org/abs/2103.03375
