# MM-AI — Excel assistant chạy hoàn toàn trên GitHub Pages

MM-AI là ứng dụng React chạy trong trình duyệt, không có backend, API Key hoặc model AI tải ngoài. Workbook được đọc và xử lý ở máy người dùng; Web Worker giữ các phép đọc/tính toán lớn khỏi luồng giao diện.

## Cách phân tích

Ứng dụng dùng bộ phân tích ngôn ngữ local để nhận diện ý định và đối chiếu tên cột/giá trị với cấu trúc workbook. Engine Excel thực hiện truy vấn, lọc, nhóm và phép tính xác định; kết quả đi kèm sheet/dòng nguồn.

Đây **không phải LLM sinh ngôn ngữ tự do**. Vì không dùng model/API, khả năng hiểu câu hỏi có giới hạn; câu hỏi không rõ cột hoặc phép tính sẽ được báo thay vì bịa câu trả lời. Mã nguồn không huấn luyện model và không tuyên bố có khả năng suy luận của LLM.

## Chạy local

```bash
npm install
npm run dev
```

Mở URL Vite hiển thị trong terminal.

## Kiểm tra và deploy

```bash
npm test
npm run build
```

GitHub Actions workflow `.github/workflows/pages.yml` build Vite và deploy `dist` lên GitHub Pages. Không cần secrets hay biến môi trường.
