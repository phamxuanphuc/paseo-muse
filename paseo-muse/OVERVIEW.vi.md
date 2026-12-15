# Tài khoản Muse

Mở **Accounts (Muse)** từ thanh bên hoặc tìm Muse bằng Ctrl+K trong Paseo.
Chạy Muse Workbench bằng `npm start` ở thư mục cha của plugin. Mặc định plugin kết nối tới cổng 3001 trên máy chạy Paseo. Nếu đổi cổng, đặt `MUSE_WORKBENCH_PORT` cho daemon tương ứng.

Chọn **Thêm tài khoản**, nhập email rồi nhấn Enter hoặc bấm **Thêm tài khoản** để Chrome tự mở và điền email. Nếu đã có tài khoản, bấm **Mở Chrome trên máy chủ** ngay trên dòng tài khoản đó. Chromium mở trên màn hình máy chủ. Kết nối Remote Desktop vào cùng phiên làm việc để hoàn tất đăng nhập trên trang Muse. Paseo tự cập nhật trạng thái.

Tính năng này dùng bản Musebridge đi kèm Workbench. Với tài khoản cũ chỉ có tên hiển thị, hãy nhập email trực tiếp trong trình duyệt.

Danh sách dùng chung với web app và MCP. Có thể tìm theo tên hoặc ID, đăng nhập lại và xem số việc mà Musebridge ghi nhận trên máy này. Việc giao trực tiếp trên trang Muse nằm ngoài phạm vi đếm.

Bấm tên tài khoản đã đăng nhập để mở khung chat bên phải. Trên Paseo Web, nhấn **Enter** để gửi hoặc **Shift + Enter** để xuống dòng. Bạn cũng có thể bấm nút mũi tên để gửi. Mỗi tài khoản có một cuộc trò chuyện riêng. Khung chat hiển thị tối đa 30 lượt gần nhất của cuộc trò chuyện hiện tại. Chọn **Chat mới** rồi gửi tin nhắn để bắt đầu lại. Workbench lưu tin nhắn và phản hồi trong lịch sử công việc trên máy chủ.

Paseo hiển thị câu trả lời theo định dạng Markdown. Bấm một lựa chọn ở cuối câu trả lời mới nhất để gửi nội dung đó vào cuộc chat hiện tại. Các thao tác không có liên kết hoặc nội dung trả lời chỉ hiện để bạn xem.

Workbench dùng lịch sử Musebridge của từng tài khoản để bổ sung các lựa chọn, ảnh và video. Dữ liệu này có thể hiện chậm hơn văn bản vài giây. Tệp lấy qua Musebridge có giới hạn 32 MB mỗi tệp. Dùng Paseo Web để phát video. Nếu chỉ nhận được văn bản hoặc Muse không còn trả về dữ liệu của tin cũ, bạn vẫn đọc được phần Markdown.

### Gửi ảnh và tài liệu

Trên Paseo Web, mở chat của tài khoản, bấm kẹp giấy rồi chọn tệp trên máy đang dùng. Kiểm tra tên và dung lượng, bấm × nếu muốn bỏ một tệp. Nhập yêu cầu rồi nhấn Enter hoặc bấm nút gửi. Tệp chỉ bắt đầu tải khi gửi. Chờ tải xong trước khi đóng tab. Lịch sử lưu tên tệp để đối chiếu.

Mỗi tin nhắn nhận tối đa 10 tệp, 10 MB mỗi tệp và 30 MB tổng cộng. Musebridge nhận ảnh PNG, JPEG, WebP, GIF, tài liệu PDF, TXT và Markdown. Khả năng đọc các định dạng khác tùy thuộc Muse.

Bấm **Kiểm tra kết nối** để kiểm tra các tài khoản đang rảnh. Tài khoản lỗi nằm cuối danh sách, trong nhóm **Lỗi kết nối**. Kiểm tra lại sau khi mạng phục hồi. Tài khoản cần đăng nhập có trạng thái riêng. Mỗi dòng hiện tên các skill văn bản đã gán qua MCP.

### Trả lời một tin nhắn

Bấm mũi tên cạnh tin của bạn hoặc cạnh tên Muse. Kiểm tra đoạn trích phía trên ô soạn rồi nhập câu trả lời và nhấn Enter. Bấm × để bỏ trích dẫn mà vẫn giữ bản nháp. Workbench gửi tối đa 2.000 ký tự từ tin gốc cùng câu hỏi mới trong cuộc trò chuyện hiện tại. Tệp gốc không được gửi lại.

Trong Settings → Plugins → Muse Accounts, dùng công tắc Muse Workbench MCP để bật hoặc tắt yêu cầu từ các máy khách MCP đã đăng ký. Tắt MCP không dừng việc đang chạy. Các thiết bị kết nối cùng máy chủ dùng chung cài đặt. Workbench lưu lịch sử trong SQLite. Nội dung yêu cầu, hướng dẫn và tệp được gửi đến Muse. Công cụ MCP chuyển kết quả về ứng dụng AI đang sử dụng.
