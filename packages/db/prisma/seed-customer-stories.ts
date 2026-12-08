/**
 * packages/db/prisma/seed-customer-stories.ts
 *
 * Idempotent Blog CMS seed for the `customer-stories` category.
 * Seeds 4 featured Video Stories + 15 Behind-the-Scenes Studio Stories as real
 * PostgreSQL BlogPost + BlogPostTranslation (vi/en) + BlogTag records so
 * `/customer-stories` and `/blog/[slug]` render 100% live CMS content.
 *
 * Usage:
 *   pnpm --filter @stuvin/db db:seed:customer-stories
 */

import { prisma, type Prisma } from '../src/index.js'

interface LocalizedVideoSeed {
  title: string
  founderName: string
  role: string
  studioName: string
  location: string
  category: string
  quote: string
  fullStory: string
  metric: string
  metricLabel: string
}

interface VideoStorySeed {
  slug: string
  image: string
  youtubeId: string
  publishedAt: string
  tags: string[]
  vi: LocalizedVideoSeed
  en: LocalizedVideoSeed
}

interface LocalizedStudioSeed {
  categoryLabel: string
  location: string
  quote: string
  founderName: string
  founderRole: string
  metricValue: string
  metricLabel: string
  highlights: string[]
}

interface StudioStorySeed {
  slug: string
  name: string
  logoText: string
  image: string
  publishedAt: string
  tags: string[]
  vi: LocalizedStudioSeed
  en: LocalizedStudioSeed
}

const CUSTOMER_STORY_TAGS = [
  { name: 'Video Story', slug: 'video-story' },
  { name: 'Pilates', slug: 'pilates' },
  { name: 'Yoga', slug: 'yoga' },
  { name: 'Dance', slug: 'dance' },
  { name: 'Cycling', slug: 'cycling' },
  { name: 'Fitness', slug: 'fitness' },
  { name: 'Barre', slug: 'barre' },
  { name: 'Multi-Location', slug: 'multi-location' },
]

