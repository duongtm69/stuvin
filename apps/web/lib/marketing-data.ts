/**
 * apps/web/lib/marketing-data.ts
 * Structured bilingual marketing data for STUVIN marketing pages
 * (Studios, Features, Customer Stories, Pricing, Opening Studio)
 */

export interface StudioSolutionData {
  slug: string
  name: string
  category: string
  tagline: string
  headline: string
  description: string
  heroBadge: string
  stats: {
    growth: string
    growthLabel: string
    retention: string
    retentionLabel: string
    timeSaved: string
    timeSavedLabel: string
  }
  valueCards: Array<{
    title: string
    description: string
    highlight: string
    tag: string
  }>
  featuresList: Array<{
    title: string
    description: string
    iconName: string
  }>
  testimonial: {
    quote: string
    author: string
    role: string
    studioName: string
    location: string
  }
  faqs: Array<{
    question: string
    answer: string
  }>
}

export interface StudioSolution extends StudioSolutionData {
  vi: StudioSolutionData
  en: StudioSolutionData
}

export interface FeatureDetailData {
  slug: string
  title: string
  subtitle: string
  headline?: string
  tagline: string
  description: string
  category: string
  heroBadge: string
  keyStats: Array<{
    value: string
    label: string
  }>
  deepDives: Array<{
    title: string
    description: string
    bullets: string[]
    metric: string
  }>
  benefits: Array<{
    title: string
    description: string
  }>
  faqs: Array<{
    question: string
    answer: string
  }>
  images?: {
    hero?: string
    bento?: string
    testimonial?: string
  }
}

export interface FeatureDetail extends FeatureDetailData {
  vi: FeatureDetailData
  en: FeatureDetailData
}

export interface CustomerStoryData {
  id: string
  studioName: string
  category: string
  categoryLabel: string
  location: string
  logoText: string
  founderName: string
  founderRole: string
  headline: string
  quote: string
  metric1: {
    value: string
    label: string
  }
  metric2: {
    value: string
    label: string
  }
  storySummary: string
  tags: string[]
  image?: string
}

export interface CustomerStory extends CustomerStoryData {
  image?: string
  vi: CustomerStoryData
  en: CustomerStoryData
}

