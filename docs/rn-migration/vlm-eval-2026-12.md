# Đo các VLM cho CoachCal trên 40 đĩa Nutrition5k: báo cáo

Ngày 06/12 đến 08/12/2026. Người làm: CoachCal. Mục tiêu: chọn model nhìn ảnh mặc định (hướng do Phương chốt
ngày 06/12/2026: Cloudflare Gemma, ở lại Workers Free, Nemotron làm dự phòng). Mọi số dưới đây là **số đo thật**
qua adapter thật trong `apps/api/src/vlm`, gọi API thật của từng provider, không gọi API trả phí.

Số từng lượt nằm trong `vlm-eval-2026-12.tsv` cạnh file này (một dòng mỗi lượt, do lệnh `export` của harness in ra).
In lại bảng từ file kết quả đầy đủ:

```sh
npx tsx scripts/rn/vlm-eval.ts selfcheck --dir <images-dir>
npx tsx scripts/rn/vlm-eval.ts report --results=<results-gate.json> --results=<results-gemini.json> --dir <images-dir>
npx tsx scripts/rn/vlm-eval.ts export --results=<results-gate.json> --results=<results-gemini.json> --out docs/rn-migration/vlm-eval-2026-12.tsv
```

## 1. Kết luận

**Gate qua.** Gemma không kém Nemotron trên cùng 120 cặp (đĩa, lần):

| Chỉ số | 120 cặp | Gemma | Nemotron | Hiệu số | Cận dưới (95%, một phía) | Gemma không kém |
|---|---|---|---|---|---|---|
| Output hợp lệ | 120 | 100,0% | 100,0% | 0,0 điểm | 0,0 điểm | có |
| Recall kcal | 120 | 76,2% | 68,5% | +7,7 điểm | −4,2 điểm | có |

Recall của Gemma cao hơn ở 33 cặp, thấp hơn ở 9 cặp, bằng nhau ở 78 cặp. Mặc định đổi thành
`@cf/google/gemma-4-26b-a4b-it` trên Cloudflare Workers AI, Nemotron làm dự phòng (PR đi kèm file này).

Quy tắc gate đã ghi vào log quyết định lúc 03:58Z ngày 06/12, trước lần gọi đầu (04:04Z). Trước đó tôi đã đọc số của
spike 29/11 và số Nemotron ngày 05/12 (10 đĩa), và cũng là người chọn chỉ số và cận dưới; quy tắc chỉ "ghi trước số
đo hôm nay", không phải trước mọi dữ liệu.

## 2. Số đo

| Model | Lượt | Output hợp lệ | Recall kcal | Recall gram | Sai gram (median, n) | Sai tổng khối lượng (median) | p50 | p95 | Max | Quá 10 s | Chi phí mỗi lượt |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `@cf/google/gemma-4-26b-a4b-it` | 120/120 | 100% | 76,2% | 76,5% | 31,6% (264) | 19,0% | 4,54 s | 10,19 s | 20,24 s | 8 | 8,1 neurons |
| `@cf/qwen/qwen3.8-27b` | 120/120 | 99,2% | 63,2% | 64,3% | 33,3% (221) | 26,9% | 5,07 s | 28,23 s | 60,01 s | 18 | 68,8 neurons |
| `nvidia/nemotron-3.5-super-vl:free` | 120/120 | 100% | 68,5% | 70,9% | 33,9% (236) | 29,0% | 1,94 s | 3,52 s | 36,63 s | 3 | 1 trong 50 lượt/ngày |
| `gemini-3.6-flash` (free) | 40 lần đầu | 25% (10/40) | | | | | | | | 27 | 1 trong 20 lượt/ngày |

- Lần duy nhất không hợp lệ: Qwen treo quá 60 s ở đĩa `dish_1560975628`, lần 2.
- Gemini chạy mới được 1 lần mỗi đĩa (20 lượt/ngày): 10 lần trả lời trong 15 s, 27 lần treo đến hạn 15 s của adapter,
  3 lần trả 503 "This model is currently experiencing high demand". Thử riêng 3.8 Flash và 3.7 Flash (2 đĩa mỗi model,
  ngay sau mốc reset): cả 4 lần treo quá 15 s. 40 lần của 3.6 Flash rải ở các khung giờ khác nhau trong 3 ngày.

Sai số kcal so với kcal thật của đĩa (chỉ các lần grounding khớp hết nhãn):

| Model | Lần | MAPE | Trung vị | MAE | Trong ±20% | Trong ±50% | Protein (trung vị) | Fat (trung vị) | Carb (trung vị) |
|---|---|---|---|---|---|---|---|---|---|
| Gemma | 108 | 34,7% | 25,1% | 109 kcal | 37% | 75% | 29,7% | 49,8% | 29,3% |
| Qwen | 95 | 35,4% | 32,0% | 118 kcal | 35% | 76% | 25,8% | 40,5% | 32,7% |
| Nemotron | 103 | 40,3% | 37,5% | 116 kcal | 36% | 69% | 31,4% | 48,7% | 37,6% |

Recall kcal theo nhóm nguyên liệu (30 lần mỗi ô):

| Nhóm | Gemma | Qwen | Nemotron |
|---|---|---|---|
| 1 nguyên liệu | 70,0% | 50,0% | 60,0% |
| 2 đến 3 nguyên liệu | 82,9% | 82,9% | 85,3% |
| 4 đến 8 nguyên liệu | 85,3% | 69,6% | 69,2% |
| Từ 9 nguyên liệu | 66,5% | 50,3% | 59,3% |