const VIDEO_STORY_SEEDS: VideoStorySeed[] = [
  {
    slug: 'customer-story-video-mad-movement',
    image: '/images/4-reformer-coach.jpg',
    youtubeId: 'sQOaR6t84rs',
    publishedAt: '2026-10-01T09:00:00Z',
    tags: ['video-story', 'pilates', 'fitness'],
    vi: {
      title: 'MAD Movement — Tiết kiệm hơn 20 giờ quản trị mỗi tháng với STUVIN',
      founderName: 'Nguyễn Hoàng Long',
      role: 'Nhà sáng lập & HLV Trưởng',
      studioName: 'MAD Movement',
      location: 'Hoàn Kiếm, Hà Nội',
      category: 'Pilates & Sức bền',
      quote:
        'Tính năng xếp lịch và tự động lấp đầy chỗ trống đã giúp studio tiết kiệm hơn 20 giờ mỗi tháng, để chúng tôi tập trung trọn vẹn vào học viên.',
      fullStory:
        'MAD Movement từng gặp khó khăn lớn khi các lớp học kín chỗ nhanh nhưng tỷ lệ hủy sát giờ lại cao, khiến nhiều máy Reformer bị bỏ trống đáng tiếc. Với STUVIN, hệ thống hàng chờ tự động đôn học viên từ danh sách chờ vào ngay khi có chỗ trống và gửi xác nhận tức thì, giúp tỷ lệ lấp đầy đạt 98%.',
      metric: '+38%',
      metricLabel: 'Hội viên hoạt động đều đặn',
    },
    en: {
      title: 'MAD Movement — Saving 20+ Admin Hours Every Month with STUVIN',
      founderName: 'Nguyen Hoang Long',
      role: 'Founder & Head Coach',
      studioName: 'MAD Movement',
      location: 'Hoan Kiem, Hanoi',
      category: 'Pilates & Strength',
      quote:
        'Automated scheduling and smart waitlist filling saved our studio over 20 admin hours every month, allowing us to focus entirely on our members.',
      fullStory:
        'MAD Movement struggled with classes filling quickly yet suffering late cancellations that left valuable Reformers vacant. With STUVIN, the smart waitlist immediately bumps waiting students into open spots and notifies them, lifting occupancy to 98%.',
      metric: '+38%',
      metricLabel: 'Active regular members',
    },
  },
  {
    slug: 'customer-story-video-ananda-sanctuary',
    image: '/images/1-hero-mindbody.jpg',
    youtubeId: 'inpok4MKVLM',
    publishedAt: '2026-10-02T09:00:00Z',
    tags: ['video-story', 'yoga'],
    vi: {
      title: 'Ananda Sanctuary — Nâng tỷ lệ tái ký thẻ năm lên 94% cùng STUVIN',
      founderName: 'Nguyễn Thị Mai Lan',
      role: 'HLV Yoga Trưởng & Chủ sáng lập',
      studioName: 'Ananda Sanctuary',
      location: 'Tây Hồ, Hà Nội',
      category: 'Yoga & Thân tâm',
      quote:
        'Học viên tự đặt thảm và điểm danh qua ứng dụng rất hào hứng. Tỷ lệ học viên tái ký thẻ năm của studio đã tăng vọt lên 94%.',
      fullStory:
        'Tại Ananda Sanctuary, không gian yên tĩnh và trải nghiệm không ma sát là ưu tiên hàng đầu. STUVIN cung cấp giải pháp máy tính bảng tự phục vụ và điểm danh mã QR 1 chạm tại cửa không lời nói, giúp học viên bước vào phòng thiền định với tâm thế thư thái nhất.',
      metric: '94%',
      metricLabel: 'Tỷ lệ tái ký thẻ năm',
    },
    en: {
      title: 'Ananda Sanctuary — Reaching a 94% Annual Renewal Rate with STUVIN',
      founderName: 'Nguyen Thi Mai Lan',
      role: 'Master Yoga Instructor & Owner',
      studioName: 'Ananda Sanctuary',
      location: 'Tay Ho, Hanoi',
      category: 'Yoga & Mindfulness',
      quote:
        'Students love selecting their mats and checking in via mobile. Our annual membership renewal rate skyrocketed to 94%.',
      fullStory:
        'At Ananda Sanctuary, serene calm and friction-free flow are top priorities. STUVIN provides self-service tablet check-in and 1-tap silent QR scanning at the door, letting practitioners step into meditation in pure peace.',
      metric: '94%',
      metricLabel: 'Annual renewal rate',
    },
  },
  {
    slug: 'customer-story-video-pusw-dance',
    image: '/images/3-dance.jpg',
    youtubeId: 'kJQP7kiw5Fk',
    publishedAt: '2026-10-03T09:00:00Z',
    tags: ['video-story', 'dance'],
    vi: {
      title: 'PUSW Dance Academy — Kín chỗ trước 3 ngày với hệ thống đặt lịch STUVIN',
      founderName: 'Hoàng Minh Quân',
      role: 'Giám đốc Nghệ thuật',
      studioName: 'PUSW Dance Academy',
      location: 'Quận 1, TP. Hồ Chí Minh',
      category: 'Nhảy hiện đại & Biên đạo',
      quote:
        'Không còn cảnh sót tin nhắn hay nhầm ca dạy. Các lớp biên đạo chuyên sâu luôn kín chỗ trước 3 ngày mở bán vé.',
      fullStory:
        'Học viện có hơn 600 học viên thường xuyên và lịch ca thay đổi theo tuần tùy theo biên đạo khách mời. STUVIN giúp PUSW cập nhật lịch học tức thì lên ứng dụng, học viên thanh toán tự động không cần gửi ảnh chụp biên lai.',
      metric: '18 giờ',
      metricLabel: 'Tiết kiệm quản trị mỗi tuần',
    },
    en: {
      title: 'PUSW Dance Academy — Selling Out Classes 3 Days Early with STUVIN',
      founderName: 'Hoang Minh Quan',
      role: 'Artistic Director',
      studioName: 'PUSW Dance Academy',
      location: 'District 1, Ho Chi Minh City',
      category: 'Street Dance & Choreography',
      quote:
        'No more missed messages or session mix-ups. Our pro choreography sessions consistently sell out 3 days in advance.',
      fullStory:
        'With 600+ regular dancers and weekly guest choreographers, schedules shift constantly. STUVIN syncs class schedules instantly to mobile, allowing dancers to pay seamlessly without screenshot receipts.',
      metric: '18 hrs',
      metricLabel: 'Saved admin time weekly',
    },
  },
  {
    slug: 'customer-story-video-rpm-beat',
    image: '/images/4-spinning.jpg',
    youtubeId: '2Vv-BfVoq4g',
    publishedAt: '2026-10-04T09:00:00Z',
    tags: ['video-story', 'cycling'],
    vi: {
      title: 'RPM Beat Cycle — Bán hết 90% vé xe đạp tuần chỉ trong 10 phút',
      founderName: 'Vũ Thanh Hằng',
      role: 'HLV Trưởng & Sáng lập',
      studioName: 'RPM Beat Cycle',
      location: 'Quận 3, TP. Hồ Chí Minh',
      category: 'Đạp xe trong nhà',
      quote:
        'Mỗi trưa thứ Hai mở cổng bán vé xe đạp tuần mới, hàng trăm học viên cùng truy cập nhưng hệ thống chạy siêu mượt không độ trễ.',
      fullStory:
        'Bản đồ chọn vị trí xe theo thời gian thực của STUVIN mang lại trải nghiệm hào hứng như chọn chỗ hòa nhạc. Học viên chọn trước xe yêu thích gần bục huấn luyện viên và đăng ký luôn cỡ giày tập cá nhân.',
      metric: '10 phút',
      metricLabel: 'Bán hết 90% vé mở bán',
    },
    en: {
      title: 'RPM Beat Cycle — Selling Out 90% of Weekly Bikes in 10 Minutes',
      founderName: 'Vu Thanh Hang',
      role: 'Lead Rider & Founder',
      studioName: 'RPM Beat Cycle',
      location: 'District 3, Ho Chi Minh City',
      category: 'Indoor Cycling',
      quote:
        'Every Monday noon when new weekly bike reservations drop, hundreds of riders rush the portal simultaneously without a glitch.',
      fullStory:
        'STUVIN real-time spot booking gives riders a concert-like rush. Members lock in prime spots near the instructor podium and pre-select rental shoe sizes.',
      metric: '10 mins',
      metricLabel: 'Sold out 90% drop spots',
    },
  },
]