export const STUDIO_SOLUTIONS: Record<string, StudioSolution> = {
  'dance-studio-software': {
    slug: 'dance-studio-software',
    name: 'Dance & Múa cột',
    category: 'Nghệ thuật & Nhảy múa',
    tagline: 'Phần mềm quản lý chuyên biệt cho Dance Studio & Pole Dance',
    headline: 'Nền tảng tối ưu cho các Dance Studio luôn hướng tới sự hoàn hảo',
    description: 'Giúp dance studio của bạn vận hành nhịp nhàng: phân phối ca học theo trình độ, xếp lịch giảng viên, nhận học viên vãng lai và xây dựng hành trình đặt chỗ mượt mà không ma sát.',
    heroBadge: 'Chuyên biệt cho Dance & Pole Dance Studio',
    stats: {
      growth: '+138%',
      growthLabel: 'Tăng trưởng doanh thu năm đầu tiên',
      retention: '92%',
      retentionLabel: 'Học viên gia hạn thẻ định kỳ',
      timeSaved: '18 giờ',
      timeSavedLabel: 'Tiết kiệm thời gian quản trị mỗi tuần'
    },
    valueCards: [
      {
        title: 'Đặt chỗ chuẩn phong cách thương hiệu',
        description: 'Cung cấp hành trình đặt lớp trực quan, mượt mà trên ứng dụng di động mang nhận diện riêng của Studio và widget nhúng website.',
        highlight: 'Đặt chỗ 3 chạm',
        tag: 'Trải nghiệm học viên'
      },
      {
        title: 'Thẻ tập & Gói học viên linh hoạt',
        description: 'Tùy biến đa dạng: thẻ theo buổi vãng lai, gói khóa học theo lộ trình, hội viên không giới hạn và lớp kèm riêng 1:1 chuyên sâu.',
        highlight: 'Đa dạng gói thẻ',
        tag: 'Doanh thu định kỳ'
      },
      {
        title: 'Xếp lịch ca học thông minh',
        description: 'Vận hành song song các lớp khóa dài hạn và lớp nhảy tự do trên cùng một thời khóa biểu, với gợi ý xếp lịch tự động dựa trên nhu cầu thực tế.',
        highlight: 'Ma trận lịch thông minh',
        tag: 'Tối ưu công suất'
      },
      {
        title: 'Thay thế giáo viên không gián đoạn',
        description: 'Xử lý linh hoạt khi giáo viên có lịch đột xuất: hệ thống tự động tìm người dạy thay phù hợp và gửi thông báo tức thời cho toàn bộ học viên trong lớp.',
        highlight: 'Tìm người dạy thay tự động',
        tag: 'Vận hành đội ngũ'
      },
      {
        title: 'Dữ liệu dự báo giữ chân học viên',
        description: 'Theo dõi hành vi học tập, phát hiện sớm các học viên có dấu hiệu thưa dần lịch tập để kịp thời chăm sóc và giữ chân trước khi họ rời đi.',
        highlight: 'Thông tin giữ chân học viên',
        tag: 'Duy trì gắn kết'
      }
    ],
    featuresList: [
      {
        title: 'Xếp lịch ca học nhảy thông minh',
        description: 'Dễ dàng quản lý ca học theo thể loại (Hip-hop, Biên đạo, K-pop, Đương đại, Múa cột) và cấp độ (Cơ bản, Trung cấp, Chuyên sâu).',
        iconName: 'CalendarCheck'
      },
      {
        title: 'Bản đồ chọn vị trí sàn tập',
        description: 'Cho phép học viên tự chọn vị trí cột múa hoặc vị trí đứng trên sàn nhảy ngay khi đặt chỗ trên ứng dụng.',
        iconName: 'Desktop'
      },
      {
        title: 'Hàng chờ thông minh tự động lấp chỗ',
        description: 'Tự động đôn học viên tiếp theo từ danh sách chờ vào lớp ngay khi có người hủy sát giờ, giảm thiểu tối đa chỗ trống lãng phí.',
        iconName: 'UserCheck'
      },
      {
        title: 'Tính lương và thù lao giáo viên tự động',
        description: 'Tính toán chính xác thù lao giảng viên theo số lượng học viên thực tế, mức khoán theo ca hoặc theo giờ giảng dạy.',
        iconName: 'Calculator'
      },
      {
        title: 'Quản lý đa phòng tập & đa cơ sở',
        description: 'Hợp nhất số liệu doanh thu và phân bổ học viên giữa các phòng tập trên một bảng điều khiển duy nhất.',
        iconName: 'Buildings'
      },
      {
        title: 'Thanh toán VietQR tức thì',
        description: 'Quét mã VietQR động đối soát tức thì tại quầy lễ tân hoặc trên ứng dụng di động.',
        iconName: 'QrCode'
      }
    ],
    testimonial: {
      quote: 'Từ khi chuyển sang STUVIN, chúng tôi không còn mất hàng giờ kiểm tra hóa đơn chuyển khoản hay sổ điểm danh giấy. Học viên rất thích đặt lịch qua ứng dụng, tỷ lệ lấp đầy lớp tăng thêm 45%!',
      author: 'Hoàng Minh Quân',
      role: 'Sáng lập & Giám đốc Nghệ thuật',
      studioName: 'PUSW Dance Academy',
      location: 'Quận 1, TP. Hồ Chí Minh'
    },
    faqs: [
      {
        question: 'STUVIN hỗ trợ cả lớp theo khóa dài hạn và lớp học vãng lai như thế nào?',
        answer: 'Hệ thống cho phép bạn cấu hình song song cả hai hình thức: học viên có thể mua trọn gói khóa học 8-12 tuần hoặc mua vé lẻ từng buổi để đặt vào các vị trí còn trống.'
      },
      {
        question: 'Học viên hủy lịch sát giờ thì hệ thống xử lý ra sao?',
        answer: 'Bạn có thể cài đặt khung giờ hủy lịch linh hoạt (ví dụ: trước 2 giờ). Nếu hủy hợp lệ, lượt tập được hoàn tự động vào tài khoản và hệ thống sẽ nhắn cho học viên trong hàng chờ.'
      },
      {
        question: 'Phần mềm có hỗ trợ quản lý nhiều phòng tập trong cùng một studio không?',
        answer: 'Có. Bạn có thể phân chia phòng Studio 1, Studio 2, phòng tập cột riêng biệt để tránh tình trạng trùng phòng hoặc nhầm lẫn giáo viên.'
      },
      {
        question: 'Thời gian chuyển đổi dữ liệu từ phần mềm cũ sang STUVIN mất bao lâu?',
        answer: 'Đội ngũ kỹ thuật của STUVIN sẽ hỗ trợ import toàn bộ danh sách học viên, số buổi còn hạn và gói thẻ của bạn chỉ trong vòng 24 đến 48 giờ mà không gián đoạn việc đặt lớp.'
      }
    ],
    vi: {
      slug: 'dance-studio-software',
      name: 'Dance & Múa cột',
      category: 'Nghệ thuật & Nhảy múa',
      tagline: 'Phần mềm quản lý chuyên biệt cho Dance Studio & Pole Dance',
      headline: 'Nền tảng tối ưu cho các Dance Studio luôn hướng tới sự hoàn hảo',
      description: 'Giúp dance studio của bạn vận hành nhịp nhàng: phân phối ca học theo trình độ, xếp lịch giảng viên, nhận học viên vãng lai và xây dựng hành trình đặt chỗ mượt mà không ma sát.',
      heroBadge: 'Chuyên biệt cho Dance & Pole Dance Studio',
      stats: {
        growth: '+138%',
        growthLabel: 'Tăng trưởng doanh thu năm đầu tiên',
        retention: '92%',
        retentionLabel: 'Học viên gia hạn thẻ định kỳ',
        timeSaved: '18 giờ',
        timeSavedLabel: 'Tiết kiệm thời gian quản trị mỗi tuần'
      },
      valueCards: [
        {
          title: 'Đặt chỗ chuẩn phong cách thương hiệu',
          description: 'Cung cấp hành trình đặt lớp trực quan, mượt mà trên ứng dụng di động mang nhận diện riêng của Studio và widget nhúng website.',
          highlight: 'Đặt chỗ 3 chạm',
          tag: 'Trải nghiệm học viên'
        },
        {
          title: 'Thẻ tập & Gói học viên linh hoạt',
          description: 'Tùy biến đa dạng: thẻ theo buổi vãng lai, gói khóa học theo lộ trình, hội viên không giới hạn và lớp kèm riêng 1:1 chuyên sâu.',
          highlight: 'Đa dạng gói thẻ',
          tag: 'Doanh thu định kỳ'
        },
        {
          title: 'Xếp lịch ca học thông minh',
          description: 'Vận hành song song các lớp khóa dài hạn và lớp nhảy tự do trên cùng một thời khóa biểu, với gợi ý xếp lịch tự động dựa trên nhu cầu thực tế.',
          highlight: 'Ma trận lịch thông minh',
          tag: 'Tối ưu công suất'
        },
        {
          title: 'Thay thế giáo viên không gián đoạn',
          description: 'Xử lý linh hoạt khi giáo viên có lịch đột xuất: hệ thống tự động tìm người dạy thay phù hợp và gửi thông báo tức thời cho toàn bộ học viên trong lớp.',
          highlight: 'Tìm người dạy thay tự động',
          tag: 'Vận hành đội ngũ'
        },
        {
          title: 'Dữ liệu dự báo giữ chân học viên',
          description: 'Theo dõi hành vi học tập, phát hiện sớm các học viên có dấu hiệu thưa dần lịch tập để kịp thời chăm sóc và giữ chân trước khi họ rời đi.',
          highlight: 'Thông tin giữ chân học viên',
          tag: 'Duy trì gắn kết'
        }
      ],
      featuresList: [
        {
          title: 'Xếp lịch ca học nhảy thông minh',
          description: 'Dễ dàng quản lý ca học theo thể loại (Hip-hop, Biên đạo, K-pop, Đương đại, Múa cột) và cấp độ (Cơ bản, Trung cấp, Chuyên sâu).',
          iconName: 'CalendarCheck'
        },
        {
          title: 'Bản đồ chọn vị trí sàn tập',
          description: 'Cho phép học viên tự chọn vị trí cột múa hoặc vị trí đứng trên sàn nhảy ngay khi đặt chỗ trên ứng dụng.',
          iconName: 'Desktop'
        },
        {
          title: 'Hàng chờ thông minh tự động lấp chỗ',
          description: 'Tự động đôn học viên tiếp theo từ danh sách chờ vào lớp ngay khi có người hủy sát giờ, giảm thiểu tối đa chỗ trống lãng phí.',
          iconName: 'UserCheck'
        },
        {
          title: 'Tính lương và thù lao giáo viên tự động',
          description: 'Tính toán chính xác thù lao giảng viên theo số lượng học viên thực tế, mức khoán theo ca hoặc theo giờ giảng dạy.',
          iconName: 'Calculator'
        },
        {
          title: 'Quản lý đa phòng tập & đa cơ sở',
          description: 'Hợp nhất số liệu doanh thu và phân bổ học viên giữa các phòng tập trên một bảng điều khiển duy nhất.',
          iconName: 'Buildings'
        },
        {
          title: 'Thanh toán VietQR tức thì',
          description: 'Quét mã VietQR động đối soát tức thì tại quầy lễ tân hoặc trên ứng dụng di động.',
          iconName: 'QrCode'
        }
      ],
      testimonial: {
        quote: 'Từ khi chuyển sang STUVIN, chúng tôi không còn mất hàng giờ kiểm tra hóa đơn chuyển khoản hay sổ điểm danh giấy. Học viên rất thích đặt lịch qua ứng dụng, tỷ lệ lấp đầy lớp tăng thêm 45%!',
        author: 'Hoàng Minh Quân',
        role: 'Sáng lập & Giám đốc Nghệ thuật',
        studioName: 'PUSW Dance Academy',
        location: 'Quận 1, TP. Hồ Chí Minh'
      },
      faqs: [
        {
          question: 'STUVIN hỗ trợ cả lớp theo khóa dài hạn và lớp học vãng lai như thế nào?',
          answer: 'Hệ thống cho phép bạn cấu hình song song cả hai hình thức: học viên có thể mua trọn gói khóa học 8-12 tuần hoặc mua vé lẻ từng buổi để đặt vào các vị trí còn trống.'
        },
        {
          question: 'Học viên hủy lịch sát giờ thì hệ thống xử lý ra sao?',
          answer: 'Bạn có thể cài đặt khung giờ hủy lịch linh hoạt (ví dụ: trước 2 giờ). Nếu hủy hợp lệ, lượt tập được hoàn tự động vào tài khoản và hệ thống sẽ nhắn cho học viên trong hàng chờ.'
        },
        {
          question: 'Phần mềm có hỗ trợ quản lý nhiều phòng tập trong cùng một studio không?',
          answer: 'Có. Bạn có thể phân chia phòng Studio 1, Studio 2, phòng tập cột riêng biệt để tránh tình trạng trùng phòng hoặc nhầm lẫn giáo viên.'
        },
        {
          question: 'Thời gian chuyển đổi dữ liệu từ phần mềm cũ sang STUVIN mất bao lâu?',
          answer: 'Đội ngũ kỹ thuật của STUVIN sẽ hỗ trợ import toàn bộ danh sách học viên, số buổi còn hạn và gói thẻ của bạn chỉ trong vòng 24 đến 48 giờ mà không gián đoạn việc đặt lớp.'
        }
      ]
    },
    en: {
      slug: 'dance-studio-software',
      name: 'Dance & Aerial Studios',
      category: 'Performing Arts & Movement',
      tagline: 'Purpose-Built Management Software for Dance & Aerial Studios',
      headline: 'The Complete Operating Platform for Modern Dance Studios',
      description: 'Keep your dance studio moving in rhythm: level-based class scheduling, instructor roster management, drop-in bookings, and frictionless member mobile checkout.',
      heroBadge: 'Purpose-Built for Dance & Aerial Studios',
      stats: {
        growth: '+138%',
        growthLabel: 'First-year revenue growth',
        retention: '92%',
        retentionLabel: 'Recurring member retention rate',
        timeSaved: '18 hrs',
        timeSavedLabel: 'Admin hours saved every week'
      },
      valueCards: [
        {
          title: 'Branded Mobile Booking Experience',
          description: 'Deliver an intuitive, frictionless booking journey on custom iOS/Android apps and embeddable website widgets.',
          highlight: '3-Tap Booking',
          tag: 'Member Experience'
        },
        {
          title: 'Flexible Passes & Tiered Memberships',
          description: 'Offer drop-in credits, term-based structured courses, unlimited passes, and private 1-on-1 dance coaching.',
          highlight: 'Flexible Passes',
          tag: 'Recurring Revenue'
        },
        {
          title: 'Smart Timetable Scheduling',
          description: 'Seamlessly schedule both drop-in workshops and recurring progressive terms on a single unified timetable.',
          highlight: 'Smart Timetable',
          tag: 'Capacity Optimization'
        },
        {
          title: 'Frictionless Teacher Substitution',
          description: 'Instantly resolve sudden instructor absences: find verified substitutes and automatically notify attending students.',
          highlight: 'Auto Substitution',
          tag: 'Staff Operations'
        },
        {
          title: 'Predictive Student Retention',
          description: 'Track class attendance trends and automatically identify at-risk dancers before they churn.',
          highlight: 'Retention Insights',
          tag: 'Member Engagement'
        }
      ],
      featuresList: [
        {
          title: 'Level-Based Timetable Scheduling',
          description: 'Organize classes by genre (Hip-hop, Choreography, K-pop, Contemporary, Pole) and dancer experience levels.',
          iconName: 'CalendarCheck'
        },
        {
          title: 'Spot & Pole Map Reservation',
          description: 'Allow dancers to select their preferred pole station or dance floor spot upon booking.',
          iconName: 'Desktop'
        },
        {
          title: 'Smart Automated Waitlists',
          description: 'Automatically fill empty spots by instantly notifying and promoting waitlisted dancers when cancellations occur.',
          iconName: 'UserCheck'
        },
        {
          title: 'Automated Instructor Payroll',
          description: 'Calculate accurate wages based on student headcounts, flat shift rates, or studio teaching hours.',
          iconName: 'Calculator'
        },
        {
          title: 'Multi-Room & Multi-Location Control',
          description: 'Consolidate revenue metrics and dancer allocations across all studio locations from a single dashboard.',
          iconName: 'Buildings'
        },
        {
          title: 'Instant QR Code Payments',
          description: 'Scan dynamic VietQR codes with automated sub-second reconciliation at front desk or on mobile apps.',
          iconName: 'QrCode'
        }
      ],
      testimonial: {
        quote: 'Since switching to STUVIN, our studio no longer spends hours manually checking bank transfers or paper attendance sheets. Students love booking on the mobile app, and class fill rates jumped 45%!',
        author: 'Hoang Minh Quan',
        role: 'Founder & Artistic Director',
        studioName: 'PUSW Dance Academy',
        location: 'District 1, Ho Chi Minh City'
      },
      faqs: [
        {
          question: 'How does STUVIN support both term courses and casual drop-ins?',
          answer: 'STUVIN lets you configure both tracks concurrently on one timetable: students can purchase structured 8-12 week passes or book remaining drop-in spots.'
        },
        {
          question: 'Can students cancel classes and receive automatic credits?',
          answer: 'Yes. You configure the cancellation window (e.g. 2 hours before start). If cancelled within policy, credits return automatically and waitlisted dancers are promoted.'
        },
        {
          question: 'Can I manage multiple rooms and separate studio branches?',
          answer: 'Absolutely. STUVIN natively supports multi-room and multi-location setups, preventing double-bookings and room conflicts completely.'
        },
        {
          question: 'How long does data migration from old software take?',
          answer: 'STUVIN onboarding specialists migrate your active member roster, remaining package balances, and schedule history within 24 to 48 hours with zero studio downtime.'
        }
      ]
    }
  },
  'yoga-studio-software': {
    slug: 'yoga-studio-software',
    name: 'Yoga & Thiền định',
    category: 'Thân tâm & Trị liệu',
    tagline: 'Phần mềm quản lý Yoga Studio tĩnh tại, chuẩn mực và tinh tế',
    headline: 'Không gian tĩnh lặng cho phòng tập Yoga của bạn thăng hoa',
    description: 'Giữ trọn trải nghiệm an yên cho hội viên từ lúc đặt thảm đến khi kết thúc buổi tập: đặt vị trí thảm trực quan, điểm danh một chạm không ồn ào và quản lý gói hội viên định kỳ bền vững.',
    heroBadge: 'Dành riêng cho Yoga Studio & Không gian Thiền',
    stats: {
      growth: '+115%',
      growthLabel: 'Tăng trưởng doanh thu hội viên năm',
      retention: '94%',
      retentionLabel: 'Tỷ lệ học viên tái ký thẻ định kỳ',
      timeSaved: '15 giờ',
      timeSavedLabel: 'Tiết kiệm thời gian chăm sóc hội viên/tuần'
    },
    valueCards: [
      {
        title: 'Bản đồ chọn thảm trực quan',
        description: 'Học viên tự chọn vị trí thảm yêu thích gần cửa sổ hay cạnh bục giảng viên, mang lại sự riêng tư và thoải mái tối đa.',
        highlight: 'Sơ đồ thảm trực quan',
        tag: 'Trải nghiệm cá nhân hóa'
      },
      {
        title: 'Điểm danh không lời tại cửa',
        description: 'Học viên quét mã QR check-in trong 2 giây tại quầy tiếp đón mà không phá vỡ bầu không khí tĩnh tại của phòng tập thiền.',
        highlight: 'Điểm danh không lời',
        tag: 'Vận hành tinh tế'
      },
      {
        title: 'Quản lý hội viên & chu kỳ gói',
        description: 'Cung cấp các gói tập tuần, tháng, thẻ năm hoặc hội viên không giới hạn với chính sách đóng băng thẻ linh hoạt khi học viên đi công tác.',
        highlight: 'Đóng băng thẻ linh hoạt',
        tag: 'Gắn kết bền vững'
      },
      {
        title: 'Khóa tu tập & Sự kiện chuyên đề',
        description: 'Bán vé các buổi hội thảo cuối tuần, sự kiện âm thanh chuông xoay hoặc chương trình đào tạo huấn luyện viên 200 giờ dễ dàng.',
        highlight: 'Sự kiện chuyên đề',
        tag: 'Đa dạng nguồn thu'
      },
      {
        title: 'Tự động hóa chăm sóc hội viên',
        description: 'Gửi tin nhắn nhắc lịch học, gửi lời chúc sinh nhật và khảo sát cảm nhận sau buổi tập hoàn toàn tự động qua Zalo.',
        highlight: 'Chăm sóc hội viên tự động',
        tag: 'Nuôi dưỡng cộng đồng'
      }
    ],
    featuresList: [
      {
        title: 'Sơ đồ thảm tập tương tác',
        description: 'Hiển thị sơ đồ bố trí thảm thực tế của phòng tập, cho phép học viên giữ thảm chỉ với 1 chạm trên điện thoại.',
        iconName: 'Desktop'
      },
      {
        title: 'Lịch lớp theo trường phái Yoga',
        description: 'Phân loại rõ ràng các trường phái: Hatha, Vinyasa, Yin, Ashtanga, Aerial Yoga và thiền chuông xoay Tây Tạng.',
        iconName: 'CalendarCheck'
      },
      {
        title: 'Quản lý hội viên đóng băng thẻ',
        description: 'Học viên có thể tự gửi yêu cầu bảo lưu thẻ tập kèm lý do chính đáng ngay trên ứng dụng di động.',
        iconName: 'UserCheck'
      },
      {
        title: 'Cổng thanh toán học phí VietQR',
        description: 'Thanh toán trực tiếp bằng quét mã QR tài khoản studio, không tốn phí trung gian, kích hoạt thẻ tập ngay tức thì.',
        iconName: 'QrCode'
      },
      {
        title: 'Bán lẻ thảm & phụ kiện tập',
        description: 'Quản lý kho thảm tập cao cấp, gạch xốp, tinh dầu và trang phục tập luyện với tính năng POS thu ngân tiện lợi.',
        iconName: 'CreditCard'
      },
      {
        title: 'Hồ sơ sức khỏe học viên',
        description: 'Lưu trữ tiền sử chấn thương, tình trạng cột sống và mục tiêu luyện tập để giáo viên điều chỉnh tư thế phù hợp.',
        iconName: 'Calculator'
      }
    ],
    testimonial: {
      quote: 'Học viên Yoga trân trọng không gian an tĩnh. STUVIN giúp quy trình check-in và đặt thảm diễn ra hoàn toàn êm đẹp, không còn tiếng chuông máy tính hay thủ tục rườm rà tại quầy.',
      author: 'Nguyễn Thị Mai Lan',
      role: 'Chủ sáng lập & Master Yoga',
      studioName: 'Ananda Yoga Sanctuary',
      location: 'Tây Hồ, Hà Nội'
    },
    faqs: [
      {
        question: 'Làm thế nào để cấu hình chính sách bảo lưu/đóng băng thẻ tập?',
        answer: 'Bạn có thể thiết lập số ngày bảo lưu tối đa cho từng gói thẻ (ví dụ gói năm được bảo lưu 30 ngày). Khi kích hoạt, hệ thống sẽ tự động gia hạn ngày hết hạn của thẻ tương ứng.'
      },
      {
        question: 'STUVIN có hỗ trợ mở bán vé sự kiện hoặc khóa đào tạo HLV không?',
        answer: 'Có. Bạn có thể tạo các sự kiện độc lập với chính sách giá riêng biệt, nhận thanh toán VietQR và xuất vé điện tử kèm mã QR vào cửa cho người tham dự.'
      },
      {
        question: 'Phần mềm có phân quyền được cho nhiều giáo viên khác nhau không?',
        answer: 'Có. Mỗi giáo viên có tài khoản riêng để xem danh sách học viên trong lớp, ghi chú tiền sử chấn thương và điểm danh mà không thấy dữ liệu tài chính của studio.'
      },
      {
        question: 'Hệ thống có gửi thông báo nhắc lịch cho học viên không?',
        answer: 'Có. Hệ thống tự động gửi thông báo qua ứng dụng hoặc tin nhắn Zalo trước buổi tập 2 giờ để nhắc học viên chuẩn bị và hạn chế tình trạng vắng mặt không báo trước.'
      }
    ],
    vi: {
      slug: 'yoga-studio-software',
      name: 'Yoga & Thiền định',
      category: 'Thân tâm & Trị liệu',
      tagline: 'Phần mềm quản lý Yoga Studio tĩnh tại, chuẩn mực và tinh tế',
      headline: 'Không gian tĩnh lặng cho phòng tập Yoga của bạn thăng hoa',
      description: 'Giữ trọn trải nghiệm an yên cho hội viên từ lúc đặt thảm đến khi kết thúc buổi tập: đặt vị trí thảm trực quan, điểm danh một chạm không ồn ào và quản lý gói hội viên định kỳ bền vững.',
      heroBadge: 'Dành riêng cho Yoga Studio & Không gian Thiền',
      stats: {
        growth: '+115%',
        growthLabel: 'Tăng trưởng doanh thu hội viên năm',
        retention: '94%',
        retentionLabel: 'Tỷ lệ học viên tái ký thẻ định kỳ',
        timeSaved: '15 giờ',
        timeSavedLabel: 'Tiết kiệm thời gian chăm sóc hội viên/tuần'
      },
      valueCards: [
        {
          title: 'Bản đồ chọn thảm trực quan',
          description: 'Học viên tự chọn vị trí thảm yêu thích gần cửa sổ hay cạnh bục giảng viên, mang lại sự riêng tư và thoải mái tối đa.',
          highlight: 'Sơ đồ thảm trực quan',
          tag: 'Trải nghiệm cá nhân hóa'
        },
        {
          title: 'Điểm danh không lời tại cửa',
          description: 'Học viên quét mã QR check-in trong 2 giây tại quầy tiếp đón mà không phá vỡ bầu không khí tĩnh tại của phòng tập thiền.',
          highlight: 'Điểm danh không lời',
          tag: 'Vận hành tinh tế'
        },
        {
          title: 'Quản lý hội viên & chu kỳ gói',
          description: 'Cung cấp các gói tập tuần, tháng, thẻ năm hoặc hội viên không giới hạn với chính sách đóng băng thẻ linh hoạt khi học viên đi công tác.',
          highlight: 'Đóng băng thẻ linh hoạt',
          tag: 'Gắn kết bền vững'
        },
        {
          title: 'Khóa tu tập & Sự kiện chuyên đề',
          description: 'Bán vé các buổi hội thảo cuối tuần, sự kiện âm thanh chuông xoay hoặc chương trình đào tạo huấn luyện viên 200 giờ dễ dàng.',
          highlight: 'Sự kiện chuyên đề',
          tag: 'Đa dạng nguồn thu'
        },
        {
          title: 'Tự động hóa chăm sóc hội viên',
          description: 'Gửi tin nhắn nhắc lịch học, gửi lời chúc sinh nhật và khảo sát cảm nhận sau buổi tập hoàn toàn tự động qua Zalo.',
          highlight: 'Chăm sóc hội viên tự động',
          tag: 'Nuôi dưỡng cộng đồng'
        }
      ],
      featuresList: [
        {
          title: 'Sơ đồ thảm tập tương tác',
          description: 'Hiển thị sơ đồ bố trí thảm thực tế của phòng tập, cho phép học viên giữ thảm chỉ với 1 chạm trên điện thoại.',
          iconName: 'Desktop'
        },
        {
          title: 'Lịch lớp theo trường phái Yoga',
          description: 'Phân loại rõ ràng các trường phái: Hatha, Vinyasa, Yin, Ashtanga, Aerial Yoga và thiền chuông xoay Tây Tạng.',
          iconName: 'CalendarCheck'
        },
        {
          title: 'Quản lý hội viên đóng băng thẻ',
          description: 'Học viên có thể tự gửi yêu cầu bảo lưu thẻ tập kèm lý do chính đáng ngay trên ứng dụng di động.',
          iconName: 'UserCheck'
        },
        {
          title: 'Cổng thanh toán học phí VietQR',
          description: 'Thanh toán trực tiếp bằng quét mã QR tài khoản studio, không tốn phí trung gian, kích hoạt thẻ tập ngay tức thì.',
          iconName: 'QrCode'
        },
        {
          title: 'Bán lẻ thảm & phụ kiện tập',
          description: 'Quản lý kho thảm tập cao cấp, gạch xốp, tinh dầu và trang phục tập luyện với tính năng POS thu ngân tiện lợi.',
          iconName: 'CreditCard'
        },
        {
          title: 'Hồ sơ sức khỏe học viên',
          description: 'Lưu trữ tiền sử chấn thương, tình trạng cột sống và mục tiêu luyện tập để giáo viên điều chỉnh tư thế phù hợp.',
          iconName: 'Calculator'
        }
      ],
      testimonial: {
        quote: 'Học viên Yoga trân trọng không gian an tĩnh. STUVIN giúp quy trình check-in và đặt thảm diễn ra hoàn toàn êm đẹp, không còn tiếng chuông máy tính hay thủ tục rườm rà tại quầy.',
        author: 'Nguyễn Thị Mai Lan',
        role: 'Chủ sáng lập & Master Yoga',
        studioName: 'Ananda Yoga Sanctuary',
        location: 'Tây Hồ, Hà Nội'
      },
      faqs: [
        {
          question: 'Làm thế nào để cấu hình chính sách bảo lưu/đóng băng thẻ tập?',
          answer: 'Bạn có thể thiết lập số ngày bảo lưu tối đa cho từng gói thẻ (ví dụ gói năm được bảo lưu 30 ngày). Khi kích hoạt, hệ thống sẽ tự động gia hạn ngày hết hạn của thẻ tương ứng.'
        },
        {
          question: 'STUVIN có hỗ trợ mở bán vé sự kiện hoặc khóa đào tạo HLV không?',
          answer: 'Có. Bạn có thể tạo các sự kiện độc lập với chính sách giá riêng biệt, nhận thanh toán VietQR và xuất vé điện tử kèm mã QR vào cửa cho người tham dự.'
        },
        {
          question: 'Phần mềm có phân quyền được cho nhiều giáo viên khác nhau không?',
          answer: 'Có. Mỗi giáo viên có tài khoản riêng để xem danh sách học viên trong lớp, ghi chú tiền sử chấn thương và điểm danh mà không thấy dữ liệu tài chính của studio.'
        },
        {
          question: 'Hệ thống có gửi thông báo nhắc lịch cho học viên không?',
          answer: 'Có. Hệ thống tự động gửi thông báo qua ứng dụng hoặc tin nhắn Zalo trước buổi tập 2 giờ để nhắc học viên chuẩn bị và hạn chế tình trạng vắng mặt không báo trước.'
        }
      ]
    },
    en: {
      slug: 'yoga-studio-software',
      name: 'Yoga & Wellness Studios',
      category: 'Mind-Body & Wellness',
      tagline: 'Serene, Elegant Studio Management Software for Yoga & Meditation',
      headline: 'Create a Peaceful Digital Sanctuary for Your Yoga Community',
      description: 'Preserve serenity from mat booking to post-class namaste: interactive mat selection, quiet 1-tap check-in, and sustainable recurring membership workflows.',
      heroBadge: 'Crafted for Yoga & Wellness Sanctuaries',
      stats: {
        growth: '+115%',
        growthLabel: 'Annual membership revenue increase',
        retention: '94%',
        retentionLabel: 'Recurring member retention rate',
        timeSaved: '15 hrs',
        timeSavedLabel: 'Admin hours saved every week'
      },
      valueCards: [
        {
          title: 'Interactive Mat Map Selection',
          description: 'Let students choose their sacred practice spot near natural light or quiet corners with a visual mat map.',
          highlight: 'Visual Mat Layout',
          tag: 'Personalized Practice'
        },
        {
          title: 'Silent 1-Tap Front Desk Check-in',
          description: 'Swift 2-second QR scanning that respects the serene atmosphere of your sanctuary without front desk clutter.',
          highlight: 'Silent Check-in',
          tag: 'Mindful Operations'
        },
        {
          title: 'Flexible Memberships & Mat Holds',
          description: 'Support class packs, unlimited recurring tiers, and self-service membership pauses for retreats or travel.',
          highlight: 'Self-Serve Pauses',
          tag: 'Sustainable Retention'
        },
        {
          title: 'Workshops & Retreat Ticketing',
          description: 'Host sound baths, weekend immersion retreats, and 200-hour teacher training programs with dedicated checkout pages.',
          highlight: 'Workshops & Events',
          tag: 'Revenue Diversification'
        },
        {
          title: 'Mindful Member Engagement',
          description: 'Automated class reminders, birthday blessings, and post-session check-ins delivered respectfully via mobile notifications.',
          highlight: 'Gentle Reminders',
          tag: 'Community Care'
        }
      ],
      featuresList: [
        {
          title: 'Interactive Mat Reservation Map',
          description: 'Display your studio room layout so practitioners can reserve specific mats right from their mobile app.',
          iconName: 'Desktop'
        },
        {
          title: 'Discipline-Specific Schedules',
          description: 'Easily categorize schedules by tradition: Hatha, Vinyasa, Yin, Ashtanga, Aerial, and Sound Healing.',
          iconName: 'CalendarCheck'
        },
        {
          title: 'Membership Pause Management',
          description: 'Enable practitioners to request temporary membership holds with custom approval rules directly in-app.',
          iconName: 'UserCheck'
        },
        {
          title: 'Instant QR Tuition Payments',
          description: 'Direct bank transfers with automated payment confirmation and immediate membership pass activation.',
          iconName: 'QrCode'
        },
        {
          title: 'Eco Retail & Mat Rentals',
          description: 'Manage premium yoga mats, cork blocks, essential oils, and apparel with integrated front-desk POS.',
          iconName: 'CreditCard'
        },
        {
          title: 'Holistic Student Profiles',
          description: 'Store injury histories, pregnancy notes, and practice goals so teachers can provide mindful modifications.',
          iconName: 'Calculator'
        }
      ],
      testimonial: {
        quote: 'Yoga practitioners cherish tranquility. STUVIN creates a calm, elegant booking journey with zero front-desk friction, allowing our staff to connect personally with every visitor.',
        author: 'Nguyen Thi Mai Lan',
        role: 'Founder & Master Teacher',
        studioName: 'Ananda Yoga Sanctuary',
        location: 'Tay Ho, Hanoi'
      },
      faqs: [
        {
          question: 'Can we configure custom membership freeze rules?',
          answer: 'Yes. Set maximum hold durations per tier (e.g. 30 days per year for annual passes). The system automatically extends the pass expiration date upon activation.'
        },
        {
          question: 'Can we sell tickets to special workshops and teacher trainings?',
          answer: 'Yes. Create standalone workshop events with custom tiered pricing, accept instant QR payments, and issue digital admission passes.'
        },
        {
          question: 'Can teachers access student attendance and health notes?',
          answer: 'Teachers have designated permissions to check rosters, review injury modifications, and mark attendance without seeing sensitive financial data.'
        },
        {
          question: 'Does the system send automated class reminders?',
          answer: 'Yes. Configurable automated push notifications or messages remind students 2 hours before class, minimizing no-shows effortlessly.'
        }
      ]
    }
  },
  'pilates-studio-software': {
    slug: 'pilates-studio-software',
    name: 'Pilates & Reformer',
    category: 'Pilates & Phục hồi chức năng',
    tagline: 'Phần mềm chuyên sâu cho Pilates Reformer & Cadillac Studio',
    headline: 'Tối ưu hóa từng giờ máy Reformer, gia tăng doanh thu vượt bậc',
    description: 'Được thiết kế riêng cho các phòng tập Pilates cao cấp: quản lý sức chứa theo từng số máy Reformer, xếp lịch ca tập nhóm nhỏ 4-8 người và ca kèm 1:1 chuyên sâu với chính sách hủy muộn chặt chẽ.',
    heroBadge: 'Chuyên biệt cho Pilates Reformer & Cadillac',
    stats: {
      growth: '+165%',
      growthLabel: 'Tăng trưởng doanh thu máy tập',
      retention: '96%',
      retentionLabel: 'Tỷ lệ học viên duy trì gói tập',
      timeSaved: '20 giờ',
      timeSavedLabel: 'Tiết kiệm thời gian sắp xếp lịch máy/tuần'
    },
    valueCards: [
      {
        title: 'Chọn số máy Reformer trực quan',
        description: 'Học viên tự chọn đúng vị trí máy Reformer hoặc Cadillac yêu thích theo sơ đồ thực tế của phòng tập.',
        highlight: 'Sơ đồ máy chính xác',
        tag: 'Trải nghiệm cao cấp'
      },
      {
        title: 'Chính sách hủy muộn tự động',
        description: 'Bảo vệ doanh thu ca dạy với quy định trừ buổi tự động nếu học viên hủy lịch trong vòng 12 giờ trước giờ tập.',
        highlight: 'Bảo toàn doanh thu',
        tag: 'Kỷ luật tập luyện'
      },
      {
        title: 'Xếp lịch kèm 1:1 và nhóm nhỏ',
        description: 'Phân chia linh hoạt giữa lớp nhóm 4-6 máy và lịch kèm riêng 1:1 mà không bao giờ xảy ra tình trạng trùng máy.',
        highlight: 'Tránh xung đột máy tập',
        tag: 'Tối ưu tài sản'
      },
      {
        title: 'Theo dõi tiến trình phục hồi',
        description: 'Ghi chép hình ảnh tư thế, độ cong cột sống và lộ trình cải thiện vóc dáng của từng học viên trong hồ sơ điện tử.',
        highlight: 'Hồ sơ phục hồi 360°',
        tag: 'Cá nhân hóa dịch vụ'
      },
      {
        title: 'Tính hoa hồng HLV chuẩn xác',
        description: 'Tự động tính hoa hồng theo ca kèm riêng, lớp nhóm nhỏ và thưởng định mức ca dạy hàng tháng chỉ với 1 thao tác.',
        highlight: 'Bảng lương HLV 1 chạm',
        tag: 'Vận hành minh bạch'
      }
    ],
    featuresList: [
      {
        title: 'Bản đồ vị trí máy Reformer',
        description: 'Quản lý chính xác sức chứa phòng tập theo số lượng máy thực tế, tuyệt đối không bao giờ nhận quá số máy.',
        iconName: 'Desktop'
      },
      {
        title: 'Khóa máy bảo trì định kỳ',
        description: 'Tạm dừng nhận khách trên từng máy cụ thể khi cần thay dây lò xo hoặc kiểm tra kỹ thuật mà không ảnh hưởng cả lớp.',
        iconName: 'Calculator'
      },
      {
        title: 'Hàng chờ tự động lấp đầy máy trống',
        description: 'Ngay khi có học viên báo bận, hệ thống lập tức thông báo cho học viên trong danh sách chờ để lấp đầy máy.',
        iconName: 'UserCheck'
      },
      {
        title: 'Thanh toán gói tập VietQR tức thì',
        description: 'Tạo mã thanh toán VietQR động chính xác cho các gói 10 buổi, 30 buổi kèm riêng với đối soát tự động.',
        iconName: 'QrCode'
      },
      {
        title: 'Hồ sơ sức khỏe & tư thế học viên',
        description: 'Lưu trữ hình ảnh trước và sau lộ trình tập, đánh giá độ lệch xương chậu và ghi chú của huấn luyện viên.',
        iconName: 'ChartLineUp'
      },
      {
        title: 'Bán tất chống trượt & phụ kiện',
        description: 'Tích hợp bán lẻ tại quầy: tất tập Pilates chuyên dụng, dây kháng lực và bóng tập nhỏ một cách nhanh chóng.',
        iconName: 'CreditCard'
      }
    ],
    testimonial: {
      quote: 'Với 8 máy Reformer đắt tiền, mỗi giờ máy trống là một khoản lãng phí. STUVIN giúp tỷ lệ lấp đầy máy của studio luôn đạt 98% và chấm dứt hoàn toàn tình trạng nhầm lịch phòng tập.',
      author: 'Trần Thảo Linh',
      role: 'Sáng lập & Huấn luyện viên trưởng',
      studioName: 'Linh Pilates & Movement',
      location: 'Thảo Điền, TP. Thủ Đức'
    },
    faqs: [
      {
        question: 'Làm sao để đảm bảo không bao giờ nhận học viên vượt quá số máy Reformer?',
        answer: 'STUVIN gắn chặt sức chứa lớp học với số lượng máy thực tế tại phòng. Khi đủ 6 hoặc 8 người đặt chỗ, hệ thống sẽ tự động khóa và chuyển sang trạng thái Hàng chờ.'
      },
      {
        question: 'Chính sách phạt hủy muộn (Late Cancel) hoạt động như thế nào?',
        answer: 'Bạn có thể quy định khung giờ hủy muộn (ví dụ: trước 12 tiếng). Nếu học viên hủy sau mốc này, hệ thống sẽ tự động trừ 1 buổi tập theo đúng nội quy studio.'
      },
      {
        question: 'Hệ thống có hỗ trợ xếp lịch kèm riêng 1:1 giữa HLV và học viên không?',
        answer: 'Có. Học viên có thể xem lịch trống của từng huấn luyện viên và tự chọn giờ tập phù hợp. Hệ thống sẽ tự động giữ phòng và trừ số buổi trong thẻ kèm riêng.'
      },
      {
        question: 'Có thể khóa một máy riêng biệt để bảo dưỡng không?',
        answer: 'Hoàn toàn được. Bạn có thể tạm tắt máy số 3 trên sơ đồ khi cần bảo trì dây lò xo mà toàn bộ các máy còn lại vẫn hoạt động bình thường.'
      }
    ],
    vi: {
      slug: 'pilates-studio-software',
      name: 'Pilates & Reformer',
      category: 'Pilates & Phục hồi chức năng',
      tagline: 'Phần mềm chuyên sâu cho Pilates Reformer & Cadillac Studio',
      headline: 'Tối ưu hóa từng giờ máy Reformer, gia tăng doanh thu vượt bậc',
      description: 'Được thiết kế riêng cho các phòng tập Pilates cao cấp: quản lý sức chứa theo từng số máy Reformer, xếp lịch ca tập nhóm nhỏ 4-8 người và ca kèm 1:1 chuyên sâu với chính sách hủy muộn chặt chẽ.',
      heroBadge: 'Chuyên biệt cho Pilates Reformer & Cadillac',
      stats: {
        growth: '+165%',
        growthLabel: 'Tăng trưởng doanh thu máy tập',
        retention: '96%',
        retentionLabel: 'Tỷ lệ học viên duy trì gói tập',
        timeSaved: '20 giờ',
        timeSavedLabel: 'Tiết kiệm thời gian sắp xếp lịch máy/tuần'
      },
      valueCards: [
        {
          title: 'Chọn số máy Reformer trực quan',
          description: 'Học viên tự chọn đúng vị trí máy Reformer hoặc Cadillac yêu thích theo sơ đồ thực tế của phòng tập.',
          highlight: 'Sơ đồ máy chính xác',
          tag: 'Trải nghiệm cao cấp'
        },
        {
          title: 'Chính sách hủy muộn tự động',
          description: 'Bảo vệ doanh thu ca dạy với quy định trừ buổi tự động nếu học viên hủy lịch trong vòng 12 giờ trước giờ tập.',
          highlight: 'Bảo toàn doanh thu',
          tag: 'Kỷ luật tập luyện'
        },
        {
          title: 'Xếp lịch kèm 1:1 và nhóm nhỏ',
          description: 'Phân chia linh hoạt giữa lớp nhóm 4-6 máy và lịch kèm riêng 1:1 mà không bao giờ xảy ra tình trạng trùng máy.',
          highlight: 'Tránh xung đột máy tập',
          tag: 'Tối ưu tài sản'
        },
        {
          title: 'Theo dõi tiến trình phục hồi',
          description: 'Ghi chép hình ảnh tư thế, độ cong cột sống và lộ trình cải thiện vóc dáng của từng học viên trong hồ sơ điện tử.',
          highlight: 'Hồ sơ phục hồi 360°',
          tag: 'Cá nhân hóa dịch vụ'
        },
        {
          title: 'Tính hoa hồng HLV chuẩn xác',
          description: 'Tự động tính hoa hồng theo ca kèm riêng, lớp nhóm nhỏ và thưởng định mức ca dạy hàng tháng chỉ với 1 thao tác.',
          highlight: 'Bảng lương HLV 1 chạm',
          tag: 'Vận hành minh bạch'
        }
      ],
      featuresList: [
        {
          title: 'Bản đồ vị trí máy Reformer',
          description: 'Quản lý chính xác sức chứa phòng tập theo số lượng máy thực tế, tuyệt đối không bao giờ nhận quá số máy.',
          iconName: 'Desktop'
        },
        {
          title: 'Khóa máy bảo trì định kỳ',
          description: 'Tạm dừng nhận khách trên từng máy cụ thể khi cần thay dây lò xo hoặc kiểm tra kỹ thuật mà không ảnh hưởng cả lớp.',
          iconName: 'Calculator'
        },
        {
          title: 'Hàng chờ tự động lấp đầy máy trống',
          description: 'Ngay khi có học viên báo bận, hệ thống lập tức thông báo cho học viên trong danh sách chờ để lấp đầy máy.',
          iconName: 'UserCheck'
        },
        {
          title: 'Thanh toán gói tập VietQR tức thì',
          description: 'Tạo mã thanh toán VietQR động chính xác cho các gói 10 buổi, 30 buổi kèm riêng với đối soát tự động.',
          iconName: 'QrCode'
        },
        {
          title: 'Hồ sơ sức khỏe & tư thế học viên',
          description: 'Lưu trữ hình ảnh trước và sau lộ trình tập, đánh giá độ lệch xương chậu và ghi chú của huấn luyện viên.',
          iconName: 'ChartLineUp'
        },
        {
          title: 'Bán tất chống trượt & phụ kiện',
          description: 'Tích hợp bán lẻ tại quầy: tất tập Pilates chuyên dụng, dây kháng lực và bóng tập nhỏ một cách nhanh chóng.',
          iconName: 'CreditCard'
        }
      ],
      testimonial: {
        quote: 'Với 8 máy Reformer đắt tiền, mỗi giờ máy trống là một khoản lãng phí. STUVIN giúp tỷ lệ lấp đầy máy của studio luôn đạt 98% và chấm dứt hoàn toàn tình trạng nhầm lịch phòng tập.',
        author: 'Trần Thảo Linh',
        role: 'Sáng lập & Huấn luyện viên trưởng',
        studioName: 'Linh Pilates & Movement',
        location: 'Thảo Điền, TP. Thủ Đức'
      },
      faqs: [
        {
          question: 'Làm sao để đảm bảo không bao giờ nhận học viên vượt quá số máy Reformer?',
          answer: 'STUVIN gắn chặt sức chứa lớp học với số lượng máy thực tế tại phòng. Khi đủ 6 hoặc 8 người đặt chỗ, hệ thống sẽ tự động khóa và chuyển sang trạng thái Hàng chờ.'
        },
        {
          question: 'Chính sách phạt hủy muộn (Late Cancel) hoạt động như thế nào?',
          answer: 'Bạn có thể quy định khung giờ hủy muộn (ví dụ: trước 12 tiếng). Nếu học viên hủy sau mốc này, hệ thống sẽ tự động trừ 1 buổi tập theo đúng nội quy studio.'
        },
        {
          question: 'Hệ thống có hỗ trợ xếp lịch kèm riêng 1:1 giữa HLV và học viên không?',
          answer: 'Có. Học viên có thể xem lịch trống của từng huấn luyện viên và tự chọn giờ tập phù hợp. Hệ thống sẽ tự động giữ phòng và trừ số buổi trong thẻ kèm riêng.'
        },
        {
          question: 'Có thể khóa một máy riêng biệt để bảo dưỡng không?',
          answer: 'Hoàn toàn được. Bạn có thể tạm tắt máy số 3 trên sơ đồ khi cần bảo trì dây lò xo mà toàn bộ các máy còn lại vẫn hoạt động bình thường.'
        }
      ]
    },
    en: {
      slug: 'pilates-studio-software',
      name: 'Pilates & Reformer Studios',
      category: 'Pilates & Posture Rehabilitation',
      tagline: 'Specialized Studio Software for Pilates Reformer & Cadillac',
      headline: 'Maximize Reformer Utilization & Elevate Member Experience',
      description: 'Engineered for premium Pilates studios: manage capacity strictly by machine station, schedule small groups of 4-8, and manage 1:1 private sessions with strict late-cancellation policies.',
      heroBadge: 'Built for Pilates Reformer & Cadillac',
      stats: {
        growth: '+165%',
        growthLabel: 'Reformer equipment revenue growth',
        retention: '96%',
        retentionLabel: 'Client pack renewal rate',
        timeSaved: '20 hrs',
        timeSavedLabel: 'Admin hours saved weekly on scheduling'
      },
      valueCards: [
        {
          title: 'Visual Reformer Station Map',
          description: 'Clients reserve their preferred Reformer carriage or Cadillac bed visually from the mobile app.',
          highlight: 'Station-Level Map',
          tag: 'Premium Experience'
        },
        {
          title: 'Automated Late Cancel Enforcement',
          description: 'Safeguard class revenue with automatic credit deductions when cancellations happen within 12 hours.',
          highlight: 'Revenue Protection',
          tag: 'Attendance Discipline'
        },
        {
          title: '1:1 Private & Small Group Sync',
          description: 'Balance private sessions with 4-6 person semi-private classes without double-booking machines or instructors.',
          highlight: 'Zero Conflict Scheduling',
          tag: 'Asset Optimization'
        },
        {
          title: 'Postural Progress Tracking',
          description: 'Store alignment photos, spine assessments, and personalized progression notes directly in the client profile.',
          highlight: '360° Health Records',
          tag: 'Tailored Coaching'
        },
        {
          title: 'Automated Instructor Payroll',
          description: 'Calculate private session splits, group class headcounts, and monthly bonuses with one-click transparency.',
          highlight: '1-Click Payroll',
          tag: 'Transparent Operations'
        }
      ],
      featuresList: [
        {
          title: 'Interactive Reformer Map',
          description: 'Strict capacity control tied directly to the exact number of physical machines in each studio room.',
          iconName: 'Desktop'
        },
        {
          title: 'Station Maintenance Lockdown',
          description: 'Take individual machines offline for spring maintenance without cancelling or disrupting the whole class.',
          iconName: 'Calculator'
        },
        {
          title: 'Smart Machine Waitlist',
          description: 'Instantly promote the next client in line when an early cancellation occurs, keeping machines fully occupied.',
          iconName: 'UserCheck'
        },
        {
          title: 'Instant VietQR Tuition Checkout',
          description: 'Generate dynamic QR codes for 10-pack or 30-pack private sessions with automatic ledger reconciliation.',
          iconName: 'QrCode'
        },
        {
          title: 'Body Assessment & Injury Records',
          description: 'Securely log pelvic tilts, disc rehabilitation notes, and progress photos for personalized instructor handover.',
          iconName: 'ChartLineUp'
        },
        {
          title: 'Grip Socks & Apparel POS',
          description: 'Fast front-desk point-of-sale for grip socks, resistance bands, and studio accessories.',
          iconName: 'CreditCard'
        }
      ],
      testimonial: {
        quote: 'With 8 costly Reformer beds, every empty slot hurts revenue. STUVIN keeps our machine fill rates above 98% and completely eliminated double bookings.',
        author: 'Tran Thao Linh',
        role: 'Founder & Head Coach',
        studioName: 'Linh Pilates & Movement',
        location: 'Thao Dien, Thu Duc City'
      },
      faqs: [
        {
          question: 'How does the system prevent overbooking beyond machine count?',
          answer: 'Class capacity is strictly bound to your physical equipment stations. Once all 6 or 8 spots are taken, booking locks automatically and converts to a Waitlist.'
        },
        {
          question: 'How does late cancellation policy work?',
          answer: 'You define your cancellation window (e.g. 12 hours). If cancelled after the deadline, credits are automatically retained and waitlisted clients are notified.'
        },
        {
          question: 'Can clients book 1:1 private sessions directly?',
          answer: 'Yes. Clients view real-time instructor availability and book private slots directly. Room reservations and pass deductions happen automatically.'
        },
        {
          question: 'Can we take a single reformer offline for maintenance?',
          answer: 'Yes. Simply toggle carriage #3 into maintenance mode; other carriages remain active and capacity updates seamlessly.'
        }
      ]
    }
  },
  'fitness-studio-software': {
    slug: 'fitness-studio-software',
    name: 'Phòng tập Fitness & Gym',
    category: 'Thể hình & Sức khỏe',
    tagline: 'Phần mềm quản lý phòng tập Fitness toàn diện và mạnh mẽ',
    headline: 'Vận hành phòng tập Fitness tối ưu chi phí, bùng nổ doanh thu',
    description: 'Giải pháp quản trị toàn diện cho phòng tập thể hình và fitness boutique: kiểm soát cửa ra vào bằng mã QR, quản lý gói thẻ tháng linh hoạt, tự động tính hoa hồng bán gói cho nhân viên tư vấn và huấn luyện viên.',
    heroBadge: 'Chuyên biệt cho Phòng tập Fitness & Gym',
    stats: {
      growth: '+125%',
      growthLabel: 'Tăng trưởng doanh thu gói tập hội viên',
      retention: '91%',
      retentionLabel: 'Tỷ lệ hội viên duy trì tập luyện',
      timeSaved: '22 giờ',
      timeSavedLabel: 'Tiết kiệm thời gian quản trị quầy tiếp đón mỗi tuần'
    },
    valueCards: [
      {
        title: 'Kiểm soát ra vào cửa tự động',
        description: 'Tích hợp mã QR trên điện thoại mở cửa tự động hoặc cửa phân làn thông minh, ngăn chặn 100% việc tập chui hoặc mượn thẻ.',
        highlight: 'Cửa từ tự động',
        tag: 'An ninh & Kiểm soát'
      },
      {
        title: 'Gói tập hội viên đa dạng',
        description: 'Cấu hình linh hoạt: thẻ tập không giới hạn, thẻ theo giờ thấp điểm, gói tập theo lượt hoặc thẻ liên chi nhánh.',
        highlight: 'Đa dạng loại thẻ',
        tag: 'Tối ưu doanh thu'
      },
      {
        title: 'Quản lý doanh số bán hàng & hoa hồng',
        description: 'Theo dõi doanh số theo từng nhân viên tư vấn và HLV, tự động phân chia hoa hồng bán thẻ và hoa hồng dạy kèm minh bạch.',
        highlight: 'Hoa hồng tự động',
        tag: 'Động lực đội ngũ'
      },
      {
        title: 'Nhắc lịch và gia hạn thẻ tự động',
        description: 'Hệ thống tự động gửi tin nhắn Zalo thông báo khi thẻ tập sắp hết hạn 7 ngày, kèm ưu đãi gia hạn giúp duy trì dòng tiền.',
        highlight: 'Nhắc gia hạn tự động',
        tag: 'Giữ chân hội viên'
      },
      {
        title: 'Quầy bán lẻ & nước uống tiện lợi',
        description: 'Quản lý kho thực phẩm bổ sung, nước điện giải và đồ tập với tính năng thanh toán nhanh qua quét mã VietQR.',
        highlight: 'Bán lẻ tại quầy',
        tag: 'Gia tăng nguồn thu'
      }
    ],
    featuresList: [
      {
        title: 'Kiểm soát hội viên ra vào',
        description: 'Xác thực thẻ tập hợp lệ trong 1 giây qua mã QR động trên ứng dụng điện thoại của hội viên.',
        iconName: 'UserCheck'
      },
      {
        title: 'Quản lý hợp đồng hội viên điện tử',
        description: 'Ký hợp đồng trực tiếp trên màn hình cảm ứng, lưu trữ hồ sơ pháp lý điện tử không cần in giấy.',
        iconName: 'Desktop'
      },
      {
        title: 'Lịch tập nhóm & ca kèm riêng',
        description: 'Vận hành song song các lớp nhảy Zumba, đạp xe nhóm và lịch kèm cá nhân trên cùng một hệ thống.',
        iconName: 'CalendarCheck'
      },
      {
        title: 'Thu phí tự động bằng mã VietQR',
        description: 'Hội viên quét mã chuyển khoản chính xác tới từng đồng, hệ thống tự động kích hoạt thẻ ngay sau 2 giây.',
        iconName: 'QrCode'
      },
      {
        title: 'Báo cáo doanh thu & dòng tiền',
        description: 'Theo dõi biến động doanh thu theo ngày, tuần, tháng và phân tích tỷ lệ học viên mới so với gia hạn.',
        iconName: 'ChartLineUp'
      },
      {
        title: 'Tính lương & thưởng nhân sự',
        description: 'Bảng lương tổng hợp tự động bao gồm lương cứng, hoa hồng bán gói và thù lao ca dạy thực tế.',
        iconName: 'Calculator'
      }
    ],
    testimonial: {
      quote: 'Trước đây chúng tôi phải dùng 2 nhân viên tiếp đón kiểm tra thẻ tập giấy. Giờ đây cửa tự mở khi hội viên quét QR trên ứng dụng STUVIN, giúp phòng tập vận hành chuyên nghiệp hơn hẳn.',
      author: 'Phạm Tuấn Hưng',
      role: 'Giám đốc Vận hành',
      studioName: 'Iron & Flow Fitness Hub',
      location: 'Cầu Giấy, Hà Nội'
    },
    faqs: [
      {
        question: 'STUVIN có kết nối được với cổng xoay ba càng hoặc khóa cửa từ không?',
        answer: 'Có. Hệ thống hỗ trợ kết nối với các thiết bị kiểm soát ra vào phổ biến, tự động mở cửa khi hội viên quét mã QR hợp lệ trên ứng dụng.'
      },
      {
        question: 'Làm thế nào để quản lý hoa hồng cho đội ngũ nhân viên kinh doanh?',
        answer: 'Bạn có thể cài đặt tỷ lệ % hoa hồng theo từng loại gói thẻ hoặc doanh số bậc thang. Hệ thống tự động ghi nhận nhân viên phụ trách khi tạo hợp đồng.'
      },
      {
        question: 'Phần mềm có hỗ trợ ký hợp đồng điện tử không?',
        answer: 'Có. Hội viên có thể đọc điều khoản và ký tên trực tiếp trên máy tính bảng tại quầy hoặc trên điện thoại cá nhân.'
      },
      {
        question: 'Khi hội viên quên mang điện thoại thì check-in thế nào?',
        answer: 'Nhân viên lễ tân có thể tra cứu nhanh hội viên qua số điện thoại hoặc họ tên để điểm danh thủ công trong 3 giây.'
      }
    ],
    vi: {
      slug: 'fitness-studio-software',
      name: 'Phòng tập Fitness & Gym',
      category: 'Thể hình & Sức khỏe',
      tagline: 'Phần mềm quản lý phòng tập Fitness toàn diện và mạnh mẽ',
      headline: 'Vận hành phòng tập Fitness tối ưu chi phí, bùng nổ doanh thu',
      description: 'Giải pháp quản trị toàn diện cho phòng tập thể hình và fitness boutique: kiểm soát cửa ra vào bằng mã QR, quản lý gói thẻ tháng linh hoạt, tự động tính hoa hồng bán gói cho nhân viên tư vấn và huấn luyện viên.',
      heroBadge: 'Chuyên biệt cho Phòng tập Fitness & Gym',
      stats: {
        growth: '+125%',
        growthLabel: 'Tăng trưởng doanh thu gói tập hội viên',
        retention: '91%',
        retentionLabel: 'Tỷ lệ hội viên duy trì tập luyện',
        timeSaved: '22 giờ',
        timeSavedLabel: 'Tiết kiệm thời gian quản trị quầy tiếp đón mỗi tuần'
      },
      valueCards: [
        {
          title: 'Kiểm soát ra vào cửa tự động',
          description: 'Tích hợp mã QR trên điện thoại mở cửa tự động hoặc cửa phân làn thông minh, ngăn chặn 100% việc tập chui hoặc mượn thẻ.',
          highlight: 'Cửa từ tự động',
          tag: 'An ninh & Kiểm soát'
        },
        {
          title: 'Gói tập hội viên đa dạng',
          description: 'Cấu hình linh hoạt: thẻ tập không giới hạn, thẻ theo giờ thấp điểm, gói tập theo lượt hoặc thẻ liên chi nhánh.',
          highlight: 'Đa dạng loại thẻ',
          tag: 'Tối ưu doanh thu'
        },
        {
          title: 'Quản lý doanh số bán hàng & hoa hồng',
          description: 'Theo dõi doanh số theo từng nhân viên tư vấn và HLV, tự động phân chia hoa hồng bán thẻ và hoa hồng dạy kèm minh bạch.',
          highlight: 'Hoa hồng tự động',
          tag: 'Động lực đội ngũ'
        },
        {
          title: 'Nhắc lịch và gia hạn thẻ tự động',
          description: 'Hệ thống tự động gửi tin nhắn Zalo thông báo khi thẻ tập sắp hết hạn 7 ngày, kèm ưu đãi gia hạn giúp duy trì dòng tiền.',
          highlight: 'Nhắc gia hạn tự động',
          tag: 'Giữ chân hội viên'
        },
        {
          title: 'Quầy bán lẻ & nước uống tiện lợi',
          description: 'Quản lý kho thực phẩm bổ sung, nước điện giải và đồ tập với tính năng thanh toán nhanh qua quét mã VietQR.',
          highlight: 'Bán lẻ tại quầy',
          tag: 'Gia tăng nguồn thu'
        }
      ],
      featuresList: [
        {
          title: 'Kiểm soát hội viên ra vào',
          description: 'Xác thực thẻ tập hợp lệ trong 1 giây qua mã QR động trên ứng dụng điện thoại của hội viên.',
          iconName: 'UserCheck'
        },
        {
          title: 'Quản lý hợp đồng hội viên điện tử',
          description: 'Ký hợp đồng trực tiếp trên màn hình cảm ứng, lưu trữ hồ sơ pháp lý điện tử không cần in giấy.',
          iconName: 'Desktop'
        },
        {
          title: 'Lịch tập nhóm & ca kèm riêng',
          description: 'Vận hành song song các lớp nhảy Zumba, đạp xe nhóm và lịch kèm cá nhân trên cùng một hệ thống.',
          iconName: 'CalendarCheck'
        },
        {
          title: 'Thu phí tự động bằng mã VietQR',
          description: 'Hội viên quét mã chuyển khoản chính xác tới từng đồng, hệ thống tự động kích hoạt thẻ ngay sau 2 giây.',
          iconName: 'QrCode'
        },
        {
          title: 'Báo cáo doanh thu & dòng tiền',
          description: 'Theo dõi biến động doanh thu theo ngày, tuần, tháng và phân tích tỷ lệ học viên mới so với gia hạn.',
          iconName: 'ChartLineUp'
        },
        {
          title: 'Tính lương & thưởng nhân sự',
          description: 'Bảng lương tổng hợp tự động bao gồm lương cứng, hoa hồng bán gói và thù lao ca dạy thực tế.',
          iconName: 'Calculator'
        }
      ],
      testimonial: {
        quote: 'Trước đây chúng tôi phải dùng 2 nhân viên tiếp đón kiểm tra thẻ tập giấy. Giờ đây cửa tự mở khi hội viên quét QR trên ứng dụng STUVIN, giúp phòng tập vận hành chuyên nghiệp hơn hẳn.',
        author: 'Phạm Tuấn Hưng',
        role: 'Giám đốc Vận hành',
        studioName: 'Iron & Flow Fitness Hub',
        location: 'Cầu Giấy, Hà Nội'
      },
      faqs: [
        {
          question: 'STUVIN có kết nối được với cổng xoay ba càng hoặc khóa cửa từ không?',
          answer: 'Có. Hệ thống hỗ trợ kết nối với các thiết bị kiểm soát ra vào phổ biến, tự động mở cửa khi hội viên quét mã QR hợp lệ trên ứng dụng.'
        },
        {
          question: 'Làm thế nào để quản lý hoa hồng cho đội ngũ nhân viên kinh doanh?',
          answer: 'Bạn có thể cài đặt tỷ lệ % hoa hồng theo từng loại gói thẻ hoặc doanh số bậc thang. Hệ thống tự động ghi nhận nhân viên phụ trách khi tạo hợp đồng.'
        },
        {
          question: 'Phần mềm có hỗ trợ ký hợp đồng điện tử không?',
          answer: 'Có. Hội viên có thể đọc điều khoản và ký tên trực tiếp trên máy tính bảng tại quầy hoặc trên điện thoại cá nhân.'
        },
        {
          question: 'Khi hội viên quên mang điện thoại thì check-in thế nào?',
          answer: 'Nhân viên lễ tân có thể tra cứu nhanh hội viên qua số điện thoại hoặc họ tên để điểm danh thủ công trong 3 giây.'
        }
      ]
    },
    en: {
      slug: 'fitness-studio-software',
      name: 'Boutique Fitness Studios',
      category: 'Strength & Conditioning',
      tagline: 'All-in-One Studio Software for Fitness & Boutique Gyms',
      headline: 'Streamline Gym Operations & Accelerate Recurring Growth',
      description: 'The unified operating platform for boutique gym facilities: QR access control, automated recurring memberships, sales commission tracking, and seamless retail point-of-sale.',
      heroBadge: 'Built for Boutique Fitness Studios',
      stats: {
        growth: '+125%',
        growthLabel: 'Membership revenue growth',
        retention: '91%',
        retentionLabel: 'Active member retention rate',
        timeSaved: '22 hrs',
        timeSavedLabel: 'Front-desk admin hours saved weekly'
      },
      valueCards: [
        {
          title: 'Automated QR Access Gates',
          description: 'Integrate with turnstiles and magnetic door locks so active members scan their dynamic mobile QR to enter.',
          highlight: 'Turnstile Access',
          tag: 'Facility Security'
        },
        {
          title: 'Flexible Membership Passes',
          description: 'Configure recurring tiers, off-peak passes, punch cards, and multi-location passes with granular restrictions.',
          highlight: 'Flexible Passes',
          tag: 'Recurring Revenue'
        },
        {
          title: 'Consultant & Coach Commissions',
          description: 'Track sales leaderboards and auto-calculate commissions for sales reps and coaching staff transparently.',
          highlight: 'Auto Commissions',
          tag: 'Team Motivation'
        },
        {
          title: 'Automated Renewal Workflows',
          description: 'Deliver timely renewal alerts and loyalty promotions 7 days before membership expiry to preserve cash flow.',
          highlight: 'Automated Renewals',
          tag: 'Retention Automation'
        },
        {
          title: 'Smooth Front-Desk POS',
          description: 'Sell supplements, electrolytes, branded towels, and apparel with fast QR code checkout.',
          highlight: 'Front-Desk POS',
          tag: 'Ancillary Revenue'
        }
      ],
      featuresList: [
        {
          title: 'Automated Entry Verification',
          description: 'Validate active membership passes in 1 second via secure dynamic QR codes on member phones.',
          iconName: 'UserCheck'
        },
        {
          title: 'Digital E-Sign Agreements',
          description: 'Members sign agreements on tablets or mobile phones with paperless document storage.',
          iconName: 'Desktop'
        },
        {
          title: 'Group Classes & Personal Training',
          description: 'Coordinate high-energy group fitness classes alongside 1-on-1 private training sessions.',
          iconName: 'CalendarCheck'
        },
        {
          title: 'Instant VietQR Payments',
          description: 'Direct bank transfers with sub-second payment confirmation and instant pass activation.',
          iconName: 'QrCode'
        },
        {
          title: 'Consolidated Financial Analytics',
          description: 'Track daily revenue trends, cash flow velocity, and new versus renewing membership splits.',
          iconName: 'ChartLineUp'
        },
        {
          title: 'Payroll & Commission Calculations',
          description: 'Consolidated payroll reports combining base salaries, sales bonuses, and coaching splits.',
          iconName: 'Calculator'
        }
      ],
      testimonial: {
        quote: 'We used to need 2 staff members checking paper cards at the entrance. With STUVIN QR access, members scan in seamlessly and our staff can focus on member experience.',
        author: 'Pham Tuan Hung',
        role: 'Chief Operating Officer',
        studioName: 'Iron & Flow Fitness Hub',
        location: 'Cau Giay, Hanoi'
      },
      faqs: [
        {
          question: 'Does STUVIN integrate with turnstiles and magnetic doors?',
          answer: 'Yes. STUVIN connects with industry-standard access control hardware to open doors when members scan an active pass.'
        },
        {
          question: 'How does sales commission tracking work?',
          answer: 'Set tiered commission percentages per membership package. The system assigns consultants automatically upon agreement signing.'
        },
        {
          question: 'Can members sign digital liability waivers?',
          answer: 'Yes. Clients review policies and sign legally binding digital waivers directly on kiosk tablets or mobile devices.'
        },
        {
          question: 'What if a member forgets their phone at check-in?',
          answer: 'Front-desk staff can look up members by phone number or name to perform manual check-in within 3 seconds.'
        }
      ]
    }
  },
  'spin-studio-software': {
    slug: 'spin-studio-software',
    name: 'Đạp xe trong nhà',
    category: 'Cardio & Nhịp điệu',
    tagline: 'Phần mềm chuyên biệt cho Indoor Cycling & Spin Studio',
    headline: 'Bùng nổ năng lượng từng ca đạp xe, lấp đầy từng vị trí xe tập',
    description: 'Hệ thống vận hành chuyên sâu cho studio đạp xe theo nhịp nhạc: sơ đồ chọn xe trực quan theo vị trí trong phòng, quản lý cỡ giày tập đạp xe chuyên dụng và mở cổng đặt vé giờ cao điểm thần tốc.',
    heroBadge: 'Chuyên biệt cho Indoor Cycling Studio',
    stats: {
      growth: '+152%',
      growthLabel: 'Tăng trưởng doanh thu ca đạp xe cao điểm',
      retention: '95%',
      retentionLabel: 'Tỷ lệ học viên quay lại hàng tuần',
      timeSaved: '19 giờ',
      timeSavedLabel: 'Tiết kiệm thời gian chuẩn bị ca học mỗi tuần'
    },
    valueCards: [
      {
        title: 'Sơ đồ chọn vị trí xe đạp trực quan',
        description: 'Học viên dễ dàng chọn vị trí xe yêu thích: gần bục giảng viên, vị trí trung tâm hay góc khuất theo sơ đồ rạp hát thực tế.',
        highlight: 'Sơ đồ xe rạp hát',
        tag: 'Trải nghiệm cá nhân'
      },
      {
        title: 'Đặt trước cỡ giày đạp xe chuyên dụng',
        description: 'Học viên đăng ký kích cỡ giày khi đặt chỗ, giúp nhân viên chuẩn bị sẵn sàng giày tại xe trước giờ tập.',
        highlight: 'Chuẩn bị giày tự động',
        tag: 'Chu đáo từng chi tiết'
      },
      {
        title: 'Mở cổng đặt lịch giờ cao điểm mượt mà',
        description: 'Hệ thống chịu tải cao, sẵn sàng phục vụ hàng trăm học viên cùng truy cập đặt chỗ vào trưa thứ Hai đầu tuần mà không nghẽn mạng.',
        highlight: 'Chịu tải cao tốc',
        tag: 'Hạ tầng mạnh mẽ'
      },
      {
        title: 'Hàng chờ thông minh đôn xe tự động',
        description: 'Khi lớp đạp xe kín chỗ, hệ thống tự động thông báo và xếp xe cho người trong danh sách chờ ngay khi có người hủy.',
        highlight: 'Đôn xe tự động',
        tag: 'Lấp đầy 100% công suất'
      },
      {
        title: 'Thẻ tập theo lượt & gói vé linh hoạt',
        description: 'Cung cấp vé lẻ theo ca, gói 10 vé, thẻ tháng không giới hạn và gói trải nghiệm ca đạp xe buổi sáng.',
        highlight: 'Đa dạng gói vé',
        tag: 'Tối ưu doanh thu'
      }
    ],
    featuresList: [
      {
        title: 'Bản đồ vị trí xe tương tác',
        description: 'Hiển thị sơ đồ xe đạp theo hình vòng cung chuẩn rạp hát với mã số từng chiếc xe rõ ràng.',
        iconName: 'Desktop'
      },
      {
        title: 'Quản lý kho giày đạp xe',
        description: 'Theo dõi số lượng và kích cỡ giày chuyên dụng (từ size 36 đến 44) để phân bổ hợp lý theo từng ca.',
        iconName: 'Calculator'
      },
      {
        title: 'Chế độ mở cổng đặt lịch đồng loạt',
        description: 'Tự động mở cổng đặt chỗ vào một khung giờ cố định trong tuần với bộ đếm ngược trực quan.',
        iconName: 'CalendarCheck'
      },
      {
        title: 'Thanh toán vé tập qua VietQR',
        description: 'Xác nhận thanh toán vé ca học tức thì, gửi vé điện tử kèm số xe vào điện thoại học viên.',
        iconName: 'QrCode'
      },
      {
        title: 'Quầy bán lẻ nước điện giải & khăn tập',
        description: 'Bán nước tăng lực, bình nước thương hiệu studio và cho thuê khăn tập tại quầy với thao tác 1 chạm.',
        iconName: 'CreditCard'
      },
      {
        title: 'Báo cáo công suất xe từng ca',
        description: 'Phân tích tỷ lệ lấp đầy của từng khung giờ và từng giảng viên để tối ưu lịch tập tuần tiếp theo.',
        iconName: 'ChartLineUp'
      }
    ],
    testimonial: {
      quote: 'Mỗi trưa thứ Hai mở cổng đặt lịch tuần mới là một ngày hội của các bạn tập. Bản đồ chọn xe trực quan của STUVIN chạy mượt mà ngay cả khi hàng trăm học viên cùng truy cập một lúc.',
      author: 'Vũ Thanh Hằng',
      role: 'Sáng lập & Huấn luyện viên trưởng',
      studioName: 'RPM Beat Cycle Studio',
      location: 'Quận 3, TP. Hồ Chí Minh'
    },
    faqs: [
      {
        question: 'Bản đồ chọn xe có cho phép tùy biến số lượng và vị trí xe không?',
        answer: 'Có. Bạn có thể tự thiết kế sơ đồ xe theo đúng bố cục phòng tập: số hàng xe, vị trí bục giảng viên và khoảng cách giữa các xe.'
      },
      {
        question: 'Tính năng đặt trước cỡ giày hoạt động như thế nào?',
        answer: 'Khi học viên chọn xe, hệ thống sẽ gợi ý chọn cỡ giày (lưu lại cho các lần sau). Nhân viên tiếp đón sẽ xem được danh sách cỡ giày cần chuẩn bị cho từng xe.'
      },
      {
        question: 'Hệ thống có bị chậm khi hàng trăm người cùng đặt chỗ một lúc không?',
        answer: 'Không. Hệ thống STUVIN được thiết kế với kiến trúc chịu tải cao, đảm bảo xử lý đồng thời hàng nghìn yêu cầu đặt chỗ mà không gặp lỗi.'
      },
      {
        question: 'Học viên có thể đổi số xe sau khi đã đặt không?',
        answer: 'Có, miễn là ca học vẫn còn xe trống và chưa đến khung giờ khóa chỉnh sửa theo quy định của studio.'
      }
    ],
    vi: {
      slug: 'spin-studio-software',
      name: 'Đạp xe trong nhà',
      category: 'Cardio & Nhịp điệu',
      tagline: 'Phần mềm chuyên biệt cho Indoor Cycling & Spin Studio',
      headline: 'Bùng nổ năng lượng từng ca đạp xe, lấp đầy từng vị trí xe tập',
      description: 'Hệ thống vận hành chuyên sâu cho studio đạp xe theo nhịp nhạc: sơ đồ chọn xe trực quan theo vị trí trong phòng, quản lý cỡ giày tập đạp xe chuyên dụng và mở cổng đặt vé giờ cao điểm thần tốc.',
      heroBadge: 'Chuyên biệt cho Indoor Cycling Studio',
      stats: {
        growth: '+152%',
        growthLabel: 'Tăng trưởng doanh thu ca đạp xe cao điểm',
        retention: '95%',
        retentionLabel: 'Tỷ lệ học viên quay lại hàng tuần',
        timeSaved: '19 giờ',
        timeSavedLabel: 'Tiết kiệm thời gian chuẩn bị ca học mỗi tuần'
      },
      valueCards: [
        {
          title: 'Sơ đồ chọn vị trí xe đạp trực quan',
          description: 'Học viên dễ dàng chọn vị trí xe yêu thích: gần bục giảng viên, vị trí trung tâm hay góc khuất theo sơ đồ rạp hát thực tế.',
          highlight: 'Sơ đồ xe rạp hát',
          tag: 'Trải nghiệm cá nhân'
        },
        {
          title: 'Đặt trước cỡ giày đạp xe chuyên dụng',
          description: 'Học viên đăng ký kích cỡ giày khi đặt chỗ, giúp nhân viên chuẩn bị sẵn sàng giày tại xe trước giờ tập.',
          highlight: 'Chuẩn bị giày tự động',
          tag: 'Chu đáo từng chi tiết'
        },
        {
          title: 'Mở cổng đặt lịch giờ cao điểm mượt mà',
          description: 'Hệ thống chịu tải cao, sẵn sàng phục vụ hàng trăm học viên cùng truy cập đặt chỗ vào trưa thứ Hai đầu tuần mà không nghẽn mạng.',
          highlight: 'Chịu tải cao tốc',
          tag: 'Hạ tầng mạnh mẽ'
        },
        {
          title: 'Hàng chờ thông minh đôn xe tự động',
          description: 'Khi lớp đạp xe kín chỗ, hệ thống tự động thông báo và xếp xe cho người trong danh sách chờ ngay khi có người hủy.',
          highlight: 'Đôn xe tự động',
          tag: 'Lấp đầy 100% công suất'
        },
        {
          title: 'Thẻ tập theo lượt & gói vé linh hoạt',
          description: 'Cung cấp vé lẻ theo ca, gói 10 vé, thẻ tháng không giới hạn và gói trải nghiệm ca đạp xe buổi sáng.',
          highlight: 'Đa dạng gói vé',
          tag: 'Tối ưu doanh thu'
        }
      ],
      featuresList: [
        {
          title: 'Bản đồ vị trí xe tương tác',
          description: 'Hiển thị sơ đồ xe đạp theo hình vòng cung chuẩn rạp hát với mã số từng chiếc xe rõ ràng.',
          iconName: 'Desktop'
        },
        {
          title: 'Quản lý kho giày đạp xe',
          description: 'Theo dõi số lượng và kích cỡ giày chuyên dụng (từ size 36 đến 44) để phân bổ hợp lý theo từng ca.',
          iconName: 'Calculator'
        },
        {
          title: 'Chế độ mở cổng đặt lịch đồng loạt',
          description: 'Tự động mở cổng đặt chỗ vào một khung giờ cố định trong tuần với bộ đếm ngược trực quan.',
          iconName: 'CalendarCheck'
        },
        {
          title: 'Thanh toán vé tập qua VietQR',
          description: 'Xác nhận thanh toán vé ca học tức thì, gửi vé điện tử kèm số xe vào điện thoại học viên.',
          iconName: 'QrCode'
        },
        {
          title: 'Quầy bán lẻ nước điện giải & khăn tập',
          description: 'Bán nước tăng lực, bình nước thương hiệu studio và cho thuê khăn tập tại quầy với thao tác 1 chạm.',
          iconName: 'CreditCard'
        },
        {
          title: 'Báo cáo công suất xe từng ca',
          description: 'Phân tích tỷ lệ lấp đầy của từng khung giờ và từng giảng viên để tối ưu lịch tập tuần tiếp theo.',
          iconName: 'ChartLineUp'
        }
      ],
      testimonial: {
        quote: 'Mỗi trưa thứ Hai mở cổng đặt lịch tuần mới là một ngày hội của các bạn tập. Bản đồ chọn xe trực quan của STUVIN chạy mượt mà ngay cả khi hàng trăm học viên cùng truy cập một lúc.',
        author: 'Vũ Thanh Hằng',
        role: 'Sáng lập & Huấn luyện viên trưởng',
        studioName: 'RPM Beat Cycle Studio',
        location: 'Quận 3, TP. Hồ Chí Minh'
      },
      faqs: [
        {
          question: 'Bản đồ chọn xe có cho phép tùy biến số lượng và vị trí xe không?',
          answer: 'Có. Bạn có thể tự thiết kế sơ đồ xe theo đúng bố cục phòng tập: số hàng xe, vị trí bục giảng viên và khoảng cách giữa các xe.'
        },
        {
          question: 'Tính năng đặt trước cỡ giày hoạt động như thế nào?',
          answer: 'Khi học viên chọn xe, hệ thống sẽ gợi ý chọn cỡ giày (lưu lại cho các lần sau). Nhân viên tiếp đón sẽ xem được danh sách cỡ giày cần chuẩn bị cho từng xe.'
        },
        {
          question: 'Hệ thống có bị chậm khi hàng trăm người cùng đặt chỗ một lúc không?',
          answer: 'Không. Hệ thống STUVIN được thiết kế với kiến trúc chịu tải cao, đảm bảo xử lý đồng thời hàng nghìn yêu cầu đặt chỗ mà không gặp lỗi.'
        },
        {
          question: 'Học viên có thể đổi số xe sau khi đã đặt không?',
          answer: 'Có, miễn là ca học vẫn còn xe trống và chưa đến khung giờ khóa chỉnh sửa theo quy định của studio.'
        }
      ]
    },
    en: {
      slug: 'spin-studio-software',
      name: 'Indoor Cycling Studios',
      category: 'Cardio & Rhythm',
      tagline: 'Purpose-Built Software for Indoor Cycling & Rhythm Spin Studios',
      headline: 'Electrify Every Spin Session & Sell Out Every Single Bike',
      description: 'Engineered specifically for rhythm indoor cycling: stadium bike-map booking, shoe rental sizing workflows, and ultra-fast drop-day rush hour booking infrastructure.',
      heroBadge: 'Built for Indoor Cycling Studios',
      stats: {
        growth: '+152%',
        growthLabel: 'Prime-time cycling revenue growth',
        retention: '95%',
        retentionLabel: 'Weekly rider return rate',
        timeSaved: '19 hrs',
        timeSavedLabel: 'Session prep hours saved weekly'
      },
      valueCards: [
        {
          title: 'Stadium Bike-Map Booking',
          description: 'Riders reserve their favorite bike spot: front row near the instructor podium or back corner on an interactive map.',
          highlight: 'Stadium Bike Layout',
          tag: 'Rider Experience'
        },
        {
          title: 'Pre-Selected Cycling Shoe Sizing',
          description: 'Capture rider shoe sizes upon booking so staff have shoes waiting at bikes before wheels spin.',
          highlight: 'Seamless Shoe Prep',
          tag: 'White-Glove Hospitality'
        },
        {
          title: 'High-Concurrency Booking Drops',
          description: 'Handle hundreds of riders booking simultaneously every Monday noon with zero latency or crashed checkouts.',
          highlight: 'High-Concurrency Drops',
          tag: 'Robust Infrastructure'
        },
        {
          title: 'Automated Bike Waitlist',
          description: 'When classes sell out, the automated waitlist promotes next riders instantly upon cancellations.',
          highlight: 'Auto Bike Waitlist',
          tag: '100% Capacity Fill'
        },
        {
          title: 'Flexible Ride Credits & Packs',
          description: 'Offer single rides, 10-packs, unlimited monthly memberships, and special early-bird series passes.',
          highlight: 'Flexible Ride Passes',
          tag: 'Revenue Optimization'
        }
      ],
      featuresList: [
        {
          title: 'Interactive Stadium Bike Map',
          description: 'Show your amphitheater room layout with clear numbered bike positions and podium orientation.',
          iconName: 'Desktop'
        },
        {
          title: 'Rental Shoe Inventory',
          description: 'Track cycling cleat sizes from EU 36 to 45 to allocate rentals smoothly for every class.',
          iconName: 'Calculator'
        },
        {
          title: 'Automated Drop-Time Countdown',
          description: 'Schedule weekly class booking drops with dynamic countdown timers on web and mobile apps.',
          iconName: 'CalendarCheck'
        },
        {
          title: 'Instant VietQR Ride Purchases',
          description: 'Confirm ride packs instantly with direct VietQR checkouts and immediate e-ticket delivery.',
          iconName: 'QrCode'
        },
        {
          title: 'Electrolyte & Merch POS',
          description: 'Sell branded water bottles, energy gels, and towel rentals right at the reception desk.',
          iconName: 'CreditCard'
        },
        {
          title: 'Instructor Fill-Rate Metrics',
          description: 'Measure bike occupancy and rider loyalty metrics across instructors to refine your prime-time timetable.',
          iconName: 'ChartLineUp'
        }
      ],
      testimonial: {
        quote: 'Every Monday noon booking drop feels like a concert ticket launch. STUVIN interactive bike map runs buttery smooth even when hundreds of riders jump on at once.',
        author: 'Vu Thanh Hang',
        role: 'Founder & Lead Instructor',
        studioName: 'RPM Beat Cycle Studio',
        location: 'District 3, Ho Chi Minh City'
      },
      faqs: [
        {
          question: 'Can we customize the stadium bike map layout?',
          answer: 'Yes. Arrange your bike grid exactly as your room is built: tiers, instructor stage position, and aisle spacing.'
        },
        {
          question: 'How does shoe sizing work for riders?',
          answer: 'Riders select their shoe size when booking their bike (saved for future rides). Staff see a consolidated prep list per bike.'
        },
        {
          question: 'Can the platform handle surge traffic during booking drops?',
          answer: 'Yes. STUVIN is built on modern cloud architecture designed to handle thousands of simultaneous checkouts without errors.'
        },
        {
          question: 'Can riders switch bikes after booking?',
          answer: 'Yes, riders can switch to any remaining open bike directly on the mobile app before the cancellation deadline.'
        }
      ]
    }
  },
  'barre-studio-software': {
    slug: 'barre-studio-software',
    name: 'Barre & Vận động',
    category: 'Múa ballet & Thể lực',
    tagline: 'Phần mềm quản lý Barre Studio tinh tế và chuyên sâu',
    headline: 'Điểm tựa vững chắc cho studio Barre & Vận động dẻo dai phát triển',
    description: 'Giải pháp quản lý dành riêng cho Barre Studio: phân bổ vị trí thanh gióng múa ballet, xếp lịch ca học theo trình độ, quản lý trang thiết bị bóng thắt lưng và dây kháng lực một cách hoàn hảo.',
    heroBadge: 'Chuyên biệt cho Barre & Ballet Fitness Studio',
    stats: {
      growth: '+130%',
      growthLabel: 'Tăng trưởng doanh thu hội viên nữ',
      retention: '93%',
      retentionLabel: 'Tỷ lệ hội viên tái đăng ký thẻ tháng',
      timeSaved: '16 giờ',
      timeSavedLabel: 'Tiết kiệm thời gian quản trị mỗi tuần'
    },
    valueCards: [
      {
        title: 'Bản đồ vị trí thanh gióng múa',
        description: 'Học viên tự chọn vị trí thanh gióng múa ballet yêu thích trên ứng dụng di động trước khi đến phòng tập.',
        highlight: 'Sơ đồ thanh gióng',
        tag: 'Trải nghiệm tinh tế'
      },
      {
        title: 'Lớp học phân cấp chuyên sâu',
        description: 'Phân chia rõ ràng: Barre cơ bản, Barre cardio đốt mỡ, Barre phục hồi và Barre kết hợp tạ nhỏ.',
        highlight: 'Phân cấp bộ môn',
        tag: 'Chất lượng giảng dạy'
      },
      {
        title: 'Gói hội viên & thẻ buổi linh hoạt',
        description: 'Cung cấp các gói tập không giới hạn, thẻ 10 buổi hoặc thẻ kết hợp với lớp Yoga và Pilates trong cùng studio.',
        highlight: 'Gói thẻ tích hợp',
        tag: 'Tối đa hóa doanh thu'
      },
      {
        title: 'Tự động kiểm soát sức chứa thanh gióng',
        description: 'Đảm bảo mỗi học viên luôn có đủ khoảng cách an toàn trên thanh gióng, không bao giờ bị quá tải phòng tập.',
        highlight: 'Đảm bảo khoảng cách',
        tag: 'An toàn tập luyện'
      },
      {
        title: 'Bán lẻ trang phục & tất bám sàn',
        description: 'Quản lý bán hàng tiện lợi cho tất chống trượt barre, áo tập ôm dáng và tạ tay mini tại quầy tiếp đón.',
        highlight: 'Quầy bán lẻ tại chỗ',
        tag: 'Gia tăng lợi nhuận'
      }
    ],
    featuresList: [
      {
        title: 'Sơ đồ thanh gióng tương tác',
        description: 'Quản lý sức chứa chính xác theo chiều dài thanh gióng thực tế của studio.',
        iconName: 'Desktop'
      },
      {
        title: 'Quản lý ca dạy giáo viên',
        description: 'Lên lịch giảng viên theo từng phong cách giảng dạy và chuyên môn riêng biệt.',
        iconName: 'CalendarCheck'
      },
      {
        title: 'Hàng chờ lấp chỗ thông minh',
        description: 'Tự động thông báo cho học viên trong danh sách chờ khi có người hủy lịch tập.',
        iconName: 'UserCheck'
      },
      {
        title: 'Thanh toán học phí VietQR',
        description: 'Thanh toán trực tiếp bằng mã QR ngân hàng, kích hoạt gói thẻ ngay lập tức không cần chờ đợi.',
        iconName: 'QrCode'
      },
      {
        title: 'Bán lẻ phụ kiện tập luyện',
        description: 'Theo dõi kho tất bám sàn, tạ 1kg, dây thun và thảm mini với báo cáo kho minh bạch.',
        iconName: 'CreditCard'
      },
      {
        title: 'Báo cáo doanh thu & giữ chân',
        description: 'Thống kê tỷ lệ học viên đi tập đều đặn và cảnh báo các trường hợp sắp hết hạn thẻ.',
        iconName: 'ChartLineUp'
      }
    ],
    testimonial: {
      quote: 'Bộ môn Barre đòi hỏi sự chỉn chu và không gian tập thoải mái. Nhờ STUVIN phân bổ vị trí thanh gióng chính xác, học viên luôn có khoảng không gian hoàn hảo để tập luyện.',
      author: 'Đặng Mai Phương',
      role: 'Sáng lập & Giám đốc Đào tạo',
      studioName: 'The Barre Belle',
      location: 'Quận 2, TP. Hồ Chí Minh'
    },
    faqs: [
      {
        question: 'Làm sao để đảm bảo khoảng cách an toàn giữa các học viên trên thanh gióng?',
        answer: 'Hệ thống cho phép bạn quy định số vị trí tối đa trên mỗi đoạn thanh gióng. Mỗi học viên chỉ có thể giữ một vị trí cố định trên sơ đồ.'
      },
      {
        question: 'Có thể mở các gói thẻ kết hợp giữa Barre và Yoga không?',
        answer: 'Có. STUVIN cho phép bạn tạo các gói thẻ đa bộ môn (ví dụ: 10 buổi Barre + 10 buổi Yoga) dùng chung trên một tài khoản.'
      },
      {
        question: 'Học viên có nhận được thông báo nhắc lịch tập không?',
        answer: 'Có. Ứng dụng tự động gửi nhắc nhở trước buổi tập 2 giờ để học viên chuẩn bị trang phục và tất bám sàn kịp thời.'
      },
      {
        question: 'Việc quản lý kho tất chống trượt tại quầy có thuận tiện không?',
        answer: 'Rất tiện lợi. Nhân viên tiếp đón chỉ cần 1 thao tác quét mã vạch hoặc chọn sản phẩm trên màn hình để xuất hóa đơn và tự động trừ kho.'
      }
    ],
    vi: {
      slug: 'barre-studio-software',
      name: 'Barre & Vận động',
      category: 'Múa ballet & Thể lực',
      tagline: 'Phần mềm quản lý Barre Studio tinh tế và chuyên sâu',
      headline: 'Điểm tựa vững chắc cho studio Barre & Vận động dẻo dai phát triển',
      description: 'Giải pháp quản lý dành riêng cho Barre Studio: phân bổ vị trí thanh gióng múa ballet, xếp lịch ca học theo trình độ, quản lý trang thiết bị bóng thắt lưng và dây kháng lực một cách hoàn hảo.',
      heroBadge: 'Chuyên biệt cho Barre & Ballet Fitness Studio',
      stats: {
        growth: '+130%',
        growthLabel: 'Tăng trưởng doanh thu hội viên nữ',
        retention: '93%',
        retentionLabel: 'Tỷ lệ hội viên tái đăng ký thẻ tháng',
        timeSaved: '16 giờ',
        timeSavedLabel: 'Tiết kiệm thời gian quản trị mỗi tuần'
      },
      valueCards: [
        {
          title: 'Bản đồ vị trí thanh gióng múa',
          description: 'Học viên tự chọn vị trí thanh gióng múa ballet yêu thích trên ứng dụng di động trước khi đến phòng tập.',
          highlight: 'Sơ đồ thanh gióng',
          tag: 'Trải nghiệm tinh tế'
        },
        {
          title: 'Lớp học phân cấp chuyên sâu',
          description: 'Phân chia rõ ràng: Barre cơ bản, Barre cardio đốt mỡ, Barre phục hồi và Barre kết hợp tạ nhỏ.',
          highlight: 'Phân cấp bộ môn',
          tag: 'Chất lượng giảng dạy'
        },
        {
          title: 'Gói hội viên & thẻ buổi linh hoạt',
          description: 'Cung cấp các gói tập không giới hạn, thẻ 10 buổi hoặc thẻ kết hợp với lớp Yoga và Pilates trong cùng studio.',
          highlight: 'Gói thẻ tích hợp',
          tag: 'Tối đa hóa doanh thu'
        },
        {
          title: 'Tự động kiểm soát sức chứa thanh gióng',
          description: 'Đảm bảo mỗi học viên luôn có đủ khoảng cách an toàn trên thanh gióng, không bao giờ bị quá tải phòng tập.',
          highlight: 'Đảm bảo khoảng cách',
          tag: 'An toàn tập luyện'
        },
        {
          title: 'Bán lẻ trang phục & tất bám sàn',
          description: 'Quản lý bán hàng tiện lợi cho tất chống trượt barre, áo tập ôm dáng và tạ tay mini tại quầy tiếp đón.',
          highlight: 'Quầy bán lẻ tại chỗ',
          tag: 'Gia tăng lợi nhuận'
        }
      ],
      featuresList: [
        {
          title: 'Sơ đồ thanh gióng tương tác',
          description: 'Quản lý sức chứa chính xác theo chiều dài thanh gióng thực tế của studio.',
          iconName: 'Desktop'
        },
        {
          title: 'Quản lý ca dạy giáo viên',
          description: 'Lên lịch giảng viên theo từng phong cách giảng dạy và chuyên môn riêng biệt.',
          iconName: 'CalendarCheck'
        },
        {
          title: 'Hàng chờ lấp chỗ thông minh',
          description: 'Tự động thông báo cho học viên trong danh sách chờ khi có người hủy lịch tập.',
          iconName: 'UserCheck'
        },
        {
          title: 'Thanh toán học phí VietQR',
          description: 'Thanh toán trực tiếp bằng mã QR ngân hàng, kích hoạt gói thẻ ngay lập tức không cần chờ đợi.',
          iconName: 'QrCode'
        },
        {
          title: 'Bán lẻ phụ kiện tập luyện',
          description: 'Theo dõi kho tất bám sàn, tạ 1kg, dây thun và thảm mini với báo cáo kho minh bạch.',
          iconName: 'CreditCard'
        },
        {
          title: 'Báo cáo doanh thu & giữ chân',
          description: 'Thống kê tỷ lệ học viên đi tập đều đặn và cảnh báo các trường hợp sắp hết hạn thẻ.',
          iconName: 'ChartLineUp'
        }
      ],
      testimonial: {
        quote: 'Bộ môn Barre đòi hỏi sự chỉn chu và không gian tập thoải mái. Nhờ STUVIN phân bổ vị trí thanh gióng chính xác, học viên luôn có khoảng không gian hoàn hảo để tập luyện.',
        author: 'Đặng Mai Phương',
        role: 'Sáng lập & Giám đốc Đào tạo',
        studioName: 'The Barre Belle',
        location: 'Quận 2, TP. Hồ Chí Minh'
      },
      faqs: [
        {
          question: 'Làm sao để đảm bảo khoảng cách an toàn giữa các học viên trên thanh gióng?',
          answer: 'Hệ thống cho phép bạn quy định số vị trí tối đa trên mỗi đoạn thanh gióng. Mỗi học viên chỉ có thể giữ một vị trí cố định trên sơ đồ.'
        },
        {
          question: 'Có thể mở các gói thẻ kết hợp giữa Barre và Yoga không?',
          answer: 'Có. STUVIN cho phép bạn tạo các gói thẻ đa bộ môn (ví dụ: 10 buổi Barre + 10 buổi Yoga) dùng chung trên một tài khoản.'
        },
        {
          question: 'Học viên có nhận được thông báo nhắc lịch tập không?',
          answer: 'Có. Ứng dụng tự động gửi nhắc nhở trước buổi tập 2 giờ để học viên chuẩn bị trang phục và tất bám sàn kịp thời.'
        },
        {
          question: 'Việc quản lý kho tất chống trượt tại quầy có thuận tiện không?',
          answer: 'Rất tiện lợi. Nhân viên tiếp đón chỉ cần 1 thao tác quét mã vạch hoặc chọn sản phẩm trên màn hình để xuất hóa đơn và tự động trừ kho.'
        }
      ]
    },
    en: {
      slug: 'barre-studio-software',
      name: 'Barre & Movement Studios',
      category: 'Ballet Fitness & Sculpt',
      tagline: 'Elegant, Precise Studio Software for Barre & Movement Concepts',
      headline: 'Empower Your Barre Studio with Seamless Spot Booking & Growth',
      description: 'Engineered for boutique barre studios: precise barre station allocations, multi-level class timetables, equipment prop management, and seamless retail point-of-sale.',
      heroBadge: 'Built for Barre & Sculpt Studios',
      stats: {
        growth: '+130%',
        growthLabel: 'Female recurring member revenue growth',
        retention: '93%',
        retentionLabel: 'Monthly recurring renewal rate',
        timeSaved: '16 hrs',
        timeSavedLabel: 'Admin hours saved every week'
      },
      valueCards: [
        {
          title: 'Interactive Barre Station Map',
          description: 'Clients reserve their preferred barre spot visually on the mobile app before stepping into the studio.',
          highlight: 'Barre Station Layout',
          tag: 'Refined Hospitality'
        },
        {
          title: 'Progressive Level Programming',
          description: 'Clearly segment timetables: Signature Barre, Cardio Burn, Restorative Stretch, and Sculpt.',
          highlight: 'Discipline Levels',
          tag: 'Instruction Quality'
        },
        {
          title: 'Integrated Multi-Modality Passes',
          description: 'Offer unlimited passes, 10-packs, or combo memberships shared seamlessly across Barre, Yoga, and Pilates.',
          highlight: 'Integrated Passes',
          tag: 'Maximized Revenue'
        },
        {
          title: 'Guaranteed Station Spacing',
          description: 'Strictly control barre capacity so every client enjoys comfortable, safe range of motion.',
          highlight: 'Guaranteed Spacing',
          tag: 'Client Safety'
        },
        {
          title: 'Grip Socks & Boutique Apparel POS',
          description: 'Sell branded grip socks, lightweight hand weights, resistance bands, and activewear at reception.',
          highlight: 'Front-Desk POS',
          tag: 'Ancillary Profit'
        }
      ],
      featuresList: [
        {
          title: 'Interactive Barre Spot Map',
          description: 'Cap room capacity strictly based on linear barre feet installed in each studio studio room.',
          iconName: 'Desktop'
        },
        {
          title: 'Teacher Roster Management',
          description: 'Schedule instructors according to specific barre teaching certifications and formats.',
          iconName: 'CalendarCheck'
        },
        {
          title: 'Smart Waitlist Promotion',
          description: 'Instantly notify waiting clients when cancellations occur to keep barre stations completely filled.',
          iconName: 'UserCheck'
        },
        {
          title: 'Instant VietQR Checkout',
          description: 'Direct bank payment processing with zero credit card fees and immediate mobile pass activation.',
          iconName: 'QrCode'
        },
        {
          title: 'Grip Sock & Prop Inventory',
          description: 'Manage grip socks, 1kg hand weights, resistance loops, and bender balls with automated stock alerts.',
          iconName: 'CreditCard'
        },
        {
          title: 'Attendance & Retention Reports',
          description: 'Track weekly client practice consistency and automatically flag at-risk memberships for proactive care.',
          iconName: 'ChartLineUp'
        }
      ],
      testimonial: {
        quote: 'Barre demands precise attention to form and adequate personal space. STUVIN spot reservation ensures our barre stations are never overcrowded.',
        author: 'Dang Mai Phuong',
        role: 'Founder & Master Trainer',
        studioName: 'The Barre Belle',
        location: 'District 2, Ho Chi Minh City'
      },
      faqs: [
        {
          question: 'How does barre spacing management work?',
          answer: 'You define the exact number of stations along each wall bar. Clients reserve their station on the map, guaranteeing proper spacing.'
        },
        {
          question: 'Can we bundle Barre and Yoga classes together?',
          answer: 'Yes. STUVIN supports versatile multi-modality passes allowing clients to book classes across different disciplines seamlessly.'
        },
        {
          question: 'Do clients receive automated class reminders?',
          answer: 'Yes. Automated notifications send 2 hours prior to start time reminding clients to bring grip socks and hydrate.'
        },
        {
          question: 'Is retail checkout fast for grip socks?',
          answer: 'Front-desk staff can tap items and accept VietQR payment in under 5 seconds with automatic stock decrementing.'
        }
      ]
    }
  },
  'boxing-studio-software': {
    slug: 'boxing-studio-software',
    name: 'Boxing & Võ thuật',
    category: 'Võ thuật & Thể lực',
    tagline: 'Hệ thống vận hành chuyên sâu cho Boxing, Muay Thai & Võ thuật',
    headline: 'Chinh phục từng hiệp đấu, tối đa công suất bao cát và sàn đấu',
    description: 'Phần mềm chuyên biệt cho võ đường và studio Boxing, Kickboxing, Muay Thai: sơ đồ chọn bao cát theo số, xếp lịch huấn luyện viên kèm riêng 1:1 và quản lý mượn trả găng tay, băng quấn chuyên nghiệp.',
    heroBadge: 'Chuyên biệt cho Boxing & Võ thuật Studio',
    stats: {
      growth: '+145%',
      growthLabel: 'Tăng trưởng doanh thu gói kèm riêng',
      retention: '90%',
      retentionLabel: 'Tỷ lệ võ sinh duy trì tập luyện',
      timeSaved: '21 giờ',
      timeSavedLabel: 'Tiết kiệm thời gian quản lý lịch HLV/tuần'
    },
    valueCards: [
      {
        title: 'Bản đồ chọn bao cát theo số',
        description: 'Võ sinh tự chọn đúng số bao cát yêu thích: bao dài Muay Thai, bao giọt nước hay bao nặng chuyên lực.',
        highlight: 'Sơ đồ bao cát trực quan',
        tag: 'Trải nghiệm võ sinh'
      },
      {
        title: 'Xếp lịch kèm riêng 1:1 với Huấn luyện viên',
        description: 'Học viên chủ động chọn HLV và giờ tập cầm pad, tự động kiểm tra số buổi còn lại trong gói kèm riêng.',
        highlight: 'Đặt lịch kèm riêng 1:1',
        tag: 'Tối ưu doanh thu HLV'
      },
      {
        title: 'Quản lý mượn trả găng & bảo hộ',
        description: 'Kiểm soát chặt chẽ số lượng găng tay, mũ bảo hộ và giáp chân cho thuê hoặc mượn tập hàng ngày.',
        highlight: 'Kiểm soát trang thiết bị',
        tag: 'Chống thất thoát'
      },
      {
        title: 'Tự động tính hoa hồng dạy kèm',
        description: 'Hệ thống tự động ghi nhận số hiệp dạy thực tế của từng HLV và tổng hợp bảng lương hoa hồng cuối tháng.',
        highlight: 'Hoa hồng dạy kèm tự động',
        tag: 'Minh bạch đội ngũ'
      },
      {
        title: 'Ký miễn trừ trách nhiệm điện tử',
        description: 'Học viên ký cam kết an toàn võ thuật trực tiếp trên điện thoại hoặc máy tính bảng trước khi lên sàn.',
        highlight: 'Ký miễn trừ điện tử',
        tag: 'Pháp lý an toàn'
      }
    ],
    featuresList: [
      {
        title: 'Bản đồ bố trí bao cát',
        description: 'Quản lý sức chứa lớp nhóm theo đúng số lượng bao cát và không gian sàn tập thực tế.',
        iconName: 'Desktop'
      },
      {
        title: 'Lịch ca kèm riêng HLV',
        description: 'Hiển thị thời gian rảnh của từng HLV giúp võ sinh đặt lịch kèm 1:1 dễ dàng.',
        iconName: 'CalendarCheck'
      },
      {
        title: 'Hàng chờ tự động lấp chỗ trống',
        description: 'Tự động đôn võ sinh tiếp theo vào lớp ngay khi có người hủy lịch ca cao điểm.',
        iconName: 'UserCheck'
      },
      {
        title: 'Thu học phí bằng mã VietQR',
        description: 'Nhận thanh toán các gói 10 buổi, 30 buổi kèm riêng qua chuyển khoản đối soát tức thì.',
        iconName: 'QrCode'
      },
      {
        title: 'Bán găng tay & phụ kiện võ thuật',
        description: 'Bán băng quấn tay, găng boxing, bảo hộ hàm và dầu xoa bóp tại quầy tiếp đón.',
        iconName: 'CreditCard'
      },
      {
        title: 'Bảng lương & thù lao HLV',
        description: 'Tổng hợp thù lao theo ca dạy nhóm và số lượt kèm 1:1 minh bạch, xuất phiếu lương trong 1 click.',
        iconName: 'Calculator'
      }
    ],
    testimonial: {
      quote: 'Bộ môn Boxing có lượng học viên kèm riêng rất lớn. STUVIN giúp chúng tôi sắp xếp lịch HLV cầm pad cực kỳ chuẩn xác, chấm dứt hoàn toàn cảnh võ sinh đến mà không có HLV.',
      author: 'Lê Đức Trọng',
      role: 'Chủ nhiệm CLB & HLV Trưởng',
      studioName: 'The Ring Boxing Club',
      location: 'Thanh Xuân, Hà Nội'
    },
    faqs: [
      {
        question: 'Làm thế nào để quản lý các buổi dạy kèm 1:1 cầm pad của HLV?',
        answer: 'Hệ thống cho phép cài đặt khung giờ trống của từng HLV. Học viên chỉ cần mở ứng dụng chọn giờ và HLV, ca tập sẽ tự động được ghi nhận vào lịch.'
      },
      {
        question: 'Phần mềm có hỗ trợ ký giấy cam kết miễn trừ trách nhiệm trước khi tập không?',
        answer: 'Có. Học viên mới có thể đọc điều lệ an toàn và ký điện tử ngay trên ứng dụng hoặc máy tính bảng tiếp đón trước buổi tập đầu tiên.'
      },
      {
        question: 'STUVIN có tính toán được thù lao theo số lượt cầm pad không?',
        answer: 'Hoàn toàn được. Bạn có thể cấu hình thù lao cố định theo mỗi buổi kèm 1:1 hoặc theo tỷ lệ % giá trị gói thẻ của võ sinh.'
      },
      {
        question: 'Nếu võ sinh hủy buổi tập kèm sát giờ thì xử lý ra sao?',
        answer: 'Hệ thống tự động áp dụng quy tắc hủy lịch (ví dụ: phải báo trước ít nhất 4 giờ). Nếu hủy muộn, buổi tập vẫn được tính cho HLV để bảo vệ quyền lợi nhân sự.'
      }
    ],
    vi: {
      slug: 'boxing-studio-software',
      name: 'Boxing & Võ thuật',
      category: 'Võ thuật & Thể lực',
      tagline: 'Hệ thống vận hành chuyên sâu cho Boxing, Muay Thai & Võ thuật',
      headline: 'Chinh phục từng hiệp đấu, tối đa công suất bao cát và sàn đấu',
      description: 'Phần mềm chuyên biệt cho võ đường và studio Boxing, Kickboxing, Muay Thai: sơ đồ chọn bao cát theo số, xếp lịch huấn luyện viên kèm riêng 1:1 và quản lý mượn trả găng tay, băng quấn chuyên nghiệp.',
      heroBadge: 'Chuyên biệt cho Boxing & Võ thuật Studio',
      stats: {
        growth: '+145%',
        growthLabel: 'Tăng trưởng doanh thu gói kèm riêng',
        retention: '90%',
        retentionLabel: 'Tỷ lệ võ sinh duy trì tập luyện',
        timeSaved: '21 giờ',
        timeSavedLabel: 'Tiết kiệm thời gian quản lý lịch HLV/tuần'
      },
      valueCards: [
        {
          title: 'Bản đồ chọn bao cát theo số',
          description: 'Võ sinh tự chọn đúng số bao cát yêu thích: bao dài Muay Thai, bao giọt nước hay bao nặng chuyên lực.',
          highlight: 'Sơ đồ bao cát trực quan',
          tag: 'Trải nghiệm võ sinh'
        },
        {
          title: 'Xếp lịch kèm riêng 1:1 với Huấn luyện viên',
          description: 'Học viên chủ động chọn HLV và giờ tập cầm pad, tự động kiểm tra số buổi còn lại trong gói kèm riêng.',
          highlight: 'Đặt lịch kèm riêng 1:1',
          tag: 'Tối ưu doanh thu HLV'
        },
        {
          title: 'Quản lý mượn trả găng & bảo hộ',
          description: 'Kiểm soát chặt chẽ số lượng găng tay, mũ bảo hộ và giáp chân cho thuê hoặc mượn tập hàng ngày.',
          highlight: 'Kiểm soát trang thiết bị',
          tag: 'Chống thất thoát'
        },
        {
          title: 'Tự động tính hoa hồng dạy kèm',
          description: 'Hệ thống tự động ghi nhận số hiệp dạy thực tế của từng HLV và tổng hợp bảng lương hoa hồng cuối tháng.',
          highlight: 'Hoa hồng dạy kèm tự động',
          tag: 'Minh bạch đội ngũ'
        },
        {
          title: 'Ký miễn trừ trách nhiệm điện tử',
          description: 'Học viên ký cam kết an toàn võ thuật trực tiếp trên điện thoại hoặc máy tính bảng trước khi lên sàn.',
          highlight: 'Ký miễn trừ điện tử',
          tag: 'Pháp lý an toàn'
        }
      ],
      featuresList: [
        {
          title: 'Bản đồ bố trí bao cát',
          description: 'Quản lý sức chứa lớp nhóm theo đúng số lượng bao cát và không gian sàn tập thực tế.',
          iconName: 'Desktop'
        },
        {
          title: 'Lịch ca kèm riêng HLV',
          description: 'Hiển thị thời gian rảnh của từng HLV giúp võ sinh đặt lịch kèm 1:1 dễ dàng.',
          iconName: 'CalendarCheck'
        },
        {
          title: 'Hàng chờ tự động lấp chỗ trống',
          description: 'Tự động đôn võ sinh tiếp theo vào lớp ngay khi có người hủy lịch ca cao điểm.',
          iconName: 'UserCheck'
        },
        {
          title: 'Thu học phí bằng mã VietQR',
          description: 'Nhận thanh toán các gói 10 buổi, 30 buổi kèm riêng qua chuyển khoản đối soát tức thì.',
          iconName: 'QrCode'
        },
        {
          title: 'Bán găng tay & phụ kiện võ thuật',
          description: 'Bán băng quấn tay, găng boxing, bảo hộ hàm và dầu xoa bóp tại quầy tiếp đón.',
          iconName: 'CreditCard'
        },
        {
          title: 'Bảng lương & thù lao HLV',
          description: 'Tổng hợp thù lao theo ca dạy nhóm và số lượt kèm 1:1 minh bạch, xuất phiếu lương trong 1 click.',
          iconName: 'Calculator'
        }
      ],
      testimonial: {
        quote: 'Bộ môn Boxing có lượng học viên kèm riêng rất lớn. STUVIN giúp chúng tôi sắp xếp lịch HLV cầm pad cực kỳ chuẩn xác, chấm dứt hoàn toàn cảnh võ sinh đến mà không có HLV.',
        author: 'Lê Đức Trọng',
        role: 'Chủ nhiệm CLB & HLV Trưởng',
        studioName: 'The Ring Boxing Club',
        location: 'Thanh Xuân, Hà Nội'
      },
      faqs: [
        {
          question: 'Làm thế nào để quản lý các buổi dạy kèm 1:1 cầm pad của HLV?',
          answer: 'Hệ thống cho phép cài đặt khung giờ trống của từng HLV. Học viên chỉ cần mở ứng dụng chọn giờ và HLV, ca tập sẽ tự động được ghi nhận vào lịch.'
        },
        {
          question: 'Phần mềm có hỗ trợ ký giấy cam kết miễn trừ trách nhiệm trước khi tập không?',
          answer: 'Có. Học viên mới có thể đọc điều lệ an toàn và ký điện tử ngay trên ứng dụng hoặc máy tính bảng tiếp đón trước buổi tập đầu tiên.'
        },
        {
          question: 'STUVIN có tính toán được thù lao theo số lượt cầm pad không?',
          answer: 'Hoàn toàn được. Bạn có thể cấu hình thù lao cố định theo mỗi buổi kèm 1:1 hoặc theo tỷ lệ % giá trị gói thẻ của võ sinh.'
        },
        {
          question: 'Nếu võ sinh hủy buổi tập kèm sát giờ thì xử lý ra sao?',
          answer: 'Hệ thống tự động áp dụng quy tắc hủy lịch (ví dụ: phải báo trước ít nhất 4 giờ). Nếu hủy muộn, buổi tập vẫn được tính cho HLV để bảo vệ quyền lợi nhân sự.'
        }
      ]
    },
    en: {
      slug: 'boxing-studio-software',
      name: 'Boxing & Martial Arts Studios',
      category: 'Combat Sports & Conditioning',
      tagline: 'Purpose-Built Platform for Boxing, Muay Thai & Martial Arts Studios',
      headline: 'Own the Ring: Optimize Heavy Bag Stations & Private Pad Sessions',
      description: 'Specialized studio software for combat sports gyms: numbered heavy bag layouts, 1-on-1 private pad session booking, equipment loan tracking, and digital liability waivers.',
      heroBadge: 'Built for Boxing & Combat Sports Studios',
      stats: {
        growth: '+145%',
        growthLabel: 'Private coaching revenue growth',
        retention: '90%',
        retentionLabel: 'Student training consistency rate',
        timeSaved: '21 hrs',
        timeSavedLabel: 'Coach scheduling hours saved weekly'
      },
      valueCards: [
        {
          title: 'Numbered Heavy Bag Station Map',
          description: 'Fighters choose their preferred bag station: teardrop bags, Muay Thai long bags, or heavy wrecking balls.',
          highlight: 'Numbered Bag Map',
          tag: 'Fighter Experience'
        },
        {
          title: '1-on-1 Private Pad Session Booking',
          description: 'Clients check coach availability and reserve private pad slots with automated credit deduction.',
          highlight: 'Private Pad Work',
          tag: 'High-Margin Revenue'
        },
        {
          title: 'Gear Rental & Locker Tracking',
          description: 'Keep tight control over loaner gloves, shin guards, headgear, and rental locker assignments.',
          highlight: 'Gear Tracking',
          tag: 'Asset Protection'
        },
        {
          title: 'Automated Coach Payroll & Splits',
          description: 'Accurately tally group classes, private pad splits, and commission payouts with 1-click reports.',
          highlight: 'Coach Commission Splits',
          tag: 'Staff Transparency'
        },
        {
          title: 'Digital Liability Waivers',
          description: 'Mandatory digital waivers signed on mobile or kiosk tablets before members step on the mat.',
          highlight: 'Digital Waivers',
          tag: 'Legal Protection'
        }
      ],
      featuresList: [
        {
          title: 'Visual Bag Station Layout',
          description: 'Cap class sizes strictly according to your studio physical bag count and ring layout.',
          iconName: 'Desktop'
        },
        {
          title: 'Coach Availability Calendar',
          description: 'Coaches set their private training windows so fighters can reserve 1:1 mitt sessions in-app.',
          iconName: 'CalendarCheck'
        },
        {
          title: 'Automated Class Waitlists',
          description: 'Instantly promote waitlisted fighters when early cancellations occur for peak fight-fit classes.',
          iconName: 'UserCheck'
        },
        {
          title: 'Instant VietQR Tuition Checkout',
          description: 'Direct bank transfers for 10-pack or 30-pack private training passes with zero transaction fees.',
          iconName: 'QrCode'
        },
        {
          title: 'Fight Gear & Hand Wraps POS',
          description: 'Sell wraps, mouthguards, boxing gloves, and liniment balm right at reception in seconds.',
          iconName: 'CreditCard'
        },
        {
          title: 'Coach Payroll & Wage Reports',
          description: 'Combine base pay, class shift rates, and private pad splits into unified monthly payroll sheets.',
          iconName: 'Calculator'
        }
      ],
      testimonial: {
        quote: 'Combat sports rely heavily on private 1-on-1 training. STUVIN streamlined our pad session schedule and eliminated double-booked coaches entirely.',
        author: 'Le Duc Trong',
        role: 'Club Director & Head Coach',
        studioName: 'The Ring Boxing Club',
        location: 'Thanh Xuan, Hanoi'
      },
      faqs: [
        {
          question: 'How does private pad session booking work?',
          answer: 'Coaches publish available training blocks. Members reserve slots in-app, deducting sessions directly from their private pack balance.'
        },
        {
          question: 'Can we require signed liability waivers before training?',
          answer: 'Yes. New members must sign your customized digital waiver before they can check in or participate in sparring sessions.'
        },
        {
          question: 'Does STUVIN calculate coach commission splits accurately?',
          answer: 'Yes. Configure flat rates per private session or percentage splits; the system totals earnings transparently for monthly payouts.'
        },
        {
          question: 'What happens if a client cancels a private session late?',
          answer: 'Late cancellations within your defined window (e.g. under 4 hours) forfeit the credit, ensuring coaches are paid for their time.'
        }
      ]
    }
  },
  'bootcamp-studio-software': {
    slug: 'bootcamp-studio-software',
    name: 'Bootcamp & Thể lực HIIT',
    category: 'Thể lực cường độ cao',
    tagline: 'Phần mềm quản lý Bootcamp & Huấn luyện thể lực cường độ cao',
    headline: 'Bùng nổ nhịp tim, dẫn dắt đội ngũ chinh phục thử thách thể lực',
    description: 'Nền tảng tối ưu cho các studio tập luyện nhóm cường độ cao HIIT và Bootcamp: chia trạm tập xoay vòng, tổ chức thử thách biến đổi vóc dáng 6-8 tuần và xây dựng bảng xếp hạng thành tích kích thích tinh thần tập luyện.',
    heroBadge: 'Chuyên biệt cho Bootcamp & HIIT Studio',
    stats: {
      growth: '+158%',
      growthLabel: 'Tăng trưởng doanh thu thử thách thể lực',
      retention: '94%',
      retentionLabel: 'Tỷ lệ học viên hoàn thành mục tiêu',
      timeSaved: '17 giờ',
      timeSavedLabel: 'Tiết kiệm thời gian vận hành ca học/tuần'
    },
    valueCards: [
      {
        title: 'Quản lý trạm tập xoay vòng',
        description: 'Tổ chức lớp học theo từng trạm tập khoa học: tạ chuông kettlebell, dây thừng battle rope, máy chèo thuyền và nhảy bục.',
        highlight: 'Sơ đồ trạm xoay vòng',
        tag: 'Vận hành chuyên nghiệp'
      },
      {
        title: 'Thử thách biến đổi vóc dáng 6-8 tuần',
        description: 'Mở bán và vận hành các chương trình thử thách giảm mỡ tăng cơ trọn gói: theo dõi chỉ số inbody, dinh dưỡng và điểm danh.',
        highlight: 'Thử thách biến đổi vóc dáng',
        tag: 'Bứt phá doanh thu'
      },
      {
        title: 'Bảng xếp hạng thành tích tập luyện',
        description: 'Vinh danh các học viên có số buổi tập nhiều nhất và đốt cháy nhiều calo nhất trong tháng, tạo động lực cạnh tranh lành mạnh.',
        highlight: 'Bảng xếp hạng thành tích',
        tag: 'Gắn kết cộng đồng'
      },
      {
        title: 'Check-in nhóm siêu tốc tại cửa',
        description: 'Điểm danh cả lớp 20 học viên chỉ trong 1 phút bằng mã QR, đảm bảo buổi tập bắt đầu đúng giờ chính xác.',
        highlight: 'Điểm danh nhóm 1 phút',
        tag: 'Đúng giờ chuẩn mực'
      },
      {
        title: 'Bán đồ uống phục hồi & thanh protein',
        description: 'Cung cấp đồ uống điện giải, sinh tố phục hồi cơ và thực phẩm bổ sung ngay sau buổi tập tại quầy tiếp đón.',
        highlight: 'Quầy đồ uống phục hồi',
        tag: 'Tăng nguồn thu phụ'
      }
    ],
    featuresList: [
      {
        title: 'Phân bổ trạm tập khoa học',
        description: 'Cấu hình sức chứa tối đa theo từng trạm tập để đảm bảo học viên luân chuyển an toàn.',
        iconName: 'Desktop'
      },
      {
        title: 'Theo dõi tiến độ học viên',
        description: 'Lưu trữ chỉ số cơ thể, cân nặng và hình ảnh trước sau của học viên tham gia thử thách.',
        iconName: 'ChartLineUp'
      },
      {
        title: 'Hàng chờ tự động lấp đầy ca học',
        description: 'Tự động đôn người tiếp theo khi có người hủy lịch các ca tập sáng sớm hoặc chiều tối.',
        iconName: 'UserCheck'
      },
      {
        title: 'Thu học phí bằng mã VietQR',
        description: 'Thanh toán trọn gói các chương trình thử thách vóc dáng qua chuyển khoản ngân hàng tự động.',
        iconName: 'QrCode'
      },
      {
        title: 'Bán lẻ thanh năng lượng & nước điện giải',
        description: 'Quản lý bán hàng đồ uống phục hồi sau tập với thao tác chạm màn hình tiện lợi.',
        iconName: 'CreditCard'
      },
      {
        title: 'Bảng lương HLV theo sĩ số lớp',
        description: 'Tự động tính thù lao HLV theo ca dạy kèm thưởng theo số lượng học viên hoàn thành ca.',
        iconName: 'Calculator'
      }
    ],
    testimonial: {
      quote: 'Chương trình Thử thách 6 tuần của chúng tôi trước đây quản lý rất cực bằng sổ sách và Excel. Từ khi có STUVIN, mọi số liệu điểm danh và tiến độ của 120 học viên đều tự động hóa 100%.',
      author: 'Đặng Quốc Huy',
      role: 'Sáng lập & Huấn luyện viên trưởng',
      studioName: 'Apex Bootcamp Vietnam',
      location: 'Quận 7, TP. Hồ Chí Minh'
    },
    faqs: [
      {
        question: 'STUVIN có hỗ trợ quản lý các gói Thử thách 6-8 tuần độc lập không?',
        answer: 'Có. Bạn có thể tạo gói dịch vụ riêng cho chiến dịch thử thách với thời hạn cố định, tự động khóa khi chương trình kết thúc.'
      },
      {
        question: 'Làm sao để điểm danh nhanh cho lớp học đông người?',
        answer: 'Học viên chỉ cần mở ứng dụng quét mã QR đặt tại cửa, hoặc lễ tân có thể chọn chức năng điểm danh toàn bộ lớp chỉ với 1 cú nhấp chuột.'
      },
      {
        question: 'Hệ thống có lưu trữ được hình ảnh trước và sau của học viên không?',
        answer: 'Có. Hồ sơ học viên cho phép tải lên hình ảnh so sánh vóc dáng và các chỉ số thể hình để đánh giá kết quả luyện tập.'
      },
      {
        question: 'Có thể áp dụng chính sách phạt khi học viên vắng mặt không báo trước không?',
        answer: 'Có. Bạn có thể quy định trừ 1 buổi tập hoặc áp dụng phí phạt hủy muộn tự động để duy trì kỷ luật cho học viên.'
      }
    ],
    vi: {
      slug: 'bootcamp-studio-software',
      name: 'Bootcamp & Thể lực HIIT',
      category: 'Thể lực cường độ cao',
      tagline: 'Phần mềm quản lý Bootcamp & Huấn luyện thể lực cường độ cao',
      headline: 'Bùng nổ nhịp tim, dẫn dắt đội ngũ chinh phục thử thách thể lực',
      description: 'Nền tảng tối ưu cho các studio tập luyện nhóm cường độ cao HIIT và Bootcamp: chia trạm tập xoay vòng, tổ chức thử thách biến đổi vóc dáng 6-8 tuần và xây dựng bảng xếp hạng thành tích kích thích tinh thần tập luyện.',
      heroBadge: 'Chuyên biệt cho Bootcamp & HIIT Studio',
      stats: {
        growth: '+158%',
        growthLabel: 'Tăng trưởng doanh thu thử thách thể lực',
        retention: '94%',
        retentionLabel: 'Tỷ lệ học viên hoàn thành mục tiêu',
        timeSaved: '17 giờ',
        timeSavedLabel: 'Tiết kiệm thời gian vận hành ca học/tuần'
      },
      valueCards: [
        {
          title: 'Quản lý trạm tập xoay vòng',
          description: 'Tổ chức lớp học theo từng trạm tập khoa học: tạ chuông kettlebell, dây thừng battle rope, máy chèo thuyền và nhảy bục.',
          highlight: 'Sơ đồ trạm xoay vòng',
          tag: 'Vận hành chuyên nghiệp'
        },
        {
          title: 'Thử thách biến đổi vóc dáng 6-8 tuần',
          description: 'Mở bán và vận hành các chương trình thử thách giảm mỡ tăng cơ trọn gói: theo dõi chỉ số inbody, dinh dưỡng và điểm danh.',
          highlight: 'Thử thách biến đổi vóc dáng',
          tag: 'Bứt phá doanh thu'
        },
        {
          title: 'Bảng xếp hạng thành tích tập luyện',
          description: 'Vinh danh các học viên có số buổi tập nhiều nhất và đốt cháy nhiều calo nhất trong tháng, tạo động lực cạnh tranh lành mạnh.',
          highlight: 'Bảng xếp hạng thành tích',
          tag: 'Gắn kết cộng đồng'
        },
        {
          title: 'Check-in nhóm siêu tốc tại cửa',
          description: 'Điểm danh cả lớp 20 học viên chỉ trong 1 phút bằng mã QR, đảm bảo buổi tập bắt đầu đúng giờ chính xác.',
          highlight: 'Điểm danh nhóm 1 phút',
          tag: 'Đúng giờ chuẩn mực'
        },
        {
          title: 'Bán đồ uống phục hồi & thanh protein',
          description: 'Cung cấp đồ uống điện giải, sinh tố phục hồi cơ và thực phẩm bổ sung ngay sau buổi tập tại quầy tiếp đón.',
          highlight: 'Quầy đồ uống phục hồi',
          tag: 'Tăng nguồn thu phụ'
        }
      ],
      featuresList: [
        {
          title: 'Phân bổ trạm tập khoa học',
          description: 'Cấu hình sức chứa tối đa theo từng trạm tập để đảm bảo học viên luân chuyển an toàn.',
          iconName: 'Desktop'
        },
        {
          title: 'Theo dõi tiến độ học viên',
          description: 'Lưu trữ chỉ số cơ thể, cân nặng và hình ảnh trước sau của học viên tham gia thử thách.',
          iconName: 'ChartLineUp'
        },
        {
          title: 'Hàng chờ tự động lấp đầy ca học',
          description: 'Tự động đôn người tiếp theo khi có người hủy lịch các ca tập sáng sớm hoặc chiều tối.',
          iconName: 'UserCheck'
        },
        {
          title: 'Thu học phí bằng mã VietQR',
          description: 'Thanh toán trọn gói các chương trình thử thách vóc dáng qua chuyển khoản ngân hàng tự động.',
          iconName: 'QrCode'
        },
        {
          title: 'Bán lẻ thanh năng lượng & nước điện giải',
          description: 'Quản lý bán hàng đồ uống phục hồi sau tập với thao tác chạm màn hình tiện lợi.',
          iconName: 'CreditCard'
        },
        {
          title: 'Bảng lương HLV theo sĩ số lớp',
          description: 'Tự động tính thù lao HLV theo ca dạy kèm thưởng theo số lượng học viên hoàn thành ca.',
          iconName: 'Calculator'
        }
      ],
      testimonial: {
        quote: 'Chương trình Thử thách 6 tuần của chúng tôi trước đây quản lý rất cực bằng sổ sách và Excel. Từ khi có STUVIN, mọi số liệu điểm danh và tiến độ của 120 học viên đều tự động hóa 100%.',
        author: 'Đặng Quốc Huy',
        role: 'Sáng lập & Huấn luyện viên trưởng',
        studioName: 'Apex Bootcamp Vietnam',
        location: 'Quận 7, TP. Hồ Chí Minh'
      },
      faqs: [
        {
          question: 'STUVIN có hỗ trợ quản lý các gói Thử thách 6-8 tuần độc lập không?',
          answer: 'Có. Bạn có thể tạo gói dịch vụ riêng cho chiến dịch thử thách với thời hạn cố định, tự động khóa khi chương trình kết thúc.'
        },
        {
          question: 'Làm sao để điểm danh nhanh cho lớp học đông người?',
          answer: 'Học viên chỉ cần mở ứng dụng quét mã QR đặt tại cửa, hoặc lễ tân có thể chọn chức năng điểm danh toàn bộ lớp chỉ với 1 cú nhấp chuột.'
        },
        {
          question: 'Hệ thống có lưu trữ được hình ảnh trước và sau của học viên không?',
          answer: 'Có. Hồ sơ học viên cho phép tải lên hình ảnh so sánh vóc dáng và các chỉ số thể hình để đánh giá kết quả luyện tập.'
        },
        {
          question: 'Có thể áp dụng chính sách phạt khi học viên vắng mặt không báo trước không?',
          answer: 'Có. Bạn có thể quy định trừ 1 buổi tập hoặc áp dụng phí phạt hủy muộn tự động để duy trì kỷ luật cho học viên.'
        }
      ]
    },
    en: {
      slug: 'bootcamp-studio-software',
      name: 'Bootcamp & HIIT Studios',
      category: 'High-Intensity Conditioning',
      tagline: 'Purpose-Built Platform for Bootcamp, HIIT & Functional Circuit Studios',
      headline: 'High Heart Rates, Zero Friction: Scale Your Bootcamp Community',
      description: 'The all-in-one studio operating system for high-intensity interval training and bootcamp concepts: circuit station management, 6-8 week transformation challenges, and competitive community leaderboards.',
      heroBadge: 'Built for Bootcamp & HIIT Studios',
      stats: {
        growth: '+158%',
        growthLabel: 'Transformation challenge revenue growth',
        retention: '94%',
        retentionLabel: 'Challenge completion and renewal rate',
        timeSaved: '17 hrs',
        timeSavedLabel: 'Weekly session operations hours saved'
      },
      valueCards: [
        {
          title: 'Circuit Station Roster Management',
          description: 'Organize classes by dedicated workout stations: kettlebells, battle ropes, rowers, and plyo boxes.',
          highlight: 'Circuit Station Layout',
          tag: 'Precision Flow'
        },
        {
          title: '6-8 Week Transformation Challenges',
          description: 'Launch and monetize comprehensive body transformation programs with body composition tracking and accountability.',
          highlight: 'Transformation Challenges',
          tag: 'Revenue Acceleration'
        },
        {
          title: 'Community Workout Leaderboards',
          description: 'Celebrate top monthly attendance and workout milestones to foster inspiring community camaraderie.',
          highlight: 'Community Leaderboards',
          tag: 'Culture & Retention'
        },
        {
          title: '1-Minute Rapid Group Check-in',
          description: 'Check in 20 athletes in under 60 seconds with rapid QR scanning to start every session promptly.',
          highlight: '1-Minute Check-in',
          tag: 'On-Time Punctuality'
        },
        {
          title: 'Recovery Shakes & Protein POS',
          description: 'Dispense post-workout electrolyte smoothies, protein bars, and supplements right at the reception desk.',
          highlight: 'Recovery Bar POS',
          tag: 'Ancillary Income'
        }
      ],
      featuresList: [
        {
          title: 'Circuit Capacity Allocation',
          description: 'Set strict capacity per exercise station ensuring athletes move through circuits safely.',
          iconName: 'Desktop'
        },
        {
          title: 'Transformation Progress Logs',
          description: 'Log body weight, body fat percentages, and progress photos securely in athlete profiles.',
          iconName: 'ChartLineUp'
        },
        {
          title: 'Automated Surge Waitlists',
          description: 'Automatically backfill cancellations for peak morning and evening high-intensity sessions.',
          iconName: 'UserCheck'
        },
        {
          title: 'Direct VietQR Challenge Checkouts',
          description: 'Automated tuition payments for multi-week challenge packs with zero intermediary deductions.',
          iconName: 'QrCode'
        },
        {
          title: 'Protein & Hydration Retail POS',
          description: 'Tap-and-go retail checkout for electrolytes, BCAAs, and protein fuel.',
          iconName: 'CreditCard'
        },
        {
          title: 'Headcount-Based Coach Payroll',
          description: 'Automatically calculate trainer shift wages based on attendance tiers and completion incentives.',
          iconName: 'Calculator'
        }
      ],
      testimonial: {
        quote: 'Managing our 6-Week Challenge used to mean endless spreadsheets and manual attendance tracking. With STUVIN, attendance and accountability for 120 athletes run completely on autopilot.',
        author: 'Dang Quoc Huy',
        role: 'Founder & Head Coach',
        studioName: 'Apex Bootcamp Vietnam',
        location: 'District 7, Ho Chi Minh City'
      },
      faqs: [
        {
          question: 'Can we run dedicated 6 or 8-week challenges?',
          answer: 'Yes. Package challenges with fixed start/end dates, automated intake questionnaires, and milestone tracking.'
        },
        {
          question: 'How fast is check-in for large group classes?',
          answer: 'Athletes scan the front-desk QR code on their phone in 1 second, or front-desk staff can tap check-all in one click.'
        },
        {
          question: 'Can coaches log body composition metrics?',
          answer: 'Yes. Authorized coaches log InBody weight, fat percentages, and photo milestones directly into the member profile.'
        },
        {
          question: 'Can we enforce no-show penalties?',
          answer: 'Yes. Automate credit forfeiture or nominal no-show fees for missed classes to encourage community discipline.'
        }
      ]
    }
  },
  'pt-studio-software': {
    slug: 'pt-studio-software',
    name: 'Studio PT & Kèm nhóm nhỏ',
    category: 'Huấn luyện cá nhân',
    tagline: 'Phần mềm quản lý chuyên biệt cho PT Studio & Semi-Private Gyms',
    headline: 'Nâng tầm giá trị huấn luyện, tối ưu từng giờ dạy của Huấn luyện viên',
    description: 'Giải pháp vận hành bài bản cho phòng tập huấn luyện cá nhân và nhóm nhỏ 2-4 người: học viên tự đặt lịch theo khung giờ rảnh của HLV, quản lý số buổi trong gói thẻ minh bạch và tự động tính hoa hồng chính xác.',
    heroBadge: 'Chuyên biệt cho Studio PT & Semi-Private',
    stats: {
      growth: '+160%',
      growthLabel: 'Tăng trưởng doanh thu gói kèm cá nhân',
      retention: '96%',
      retentionLabel: 'Tỷ lệ học viên tái ký hợp đồng PT',
      timeSaved: '20 giờ',
      timeSavedLabel: 'Tiết kiệm thời gian đối soát lịch dạy/tuần'
    },
    valueCards: [
      {
        title: 'Học viên tự đặt lịch với HLV',
        description: 'Học viên chủ động xem lịch rảnh của huấn luyện viên và đặt giờ tập phù hợp trên ứng dụng, không cần nhắn tin qua lại.',
        highlight: 'Đặt lịch PT chủ động',
        tag: 'Tiện lợi tối đa'
      },
      {
        title: 'Lớp kèm nhóm nhỏ 2-4 người',
        description: 'Mô hình kèm nhóm nhỏ tiết kiệm chi phí cho học viên nhưng gia tăng thu nhập trên mỗi giờ cho phòng tập và HLV.',
        highlight: 'Tối ưu mô hình nhóm nhỏ',
        tag: 'Tối đa hóa doanh thu'
      },
      {
        title: 'Theo dõi số buổi còn lại minh bạch',
        description: 'Cả học viên và HLV đều theo dõi được số buổi đã tập, số buổi còn lại và hạn dùng của gói thẻ ngay trên điện thoại.',
        highlight: 'Minh bạch số buổi',
        tag: 'Tin tưởng gắn kết'
      },
      {
        title: 'Nhắc tái ký gói khi còn 3 buổi',
        description: 'Hệ thống tự động nhắc nhở học viên và HLV khi gói tập sắp hết, giúp quá trình tái ký diễn ra tự nhiên và kịp thời.',
        highlight: 'Nhắc tái ký tự động',
        tag: 'Duy trì học viên'
      },
      {
        title: 'Bảng tính hoa hồng HLV tự động',
        description: 'Ghi nhận tức thì ca dạy khi học viên được điểm danh, tổng hợp bảng lương và hoa hồng chuẩn xác vào cuối tháng.',
        highlight: 'Hoa hồng tự động',
        tag: 'Minh bạch thu nhập'
      }
    ],
    featuresList: [
      {
        title: 'Thời khóa biểu HLV trực quan',
        description: 'Xem toàn cảnh lịch dạy của tất cả các HLV trong studio theo ngày và tuần trên một màn hình.',
        iconName: 'CalendarCheck'
      },
      {
        title: 'Hồ sơ tập luyện cá nhân',
        description: 'Ghi chú mức tạ, bài tập và giáo án riêng biệt cho từng buổi tập của học viên.',
        iconName: 'Desktop'
      },
      {
        title: 'Điểm danh trừ buổi tức thì',
        description: 'HLV xác nhận hoàn thành ca tập trên điện thoại, hệ thống tự động trừ buổi và gửi thông báo cho học viên.',
        iconName: 'UserCheck'
      },
      {
        title: 'Thanh toán gói PT qua VietQR',
        description: 'Tạo mã thanh toán VietQR động cho các gói 12, 24 hoặc 36 buổi kèm riêng với đối soát tự động.',
        iconName: 'QrCode'
      },
      {
        title: 'Bán lẻ thực phẩm bổ sung',
        description: 'Quản lý bán đạm whey, vitamin và phụ kiện hỗ trợ tập luyện tại quầy tiếp đón.',
        iconName: 'CreditCard'
      },
      {
        title: 'Báo cáo hiệu suất HLV',
        description: 'Đánh giá tỷ lệ hoàn thành ca dạy, doanh số bán gói mới và tỷ lệ tái ký của từng huấn luyện viên.',
        iconName: 'ChartLineUp'
      }
    ],
    testimonial: {
      quote: 'Trước đây chúng tôi thường xuyên xảy ra tranh cãi về số buổi tập còn lại giữa học viên và HLV. Với STUVIN, mọi ca tập đều được xác nhận minh bạch trên ứng dụng, việc tái ký gói thẻ đạt tới 96%.',
      author: 'Nguyễn Hoàng Long',
      role: 'Sáng lập & Huấn luyện viên trưởng',
      studioName: 'MAD Movement & Strength',
      location: 'Hoàn Kiếm, Hà Nội'
    },
    faqs: [
      {
        question: 'HLV có thể tự cập nhật lịch rảnh của mình trên ứng dụng không?',
        answer: 'Có. Huấn luyện viên có thể chủ động mở các khung giờ rảnh hoặc khóa lịch bận đột xuất ngay trên ứng dụng di động.'
      },
      {
        question: 'Làm thế nào để tránh tình trạng học viên và HLV nhớ nhầm số buổi?',
        answer: 'Mỗi ca tập sau khi hoàn thành đều được gửi thông báo xác nhận đến điện thoại của học viên, hiển thị rõ số buổi còn lại và ngày hết hạn.'
      },
      {
        question: 'Phần mềm có hỗ trợ chia ca kèm nhóm 2 người (Couple) hoặc 4 người không?',
        answer: 'Có. Bạn có thể thiết lập ca tập kèm nhóm nhỏ và hệ thống sẽ tự động trừ số buổi của tất cả các học viên tham gia ca đó.'
      },
      {
        question: 'Quy trình tính hoa hồng cho HLV diễn ra như thế nào?',
        answer: 'Hệ thống tự động tính hoa hồng dựa trên số ca dạy thực tế và cấp bậc của từng HLV, xuất bảng lương chi tiết chỉ với 1 cú nhấp chuột.'
      }
    ],
    vi: {
      slug: 'pt-studio-software',
      name: 'Studio PT & Kèm nhóm nhỏ',
      category: 'Huấn luyện cá nhân',
      tagline: 'Phần mềm quản lý chuyên biệt cho PT Studio & Semi-Private Gyms',
      headline: 'Nâng tầm giá trị huấn luyện, tối ưu từng giờ dạy của Huấn luyện viên',
      description: 'Giải pháp vận hành bài bản cho phòng tập huấn luyện cá nhân và nhóm nhỏ 2-4 người: học viên tự đặt lịch theo khung giờ rảnh của HLV, quản lý số buổi trong gói thẻ minh bạch và tự động tính hoa hồng chính xác.',
      heroBadge: 'Chuyên biệt cho Studio PT & Semi-Private',
      stats: {
        growth: '+160%',
        growthLabel: 'Tăng trưởng doanh thu gói kèm cá nhân',
        retention: '96%',
        retentionLabel: 'Tỷ lệ học viên tái ký hợp đồng PT',
        timeSaved: '20 giờ',
        timeSavedLabel: 'Tiết kiệm thời gian đối soát lịch dạy/tuần'
      },
      valueCards: [
        {
          title: 'Học viên tự đặt lịch với HLV',
          description: 'Học viên chủ động xem lịch rảnh của huấn luyện viên và đặt giờ tập phù hợp trên ứng dụng, không cần nhắn tin qua lại.',
          highlight: 'Đặt lịch PT chủ động',
          tag: 'Tiện lợi tối đa'
        },
        {
          title: 'Lớp kèm nhóm nhỏ 2-4 người',
          description: 'Mô hình kèm nhóm nhỏ tiết kiệm chi phí cho học viên nhưng gia tăng thu nhập trên mỗi giờ cho phòng tập và HLV.',
          highlight: 'Tối ưu mô hình nhóm nhỏ',
          tag: 'Tối đa hóa doanh thu'
        },
        {
          title: 'Theo dõi số buổi còn lại minh bạch',
          description: 'Cả học viên và HLV đều theo dõi được số buổi đã tập, số buổi còn lại và hạn dùng của gói thẻ ngay trên điện thoại.',
          highlight: 'Minh bạch số buổi',
          tag: 'Tin tưởng gắn kết'
        },
        {
          title: 'Nhắc tái ký gói khi còn 3 buổi',
          description: 'Hệ thống tự động nhắc nhở học viên và HLV khi gói tập sắp hết, giúp quá trình tái ký diễn ra tự nhiên và kịp thời.',
          highlight: 'Nhắc tái ký tự động',
          tag: 'Duy trì học viên'
        },
        {
          title: 'Bảng tính hoa hồng HLV tự động',
          description: 'Ghi nhận tức thì ca dạy khi học viên được điểm danh, tổng hợp bảng lương và hoa hồng chuẩn xác vào cuối tháng.',
          highlight: 'Hoa hồng tự động',
          tag: 'Minh bạch thu nhập'
        }
      ],
      featuresList: [
        {
          title: 'Thời khóa biểu HLV trực quan',
          description: 'Xem toàn cảnh lịch dạy của tất cả các HLV trong studio theo ngày và tuần trên một màn hình.',
          iconName: 'CalendarCheck'
        },
        {
          title: 'Hồ sơ tập luyện cá nhân',
          description: 'Ghi chú mức tạ, bài tập và giáo án riêng biệt cho từng buổi tập của học viên.',
          iconName: 'Desktop'
        },
        {
          title: 'Điểm danh trừ buổi tức thì',
          description: 'HLV xác nhận hoàn thành ca tập trên điện thoại, hệ thống tự động trừ buổi và gửi thông báo cho học viên.',
          iconName: 'UserCheck'
        },
        {
          title: 'Thanh toán gói PT qua VietQR',
          description: 'Tạo mã thanh toán VietQR động cho các gói 12, 24 hoặc 36 buổi kèm riêng với đối soát tự động.',
          iconName: 'QrCode'
        },
        {
          title: 'Bán lẻ thực phẩm bổ sung',
          description: 'Quản lý bán đạm whey, vitamin và phụ kiện hỗ trợ tập luyện tại quầy tiếp đón.',
          iconName: 'CreditCard'
        },
        {
          title: 'Báo cáo hiệu suất HLV',
          description: 'Đánh giá tỷ lệ hoàn thành ca dạy, doanh số bán gói mới và tỷ lệ tái ký của từng huấn luyện viên.',
          iconName: 'ChartLineUp'
        }
      ],
      testimonial: {
        quote: 'Trước đây chúng tôi thường xuyên xảy ra tranh cãi về số buổi tập còn lại giữa học viên và HLV. Với STUVIN, mọi ca tập đều được xác nhận minh bạch trên ứng dụng, việc tái ký gói thẻ đạt tới 96%.',
        author: 'Nguyễn Hoàng Long',
        role: 'Sáng lập & Huấn luyện viên trưởng',
        studioName: 'MAD Movement & Strength',
        location: 'Hoàn Kiếm, Hà Nội'
      },
      faqs: [
        {
          question: 'HLV có thể tự cập nhật lịch rảnh của mình trên ứng dụng không?',
          answer: 'Có. Huấn luyện viên có thể chủ động mở các khung giờ rảnh hoặc khóa lịch bận đột xuất ngay trên ứng dụng di động.'
        },
        {
          question: 'Làm thế nào để tránh tình trạng học viên và HLV nhớ nhầm số buổi?',
          answer: 'Mỗi ca tập sau khi hoàn thành đều được gửi thông báo xác nhận đến điện thoại của học viên, hiển thị rõ số buổi còn lại và ngày hết hạn.'
        },
        {
          question: 'Phần mềm có hỗ trợ chia ca kèm nhóm 2 người (Couple) hoặc 4 người không?',
          answer: 'Có. Bạn có thể thiết lập ca tập kèm nhóm nhỏ và hệ thống sẽ tự động trừ số buổi của tất cả các học viên tham gia ca đó.'
        },
        {
          question: 'Quy trình tính hoa hồng cho HLV diễn ra như thế nào?',
          answer: 'Hệ thống tự động tính hoa hồng dựa trên số ca dạy thực tế và cấp bậc của từng HLV, xuất bảng lương chi tiết chỉ với 1 cú nhấp chuột.'
        }
      ]
    },
    en: {
      slug: 'pt-studio-software',
      name: 'PT & Semi-Private Studios',
      category: 'Personal Training & Small Group',
      tagline: 'Purpose-Built Software for Personal Training & Semi-Private Studios',
      headline: 'Elevate Coaching Value & Maximize Every Trainer Billable Hour',
      description: 'The premier operating platform for personal training studios and semi-private gyms (2-4 athletes): client self-scheduling according to coach availability, transparent session balance tracking, and automated commission payouts.',
      heroBadge: 'Built for PT & Semi-Private Studios',
      stats: {
        growth: '+160%',
        growthLabel: 'Private coaching package revenue growth',
        retention: '96%',
        retentionLabel: 'Client package renewal rate',
        timeSaved: '20 hrs',
        timeSavedLabel: 'Session reconciliation hours saved weekly'
      },
      valueCards: [
        {
          title: 'Client Self-Scheduling with Coaches',
          description: 'Clients view live coach availability and reserve training slots directly in-app, eliminating back-and-forth messaging.',
          highlight: 'Client Self-Booking',
          tag: 'Client Autonomy'
        },
        {
          title: 'Semi-Private Sessions (2-4 Athletes)',
          description: 'Deliver affordable premium coaching to small cohorts while maximizing revenue per coach hour.',
          highlight: 'Semi-Private Efficiency',
          tag: 'High-Margin Scale'
        },
        {
          title: 'Transparent Remaining Pass Balances',
          description: 'Both client and trainer track completed sessions, remaining pack credits, and expiration dates in real time.',
          highlight: 'Transparent Balances',
          tag: 'Trust & Integrity'
        },
        {
          title: 'Automated 3-Session Renewal Triggers',
          description: 'System prompts automated renewal offers when clients reach their final 3 sessions, preventing training lapses.',
          highlight: 'Smart Renewal Alerts',
          tag: 'Retention Automation'
        },
        {
          title: 'Automated Trainer Payroll Splits',
          description: 'Sessions automatically register upon completion, feeding clean payroll and commission sheets at month end.',
          highlight: 'Automated Payroll Splits',
          tag: 'Operational Ease'
        }
      ],
      featuresList: [
        {
          title: 'Master Trainer Availability Matrix',
          description: 'View and coordinate all trainer schedules and room resources across the studio in one clean calendar.',
          iconName: 'CalendarCheck'
        },
        {
          title: 'Individualized Workout Logs',
          description: 'Store exercise progressions, working weights, and custom workout plans for every client session.',
          iconName: 'Desktop'
        },
        {
          title: 'Instant Session Check-in',
          description: 'Coaches confirm session completion from their phone; balance updates and notifications send instantly.',
          iconName: 'UserCheck'
        },
        {
          title: 'Instant VietQR Package Checkout',
          description: 'Generate dynamic QR codes for 12, 24, or 36-session packages with instant bank reconciliation.',
          iconName: 'QrCode'
        },
        {
          title: 'Supplements & Performance Retail',
          description: 'Sell whey protein, recovery BCAAs, and training accessories right from the front-desk POS.',
          iconName: 'CreditCard'
        },
        {
          title: 'Coach Performance Analytics',
          description: 'Evaluate coach utilization rates, monthly billable hours, and client renewal percentages.',
          iconName: 'ChartLineUp'
        }
      ],
      testimonial: {
        quote: 'We used to have frequent disputes over remaining sessions between clients and coaches. With STUVIN, every session is confirmed transparently and package renewal climbed to 96%.',
        author: 'Nguyen Hoang Long',
        role: 'Founder & Head Coach',
        studioName: 'MAD Movement & Strength',
        location: 'Hoan Kiem, Hanoi'
      },
      faqs: [
        {
          question: 'Can trainers manage their own working hours?',
          answer: 'Yes. Trainers can set recurring availability windows or block off personal time directly from the mobile app.'
        },
        {
          question: 'How does the platform eliminate session count confusion?',
          answer: 'Upon session completion, clients receive immediate app notifications displaying their updated remaining pack balance.'
        },
        {
          question: 'Does the system support semi-private (2-4 client) sessions?',
          answer: 'Yes. You can schedule 2-on-1 or 4-on-1 sessions; the system deducts credits from each participating client simultaneously.'
        },
        {
          question: 'How does trainer payroll calculate?',
          answer: 'Payroll computes based on completed sessions, individual trainer seniority tiers, and sales bonuses with 1-click export.'
        }
      ]
    }
  },
  'multilocations-franchises': {
    slug: 'multilocations-franchises',
    name: 'Chuỗi Studio & Nhượng quyền',
    category: 'Vận hành chuỗi & Nhượng quyền',
    tagline: 'Hệ thống quản trị tập trung cho Chuỗi Studio & Nhượng quyền',
    headline: 'Quản trị hợp nhất đa cơ sở, mở rộng quy mô nhượng quyền thần tốc',
    description: 'Nền tảng quản trị trung tâm dành cho các chuỗi studio từ 3 đến 50+ cơ sở: thẻ tập liên cơ sở toàn hệ thống, báo cáo tài chính hợp nhất thời gian thực, phân quyền chi nhánh chặt chẽ và tự động tính phí nhượng quyền.',
    heroBadge: 'Chuyên biệt cho Chuỗi Studio & Hệ thống Nhượng quyền',
    stats: {
      growth: '+185%',
      growthLabel: 'Tăng trưởng doanh thu toàn hệ thống',
      retention: '97%',
      retentionLabel: 'Tỷ lệ duy trì hội viên liên chi nhánh',
      timeSaved: '40+ giờ',
      timeSavedLabel: 'Tiết kiệm thời gian kế toán và đối soát mỗi tháng'
    },
    valueCards: [
      {
        title: 'Bảng điều khiển trung tâm đa chi nhánh',
        description: 'Theo dõi doanh thu, số lượng học viên mới và tỷ lệ lấp đầy phòng tập của toàn bộ hệ thống trên một màn hình duy nhất.',
        highlight: 'Bảng điều khiển trung tâm',
        tag: 'Quản trị cấp cao'
      },
      {
        title: 'Thẻ tập dùng chung toàn hệ thống',
        description: 'Hội viên có thể tự do đặt lịch và tập luyện tại bất kỳ chi nhánh nào giữa Hà Nội, Đà Nẵng và TP.HCM chỉ với 1 tài khoản.',
        highlight: 'Thẻ tập toàn hệ thống',
        tag: 'Gia tăng giá trị thẻ'
      },
      {
        title: 'Phân quyền chi nhánh & bảo mật dữ liệu',
        description: 'Quản lý cơ sở chỉ xem được số liệu của chi nhánh mình, trong khi Ban Giám đốc nắm trọn bức tranh tài chính toàn chuỗi.',
        highlight: 'Phân quyền bảo mật cao',
        tag: 'Bảo mật thông tin'
      },
      {
        title: 'Tự động tính phí nhượng quyền hàng tháng',
        description: 'Tự động tính toán tỷ lệ % doanh thu hoặc phí bản quyền cố định của từng cơ sở nhượng quyền theo chu kỳ tháng.',
        highlight: 'Phí nhượng quyền tự động',
        tag: 'Minh bạch tài chính'
      },
      {
        title: 'Đồng bộ danh mục dịch vụ & bảng giá chuẩn',
        description: 'Cập nhật bảng giá, chính sách khuyến mãi và quy chuẩn dịch vụ mới trên toàn hệ thống chỉ với một lần thao tác.',
        highlight: 'Đồng bộ hóa 1 chạm',
        tag: 'Chuẩn hóa thương hiệu'
      }
    ],
    featuresList: [
      {
        title: 'Báo cáo hợp nhất thời gian thực',
        description: 'So sánh hiệu quả kinh doanh giữa các cơ sở, xác định nhanh chóng các chi nhánh có tỷ lệ lấp đầy cao nhất.',
        iconName: 'ChartLineUp'
      },
      {
        title: 'Thẻ tập liên cơ sở toàn hệ thống',
        description: 'Cho phép hội viên quét mã QR điểm danh tại bất kỳ chi nhánh nào thuộc chuỗi phòng tập.',
        iconName: 'UserCheck'
      },
      {
        title: 'Quản lý danh mục dịch vụ tập trung',
        description: 'Quản lý tập trung các gói thẻ tập, sản phẩm bán lẻ và quy chuẩn vận hành từ trụ sở chính.',
        iconName: 'Desktop'
      },
      {
        title: 'Tài khoản thanh toán riêng từng cơ sở',
        description: 'Tiền học phí của cơ sở nào sẽ được chuyển thẳng vào tài khoản ngân hàng VietQR của cơ sở đó.',
        iconName: 'QrCode'
      },
      {
        title: 'Quản lý kho hàng đa chi nhánh',
        description: 'Theo dõi lượng tồn kho sản phẩm bán lẻ và điều chuyển hàng hóa giữa các cơ sở một cách dễ dàng.',
        iconName: 'CreditCard'
      },
      {
        title: 'Bảng lương & thù lao HLV toàn chuỗi',
        description: 'Tính toán chính xác thù lao cho các HLV dạy luân phiên giữa nhiều cơ sở khác nhau trong cùng một hệ thống.',
        iconName: 'Calculator'
      }
    ],
    testimonial: {
      quote: 'Trước đây chúng tôi mất cả tuần để tổng hợp số liệu doanh thu từ 10 cơ sở. Với STUVIN, mọi báo cáo từ thẻ liên chi nhánh, hoa hồng HLV cho đến phí nhượng quyền đều được tính toán chuẩn xác theo thời gian thực.',
      author: 'Trịnh Bảo Long',
      role: 'Tổng Giám đốc & Nhà sáng lập',
      studioName: 'Zenith Wellness Chain',
      location: 'Hà Nội & TP. Hồ Chí Minh'
    },
    faqs: [
      {
        question: 'Thẻ tập liên cơ sở (All-Access Pass) được hệ thống hạch toán doanh thu thế nào?',
        answer: 'Hệ thống có cơ chế phân bổ doanh thu thông minh giữa cơ sở bán thẻ và cơ sở mà học viên thực tế đến tập luyện.'
      },
      {
        question: 'Mỗi cơ sở nhượng quyền có thể dùng tài khoản ngân hàng VietQR riêng không?',
        answer: 'Có. Mỗi chi nhánh có thể cấu hình tài khoản ngân hàng độc lập để tiền thanh toán của học viên chuyển trực tiếp về cơ sở đó.'
      },
      {
        question: 'Ban Giám đốc có thể xem báo cáo so sánh giữa các chi nhánh không?',
        answer: 'Có. Bảng điều khiển trung tâm cung cấp biểu đồ so sánh doanh thu, công suất phòng tập và tỷ lệ giữ chân giữa tất cả các cơ sở.'
      },
      {
        question: 'Hệ thống có tự động tính phí nhượng quyền định kỳ không?',
        answer: 'Có. Bạn có thể cài đặt tỷ lệ % doanh thu hoặc mức phí cố định, hệ thống sẽ tự động xuất báo cáo đối soát nhượng quyền mỗi tháng.'
      }
    ],
    vi: {
      slug: 'multilocations-franchises',
      name: 'Chuỗi Studio & Nhượng quyền',
      category: 'Vận hành chuỗi & Nhượng quyền',
      tagline: 'Hệ thống quản trị tập trung cho Chuỗi Studio & Nhượng quyền',
      headline: 'Quản trị hợp nhất đa cơ sở, mở rộng quy mô nhượng quyền thần tốc',
      description: 'Nền tảng quản trị trung tâm dành cho các chuỗi studio từ 3 đến 50+ cơ sở: thẻ tập liên cơ sở toàn hệ thống, báo cáo tài chính hợp nhất thời gian thực, phân quyền chi nhánh chặt chẽ và tự động tính phí nhượng quyền.',
      heroBadge: 'Chuyên biệt cho Chuỗi Studio & Hệ thống Nhượng quyền',
      stats: {
        growth: '+185%',
        growthLabel: 'Tăng trưởng doanh thu toàn hệ thống',
        retention: '97%',
        retentionLabel: 'Tỷ lệ duy trì hội viên liên chi nhánh',
        timeSaved: '40+ giờ',
        timeSavedLabel: 'Tiết kiệm thời gian kế toán và đối soát mỗi tháng'
      },
      valueCards: [
        {
          title: 'Bảng điều khiển trung tâm đa chi nhánh',
          description: 'Theo dõi doanh thu, số lượng học viên mới và tỷ lệ lấp đầy phòng tập của toàn bộ hệ thống trên một màn hình duy nhất.',
          highlight: 'Bảng điều khiển trung tâm',
          tag: 'Quản trị cấp cao'
        },
        {
          title: 'Thẻ tập dùng chung toàn hệ thống',
          description: 'Hội viên có thể tự do đặt lịch và tập luyện tại bất kỳ chi nhánh nào giữa Hà Nội, Đà Nẵng và TP.HCM chỉ với 1 tài khoản.',
          highlight: 'Thẻ tập toàn hệ thống',
          tag: 'Gia tăng giá trị thẻ'
        },
        {
          title: 'Phân quyền chi nhánh & bảo mật dữ liệu',
          description: 'Quản lý cơ sở chỉ xem được số liệu của chi nhánh mình, trong khi Ban Giám đốc nắm trọn bức tranh tài chính toàn chuỗi.',
          highlight: 'Phân quyền bảo mật cao',
          tag: 'Bảo mật thông tin'
        },
        {
          title: 'Tự động tính phí nhượng quyền hàng tháng',
          description: 'Tự động tính toán tỷ lệ % doanh thu hoặc phí bản quyền cố định của từng cơ sở nhượng quyền theo chu kỳ tháng.',
          highlight: 'Phí nhượng quyền tự động',
          tag: 'Minh bạch tài chính'
        },
        {
          title: 'Đồng bộ danh mục dịch vụ & bảng giá chuẩn',
          description: 'Cập nhật bảng giá, chính sách khuyến mãi và quy chuẩn dịch vụ mới trên toàn hệ thống chỉ với một lần thao tác.',
          highlight: 'Đồng bộ hóa 1 chạm',
          tag: 'Chuẩn hóa thương hiệu'
        }
      ],
      featuresList: [
        {
          title: 'Báo cáo hợp nhất thời gian thực',
          description: 'So sánh hiệu quả kinh doanh giữa các cơ sở, xác định nhanh chóng các chi nhánh có tỷ lệ lấp đầy cao nhất.',
          iconName: 'ChartLineUp'
        },
        {
          title: 'Thẻ tập liên cơ sở toàn hệ thống',
          description: 'Cho phép hội viên quét mã QR điểm danh tại bất kỳ chi nhánh nào thuộc chuỗi phòng tập.',
          iconName: 'UserCheck'
        },
        {
          title: 'Quản lý danh mục dịch vụ tập trung',
          description: 'Quản lý tập trung các gói thẻ tập, sản phẩm bán lẻ và quy chuẩn vận hành từ trụ sở chính.',
          iconName: 'Desktop'
        },
        {
          title: 'Tài khoản thanh toán riêng từng cơ sở',
          description: 'Tiền học phí của cơ sở nào sẽ được chuyển thẳng vào tài khoản ngân hàng VietQR của cơ sở đó.',
          iconName: 'QrCode'
        },
        {
          title: 'Quản lý kho hàng đa chi nhánh',
          description: 'Theo dõi lượng tồn kho sản phẩm bán lẻ và điều chuyển hàng hóa giữa các cơ sở một cách dễ dàng.',
          iconName: 'CreditCard'
        },
        {
          title: 'Bảng lương & thù lao HLV toàn chuỗi',
          description: 'Tính toán chính xác thù lao cho các HLV dạy luân phiên giữa nhiều cơ sở khác nhau trong cùng một hệ thống.',
          iconName: 'Calculator'
        }
      ],
      testimonial: {
        quote: 'Trước đây chúng tôi mất cả tuần để tổng hợp số liệu doanh thu từ 10 cơ sở. Với STUVIN, mọi báo cáo từ thẻ liên chi nhánh, hoa hồng HLV cho đến phí nhượng quyền đều được tính toán chuẩn xác theo thời gian thực.',
        author: 'Trịnh Bảo Long',
        role: 'Tổng Giám đốc & Nhà sáng lập',
        studioName: 'Zenith Wellness Chain',
        location: 'Hà Nội & TP. Hồ Chí Minh'
      },
      faqs: [
        {
          question: 'Thẻ tập liên cơ sở (All-Access Pass) được hệ thống hạch toán doanh thu thế nào?',
          answer: 'Hệ thống có cơ chế phân bổ doanh thu thông minh giữa cơ sở bán thẻ và cơ sở mà học viên thực tế đến tập luyện.'
        },
        {
          question: 'Mỗi cơ sở nhượng quyền có thể dùng tài khoản ngân hàng VietQR riêng không?',
          answer: 'Có. Mỗi chi nhánh có thể cấu hình tài khoản ngân hàng độc lập để tiền thanh toán của học viên chuyển trực tiếp về cơ sở đó.'
        },
        {
          question: 'Ban Giám đốc có thể xem báo cáo so sánh giữa các chi nhánh không?',
          answer: 'Có. Bảng điều khiển trung tâm cung cấp biểu đồ so sánh doanh thu, công suất phòng tập và tỷ lệ giữ chân giữa tất cả các cơ sở.'
        },
        {
          question: 'Hệ thống có tự động tính phí nhượng quyền định kỳ không?',
          answer: 'Có. Bạn có thể cài đặt tỷ lệ % doanh thu hoặc mức phí cố định, hệ thống sẽ tự động xuất báo cáo đối soát nhượng quyền mỗi tháng.'
        }
      ]
    },
    en: {
      slug: 'multilocations-franchises',
      name: 'Multi-Location & Franchise Chains',
      category: 'Enterprise & Franchise Operations',
      tagline: 'Centralized Operating System for Multi-Location Studios & Franchises',
      headline: 'Unify Multi-Studio Operations & Scale Franchise Growth Confidently',
      description: 'The enterprise management engine for studio networks with 3 to 50+ locations: cross-location All-Access passes, consolidated real-time financial reporting, strict location permissions, and automated franchise royalty splits.',
      heroBadge: 'Built for Studio Chains & Franchise Networks',
      stats: {
        growth: '+185%',
        growthLabel: 'Consolidated network revenue growth',
        retention: '97%',
        retentionLabel: 'Cross-location member retention rate',
        timeSaved: '40+ hrs',
        timeSavedLabel: 'Accounting reconciliation hours saved monthly'
      },
      valueCards: [
        {
          title: 'Centralized Multi-Unit Dashboard',
          description: 'Monitor network-wide revenues, member growth, and studio utilization across all branches from one master screen.',
          highlight: 'HQ Master Dashboard',
          tag: 'Executive Control'
        },
        {
          title: 'Cross-Location All-Access Passes',
          description: 'Allow members to book and practice seamlessly across any branch in Hanoi, Da Nang, and Ho Chi Minh City with a single pass.',
          highlight: 'All-Access Passes',
          tag: 'Maximized Member Value'
        },
        {
          title: 'Granular Role-Based Permissions',
          description: 'Branch managers see only their location data, while HQ leadership retains a consolidated financial view.',
          highlight: 'Enterprise Security',
          tag: 'Data Privacy'
        },
        {
          title: 'Automated Franchise Royalty Audits',
          description: 'Automatically calculate monthly revenue splits and franchise royalties based on verified gross turnover.',
          highlight: 'Royalty Calculations',
          tag: 'Financial Transparency'
        },
        {
          title: '1-Click Master Catalog Sync',
          description: 'Push new pricing tiers, seasonal promotional campaigns, and service standards across all locations in one click.',
          highlight: '1-Click Network Sync',
          tag: 'Brand Consistency'
        }
      ],
      featuresList: [
        {
          title: 'Real-Time Consolidated Reports',
          description: 'Benchmark performance across studio branches to identify top revenue generators and underperforming hours.',
          iconName: 'ChartLineUp'
        },
        {
          title: 'Network-Wide QR Check-in',
          description: 'Enable members to scan in with their dynamic mobile QR at any studio location across the country.',
          iconName: 'UserCheck'
        },
        {
          title: 'Centralized Service Catalog',
          description: 'Govern membership packages, retail goods, and brand SOPs centrally from headquarters.',
          iconName: 'Desktop'
        },
        {
          title: 'Independent Location Bank Routing',
          description: 'Route VietQR payments directly into individual franchise bank accounts with zero manual sorting.',
          iconName: 'QrCode'
        },
        {
          title: 'Multi-Branch Inventory Transfers',
          description: 'Track retail apparel and equipment inventory across branches with seamless stock transfers.',
          iconName: 'CreditCard'
        },
        {
          title: 'Cross-Location Instructor Payroll',
          description: 'Accurately reconcile instructor pay when teachers rotate across multiple studio branches.',
          iconName: 'Calculator'
        }
      ],
      testimonial: {
        quote: 'We used to spend over a week reconciling revenue figures across 10 locations. With STUVIN, all reports from cross-location passes, coach payroll to franchise royalties update accurately in real time.',
        author: 'Trinh Bao Long',
        role: 'CEO & Founder',
        studioName: 'Zenith Wellness Chain',
        location: 'Hanoi & Ho Chi Minh City'
      },
      faqs: [
        {
          question: 'How does revenue split work for All-Access passes?',
          answer: 'STUVIN provides automated inter-branch revenue allocation formulas based on where passes are purchased versus redeemed.'
        },
        {
          question: 'Can each franchise branch use its own bank account for payments?',
          answer: 'Yes. Each branch configures its dedicated bank account so member payments route directly to that specific legal entity.'
        },
        {
          question: 'Can HQ compare financial metrics across branches?',
          answer: 'Yes. The HQ dashboard offers side-by-side comparative charts for revenue, class fill rates, and customer retention.'
        },
        {
          question: 'Does the system automate recurring franchise royalties?',
          answer: 'Yes. Configure percentage splits or flat monthly dues; the system exports certified royalty reconciliation statements monthly.'
        }
      ]
    }
  }
};

