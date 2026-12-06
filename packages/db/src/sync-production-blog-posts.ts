import { prisma } from './index'

async function syncProductionBlogPosts() {
  console.log('🔄 Đang đồng bộ nội dung bài viết chuẩn production vào database...')

  // 1. "5 sai lầm lớn nhất của chủ studio boutique (và cách khắc phục)"
  const post1Slug = 'the-5-biggest-mistakes-boutique-studio-owners-make'
  const post1Title = '5 sai lầm lớn nhất của chủ studio boutique (và cách khắc phục)'
  const post1Excerpt =
    'Từ việc định giá sai, lỏng lẻo trong quy định hủy lịch đến phụ thuộc quá mức vào các nền tảng trung gian: Những bài học đắt giá giúp bảo vệ biên lợi nhuận và tăng trưởng bền vững cho studio.'
  const post1ContentHtml = `
<h2>1. Định giá quá thấp vì tâm lý sợ mất khách</h2>
<p>Nhiều chủ studio mới khai trương thường rơi vào cái bẫy hạ giá để thu hút khách ban đầu. Họ nghĩ rằng mức giá rẻ sẽ giúp lấp đầy lớp nhanh chóng. Tuy nhiên, việc định giá quá thấp sẽ thu hút tệp khách hàng nhạy cảm về giá – những người sẵn sàng rời đi ngay khi bạn tăng giá hoặc khi có một studio khác giảm sâu hơn.</p>
<p>Thay vì cạnh tranh bằng giá rẻ, các studio thành công tập trung vào trải nghiệm cao cấp: huấn luyện viên tận tâm, không gian tập luyện sạch sẽ, âm nhạc tuyển chọn và trải nghiệm đặt chỗ mượt mà qua ứng dụng riêng.</p>
<blockquote>Khách hàng sẵn sàng trả mức giá xứng đáng nếu họ cảm nhận được giá trị chuyển hóa về sức khỏe và trải nghiệm dịch vụ vượt trội.</blockquote>

<h2>2. Bỏ quên quy trình chuyển đổi sau buổi tập thử</h2>
<p>Một trong những lãng phí ngân sách marketing lớn nhất là đưa được khách hàng tiềm năng đến trải nghiệm buổi đầu nhưng lại không có quy trình theo dõi và chuyển đổi họ thành hội viên chính thức. Theo thống kê, nếu không liên hệ chăm sóc trong vòng 24 giờ sau buổi tập thử, tỷ lệ chuyển đổi sẽ giảm tới hơn 60%.</p>
<p>Các studio hiện đại sử dụng tin nhắn thông báo tự động để thăm hỏi cảm nhận của học viên sau buổi tập, gửi kèm ưu đãi thẻ tập dành riêng cho người mới với thời hạn ưu đãi 48 giờ để kích thích quyết định nhanh chóng.</p>

<h2>3. Vận hành bằng bảng tính thủ công thay vì tự động hóa</h2>
<p>Ghi chép số buổi tập, theo dõi ngày hết hạn thẻ và tiếp nhận lịch tập qua tin nhắn mạng xã hội là phương thức nhanh chóng dẫn đến quá tải và sai sót. Khi studio đạt quy mô trên 50 hội viên, việc quản lý bằng Excel hoặc sổ tay sẽ tiêu tốn của bạn từ 2-3 tiếng mỗi ngày chỉ cho các tác vụ vụn vặt.</p>
<p>Việc chuyển sang một nền tảng quản lý tự động giúp học viên tự đặt thảm/máy tập 24/7, tự động trừ buổi tập và kích hoạt thanh toán chuyển khoản VietQR chính xác tới từng giây mà không cần lễ tân đối soát thủ công.</p>

<h2>4. Chính sách hủy lịch lỏng lẻo làm lãng phí công suất phòng tập</h2>
<p>Đối với studio boutique với số lượng máy tập giới hạn (như Pilates Reformer 6-8 máy), mỗi chỗ trống không được sử dụng là một khoản doanh thu bị mất vĩnh viễn. Khi studio không áp dụng chính sách hủy lịch rõ ràng (ví dụ: hủy trước 12 tiếng), tình trạng hủy sát giờ hoặc không đến tập (no-show) sẽ làm mất cơ hội tập luyện của các học viên đang chờ.</p>
<p>Cơ chế danh sách chờ (waitlist) tự động sẽ ngay lập tức gửi thông báo đôn chỗ cho người tiếp theo ngay khi có học viên hủy lịch, đảm bảo lớp học luôn đạt tỷ lệ lấp đầy tối đa 100%.</p>

<h2>5. Quá lệ thuộc vào các nền tảng trung gian giảm giá</h2>
<p>Các nền tảng tổng hợp như ClassPass có thể giúp studio lấp đầy một số chỗ trống trong giai đoạn đầu, nhưng nếu biến chúng thành nguồn thu chính, bạn đang tự đặt studio vào thế rủi ro. Mức chi trả từ các nền tảng này thường chỉ bằng 30-40% giá trị thực của buổi học, đồng thời người tập thuộc về nền tảng trung gian chứ không phải khách hàng trung thành của bạn.</p>
<p>Hãy biến các nền tảng trung gian thành kênh giới thiệu ban đầu, và xây dựng kênh bán hàng trực tiếp thông qua website riêng và ứng dụng mang thương hiệu studio để giữ lại 100% doanh thu.</p>

<h2>Giải pháp: Thiết lập hệ thống vận hành tự động và kiểm soát doanh thu</h2>
<p>Để xây dựng một studio boutique phát triển bền vững và sinh lời cao, việc chuẩn hóa quy trình vận hành và ứng dụng công nghệ là yếu tố tiên quyết. STUVIN mang đến giải pháp trọn gói từ đặt lịch thông minh, thanh toán VietQR không ma sát đến chăm sóc khách hàng tự động, giúp chủ studio giải phóng thời gian và tập trung tối đa vào nâng cao chất lượng chuyên môn.</p>
`.trim()

  const post1ContentJson = {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: '1. Định giá quá thấp vì tâm lý sợ mất khách' }],
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Nhiều chủ studio mới khai trương thường rơi vào cái bẫy hạ giá để thu hút khách ban đầu. Họ nghĩ rằng mức giá rẻ sẽ giúp lấp đầy lớp nhanh chóng. Tuy nhiên, việc định giá quá thấp sẽ thu hút tệp khách hàng nhạy cảm về giá – những người sẵn sàng rời đi ngay khi bạn tăng giá hoặc khi có một studio khác giảm sâu hơn.',
          },
        ],
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Thay vì cạnh tranh bằng giá rẻ, các studio thành công tập trung vào trải nghiệm cao cấp: huấn luyện viên tận tâm, không gian tập luyện sạch sẽ, âm nhạc tuyển chọn và trải nghiệm đặt chỗ mượt mà qua ứng dụng riêng.',
          },
        ],
      },
      {
        type: 'blockquote',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Khách hàng sẵn sàng trả mức giá xứng đáng nếu họ cảm nhận được giá trị chuyển hóa về sức khỏe và trải nghiệm dịch vụ vượt trội.',
              },
            ],
          },
        ],
      },
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: '2. Bỏ quên quy trình chuyển đổi sau buổi tập thử' }],
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Một trong những lãng phí ngân sách marketing lớn nhất là đưa được khách hàng tiềm năng đến trải nghiệm buổi đầu nhưng lại không có quy trình theo dõi và chuyển đổi họ thành hội viên chính thức. Theo thống kê, nếu không liên hệ chăm sóc trong vòng 24 giờ sau buổi tập thử, tỷ lệ chuyển đổi sẽ giảm tới hơn 60%.',
          },
        ],
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Các studio hiện đại sử dụng tin nhắn thông báo tự động để thăm hỏi cảm nhận của học viên sau buổi tập, gửi kèm ưu đãi thẻ tập dành riêng cho người mới với thời hạn ưu đãi 48 giờ để kích thích quyết định nhanh chóng.',
          },
        ],
      },
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: '3. Vận hành bằng bảng tính thủ công thay vì tự động hóa' }],
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Ghi chép số buổi tập, theo dõi ngày hết hạn thẻ và tiếp nhận lịch tập qua tin nhắn mạng xã hội là phương thức nhanh chóng dẫn đến quá tải và sai sót. Khi studio đạt quy mô trên 50 hội viên, việc quản lý bằng Excel hoặc sổ tay sẽ tiêu tốn của bạn từ 2-3 tiếng mỗi ngày chỉ cho các tác vụ vụn vặt.',
          },
        ],
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Việc chuyển sang một nền tảng quản lý tự động giúp học viên tự đặt thảm/máy tập 24/7, tự động trừ buổi tập và kích hoạt thanh toán chuyển khoản VietQR chính xác tới từng giây mà không cần lễ tân đối soát thủ công.',
          },
        ],
      },
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: '4. Chính sách hủy lịch lỏng lẻo làm lãng phí công suất phòng tập' }],
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Đối với studio boutique với số lượng máy tập giới hạn (như Pilates Reformer 6-8 máy), mỗi chỗ trống không được sử dụng là một khoản doanh thu bị mất vĩnh viễn. Khi studio không áp dụng chính sách hủy lịch rõ ràng (ví dụ: hủy trước 12 tiếng), tình trạng hủy sát giờ hoặc không đến tập (no-show) sẽ làm mất cơ hội tập luyện của các học viên đang chờ.',
          },
        ],
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Cơ chế danh sách chờ (waitlist) tự động sẽ ngay lập tức gửi thông báo đôn chỗ cho người tiếp theo ngay khi có học viên hủy lịch, đảm bảo lớp học luôn đạt tỷ lệ lấp đầy tối đa 100%.',
          },
        ],
      },
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: '5. Quá lệ thuộc vào các nền tảng trung gian giảm giá' }],
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Các nền tảng tổng hợp như ClassPass có thể giúp studio lấp đầy một số chỗ trống trong giai đoạn đầu, nhưng nếu biến chúng thành nguồn thu chính, bạn đang tự đặt studio vào thế rủi ro. Mức chi trả từ các nền tảng này thường chỉ bằng 30-40% giá trị thực của buổi học, đồng thời người tập thuộc về nền tảng trung gian chứ không phải khách hàng trung thành của bạn.',
          },
        ],
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Hãy biến các nền tảng trung gian thành kênh giới thiệu ban đầu, và xây dựng kênh bán hàng trực tiếp thông qua website riêng và ứng dụng mang thương hiệu studio để giữ lại 100% doanh thu.',
          },
        ],
      },
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Giải pháp: Thiết lập hệ thống vận hành tự động và kiểm soát doanh thu' }],
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Để xây dựng một studio boutique phát triển bền vững và sinh lời cao, việc chuẩn hóa quy trình vận hành và ứng dụng công nghệ là yếu tố tiên quyết. STUVIN mang đến giải pháp trọn gói từ đặt lịch thông minh, thanh toán VietQR không ma sát đến chăm sóc khách hàng tự động, giúp chủ studio giải phóng thời gian và tập trung tối đa vào nâng cao chất lượng chuyên môn.',
          },
        ],
      },
    ],
  }

  const post1 = await prisma.blogPost.updateMany({
    where: { slug: post1Slug },
    data: {
      title: post1Title,
      excerpt: post1Excerpt,
      contentHtml: post1ContentHtml,
      content: post1ContentJson,
      seoTitle: `${post1Title} | STUVIN Blog`,
      seoDescription: post1Excerpt,
      readingTimeMinutes: 7,
      status: 'PUBLISHED',
      authorName: 'Ban biên tập STUVIN',
      updatedAt: new Date(),
    },
  })
  console.log(`✅ Đã cập nhật bài viết [${post1Slug}]: ${post1.count} record(s)`)

  // 2. "Cách chuyển đổi phần mềm studio an toàn: Cẩm nang cho studio Yoga & Pilates"
  const post2Slug = 'how-to-switch-yoga-studio-software-safely'
  const post2Title = 'Cách chuyển đổi phần mềm studio an toàn: Cẩm nang cho studio Yoga & Pilates'
  const post2Excerpt =
    'Lộ trình chuyển đổi dữ liệu hội viên, số dư thẻ tập và lịch dạy từ hệ thống cũ sang nền tảng mới mà không làm gián đoạn lịch học của học viên.'
  const post2ContentHtml = `
<h2>1. Lập kế hoạch và rà soát dữ liệu hiện tại</h2>
<p>Chuyển đổi hệ thống quản lý là một quyết định quan trọng đối với bất kỳ studio nào. Bước đầu tiên là rà soát toàn bộ danh sách học viên hiện có, các gói thẻ còn hiệu lực và lịch dạy sắp tới.</p>
<p>Hãy đảm bảo bạn đã xuất toàn bộ file Excel từ phần mềm cũ bao gồm: họ tên, số điện thoại, email, số buổi còn lại và ngày hết hạn thẻ tập.</p>

<h2>2. Thông báo minh bạch tới học viên và đội ngũ huấn luyện viên</h2>
<p>Trước ngày chuyển đổi chính thức ít nhất 7 ngày, hãy gửi thông báo qua email hoặc thông báo trực tiếp tại quầy lễ tân để học viên nắm được lộ trình chuyển đổi và cách thức tải ứng dụng mới.</p>
<blockquote>Sự minh bạch và hướng dẫn tận tình trong giai đoạn chuyển giao sẽ giúp học viên cảm thấy được tôn trọng và gắn bó hơn với studio.</blockquote>

<h2>3. Thiết lập hệ sinh thái mới và kiểm thử kỹ lưỡng</h2>
<p>Đội ngũ hỗ trợ chuyên biệt của STUVIN sẽ hỗ trợ nhập toàn bộ dữ liệu học viên và số dư buổi tập hoàn toàn miễn phí chỉ trong vòng 2-4 giờ làm việc. Sau đó, hãy tiến hành đặt thử lớp, kiểm tra cổng thanh toán VietQR và xác nhận điểm danh trước khi kích hoạt chính thức.</p>
`.trim()

  const post2 = await prisma.blogPost.updateMany({
    where: { slug: post2Slug },
    data: {
      title: post2Title,
      excerpt: post2Excerpt,
      contentHtml: post2ContentHtml,
      seoTitle: `${post2Title} | STUVIN Blog`,
      seoDescription: post2Excerpt,
      readingTimeMinutes: 5,
      status: 'PUBLISHED',
      authorName: 'Ban biên tập STUVIN',
      updatedAt: new Date(),
    },
  })
  console.log(`✅ Đã cập nhật bài viết [${post2Slug}]: ${post2.count} record(s)`)

  console.log('🎉 Đồng bộ dữ liệu PostgreSQL hoàn tất 100%!')
}

syncProductionBlogPosts()
  .catch((err) => {
    console.error('❌ Lỗi khi đồng bộ blog posts:', err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