const STUDIO_STORY_SEEDS: StudioStorySeed[] = [
  {
    slug: 'customer-story-paper-dress-yoga',
    name: 'PAPER DRESS YOGA',
    logoText: 'PAPER DRESS',
    image: '/images/1-yoga.jpg',
    publishedAt: '2026-09-20T09:00:00Z',
    tags: ['yoga'],
    vi: {
      categoryLabel: 'Yoga & Thân tâm',
      location: 'Thảo Điền, TP. Thủ Đức',
      quote:
        'Hệ thống đặt lịch trực quan và điểm danh mã QR không lời giúp giữ trọn không gian thiền định tĩnh tại cho học viên.',
      founderName: 'Elena Vương',
      founderRole: 'Giám đốc Studio',
      metricValue: '94%',
      metricLabel: 'Tỷ lệ tái ký thẻ năm',
      highlights: ['Điểm danh QR tĩnh lặng', 'Gói hội viên linh hoạt', 'Cổng hội viên trực tuyến'],
    },
    en: {
      categoryLabel: 'Yoga & Mindfulness',
      location: 'Thao Dien, Thu Duc City',
      quote:
        'Intuitive scheduling and silent QR check-in preserve our peaceful sanctuary for every student.',
      founderName: 'Elena Vuong',
      founderRole: 'Studio Director',
      metricValue: '94%',
      metricLabel: 'Annual renewal rate',
      highlights: ['Silent QR Check-in', 'Flexible Member Passes', 'Online Member Portal'],
    },
  },
  {
    slug: 'customer-story-mad-movement',
    name: 'MAD MOVEMENT',
    logoText: 'MAD',
    image: '/images/3-pilates-woman.jpg',
    publishedAt: '2026-09-19T09:00:00Z',
    tags: ['pilates'],
    vi: {
      categoryLabel: 'Pilates Reformer',
      location: 'Hoàn Kiếm, Hà Nội',
      quote:
        'Chuyển sang STUVIN là quyết định đúng đắn nhất. Không còn tình trạng học viên hủy sát giờ bỏ trống máy Reformer.',
      founderName: 'Nguyễn Hoàng Long',
      founderRole: 'Nhà sáng lập & HLV Trưởng',
      metricValue: '+38%',
      metricLabel: 'Tăng trưởng doanh thu',
      highlights: ['Hàng chờ thông minh', 'Sơ đồ chọn máy', 'Tự động tính thù lao ca dạy'],
    },
    en: {
      categoryLabel: 'Pilates Reformer',
      location: 'Hoan Kiem, Hanoi',
      quote:
        'Switching to STUVIN was the best move. No more vacant Reformers caused by last-minute cancellations.',
      founderName: 'Nguyen Hoang Long',
      founderRole: 'Founder & Head Coach',
      metricValue: '+38%',
      metricLabel: 'Revenue growth',
      highlights: ['Smart Waitlist', 'Machine Spot Booking', 'Automated Coach Payouts'],
    },
  },
  {
    slug: 'customer-story-bondi-studio',
    name: 'BONDI STUDIO',
    logoText: 'BONDI',
    image: '/images/7-HIIt.jpg',
    publishedAt: '2026-09-18T09:00:00Z',
    tags: ['fitness', 'multi-location'],
    vi: {
      categoryLabel: 'Thể hình & HIIT',
      location: 'Quận 1, TP. Hồ Chí Minh',
      quote:
        'Tự động tính hoa hồng HLV theo từng ca dạy đã tiết kiệm cho tôi ít nhất 2 ngày kế toán vào cuối mỗi tháng.',
      founderName: 'Mark Trương',
      founderRole: 'Đồng sáng lập & Giám đốc Vận hành',
      metricValue: '18 Giờ',
      metricLabel: 'Tiết kiệm quản trị mỗi tuần',
      highlights: ['Bảng lương tự động', 'Quản lý 3 cơ sở', 'Bán hàng tại quầy'],
    },
    en: {
      categoryLabel: 'Fitness & HIIT',
      location: 'District 1, Ho Chi Minh City',
      quote:
        'Auto-calculating coach commissions per class saved us at least 2 full accounting days every month.',
      founderName: 'Mark Truong',
      founderRole: 'Co-founder & COO',
      metricValue: '18 Hours',
      metricLabel: 'Saved admin time weekly',
      highlights: ['Automated Payroll', '3-Location Management', 'Front Desk POS'],
    },
  },
  {
    slug: 'customer-story-onyx-reformer',
    name: 'ONYX REFORMER',
    logoText: 'ONYX',
    image: '/images/6-cadillac-stretch.jpg',
    publishedAt: '2026-09-17T09:00:00Z',
    tags: ['pilates'],
    vi: {
      categoryLabel: 'Pilates & Cadillac',
      location: 'Đống Đa, Hà Nội',
      quote:
        'Sơ đồ chọn giường Reformer trực quan giúp học viên thích thú và luôn vào ứng dụng đặt trước 3 ngày.',
      founderName: 'Lê Thảo My',
      founderRole: 'Đối tác Quản lý',
      metricValue: '98%',
      metricLabel: 'Công suất khai thác máy',
      highlights: ['Chọn giường Reformer', 'Thanh toán tự động', 'Lịch kèm riêng 1:1'],
    },
    en: {
      categoryLabel: 'Pilates & Cadillac',
      location: 'Dong Da, Hanoi',
      quote:
        'Visual machine booking delights our members, who routinely reserve 3 days ahead on mobile.',
      founderName: 'Le Thao My',
      founderRole: 'Managing Partner',
      metricValue: '98%',
      metricLabel: 'Machine utilization rate',
      highlights: ['Machine Spot Booking', 'Automated QR Payments', '1:1 Private Scheduling'],
    },
  },
  {
    slug: 'customer-story-1sculpt-barre',
    name: '1|SCULPT BARRE',
    logoText: '1|SCULPT',
    image: '/images/5-barre.jpg',
    publishedAt: '2026-09-16T09:00:00Z',
    tags: ['barre', 'pilates'],
    vi: {
      categoryLabel: 'Barre & Chuyển động',
      location: 'Quận 7, TP. Hồ Chí Minh',
      quote:
        'Giao diện bán lẻ tại quầy giúp chúng tôi bán thảm, vớ tập và nước uống trong tích tắc.',
      founderName: 'Châu Bùi Anh',
      founderRole: 'Nhà sáng lập',
      metricValue: '+25%',
      metricLabel: 'Doanh thu bán lẻ quầy',
      highlights: ['Bán hàng trên máy tính bảng', 'Quản lý kho hàng', 'Tích điểm hội viên'],
    },
    en: {
      categoryLabel: 'Barre & Movement',
      location: 'District 7, Ho Chi Minh City',
      quote:
        'The retail POS checkout allows us to sell mats, grip socks, and drinks in seconds.',
      founderName: 'Chau Bui Anh',
      founderRole: 'Founder',
      metricValue: '+25%',
      metricLabel: 'Front-desk retail revenue',
      highlights: ['Tablet POS Checkout', 'Inventory Control', 'Member Rewards'],
    },
  },
  {
    slug: 'customer-story-pi-studio',
    name: 'pi STUDIO',
    logoText: 'pi STUDIO',
    image: '/images/2-pilates.jpg',
    publishedAt: '2026-09-15T09:00:00Z',
    tags: ['pilates'],
    vi: {
      categoryLabel: 'Thảm & Reformer',
      location: 'Tây Hồ, Hà Nội',
      quote:
        'Chính sách hủy muộn tự động đôn học viên từ hàng chờ giúp lớp luôn đủ sĩ số dù có ca báo hủy đột xuất.',
      founderName: 'Đặng Mai Phương',
      founderRole: 'HLV Trưởng',
      metricValue: '100%',
      metricLabel: 'Lấp đầy hàng chờ',
      highlights: ['Chính sách hủy sát giờ', 'Gửi thông báo tự động', 'Báo cáo chuyển đổi'],
    },
    en: {
      categoryLabel: 'Mat & Reformer',
      location: 'Tay Ho, Hanoi',
      quote:
        'Automated late-cancel waitlist bumping keeps class occupancy high even through sudden schedule drops.',
      founderName: 'Dang Mai Phuong',
      founderRole: 'Head Instructor',
      metricValue: '100%',
      metricLabel: 'Waitlist fill rate',
      highlights: ['Late Cancel Policy', 'Automated Messaging', 'Conversion Tracking'],
    },
  },
  {
    slug: 'customer-story-east-of-eden',
    name: 'EAST OF EDEN',
    logoText: 'EAST OF EDEN',
    image: '/images/8-stretch-connect.jpg',
    publishedAt: '2026-09-14T09:00:00Z',
    tags: ['yoga'],
    vi: {
      categoryLabel: 'Chuông xoay & Yoga',
      location: 'Cầu Giấy, Hà Nội',
      quote:
        'Thanh toán tự động đối soát tức thì, studio không bao giờ phải chụp màn hình hay nhầm lẫn số tiền.',
      founderName: 'Hoàng Yến',
      founderRole: 'Đồng sáng lập',
      metricValue: '0%',
      metricLabel: 'Sai lệch tài chính',
      highlights: ['Thanh toán mã chuẩn', 'Hội thảo theo khóa', 'Hồ sơ hội viên toàn diện'],
    },
    en: {
      categoryLabel: 'Sound Healing & Yoga',
      location: 'Cau Giay, Hanoi',
      quote:
        'Instant payment reconciliation ensures zero manual receipts and zero billing discrepancies.',
      founderName: 'Hoang Yen',
      founderRole: 'Co-founder',
      metricValue: '0%',
      metricLabel: 'Financial discrepancy',
      highlights: ['Dynamic QR Payments', 'Workshop Series', '360° Member CRM'],
    },
  },
  {
    slug: 'customer-story-kore-cycle-flow',
    name: 'KORE CYCLE & FLOW',
    logoText: 'KORE',
    image: '/images/7-reception-desk.jpg',
    publishedAt: '2026-09-13T09:00:00Z',
    tags: ['cycling'],
    vi: {
      categoryLabel: 'Đạp xe trong nhà',
      location: 'Quận 3, TP. Hồ Chí Minh',
      quote:
        'Hệ thống bản đồ xe đạp mở cổng đặt theo giờ trưa thứ Hai chạy cực kỳ mượt mà dù cả trăm học viên cùng bấm.',
      founderName: 'Vũ Thanh Hằng',
      founderRole: 'HLV Dẫn dắt',
      metricValue: '10 Phút',
      metricLabel: 'Bán hết 90% vé tuần',
      highlights: ['Bản đồ chọn xe', 'Bán lẻ & thuê giày', 'Thông báo đẩy'],
    },
    en: {
      categoryLabel: 'Indoor Cycling',
      location: 'District 3, Ho Chi Minh City',
      quote:
        'The weekly bike reservation release every Monday noon handles hundreds of simultaneous riders effortlessly.',
      founderName: 'Vu Thanh Hang',
      founderRole: 'Lead Rider',
      metricValue: '10 Mins',
      metricLabel: 'Sold out 90% weekly passes',
      highlights: ['Bike Spot Map', 'Shoe Rental POS', 'Push Notifications'],
    },
  },
  {
    slug: 'customer-story-form-and-flow',
    name: 'FORM & FLOW',
    logoText: 'form & flow',
    image: '/images/9-group-class.jpg',
    publishedAt: '2026-09-12T09:00:00Z',
    tags: ['yoga'],
    vi: {
      categoryLabel: 'Flow Yoga & Giãn cơ',
      location: 'Bình Thạnh, TP. Hồ Chí Minh',
      quote:
        'Học viên rất thích ứng dụng thương hiệu riêng của studio. Mọi thông báo đổi ca, sự kiện đều được gửi qua điện thoại.',
      founderName: 'Trịnh Quốc Cường',
      founderRole: 'Nhà sáng lập',
      metricValue: '4.9★',
      metricLabel: 'Đánh giá trên kho ứng dụng',
      highlights: ['Ứng dụng thương hiệu riêng', 'Đồng bộ lịch', 'Tự động nhắc lịch'],
    },
    en: {
      categoryLabel: 'Flow Yoga & Mobility',
      location: 'Binh Thanh, Ho Chi Minh City',
      quote:
        'Members rave about our custom branded mobile app. Class updates and studio events reach them instantly.',
      founderName: 'Trinh Quoc Cuong',
      founderRole: 'Founder',
      metricValue: '4.9★',
      metricLabel: 'App Store rating',
      highlights: ['Branded Mobile App', 'Calendar Sync', 'Automated Reminders'],
    },
  },
  {
    slug: 'customer-story-pusw-academy',
    name: 'PUSW DANCE ACADEMY',
    logoText: 'PUSW',
    image: '/images/5-open-sign.jpg',
    publishedAt: '2026-09-11T09:00:00Z',
    tags: ['dance'],
    vi: {
      categoryLabel: 'Nhảy & Biên đạo',
      location: 'Quận 1, TP. Hồ Chí Minh',
      quote:
        'Phân chia lớp học theo cấp độ và giảng viên chuyên nghiệp rất mạch lạc. Học viên tự đăng ký khóa học theo chu kỳ.',
      founderName: 'Hoàng Minh Quân',
      founderRole: 'Giám đốc Nghệ thuật',
      metricValue: '+138%',
      metricLabel: 'Doanh thu năm đầu tiên',
      highlights: ['Khóa học định kỳ', 'Thẻ buổi linh hoạt', 'Lịch giảng viên khách'],
    },
    en: {
      categoryLabel: 'Dance & Choreography',
      location: 'District 1, Ho Chi Minh City',
      quote:
        'Clear leveling and faculty scheduling make cyclical course enrollments effortless for dancers.',
      founderName: 'Hoang Minh Quan',
      founderRole: 'Artistic Director',
      metricValue: '+138%',
      metricLabel: 'First-year revenue growth',
      highlights: ['Structured Course Series', 'Drop-in Passes', 'Guest Faculty Roster'],
    },
  },
  {
    slug: 'customer-story-linh-pilates',
    name: 'LINH PILATES',
    logoText: 'LINH PILATES',
    image: '/images/11-Gyrotonic.jpg',
    publishedAt: '2026-09-10T09:00:00Z',
    tags: ['pilates'],
    vi: {
      categoryLabel: 'Pilates Trị liệu 1:1',
      location: 'Thảo Điền, TP. Thủ Đức',
      quote:
        'Hồ sơ bài tập và lịch sử chấn thương của từng học viên được lưu trữ rõ ràng, HLV vào ca biết ngay lộ trình tập.',
      founderName: 'Trần Thảo Linh',
      founderRole: 'Nhà sáng lập',
      metricValue: '100%',
      metricLabel: 'Hài lòng dịch vụ kèm 1:1',
      highlights: ['Hồ sơ ghi chú trị liệu', 'Đặt lịch kèm 1:1', 'Tự động nhắc lịch hẹn'],
    },
    en: {
      categoryLabel: 'Clinical Pilates 1:1',
      location: 'Thao Dien, Thu Duc City',
      quote:
        'Movement notes and injury history stay organized, giving instructors complete clarity before each session.',
      founderName: 'Tran Thao Linh',
      founderRole: 'Founder',
      metricValue: '100%',
      metricLabel: '1:1 Client satisfaction',
      highlights: ['Clinical Therapy Notes', '1:1 Private Booking', 'Automated Appointment Reminders'],
    },
  },
  {
    slug: 'customer-story-zenith-wellness-chain',
    name: 'ZENITH WELLNESS CHAIN',
    logoText: 'ZENITH',
    image: '/images/10-expert-advice.jpg',
    publishedAt: '2026-09-09T09:00:00Z',
    tags: ['multi-location', 'fitness'],
    vi: {
      categoryLabel: 'Chuỗi 10 Cơ sở',
      location: 'Hà Nội & TP. Hồ Chí Minh',
      quote:
        'Quản trị hợp nhất 10 cơ sở với thẻ tập đa chi nhánh giúp hội viên tự do tập tại bất kỳ phòng tập nào.',
      founderName: 'Trịnh Bảo Long',
      founderRole: 'Tổng giám đốc & Sáng lập',
      metricValue: '10 Cơ sở',
      metricLabel: 'Vận hành đồng bộ tức thì',
      highlights: ['Thẻ tập toàn hệ thống', 'Bảng điều khiển đa cơ sở', 'Phân quyền nâng cao'],
    },
    en: {
      categoryLabel: '10-Location Chain',
      location: 'Hanoi & Ho Chi Minh City',
      quote:
        'Unified multi-location access lets members book across any of our 10 studios seamlessly.',
      founderName: 'Trinh Bao Long',
      founderRole: 'CEO & Founder',
      metricValue: '10 Studios',
      metricLabel: 'Synchronized real-time ops',
      highlights: ['All-Access Passes', 'Multi-location Dashboard', 'Granular Role Permissions'],
    },
  },
  {
    slug: 'customer-story-the-barre-lab',
    name: 'THE BARRE LAB',
    logoText: 'BARRE LAB',
    image: '/images/2-laptop-phone.jpg',
    publishedAt: '2026-09-08T09:00:00Z',
    tags: ['barre', 'pilates'],
    vi: {
      categoryLabel: 'Barre & Thể lực',
      location: 'Hai Bà Trưng, Hà Nội',
      quote:
        'Dễ dàng quản lý các gói tập thử và tự động kích hoạt kịch bản chăm sóc khách hàng mới sau buổi đầu tiên.',
      founderName: 'Phạm Kiều Trinh',
      founderRole: 'Nhà sáng lập',
      metricValue: '68%',
      metricLabel: 'Chuyển đổi gói chính thức',
      highlights: ['Chăm sóc khách mới tự động', 'Gói thẻ tập thử', 'Khảo sát hài lòng'],
    },
    en: {
      categoryLabel: 'Barre & Conditioning',
      location: 'Hai Ba Trung, Hanoi',
      quote:
        'Seamlessly manage trial passes and trigger automated welcome nurture sequences after their first visit.',
      founderName: 'Pham Kieu Trinh',
      founderRole: 'Founder',
      metricValue: '68%',
      metricLabel: 'Trial conversion rate',
      highlights: ['Lead Nurture Flows', 'Trial Pass System', 'NPS Surveys'],
    },
  },
  {
    slug: 'customer-story-flow-and-glow',
    name: 'FLOW & GLOW',
    logoText: 'FLOW & GLOW',
    image: '/images/6-boxing.jpg',
    publishedAt: '2026-09-07T09:00:00Z',
    tags: ['yoga'],
    vi: {
      categoryLabel: 'Hot Yoga & Thải độc',
      location: 'Quận 2, TP. Hồ Chí Minh',
      quote:
        'Tính năng gia hạn thẻ tự động qua ví tín dụng giúp dòng tiền studio luôn ổn định qua từng tháng.',
      founderName: 'Kim Oanh',
      founderRole: 'Chủ sáng lập',
      metricValue: '92%',
      metricLabel: 'Tự động tái ký gói',
      highlights: ['Ví tín dụng hội viên', 'Tự động gia hạn thẻ', 'Báo cáo công suất'],
    },
    en: {
      categoryLabel: 'Hot Yoga & Infrared',
      location: 'District 2, Ho Chi Minh City',
      quote:
        'Auto-recurring credit memberships keep our studio monthly cash flow predictable and consistent.',
      founderName: 'Kim Oanh',
      founderRole: 'Owner',
      metricValue: '92%',
      metricLabel: 'Auto-renewal rate',
      highlights: ['Member Credit Wallet', 'Auto-membership Renewal', 'Capacity Analytics'],
    },
  },
  {
    slug: 'customer-story-cyclone-cycle',
    name: 'CYCLONE CYCLE',
    logoText: 'CYCLONE',
    image: '/images/10-fitness.jpg',
    publishedAt: '2026-09-06T09:00:00Z',
    tags: ['cycling'],
    vi: {
      categoryLabel: 'Đạp xe trong nhà',
      location: 'Thanh Xuân, Hà Nội',
      quote:
        'Học viên theo dõi chỉ số năng lượng tiêu hao và bảng xếp hạng trong lớp tập, tạo không khí tập luyện cuồng nhiệt.',
      founderName: 'Tuấn Anh',
      founderRole: 'HLV Trưởng',
      metricValue: '+52%',
      metricLabel: 'Tỷ lệ quay lại tập',
      highlights: ['Bảng xếp hạng thi đua', 'Cộng đồng tập luyện', 'Điểm danh tốc độ cao'],
    },
    en: {
      categoryLabel: 'Indoor Cycling & Beats',
      location: 'Thanh Xuan, Hanoi',
      quote:
        'Riders track calories burned and see live in-class leaderboards, sparking thrilling community energy.',
      founderName: 'Tuan Anh',
      founderRole: 'Lead Coach',
      metricValue: '+52%',
      metricLabel: 'Repeat attendance rate',
      highlights: ['Live Leaderboard', 'Studio Community', 'High-speed Check-in'],
    },
  },
]

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function buildVideoDoc(v: LocalizedVideoSeed, youtubeId: string): {
  content: Prisma.InputJsonValue
  contentHtml: string
} {
  const content: Prisma.InputJsonValue = {
    type: 'doc',
    attrs: {
      customerStory: {
        kind: 'video',
        studioName: v.studioName,
        logoText: v.studioName,
        founderName: v.founderName,
        founderRole: v.role,
        location: v.location,
        categoryLabel: v.category,
        quote: v.quote,
        fullStory: v.fullStory,
        metricValue: v.metric,
        metricLabel: v.metricLabel,
        youtubeId,
        highlights: [],
      },
    },
    content: [
      {
        type: 'blockquote',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: v.quote }] }],
      },
      {
        type: 'paragraph',
        content: [{ type: 'text', text: v.fullStory }],
      },
    ],
  }

  const contentHtml = `<blockquote><p>${escapeHtml(v.quote)}</p></blockquote><p>${escapeHtml(v.fullStory)}</p><p><strong>${escapeHtml(v.metric)}</strong> — ${escapeHtml(v.metricLabel)} (${escapeHtml(v.founderName)}, ${escapeHtml(v.role)} · ${escapeHtml(v.studioName)}, ${escapeHtml(v.location)})</p>`
  return { content, contentHtml }
}