export const FEATURE_MODULES: Record<string, FeatureDetail> = {
  'class-scheduling-booking': {
    slug: 'class-scheduling-booking',
    title: 'Xếp Lịch Học & Đặt Chỗ Thông Minh',
    subtitle: 'Tối ưu thao tác, tối đa công suất đặt chỗ',
    tagline: 'Hệ thống xếp lịch trực quan, đặt chỗ 1 chạm và tối ưu công suất lớp học',
    description: 'Tối ưu hóa toàn bộ quy trình đặt lịch: Xếp ca học định kỳ, quản lý danh sách chờ tự động lấp đầy chỗ trống, đặt lịch cá nhân 1:1 và đồng bộ theo thời gian thực trên mọi thiết bị.',
    category: 'Vận hành cốt lõi',
    heroBadge: 'Lịch học & Đặt chỗ thông minh',
    keyStats: [
      {
        value: '3 chạm',
        label: 'Tốc độ học viên đặt chỗ trên ứng dụng'
      },
      {
        value: '+45%',
        label: 'Tỷ lệ lấp đầy phòng tập trung bình'
      },
      {
        value: '0',
        label: 'Lớp học bị trùng phòng hay nhầm giảng viên'
      }
    ],
    deepDives: [
      {
        title: 'Thời khóa biểu động đa chế độ xem',
        description: 'Theo dõi toàn cảnh lịch học của studio theo ngày, tuần, phòng tập hoặc từng giảng viên cụ thể với thao tác kéo thả mượt mà.',
        bullets: [
          'Tùy biến lịch theo phòng tập, bộ môn và cấp độ học viên',
          'Sao chép lịch tuần chỉ với 1 cú nhấp chuột',
          'Khóa ca học hoặc đổi phòng tức thì khi có sự kiện đặc biệt'
        ],
        metric: 'Tiết kiệm 85% thời gian tạo lịch mỗi tuần'
      },
      {
        title: 'Hàng chờ thông minh tự động lấp chỗ',
        description: 'Khi lớp học đạt giới hạn sức chứa, học viên tự động được đưa vào danh sách chờ. Khi có người hủy lớp, người kế tiếp lập tức nhận được thông báo đôn vào lớp chính thức.',
        bullets: [
          'Tự động kích hoạt không cần nhân viên tiếp đón can thiệp',
          'Gửi thông báo đẩy qua ứng dụng và tin nhắn xác nhận tức thì',
          'Quy định thời gian xác nhận trước khi chuyển cơ hội cho người tiếp theo'
        ],
        metric: 'Giảm 95% tỷ lệ ghế trống trong giờ cao điểm'
      },
      {
        title: 'Đặt lịch kèm riêng 1:1 linh hoạt',
        description: 'Cho phép học viên tự chọn khung giờ rảnh của giảng viên yêu thích, hệ thống tự động kiểm tra điều kiện gói tập và xác nhận lịch hẹn.',
        bullets: [
          'Giảng viên chủ động cập nhật khung giờ rảnh trên ứng dụng',
          'Tự động đồng bộ với Google Calendar cá nhân',
          'Nhắc lịch tập trước 2 giờ giúp giảm thiểu tình trạng quên buổi'
        ],
        metric: 'Tăng 2.5 lần số buổi kèm riêng được đặt mỗi tháng'
      }
    ],
    benefits: [
      {
        title: 'Tăng tỷ lệ lấp đầy phòng tập',
        description: 'Tối ưu từng vị trí trong phòng học nhờ cơ chế hàng chờ tự động và thông báo thời gian thực.'
      },
      {
        title: 'Giải phóng nhân viên quầy tiếp đón',
        description: 'Chấm dứt việc trả lời tin nhắn đặt lịch thủ công, học viên tự thao tác 24/7 trên ứng dụng riêng của studio.'
      },
      {
        title: 'Trải nghiệm học viên liền mạch',
        description: 'Giao diện đặt lịch hiện đại, nhanh chóng và rõ ràng giúp học viên yêu thích việc đến lớp tập hơn.'
      }
    ],
    faqs: [
      {
        question: 'Học viên có thể đặt lịch trước bao nhiêu ngày?',
        answer: 'Bạn có thể tự do thiết lập thời gian mở cổng đặt lịch (ví dụ: mở lịch tuần mới vào 12h trưa thứ Hai hàng tuần hoặc cho phép đặt trước 7 ngày).'
      },
      {
        question: 'Chính sách hủy lớp muộn hoạt động như thế nào?',
        answer: 'Hệ thống cho phép bạn quy định khung giờ hủy lớp không bị trừ buổi (ví dụ: trước giờ học 2 tiếng). Nếu học viên hủy sát giờ, lượt tập sẽ tự động bị trừ theo quy định.'
      },
      {
        question: 'Hàng chờ thông minh có tự động đôn học viên vào lớp không?',
        answer: 'Có. Ngay khi có người hủy ca học, hệ thống lập tức gửi thông báo cho người đầu tiên trong danh sách chờ và tự động thêm vào danh sách lớp chính thức.'
      }
    ],
    images: {
      hero: '/images/class-scheduling-booking-1.jpg',
      bento: '/images/class-scheduling-booking-2.jpg',
      testimonial: '/images/class-scheduling-booking-3.jpg',
    },
    vi: {
      slug: 'class-scheduling-booking',
      title: 'Xếp Lịch Học & Đặt Chỗ Thông Minh',
      subtitle: 'Tối ưu thao tác, tối đa công suất đặt chỗ',
      tagline: 'Hệ thống xếp lịch trực quan, đặt chỗ 1 chạm và tối ưu công suất lớp học',
      description: 'Tối ưu hóa toàn bộ quy trình đặt lịch: Xếp ca học định kỳ, quản lý danh sách chờ tự động lấp đầy chỗ trống, đặt lịch cá nhân 1:1 và đồng bộ theo thời gian thực trên mọi thiết bị.',
      category: 'Vận hành cốt lõi',
      heroBadge: 'Lịch học & Đặt chỗ thông minh',
      keyStats: [
        {
          value: '3 chạm',
          label: 'Tốc độ học viên đặt chỗ trên ứng dụng'
        },
        {
          value: '+45%',
          label: 'Tỷ lệ lấp đầy phòng tập trung bình'
        },
        {
          value: '0',
          label: 'Lớp học bị trùng phòng hay nhầm giảng viên'
        }
      ],
      deepDives: [
        {
          title: 'Thời khóa biểu động đa chế độ xem',
          description: 'Theo dõi toàn cảnh lịch học của studio theo ngày, tuần, phòng tập hoặc từng giảng viên cụ thể với thao tác kéo thả mượt mà.',
          bullets: [
            'Tùy biến lịch theo phòng tập, bộ môn và cấp độ học viên',
            'Sao chép lịch tuần chỉ với 1 cú nhấp chuột',
            'Khóa ca học hoặc đổi phòng tức thì khi có sự kiện đặc biệt'
          ],
          metric: 'Tiết kiệm 85% thời gian tạo lịch mỗi tuần'
        },
        {
          title: 'Hàng chờ thông minh tự động lấp chỗ',
          description: 'Khi lớp học đạt giới hạn sức chứa, học viên tự động được đưa vào danh sách chờ. Khi có người hủy lớp, người kế tiếp lập tức nhận được thông báo đôn vào lớp chính thức.',
          bullets: [
            'Tự động kích hoạt không cần nhân viên tiếp đón can thiệp',
            'Gửi thông báo đẩy qua ứng dụng và tin nhắn xác nhận tức thì',
            'Quy định thời gian xác nhận trước khi chuyển cơ hội cho người tiếp theo'
          ],
          metric: 'Giảm 95% tỷ lệ ghế trống trong giờ cao điểm'
        },
        {
          title: 'Đặt lịch kèm riêng 1:1 linh hoạt',
          description: 'Cho phép học viên tự chọn khung giờ rảnh của giảng viên yêu thích, hệ thống tự động kiểm tra điều kiện gói tập và xác nhận lịch hẹn.',
          bullets: [
            'Giảng viên chủ động cập nhật khung giờ rảnh trên ứng dụng',
            'Tự động đồng bộ với Google Calendar cá nhân',
            'Nhắc lịch tập trước 2 giờ giúp giảm thiểu tình trạng quên buổi'
          ],
          metric: 'Tăng 2.5 lần số buổi kèm riêng được đặt mỗi tháng'
        }
      ],
      benefits: [
        {
          title: 'Tăng tỷ lệ lấp đầy phòng tập',
          description: 'Tối ưu từng vị trí trong phòng học nhờ cơ chế hàng chờ tự động và thông báo thời gian thực.'
        },
        {
          title: 'Giải phóng nhân viên quầy tiếp đón',
          description: 'Chấm dứt việc trả lời tin nhắn đặt lịch thủ công, học viên tự thao tác 24/7 trên ứng dụng riêng của studio.'
        },
        {
          title: 'Trải nghiệm học viên liền mạch',
          description: 'Giao diện đặt lịch hiện đại, nhanh chóng và rõ ràng giúp học viên yêu thích việc đến lớp tập hơn.'
        }
      ],
      faqs: [
        {
          question: 'Học viên có thể đặt lịch trước bao nhiêu ngày?',
          answer: 'Bạn có thể tự do thiết lập thời gian mở cổng đặt lịch (ví dụ: mở lịch tuần mới vào 12h trưa thứ Hai hàng tuần hoặc cho phép đặt trước 7 ngày).'
        },
        {
          question: 'Chính sách hủy lớp muộn hoạt động như thế nào?',
          answer: 'Hệ thống cho phép bạn quy định khung giờ hủy lớp không bị trừ buổi (ví dụ: trước giờ học 2 tiếng). Nếu học viên hủy sát giờ, lượt tập sẽ tự động bị trừ theo quy định.'
        },
        {
          question: 'Hàng chờ thông minh có tự động đôn học viên vào lớp không?',
          answer: 'Có. Ngay khi có người hủy ca học, hệ thống lập tức gửi thông báo cho người đầu tiên trong danh sách chờ và tự động thêm vào danh sách lớp chính thức.'
        }
      ],
      images: {
        hero: '/images/class-scheduling-booking-1.jpg',
        bento: '/images/class-scheduling-booking-2.jpg',
        testimonial: '/images/class-scheduling-booking-3.jpg',
      },
    },
    en: {
      slug: 'class-scheduling-booking',
      title: 'Smart Class Scheduling & Booking',
      subtitle: 'Fewer clicks, more bookings',
      tagline: 'Intuitive schedule matrix, 1-tap booking, and maximized studio capacity',
      headline: 'Intuitive Timetables & 1-Tap Booking for Every Studio Modality',
      description: 'Streamline every step of studio booking: recurring class timetables, automated waitlist promotions, 1-on-1 private appointments, and real-time synchronization across all devices.',
      category: 'Core Operations',
      heroBadge: 'Smart Scheduling & Booking',
      keyStats: [
        {
          value: '3 taps',
          label: 'Booking speed on the member mobile app'
        },
        {
          value: '+45%',
          label: 'Average studio room capacity utilization'
        },
        {
          value: '0',
          label: 'Double-booked rooms or instructor conflicts'
        }
      ],
      deepDives: [
        {
          title: 'Dynamic Multi-View Studio Timetables',
          description: 'Monitor your studio calendar by day, week, room, or instructor with effortless drag-and-drop scheduling.',
          bullets: [
            'Filter by studio room, discipline, and practitioner experience level',
            'Duplicate weekly timetables with a single click',
            'Lock sessions or swap rooms instantly for special masterclasses'
          ],
          metric: 'Save 85% of weekly schedule creation time'
        },
        {
          title: 'Automated Smart Waitlists',
          description: 'When classes reach maximum capacity, clients join the waitlist. When cancellations occur, the next client in line is promoted automatically.',
          bullets: [
            'Runs automatically with zero front-desk manual intervention',
            'Delivers instant push notifications and email confirmations',
            'Enforces custom claim windows before passing to the next client'
          ],
          metric: 'Reduces empty spots during peak hours by 95%'
        },
        {
          title: 'Seamless 1:1 Private Appointment Booking',
          description: 'Empower clients to book private sessions during instructor open hours with automated credit verification.',
          bullets: [
            'Coaches publish open coaching windows directly from the app',
            'Syncs with Google Calendar to prevent scheduling overlap',
            'Automated 2-hour reminders minimize forgotten sessions'
          ],
          metric: '2.5x increase in monthly private session bookings'
        }
      ],
      benefits: [
        {
          title: 'Maximize Studio Utilization',
          description: 'Fill every mat, bike, and reformer carriage with automated waitlist backfills and live schedule updates.'
        },
        {
          title: 'Liberate Front-Desk Staff',
          description: 'Eliminate manual DM back-and-forth; clients book and reschedule independently 24/7 on your app.'
        },
        {
          title: 'Frictionless Member Journey',
          description: 'Modern, transparent booking workflows encourage members to attend sessions more consistently.'
        }
      ],
      faqs: [
        {
          question: 'How far in advance can members book sessions?',
          answer: 'Configure custom booking windows (e.g. drop weekly schedules every Monday at noon, or allow rolling 7-day bookings).'
        },
        {
          question: 'How do late cancellation policies work?',
          answer: 'Define your cancellation cutoff (e.g. 2 hours before class). Late cancellations automatically forfeit credits according to studio rules.'
        },
        {
          question: 'Does the waitlist promote clients automatically?',
          answer: 'Yes. When an attending member cancels, STUVIN instantly notifies and promotes the first waitlisted member without manual staff effort.'
        }
      ],
      images: {
        hero: '/images/class-scheduling-booking-1.jpg',
        bento: '/images/class-scheduling-booking-2.jpg',
        testimonial: '/images/class-scheduling-booking-3.jpg',
      },
    }
  },
  'attendance-checkin': {
    slug: 'attendance-checkin',
    title: 'Điểm Danh 1-Chạm & Check-in QR',
    subtitle: 'Vào lớp siêu tốc, kiểm soát chính xác',
    tagline: 'Điểm danh một chạm siêu tốc, quét mã QR và máy tính bảng tự phục vụ',
    headline: 'Điểm Danh 1-Chạm Siêu Tốc & Kiểm Soát Vào Lớp Không Sai Sót',
    description: 'Xóa tan cảnh xếp hàng chờ đợi tại quầy tiếp đón: học viên tự quét mã QR check-in trong 2 giây, tự động kiểm tra điều kiện gói tập và ghi nhận sĩ số theo thời gian thực.',
    category: 'Vận hành cốt lõi',
    heroBadge: 'Điểm danh & Kiểm soát',
    keyStats: [
      {
        value: '2 giây',
        label: 'Thời gian điểm danh trung bình mỗi học viên'
      },
      {
        value: '100%',
        label: 'Chính xác số buổi tập được trừ tự động'
      },
      {
        value: '0',
        label: 'Tình trạng ùn tắc tại quầy lễ tân giờ cao điểm'
      }
    ],
    deepDives: [
      {
        title: 'Mã QR động trên ứng dụng di động',
        description: 'Mỗi học viên sở hữu một mã QR cá nhân thay đổi liên tục, ngăn chặn tuyệt đối tình trạng chụp ảnh màn hình gửi cho người khác đi tập hộ.',
        bullets: [
          'Mã QR tự làm mới mỗi 30 giây bảo mật tuyệt đối',
          'Tự động nhận diện lớp học đã đặt trước trong ngày',
          'Hoạt động mượt mà ngay cả khi kết nối mạng chập chờn'
        ],
        metric: 'Chấm dứt 100% tình trạng mượn thẻ tập của nhau'
      },
      {
        title: 'Màn hình tự phục vụ tại cửa',
        description: 'Đặt một máy tính bảng tại lối vào studio để học viên chỉ cần nhập số điện thoại hoặc quét mã để tự điểm danh mà không cần nhân viên hỗ trợ.',
        bullets: [
          'Giao diện thân thiện hiển thị tên và lời chào mừng học viên',
          'Hiển thị số buổi tập còn lại và thời hạn gói thẻ',
          'Cảnh báo ngay trên màn hình nếu thẻ tập đã hết hạn'
        ],
        metric: 'Giảm 90% áp lực cho nhân viên quầy tiếp đón'
      }
    ],
    benefits: [
      {
        title: 'Vận hành chuyên nghiệp',
        description: 'Tạo ấn tượng công nghệ hiện đại và chuyên nghiệp ngay từ khoảnh khắc học viên bước vào studio.'
      },
      {
        title: 'Bảo vệ quyền lợi doanh thu',
        description: 'Kiểm soát chặt chẽ từng buổi tập, không bao giờ để sót trường hợp tập quá số buổi cho phép.'
      },
      {
        title: 'Dữ liệu chuyên cần chuẩn xác',
        description: 'Nắm bắt chính xác tỷ lệ đi tập đều đặn để kịp thời quan tâm những học viên có dấu hiệu nghỉ tập lâu ngày.'
      }
    ],
    faqs: [
      {
        question: 'Nếu học viên quên điện thoại thì điểm danh thế nào?',
        answer: 'Nhân viên tiếp đón có thể mở danh sách lớp trên máy tính hoặc điện thoại và bấm điểm danh cho học viên chỉ trong 1 giây.'
      },
      {
        question: 'Hệ thống có tự động trừ số buổi trong thẻ không?',
        answer: 'Có. Ngay khi học viên điểm danh thành công, hệ thống sẽ tự động trừ 1 buổi trong gói thẻ tương ứng.'
      }
    ],
    vi: {
      slug: 'attendance-checkin',
      title: 'Điểm Danh 1-Chạm & Check-in QR',
      subtitle: 'Vào lớp siêu tốc, kiểm soát chính xác',
      tagline: 'Điểm danh một chạm siêu tốc, quét mã QR và máy tính bảng tự phục vụ',
      headline: 'Điểm Danh 1-Chạm Siêu Tốc & Kiểm Soát Vào Lớp Không Sai Sót',
      description: 'Xóa tan cảnh xếp hàng chờ đợi tại quầy tiếp đón: học viên tự quét mã QR check-in trong 2 giây, tự động kiểm tra điều kiện gói tập và ghi nhận sĩ số theo thời gian thực.',
      category: 'Vận hành cốt lõi',
      heroBadge: 'Điểm danh & Kiểm soát',
      keyStats: [
        {
          value: '2 giây',
          label: 'Thời gian điểm danh trung bình mỗi học viên'
        },
        {
          value: '100%',
          label: 'Chính xác số buổi tập được trừ tự động'
        },
        {
          value: '0',
          label: 'Tình trạng ùn tắc tại quầy lễ tân giờ cao điểm'
        }
      ],
      deepDives: [
        {
          title: 'Mã QR động trên ứng dụng di động',
          description: 'Mỗi học viên sở hữu một mã QR cá nhân thay đổi liên tục, ngăn chặn tuyệt đối tình trạng chụp ảnh màn hình gửi cho người khác đi tập hộ.',
          bullets: [
            'Mã QR tự làm mới mỗi 30 giây bảo mật tuyệt đối',
            'Tự động nhận diện lớp học đã đặt trước trong ngày',
            'Hoạt động mượt mà ngay cả khi kết nối mạng chập chờn'
          ],
          metric: 'Chấm dứt 100% tình trạng mượn thẻ tập của nhau'
        },
        {
          title: 'Màn hình tự phục vụ tại cửa',
          description: 'Đặt một máy tính bảng tại lối vào studio để học viên chỉ cần nhập số điện thoại hoặc quét mã để tự điểm danh mà không cần nhân viên hỗ trợ.',
          bullets: [
            'Giao diện thân thiện hiển thị tên và lời chào mừng học viên',
            'Hiển thị số buổi tập còn lại và thời hạn gói thẻ',
            'Cảnh báo ngay trên màn hình nếu thẻ tập đã hết hạn'
          ],
          metric: 'Giảm 90% áp lực cho nhân viên quầy tiếp đón'
        }
      ],
      benefits: [
        {
          title: 'Vận hành chuyên nghiệp',
          description: 'Tạo ấn tượng công nghệ hiện đại và chuyên nghiệp ngay từ khoảnh khắc học viên bước vào studio.'
        },
        {
          title: 'Bảo vệ quyền lợi doanh thu',
          description: 'Kiểm soát chặt chẽ từng buổi tập, không bao giờ để sót trường hợp tập quá số buổi cho phép.'
        },
        {
          title: 'Dữ liệu chuyên cần chuẩn xác',
          description: 'Nắm bắt chính xác tỷ lệ đi tập đều đặn để kịp thời quan tâm những học viên có dấu hiệu nghỉ tập lâu ngày.'
        }
      ],
      faqs: [
        {
          question: 'Nếu học viên quên điện thoại thì điểm danh thế nào?',
          answer: 'Nhân viên tiếp đón có thể mở danh sách lớp trên máy tính hoặc điện thoại và bấm điểm danh cho học viên chỉ trong 1 giây.'
        },
        {
          question: 'Hệ thống có tự động trừ số buổi trong thẻ không?',
          answer: 'Có. Ngay khi học viên điểm danh thành công, hệ thống sẽ tự động trừ 1 buổi trong gói thẻ tương ứng.'
        }
      ]
    },
    en: {
      slug: 'attendance-checkin',
      title: '1-Tap Attendance & QR Check-in',
      subtitle: 'Sub-second check-in, flawless verification',
      tagline: 'Ultra-fast 1-tap check-in, dynamic QR scanning, and self-service kiosks',
      headline: 'Frictionless 1-Tap Attendance & Real-Time Access Control',
      description: 'Eliminate front-desk congestion: members check in via dynamic QR in 2 seconds, verifying active pass eligibility and recording real-time headcounts automatically.',
      category: 'Core Operations',
      heroBadge: 'Attendance & Check-in',
      keyStats: [
        {
          value: '2 sec',
          label: 'Average check-in time per member'
        },
        {
          value: '100%',
          label: 'Automated pass balance deduction accuracy'
        },
        {
          value: '0',
          label: 'Front-desk congestion during peak rush hours'
        }
      ],
      deepDives: [
        {
          title: 'Dynamic Anti-Passback Mobile QR Codes',
          description: 'Each member receives a dynamic mobile QR code that refreshes continuously, preventing pass-sharing or screenshot misuse.',
          bullets: [
            'Refreshes every 30 seconds for complete security',
            'Instantly detects confirmed reservations for today',
            'Operates reliably even under intermittent internet connections'
          ],
          metric: '100% elimination of unauthorized pass-sharing'
        },
        {
          title: 'Self-Service Tablet Kiosk Mode',
          description: 'Deploy a tablet at the studio door allowing members to check in via phone number or QR scan without staff assistance.',
          bullets: [
            'Warm, branded welcome screen greeting members by name',
            'Displays remaining credits and pass expiration dates',
            'Alerts members tactfully if their pass has expired'
          ],
          metric: 'Reduces front-desk operational load by 90%'
        }
      ],
      benefits: [
        {
          title: 'Modern Hospitality First Impression',
          description: 'Welcome practitioners with a sleek, tech-forward greeting the moment they enter your sanctuary.'
        },
        {
          title: 'Revenue Protection',
          description: 'Strict entitlement verification ensures no client takes classes on depleted or unpaid passes.'
        },
        {
          title: 'Accurate Attendance Insights',
          description: 'Capture precise attendance timestamps to power automated retention and re-engagement workflows.'
        }
      ],
      faqs: [
        {
          question: 'How can staff check in a member who forgot their phone?',
          answer: 'Staff can open the live session roster on desktop or tablet and tap check-in next to their name in one second.'
        },
        {
          question: 'Does check-in automatically deduct pass balances?',
          answer: 'Yes. Successful check-in instantly decrements 1 class credit from the appropriate membership pass balance.'
        }
      ]
    }
  },
  'membership-management': {
    slug: 'membership-management',
    title: 'Quản Lý Hội Viên & Gói Tập',
    subtitle: 'Linh hoạt gói thẻ, tối đa doanh thu',
    tagline: 'Quản lý gói buổi, chu kỳ thẻ hội viên và ví tín dụng linh hoạt',
    headline: 'Quản Trị Gói Thẻ Linh Hoạt & Duy Trì Dòng Tiền Đều Đặn',
    description: 'Xây dựng đa dạng hình thức thẻ tập: thẻ theo buổi, thẻ định kỳ hàng tháng, gói tập không giới hạn hoặc thẻ liên cơ sở với chính sách gia hạn tự động.',
    category: 'Vận hành cốt lõi',
    heroBadge: 'Hội viên & Gói tập',
    keyStats: [
      {
        value: '+35%',
        label: 'Gia tăng giá trị trọn đời của mỗi hội viên'
      },
      {
        value: '92%',
        label: 'Tỷ lệ gia hạn thẻ đúng hạn'
      },
      {
        value: '100%',
        label: 'Tự động kiểm soát hạn dùng và số buổi'
      }
    ],
    deepDives: [
      {
        title: 'Đa dạng hình thức gói thẻ',
        description: 'Dễ dàng tạo các gói thẻ phù hợp với từng đối tượng: gói 10/20 buổi cho người bận rộn, thẻ tháng cho hội viên chăm chỉ, thẻ gia đình dùng chung.',
        bullets: [
          'Cài đặt thời hạn sử dụng linh hoạt (30 ngày, 90 ngày, 1 năm)',
          'Quy định giới hạn số buổi tập tối đa trong tuần hoặc trong ngày',
          'Chính sách bảo lưu thẻ tập có thời hạn theo quy định studio'
        ],
        metric: 'Tăng 40% doanh thu từ các gói thẻ định kỳ'
      }
    ],
    benefits: [
      {
        title: 'Dòng tiền định kỳ ổn định',
        description: 'Chuyển dịch từ bán lẻ từng buổi sang các gói thẻ định kỳ giúp studio có dòng tiền dự báo trước ổn định.'
      },
      {
        title: 'Minh bạch số buổi và hạn dùng',
        description: 'Học viên dễ dàng tự tra cứu lịch sử tập và thời hạn thẻ ngay trên ứng dụng di động.'
      }
    ],
    faqs: [
      {
        question: 'Có thể tạo gói thẻ dùng chung cho 2 người được không?',
        answer: 'Có. Hệ thống hỗ trợ tạo gói thẻ gia đình hoặc nhóm bạn, cho phép chia sẻ số buổi tập trên cùng một mã thẻ.'
      }
    ],
    vi: {
      slug: 'membership-management',
      title: 'Quản Lý Hội Viên & Gói Tập',
      subtitle: 'Linh hoạt gói thẻ, tối đa doanh thu',
      tagline: 'Quản lý gói buổi, chu kỳ thẻ hội viên và ví tín dụng linh hoạt',
      headline: 'Quản Trị Gói Thẻ Linh Hoạt & Duy Trì Dòng Tiền Đều Đặn',
      description: 'Xây dựng đa dạng hình thức thẻ tập: thẻ theo buổi, thẻ định kỳ hàng tháng, gói tập không giới hạn hoặc thẻ liên cơ sở với chính sách gia hạn tự động.',
      category: 'Vận hành cốt lõi',
      heroBadge: 'Hội viên & Gói tập',
      keyStats: [
        {
          value: '+35%',
          label: 'Gia tăng giá trị trọn đời của mỗi hội viên'
        },
        {
          value: '92%',
          label: 'Tỷ lệ gia hạn thẻ đúng hạn'
        },
        {
          value: '100%',
          label: 'Tự động kiểm soát hạn dùng và số buổi'
        }
      ],
      deepDives: [
        {
          title: 'Đa dạng hình thức gói thẻ',
          description: 'Dễ dàng tạo các gói thẻ phù hợp với từng đối tượng: gói 10/20 buổi cho người bận rộn, thẻ tháng cho hội viên chăm chỉ, thẻ gia đình dùng chung.',
          bullets: [
            'Cài đặt thời hạn sử dụng linh hoạt (30 ngày, 90 ngày, 1 năm)',
            'Quy định giới hạn số buổi tập tối đa trong tuần hoặc trong ngày',
            'Chính sách bảo lưu thẻ tập có thời hạn theo quy định studio'
          ],
          metric: 'Tăng 40% doanh thu từ các gói thẻ định kỳ'
        }
      ],
      benefits: [
        {
          title: 'Dòng tiền định kỳ ổn định',
          description: 'Chuyển dịch từ bán lẻ từng buổi sang các gói thẻ định kỳ giúp studio có dòng tiền dự báo trước ổn định.'
        },
        {
          title: 'Minh bạch số buổi và hạn dùng',
          description: 'Học viên dễ dàng tự tra cứu lịch sử tập và thời hạn thẻ ngay trên ứng dụng di động.'
        }
      ],
      faqs: [
        {
          question: 'Có thể tạo gói thẻ dùng chung cho 2 người được không?',
          answer: 'Có. Hệ thống hỗ trợ tạo gói thẻ gia đình hoặc nhóm bạn, cho phép chia sẻ số buổi tập trên cùng một mã thẻ.'
        }
      ]
    },
    en: {
      slug: 'membership-management',
      title: 'Memberships & Flexible Passes',
      subtitle: 'Flexible tiers, recurring cash flow',
      tagline: 'Class packs, recurring membership tiers, and flexible credit passes',
      headline: 'Flexible Membership Tiers & Predictable Recurring Revenue',
      description: 'Build adaptable pricing models: multi-class passes, recurring monthly memberships, unlimited passes, and cross-location networks with automated renewal workflows.',
      category: 'Core Operations',
      heroBadge: 'Memberships & Passes',
      keyStats: [
        {
          value: '+35%',
          label: 'Average customer lifetime value increase'
        },
        {
          value: '92%',
          label: 'On-time membership renewal rate'
        },
        {
          value: '100%',
          label: 'Automated pass balance and expiration tracking'
        }
      ],
      deepDives: [
        {
          title: 'Versatile Pass Architectures',
          description: 'Create passes tailored to every student segment: 10/20-class punch cards, unlimited monthly memberships, or shared passes.',
          bullets: [
            'Configurable validity periods (30 days, 90 days, 1 year)',
            'Set attendance caps per day, week, or prime-time window',
            'Flexible membership pause policies with automated extensions'
          ],
          metric: '40% recurring revenue boost from auto-renewing tiers'
        }
      ],
      benefits: [
        {
          title: 'Predictable Cash Flow',
          description: 'Shift from unpredictable drop-in sales to predictable recurring memberships that secure studio overhead.'
        },
        {
          title: 'Transparent Balances',
          description: 'Students review completed sessions, remaining credits, and expiry dates directly in-app.'
        }
      ],
      faqs: [
        {
          question: 'Can multiple family members share one class pack?',
          answer: 'Yes. STUVIN supports family sharing rules, allowing multiple profiles to draw from a single shared credit balance.'
        }
      ]
    }
  },
  payments: {
    slug: 'payments',
    title: 'Thanh Toán & Hóa Đơn',
    subtitle: 'VietQR tự động, 0% phí giao dịch',
    tagline: 'VietQR tự động, 0% phí trung gian, đối soát và kích hoạt thẻ tức thì',
    headline: 'Thanh Toán VietQR Tự Động, 0% Phí Nền Tảng Trọn Đời',
    description: 'Nhận thanh toán học phí qua mã VietQR động: tiền chuyển thẳng vào tài khoản ngân hàng của studio, hệ thống tự động đối soát và kích hoạt gói thẻ tập cho học viên trong 3 giây.',
    category: 'Vận hành cốt lõi',
    heroBadge: 'Thanh toán & Hóa đơn',
    keyStats: [
      {
        value: '0%',
        label: 'Phí giao dịch trên mọi khoản thanh toán'
      },
      {
        value: '3 giây',
        label: 'Tốc độ kích hoạt thẻ tập sau chuyển khoản'
      },
      {
        value: '100%',
        label: 'Tiền về trực tiếp tài khoản ngân hàng của bạn'
      }
    ],
    deepDives: [
      {
        title: 'Mã VietQR động theo từng đơn hàng',
        description: 'Mỗi giao dịch mua gói thẻ hay đặt chỗ đều sinh một mã QR chứa chính xác số tiền và cú pháp đơn hàng, học viên chỉ cần quét mã là hoàn tất thanh toán.',
        bullets: [
          'Tự động khớp lệnh chuyển khoản ngân hàng trong tích tắc',
          'Không cần chụp màn hình biên lai gửi cho nhân viên kiểm tra',
          'Kích hoạt thẻ tập và gửi vé điện tử ngay tức thì'
        ],
        metric: 'Tiết kiệm 100% thời gian đối soát chuyển khoản thủ công'
      }
    ],
    benefits: [
      {
        title: 'Tiết kiệm chi phí tối đa',
        description: 'Khác với các cổng thanh toán thu 2-3% phí giao dịch, STUVIN cam kết 0% phí giúp studio tiết kiệm hàng chục triệu mỗi tháng.'
      },
      {
        title: 'Dòng tiền về ngay tức khắc',
        description: 'Tiền học phí chuyển trực tiếp vào tài khoản ngân hàng của bạn mà không bị giữ lại hay qua trung gian.'
      }
    ],
    faqs: [
      {
        question: 'STUVIN hỗ trợ những ngân hàng nào tại Việt Nam?',
        answer: 'Hệ thống hỗ trợ toàn bộ các ngân hàng trong mạng lưới Napas (Vietcombank, Techcombank, MB Bank, ACB, VPBank,...) qua chuẩn VietQR.'
      }
    ],
    vi: {
      slug: 'payments',
      title: 'Thanh Toán & Hóa Đơn',
      subtitle: 'VietQR tự động, 0% phí giao dịch',
      tagline: 'VietQR tự động, 0% phí trung gian, đối soát và kích hoạt thẻ tức thì',
      headline: 'Thanh Toán VietQR Tự Động, 0% Phí Nền Tảng Trọn Đời',
      description: 'Nhận thanh toán học phí qua mã VietQR động: tiền chuyển thẳng vào tài khoản ngân hàng của studio, hệ thống tự động đối soát và kích hoạt gói thẻ tập cho học viên trong 3 giây.',
      category: 'Vận hành cốt lõi',
      heroBadge: 'Thanh toán & Hóa đơn',
      keyStats: [
        {
          value: '0%',
          label: 'Phí giao dịch trên mọi khoản thanh toán'
        },
        {
          value: '3 giây',
          label: 'Tốc độ kích hoạt thẻ tập sau chuyển khoản'
        },
        {
          value: '100%',
          label: 'Tiền về trực tiếp tài khoản ngân hàng của bạn'
        }
      ],
      deepDives: [
        {
          title: 'Mã VietQR động theo từng đơn hàng',
          description: 'Mỗi giao dịch mua gói thẻ hay đặt chỗ đều sinh một mã QR chứa chính xác số tiền và cú pháp đơn hàng, học viên chỉ cần quét mã là hoàn tất thanh toán.',
          bullets: [
            'Tự động khớp lệnh chuyển khoản ngân hàng trong tích tắc',
            'Không cần chụp màn hình biên lai gửi cho nhân viên kiểm tra',
            'Kích hoạt thẻ tập và gửi vé điện tử ngay tức thì'
          ],
          metric: 'Tiết kiệm 100% thời gian đối soát chuyển khoản thủ công'
        }
      ],
      benefits: [
        {
          title: 'Tiết kiệm chi phí tối đa',
          description: 'Khác với các cổng thanh toán thu 2-3% phí giao dịch, STUVIN cam kết 0% phí giúp studio tiết kiệm hàng chục triệu mỗi tháng.'
        },
        {
          title: 'Dòng tiền về ngay tức khắc',
          description: 'Tiền học phí chuyển trực tiếp vào tài khoản ngân hàng của bạn mà không bị giữ lại hay qua trung gian.'
        }
      ],
      faqs: [
        {
          question: 'STUVIN hỗ trợ những ngân hàng nào tại Việt Nam?',
          answer: 'Hệ thống hỗ trợ toàn bộ các ngân hàng trong mạng lưới Napas (Vietcombank, Techcombank, MB Bank, ACB, VPBank,...) qua chuẩn VietQR.'
        }
      ]
    },
    en: {
      slug: 'payments',
      title: 'Payments & Billing',
      subtitle: 'Automated VietQR, 0% transaction fee',
      tagline: 'Automated VietQR, 0% platform fee, instant bank reconciliation',
      headline: 'Instant QR Tuition Payments with Zero Platform Fees Forever',
      description: 'Accept tuition payments via dynamic VietQR: funds transfer directly to your bank account with automated sub-second reconciliation and instant membership pass activation.',
      category: 'Core Operations',
      heroBadge: 'Payments & Billing',
      keyStats: [
        {
          value: '0%',
          label: 'Transaction fees on all tuition payments'
        },
        {
          value: '3 sec',
          label: 'Pass activation speed after bank transfer'
        },
        {
          value: '100%',
          label: 'Direct settlement into your bank account'
        }
      ],
      deepDives: [
        {
          title: 'Dynamic Order-Specific QR Codes',
          description: 'Every pass purchase or reservation generates a precise QR code with pre-filled exact amounts and invoice references.',
          bullets: [
            'Sub-second bank reconciliation with zero manual ledger entry',
            'No screenshot receipts needed from clients',
            'Activates membership passes and delivers e-tickets instantly'
          ],
          metric: '100% elimination of manual bank transfer sorting'
        }
      ],
      benefits: [
        {
          title: 'Zero Intermediary Fees',
          description: 'Unlike foreign software taking 2-3% of gross revenues, STUVIN charges 0% fees, saving you thousands monthly.'
        },
        {
          title: 'Instant Cash Settlement',
          description: 'Tuition transfers straight to your business bank account with zero payout delays or holding periods.'
        }
      ],
      faqs: [
        {
          question: 'Which banks are supported for automated VietQR reconciliation?',
          answer: 'STUVIN supports all major banks in Vietnam (Vietcombank, Techcombank, MB, ACB, VPBank, etc.) via VietQR standards.'
        }
      ]
    }
  },
  'audience-advanced-marketing': {
    slug: 'audience-advanced-marketing',
    title: 'Quản Lý Học Viên & CRM',
    subtitle: 'Hồ sơ 360°, thấu hiểu hội viên',
    tagline: 'Hồ sơ học viên 360°, lịch sử tập luyện và chăm sóc giữ chân hội viên',
    headline: 'Quản Trị Hồ Sơ Học Viên 360° & Nâng Cao Tỷ Lệ Giữ Chân',
    description: 'Lưu trữ toàn diện thông tin học viên: lịch sử đi tập, tiền sử chấn thương, nhật ký chi tiêu và mức độ gắn kết để xây dựng các kịch bản chăm sóc chu đáo.',
    category: 'Học viên & Tăng trưởng',
    heroBadge: 'Học viên & CRM',
    keyStats: [
      {
        value: '360°',
        label: 'Góc nhìn toàn diện về từng học viên'
      },
      {
        value: '+28%',
        label: 'Tỷ lệ học viên quay lại sau 6 tháng'
      },
      {
        value: '0',
        label: 'Học viên bị bỏ quên không được chăm sóc'
      }
    ],
    deepDives: [
      {
        title: 'Hồ sơ sức khỏe và thói quen tập luyện',
        description: 'Ghi chú đầy đủ mục tiêu thể hình, tình trạng cơ xương khớp và sở thích của từng học viên giúp huấn luyện viên điều chỉnh bài tập an toàn.',
        bullets: [
          'Lưu trữ hình ảnh trước và sau lộ trình tập luyện',
          'Theo dõi số buổi tập trung bình mỗi tuần',
          'Tự động phân nhóm học viên theo tần suất tập luyện'
        ],
        metric: 'Tăng 90% mức độ hài lòng của học viên với HLV'
      }
    ],
    benefits: [
      {
        title: 'Cá nhân hóa dịch vụ',
        description: 'Hiểu rõ từng học viên giúp đội ngũ nhân viên và HLV tạo dựng mối quan hệ gần gũi, gắn bó lâu dài.'
      },
      {
        title: 'Phát hiện sớm nguy cơ rời bỏ',
        description: 'Hệ thống tự động cảnh báo khi học viên không đến tập quá 14 ngày để bạn chủ động liên hệ chăm sóc.'
      }
    ],
    faqs: [
      {
        question: 'Dữ liệu học viên có được bảo mật an toàn không?',
        answer: 'Toàn bộ thông tin học viên được mã hóa chuẩn quốc tế và phân quyền chặt chẽ, nhân viên chỉ xem được thông tin trong phạm vi công việc.'
      }
    ],
    vi: {
      slug: 'audience-advanced-marketing',
      title: 'Quản Lý Học Viên & CRM',
      subtitle: 'Hồ sơ 360°, thấu hiểu hội viên',
      tagline: 'Hồ sơ học viên 360°, lịch sử tập luyện và chăm sóc giữ chân hội viên',
      headline: 'Quản Trị Hồ Sơ Học Viên 360° & Nâng Cao Tỷ Lệ Giữ Chân',
      description: 'Lưu trữ toàn diện thông tin học viên: lịch sử đi tập, tiền sử chấn thương, nhật ký chi tiêu và mức độ gắn kết để xây dựng các kịch bản chăm sóc chu đáo.',
      category: 'Học viên & Tăng trưởng',
      heroBadge: 'Học viên & CRM',
      keyStats: [
        {
          value: '360°',
          label: 'Góc nhìn toàn diện về từng học viên'
        },
        {
          value: '+28%',
          label: 'Tỷ lệ học viên quay lại sau 6 tháng'
        },
        {
          value: '0',
          label: 'Học viên bị bỏ quên không được chăm sóc'
        }
      ],
      deepDives: [
        {
          title: 'Hồ sơ sức khỏe và thói quen tập luyện',
          description: 'Ghi chú đầy đủ mục tiêu thể hình, tình trạng cơ xương khớp và sở thích của từng học viên giúp huấn luyện viên điều chỉnh bài tập an toàn.',
          bullets: [
            'Lưu trữ hình ảnh trước và sau lộ trình tập luyện',
            'Theo dõi số buổi tập trung bình mỗi tuần',
            'Tự động phân nhóm học viên theo tần suất tập luyện'
          ],
          metric: 'Tăng 90% mức độ hài lòng của học viên với HLV'
        }
      ],
      benefits: [
        {
          title: 'Cá nhân hóa dịch vụ',
          description: 'Hiểu rõ từng học viên giúp đội ngũ nhân viên và HLV tạo dựng mối quan hệ gần gũi, gắn bó lâu dài.'
        },
        {
          title: 'Phát hiện sớm nguy cơ rời bỏ',
          description: 'Hệ thống tự động cảnh báo khi học viên không đến tập quá 14 ngày để bạn chủ động liên hệ chăm sóc.'
        }
      ],
      faqs: [
        {
          question: 'Dữ liệu học viên có được bảo mật an toàn không?',
          answer: 'Toàn bộ thông tin học viên được mã hóa chuẩn quốc tế và phân quyền chặt chẽ, nhân viên chỉ xem được thông tin trong phạm vi công việc.'
        }
      ]
    },
    en: {
      slug: 'audience-advanced-marketing',
      title: 'Member Management & CRM',
      subtitle: '360° member profiles, retention focus',
      tagline: '360° member profiles, workout histories, and retention workflows',
      headline: 'Complete 360° Member Profiles & Elevated Retention Workflows',
      description: 'Capture comprehensive member histories: class attendance, injury notes, spend history, and engagement milestones to deliver thoughtful, personalized care.',
      category: 'Members & Growth',
      heroBadge: 'Members & CRM',
      keyStats: [
        {
          value: '360°',
          label: 'Holistic view of each student journey'
        },
        {
          value: '+28%',
          label: '6-month member retention increase'
        },
        {
          value: '0',
          label: 'At-risk members left overlooked'
        }
      ],
      deepDives: [
        {
          title: 'Health History & Practice Habits',
          description: 'Record fitness goals, physical limitations, and class preferences so coaches can adapt exercises safely.',
          bullets: [
            'Secure photo milestones before and after training programs',
            'Tracks weekly practice frequency and favorite teachers',
            'Automated member tagging based on attendance recency'
          ],
          metric: '90% increase in member satisfaction ratings'
        }
      ],
      benefits: [
        {
          title: 'Personalized Hospitality',
          description: 'Deep insight into member milestones enables staff to build authentic, enduring community relationships.'
        },
        {
          title: 'Early Churn Detection',
          description: 'Proactively flag members who have not visited in 14 days so you can re-engage them before they drop off.'
        }
      ],
      faqs: [
        {
          question: 'Is member personal data safely secured?',
          answer: 'All member records are encrypted to international standards with role-based permissions governing staff access.'
        }
      ]
    }
  },
  marketing: {
    slug: 'marketing',
    title: 'Marketing & Tương Tác',
    subtitle: 'Chiến dịch Zalo & SMS nhắm đúng đối tượng',
    tagline: 'Chiến dịch gửi tin Zalo ZNS, SMS và nuôi dưỡng hội viên từ ngày đầu',
    headline: 'Tiếp Thị Đa Kênh Tự Động & Chăm Sóc Hội Viên Gắn Kết',
    description: 'Kết nối và tương tác với học viên qua Zalo ZNS, tin nhắn SMS và thông báo ứng dụng: gửi mã ưu đãi khai trương, chúc mừng sinh nhật và nhắc lịch học hoàn toàn tự động.',
    category: 'Học viên & Tăng trưởng',
    heroBadge: 'Marketing & Tương tác',
    keyStats: [
      {
        value: '98%',
        label: 'Tỷ lệ mở tin nhắn qua Zalo ZNS'
      },
      {
        value: '3.2x',
        label: 'Tỷ lệ chuyển đổi khách hàng tiềm năng thành hội viên'
      },
      {
        value: '100%',
        label: 'Tự động hóa toàn bộ kịch bản chăm sóc'
      }
    ],
    deepDives: [
      {
        title: 'Gửi thông báo Zalo ZNS chính danh',
        description: 'Gửi tin nhắn xác nhận đơn hàng, nhắc lịch tập và chúc mừng sinh nhật từ tài khoản Zalo Official Account chính thức của studio.',
        bullets: [
          'Tin nhắn hiển thị logo và tên thương hiệu studio uy tín',
          'Chi phí gửi tin tiết kiệm hơn 70% so với SMS truyền thống',
          'Học viên có thể bấm nút xác nhận hoặc đổi lịch trực tiếp'
        ],
        metric: 'Tăng 98% tỷ lệ học viên nhận và đọc thông báo'
      }
    ],
    benefits: [
      {
        title: 'Nâng tầm hình ảnh thương hiệu',
        description: 'Thông điệp tiếp thị chuyên nghiệp qua Zalo chính danh giúp studio tạo dựng uy tín vững chắc.'
      },
      {
        title: 'Tăng doanh thu bán gói mới',
        description: 'Tự động gửi ưu đãi cho học viên khi gói thẻ sắp hết hạn, thúc đẩy quá trình tái đăng ký.'
      }
    ],
    faqs: [
      {
        question: 'STUVIN có hỗ trợ kết nối tài khoản Zalo OA của studio không?',
        answer: 'Có. Đội ngũ STUVIN sẽ hỗ trợ kết nối trực tiếp tài khoản Zalo Official Account của studio để gửi tin ZNS chính danh.'
      }
    ],
    vi: {
      slug: 'marketing',
      title: 'Marketing & Tương Tác',
      subtitle: 'Chiến dịch Zalo & SMS nhắm đúng đối tượng',
      tagline: 'Chiến dịch gửi tin Zalo ZNS, SMS và nuôi dưỡng hội viên từ ngày đầu',
      headline: 'Tiếp Thị Đa Kênh Tự Động & Chăm Sóc Hội Viên Gắn Kết',
      description: 'Kết nối và tương tác với học viên qua Zalo ZNS, tin nhắn SMS và thông báo ứng dụng: gửi mã ưu đãi khai trương, chúc mừng sinh nhật và nhắc lịch học hoàn toàn tự động.',
      category: 'Học viên & Tăng trưởng',
      heroBadge: 'Marketing & Tương tác',
      keyStats: [
        {
          value: '98%',
          label: 'Tỷ lệ mở tin nhắn qua Zalo ZNS'
        },
        {
          value: '3.2x',
          label: 'Tỷ lệ chuyển đổi khách hàng tiềm năng thành hội viên'
        },
        {
          value: '100%',
          label: 'Tự động hóa toàn bộ kịch bản chăm sóc'
        }
      ],
      deepDives: [
        {
          title: 'Gửi thông báo Zalo ZNS chính danh',
          description: 'Gửi tin nhắn xác nhận đơn hàng, nhắc lịch tập và chúc mừng sinh nhật từ tài khoản Zalo Official Account chính thức của studio.',
          bullets: [
            'Tin nhắn hiển thị logo và tên thương hiệu studio uy tín',
            'Chi phí gửi tin tiết kiệm hơn 70% so với SMS truyền thống',
            'Học viên có thể bấm nút xác nhận hoặc đổi lịch trực tiếp'
          ],
          metric: 'Tăng 98% tỷ lệ học viên nhận và đọc thông báo'
        }
      ],
      benefits: [
        {
          title: 'Nâng tầm hình ảnh thương hiệu',
          description: 'Thông điệp tiếp thị chuyên nghiệp qua Zalo chính danh giúp studio tạo dựng uy tín vững chắc.'
        },
        {
          title: 'Tăng doanh thu bán gói mới',
          description: 'Tự động gửi ưu đãi cho học viên khi gói thẻ sắp hết hạn, thúc đẩy quá trình tái đăng ký.'
        }
      ],
      faqs: [
        {
          question: 'STUVIN có hỗ trợ kết nối tài khoản Zalo OA của studio không?',
          answer: 'Có. Đội ngũ STUVIN sẽ hỗ trợ kết nối trực tiếp tài khoản Zalo Official Account của studio để gửi tin ZNS chính danh.'
        }
      ]
    },
    en: {
      slug: 'marketing',
      title: 'Marketing & Engagement',
      subtitle: 'Targeted Zalo & SMS messaging',
      tagline: 'Targeted Zalo, SMS campaigns, and automated member nurturing',
      headline: 'Multi-Channel Studio Marketing & Community Engagement',
      description: 'Reach practitioners where they are via Zalo, SMS, and in-app push notifications: automated promotional drops, birthday gifts, and seasonal retention campaigns.',
      category: 'Members & Growth',
      heroBadge: 'Marketing & Engagement',
      keyStats: [
        {
          value: '98%',
          label: 'Message open rate on official messaging channels'
        },
        {
          value: '3.2x',
          label: 'Trial lead to paying member conversion'
        },
        {
          value: '100%',
          label: 'Automated lifecycle nurturing sequences'
        }
      ],
      deepDives: [
        {
          title: 'Official Branded Messaging Channels',
          description: 'Deliver reservation confirmations, schedule reminders, and birthday perks under your studio official verified brand name.',
          bullets: [
            'Displays verified studio logo and brand name',
            'Cost-efficient compared to legacy SMS broadcasting',
            'Members can tap action buttons to confirm or reschedule'
          ],
          metric: 'Achieves 98% message delivery and read rates'
        }
      ],
      benefits: [
        {
          title: 'Brand Trust & Prestige',
          description: 'Verified business communications reflect professionalism and elevate your studio boutique standing.'
        },
        {
          title: 'Accelerate Renewal Conversions',
          description: 'Timed renewal incentives sent before pass expiration trigger frictionless digital re-purchases.'
        }
      ],
      faqs: [
        {
          question: 'Does STUVIN help set up official business messaging channels?',
          answer: 'Yes. Our onboarding specialists assist you in integrating your verified Zalo Official Account and SMS brandname.'
        }
      ]
    }
  },
  automations: {
    slug: 'automations',
    title: 'Tự Động Hóa & Quy Trình',
    subtitle: 'Vận hành rảnh tay, quy trình chuẩn mực',
    tagline: 'Kịch bản tự động hóa, nhắc lịch, cảnh báo hết gói và giữ chân hội viên',
    headline: 'Tự Động Hóa Vận Hành Studio & Giải Phóng Thời Gian Quản Trị',
    description: 'Thiết lập các quy trình làm việc tự động: nhắc lịch học trước ca tập, chúc mừng sinh nhật hội viên, gửi khảo sát đánh giá chất lượng và kích hoạt lại học viên lâu ngày không đến.',
    category: 'Học viên & Tăng trưởng',
    heroBadge: 'Tự động hóa & Quy trình',
    keyStats: [
      {
        value: '25 giờ',
        label: 'Thời gian tiết kiệm mỗi tuần cho chủ studio'
      },
      {
        value: '100%',
        label: 'Quy trình vận hành được thực thi chuẩn xác'
      },
      {
        value: '0',
        label: 'Học viên bị bỏ sót trong quy trình chăm sóc'
      }
    ],
    deepDives: [
      {
        title: 'Kịch bản giữ chân học viên tự động',
        description: 'Hệ thống tự động phát hiện khi học viên không đi tập quá 10 ngày và gửi tin nhắn quan tâm nhẹ nhàng kèm lời mời trải nghiệm lớp học mới.',
        bullets: [
          'Kích hoạt đúng thời điểm không cần nhân viên ghi nhớ',
          'Tùy chỉnh nội dung tin nhắn phù hợp với phong cách studio',
          'Đo lường tỷ lệ học viên quay lại sau khi nhận tin nhắn'
        ],
        metric: 'Kéo lại 32% học viên có dấu hiệu bỏ tập'
      }
    ],
    benefits: [
      {
        title: 'Vận hành không phụ thuộc con người',
        description: 'Đảm bảo mọi học viên đều được chăm sóc theo quy chuẩn chất lượng cao nhất dù nhân sự có thay đổi.'
      },
      {
        title: 'Tập trung vào trải nghiệm giảng dạy',
        description: 'Giải phóng hoàn toàn thời gian quản lý thủ công để bạn tập trung nâng cao chất lượng bài giảng và dịch vụ.'
      }
    ],
    faqs: [
      {
        question: 'Tôi có thể tự tạo các kịch bản tự động hóa theo ý mình không?',
        answer: 'Có. STUVIN cung cấp bộ công cụ thiết lập kịch bản linh hoạt: bạn có thể chọn điều kiện kích hoạt, thời gian và nội dung tin nhắn gửi đi.'
      }
    ],
    vi: {
      slug: 'automations',
      title: 'Tự Động Hóa & Quy Trình',
      subtitle: 'Vận hành rảnh tay, quy trình chuẩn mực',
      tagline: 'Kịch bản tự động hóa, nhắc lịch, cảnh báo hết gói và giữ chân hội viên',
      headline: 'Tự Động Hóa Vận Hành Studio & Giải Phóng Thời Gian Quản Trị',
      description: 'Thiết lập các quy trình làm việc tự động: nhắc lịch học trước ca tập, chúc mừng sinh nhật hội viên, gửi khảo sát đánh giá chất lượng và kích hoạt lại học viên lâu ngày không đến.',
      category: 'Học viên & Tăng trưởng',
      heroBadge: 'Tự động hóa & Quy trình',
      keyStats: [
        {
          value: '25 giờ',
          label: 'Thời gian tiết kiệm mỗi tuần cho chủ studio'
        },
        {
          value: '100%',
          label: 'Quy trình vận hành được thực thi chuẩn xác'
        },
        {
          value: '0',
          label: 'Học viên bị bỏ sót trong quy trình chăm sóc'
        }
      ],
      deepDives: [
        {
          title: 'Kịch bản giữ chân học viên tự động',
          description: 'Hệ thống tự động phát hiện khi học viên không đi tập quá 10 ngày và gửi tin nhắn quan tâm nhẹ nhàng kèm lời mời trải nghiệm lớp học mới.',
          bullets: [
            'Kích hoạt đúng thời điểm không cần nhân viên ghi nhớ',
            'Tùy chỉnh nội dung tin nhắn phù hợp với phong cách studio',
            'Đo lường tỷ lệ học viên quay lại sau khi nhận tin nhắn'
          ],
          metric: 'Kéo lại 32% học viên có dấu hiệu bỏ tập'
        }
      ],
      benefits: [
        {
          title: 'Vận hành không phụ thuộc con người',
          description: 'Đảm bảo mọi học viên đều được chăm sóc theo quy chuẩn chất lượng cao nhất dù nhân sự có thay đổi.'
        },
        {
          title: 'Tập trung vào trải nghiệm giảng dạy',
          description: 'Giải phóng hoàn toàn thời gian quản lý thủ công để bạn tập trung nâng cao chất lượng bài giảng và dịch vụ.'
        }
      ],
      faqs: [
        {
          question: 'Tôi có thể tự tạo các kịch bản tự động hóa theo ý mình không?',
          answer: 'Có. STUVIN cung cấp bộ công cụ thiết lập kịch bản linh hoạt: bạn có thể chọn điều kiện kích hoạt, thời gian và nội dung tin nhắn gửi đi.'
        }
      ]
    },
    en: {
      slug: 'automations',
      title: 'Smart Automations & Workflows',
      subtitle: 'Hands-free operations, flawless execution',
      tagline: 'Smart triggers, expiry alerts, and win-back automations',
      headline: 'Hands-Free Studio Automations & Reclaimed Leadership Time',
      description: 'Automate administrative workflows: class reminders before sessions, birthday surprises, post-class feedback surveys, and automated win-back outreach for lapsed students.',
      category: 'Members & Growth',
      heroBadge: 'Automations & Workflows',
      keyStats: [
        {
          value: '25 hrs',
          label: 'Leadership time saved every week'
        },
        {
          value: '100%',
          label: 'Flawless SOP execution consistency'
        },
        {
          value: '0',
          label: 'Clients overlooked during lifecycle nurturing'
        }
      ],
      deepDives: [
        {
          title: 'Predictive At-Risk Re-Engagement',
          description: 'Detect when students haven not attended for 10 days and trigger a warm, personalized check-in message inviting them back to class.',
          bullets: [
            'Triggers automatically without staff having to maintain manual lists',
            'Customizable tone of voice reflecting your studio brand essence',
            'Tracks reactivations and returned visits in real time'
          ],
          metric: 'Reactivates 32% of lapsed studio members'
        }
      ],
      benefits: [
        {
          title: 'People-Independent Excellence',
          description: 'Ensure every member receives elite care regardless of staff shifts or seasonal turnover.'
        },
        {
          title: 'Focus on Teaching Craft',
          description: 'Free your mind from administrative friction to focus on class quality, teacher coaching, and community hospitality.'
        }
      ],
      faqs: [
        {
          question: 'Can we build custom trigger-based automations?',
          answer: 'Yes. STUVIN provides a flexible workflow engine: define triggers (e.g. 3rd visit, pass expiring), delay conditions, and message templates.'
        }
      ]
    }
  },
  'team-payroll': {
    slug: 'team-payroll',
    title: 'Nhân Sự & Tính Lương Tự Động',
    subtitle: 'Lương thưởng minh bạch, chấm dứt sai sót',
    tagline: 'Tự động tính thù lao ca dạy, hoa hồng bán gói và thưởng doanh số',
    headline: 'Tính Lương Giáo Viên & Nhân Sự Tự Động, Minh Bạch 100%',
    description: 'Xóa bỏ hoàn toàn những đêm thức trắng đối soát sổ sách: tự động tính thù lao theo từng ca dạy thực tế, hoa hồng bán thẻ và phụ cấp chuyên môn chỉ với một cú nhấp chuột.',
    category: 'Học viên & Tăng trưởng',
    heroBadge: 'Nhân sự & Tính lương',
    keyStats: [
      {
        value: '1 click',
        label: 'Thời gian xuất bảng lương toàn bộ nhân sự'
      },
      {
        value: '100%',
        label: 'Chính xác thù lao từng ca dạy thực tế'
      },
      {
        value: '0',
        label: 'Tranh chấp hay khiếu nại về tiền lương'
      }
    ],
    deepDives: [
      {
        title: 'Công thức thù lao linh hoạt theo từng bộ môn',
        description: 'Cài đặt công thức tính lương theo mức khoán cố định mỗi ca, theo số lượng học viên thực tế có mặt, hoặc bậc thang thâm niên.',
        bullets: [
          'Hỗ trợ tính lương ca dạy thay tự động cho đúng giảng viên',
          'Tự động cộng hoa hồng bán gói thẻ cho nhân viên tư vấn',
          'Xuất phiếu lương chi tiết gửi trực tiếp vào ứng dụng của giảng viên'
        ],
        metric: 'Tiết kiệm 90% thời gian tính lương hàng tháng'
      }
    ],
    benefits: [
      {
        title: 'Giữ chân nhân tài',
        description: 'Bảng lương minh bạch, rõ ràng từng ca dạy giúp giảng viên và nhân sự tin tưởng, gắn bó lâu dài với studio.'
      },
      {
        title: 'Tránh sai sót thất thoát',
        description: 'Chỉ tính lương cho những ca học thực tế có học viên điểm danh, loại bỏ tình trạng chấm công nhầm.'
      }
    ],
    faqs: [
      {
        question: 'Khi giảng viên dạy thay cho người khác thì hệ thống tính lương thế nào?',
        answer: 'Hệ thống tự động ghi nhận tên giảng viên thực tế đứng lớp và cộng thù lao ca dạy vào bảng lương của người dạy thay.'
      }
    ],
    vi: {
      slug: 'team-payroll',
      title: 'Nhân Sự & Tính Lương Tự Động',
      subtitle: 'Lương thưởng minh bạch, chấm dứt sai sót',
      tagline: 'Tự động tính thù lao ca dạy, hoa hồng bán gói và thưởng doanh số',
      headline: 'Tính Lương Giáo Viên & Nhân Sự Tự Động, Minh Bạch 100%',
      description: 'Xóa bỏ hoàn toàn những đêm thức trắng đối soát sổ sách: tự động tính thù lao theo từng ca dạy thực tế, hoa hồng bán thẻ và phụ cấp chuyên môn chỉ với một cú nhấp chuột.',
      category: 'Học viên & Tăng trưởng',
      heroBadge: 'Nhân sự & Tính lương',
      keyStats: [
        {
          value: '1 click',
          label: 'Thời gian xuất bảng lương toàn bộ nhân sự'
        },
        {
          value: '100%',
          label: 'Chính xác thù lao từng ca dạy thực tế'
        },
        {
          value: '0',
          label: 'Tranh chấp hay khiếu nại về tiền lương'
        }
      ],
      deepDives: [
        {
          title: 'Công thức thù lao linh hoạt theo từng bộ môn',
          description: 'Cài đặt công thức tính lương theo mức khoán cố định mỗi ca, theo số lượng học viên thực tế có mặt, hoặc bậc thang thâm niên.',
          bullets: [
            'Hỗ trợ tính lương ca dạy thay tự động cho đúng giảng viên',
            'Tự động cộng hoa hồng bán gói thẻ cho nhân viên tư vấn',
            'Xuất phiếu lương chi tiết gửi trực tiếp vào ứng dụng của giảng viên'
          ],
          metric: 'Tiết kiệm 90% thời gian tính lương hàng tháng'
        }
      ],
      benefits: [
        {
          title: 'Giữ chân nhân tài',
          description: 'Bảng lương minh bạch, rõ ràng từng ca dạy giúp giảng viên và nhân sự tin tưởng, gắn bó lâu dài với studio.'
        },
        {
          title: 'Tránh sai sót thất thoát',
          description: 'Chỉ tính lương cho những ca học thực tế có học viên điểm danh, loại bỏ tình trạng chấm công nhầm.'
        }
      ],
      faqs: [
        {
          question: 'Khi giảng viên dạy thay cho người khác thì hệ thống tính lương thế nào?',
          answer: 'Hệ thống tự động ghi nhận tên giảng viên thực tế đứng lớp và cộng thù lao ca dạy vào bảng lương của người dạy thay.'
        }
      ]
    },
    en: {
      slug: 'team-payroll',
      title: 'Team & Automated Payroll',
      subtitle: 'Transparent compensation, zero errors',
      tagline: 'Automated shift wages, commissions, and performance bonuses',
      headline: 'Automated Instructor Payroll & 100% Compensation Transparency',
      description: 'Eliminate stressful month-end spreadsheets: automatically compute shift pay from verified attendance rosters, sales commissions, and private splits in one click.',
      category: 'Members & Growth',
      heroBadge: 'Team & Payroll',
      keyStats: [
        {
          value: '1 click',
          label: 'Consolidated payroll generation speed'
        },
        {
          value: '100%',
          label: 'Roster-verified shift compensation accuracy'
        },
        {
          value: '0',
          label: 'Disputes or discrepancies over teacher pay'
        }
      ],
      deepDives: [
        {
          title: 'Discipline-Specific Compensation Formulas',
          description: 'Configure base shift rates, headcount bonuses per student, tier-based splits, or private training commissions.',
          bullets: [
            'Accurately attributes sub wages to the verified substitute teacher',
            'Auto-credits membership sales commissions to the closing consultant',
            'Delivers itemized digital payslips directly to instructor mobile apps'
          ],
          metric: 'Saves 90% of monthly payroll accounting time'
        }
      ],
      benefits: [
        {
          title: 'Retain Top Teaching Talent',
          description: 'Transparent, prompt payment calculations build trust and loyalty with your most valued instructors.'
        },
        {
          title: 'Eliminate Payroll Leakage',
          description: 'Shift pay calculates strictly from completed sessions with verified attendance, ending ghost shifts.'
        }
      ],
      faqs: [
        {
          question: 'How are instructor substitutions handled on payroll?',
          answer: 'When an instructor substitutes a session, the system automatically routes the shift wage to the substitute teacher record.'
        }
      ]
    }
  },
  'performance-dashboard': {
    slug: 'performance-dashboard',
    title: 'Báo Cáo & Phân Tích',
    subtitle: 'Số liệu trực quan, ra quyết định chuẩn',
    tagline: 'Báo cáo doanh thu, sĩ số và công suất phòng tập trực quan theo thời gian thực',
    headline: 'Báo Cáo Tài Chính & Phân Tích Hiệu Suất Studio Thời Gian Thực',
    description: 'Nắm trọn sức khỏe kinh doanh của studio: biểu đồ doanh thu theo thời gian thực, tỷ lệ lấp đầy phòng tập từng khung giờ, phân tích dòng tiền và dự báo xu hướng phát triển.',
    category: 'Nền tảng & Mở rộng',
    heroBadge: 'Báo cáo & Phân tích',
    keyStats: [
      {
        value: 'Real-time',
        label: 'Dữ liệu doanh thu cập nhật tức thời'
      },
      {
        value: '15+',
        label: 'Biểu đồ phân tích tài chính chuyên sâu'
      },
      {
        value: '100%',
        label: 'Chính xác dòng tiền thực thu thực chi'
      }
    ],
    deepDives: [
      {
        title: 'Phân tích công suất phòng theo khung giờ',
        description: 'Xác định chính xác các khung giờ vàng kín chỗ và những khung giờ thấp điểm vắng khách để điều chỉnh lịch học và giá vé phù hợp.',
        bullets: [
          'Biểu đồ nhiệt thể hiện mật độ học viên theo ngày và giờ',
          'Đo lường mức độ thu hút học viên của từng giảng viên',
          'So sánh tăng trưởng doanh thu so với cùng kỳ tháng trước'
        ],
        metric: 'Tăng 30% hiệu quả khai thác phòng tập'
      }
    ],
    benefits: [
      {
        title: 'Ra quyết định dựa trên số liệu',
        description: 'Không còn phỏng đoán hay cảm tính: mọi quyết định mở thêm lớp hay tuyển thêm HLV đều có số liệu thực tế chứng minh.'
      },
      {
        title: 'Kiểm soát dòng tiền chặt chẽ',
        description: 'Báo cáo rõ ràng giữa doanh thu ghi nhận và số buổi chưa sử dụng của học viên để đảm bảo an toàn tài chính.'
      }
    ],
    faqs: [
      {
        question: 'Tôi có thể xuất báo cáo ra file Excel để làm việc với kế toán không?',
        answer: 'Có. Tất cả các báo cáo doanh thu, danh sách học viên và bảng lương đều có thể xuất ra file Excel chuẩn chỉ với 1 cú nhấp chuột.'
      }
    ],
    vi: {
      slug: 'performance-dashboard',
      title: 'Báo Cáo & Phân Tích',
      subtitle: 'Số liệu trực quan, ra quyết định chuẩn',
      tagline: 'Báo cáo doanh thu, sĩ số và công suất phòng tập trực quan theo thời gian thực',
      headline: 'Báo Cáo Tài Chính & Phân Tích Hiệu Suất Studio Thời Gian Thực',
      description: 'Nắm trọn sức khỏe kinh doanh của studio: biểu đồ doanh thu theo thời gian thực, tỷ lệ lấp đầy phòng tập từng khung giờ, phân tích dòng tiền và dự báo xu hướng phát triển.',
      category: 'Nền tảng & Mở rộng',
      heroBadge: 'Báo cáo & Phân tích',
      keyStats: [
        {
          value: 'Real-time',
          label: 'Dữ liệu doanh thu cập nhật tức thời'
        },
        {
          value: '15+',
          label: 'Biểu đồ phân tích tài chính chuyên sâu'
        },
        {
          value: '100%',
          label: 'Chính xác dòng tiền thực thu thực chi'
        }
      ],
      deepDives: [
        {
          title: 'Phân tích công suất phòng theo khung giờ',
          description: 'Xác định chính xác các khung giờ vàng kín chỗ và những khung giờ thấp điểm vắng khách để điều chỉnh lịch học và giá vé phù hợp.',
          bullets: [
            'Biểu đồ nhiệt thể hiện mật độ học viên theo ngày và giờ',
            'Đo lường mức độ thu hút học viên của từng giảng viên',
            'So sánh tăng trưởng doanh thu so với cùng kỳ tháng trước'
          ],
          metric: 'Tăng 30% hiệu quả khai thác phòng tập'
        }
      ],
      benefits: [
        {
          title: 'Ra quyết định dựa trên số liệu',
          description: 'Không còn phỏng đoán hay cảm tính: mọi quyết định mở thêm lớp hay tuyển thêm HLV đều có số liệu thực tế chứng minh.'
        },
        {
          title: 'Kiểm soát dòng tiền chặt chẽ',
          description: 'Báo cáo rõ ràng giữa doanh thu ghi nhận và số buổi chưa sử dụng của học viên để đảm bảo an toàn tài chính.'
        }
      ],
      faqs: [
        {
          question: 'Tôi có thể xuất báo cáo ra file Excel để làm việc với kế toán không?',
          answer: 'Có. Tất cả các báo cáo doanh thu, danh sách học viên và bảng lương đều có thể xuất ra file Excel chuẩn chỉ với 1 cú nhấp chuột.'
        }
      ]
    },
    en: {
      slug: 'performance-dashboard',
      title: 'Reports & Analytics',
      subtitle: 'Real-time business clarity',
      tagline: 'Real-time revenue, attendance trends, and studio performance insights',
      headline: 'Real-Time Financial Reporting & Studio Performance Analytics',
      description: 'Command your studio financial health: real-time gross revenue tracking, class occupancy heatmaps, cash flow projections, and data-driven member retention forecasts.',
      category: 'Platform & Scale',
      heroBadge: 'Reports & Analytics',
      keyStats: [
        {
          value: 'Real-time',
          label: 'Live revenue updates on every checkout'
        },
        {
          value: '15+',
          label: 'Comprehensive financial analytics views'
        },
        {
          value: '100%',
          label: 'Audited cash flow and deferred revenue tracking'
        }
      ],
      deepDives: [
        {
          title: 'Time-Slot Room Utilization Heatmaps',
          description: 'Pinpoint peak sell-out hours and under-utilized off-peak slots to optimize your timetable and pricing strategy.',
          bullets: [
            'Visual room occupancy heatmaps by day and hour',
            'Instructor draw analytics comparing fill rates and student retention',
            'Month-over-month comparative growth benchmarks'
          ],
          metric: 'Increases studio floor asset efficiency by 30%'
        }
      ],
      benefits: [
        {
          title: 'Data-Driven Decisions',
          description: 'Eliminate guesswork: validate timetable expansions, equipment purchases, and hiring with real studio performance data.'
        },
        {
          title: 'Audited Deferred Revenue',
          description: 'Clearly differentiate between earned revenue and unearned package balances to preserve financial prudence.'
        }
      ],
      faqs: [
        {
          question: 'Can reports be exported to Excel for accounting audits?',
          answer: 'Yes. All revenue reports, tax summaries, member rosters, and payroll sheets export cleanly to Excel with one click.'
        }
      ]
    }
  },
  'branded-app': {
    slug: 'branded-app',
    title: 'Ứng Dụng Thương Hiệu Riêng',
    subtitle: 'Mang trọn bản sắc studio của bạn',
    tagline: 'Ứng dụng di động iOS & Android mang nhận diện logo và màu sắc riêng của studio',
    headline: 'Sở Hữu Ứng Dụng Di Động Riêng Mang Thương Hiệu Studio Của Bạn',
    description: 'Nâng tầm vị thế studio của bạn trên App Store và Google Play: ứng dụng di động riêng biệt mang logo, màu sắc thương hiệu và biểu tượng riêng giúp học viên gắn kết tuyệt đối.',
    category: 'Nền tảng & Mở rộng',
    heroBadge: 'Ứng dụng thương hiệu riêng',
    keyStats: [
      {
        value: '100%',
        label: 'Nhận diện thương hiệu riêng của studio'
      },
      {
        value: '4.9★',
        label: 'Đánh giá trung bình từ học viên trên App Store'
      },
      {
        value: '3x',
        label: 'Tần suất học viên mở ứng dụng mỗi tuần'
      }
    ],
    deepDives: [
      {
        title: 'Trải nghiệm chuẩn phong cách thương hiệu',
        description: 'Từ biểu tượng ứng dụng trên màn hình điện thoại, màu sắc chủ đạo đến hình ảnh banner đều thể hiện phong cách riêng biệt của studio bạn.',
        bullets: [
          'Có mặt chính thức trên cả hai kho ứng dụng iOS và Android',
          'Gửi thông báo đẩy không giới hạn tới toàn bộ học viên',
          'Đặt lịch học và quét mã QR điểm danh siêu mượt mà'
        ],
        metric: 'Tăng gấp 3 lần mức độ gắn kết của học viên với studio'
      }
    ],
    benefits: [
      {
        title: 'Đẳng cấp thương hiệu vượt trội',
        description: 'Khẳng định vị thế chuyên nghiệp hàng đầu, khác biệt hoàn toàn so với các phòng tập thông thường dùng chung app nền tảng.'
      },
      {
        title: 'Kênh kết nối trực tiếp với học viên',
        description: 'Gửi thông báo ưu đãi và tin tức mới nhất thẳng vào màn hình khóa của học viên hoàn toàn miễn phí.'
      }
    ],
    faqs: [
      {
        question: 'Thời gian phát hành ứng dụng riêng mất bao lâu?',
        answer: 'Đội ngũ kỹ thuật của STUVIN sẽ hỗ trợ hoàn thiện thiết kế và đưa ứng dụng lên App Store & Google Play trong vòng 7 đến 14 ngày làm việc.'
      }
    ],
    vi: {
      slug: 'branded-app',
      title: 'Ứng Dụng Thương Hiệu Riêng',
      subtitle: 'Mang trọn bản sắc studio của bạn',
      tagline: 'Ứng dụng di động iOS & Android mang nhận diện logo và màu sắc riêng của studio',
      headline: 'Sở Hữu Ứng Dụng Di Động Riêng Mang Thương Hiệu Studio Của Bạn',
      description: 'Nâng tầm vị thế studio của bạn trên App Store và Google Play: ứng dụng di động riêng biệt mang logo, màu sắc thương hiệu và biểu tượng riêng giúp học viên gắn kết tuyệt đối.',
      category: 'Nền tảng & Mở rộng',
      heroBadge: 'Ứng dụng thương hiệu riêng',
      keyStats: [
        {
          value: '100%',
          label: 'Nhận diện thương hiệu riêng của studio'
        },
        {
          value: '4.9★',
          label: 'Đánh giá trung bình từ học viên trên App Store'
        },
        {
          value: '3x',
          label: 'Tần suất học viên mở ứng dụng mỗi tuần'
        }
      ],
      deepDives: [
        {
          title: 'Trải nghiệm chuẩn phong cách thương hiệu',
          description: 'Từ biểu tượng ứng dụng trên màn hình điện thoại, màu sắc chủ đạo đến hình ảnh banner đều thể hiện phong cách riêng biệt của studio bạn.',
          bullets: [
            'Có mặt chính thức trên cả hai kho ứng dụng iOS và Android',
            'Gửi thông báo đẩy không giới hạn tới toàn bộ học viên',
            'Đặt lịch học và quét mã QR điểm danh siêu mượt mà'
          ],
          metric: 'Tăng gấp 3 lần mức độ gắn kết của học viên với studio'
        }
      ],
      benefits: [
        {
          title: 'Đẳng cấp thương hiệu vượt trội',
          description: 'Khẳng định vị thế chuyên nghiệp hàng đầu, khác biệt hoàn toàn so với các phòng tập thông thường dùng chung app nền tảng.'
        },
        {
          title: 'Kênh kết nối trực tiếp với học viên',
          description: 'Gửi thông báo ưu đãi và tin tức mới nhất thẳng vào màn hình khóa của học viên hoàn toàn miễn phí.'
        }
      ],
      faqs: [
        {
          question: 'Thời gian phát hành ứng dụng riêng mất bao lâu?',
          answer: 'Đội ngũ kỹ thuật của STUVIN sẽ hỗ trợ hoàn thiện thiết kế và đưa ứng dụng lên App Store & Google Play trong vòng 7 đến 14 ngày làm việc.'
        }
      ]
    },
    en: {
      slug: 'branded-app',
      title: 'Branded Member Mobile App',
      subtitle: 'Your studio brand in their pocket',
      tagline: 'Custom iOS & Android mobile apps tailored to your studio brand identity',
      headline: 'Your Studio Own Custom Branded App on iOS & Android',
      description: 'Elevate your studio presence on the App Store and Google Play: standalone mobile apps customized with your studio logo, color palette, and iconography for unmatched brand loyalty.',
      category: 'Platform & Scale',
      heroBadge: 'Branded Member App',
      keyStats: [
        {
          value: '100%',
          label: 'Customized to your studio brand identity'
        },
        {
          value: '4.9★',
          label: 'Average member rating across app stores'
        },
        {
          value: '3x',
          label: 'Weekly app opening frequency per student'
        }
      ],
      deepDives: [
        {
          title: 'Bespoke Brand Identity Experience',
          description: 'From the home screen app icon to splash animations and room photography, the entire experience celebrates your studio brand.',
          bullets: [
            'Published officially under your studio developer account on iOS and Android',
            'Unlimited free push notifications delivered straight to lock screens',
            'Seamless spot booking and rapid 1-tap QR check-in workflows'
          ],
          metric: 'Triples weekly student engagement touchpoints'
        }
      ],
      benefits: [
        {
          title: 'Prestigious Brand Standing',
          description: 'Distinguish your boutique concept from competitors relying on generic marketplace directory apps.'
        },
        {
          title: 'Direct Direct-to-Consumer Channel',
          description: 'Send promotional drops and studio updates directly to student lock screens without algorithm limitations.'
        }
      ],
      faqs: [
        {
          question: 'How long does it take to publish our custom branded app?',
          answer: 'Our mobile deployment engineers prepare assets and submit your app to Apple and Google review within 7 to 14 business days.'
        }
      ]
    }
  },
  sales: {
    slug: 'sales',
    title: 'Bán Lẻ Tại Quầy',
    subtitle: 'Bán phụ kiện & đồ tập nhanh gọn',
    tagline: 'Quầy bán lẻ tại chỗ, quản lý kho phụ kiện, thảm tập và nước uống tiện lợi',
    headline: 'Bán Hàng Tại Quầy Lễ Tân & Tối Ưu Hóa Nguồn Thu Phụ Trợ',
    description: 'Giao diện thu ngân tối ưu cho màn hình cảm ứng tại quầy: bán thẻ tập, nước điện giải, trang phục và phụ kiện thể thao chỉ trong 5 giây với thanh toán VietQR động.',
    category: 'Nền tảng & Mở rộng',
    heroBadge: 'Bán lẻ tại quầy',
    keyStats: [
      {
        value: '5 giây',
        label: 'Thời gian tạo đơn và thanh toán tại quầy'
      },
      {
        value: '+25%',
        label: 'Tăng trưởng doanh thu từ bán lẻ phụ kiện'
      },
      {
        value: '100%',
        label: 'Khớp số liệu tồn kho theo thời gian thực'
      }
    ],
    deepDives: [
      {
        title: 'Giao diện thu ngân màn hình cảm ứng siêu tốc',
        description: 'Thiết kế trực quan cho nhân viên tiếp đón: chọn sản phẩm nhanh, áp dụng mã giảm giá và in hóa đơn nhiệt chỉ với vài thao tác.',
        bullets: [
          'Hỗ trợ máy quét mã vạch và máy in hóa đơn nhiệt',
          'Thanh toán kết hợp nhiều hình thức: tiền mặt, chuyển khoản VietQR',
          'Tự động trừ tồn kho ngay khi giao dịch hoàn tất'
        ],
        metric: 'Tăng 25% doanh số các mặt hàng nước uống và đồ tập'
      }
    ],
    benefits: [
      {
        title: 'Tận dụng lưu lượng khách hàng',
        description: 'Biến quầy tiếp đón thành một điểm bán hàng sinh lời cao từ thảm tập, đồ uống và trang phục tập luyện.'
      },
      {
        title: 'Chống thất thoát hàng hóa',
        description: 'Kiểm kê kho hàng định kỳ nhanh chóng, quản lý chặt chẽ số lượng nhập xuất tồn của từng sản phẩm.'
      }
    ],
    faqs: [
      {
        question: 'Hệ thống có kết nối được với máy in hóa đơn nhiệt không?',
        answer: 'Có. STUVIN tương thích với hầu hết các dòng máy in hóa đơn nhiệt phổ biến trên thị trường qua cổng USB hoặc mạng LAN.'
      }
    ],
    vi: {
      slug: 'sales',
      title: 'Bán Lẻ Tại Quầy',
      subtitle: 'Bán phụ kiện & đồ tập nhanh gọn',
      tagline: 'Quầy bán lẻ tại chỗ, quản lý kho phụ kiện, thảm tập và nước uống tiện lợi',
      headline: 'Bán Hàng Tại Quầy Lễ Tân & Tối Ưu Hóa Nguồn Thu Phụ Trợ',
      description: 'Giao diện thu ngân tối ưu cho màn hình cảm ứng tại quầy: bán thẻ tập, nước điện giải, trang phục và phụ kiện thể thao chỉ trong 5 giây với thanh toán VietQR động.',
      category: 'Nền tảng & Mở rộng',
      heroBadge: 'Bán lẻ tại quầy',
      keyStats: [
        {
          value: '5 giây',
          label: 'Thời gian tạo đơn và thanh toán tại quầy'
        },
        {
          value: '+25%',
          label: 'Tăng trưởng doanh thu từ bán lẻ phụ kiện'
        },
        {
          value: '100%',
          label: 'Khớp số liệu tồn kho theo thời gian thực'
        }
      ],
      deepDives: [
        {
          title: 'Giao diện thu ngân màn hình cảm ứng siêu tốc',
          description: 'Thiết kế trực quan cho nhân viên tiếp đón: chọn sản phẩm nhanh, áp dụng mã giảm giá và in hóa đơn nhiệt chỉ với vài thao tác.',
          bullets: [
            'Hỗ trợ máy quét mã vạch và máy in hóa đơn nhiệt',
            'Thanh toán kết hợp nhiều hình thức: tiền mặt, chuyển khoản VietQR',
            'Tự động trừ tồn kho ngay khi giao dịch hoàn tất'
          ],
          metric: 'Tăng 25% doanh số các mặt hàng nước uống và đồ tập'
        }
      ],
      benefits: [
        {
          title: 'Tận dụng lưu lượng khách hàng',
          description: 'Biến quầy tiếp đón thành một điểm bán hàng sinh lời cao từ thảm tập, đồ uống và trang phục tập luyện.'
        },
        {
          title: 'Chống thất thoát hàng hóa',
          description: 'Kiểm kê kho hàng định kỳ nhanh chóng, quản lý chặt chẽ số lượng nhập xuất tồn của từng sản phẩm.'
        }
      ],
      faqs: [
        {
          question: 'Hệ thống có kết nối được với máy in hóa đơn nhiệt không?',
          answer: 'Có. STUVIN tương thích với hầu hết các dòng máy in hóa đơn nhiệt phổ biến trên thị trường qua cổng USB hoặc mạng LAN.'
        }
      ]
    },
    en: {
      slug: 'sales',
      title: 'Studio Sales & Front-Desk POS',
      subtitle: 'Fast retail sales, seamless inventory',
      tagline: 'In-studio POS, merchandise, and retail concessions management',
      headline: 'High-Speed Front-Desk POS & Ancillary Retail Revenue',
      description: 'A touch-optimized point-of-sale interface for your front desk: sell memberships, smoothies, apparel, and practice props in 5 seconds with dynamic VietQR checkout.',
      category: 'Platform & Scale',
      heroBadge: 'Studio Sales & POS',
      keyStats: [
        {
          value: '5 sec',
          label: 'Front-desk transaction checkout speed'
        },
        {
          value: '+25%',
          label: 'Retail and merchandise revenue boost'
        },
        {
          value: '100%',
          label: 'Real-time inventory synchronization'
        }
      ],
      deepDives: [
        {
          title: 'Touch-Optimized Front-Desk Register',
          description: 'Fast workflow for reception staff: tap items, apply promotional discounts, and print receipts in seconds.',
          bullets: [
            'Compatible with standard barcode scanners and thermal receipt printers',
            'Supports split payments: cash, bank transfers, and member credit accounts',
            'Automatically updates inventory stock levels upon checkout'
          ],
          metric: 'Drives 25% incremental revenue from retail concessions'
        }
      ],
      benefits: [
        {
          title: 'Monetize Studio Foot Traffic',
          description: 'Transform your reception area into a lucrative boutique retail store for apparel, water, and accessories.'
        },
        {
          title: 'Inventory Loss Prevention',
          description: 'Conduct rapid stock takes and track inventory turnover across categories to prevent stock shrinkage.'
        }
      ],
      faqs: [
        {
          question: 'Does STUVIN support standard thermal receipt printers?',
          answer: 'Yes. STUVIN connects seamlessly with standard thermal receipt printers and cash drawers via USB or local network.'
        }
      ]
    }
  },
  integrations: {
    slug: 'integrations',
    title: 'Tích Hợp Hệ Thống',
    subtitle: 'Kết nối linh hoạt, đồng bộ thông suốt',
    tagline: 'Kết nối linh hoạt với ngân hàng, Zalo ZNS, cổng từ và phần mềm kế toán',
    headline: 'Kết Nối Linh Hoạt Với Toàn Bộ Hệ Sinh Thái Công Nghệ',
    description: 'Đồng bộ hóa dữ liệu thông suốt: kết nối tài khoản ngân hàng đối soát tự động, gửi tin Zalo chính danh, tích hợp khóa cửa từ và đồng bộ dữ liệu kế toán chuẩn mực.',
    category: 'Nền tảng & Mở rộng',
    heroBadge: 'Tích hợp hệ thống',
    keyStats: [
      {
        value: '20+',
        label: 'Cổng tích hợp sẵn sàng kết nối'
      },
      {
        value: '99.9%',
        label: 'Độ ổn định kết nối hệ thống'
      },
      {
        value: '0',
        label: 'Độ trễ khi đồng bộ dữ liệu ngân hàng'
      }
    ],
    deepDives: [
      {
        title: 'Kết nối ngân hàng đối soát tự động',
        description: 'Hỗ trợ kết nối với hầu hết các ngân hàng lớn tại Việt Nam qua VietQR và cổng trung gian thanh toán uy tín.',
        bullets: [
          'Tự động nhận diện biến động số dư tài khoản ngân hàng',
          'Kích hoạt thẻ tập cho học viên chỉ sau 2 giây',
          'Tuyệt đối an toàn và bảo mật thông tin tài khoản'
        ],
        metric: 'Loại bỏ hoàn toàn công việc đối chiếu thủ công'
      }
    ],
    benefits: [
      {
        title: 'Vận hành không gián đoạn',
        description: 'Mọi dữ liệu từ thanh toán, điểm danh đến thông báo đều liên kết chặt chẽ tạo thành một thể thống nhất.'
      }
    ],
    faqs: [
      {
        question: 'Studio có cần phải có nhân sự IT để cài đặt tích hợp không?',
        answer: 'Không cần. Đội ngũ chuyên gia kỹ thuật của STUVIN sẽ hỗ trợ cấu hình và kết nối toàn bộ hệ thống cho bạn từ A đến Z.'
      }
    ],
    vi: {
      slug: 'integrations',
      title: 'Tích Hợp Hệ Thống',
      subtitle: 'Kết nối linh hoạt, đồng bộ thông suốt',
      tagline: 'Kết nối linh hoạt với ngân hàng, Zalo ZNS, cổng từ và phần mềm kế toán',
      headline: 'Kết Nối Linh Hoạt Với Toàn Bộ Hệ Sinh Thái Công Nghệ',
      description: 'Đồng bộ hóa dữ liệu thông suốt: kết nối tài khoản ngân hàng đối soát tự động, gửi tin Zalo chính danh, tích hợp khóa cửa từ và đồng bộ dữ liệu kế toán chuẩn mực.',
      category: 'Nền tảng & Mở rộng',
      heroBadge: 'Tích hợp hệ thống',
      keyStats: [
        {
          value: '20+',
          label: 'Cổng tích hợp sẵn sàng kết nối'
        },
        {
          value: '99.9%',
          label: 'Độ ổn định kết nối hệ thống'
        },
        {
          value: '0',
          label: 'Độ trễ khi đồng bộ dữ liệu ngân hàng'
        }
      ],
      deepDives: [
        {
          title: 'Kết nối ngân hàng đối soát tự động',
          description: 'Hỗ trợ kết nối với hầu hết các ngân hàng lớn tại Việt Nam qua VietQR và cổng trung gian thanh toán uy tín.',
          bullets: [
            'Tự động nhận diện biến động số dư tài khoản ngân hàng',
            'Kích hoạt thẻ tập cho học viên chỉ sau 2 giây',
            'Tuyệt đối an toàn và bảo mật thông tin tài khoản'
          ],
          metric: 'Loại bỏ hoàn toàn công việc đối chiếu thủ công'
        }
      ],
      benefits: [
        {
          title: 'Vận hành không gián đoạn',
          description: 'Mọi dữ liệu từ thanh toán, điểm danh đến thông báo đều liên kết chặt chẽ tạo thành một thể thống nhất.'
        }
      ],
      faqs: [
        {
          question: 'Studio có cần phải có nhân sự IT để cài đặt tích hợp không?',
          answer: 'Không cần. Đội ngũ chuyên gia kỹ thuật của STUVIN sẽ hỗ trợ cấu hình và kết nối toàn bộ hệ thống cho bạn từ A đến Z.'
        }
      ]
    },
    en: {
      slug: 'integrations',
      title: 'Platform Integrations',
      subtitle: 'Seamless connectivity, unified ecosystem',
      tagline: 'Seamless connections with banks, messaging channels, and door access',
      headline: 'Seamless Integrations with Your Everyday Business Tools',
      description: 'Harmonize your studio software stack: direct bank payment webhooks, official Zalo messaging, door access hardware, and accounting export sync.',
      category: 'Platform & Scale',
      heroBadge: 'Integrations',
      keyStats: [
        {
          value: '20+',
          label: 'Pre-built native integrations ready to use'
        },
        {
          value: '99.9%',
          label: 'Platform uptime and webhook delivery reliability'
        },
        {
          value: '0',
          label: 'Latency in bank transfer reconciliation'
        }
      ],
      deepDives: [
        {
          title: 'Automated Bank Reconciliation Webhooks',
          description: 'Direct integration with major banking partners in Vietnam via VietQR dynamic payment standards.',
          bullets: [
            'Detects inbound bank deposits automatically within seconds',
            'Activates member passes and credits instantaneously',
            'Enterprise-grade security and bank-level data encryption'
          ],
          metric: '100% elimination of manual bank reconciliation'
        }
      ],
      benefits: [
        {
          title: 'Unified Operating Flow',
          description: 'Connect reservations, payments, access gates, and notifications into a single synchronized workflow.'
        }
      ],
      faqs: [
        {
          question: 'Do we need in-house IT engineers to configure integrations?',
          answer: 'No. STUVIN dedicated implementation specialists configure and test all hardware and payment integrations for you.'
        }
      ]
    }
  },
  'customer-service': {
    slug: 'customer-service',
    title: 'Chăm Sóc Khách Hàng',
    subtitle: 'Hỗ trợ tận tâm, đồng hành lâu dài',
    tagline: 'Hộp thư tập trung, giải đáp thắc mắc và chăm sóc học viên đa kênh',
    headline: 'Hộp Thư Hỗ Trợ Đa Kênh & Chăm Sóc Hội Viên Tận Tâm',
    description: 'Gom toàn bộ tin nhắn từ Fanpage, Zalo, ứng dụng di động về một màn hình duy nhất giúp nhân viên tiếp đón phản hồi nhanh chóng, không bao giờ bỏ sót yêu cầu của học viên.',
    category: 'Nền tảng & Mở rộng',
    heroBadge: 'Chăm sóc khách hàng',
    keyStats: [
      {
        value: '< 5 phút',
        label: 'Thời gian phản hồi thắc mắc của học viên'
      },
      {
        value: '100%',
        label: 'Tin nhắn từ mọi kênh được gom về 1 nơi'
      },
      {
        value: '98%',
        label: 'Mức độ hài lòng của hội viên khi được hỗ trợ'
      }
    ],
    deepDives: [
      {
        title: 'Hộp thư hội thoại tập trung',
        description: 'Nhân viên có thể trả lời thắc mắc của học viên từ Zalo, Facebook và ứng dụng trên cùng một giao diện làm việc.',
        bullets: [
          'Xem ngay thông tin gói thẻ của học viên khi đang trò chuyện',
          'Hỗ trợ đổi lịch học hoặc bảo lưu thẻ trực tiếp trong cuộc chat',
          'Phân công nhân viên phụ trách từng hội thoại dễ dàng'
        ],
        metric: 'Tăng gấp đôi tốc độ xử lý yêu cầu của học viên'
      }
    ],
    benefits: [
      {
        title: 'Không bỏ sót học viên',
        description: 'Mọi tin nhắn đều được lưu trữ và nhắc nhở phản hồi, tạo trải nghiệm dịch vụ khách hàng xuất sắc.'
      }
    ],
    faqs: [
      {
        question: 'Nhân viên có xem được lịch sử tập khi đang chat với học viên không?',
        answer: 'Có. Cửa sổ chat hiển thị đầy đủ thông tin: gói thẻ hiện tại, số buổi còn lại và buổi tập gần nhất của học viên.'
      }
    ],
    vi: {
      slug: 'customer-service',
      title: 'Chăm Sóc Khách Hàng',
      subtitle: 'Hỗ trợ tận tâm, đồng hành lâu dài',
      tagline: 'Hộp thư tập trung, giải đáp thắc mắc và chăm sóc học viên đa kênh',
      headline: 'Hộp Thư Hỗ Trợ Đa Kênh & Chăm Sóc Hội Viên Tận Tâm',
      description: 'Gom toàn bộ tin nhắn từ Fanpage, Zalo, ứng dụng di động về một màn hình duy nhất giúp nhân viên tiếp đón phản hồi nhanh chóng, không bao giờ bỏ sót yêu cầu của học viên.',
      category: 'Nền tảng & Mở rộng',
      heroBadge: 'Chăm sóc khách hàng',
      keyStats: [
        {
          value: '< 5 phút',
          label: 'Thời gian phản hồi thắc mắc của học viên'
        },
        {
          value: '100%',
          label: 'Tin nhắn từ mọi kênh được gom về 1 nơi'
        },
        {
          value: '98%',
          label: 'Mức độ hài lòng của hội viên khi được hỗ trợ'
        }
      ],
      deepDives: [
        {
          title: 'Hộp thư hội thoại tập trung',
          description: 'Nhân viên có thể trả lời thắc mắc của học viên từ Zalo, Facebook và ứng dụng trên cùng một giao diện làm việc.',
          bullets: [
            'Xem ngay thông tin gói thẻ của học viên khi đang trò chuyện',
            'Hỗ trợ đổi lịch học hoặc bảo lưu thẻ trực tiếp trong cuộc chat',
            'Phân công nhân viên phụ trách từng hội thoại dễ dàng'
          ],
          metric: 'Tăng gấp đôi tốc độ xử lý yêu cầu của học viên'
        }
      ],
      benefits: [
        {
          title: 'Không bỏ sót học viên',
          description: 'Mọi tin nhắn đều được lưu trữ và nhắc nhở phản hồi, tạo trải nghiệm dịch vụ khách hàng xuất sắc.'
        }
      ],
      faqs: [
        {
          question: 'Nhân viên có xem được lịch sử tập khi đang chat với học viên không?',
          answer: 'Có. Cửa sổ chat hiển thị đầy đủ thông tin: gói thẻ hiện tại, số buổi còn lại và buổi tập gần nhất của học viên.'
        }
      ]
    },
    en: {
      slug: 'customer-service',
      title: 'Member Service & Unified Inbox',
      subtitle: 'Thoughtful hospitality, faster resolutions',
      tagline: 'Unified team inbox, multi-channel messaging, and hospitality support',
      headline: 'Unified Member Communications & Elite Hospitality Care',
      description: 'Centralize student conversations from messaging channels, social media, and in-app requests into one inbox so your team resolves questions swiftly without missing inquiries.',
      category: 'Platform & Scale',
      heroBadge: 'Member Service',
      keyStats: [
        {
          value: '< 5 min',
          label: 'Average member question response time'
        },
        {
          value: '100%',
          label: 'Multi-channel conversations consolidated'
        },
        {
          value: '98%',
          label: 'Member satisfaction rating upon support resolution'
        }
      ],
      deepDives: [
        {
          title: 'Unified Team Conversation Inbox',
          description: 'Manage messages across mobile apps, social channels, and SMS within a single shared staff inbox.',
          bullets: [
            'View active membership passes and attendance history beside chats',
            'Reschedule classes or process holds directly from the conversation window',
            'Assign conversations to specific receptionists or managers seamlessly'
          ],
          metric: 'Doubles inquiry resolution speed'
        }
      ],
      benefits: [
        {
          title: 'Never Drop a Student Question',
          description: 'Ensure every member inquiry receives prompt, warm, and professional resolution.'
        }
      ],
      faqs: [
        {
          question: 'Can staff see student membership status while chatting?',
          answer: 'Yes. The chat pane displays active packages, remaining credits, and recent class attendance side-by-side.'
        }
      ]
    }
  },
  'stuvin-api': {
    slug: 'stuvin-api',
    title: 'Cổng Kết Nối API STUVIN',
    subtitle: 'Mở rộng không giới hạn cho chuỗi lớn',
    tagline: 'API mở dành cho chuỗi studio đa cơ sở, đối tác kỹ thuật và hệ thống lớn',
    headline: 'Cổng Kết Nối API Hiện Đại Dành Cho Doanh Nghiệp & Chuỗi Lớn',
    description: 'Khả năng tùy biến và tích hợp sâu: kết nối hệ thống kế toán doanh nghiệp, phần mềm nhân sự tập trung, ứng dụng di động tự phát triển qua bộ API và Webhook chuẩn mực.',
    category: 'Nền tảng & Mở rộng',
    heroBadge: 'Cổng API mở rộng',
    keyStats: [
      {
        value: 'RESTful',
        label: 'Kiến trúc API chuẩn mực và bảo mật'
      },
      {
        value: '< 100ms',
        label: 'Tốc độ phản hồi trung bình của API'
      },
      {
        value: '100%',
        label: 'Hỗ trợ Webhooks sự kiện thời gian thực'
      }
    ],
    deepDives: [
      {
        title: 'Bộ tài liệu API chi tiết và dễ sử dụng',
        description: 'Cung cấp đầy đủ các API về quản lý học viên, lịch học, đặt chỗ và thanh toán kèm tài liệu hướng dẫn trực quan.',
        bullets: [
          'Bảo mật dữ liệu với xác thực mã khóa API an toàn',
          'Webhooks thông báo tức thì khi có đặt chỗ hoặc thanh toán mới',
          'Hỗ trợ kỹ thuật chuyên sâu từ đội ngũ kỹ sư STUVIN'
        ],
        metric: 'Giảm 70% thời gian tích hợp hệ thống cho doanh nghiệp'
      }
    ],
    benefits: [
      {
        title: 'Tùy biến không giới hạn',
        description: 'Cho phép các chuỗi lớn xây dựng những tính năng độc quyền phù hợp với đặc thù kinh doanh riêng.'
      }
    ],
    faqs: [
      {
        question: 'Gói dịch vụ nào của STUVIN được mở cổng kết nối API?',
        answer: 'Cổng API được cung cấp cho các khách hàng sử dụng gói Scale hoặc các chuỗi nhượng quyền đa cơ sở.'
      }
    ],
    vi: {
      slug: 'stuvin-api',
      title: 'Cổng Kết Nối API STUVIN',
      subtitle: 'Mở rộng không giới hạn cho chuỗi lớn',
      tagline: 'API mở dành cho chuỗi studio đa cơ sở, đối tác kỹ thuật và hệ thống lớn',
      headline: 'Cổng Kết Nối API Hiện Đại Dành Cho Doanh Nghiệp & Chuỗi Lớn',
      description: 'Khả năng tùy biến và tích hợp sâu: kết nối hệ thống kế toán doanh nghiệp, phần mềm nhân sự tập trung, ứng dụng di động tự phát triển qua bộ API và Webhook chuẩn mực.',
      category: 'Nền tảng & Mở rộng',
      heroBadge: 'Cổng API mở rộng',
      keyStats: [
        {
          value: 'RESTful',
          label: 'Kiến trúc API chuẩn mực và bảo mật'
        },
        {
          value: '< 100ms',
          label: 'Tốc độ phản hồi trung bình của API'
        },
        {
          value: '100%',
          label: 'Hỗ trợ Webhooks sự kiện thời gian thực'
        }
      ],
      deepDives: [
        {
          title: 'Bộ tài liệu API chi tiết và dễ sử dụng',
          description: 'Cung cấp đầy đủ các API về quản lý học viên, lịch học, đặt chỗ và thanh toán kèm tài liệu hướng dẫn trực quan.',
          bullets: [
            'Bảo mật dữ liệu với xác thực mã khóa API an toàn',
            'Webhooks thông báo tức thì khi có đặt chỗ hoặc thanh toán mới',
            'Hỗ trợ kỹ thuật chuyên sâu từ đội ngũ kỹ sư STUVIN'
          ],
          metric: 'Giảm 70% thời gian tích hợp hệ thống cho doanh nghiệp'
        }
      ],
      benefits: [
        {
          title: 'Tùy biến không giới hạn',
          description: 'Cho phép các chuỗi lớn xây dựng những tính năng độc quyền phù hợp với đặc thù kinh doanh riêng.'
        }
      ],
      faqs: [
        {
          question: 'Gói dịch vụ nào của STUVIN được mở cổng kết nối API?',
          answer: 'Cổng API được cung cấp cho các khách hàng sử dụng gói Scale hoặc các chuỗi nhượng quyền đa cơ sở.'
        }
      ]
    },
    en: {
      slug: 'stuvin-api',
      title: 'STUVIN Developer API',
      subtitle: 'Limitless scale for enterprise networks',
      tagline: 'Modern developer API & webhooks for multi-location scale',
      headline: 'Modern Developer API & Enterprise Webhooks for Studio Networks',
      description: 'Deep customization and integration capabilities: connect enterprise ERPs, centralized HR payroll systems, or custom branded mobile apps via robust RESTful APIs and real-time Webhooks.',
      category: 'Platform & Scale',
      heroBadge: 'Developer API',
      keyStats: [
        {
          value: 'RESTful',
          label: 'Modern, secure developer API architecture'
        },
        {
          value: '< 100ms',
          label: 'Average API endpoint response latency'
        },
        {
          value: '100%',
          label: 'Real-time webhook event triggers supported'
        }
      ],
      deepDives: [
        {
          title: 'Comprehensive Developer Documentation',
          description: 'Full endpoints covering member records, class schedules, bookings, and payments with interactive documentation.',
          bullets: [
            'Secure API key and role-scoped token authentication',
            'Instant webhook delivery for reservations and successful payments',
            'Dedicated engineering support from STUVIN core developers'
          ],
          metric: 'Cuts enterprise technical integration timelines by 70%'
        }
      ],
      benefits: [
        {
          title: 'Limitless Bespoke Customization',
          description: 'Empowers enterprise studio chains to build custom mobile experiences tailored to distinct business models.'
        }
      ],
      faqs: [
        {
          question: 'Which plans include full Developer API access?',
          answer: 'Full API and webhook access is included in the Scale plan and multi-location enterprise packages.'
        }
      ]
    }
  }
};

