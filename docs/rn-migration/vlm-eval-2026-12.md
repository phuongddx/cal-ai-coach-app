# Đo các VLM cho CoachCal trên 40 đĩa Nutrition5k: báo cáo

Ngày 06/12/2026. Người làm: CoachCal. Mục tiêu: chọn model nhìn ảnh mặc định (quyết định của Phương ngày 06/12/2026:
Cloudflare Gemma, ở lại Workers Free, Nemotron làm dự phòng). Mọi số dưới đây là **số đo thật** qua adapter thật
trong `apps/api/src/vlm`, gọi API thật của từng provider, từ 11:06 đến 11:35 giờ Việt Nam ngày 06/12/2026 (120 lượt
mỗi model Cloudflare, 48 lượt Nemotron). Nemotron chỉ cho 50 request/ngày trên tài khoản free nên phần còn lại chạy
vào 07:25 ngày 07/12 và 08/12; bảng của Nemotron và gate viết lại khi đủ 120 lượt.

Chạy lại và in bảng:

```sh
npx tsx scripts/rn/vlm-eval.ts selfcheck --dir <images-dir>
npx tsx scripts/rn/vlm-eval.ts report --results=<results-gate.json> --dir <images-dir>
```

## 1. Cách đo

- **Đĩa.** Cùng 40 đĩa của spike 29/11 (Nutrition5k, CC BY 4.0): 4 nhóm nguyên liệu, 10 đĩa mỗi nhóm, ảnh 640×480
  chụp từ trên xuống, JPEG chất lượng 70. Mỗi đĩa có khối lượng cân thật của từng nguyên liệu.
- **Đường đo.** Ảnh đi qua `CloudflareProvider`, `OpenRouterProvider` (cấu hình đúng như production: schema sinh từ
  contract, không retry khi output sai contract), rồi `VlmOutputSchema.parse`, rồi grounding trên bảng USDA của dataset.
  Timeout quan sát 60 s để thấy đủ phân bố; báo cáo áp thêm ngưỡng 10 s của production.
- **Thứ tự.** Theo lần, rồi đĩa, rồi model: các lần gọi của một phiên luân phiên giữa các provider nên độ trễ đổi theo
  giờ không nghiêng về model nào. Mỗi provider cách nhau một khoảng tối thiểu (Nemotron 3,3 s) để không dính giới hạn
  mỗi phút.
- **Ngân sách ngày.** Provider trả 429 thì tạm dừng đến mốc 07:25 hoặc 15:25 giờ Việt Nam; giới hạn mỗi phút thì chờ
  một phút rồi gọi lại. Lượt bị từ chối vì ngân sách không tính là một lần đo.
- **Recall.** Nhãn của model khớp với nguyên liệu đã cân khi hai tên chung một từ chỉ thức ăn (sau khi bỏ từ chuẩn bị
  như "roasted", "chopped"). Nguyên liệu dưới 1 g ra khỏi mẫu số. Recall theo kcal là tỉ lệ kcal của các nguyên liệu
  được nhắc tới; một lần không có output tính là 0.
- **Gate** (ghi trước khi gọi lần đầu): Gemma không kém Nemotron khi tỉ lệ output hợp lệ và recall theo kcal của Gemma,
  mỗi thứ, không thấp hơn của Nemotron quá 1,645 lần sai số chuẩn của hiệu số tính theo từng cặp (đĩa, lần).

## 2. Số đo ngày 06/12

| Model | Lượt | Output hợp lệ | Recall kcal | Recall gram | Sai gram (median) | Sai tổng khối lượng (median) | p50 | p95 | Quá 10 s | Chi phí mỗi lượt |
|---|---|---|---|---|---|---|---|---|---|---|
| `@cf/google/gemma-4-26b-a4b-it` | 120/120 | 100% | 76,2% | 76,5% | 31,6% | 19,0% | 4,54 s | 10,19 s | 8 | 8,1 neurons |
| `@cf/qwen/qwen3.8-27b` | 120/120 | 99,2% | 63,2% | 64,3% | 33,3% | 26,9% | 5,07 s | 28,23 s | 18 | 68,8 neurons |
| `nvidia/nemotron-3.5-super-vl:free` | 48/120 | 100% | 68,0% | 70,0% | 30,7% | 27,9% | 2,02 s | 6,51 s | 2 | 1 trong 50 lượt/ngày |

Lần duy nhất không hợp lệ: Qwen treo quá 60 s ở đĩa `dish_1560975628`, lần 2.

Gate trên 48 cặp: output hợp lệ 100% so với 100%; recall kcal 74,8% so với 68,0% (cận dưới của hiệu số −6,6 điểm).
Chưa kết luận vì thiếu 72 cặp.

Sai số kcal so với kcal thật (chỉ các lần grounding khớp hết): Gemma MAPE 34,7%, trung vị 25,1% (108 lần); Qwen 35,4%
và 32,0% (95 lần); Nemotron 39,8% và 35,1% (42 lần).

## 3. Đọc số

- **Qwen 3.8 27B không là ứng viên.** Tốn 8,5 lần neurons của Gemma (trên gói free chỉ khoảng 145 đĩa/ngày, dưới mục
  tiêu 150), chậm ở p95, recall thấp hơn.
- **Gemma đủ cho 150 ảnh/ngày.** 150 lượt × 8,1 neurons = khoảng 1.200 neurons, 12% hạn mức ngày.
- **Độ trễ.** 8 lượt Gemma trên 120 quá 10 s. Với dự phòng, những lượt đó chuyển sang Nemotron (suy ra: khoảng 11 lượt
  dự phòng mỗi ngày ở 150 scan, tức 22% ngân sách ngày của OpenRouter).
- **Giới hạn.** Máy đo đang có load 6 đến 10 vì app khác; độ trễ là thời gian chờ server inference nên ảnh hưởng ít,
  chưa đo riêng. Nemotron mới chạy trong 12 phút đầu. Recall là khớp từ, gần đúng và như nhau cho mọi model.
  Ảnh 640×480 chụp thẳng là trường hợp dễ hơn ảnh điện thoại.

## 4. Đã kiểm trực tiếp (API, ngày 06/12/2026)

- Tài khoản Cloudflare: gói Cloudflare Free Plan, không có Workers Paid (danh sách subscription qua API).
- Catalog Workers AI: `@cf/google/gemma-4-26b-a4b-it` (vision, zero data retention theo trang model) và
  `@cf/qwen/qwen3.8-27b` (vision, reasoning bật mặc định; `chat_template_kwargs.enable_thinking=false` tắt được:
  khoảng 80 token ra mỗi lượt).
- OpenRouter: 429 `Rate limit exceeded: free-models-per-day` sau 50 lượt free model trong một ngày UTC.
- Gemini free: khi hết 20 lượt ngày của `gemini-3.6-flash`, lần gọi đầu treo đến khi client bỏ, lần sau trả trạng thái
  không OK, rồi mới trả 429 nêu quota.