function buildStudioDoc(
  studioName: string,
  logoText: string,
  s: LocalizedStudioSeed,
  isVi: boolean,
): {
  content: Prisma.InputJsonValue
  contentHtml: string
} {
  const headingText = isVi ? 'Giải pháp cốt lõi đã triển khai cùng STUVIN' : 'Key solutions implemented with STUVIN'
  const content: Prisma.InputJsonValue = {
    type: 'doc',
    attrs: {
      customerStory: {
        kind: 'studio',
        studioName,
        logoText,
        founderName: s.founderName,
        founderRole: s.founderRole,
        location: s.location,
        categoryLabel: s.categoryLabel,
        quote: s.quote,
        fullStory: s.quote,
        metricValue: s.metricValue,
        metricLabel: s.metricLabel,
        highlights: s.highlights,
      },
    },
    content: [
      {
        type: 'blockquote',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: s.quote }] }],
      },
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: headingText }],
      },
      {
        type: 'bulletList',
        content: s.highlights.map((item) => ({
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: item }] }],
        })),
      },
    ],
  }

  const highlightsHtml = s.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('')
  const contentHtml = `<blockquote><p>${escapeHtml(s.quote)}</p></blockquote><h2>${escapeHtml(headingText)}</h2><ul>${highlightsHtml}</ul><p><strong>${escapeHtml(s.metricValue)}</strong> — ${escapeHtml(s.metricLabel)} (${escapeHtml(s.founderName)}, ${escapeHtml(s.founderRole)} · ${escapeHtml(s.location)})</p>`
  return { content, contentHtml }
}

