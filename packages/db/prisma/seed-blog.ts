import { prisma } from '../src/index.js'

const SEED_CATEGORIES = [
  { name: 'Other', slug: 'other', description: 'Các bài viết và chủ đề khác về quản lý studio.', sortOrder: 1 },
  { name: 'Industry Trends', slug: 'industry-trends', description: 'Xu hướng mới nhất của ngành fitness & boutique studio toàn cầu.', sortOrder: 2 },
  { name: 'Partners', slug: 'partners', description: 'Đối tác chiến lược và chương trình hợp tác của STUVIN.', sortOrder: 3 },
  { name: 'Growth', slug: 'growth', description: 'Chiến lược tìm kiếm, chăm sóc và giữ chân hội viên bền vững.', sortOrder: 4 },
  { name: 'Studio Management', slug: 'studio-management', description: 'Bí quyết và giải pháp tối ưu vận hành studio thể hình, yoga & pilates.', sortOrder: 5 },
  { name: 'Opening Studios', slug: 'opening-studios', description: 'Cẩm nang từ A-Z cho người chuẩn bị khởi nghiệp mở studio.', sortOrder: 6 },
  { name: 'Product', slug: 'product', description: 'Cập nhật tính năng và công nghệ mới từ STUVIN.', sortOrder: 7 },
]

const SEED_TAGS = [
  { name: 'Pilates', slug: 'pilates' },
  { name: 'Yoga', slug: 'yoga' },
  { name: 'Studio Growth', slug: 'studio-growth' },
  { name: 'Mindbody', slug: 'mindbody' },
  { name: 'Pricing', slug: 'pricing' },
  { name: 'VietQR', slug: 'vietqr' },
  { name: 'Waitlist', slug: 'waitlist' },
  { name: 'Lagree', slug: 'lagree' },
  { name: 'Reformer', slug: 'reformer' },
  { name: 'Automation', slug: 'automation' },
]

const BLOG_PERMISSIONS = [
  { key: 'blog.read', name: 'Xem bài viết & cấu hình Blog', category: 'CONTENT' },
  { key: 'blog.create', name: 'Tạo bài viết & danh mục Blog', category: 'CONTENT' },
  { key: 'blog.edit', name: 'Chỉnh sửa bài viết Blog', category: 'CONTENT' },
  { key: 'blog.publish', name: 'Xuất bản & Lên lịch bài viết Blog', category: 'CONTENT' },
  { key: 'blog.delete', name: 'Xóa bài viết Blog', category: 'CONTENT' },
  { key: 'blog.settings', name: 'Cài đặt danh mục & API Keys Blog', category: 'CONTENT' },
]

