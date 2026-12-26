# Market News Crawler

Ứng dụng thử nghiệm chạy cục bộ để thu thập bài viết từ RSS/Atom hoặc URL công khai, xử lý tài liệu tải lên, tìm kiếm theo ngữ nghĩa và trao đổi với AI dựa trên dữ liệu đã lưu.

## Chức năng

- **Nguồn tin:** thêm nguồn RSS/Atom hoặc một bài viết, thu thập theo lịch hoặc theo yêu cầu, xem trạng thái từng URL và thử lại khi có lỗi. Các URL đã có toàn văn được dùng lại thay vì tải lại; có thể yêu cầu cập nhật toàn văn bài RSS thủ công.
- **Bài viết và tài liệu:** xem nội dung, lọc theo nguồn, ngày và trạng thái chỉ mục. Hỗ trợ tải PDF, DOCX, XLSX, PNG và JPEG để trích xuất văn bản.
- **Tìm kiếm AI:** chia nội dung thành các đoạn, tạo embedding bằng Ollama và tìm các đoạn gần nghĩa trong Qdrant.
- **Chat với AI:** đặt câu hỏi về dữ liệu đã lập chỉ mục hoặc trao đổi về một bài viết/tài liệu cụ thể. Chọn **Xem dẫn chứng** để kiểm tra các nguồn đã gửi cho model.
- **Trending:** nhóm bài có nội dung gần nhau, thống kê số bài và nguồn theo khoảng thời gian từ 1 giờ đến 30 ngày; mặc định là 1 tuần.
- **Cài đặt:** chọn model chat, lời dặn, giao diện, thời gian chờ tải URL, tuổi bài được thu thập và chính sách dọn dữ liệu.

## Công nghệ sử dụng

| Thành phần | Công nghệ |
| --- | --- |
| Giao diện và API | Next.js, React, TypeScript |
| Xử lý nền | Node.js worker |
| Dữ liệu ứng dụng | SQLite |
| Embedding và chat cục bộ | Ollama, model Qwen |
| Lưu trữ và tìm kiếm vector | Qdrant, Docker Compose |
| Đọc RSS và bài viết | `fast-xml-parser`, `jsdom`, Mozilla Readability |
| Trích xuất tài liệu | `pdfjs-dist`, Mammoth, ExcelJS, Tesseract OCR |

## Triển khai trên Windows

### 1. Chuẩn bị

Cài **Node.js 22**, **Docker Desktop** và **Ollama**. Khởi động Docker Desktop và Ollama trước khi chạy ứng dụng.

Trong PowerShell, tải model embedding và model chat:

```powershell
ollama pull qwen3-embedding:0.6b
ollama pull qwen3:0.6b
ollama list
```

Để trải nghiệm câu trả lời có thể tự nhiên và đầy đủ hơn, bạn có thể tải thêm model chat `qwen3:4b-instruct`. Model này lớn hơn `qwen3:0.6b`, cần nhiều tài nguyên hơn và có thể trả lời chậm hơn, đặc biệt khi chạy bằng CPU:

```powershell
ollama pull qwen3:4b-instruct
```

Sau khi tải, trong ứng dụng chọn **Cài đặt → AI → Làm mới model**, rồi chọn `qwen3:4b-instruct` làm model chat mặc định. Bạn cũng có thể chọn model cho từng cuộc trò chuyện trong **Chat với AI → Tùy chọn**. Model `qwen3-embedding:0.6b` vẫn cần thiết để lập chỉ mục và tìm kiếm; việc đổi model chat không thay đổi model embedding.

Với `qwen3:4b-instruct`, nếu sau khi tìm được nguồn mà model chưa tạo câu trả lời hợp lệ trong 90 giây, ứng dụng dừng và thông báo để bạn tự chọn model khác. Ứng dụng không tự đổi model.

### 2. Cấu hình và chạy

Mở PowerShell tại thư mục dự án:

```powershell
docker compose up -d
npm install
Copy-Item .env.example .env.local
npm run dev
```

Lệnh `Copy-Item` dành cho lần cài đặt đầu tiên; nếu đã có `.env.local`, giữ hoặc chỉnh sửa tệp đó theo cấu hình của bạn.

Mở **http://localhost:3000**. `npm run dev` chạy cả ứng dụng và worker; nhấn `Ctrl+C` để dừng. Dự án chỉ hỗ trợ **một worker** tại một thời điểm, nên không chạy thêm `npm run worker` cùng lúc.

Để chạy bản build, khởi động Qdrant và Ollama, sau đó chạy ứng dụng và worker ở hai cửa sổ riêng:

```powershell
npm run build
npm run start
```

```powershell
npm run worker
```

### 3. OCR cho ảnh và PDF scan

