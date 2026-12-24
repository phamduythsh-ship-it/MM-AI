# MM-AI

MM-AI là ứng dụng React + Vite phân tích workbook Excel bằng quy trình:

`Câu hỏi → LLM lập kế hoạch → xử lý dữ liệu xác định → xác minh kết quả → LLM giải thích`

## Kiến trúc

- `src/`: React frontend, đọc Excel trong trình duyệt bằng SheetJS.
- `shared/workbookEngine.js`: phát hiện sheet, header, kiểu dữ liệu và thực thi truy vấn thống kê.
- `server/`: backend Express bảo vệ API Key và adapter Gemini/OpenAI/Claude.
- GitHub Pages chỉ phục vụ frontend. Backend phải triển khai ở máy chủ riêng.

Không nhúng API Key vào frontend. Không có danh sách câu hỏi cứng hoặc bộ não regex trong React.

## Chạy local

1. Cài dependency:

```bash
npm install
```

2. Tạo `.env` từ `.env.example`:

```bash
cp .env.example .env
```

3. Điền `GEMINI_API_KEY` hoặc API Key nhà cung cấp khác.

4. Chạy cả web và API:

```bash
npm run dev:all
```

Frontend: `http://localhost:5173/MM-AI/`

API: `http://localhost:8787/api/health`

## Cấu hình LLM

```env
LLM_PROVIDER=gemini
LLM_MODEL=gemini-2.0-flash
GEMINI_API_KEY=...
```

Nhà cung cấp hỗ trợ:

- `gemini`: `GEMINI_API_KEY`
- `openai`: `OPENAI_API_KEY`
- `claude`: `CLAUDE_API_KEY`

Gemini 2.0 Flash thường có free tier theo hạn mức Google áp dụng. Mỗi provider và model có quota, giá API và chính sách riêng; kiểm tra bảng giá tại thời điểm triển khai.

## Build và deploy frontend

```bash
npm run build
```

Trong GitHub Actions, đặt repository variable `VITE_API_URL` bằng URL backend công khai, ví dụ `https://mm-ai-api.example.com`.

GitHub Pages cần deploy bằng Actions từ workflow `.github/workflows/pages.yml`.

Nếu `VITE_API_URL` trống, ứng dụng sẽ báo backend chưa cấu hình thay vì giả lập kết quả.

## Deploy backend

Render, Railway hoặc máy chủ Node.js đều có thể chạy:

```bash
npm install
npm run server
```

Đặt biến môi trường `LLM_PROVIDER`, `LLM_MODEL`, API Key, `CORS_ORIGIN`, `PORT` và `REQUESTS_PER_MINUTE`.

Backend không đọc toàn bộ workbook khi phân tích: frontend gửi metadata để lập kế hoạch, sau đó chỉ gửi các sheet/lần truy vấn được chọn và tối đa 5.000 dòng mỗi sheet tới endpoint execute.

## Kiểm thử

```bash
npm test
npm run build
```