export async function seedBlog() {
  console.log('📝 Seeding Blog CMS data...')

  // 1. Seed Categories
  const categoryMap = new Map<string, string>()
  for (const cat of SEED_CATEGORIES) {
    const record = await prisma.blogCategory.upsert({
      where: { slug: cat.slug },
      update: { name: cat.name, description: cat.description, sortOrder: cat.sortOrder, isActive: true },
      create: cat,
    })
    categoryMap.set(cat.slug, record.id)
  }
  console.log(`✅ Seeded ${categoryMap.size} Blog Categories`)

  // 2. Seed Tags
  const tagMap = new Map<string, string>()
  for (const t of SEED_TAGS) {
    const record = await prisma.blogTag.upsert({
      where: { slug: t.slug },
      update: { name: t.name },
      create: t,
    })
    tagMap.set(t.slug, record.id)
  }
  console.log(`✅ Seeded ${tagMap.size} Blog Tags`)

  // 3. Seed Platform Permissions for Blog
  for (const p of BLOG_PERMISSIONS) {
    await prisma.platformPermission.upsert({
      where: { key: p.key },
      update: { name: p.name, category: p.category },
      create: p,
    })
  }
  console.log(`✅ Seeded ${BLOG_PERMISSIONS.length} Blog Platform Permissions`)

  // Assign to SUPER_ADMIN role if exists
  const superAdminRole = await prisma.platformRole.findUnique({ where: { name: 'SUPER_ADMIN' } })
  if (superAdminRole) {
    for (const p of BLOG_PERMISSIONS) {
      const perm = await prisma.platformPermission.findUnique({ where: { key: p.key } })
      if (perm) {
        await prisma.platformRolePermission.upsert({
          where: { roleId_permissionId: { roleId: superAdminRole.id, permissionId: perm.id } },
          update: {},
          create: { roleId: superAdminRole.id, permissionId: perm.id },
        }).catch(() => {})
      }
    }
  }

  // 4. Seed Seed Articles
  const adminUser = await prisma.user.findFirst({ where: { isSuperAdmin: true } })
  const authorId = adminUser?.id ?? null
  const authorName = adminUser?.name ?? 'STUVIN Editorial'

  const sampleArticles = [
    {
      title: 'bsport vs Mindbody: Switch to the modern alternative',
      slug: 'bsport-vs-mindbody-switch-to-modern-alternative',
      categorySlug: 'product',
      excerpt: 'So sánh chuyên sâu giữa nền tảng phần mềm thế hệ mới và các giải pháp cồng kềnh truyền thống cho studio boutique.',
      isFeatured: true,
      featuredImage: '/images/1-hero-mindbody.jpg',
      featuredImageAlt: 'Nữ quản lý studio làm việc trên laptop tại studio hiện đại',
      publishedAt: new Date('2025-07-11T09:00:00Z'),
      status: 'PUBLISHED' as const,
      readingTimeMinutes: 6,
      tags: ['mindbody', 'pricing', 'studio-growth'],
      content: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Tại sao các studio hàng đầu đang chuyển đổi?' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Trong nhiều năm, Mindbody từng là sự lựa chọn mặc định của các phòng tập. Tuy nhiên, mức phí ẩn ngày càng tăng, giao diện phức tạp và thiếu khả năng tùy biến thương hiệu riêng đã khiến nhiều chủ studio tìm kiếm giải pháp hiện đại hơn.' }] },
          { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: '1. Trải nghiệm đặt lịch không ma sát' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Học viên chỉ cần 2 lượt chạm để đặt chỗ và thanh toán tức thì qua VietQR tự động, thay vì phải trải qua nhiều bước xác thực phức tạp.' }] },
          { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: '2. Không thu phí phần trăm trên doanh thu' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'STUVIN áp dụng biểu phí minh bạch cố định hàng tháng, không tính 2-4% phí giao dịch như các hệ thống cũ.' }] },
        ]
      },
      contentHtml: '<h2>Tại sao các studio hàng đầu đang chuyển đổi?</h2><p>Trong nhiều năm, Mindbody từng là sự lựa chọn mặc định của các phòng tập. Tuy nhiên, mức phí ẩn ngày càng tăng, giao diện phức tạp và thiếu khả năng tùy biến thương hiệu riêng đã khiến nhiều chủ studio tìm kiếm giải pháp hiện đại hơn.</p><h3>1. Trải nghiệm đặt lịch không ma sát</h3><p>Học viên chỉ cần 2 lượt chạm để đặt chỗ và thanh toán tức thì qua VietQR tự động, thay vì phải trải qua nhiều bước xác thực phức tạp.</p><h3>2. Không thu phí phần trăm trên doanh thu</h3><p>STUVIN áp dụng biểu phí minh bạch cố định hàng tháng, không tính 2-4% phí giao dịch như các hệ thống cũ.</p>'
    },
    {
      title: 'Studio management software cost: avoiding hidden fees and lost revenue',
      slug: 'studio-management-software-cost-avoiding-hidden-fees',
      categorySlug: 'studio-management',
      excerpt: 'Phân tích cấu trúc chi phí thực tế của phần mềm quản lý phòng tập: phí xử lý thanh toán, phí addon và cách cắt giảm 30% chi phí vận hành.',
      isFeatured: false,
      featuredImage: '/images/2-laptop-phone.jpg',
      featuredImageAlt: 'Chủ phòng tập kiểm tra doanh thu trên điện thoại và laptop',
      publishedAt: new Date('2026-09-04T08:00:00Z'),
      status: 'PUBLISHED' as const,
      readingTimeMinutes: 5,
      tags: ['pricing', 'studio-growth'],
      content: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Cạm bẫy chi phí ẩn thường gặp' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Nhiều phần mềm đưa ra mức giá ban đầu rất thấp nhưng sau đó tính phí trên từng tin nhắn SMS, phí tính lương giáo viên, hoặc phí giao dịch thẻ ngân hàng lên đến 3.5%.' }] },
          { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Chiến lược tối ưu hóa doanh thu' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Áp dụng cổng thanh toán chuyển khoản ngân hàng tự động (VietQR PRO) giúp loại bỏ hoàn toàn phí thẻ quốc tế và tiền về tài khoản studio ngay trong 3 giây.' }] },
        ]
      },
      contentHtml: '<h2>Cạm bẫy chi phí ẩn thường gặp</h2><p>Nhiều phần mềm đưa ra mức giá ban đầu rất thấp nhưng sau đó tính phí trên từng tin nhắn SMS, phí tính lương giáo viên, hoặc phí giao dịch thẻ ngân hàng lên đến 3.5%.</p><h3>Chiến lược tối ưu hóa doanh thu</h3><p>Áp dụng cổng thanh toán chuyển khoản ngân hàng tự động (VietQR PRO) giúp loại bỏ hoàn toàn phí thẻ quốc tế và tiền về tài khoản studio ngay trong 3 giây.</p>'
    },
    {
      title: 'Lagree vs. Pilates: Comparing classes, costs, and studio requirements',
      slug: 'lagree-vs-pilates-comparing-classes-costs-requirements',
      categorySlug: 'studio-management',
      excerpt: 'Khám phá sự khác biệt cốt lõi giữa phương pháp Lagree Megaformer và Pilates truyền thống: yêu cầu trang thiết bị, tệp khách hàng và khả năng sinh lời.',
      isFeatured: false,
      featuredImage: '/images/3-pilates-woman.jpg',
      featuredImageAlt: 'Học viên luyện tập với thiết bị Reformer',
      publishedAt: new Date('2026-09-04T10:00:00Z'),
      status: 'PUBLISHED' as const,
      readingTimeMinutes: 4,
      tags: ['lagree', 'pilates', 'reformer'],
      content: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Tổng quan so sánh' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Cả Pilates và Lagree đều tập trung vào sức mạnh cốt lõi, nhưng Lagree đẩy cường độ nhịp tim lên mức cao hơn nhờ chuyển động chậm liên tục dưới kháng lực nặng.' }] }
        ]
      },
      contentHtml: '<h2>Tổng quan so sánh</h2><p>Cả Pilates và Lagree đều tập trung vào sức mạnh cốt lõi, nhưng Lagree đẩy cường độ nhịp tim lên mức cao hơn nhờ chuyển động chậm liên tục dưới kháng lực nặng.</p>'
    },
    {
      title: 'How to switch yoga studio software safely: A guide for yoga and Pilates studios',
      slug: 'how-to-switch-yoga-studio-software-safely',
      categorySlug: 'studio-management',
      excerpt: 'Hướng dẫn di chuyển dữ liệu hội viên, thẻ tập còn hạn và lịch học sang hệ thống mới mà không làm gián đoạn trải nghiệm của khách hàng.',
      isFeatured: false,
      featuredImage: '/images/4-reformer-coach.jpg',
      featuredImageAlt: 'Huấn luyện viên hướng dẫn học viên trên máy Reformer',
      publishedAt: new Date('2026-09-04T11:00:00Z'),
      status: 'PUBLISHED' as const,
      readingTimeMinutes: 5,
      tags: ['yoga', 'pilates', 'operations'],
      content: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Các bước chuẩn bị dữ liệu' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Xuất danh sách khách hàng, số buổi còn lại và lịch đặt trước. STUVIN hỗ trợ import tự động chỉ trong 1 giờ làm việc.' }] }
        ]
      },
      contentHtml: '<h2>Các bước chuẩn bị dữ liệu</h2><p>Xuất danh sách khách hàng, số buổi còn lại và lịch đặt trước. STUVIN hỗ trợ import tự động chỉ trong 1 giờ làm việc.</p>'
    },
    {
      title: 'How to open a Lagree studio: equipment, licensing, and finding your members',
      slug: 'how-to-open-a-lagree-studio',
      categorySlug: 'opening-a-studio',
      excerpt: 'Lộ trình từng bước mở một studio Lagree Fitness chuyên nghiệp: chọn mặt bằng, mua máy Megaformer và chiến lược pre-launch lấp đầy lớp.',
      isFeatured: false,
      featuredImage: '/images/5-open-sign.jpg',
      featuredImageAlt: 'Biển hiệu Open khai trương studio mới',
      publishedAt: new Date('2026-08-31T09:00:00Z'),
      status: 'PUBLISHED' as const,
      readingTimeMinutes: 7,
      tags: ['lagree', 'studio-growth'],
      content: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Kế hoạch tài chính và mặt bằng' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Cần tối thiểu 120m2 cho phòng tập 10-12 máy Megaformer với không gian thoáng và sàn chịu lực chuyên dụng.' }] }
        ]
      },
      contentHtml: '<h2>Kế hoạch tài chính và mặt bằng</h2><p>Cần tối thiểu 120m2 cho phòng tập 10-12 máy Megaformer với không gian thoáng và sàn chịu lực chuyên dụng.</p>'
    },
    {
      title: 'Fitness studio waitlist management: how to fill classes with waitlists and spot selection',
      slug: 'fitness-studio-waitlist-management',
      categorySlug: 'studio-management',
      excerpt: 'Tự động đôn khách danh sách chờ khi có người hủy lịch, gửi thông báo xác nhận qua Zalo và cho phép học viên tự chọn số thảm/máy tập.',
      isFeatured: false,
      featuredImage: '/images/6-cadillac-stretch.jpg',
      featuredImageAlt: 'Học viên tập luyện cùng máy Cadillac',
      publishedAt: new Date('2026-08-31T14:00:00Z'),
      status: 'PUBLISHED' as const,
      readingTimeMinutes: 4,
      tags: ['waitlist', 'operations'],
      content: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Quy chế đôn danh sách chờ tự động' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Khi học viên hủy trước giờ tập, hệ thống tự động đẩy người xếp hàng đầu tiên vào lớp và gửi tin nhắn Zalo kèm hạn 15 phút xác nhận.' }] }
        ]
      },
      contentHtml: '<h2>Quy chế đôn danh sách chờ tự động</h2><p>Khi học viên hủy trước giờ tập, hệ thống tự động đẩy người xếp hàng đầu tiên vào lớp và gửi tin nhắn Zalo kèm hạn 15 phút xác nhận.</p>'
    },
    {
      title: 'Yoga studio billing: managing memberships and drop-in payments',
      slug: 'yoga-studio-billing-managing-memberships-drop-in-payments',
      categorySlug: 'studio-management',
      excerpt: 'Xử lý linh hoạt vé ngày (drop-in), gói tập theo số buổi và gói hội viên gia hạn định kỳ không rắc rối.',
      isFeatured: false,
      featuredImage: '/images/7-reception-desk.jpg',
      featuredImageAlt: 'Quầy lễ tân đón tiếp học viên tại studio',
      publishedAt: new Date('2026-08-30T09:00:00Z'),
      status: 'PUBLISHED' as const,
      readingTimeMinutes: 4,
      tags: ['yoga', 'pricing', 'vietqr'],
      content: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Mô hình gói tập đa dạng' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Kết hợp linh hoạt thẻ tập theo tháng và gói theo lượt giúp tối đa hóa doanh thu từ cả khách vãng lai và hội viên trung thành.' }] }
        ]
      },
      contentHtml: '<h2>Mô hình gói tập đa dạng</h2><p>Kết hợp linh hoạt thẻ tập theo tháng và gói theo lượt giúp tối đa hóa doanh thu từ cả khách vãng lai và hội viên trung thành.</p>'
    },
    {
      title: 'World Wellness Weekend Barcelona: Stretch & Connect',
      slug: 'world-wellness-weekend-barcelona-stretch-connect',
      categorySlug: 'partners',
      excerpt: 'Đồng hành cùng sự kiện sức khỏe toàn cầu: Kết nối cộng đồng yêu yoga và wellness cùng các huấn luyện viên hàng đầu thế giới.',
      isFeatured: false,
      featuredImage: '/images/8-stretch-connect.jpg',
      featuredImageAlt: 'Banner sự kiện World Wellness Weekend',
      publishedAt: new Date('2026-08-10T10:00:00Z'),
      status: 'PUBLISHED' as const,
      readingTimeMinutes: 3,
      tags: ['yoga', 'studio-growth'],
      content: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Sự kiện thường niên lớn nhất ngành Wellness' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'STUVIN vinh dự là nhà tài trợ công nghệ hỗ trợ check-in và điều phối lớp học ngoài trời cho hơn 1.200 người tham gia.' }] }
        ]
      },
      contentHtml: '<h2>Sự kiện thường niên lớn nhất ngành Wellness</h2><p>STUVIN vinh dự là nhà tài trợ công nghệ hỗ trợ check-in và điều phối lớp học ngoài trời cho hơn 1.200 người tham gia.</p>'
    },
    {
      title: '5 sai lầm lớn nhất của chủ studio boutique (và cách khắc phục)',
      slug: 'the-5-biggest-mistakes-boutique-studio-owners-make',
      categorySlug: 'growth-marketing',
      excerpt: 'Từ việc định giá sai, lỏng lẻo trong quy định hủy lịch đến phụ thuộc quá mức vào các nền tảng trung gian: Những bài học đắt giá giúp bảo vệ biên lợi nhuận và tăng trưởng bền vững cho studio.',
      isFeatured: false,
      featuredImage: '/images/9-group-class.jpg',
      featuredImageAlt: 'Lớp học nhóm đông vui tại studio pilates',
      publishedAt: new Date('2026-08-06T15:00:00Z'),
      status: 'PUBLISHED' as const,
      readingTimeMinutes: 7,
      tags: ['studio-growth', 'automation'],
      content: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '1. Định giá quá thấp vì tâm lý sợ mất khách' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Nhiều chủ studio mới khai trương thường rơi vào cái bẫy hạ giá để thu hút khách ban đầu. Họ nghĩ rằng mức giá rẻ sẽ giúp lấp đầy lớp nhanh chóng. Tuy nhiên, việc định giá quá thấp sẽ thu hút tệp khách hàng nhạy cảm về giá – những người sẵn sàng rời đi ngay khi bạn tăng giá hoặc khi có một studio khác giảm sâu hơn.' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Thay vì cạnh tranh bằng giá rẻ, các studio thành công tập trung vào trải nghiệm cao cấp: huấn luyện viên tận tâm, không gian tập luyện sạch sẽ, âm nhạc tuyển chọn và trải nghiệm đặt chỗ mượt mà qua ứng dụng riêng.' }] },
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '2. Bỏ quên quy trình chuyển đổi sau buổi tập thử' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Một trong những lãng phí ngân sách marketing lớn nhất là đưa được khách hàng tiềm năng đến trải nghiệm buổi đầu nhưng lại không có quy trình theo dõi và chuyển đổi họ thành hội viên chính thức. Theo thống kê, nếu không liên hệ chăm sóc trong vòng 24 giờ sau buổi tập thử, tỷ lệ chuyển đổi sẽ giảm tới hơn 60%.' }] },
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '3. Vận hành bằng bảng tính thủ công thay vì tự động hóa' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Ghi chép số buổi tập, theo dõi ngày hết hạn thẻ và tiếp nhận lịch tập qua tin nhắn mạng xã hội là phương thức nhanh chóng dẫn đến quá tải và sai sót. Khi studio đạt quy mô trên 50 hội viên, việc quản lý bằng Excel hoặc sổ tay sẽ tiêu tốn của bạn từ 2-3 tiếng mỗi ngày chỉ cho các tác vụ vụn vặt.' }] },
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '4. Chính sách hủy lịch lỏng lẻo làm lãng phí công suất phòng tập' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Đối với studio boutique với số lượng máy tập giới hạn (như Pilates Reformer 6-8 máy), mỗi chỗ trống không được sử dụng là một khoản doanh thu bị mất vĩnh viễn.' }] },
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '5. Quá lệ thuộc vào các nền tảng trung gian giảm giá' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Các nền tảng tổng hợp như ClassPass có thể giúp studio lấp đầy một số chỗ trống trong giai đoạn đầu, nhưng nếu biến chúng thành nguồn thu chính, bạn đang tự đặt studio vào thế rủi ro.' }] },
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Giải pháp: Thiết lập hệ thống vận hành tự động và kiểm soát doanh thu' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Để xây dựng một studio boutique phát triển bền vững và sinh lời cao, việc chuẩn hóa quy trình vận hành và ứng dụng công nghệ là yếu tố tiên quyết. STUVIN mang đến giải pháp trọn gói từ đặt lịch thông minh, thanh toán VietQR không ma sát đến chăm sóc khách hàng tự động.' }] }
        ]
      },
      contentHtml: '<h2>1. Định giá quá thấp vì tâm lý sợ mất khách</h2><p>Nhiều chủ studio mới khai trương thường rơi vào cái bẫy hạ giá để thu hút khách ban đầu. Họ nghĩ rằng mức giá rẻ sẽ giúp lấp đầy lớp nhanh chóng. Tuy nhiên, việc định giá quá thấp sẽ thu hút tệp khách hàng nhạy cảm về giá – những người sẵn sàng rời đi ngay khi bạn tăng giá hoặc khi có một studio khác giảm sâu hơn.</p><p>Thay vì cạnh tranh bằng giá rẻ, các studio thành công tập trung vào trải nghiệm cao cấp: huấn luyện viên tận tâm, không gian tập luyện sạch sẽ, âm nhạc tuyển chọn và trải nghiệm đặt chỗ mượt mà qua ứng dụng riêng.</p><blockquote>Khách hàng sẵn sàng trả mức giá xứng đáng nếu họ cảm nhận được giá trị chuyển hóa về sức khỏe và trải nghiệm dịch vụ vượt trội.</blockquote><h2>2. Bỏ quên quy trình chuyển đổi sau buổi tập thử</h2><p>Một trong những lãng phí ngân sách marketing lớn nhất là đưa được khách hàng tiềm năng đến trải nghiệm buổi đầu nhưng lại không có quy trình theo dõi và chuyển đổi họ thành hội viên chính thức. Theo thống kê, nếu không liên hệ chăm sóc trong vòng 24 giờ sau buổi tập thử, tỷ lệ chuyển đổi sẽ giảm tới hơn 60%.</p><p>Các studio hiện đại sử dụng tin nhắn thông báo tự động để thăm hỏi cảm nhận của học viên sau buổi tập, gửi kèm ưu đãi thẻ tập dành riêng cho người mới với thời hạn ưu đãi 48 giờ để kích thích quyết định nhanh chóng.</p><h2>3. Vận hành bằng bảng tính thủ công thay vì tự động hóa</h2><p>Ghi chép số buổi tập, theo dõi ngày hết hạn thẻ và tiếp nhận lịch tập qua tin nhắn mạng xã hội là phương thức nhanh chóng dẫn đến quá tải và sai sót. Khi studio đạt quy mô trên 50 hội viên, việc quản lý bằng Excel hoặc sổ tay sẽ tiêu tốn của bạn từ 2-3 tiếng mỗi ngày chỉ cho các tác vụ vụn vặt.</p><p>Việc chuyển sang một nền tảng quản lý tự động giúp học viên tự đặt thảm/máy tập 24/7, tự động trừ buổi tập và kích hoạt thanh toán chuyển khoản VietQR chính xác tới từng giây mà không cần lễ tân đối soát thủ công.</p><h2>4. Chính sách hủy lịch lỏng lẻo làm lãng phí công suất phòng tập</h2><p>Đối với studio boutique với số lượng máy tập giới hạn (như Pilates Reformer 6-8 máy), mỗi chỗ trống không được sử dụng là một khoản doanh thu bị mất vĩnh viễn. Khi studio không áp dụng chính sách hủy lịch rõ ràng (ví dụ: hủy trước 12 tiếng), tình trạng hủy sát giờ hoặc không đến tập (no-show) sẽ làm mất cơ hội tập luyện của các học viên đang chờ.</p><p>Cơ chế danh sách chờ (waitlist) tự động sẽ ngay lập tức gửi thông báo đôn chỗ cho người tiếp theo ngay khi có học viên hủy lịch, đảm bảo lớp học luôn đạt tỷ lệ lấp đầy tối đa 100%.</p><h2>5. Quá lệ thuộc vào các nền tảng trung gian giảm giá</h2><p>Các nền tảng tổng hợp như ClassPass có thể giúp studio lấp đầy một số chỗ trống trong giai đoạn đầu, nhưng nếu biến chúng thành nguồn thu chính, bạn đang tự đặt studio vào thế rủi ro. Mức chi trả từ các nền tảng này thường chỉ bằng 30-40% giá trị thực của buổi học, đồng thời người tập thuộc về nền tảng trung gian chứ không phải khách hàng trung thành của bạn.</p><p>Hãy biến các nền tảng trung gian thành kênh giới thiệu ban đầu, và xây dựng kênh bán hàng trực tiếp thông qua website riêng và ứng dụng mang thương hiệu studio để giữ lại 100% doanh thu.</p><h2>Giải pháp: Thiết lập hệ thống vận hành tự động và kiểm soát doanh thu</h2><p>Để xây dựng một studio boutique phát triển bền vững và sinh lời cao, việc chuẩn hóa quy trình vận hành và ứng dụng công nghệ là yếu tố tiên quyết. STUVIN mang đến giải pháp trọn gói từ đặt lịch thông minh, thanh toán VietQR không ma sát đến chăm sóc khách hàng tự động, giúp chủ studio giải phóng thời gian và tập trung tối đa vào nâng cao chất lượng chuyên môn.</p>'
    },
    {
      title: 'How to build a fitness studio website your members actually want',
      slug: 'how-to-build-a-fitness-studio-website',
      categorySlug: 'growth-marketing',
      excerpt: 'Bí quyết thiết kế website chuẩn SEO, tải nhanh trên di động, tích hợp lịch đặt phòng tập và thanh toán trực tiếp.',
      isFeatured: false,
      featuredImage: '/images/10-expert-advice.jpg',
      featuredImageAlt: 'Chuyên gia chia sẻ kinh nghiệm xây dựng website studio',
      publishedAt: new Date('2026-08-05T09:00:00Z'),
      status: 'PUBLISHED' as const,
      readingTimeMinutes: 6,
      tags: ['studio-growth', 'vietqr'],
      content: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Giao diện tối ưu cho điện thoại di động' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Hơn 85% lượt đặt lịch đến từ điện thoại. Một website studio xuất sắc phải tải dưới 1.5 giây và hiển thị lịch lớp rõ ràng ngay màn hình đầu tiên.' }] }
        ]
      },
      contentHtml: '<h2>Giao diện tối ưu cho điện thoại di động</h2><p>Hơn 85% lượt đặt lịch đến từ điện thoại. Một website studio xuất sắc phải tải dưới 1.5 giây và hiển thị lịch lớp rõ ràng ngay màn hình đầu tiên.</p>'
    }
  ]

  for (const art of sampleArticles) {
    const categoryId = categoryMap.get(art.categorySlug)
    if (!categoryId) continue

    const post = await prisma.blogPost.upsert({
      where: { slug: art.slug },
      update: {
        title: art.title,
        excerpt: art.excerpt,
        content: art.content,
        contentHtml: art.contentHtml,
        featuredImage: art.featuredImage,
        featuredImageAlt: art.featuredImageAlt,
        status: art.status,
        publishedAt: art.publishedAt,
        readingTimeMinutes: art.readingTimeMinutes,
        isFeatured: art.isFeatured,
        primaryCategoryId: categoryId,
        authorId,
        authorName,
      },
      create: {
        title: art.title,
        slug: art.slug,
        excerpt: art.excerpt,
        content: art.content,
        contentHtml: art.contentHtml,
        featuredImage: art.featuredImage,
        featuredImageAlt: art.featuredImageAlt,
        status: art.status,
        publishedAt: art.publishedAt,
        readingTimeMinutes: art.readingTimeMinutes,
        isFeatured: art.isFeatured,
        primaryCategoryId: categoryId,
        authorId,
        authorName,
      }
    })

    // Connect tags
    for (const tagSlug of art.tags) {
      const tagId = tagMap.get(tagSlug)
      if (tagId) {
        await prisma.blogPostTag.upsert({
          where: { postId_tagId: { postId: post.id, tagId } },
          update: {},
          create: { postId: post.id, tagId }
        }).catch(() => {})
      }
    }

    if (art.slug === 'the-5-biggest-mistakes-boutique-studio-owners-make') {
      await prisma.blogPostTranslation.upsert({
        where: { postId_locale: { postId: post.id, locale: 'en' } },
        update: {
          title: 'The 5 Biggest Mistakes Boutique Studio Owners Make (And How to Fix Them)',
          excerpt: 'From mispricing memberships and lax cancellation policies to over-relying on discount aggregator platforms: Crucial operational lessons to safeguard your profit margins and build sustainable boutique studio growth.',
          contentHtml: '<h2>1. Underpricing memberships out of fear of losing clients</h2><p>Many newly opened studio owners fall into the trap of slashing prices to attract early attendees. They assume cheap introductory rates will quickly pack the room. However, severe discounting attracts price-sensitive churn risk clients who leave the moment rates normalize or another studio undercuts you.</p><p>Instead of competing in a race to the bottom, high-performing boutique studios focus on premium perceived value: world-class instructors, pristine equipment, curated ambiance, and seamless digital booking.</p><blockquote>Clients are more than willing to pay premium rates when they perceive tangible health transformations and a friction-free service experience.</blockquote><h2>2. Neglecting the post-trial follow-up and conversion process</h2><p>One of the biggest marketing budget leaks in the fitness industry is paying to get a prospective client into their first trial class, only to abandon them without a systematic follow-up funnel. Industry statistics demonstrate that failing to engage a trial member within 24 hours results in a greater than 60% drop in conversion likelihood.</p><p>Modern boutique studios leverage automated conversational workflows to check in on their workout experience within 2 hours, paired with an exclusive new-member founding tier expiring within 48 hours to accelerate decision-making.</p><h2>3. Operating with manual spreadsheets instead of automation</h2><p>Tracking class credits, membership expiration windows, and attendance rosters through direct messaging apps or Excel sheets guarantees human error, double bookings, and instructor burnout. Once a studio crosses 50 active members, manual admin tasks consume 2 to 3 hours every day on low-value repetitive chores.</p><p>Switching to a dedicated studio management platform empowers members to self-book mats and reformers 24/7, handles automated credit deduction, and reconciles automated bank payments in real time without front-desk manual intervention.</p><h2>4. Lax cancellation policies that waste studio capacity</h2><p>For boutique studios with fixed capacity (such as a 6 to 8 reformer Pilates room or a 10-bike cycle room), an unoccupied spot is gone forever. When studios lack an enforceable cancellation window (e.g., 12-hour advance notice), late cancels and no-shows rob waitlisted members of workout opportunities and destroy class yield.</p><p>An automated waitlist algorithm immediately dispatches a spot notification to the next member in line the second a cancellation occurs, sustaining 95%+ class utilization consistently.</p><h2>5. Over-reliance on third-party discount platforms</h2><p>Aggregators can help fill surplus off-peak spots during a soft launch, but treating them as your primary revenue engine puts your studio in jeopardy. Aggregators pay out a fraction of your real session value (often 30-40%), and those attendees belong to the aggregator\'s database, not yours.</p><p>Top studios treat aggregator platforms purely as a top-of-funnel discovery tool, actively converting attendees onto direct memberships via their own website and branded mobile app to retain 100% of the revenue.</p><h2>The Solution: Implementing automated operations and taking control of studio revenue</h2><p>Building a resilient, high-margin boutique fitness brand requires operational discipline and modern technology. STUVIN provides an all-in-one studio platform featuring frictionless self-service booking, automated instant payment reconciliation, automated client retention journeys, and custom-branded mobile apps—enabling founders to focus on coaching excellence and member delight.</p>',
          content: {
            type: 'doc',
            content: [
              { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '1. Underpricing memberships out of fear of losing clients' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'Many newly opened studio owners fall into the trap of slashing prices to attract early attendees. They assume cheap introductory rates will quickly pack the room. However, severe discounting attracts price-sensitive churn risk clients who leave the moment rates normalize or another studio undercuts you.' }] },
              { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '2. Neglecting the post-trial follow-up and conversion process' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'One of the biggest marketing budget leaks in the fitness industry is paying to get a prospective client into their first trial class, only to abandon them without a systematic follow-up funnel. Industry statistics demonstrate that failing to engage a trial member within 24 hours results in a greater than 60% drop in conversion likelihood.' }] },
              { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '3. Operating with manual spreadsheets instead of automation' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'Tracking class credits, membership expiration windows, and attendance rosters through direct messaging apps or Excel sheets guarantees human error, double bookings, and instructor burnout. Once a studio crosses 50 active members, manual admin tasks consume 2 to 3 hours every day on low-value repetitive chores.' }] },
              { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '4. Lax cancellation policies that waste studio capacity' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'For boutique studios with fixed capacity (such as a 6 to 8 reformer Pilates room or a 10-bike cycle room), an unoccupied spot is gone forever. When studios lack an enforceable cancellation window (e.g., 12-hour advance notice), late cancels and no-shows rob waitlisted members of workout opportunities and destroy class yield.' }] },
              { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '5. Over-reliance on third-party discount platforms' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'Aggregators can help fill surplus off-peak spots during a soft launch, but treating them as your primary revenue engine puts your studio in jeopardy. Aggregators pay out a fraction of your real session value (often 30-40%), and those attendees belong to the aggregator\'s database, not yours.' }] },
              { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'The Solution: Implementing automated operations and taking control of studio revenue' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'Building a resilient, high-margin boutique fitness brand requires operational discipline and modern technology. STUVIN provides an all-in-one studio platform featuring frictionless self-service booking, automated instant payment reconciliation, automated client retention journeys, and custom-branded mobile apps—enabling founders to focus on coaching excellence and member delight.' }] }
            ]
          },
          seoTitle: '5 Costly Mistakes Boutique Studio Owners Make & How to Fix Them | STUVIN',
          seoDescription: 'Learn the 5 costly mistakes boutique studio owners make—pricing too low, poor trial follow-up, manual spreadsheets, weak cancellation rules, and aggregators.',
        },
        create: {
          postId: post.id,
          locale: 'en',
          title: 'The 5 Biggest Mistakes Boutique Studio Owners Make (And How to Fix Them)',
          excerpt: 'From mispricing memberships and lax cancellation policies to over-relying on discount aggregator platforms: Crucial operational lessons to safeguard your profit margins and build sustainable boutique studio growth.',
          contentHtml: '<h2>1. Underpricing memberships out of fear of losing clients</h2><p>Many newly opened studio owners fall into the trap of slashing prices to attract early attendees. They assume cheap introductory rates will quickly pack the room. However, severe discounting attracts price-sensitive churn risk clients who leave the moment rates normalize or another studio undercuts you.</p><p>Instead of competing in a race to the bottom, high-performing boutique studios focus on premium perceived value: world-class instructors, pristine equipment, curated ambiance, and seamless digital booking.</p><blockquote>Clients are more than willing to pay premium rates when they perceive tangible health transformations and a friction-free service experience.</blockquote><h2>2. Neglecting the post-trial follow-up and conversion process</h2><p>One of the biggest marketing budget leaks in the fitness industry is paying to get a prospective client into their first trial class, only to abandon them without a systematic follow-up funnel. Industry statistics demonstrate that failing to engage a trial member within 24 hours results in a greater than 60% drop in conversion likelihood.</p><p>Modern boutique studios leverage automated conversational workflows to check in on their workout experience within 2 hours, paired with an exclusive new-member founding tier expiring within 48 hours to accelerate decision-making.</p><h2>3. Operating with manual spreadsheets instead of automation</h2><p>Tracking class credits, membership expiration windows, and attendance rosters through direct messaging apps or Excel sheets guarantees human error, double bookings, and instructor burnout. Once a studio crosses 50 active members, manual admin tasks consume 2 to 3 hours every day on low-value repetitive chores.</p><p>Switching to a dedicated studio management platform empowers members to self-book mats and reformers 24/7, handles automated credit deduction, and reconciles automated bank payments in real time without front-desk manual intervention.</p><h2>4. Lax cancellation policies that waste studio capacity</h2><p>For boutique studios with fixed capacity (such as a 6 to 8 reformer Pilates room or a 10-bike cycle room), an unoccupied spot is gone forever. When studios lack an enforceable cancellation window (e.g., 12-hour advance notice), late cancels and no-shows rob waitlisted members of workout opportunities and destroy class yield.</p><p>An automated waitlist algorithm immediately dispatches a spot notification to the next member in line the second a cancellation occurs, sustaining 95%+ class utilization consistently.</p><h2>5. Over-reliance on third-party discount platforms</h2><p>Aggregators can help fill surplus off-peak spots during a soft launch, but treating them as your primary revenue engine puts your studio in jeopardy. Aggregators pay out a fraction of your real session value (often 30-40%), and those attendees belong to the aggregator\'s database, not yours.</p><p>Top studios treat aggregator platforms purely as a top-of-funnel discovery tool, actively converting attendees onto direct memberships via their own website and branded mobile app to retain 100% of the revenue.</p><h2>The Solution: Implementing automated operations and taking control of studio revenue</h2><p>Building a resilient, high-margin boutique fitness brand requires operational discipline and modern technology. STUVIN provides an all-in-one studio platform featuring frictionless self-service booking, automated instant payment reconciliation, automated client retention journeys, and custom-branded mobile apps—enabling founders to focus on coaching excellence and member delight.</p>',
          content: {
            type: 'doc',
            content: [
              { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '1. Underpricing memberships out of fear of losing clients' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'Many newly opened studio owners fall into the trap of slashing prices to attract early attendees. They assume cheap introductory rates will quickly pack the room. However, severe discounting attracts price-sensitive churn risk clients who leave the moment rates normalize or another studio undercuts you.' }] },
              { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '2. Neglecting the post-trial follow-up and conversion process' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'One of the biggest marketing budget leaks in the fitness industry is paying to get a prospective client into their first trial class, only to abandon them without a systematic follow-up funnel. Industry statistics demonstrate that failing to engage a trial member within 24 hours results in a greater than 60% drop in conversion likelihood.' }] },
              { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '3. Operating with manual spreadsheets instead of automation' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'Tracking class credits, membership expiration windows, and attendance rosters through direct messaging apps or Excel sheets guarantees human error, double bookings, and instructor burnout. Once a studio crosses 50 active members, manual admin tasks consume 2 to 3 hours every day on low-value repetitive chores.' }] },
              { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '4. Lax cancellation policies that waste studio capacity' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'For boutique studios with fixed capacity (such as a 6 to 8 reformer Pilates room or a 10-bike cycle room), an unoccupied spot is gone forever. When studios lack an enforceable cancellation window (e.g., 12-hour advance notice), late cancels and no-shows rob waitlisted members of workout opportunities and destroy class yield.' }] },
              { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '5. Over-reliance on third-party discount platforms' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'Aggregators can help fill surplus off-peak spots during a soft launch, but treating them as your primary revenue engine puts your studio in jeopardy. Aggregators pay out a fraction of your real session value (often 30-40%), and those attendees belong to the aggregator\'s database, not yours.' }] },
              { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'The Solution: Implementing automated operations and taking control of studio revenue' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'Building a resilient, high-margin boutique fitness brand requires operational discipline and modern technology. STUVIN provides an all-in-one studio platform featuring frictionless self-service booking, automated instant payment reconciliation, automated client retention journeys, and custom-branded mobile apps—enabling founders to focus on coaching excellence and member delight.' }] }
            ]
          },
          seoTitle: '5 Costly Mistakes Boutique Studio Owners Make & How to Fix Them | STUVIN',
          seoDescription: 'Learn the 5 costly mistakes boutique studio owners make—pricing too low, poor trial follow-up, manual spreadsheets, weak cancellation rules, and aggregators.',
        },
      }).catch(() => {})
    }
  }
  console.log(`✅ Seeded ${sampleArticles.length} initial articles`)
}

seedBlog()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
