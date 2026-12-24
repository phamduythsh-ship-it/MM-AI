# MM-AI — Browser-only Excel AI

MM-AI chạy hoàn toàn trên GitHub Pages:

`Câu hỏi → open-weight model trong trình duyệt → kế hoạch phân tích → Web Worker xử lý Excel → kiểm tra kết quả → MM-AI giải thích`

## Thành phần

- React + Vite frontend.
- WebLLM chạy mô hình `Llama-3.2-1B-Instruct-q4f16_1-MLC` bằng WebGPU.
- `src/workers/excelWorker.js` đọc và xử lý Excel trong Web Worker.
- `shared/workbookEngine.js` thực thi filter, aggregate, compare, trend và truy vết nguồn.
- Không có backend, API Key hoặc provider AI bên ngoài.
- Model open-weight được tải trực tiếp từ Hugging Face và cache bởi trình duyệt.

## Yêu cầu trình duyệt

- Chrome/Edge phiên bản hỗ trợ WebGPU.
- RAM/VRAM đủ để tải mô hình khoảng 1 GB.
- Truy cập HTTPS; GitHub Pages đã đáp ứng.

Nếu WebGPU không khả dụng, ứng dụng báo lỗi rõ thay vì giả lập AI.

## Chạy local

```bash
npm install
npm run dev
```

Mở `http://localhost:5173/MM-AI/`.

## Build và deploy

```bash
npm test
npm run build
```

GitHub Actions workflow `.github/workflows/pages.yml` build và deploy thư mục `dist` lên Pages.

Không cần biến môi trường API Key.

## Giới hạn

- Mô hình 1B là bản inference trong trình duyệt, không phải mô hình riêng đã fine-tune hoàn chỉnh.
- Phép tính Excel luôn do engine xác định thực thi, không để model tự tính số.
- Fine-tuning MM-AI riêng cần huấn luyện ngoài trình duyệt bằng dữ liệu riêng, sau đó đóng gói model MLC mới.