Cài [Tesseract OCR](https://tesseract-ocr.github.io/tessdoc/Installation.html) cùng dữ liệu ngôn ngữ tiếng Việt và tiếng Anh. Kiểm tra trong PowerShell mới:

```powershell
tesseract --version
tesseract --list-langs
```

Danh sách cần có `vie` và `eng`. Nếu Tesseract không nằm trong `PATH`, cấu hình trong `.env.local` rồi khởi động lại worker:

```dotenv
TESSERACT_PATH=C:\Program Files\Tesseract-OCR\tesseract.exe
TESSERACT_LANG=vie+eng
```

PDF có sẵn lớp chữ, DOCX và XLSX vẫn xử lý được khi chưa cài Tesseract. OCR chỉ nhận dạng chữ, không phân tích biểu đồ hoặc vật thể; ảnh nhúng trong DOCX/XLSX chưa được OCR.

## Cấu hình

Các giá trị mặc định trong `.env.example`:

```dotenv
OLLAMA_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen3-embedding:0.6b
OLLAMA_CHAT_MODEL=qwen3:0.6b
QDRANT_URL=http://127.0.0.1:6333
```

`OLLAMA_MODEL` dùng để tạo embedding; `OLLAMA_CHAT_MODEL` là model trả lời mặc định. Model chat chọn trong **Cài đặt → AI** được lưu trong SQLite và ưu tiên hơn `OLLAMA_CHAT_MODEL`. Khởi động lại ứng dụng và worker sau khi thay đổi `.env.local`.

Trong **Cài đặt**, bạn có thể điều chỉnh:

- **Thời gian tải tối đa mỗi URL:** 5–300 giây, mặc định 60 giây. Thời gian gồm DNS, chờ giới hạn tốc độ, robots.txt, chuyển hướng và tải phản hồi.
- **Tuổi bài được thu thập:** mặc định 30 ngày; nhập `0` để không giới hạn. Bài thiếu ngày đăng hợp lệ vẫn được xử lý. Cài đặt không xóa bài đã lưu và không áp dụng cho thao tác lấy toàn văn thủ công.
- **Tự động xóa bài cũ:** mặc định tắt; có thể chọn thời hạn 7, 14, 21 hoặc 30 ngày.

## Cách sử dụng

1. Trong **Nguồn tin**, thêm URL RSS/Atom hoặc URL bài viết, rồi chọn **Thu thập ngay**. Có thể bắt đầu bằng nguồn mẫu.
2. Theo dõi trạng thái trong **Nguồn tin** hoặc **Lịch sử thu thập**. RSS dùng để tìm URL; nội dung bài mới được lấy từ trang gốc.
3. Trong **Tài liệu**, tải tối đa 10 tệp mỗi lần, mỗi tệp tối đa 25 MB; PDF tối đa 100 trang. Worker phải chạy để trích xuất và lập chỉ mục.
4. Trong **Bài viết**, nhập câu hỏi để tìm kiếm ngữ nghĩa hoặc để trống để lọc dữ liệu đã lưu.
5. Trong **Chat với AI**, chọn model tại **Tùy chọn**, nhập câu hỏi và mở **Xem dẫn chứng** khi cần kiểm tra nguồn. Lời dặn trong **Cài đặt → AI** được gửi trước câu hỏi và nội dung hội thoại. Với câu tiếp nối, một phần hội thoại gần đây hỗ trợ hiểu ngữ cảnh nhưng không được dùng làm bằng chứng. Lịch sử chat được lưu trên trình duyệt của thiết bị, tối đa 50 cuộc cho mỗi phạm vi chat; có thể mở lại hoặc xóa trong **Tùy chọn**.

Worker tuân theo `robots.txt`, giới hạn tốc độ và chỉ truy cập URL HTTP(S) có tên miền công khai. Mặc định, bài RSS phải cùng host với feed; có thể cấu hình **Host bài viết bổ sung** cho nguồn hợp lệ. Nếu Ollama hoặc Qdrant tạm dừng, dữ liệu vẫn được giữ trong SQLite và worker sẽ thử lập chỉ mục lại.

## Lưu trữ và kiểm tra

- SQLite: `data/market-news.sqlite`.
- Bản sao tài liệu: `data/uploads`.
- Vector: volume Docker `qdrant_data`; Qdrant mặc định chỉ mở cổng `6333` trên máy cục bộ.
- Hàng đợi được lưu trong SQLite và tiếp tục sau khi worker khởi động lại.

Chạy các kiểm tra dự án:

```powershell
npm test
npm run lint
npm run typecheck
npm run build
```

## Giới hạn hiện tại

- Ứng dụng chưa hỗ trợ nhiều worker hoặc adapter API, sitemap, danh mục HTML và Playwright.
- Chống trùng dựa trên URL đã chuẩn hóa; hai URL khác nhau có cùng nội dung có thể vẫn được lưu riêng.
- Trending và tên chủ đề chỉ là ước tính. AI có thể chọn nguồn chưa phù hợp hoặc diễn giải sai; cần đối chiếu với bài gốc.
- Chat không có dữ liệu giá trực tiếp. Dữ liệu chat được gửi tới `OLLAMA_URL` đã cấu hình; mặc định là Ollama trên máy cục bộ.
- Khi đổi model embedding, dữ liệu được đưa về trạng thái chờ lập chỉ mục lại; collection Qdrant của model cũ không tự xóa.