Đầu cuối qua API thật ngày 06/12 (Cloudflare làm model chính, hạn 10 s, Nemotron dự phòng, máy local):
cache lạnh 36/40 trả lời, p50 6,9 s, p95 12,6 s, max 15,7 s, 6 trong 36 quá 10 s; cache nóng 36/40 trả lời,
p50 4,1 s, p95 8,6 s, max 12,0 s. 4 lượt 502 mỗi lượt chạy là do FoodData Central từ chối truy vấn có dấu `/`
(sửa trong PR #145).

## 3. Đọc số

- **Qwen 3.8 27B không là ứng viên.** Tốn 8,5 lần neurons của Gemma (trên gói free chỉ khoảng 145 đĩa/ngày, dưới mục
  tiêu 150), p95 gấp gần 3, recall thấp hơn.
- **Gemma đủ cho 150 ảnh/ngày.** 150 lượt × 8,1 neurons = khoảng 1.200 neurons, 12% hạn mức ngày.
- **Độ trễ.** 8 lượt Gemma trên 120 quá 10 s. Với dự phòng, những lượt đó chuyển sang Nemotron (suy ra: khoảng 10 lượt
  dự phòng mỗi ngày ở 150 scan, tức khoảng 20% ngân sách ngày của OpenRouter).
- **Nemotron nhanh hơn nhưng thấy ít hơn.** p50 1,94 s so với 4,54 s; recall kcal thấp hơn 7,7 điểm, sai số kcal lớn hơn.

## 4. Cách đo

- **Đĩa.** Cùng 40 đĩa của spike 29/11 (Nutrition5k, CC BY 4.0): 4 nhóm nguyên liệu, 10 đĩa mỗi nhóm, ảnh 640×480
  chụp từ trên xuống, JPEG chất lượng 70. Mỗi đĩa có khối lượng cân thật của từng nguyên liệu.
- **Đường đo.** Ảnh đi qua `CloudflareProvider`, `OpenRouterProvider`, `GeminiProvider` với cấu hình của production
  (schema sinh từ contract, không retry khi output sai contract), rồi `VlmOutputSchema.parse`, rồi grounding trên bảng
  USDA của dataset. Cloudflare và OpenRouter quan sát đến 60 s để thấy đủ phân bố; báo cáo áp thêm ngưỡng 10 s.
  Adapter Gemini giữ hạn 15 s riêng.
- **Thứ tự.** Theo lần, rồi đĩa, rồi model: các lần gọi của một phiên luân phiên giữa các provider. Nemotron cách nhau
  3,3 s để không dính giới hạn mỗi phút.
- **Ngân sách ngày.** Provider trả 429 thì tạm dừng đến mốc 07:25 hoặc 15:25 giờ Việt Nam; giới hạn mỗi phút thì chờ
  một phút rồi gọi lại. Lượt bị từ chối vì ngân sách không tính là một lần đo.
- **Recall.** Nhãn của model khớp với nguyên liệu đã cân khi hai tên chung một từ chỉ thức ăn (sau khi bỏ từ chuẩn bị
  như "roasted", "chopped"). Nguyên liệu dưới 1 g ra khỏi mẫu số. Recall theo kcal là tỉ lệ kcal của các nguyên liệu
  được nhắc tới; một lần không có output tính là 0. Cách khớp là gần đúng và như nhau cho mọi model.
- **Gate.** Gemma không kém Nemotron khi tỉ lệ output hợp lệ và recall theo kcal của Gemma, mỗi thứ, không thấp hơn
  của Nemotron quá 1,645 lần sai số chuẩn của hiệu số tính theo từng cặp (đĩa, lần). Hiệu số được tính lại một cách
  độc lập bằng một script riêng từ file TSV, ra cùng số.

## 5. Giới hạn của số đo

- **Giờ đo khác nhau.** Gemma và Qwen chạy trong 30 phút ngày 06/12 (11:06 đến 11:35 giờ Việt Nam). Nemotron chạy làm
  ba đợt vì 50 lượt/ngày: 48 lượt ngày 06/12, 51 lượt sáng 07/12, 21 lượt sáng 08/12. Output hợp lệ và recall ít phụ
  thuộc giờ; độ trễ thì có, nên hiệu độ trễ giữa hai provider chỉ mang tính tham khảo.
- **Máy đo có load 6 đến 10** vì app khác trong lúc đo (không dừng được). Độ trễ là thời gian chờ server inference nên
  ảnh hưởng ít, chưa đo riêng.
- **Ảnh dễ.** Ảnh 640×480 chụp thẳng từ trên xuống là trường hợp dễ hơn ảnh điện thoại (nghiêng, có bóng, nhiều đĩa
  trong một khung). Chưa đo ảnh thật.
- **Grounding của dataset, không phải của production.** Sai số kcal ở mục 2 cách ly phần của model; production map
  nhãn sang FoodData Central nên thêm sai số riêng.
- **Gemini chưa đủ mẫu.** 40 lần đầu với 25% trả lời; hai lần mỗi đĩa còn lại đang chạy tiếp.

## 6. Đã kiểm trực tiếp (API, ngày 06/12/2026)

- Tài khoản Cloudflare: gói Cloudflare Free Plan, không có Workers Paid (danh sách subscription qua API).
- Catalog Workers AI: `@cf/google/gemma-4-26b-a4b-it` và `@cf/qwen/qwen3.8-27b` đều có vision; Qwen có reasoning bật
  mặc định và `chat_template_kwargs.enable_thinking=false` tắt được (khoảng 80 token ra mỗi lượt).
- OpenRouter: 429 `Rate limit exceeded: free-models-per-day` sau 50 lượt free model trong một ngày UTC; gọi lại được từ 00:25 UTC.
- Gemini free: hạn 20 lượt/ngày mỗi model, reset 00:00 giờ Thái Bình Dương (15:00 giờ Việt Nam tháng 12).