export const CUSTOMER_STORIES: CustomerStory[] = [
  {
    id: 'pusw-dance-academy',
    studioName: 'PUSW Dance Academy',
    category: 'dance',
    categoryLabel: 'Dance & Phong cách đường phố',
    location: 'Quận 1, TP. Hồ Chí Minh',
    logoText: 'PUSW',
    founderName: 'Hoàng Minh Quân',
    founderRole: 'Sáng lập & Giám đốc Nghệ thuật',
    headline: 'Tăng trưởng 138% doanh thu và giải phóng 18 giờ xếp lịch mỗi tuần',
    quote: 'Trước đây chúng tôi phải dùng 3 nhân sự chỉ để trả lời tin nhắn đặt lịch nhảy và đối chiếu hóa đơn chuyển khoản. Giờ đây với STUVIN, 100% học viên tự chọn ca và thanh toán VietQR trên ứng dụng, các lớp nhảy chuyên sâu luôn kín chỗ trước 3 ngày!',
    metric1: {
      value: '+138%',
      label: 'Doanh thu năm đầu tiên'
    },
    metric2: {
      value: '18 giờ',
      label: 'Thời gian tiết kiệm mỗi tuần'
    },
    storySummary: 'PUSW Dance Academy là học viện nhảy đường phố hàng đầu TP.HCM với hơn 600 học viên thường xuyên. Việc áp dụng tính năng Hàng chờ và ứng dụng riêng của STUVIN đã giúp studio xóa bỏ tình trạng học viên hủy sát giờ không ai thế chỗ.',
    tags: [
      'Dance Studio',
      'Đặt vị trí sàn',
      'Thanh toán VietQR',
      'Hàng chờ tự động'
    ],
    image: '/images/3-dance.jpg',
    vi: {
      id: 'pusw-dance-academy',
      studioName: 'PUSW Dance Academy',
      category: 'dance',
      categoryLabel: 'Dance & Phong cách đường phố',
      location: 'Quận 1, TP. Hồ Chí Minh',
      logoText: 'PUSW',
      founderName: 'Hoàng Minh Quân',
      founderRole: 'Sáng lập & Giám đốc Nghệ thuật',
      headline: 'Tăng trưởng 138% doanh thu và giải phóng 18 giờ xếp lịch mỗi tuần',
      quote: 'Trước đây chúng tôi phải dùng 3 nhân sự chỉ để trả lời tin nhắn đặt lịch nhảy và đối chiếu hóa đơn chuyển khoản. Giờ đây với STUVIN, 100% học viên tự chọn ca và thanh toán VietQR trên ứng dụng, các lớp nhảy chuyên sâu luôn kín chỗ trước 3 ngày!',
      metric1: {
        value: '+138%',
        label: 'Doanh thu năm đầu tiên'
      },
      metric2: {
        value: '18 giờ',
        label: 'Thời gian tiết kiệm mỗi tuần'
      },
      storySummary: 'PUSW Dance Academy là học viện nhảy đường phố hàng đầu TP.HCM với hơn 600 học viên thường xuyên. Việc áp dụng tính năng Hàng chờ và ứng dụng riêng của STUVIN đã giúp studio xóa bỏ tình trạng học viên hủy sát giờ không ai thế chỗ.',
      tags: [
        'Dance Studio',
        'Đặt vị trí sàn',
        'Thanh toán VietQR',
        'Hàng chờ tự động'
      ]
    },
    en: {
      id: 'pusw-dance-academy',
      studioName: 'PUSW Dance Academy',
      category: 'dance',
      categoryLabel: 'Dance & Street Style',
      location: 'District 1, Ho Chi Minh City',
      logoText: 'PUSW',
      founderName: 'Hoang Minh Quan',
      founderRole: 'Founder & Artistic Director',
      headline: 'Achieved 138% Revenue Growth & Saved 18 Hours of Weekly Scheduling',
      quote: 'We used to need 3 full-time staff members just answering booking messages and checking bank slips. With STUVIN, 100% of dancers book and pay via VietQR on the mobile app, and choreography classes sell out 3 days in advance!',
      metric1: {
        value: '+138%',
        label: 'First-year revenue growth'
      },
      metric2: {
        value: '18 hrs',
        label: 'Admin hours saved weekly'
      },
      storySummary: 'PUSW Dance Academy is a premier street dance academy in Saigon with over 600 active students. Leveraging STUVIN automated waitlist and branded mobile app completely eliminated unfilled spots from late cancellations.',
      tags: [
        'Dance Studio',
        'Spot Booking',
        'VietQR Pay',
        'Waitlist Automation'
      ]
    }
  },
  {
    id: 'ananda-yoga-sanctuary',
    studioName: 'Ananda Yoga Sanctuary',
    category: 'yoga',
    categoryLabel: 'Yoga & Thiền định',
    location: 'Tây Hồ, Hà Nội',
    logoText: 'ANANDA',
    founderName: 'Nguyễn Thị Mai Lan',
    founderRole: 'Bậc thầy Yoga & Chủ sáng lập',
    headline: 'Duy trì 94% tỷ lệ học viên tái ký thẻ năm nhờ trải nghiệm tĩnh tại',
    quote: 'Học viên Yoga cần một không gian thư thái từ lúc mở ứng dụng đặt thảm cho đến khi bước vào phòng tập. STUVIN mang lại trải nghiệm êm đềm không thủ tục phiền hà, giúp học viên cảm thấy gắn kết và trân trọng studio hơn.',
    metric1: {
      value: '94%',
      label: 'Tỷ lệ tái ký thẻ năm'
    },
    metric2: {
      value: '2.4x',
      label: 'Chuyển đổi hội viên dài hạn'
    },
    storySummary: 'Không gian tĩnh lặng tại Ananda Yoga được hỗ trợ bởi hệ thống điểm danh 1 chạm không lời của STUVIN. Học viên chỉ cần quét mã QR ở cửa, thảm tập đã được chuẩn bị sẵn sàng.',
    tags: [
      'Yoga Studio',
      'Điểm danh không lời',
      'Thẻ hội viên năm',
      'Khóa tu tập & Sự kiện'
    ],
    image: '/images/1-yoga.jpg',
    vi: {
      id: 'ananda-yoga-sanctuary',
      studioName: 'Ananda Yoga Sanctuary',
      category: 'yoga',
      categoryLabel: 'Yoga & Thiền định',
      location: 'Tây Hồ, Hà Nội',
      logoText: 'ANANDA',
      founderName: 'Nguyễn Thị Mai Lan',
      founderRole: 'Bậc thầy Yoga & Chủ sáng lập',
      headline: 'Duy trì 94% tỷ lệ học viên tái ký thẻ năm nhờ trải nghiệm tĩnh tại',
      quote: 'Học viên Yoga cần một không gian thư thái từ lúc mở ứng dụng đặt thảm cho đến khi bước vào phòng tập. STUVIN mang lại trải nghiệm êm đềm không thủ tục phiền hà, giúp học viên cảm thấy gắn kết và trân trọng studio hơn.',
      metric1: {
        value: '94%',
        label: 'Tỷ lệ tái ký thẻ năm'
      },
      metric2: {
        value: '2.4x',
        label: 'Chuyển đổi hội viên dài hạn'
      },
      storySummary: 'Không gian tĩnh lặng tại Ananda Yoga được hỗ trợ bởi hệ thống điểm danh 1 chạm không lời của STUVIN. Học viên chỉ cần quét mã QR ở cửa, thảm tập đã được chuẩn bị sẵn sàng.',
      tags: [
        'Yoga Studio',
        'Điểm danh không lời',
        'Thẻ hội viên năm',
        'Khóa tu tập & Sự kiện'
      ]
    },
    en: {
      id: 'ananda-yoga-sanctuary',
      studioName: 'Ananda Yoga Sanctuary',
      category: 'yoga',
      categoryLabel: 'Yoga & Meditation',
      location: 'Tay Ho, Hanoi',
      logoText: 'ANANDA',
      founderName: 'Nguyen Thi Mai Lan',
      founderRole: 'Master Yoga Instructor & Owner',
      headline: 'Maintains 94% Annual Pass Renewals with a Calm, Frictionless Experience',
      quote: 'Yoga practitioners cherish peace of mind from the moment they reserve a mat to when they step into the sanctuary. STUVIN provides an ad-free, clutter-free booking journey that deepens community loyalty.',
      metric1: {
        value: '94%',
        label: 'Annual pass renewal rate'
      },
      metric2: {
        value: '2.4x',
        label: 'Long-term membership conversions'
      },
      storySummary: 'The tranquil atmosphere at Ananda Yoga is preserved by STUVIN silent 1-tap QR check-in kiosk. Students scan at the entrance and their designated practice mat is prepared.',
      tags: [
        'Yoga Studio',
        'Quiet Check-in',
        'Annual Membership',
        'Retreat Events'
      ]
    }
  },
  {
    id: 'linh-pilates-movement',
    studioName: 'Linh Pilates & Movement',
    category: 'pilates',
    categoryLabel: 'Pilates Reformer & Cadillac',
    location: 'Thảo Điền, TP. Thủ Đức',
    logoText: 'LINH PILATES',
    founderName: 'Trần Thảo Linh',
    founderRole: 'Sáng lập & Huấn luyện viên trưởng',
    headline: 'Khai thác 100% công suất 8 máy Reformer, loại bỏ hoàn toàn tình trạng nhầm lịch',
    quote: 'Với 8 máy Reformer đắt đỏ, mỗi giờ máy trống là một khoản lãng phí. Nhờ tính năng chọn số máy trực quan và chính sách hủy muộn chặt chẽ của STUVIN, tỷ lệ lấp đầy máy tập của studio luôn đạt 98% từ sáng đến tối.',
    metric1: {
      value: '98%',
      label: 'Công suất khai thác máy'
    },
    metric2: {
      value: '0',
      label: 'Lịch trùng phòng / nhầm máy'
    },
    storySummary: 'Linh Pilates đã tối ưu hóa toàn bộ lịch kèm 1:1 và lớp nhóm nhỏ 4 người. Học viên có thể tự tra cứu hồ sơ phục hồi cột sống và số buổi còn lại một cách hoàn toàn minh bạch.',
    tags: [
      'Pilates Studio',
      'Chọn vị trí máy',
      'Kèm riêng 1:1',
      'Hồ sơ phục hồi'
    ],
    image: '/images/6-cadillac-stretch.jpg',
    vi: {
      id: 'linh-pilates-movement',
      studioName: 'Linh Pilates & Movement',
      category: 'pilates',
      categoryLabel: 'Pilates Reformer & Cadillac',
      location: 'Thảo Điền, TP. Thủ Đức',
      logoText: 'LINH PILATES',
      founderName: 'Trần Thảo Linh',
      founderRole: 'Sáng lập & Huấn luyện viên trưởng',
      headline: 'Khai thác 100% công suất 8 máy Reformer, loại bỏ hoàn toàn tình trạng nhầm lịch',
      quote: 'Với 8 máy Reformer đắt đỏ, mỗi giờ máy trống là một khoản lãng phí. Nhờ tính năng chọn số máy trực quan và chính sách hủy muộn chặt chẽ của STUVIN, tỷ lệ lấp đầy máy tập của studio luôn đạt 98% từ sáng đến tối.',
      metric1: {
        value: '98%',
        label: 'Công suất khai thác máy'
      },
      metric2: {
        value: '0',
        label: 'Lịch trùng phòng / nhầm máy'
      },
      storySummary: 'Linh Pilates đã tối ưu hóa toàn bộ lịch kèm 1:1 và lớp nhóm nhỏ 4 người. Học viên có thể tự tra cứu hồ sơ phục hồi cột sống và số buổi còn lại một cách hoàn toàn minh bạch.',
      tags: [
        'Pilates Studio',
        'Chọn vị trí máy',
        'Kèm riêng 1:1',
        'Hồ sơ phục hồi'
      ]
    },
    en: {
      id: 'linh-pilates-movement',
      studioName: 'Linh Pilates & Movement',
      category: 'pilates',
      categoryLabel: 'Pilates Reformer & Cadillac',
      location: 'Thao Dien, Thu Duc City',
      logoText: 'LINH PILATES',
      founderName: 'Tran Thao Linh',
      founderRole: 'Founder & Head Coach',
      headline: 'Achieved 98% Machine Utilization Across 8 Reformer Carriages with Zero Conflicts',
      quote: 'With 8 costly Reformer beds, empty machine hours were painful losses. Thanks to STUVIN visual station selection and disciplined late cancellation policies, our machine fill rates consistently hit 98%.',
      metric1: {
        value: '98%',
        label: 'Reformer utilization rate'
      },
      metric2: {
        value: '0',
        label: 'Room or carriage conflicts'
      },
      storySummary: 'Linh Pilates synchronized private 1:1 sessions with 4-person semi-private classes. Clients track postural rehabilitation notes and credit balances with complete digital transparency.',
      tags: [
        'Pilates Studio',
        'Machine Spot Booking',
        '1:1 Private',
        'Injury Records'
      ]
    }
  },
  {
    id: 'rpm-beat-cycle',
    studioName: 'RPM Beat Cycle Studio',
    category: 'cycling',
    categoryLabel: 'Indoor Cycling & Đạp xe nhịp điệu',
    location: 'Quận 3, TP. Hồ Chí Minh',
    logoText: 'RPM BEAT',
    founderName: 'Vũ Thanh Hằng',
    founderRole: 'Sáng lập & Trưởng nhóm huấn luyện',
    headline: 'Bán hết 90% vé xe đạp trong vòng 10 phút mở cổng mỗi thứ Hai',
    quote: 'Mỗi trưa thứ Hai mở cổng đặt lịch tuần mới là một ngày hội của các bạn tập. Bản đồ chọn xe trực quan của STUVIN chạy mượt mà ngay cả khi hàng trăm học viên cùng truy cập một lúc.',
    metric1: {
      value: '10 phút',
      label: 'Thời gian bán hết 90% vé'
    },
    metric2: {
      value: '+45%',
      label: 'Tỷ lệ lấp đầy ca học sáng sớm'
    },
    storySummary: 'RPM Beat kết hợp âm nhạc cuồng nhiệt và bài tập cardio cường độ cao. Hệ thống cho phép học viên đăng ký trước cỡ giầy tập và chọn xe yêu thích gần bục giảng viên.',
    tags: [
      'Spin Studio',
      'Bản đồ chọn xe',
      'Cho thuê giày POS',
      'Đặt vé cao điểm'
    ],
    image: '/images/4-spinning.jpg',
    vi: {
      id: 'rpm-beat-cycle',
      studioName: 'RPM Beat Cycle Studio',
      category: 'cycling',
      categoryLabel: 'Indoor Cycling & Đạp xe nhịp điệu',
      location: 'Quận 3, TP. Hồ Chí Minh',
      logoText: 'RPM BEAT',
      founderName: 'Vũ Thanh Hằng',
      founderRole: 'Sáng lập & Trưởng nhóm huấn luyện',
      headline: 'Bán hết 90% vé xe đạp trong vòng 10 phút mở cổng mỗi thứ Hai',
      quote: 'Mỗi trưa thứ Hai mở cổng đặt lịch tuần mới là một ngày hội của các bạn tập. Bản đồ chọn xe trực quan của STUVIN chạy mượt mà ngay cả khi hàng trăm học viên cùng truy cập một lúc.',
      metric1: {
        value: '10 phút',
        label: 'Thời gian bán hết 90% vé'
      },
      metric2: {
        value: '+45%',
        label: 'Tỷ lệ lấp đầy ca học sáng sớm'
      },
      storySummary: 'RPM Beat kết hợp âm nhạc cuồng nhiệt và bài tập cardio cường độ cao. Hệ thống cho phép học viên đăng ký trước cỡ giầy tập và chọn xe yêu thích gần bục giảng viên.',
      tags: [
        'Spin Studio',
        'Bản đồ chọn xe',
        'Cho thuê giày POS',
        'Đặt vé cao điểm'
      ]
    },
    en: {
      id: 'rpm-beat-cycle',
      studioName: 'RPM Beat Cycle Studio',
      category: 'cycling',
      categoryLabel: 'Indoor Cycling & Beat Spin',
      location: 'District 3, Ho Chi Minh City',
      logoText: 'RPM BEAT',
      founderName: 'Vu Thanh Hang',
      founderRole: 'Founder & Lead Rider',
      headline: 'Sells Out 90% of Bike Capacity Within 10 Minutes Every Monday',
      quote: 'Every Monday noon booking drop feels like a festival for our riders. STUVIN interactive stadium bike map runs buttery smooth even when hundreds of riders jump on simultaneously.',
      metric1: {
        value: '10 min',
        label: 'Time to sell out 90% of bikes'
      },
      metric2: {
        value: '+45%',
        label: 'Early morning class fill rate'
      },
      storySummary: 'RPM Beat pairs high-energy music with high-cadence cardio. The platform lets riders pre-select cycling cleat sizes and reserve favorite front-row bikes near the instructor podium.',
      tags: [
        'Spin Studio',
        'Bike Spot Map',
        'Shoe Rental POS',
        'Rush Hour Booking'
      ]
    }
  },
  {
    id: 'zenith-wellness-chain',
    studioName: 'Zenith Wellness Chain',
    category: 'multilocation',
    categoryLabel: 'Chuỗi 10 Cơ sở Đa bộ môn',
    location: 'Hà Nội & TP. Hồ Chí Minh',
    logoText: 'ZENITH',
    founderName: 'Trịnh Bảo Long',
    founderRole: 'Tổng Giám đốc & Nhà sáng lập',
    headline: 'Quản trị hợp nhất 10 cơ sở và 5.000 hội viên chỉ với 1 bảng điều khiển trung tâm',
    quote: 'Trước đây chúng tôi mất cả tuần để tổng hợp số liệu doanh thu từ các cơ sở. Với STUVIN, mọi báo cáo từ thẻ liên cơ sở, hoa hồng HLV cho đến phí nhượng quyền đều được tính toán chuẩn xác theo thời gian thực.',
    metric1: {
      value: '10 Cơ sở',
      label: 'Vận hành đồng bộ'
    },
    metric2: {
      value: '40+ giờ',
      label: 'Tiết kiệm kế toán mỗi tháng'
    },
    storySummary: 'Zenith Wellness là chuỗi boutique fitness phát triển nhanh nhất với thẻ All-Location Pass cho phép học viên tự do tập luyện ở bất kỳ chi nhánh nào giữa Hà Nội và TP.HCM.',
    tags: [
      'Chuỗi đa cơ sở',
      'Bảng điều khiển trung tâm',
      'Thẻ tập toàn hệ thống',
      'Phí nhượng quyền'
    ],
    image: '/images/7-reception-desk.jpg',
    vi: {
      id: 'zenith-wellness-chain',
      studioName: 'Zenith Wellness Chain',
      category: 'multilocation',
      categoryLabel: 'Chuỗi 10 Cơ sở Đa bộ môn',
      location: 'Hà Nội & TP. Hồ Chí Minh',
      logoText: 'ZENITH',
      founderName: 'Trịnh Bảo Long',
      founderRole: 'Tổng Giám đốc & Nhà sáng lập',
      headline: 'Quản trị hợp nhất 10 cơ sở và 5.000 hội viên chỉ với 1 bảng điều khiển trung tâm',
      quote: 'Trước đây chúng tôi mất cả tuần để tổng hợp số liệu doanh thu từ các cơ sở. Với STUVIN, mọi báo cáo từ thẻ liên cơ sở, hoa hồng HLV cho đến phí nhượng quyền đều được tính toán chuẩn xác theo thời gian thực.',
      metric1: {
        value: '10 Cơ sở',
        label: 'Vận hành đồng bộ'
      },
      metric2: {
        value: '40+ giờ',
        label: 'Tiết kiệm kế toán mỗi tháng'
      },
      storySummary: 'Zenith Wellness là chuỗi boutique fitness phát triển nhanh nhất với thẻ All-Location Pass cho phép học viên tự do tập luyện ở bất kỳ chi nhánh nào giữa Hà Nội và TP.HCM.',
      tags: [
        'Chuỗi đa cơ sở',
        'Bảng điều khiển trung tâm',
        'Thẻ tập toàn hệ thống',
        'Phí nhượng quyền'
      ]
    },
    en: {
      id: 'zenith-wellness-chain',
      studioName: 'Zenith Wellness Chain',
      category: 'multilocation',
      categoryLabel: '10-Location Multi-Modality Chain',
      location: 'Hanoi & Ho Chi Minh City',
      logoText: 'ZENITH',
      founderName: 'Trinh Bao Long',
      founderRole: 'CEO & Founder',
      headline: 'Unified Management Across 10 Branches & 5,000 Members from One Master Dashboard',
      quote: 'We used to spend over a week reconciling revenue figures across our branches. With STUVIN, all reports from cross-location passes, coach payroll to franchise royalties update accurately in real time.',
      metric1: {
        value: '10 Units',
        label: 'Synchronized locations'
      },
      metric2: {
        value: '40+ hrs',
        label: 'Accounting time saved monthly'
      },
      storySummary: 'Zenith Wellness is a fast-growing boutique fitness chain with an All-Location Pass allowing members to practice freely across any branch in Hanoi and Ho Chi Minh City.',
      tags: [
        'Multi-location',
        'HQ Consolidated Dashboard',
        'All-Access Pass',
        'Franchise Royalty'
      ]
    }
  }
];

/**
 * Helper to retrieve localized studio solution
 */
export function getStudioSolution(slug: string, locale: string = 'vi'): StudioSolutionData & { slug: string } {
  const item = STUDIO_SOLUTIONS[slug]
  if (!item) return undefined as any
  const localized = locale === 'en' ? item.en : item.vi
  return {
    ...item,
    ...localized,
    slug,
  }
}

/**
 * Helper to retrieve localized feature module
 */
export function getFeatureModule(slug: string, locale: string = 'vi'): FeatureDetailData & { slug: string } {
  const item = FEATURE_MODULES[slug]
  if (!item) return undefined as any
  const localized = locale === 'en' ? item.en : item.vi
  return {
    ...item,
    ...localized,
    slug,
  }
}

/**
 * Helper to retrieve localized customer story
 */
export function getCustomerStory(id: string, locale: string = 'vi'): CustomerStoryData & { id: string } {
  const item = CUSTOMER_STORIES.find((s) => s.id === id)
  if (!item) return undefined as any
  const localized = locale === 'en' ? item.en : item.vi
  return {
    ...item,
    ...localized,
    id,
  }
}