async function attachTags(postId: string, tagSlugs: string[], tagMap: Map<string, string>) {
  for (const tagSlug of tagSlugs) {
    const tagId = tagMap.get(tagSlug)
    if (!tagId) continue
    await prisma.blogPostTag.upsert({
      where: { postId_tagId: { postId, tagId } },
      update: {},
      create: { postId, tagId },
    })
  }
}

export async function seedCustomerStories() {
  console.log('🌟 Seeding STUVIN Customer Stories into Blog CMS...')

  // 1. Ensure `customer-stories` category exists
  const category = await prisma.blogCategory.upsert({
    where: { slug: 'customer-stories' },
    update: {
      name: 'Customer Stories',
      description: 'Câu chuyện thành công và hành trình vận hành studio cùng STUVIN.',
      isActive: true,
      deletedAt: null,
    },
    create: {
      name: 'Customer Stories',
      slug: 'customer-stories',
      description: 'Câu chuyện thành công và hành trình vận hành studio cùng STUVIN.',
      sortOrder: 8,
      isActive: true,
    },
  })

  // 2. Ensure tags exist
  const tagMap = new Map<string, string>()
  for (const tag of CUSTOMER_STORY_TAGS) {
    const rec = await prisma.blogTag.upsert({
      where: { slug: tag.slug },
      update: { name: tag.name },
      create: tag,
    })
    tagMap.set(tag.slug, rec.id)
  }

  const adminUser = await prisma.user.findFirst({ where: { isSuperAdmin: true } })
  const authorId = adminUser?.id ?? null

  // 3. Seed 4 Video Testimonials
  for (const story of VIDEO_STORY_SEEDS) {
    const viDoc = buildVideoDoc(story.vi, story.youtubeId)
    const enDoc = buildVideoDoc(story.en, story.youtubeId)
    const publishedAt = new Date(story.publishedAt)

    const post = await prisma.blogPost.upsert({
      where: { slug: story.slug },
      update: {
        title: story.vi.title,
        excerpt: story.vi.quote,
        content: viDoc.content,
        contentHtml: viDoc.contentHtml,
        featuredImage: story.image,
        featuredImageAlt: `${story.vi.studioName} — ${story.vi.founderName}`,
        status: 'PUBLISHED',
        isFeatured: true,
        primaryCategoryId: category.id,
        authorId,
        authorName: story.vi.founderName,
        readingTimeMinutes: 3,
        seoTitle: `${story.vi.studioName} | Câu chuyện khách hàng STUVIN`,
        seoDescription: story.vi.quote,
        publishedAt,
        deletedAt: null,
      },
      create: {
        slug: story.slug,
        title: story.vi.title,
        excerpt: story.vi.quote,
        content: viDoc.content,
        contentHtml: viDoc.contentHtml,
        featuredImage: story.image,
        featuredImageAlt: `${story.vi.studioName} — ${story.vi.founderName}`,
        status: 'PUBLISHED',
        isFeatured: true,
        primaryCategoryId: category.id,
        authorId,
        authorName: story.vi.founderName,
        readingTimeMinutes: 3,
        seoTitle: `${story.vi.studioName} | Câu chuyện khách hàng STUVIN`,
        seoDescription: story.vi.quote,
        publishedAt,
      },
    })

    await attachTags(post.id, story.tags, tagMap)

    await prisma.blogPostTranslation.upsert({
      where: { postId_locale: { postId: post.id, locale: 'vi' } },
      update: {
        title: story.vi.title,
        excerpt: story.vi.quote,
        content: viDoc.content,
        contentHtml: viDoc.contentHtml,
        seoTitle: `${story.vi.studioName} | Câu chuyện khách hàng STUVIN`,
        seoDescription: story.vi.quote,
      },
      create: {
        postId: post.id,
        locale: 'vi',
        title: story.vi.title,
        excerpt: story.vi.quote,
        content: viDoc.content,
        contentHtml: viDoc.contentHtml,
        seoTitle: `${story.vi.studioName} | Câu chuyện khách hàng STUVIN`,
        seoDescription: story.vi.quote,
      },
    })

    await prisma.blogPostTranslation.upsert({
      where: { postId_locale: { postId: post.id, locale: 'en' } },
      update: {
        title: story.en.title,
        excerpt: story.en.quote,
        content: enDoc.content,
        contentHtml: enDoc.contentHtml,
        seoTitle: `${story.en.studioName} | STUVIN Customer Story`,
        seoDescription: story.en.quote,
      },
      create: {
        postId: post.id,
        locale: 'en',
        title: story.en.title,
        excerpt: story.en.quote,
        content: enDoc.content,
        contentHtml: enDoc.contentHtml,
        seoTitle: `${story.en.studioName} | STUVIN Customer Story`,
        seoDescription: story.en.quote,
      },
    })
  }

  // 4. Seed 15 Behind-the-Scenes Studio Stories
  for (const story of STUDIO_STORY_SEEDS) {
    const viDoc = buildStudioDoc(story.name, story.logoText, story.vi, true)
    const enDoc = buildStudioDoc(story.name, story.logoText, story.en, false)
    const publishedAt = new Date(story.publishedAt)

    const post = await prisma.blogPost.upsert({
      where: { slug: story.slug },
      update: {
        title: `${story.name} — ${story.vi.categoryLabel}`,
        excerpt: story.vi.quote,
        content: viDoc.content,
        contentHtml: viDoc.contentHtml,
        featuredImage: story.image,
        featuredImageAlt: `${story.name} — STUVIN Customer Story`,
        status: 'PUBLISHED',
        isFeatured: false,
        primaryCategoryId: category.id,
        authorId,
        authorName: story.vi.founderName,
        readingTimeMinutes: 2,
        seoTitle: `${story.name} | Câu chuyện khách hàng STUVIN`,
        seoDescription: story.vi.quote,
        publishedAt,
        deletedAt: null,
      },
      create: {
        slug: story.slug,
        title: `${story.name} — ${story.vi.categoryLabel}`,
        excerpt: story.vi.quote,
        content: viDoc.content,
        contentHtml: viDoc.contentHtml,
        featuredImage: story.image,
        featuredImageAlt: `${story.name} — STUVIN Customer Story`,
        status: 'PUBLISHED',
        isFeatured: false,
        primaryCategoryId: category.id,
        authorId,
        authorName: story.vi.founderName,
        readingTimeMinutes: 2,
        seoTitle: `${story.name} | Câu chuyện khách hàng STUVIN`,
        seoDescription: story.vi.quote,
        publishedAt,
      },
    })

    await attachTags(post.id, story.tags, tagMap)

    await prisma.blogPostTranslation.upsert({
      where: { postId_locale: { postId: post.id, locale: 'vi' } },
      update: {
        title: `${story.name} — ${story.vi.categoryLabel}`,
        excerpt: story.vi.quote,
        content: viDoc.content,
        contentHtml: viDoc.contentHtml,
        seoTitle: `${story.name} | Câu chuyện khách hàng STUVIN`,
        seoDescription: story.vi.quote,
      },
      create: {
        postId: post.id,
        locale: 'vi',
        title: `${story.name} — ${story.vi.categoryLabel}`,
        excerpt: story.vi.quote,
        content: viDoc.content,
        contentHtml: viDoc.contentHtml,
        seoTitle: `${story.name} | Câu chuyện khách hàng STUVIN`,
        seoDescription: story.vi.quote,
      },
    })

    await prisma.blogPostTranslation.upsert({
      where: { postId_locale: { postId: post.id, locale: 'en' } },
      update: {
        title: `${story.name} — ${story.en.categoryLabel}`,
        excerpt: story.en.quote,
        content: enDoc.content,
        contentHtml: enDoc.contentHtml,
        seoTitle: `${story.name} | STUVIN Customer Story`,
        seoDescription: story.en.quote,
      },
      create: {
        postId: post.id,
        locale: 'en',
        title: `${story.name} — ${story.en.categoryLabel}`,
        excerpt: story.en.quote,
        content: enDoc.content,
        contentHtml: enDoc.contentHtml,
        seoTitle: `${story.name} | STUVIN Customer Story`,
        seoDescription: story.en.quote,
      },
    })
  }

  console.log(
    `✅ Seeded ${VIDEO_STORY_SEEDS.length} video stories + ${STUDIO_STORY_SEEDS.length} studio stories (VI + EN) into Blog CMS category "customer-stories".`,
  )
}

seedCustomerStories()
  .catch((err) => {
    console.error('❌ Failed to seed STUVIN Customer Stories:', err)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
