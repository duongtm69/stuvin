import { describe, it, expect } from 'vitest'
import {
  renderStuvinEmail,
  type StuvinEmailVariables,
} from '../src/templates/stuvin-templates.ts'

describe('STUVIN Email Templates Engine', () => {
  // 1. class_booking_confirmation
  describe('1. class_booking_confirmation', () => {
    const vars: StuvinEmailVariables['class_booking_confirmation'] = {
      customerName: 'Customer',
      className: 'Hiphop pro',
      classDateTime: 'September 14, 2026 at 5:04 PM',
      calendarUrl: 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=Hiphop+pro',
      studioName: 'PUSW',
      unsubscribeUrl: 'https://pusw.stuvin.com/unsubscribe',
    }

    it('renders English template with exact STUVIN copy', () => {
      const email = renderStuvinEmail({
        templateKey: 'class_booking_confirmation',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('Thank you for signing up for Hiphop pro')
      expect(email.html).toContain('Hi Customer,')
      expect(email.html).toContain('Thank you for signing up for <strong>Hiphop pro</strong> on <strong>September 14, 2026 at 5:04 PM</strong>.')
      expect(email.html).toContain('Add to GCal')
      expect(email.html).toContain('Any trouble registering, please respond to this email.')
      expect(email.html).toContain('See you!')
      expect(email.html).toContain('Powered by STUVIN')
      expect(email.html).toContain("Want to unsubscribe from PUSW's transactional emails?")
      expect(email.text).toContain('Hi Customer,')
      expect(email.text).toContain('Thank you for signing up for Hiphop pro on September 14, 2026 at 5:04 PM.')
      expect(email.text).toContain('Powered by STUVIN')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'class_booking_confirmation',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('PUSW - Xác nhận đăng ký lớp Hiphop pro')
      expect(email.html).toContain('Xin chào Customer,')
      expect(email.html).toContain('Cảm ơn bạn đã đăng ký <strong>Hiphop pro</strong> vào lúc <strong>September 14, 2026 at 5:04 PM</strong>.')
      expect(email.html).toContain('Thêm vào Google Lịch')
      expect(email.html).toContain('Hẹn gặp bạn tại lớp!')
      expect(email.html).toContain('Được hỗ trợ bởi STUVIN')
      expect(email.html).toContain('Bạn muốn hủy nhận email giao dịch từ PUSW?')
    })

    it('throws error if required variable is missing', () => {
      expect(() => {
        renderStuvinEmail({
          templateKey: 'class_booking_confirmation',
          locale: 'en',
          variables: { ...vars, className: '' },
        })
      }).toThrow('Missing required variables')
    })
  })

  // 2. customer_account_created
  describe('2. customer_account_created', () => {
    const vars: StuvinEmailVariables['customer_account_created'] = {
      customerName: 'customer 2',
      studioName: 'PUSW',
      email: 'customer2@halleycrew.com',
      setPasswordUrl: 'https://stuvin.com/create-password?token=abc123xyz',
      iosAppUrl: 'https://apps.apple.com/app/stuvin',
      androidAppUrl: 'https://play.google.com/store/apps/details?id=com.stuvin',
    }

    it('renders English template with exact STUVIN copy', () => {
      const email = renderStuvinEmail({
        templateKey: 'customer_account_created',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('Access your PUSW')
      expect(email.html).toContain('Dear customer 2,')
      expect(email.html).toContain('<strong>PUSW</strong> use(s) STUVIN to run their business.')
      expect(email.html).toContain('This email contains information about how you can manage your account. No further emails will be sent.')
      expect(email.html).toContain('customer2@halleycrew.com')
      expect(email.html).toContain('Click here to create it')
      expect(email.html).toContain('iOS app')
      expect(email.html).toContain('Android app')
      expect(email.html).toContain('- The STUVIN Team')
      expect(email.text).toContain('Password: https://stuvin.com/create-password?token=abc123xyz')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'customer_account_created',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Truy cập tài khoản PUSW của bạn')
      expect(email.html).toContain('Thân gửi customer 2,')
      expect(email.html).toContain('Nhấn vào đây để tạo mật khẩu')
      expect(email.html).toContain('- Đội ngũ STUVIN')
    })
  })

  // 3. host_new_booking_notification
  describe('3. host_new_booking_notification', () => {
    const vars: StuvinEmailVariables['host_new_booking_notification'] = {
      customerName: 'Customer Cus',
      className: 'Hiphop pro',
      classDateTime: 'Mon, Sep 14, 2026 5:04 PM Indochina Time - Bangkok',
      locationName: 'Co so 1',
      teacherName: 'Teacher D',
      dashboardUrl: 'http://pusw.localhost:4000/dashboard/classes',
    }

    it('renders English template with exact STUVIN copy', () => {
      const email = renderStuvinEmail({
        templateKey: 'host_new_booking_notification',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('New booking for Hiphop pro')
      expect(email.html).toContain('Hey there,')
      expect(email.html).toContain('<strong>Customer Cus</strong> just booked a spot for <strong>Hiphop pro</strong> that takes place on <strong>Mon, Sep 14, 2026 5:04 PM Indochina Time - Bangkok</strong> at <strong>Co so 1</strong> with <strong>Teacher D</strong>.')
      expect(email.html).toContain('See it in your dashboard')
      expect(email.html).toContain("That's exciting!")
      expect(email.html).toContain('Note: You can disable these emails under settings in your dashboard.')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'host_new_booking_notification',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Lượt đặt chỗ mới cho lớp Hiphop pro')
      expect(email.html).toContain('Thật tuyệt vời!')
      expect(email.html).toContain('Lưu ý: Bạn có thể tắt các email thông báo này')
    })
  })

  // 4. customer_registration_confirmation
  describe('4. customer_registration_confirmation', () => {
    const vars: StuvinEmailVariables['customer_registration_confirmation'] = {
      customerName: 'Customer',
      loginUrl: 'http://localhost:4000/login',
    }

    it('renders English template with exact STUVIN copy', () => {
      const email = renderStuvinEmail({
        templateKey: 'customer_registration_confirmation',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('STUVIN registration confirmation')
      expect(email.html).toContain('Hey Customer,')
      expect(email.html).toContain('Thank you for registering on STUVIN!')
      expect(email.html).toContain('Please <a href="http://localhost:4000/login"')
      expect(email.html).toContain('log in here')
      expect(email.html).toContain('Feel free to respond to this email with any questions :)')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'customer_registration_confirmation',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Xác nhận đăng ký tài khoản STUVIN')
      expect(email.html).toContain('Xin chào Customer,')
      expect(email.html).toContain('Cảm ơn bạn đã đăng ký tài khoản trên STUVIN!')
    })
  })

  // 5. teacher_assigned_to_class
  describe('5. teacher_assigned_to_class', () => {
    const vars: StuvinEmailVariables['teacher_assigned_to_class'] = {
      teacherName: 'Teacher',
      studioName: 'PUSW',
      className: 'Hiphop pro',
      classDateTime: 'September 14, 2026 at 5:04 PM Indochina Time - Bangkok',
      classLink: 'http://pusw.localhost:4000/classes/143256052',
      dashboardUrl: 'http://pusw.localhost:4000/dashboard',
      unsubscribeUrl: 'http://pusw.localhost:4000/unsubscribe',
    }

    it('renders English template with exact STUVIN copy', () => {
      const email = renderStuvinEmail({
        templateKey: 'teacher_assigned_to_class',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('New class with PUSW')
      expect(email.html).toContain('Hi Teacher,')
      expect(email.html).toContain('You have been assigned as a main teacher to a new live class with <strong>PUSW</strong>.')
      expect(email.html).toContain('Class name:')
      expect(email.html).toContain('Class date and time:')
      expect(email.html).toContain('Class link:')
      expect(email.html).toContain('You can login to your teacher dashboard to see the class')
      expect(email.html).toContain('Powered by STUVIN')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'teacher_assigned_to_class',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Lớp học mới tại PUSW')
      expect(email.html).toContain('Xin chào Giáo viên Teacher,')
      expect(email.html).toContain('Tên lớp:</strong> Hiphop pro')
    })
  })

  // 6. security_new_login
  describe('6. security_new_login', () => {
    const vars: StuvinEmailVariables['security_new_login'] = {
      userName: 'Duong',
      ipAddress: '118.68.217.167',
      location: 'Hanoi, VN',
      device: 'Chrome on Mac OS',
      dateTime: 'Saturday, September 5th 5:02pm Indochina Time - Bangkok',
      resetPasswordUrl: 'http://localhost:4000/reset-password',
    }

    it('renders English template with exact STUVIN copy', () => {
      const email = renderStuvinEmail({
        templateKey: 'security_new_login',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('New login to STUVIN')
      expect(email.html).toContain('Hi Duong,')
      expect(email.html).toContain('We have detected a new login to your STUVIN account.')
      expect(email.html).toContain('118.68.217.167 (approximate location Hanoi, VN)')
      expect(email.html).toContain('Chrome on Mac OS')
      expect(email.html).toContain('Saturday, September 5th 5:02pm Indochina Time - Bangkok')
      expect(email.html).toContain('If this was you, you can safely ignore this email.')
      expect(email.html).toContain("If this wasn't you, we strongly recommend you")
      expect(email.html).toContain('change your password')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'security_new_login',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Đăng nhập mới vào tài khoản STUVIN')
      expect(email.html).toContain('Chúng tôi vừa phát hiện một lượt đăng nhập mới vào tài khoản STUVIN của bạn.')
    })
  })

  // 7. studio_access_granted
  describe('7. studio_access_granted', () => {
    const vars: StuvinEmailVariables['studio_access_granted'] = {
      userName: 'Duong',
      studioName: 'PUSW',
      loginUrl: 'http://pusw.localhost:4000/dashboard',
    }

    it('renders English template with exact STUVIN copy', () => {
      const email = renderStuvinEmail({
        templateKey: 'studio_access_granted',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('Access to PUSW granted')
      expect(email.html).toContain('Dear Duong,')
      expect(email.html).toContain("You have just received an access to <strong>PUSW</strong>'s dashboard with your STUVIN account.")
      expect(email.html).toContain('You can <a href="http://pusw.localhost:4000/dashboard"')
      expect(email.html).toContain('log in here')
      expect(email.html).toContain('-PUSW')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'studio_access_granted',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Đã được cấp quyền truy cập vào PUSW')
      expect(email.html).toContain('Thân gửi Duong,')
      expect(email.html).toContain('Bạn vừa nhận được quyền truy cập vào trang quản trị của <strong>PUSW</strong>')
    })
  })

  // 8. verify_email_address
  describe('8. verify_email_address', () => {
    const vars: StuvinEmailVariables['verify_email_address'] = {
      userName: 'Teacher',
      verificationUrl: 'http://localhost:4000/verify-email?email=teacher%40halleycrew.com&code=5f40422005657aaa9138d21635df69c220e19b779ec493573e83c783b766e096',
      expirationHours: 2,
    }

    it('renders English template with exact STUVIN copy', () => {
      const email = renderStuvinEmail({
        templateKey: 'verify_email_address',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('Verify your e-mail address')
      expect(email.html).toContain('Hey Teacher,')
      expect(email.html).toContain('Please click this link to verify your e-mail address:')
      expect(email.html).toContain('This link will remain active for 2 hours.')
      expect(email.html).toContain("If you don't verify your e-mail within this period, please log in to generate a new link.")
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'verify_email_address',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Xác thực địa chỉ email của bạn')
      expect(email.html).toContain('Xin chào Teacher,')
      expect(email.html).toContain('Liên kết này sẽ có hiệu lực trong vòng 2 giờ.')
    })
  })

  // 9. password_reset_request
  describe('9. password_reset_request', () => {
    const vars: StuvinEmailVariables['password_reset_request'] = {
      userName: 'Teacher',
      resetUrl: 'http://localhost:4000/reset-password?email=teacher%40halleycrew.com&code=5bc35140d306511cdd5b883001c6024aa984c4b1184bc4e02b3eeeda086ab19e',
      requestedBy: 'PUSW',
      expirationHours: 2,
    }

    it('renders English template with exact STUVIN copy', () => {
      const email = renderStuvinEmail({
        templateKey: 'password_reset_request',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('Password Reset Request')
      expect(email.html).toContain('Dear Teacher,')
      expect(email.html).toContain('A password reset to your STUVIN account has been requested by <strong>PUSW</strong>.')
      expect(email.html).toContain('For your security, this link will remain active for 2 hours.')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'password_reset_request',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Yêu cầu đặt lại mật khẩu')
      expect(email.html).toContain('Thân gửi Teacher,')
      expect(email.html).toContain('Vì lý do bảo mật, liên kết này sẽ có hiệu lực trong vòng 2 giờ.')
    })
  })

  // 10. teacher_account_created
  describe('10. teacher_account_created', () => {
    const vars: StuvinEmailVariables['teacher_account_created'] = {
      teacherName: 'Teacher',
      studioName: 'PUSW',
      email: 'teacher@halleycrew.com',
      createPasswordUrl: 'http://stuvin.com/create-password?token=teach123',
    }

    it('renders English template with exact STUVIN copy', () => {
      const email = renderStuvinEmail({
        templateKey: 'teacher_account_created',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('STUVIN account created')
      expect(email.html).toContain('Dear Teacher,')
      expect(email.html).toContain('We have created a STUVIN account with <strong>PUSW</strong> for you.')
      expect(email.html).toContain('teacher@halleycrew.com')
      expect(email.html).toContain('Click here to create it')
      expect(email.html).toContain('-PUSW')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'teacher_account_created',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Tài khoản STUVIN đã được khởi tạo')
      expect(email.html).toContain('Thân gửi Giáo viên Teacher,')
      expect(email.html).toContain('Nhấp vào đây để tạo mật khẩu')
    })
  })

  // 11. welcome_studio_onboarding
  describe('11. welcome_studio_onboarding', () => {
    const vars: StuvinEmailVariables['welcome_studio_onboarding'] = {
      studioName: 'PUSW',
      loginUrl: 'http://localhost:4000/login',
    }

    it('renders English template with exact STUVIN copy', () => {
      const email = renderStuvinEmail({
        templateKey: 'welcome_studio_onboarding',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('Welcome to STUVIN!')
      expect(email.html).toContain('Hey PUSW,')
      expect(email.html).toContain('We are so excited to have you on board!')
      expect(email.html).toContain('Log in to your STUVIN dashboard at')
      expect(email.html).toContain('Some things to check out')
      expect(email.html).toContain('Create your first event!')
      expect(email.html).toContain('Customize your emails.')
      expect(email.html).toContain('Integrate your Zoom account.')
      expect(email.html).toContain('Add the plugin to your website.')
      expect(email.html).toContain('Set up your payouts.')
      expect(email.html).toContain('Upload, store, and sell recorded content -- start building your on-demand library!')
      expect(email.html).toContain('The STUVIN Team')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'welcome_studio_onboarding',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Chào mừng bạn đến với STUVIN!')
      expect(email.html).toContain('Xin chào PUSW,')
      expect(email.html).toContain('Các bước khởi đầu gợi ý dành cho bạn:')
      expect(email.html).toContain('Tạo buổi học hoặc sự kiện đầu tiên!')
    })
  })

  // 12. staff_task_due_reminder
  describe('12. staff_task_due_reminder', () => {
    const vars: StuvinEmailVariables['staff_task_due_reminder'] = {
      assigneeName: 'Anh',
      taskTitle: 'Task 1',
      dueDateTime: 'September 3, 2026 5:33 PM Indochina Time - Bangkok',
      taskDescription: 'task 1',
      dashboardUrl: 'http://pusw.localhost:4000/dashboard/tasks',
      studioName: 'PUSW',
      unsubscribeUrl: 'http://pusw.localhost:4000/unsubscribe',
    }

    it('renders English template with exact STUVIN copy', () => {
      const email = renderStuvinEmail({
        templateKey: 'staff_task_due_reminder',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('Reminder: Task 1')
      expect(email.html).toContain('Hey Anh,')
      expect(email.html).toContain('This is a reminder that your task <strong>Task 1</strong> is due at <strong>September 3, 2026 5:33 PM Indochina Time - Bangkok</strong>.')
      expect(email.html).toContain('Task description:')
      expect(email.html).toContain('task 1')
      expect(email.html).toContain('You can see the task in <a href="http://pusw.localhost:4000/dashboard/tasks"')
      expect(email.html).toContain('your dashboard')
      expect(email.html).toContain('Powered by STUVIN')
      expect(email.html).toContain("Want to unsubscribe from PUSW's transactional emails?")
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'staff_task_due_reminder',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Nhắc nhở: Task 1')
      expect(email.html).toContain('Xin chào Anh,')
      expect(email.html).toContain('Mô tả công việc:')
      expect(email.html).toContain('Bạn có thể xem chi tiết công việc trên')
    })
  })

  // 13. staff_task_created
  describe('13. staff_task_created', () => {
    const vars: StuvinEmailVariables['staff_task_created'] = {
      assigneeName: 'duong',
      taskTitle: 'Kiểm tra phòng tập',
      dashboardUrl: 'http://pusw.localhost:4000/dashboard/tasks',
    }

    it('renders English template with exact STUVIN copy', () => {
      const email = renderStuvinEmail({
        templateKey: 'staff_task_created',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('Host task created notification')
      expect(email.html).toContain('Hey duong,')
      expect(email.html).toContain('A new task has been assigned to you! For more details please see the task in <a href="http://pusw.localhost:4000/dashboard/tasks"')
      expect(email.html).toContain('your dashboard')
      expect(email.html).toContain('-The STUVIN Team')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'staff_task_created',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Thông báo công việc mới được phân công')
      expect(email.html).toContain('Xin chào duong,')
      expect(email.html).toContain('Một công việc mới <strong>"Kiểm tra phòng tập"</strong> vừa được phân công cho bạn!')
    })
  })

  // 14. class_cancellation_customer
  describe('14. class_cancellation_customer', () => {
    const vars: StuvinEmailVariables['class_cancellation_customer'] = {
      customerName: 'Hoang Nam',
      className: 'Vinyasa Flow',
      classDateTime: 'Sep 15, 2026 at 6:00 PM',
      studioName: 'Yoga House',
      reason: 'Schedule conflict',
      refundNote: '1 credit has been refunded to your pass.',
      scheduleUrl: 'https://yogahouse.stuvin.com/schedule',
      unsubscribeUrl: 'https://yogahouse.stuvin.com/unsubscribe',
    }

    it('renders English template with cancellation details', () => {
      const email = renderStuvinEmail({
        templateKey: 'class_cancellation_customer',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('Class cancelled: Vinyasa Flow')
      expect(email.html).toContain('Hi Hoang Nam,')
      expect(email.html).toContain('Your booking for <strong>Vinyasa Flow</strong> on <strong>Sep 15, 2026 at 6:00 PM</strong> at <strong>Yoga House</strong> has been cancelled.')
      expect(email.html).toContain('Schedule conflict')
      expect(email.html).toContain('1 credit has been refunded to your pass.')
      expect(email.html).toContain('https://yogahouse.stuvin.com/schedule')
      expect(email.html).toContain('See you soon!')
      expect(email.text).toContain('Hi Hoang Nam,')
      expect(email.text).toContain('Reason: Schedule conflict')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'class_cancellation_customer',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Yoga House - Thông báo hủy đặt chỗ lớp Vinyasa Flow')
      expect(email.html).toContain('Xin chào Hoang Nam,')
      expect(email.html).toContain('Lịch tập của bạn cho lớp <strong>Vinyasa Flow</strong>')
      expect(email.html).toContain('đã được hủy.')
      expect(email.html).toContain('Hẹn gặp lại bạn sớm!')
    })
  })

  // 15. waitlist_spot_opened
  describe('15. waitlist_spot_opened', () => {
    const vars: StuvinEmailVariables['waitlist_spot_opened'] = {
      customerName: 'Lan Anh',
      className: 'Pilates Reformer Core',
      classDateTime: 'Sep 16, 2026 at 7:00 AM',
      studioName: 'Core Lab',
      calendarUrl: 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=Pilates',
      unsubscribeUrl: 'https://corelab.stuvin.com/unsubscribe',
    }

    it('renders English template with waitlist promotion copy', () => {
      const email = renderStuvinEmail({
        templateKey: 'waitlist_spot_opened',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('A spot opened up for Pilates Reformer Core!')
      expect(email.html).toContain('Hi Lan Anh,')
      expect(email.html).toContain('Great news! A spot opened up and you have been moved from the waitlist into <strong>Pilates Reformer Core</strong>')
      expect(email.html).toContain('Add to GCal')
      expect(email.text).toContain('Great news! A spot opened up')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'waitlist_spot_opened',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Core Lab - Chúc mừng bạn đã có chỗ chính thức lớp Pilates Reformer Core')
      expect(email.html).toContain('Xin chào Lan Anh,')
      expect(email.html).toContain('Tin vui dành cho bạn! Đã có chỗ trống')
      expect(email.html).toContain('Thêm vào Google Lịch')
    })
  })

  // 16. appointment_booking_confirmation
  describe('16. appointment_booking_confirmation', () => {
    const vars: StuvinEmailVariables['appointment_booking_confirmation'] = {
      customerName: 'Minh Quan',
      serviceName: '1:1 Personal Training 60m',
      teacherName: 'Coach Tuan',
      appointmentDateTime: 'Sep 17, 2026 at 3:00 PM',
      locationName: 'District 1 Facility',
      studioName: 'Iron Gym',
      calendarUrl: 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=PT',
      unsubscribeUrl: 'https://irongym.stuvin.com/unsubscribe',
    }

    it('renders English template with appointment details', () => {
      const email = renderStuvinEmail({
        templateKey: 'appointment_booking_confirmation',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('Appointment confirmed: 1:1 Personal Training 60m')
      expect(email.html).toContain('Hi Minh Quan,')
      expect(email.html).toContain('Thank you for booking <strong>1:1 Personal Training 60m</strong> with <strong>Coach Tuan</strong> on <strong>Sep 17, 2026 at 3:00 PM</strong> at <strong>District 1 Facility</strong>.')
      expect(email.html).toContain('Add to GCal')
      expect(email.html).toContain('See you!')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'appointment_booking_confirmation',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Iron Gym - Xác nhận lịch hẹn 1:1 Personal Training 60m')
      expect(email.html).toContain('Xin chào Minh Quan,')
      expect(email.html).toContain('Cảm ơn bạn đã đặt lịch hẹn <strong>1:1 Personal Training 60m</strong> cùng Huấn luyện viên <strong>Coach Tuan</strong>')
      expect(email.html).toContain('Hẹn gặp bạn tại buổi hẹn!')
    })
  })

  // 17. payment_receipt
  describe('17. payment_receipt', () => {
    const vars: StuvinEmailVariables['payment_receipt'] = {
      customerName: 'Thu Trang',
      amount: '1,500,000 VND',
      itemName: '10-Class Pack (All Access)',
      receiptNumber: 'INV-2026-0891',
      paymentMethod: 'VietQR Banking',
      studioName: 'PUSW Studio',
      receiptUrl: 'https://pusw.stuvin.com/receipts/INV-2026-0891',
      unsubscribeUrl: 'https://pusw.stuvin.com/unsubscribe',
    }

    it('renders English template with receipt summary', () => {
      const email = renderStuvinEmail({
        templateKey: 'payment_receipt',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('Payment receipt from PUSW Studio (#INV-2026-0891)')
      expect(email.html).toContain('Dear Thu Trang,')
      expect(email.html).toContain('1,500,000 VND')
      expect(email.html).toContain('INV-2026-0891')
      expect(email.html).toContain('VietQR Banking')
      expect(email.html).toContain('View your receipt and invoice online')
      expect(email.text).toContain('Receipt details:')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'payment_receipt',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('PUSW Studio - Biên lai thanh toán thành công #INV-2026-0891')
      expect(email.html).toContain('Thân gửi Thu Trang,')
      expect(email.html).toContain('Số tiền thanh toán:')
      expect(email.html).toContain('Xem và tải hóa đơn chi tiết tại đây')
    })
  })

  // 18. membership_welcome
  describe('18. membership_welcome', () => {
    const vars: StuvinEmailVariables['membership_welcome'] = {
      customerName: 'Duc Thinh',
      membershipName: 'Unlimited Monthly All Access',
      studioName: 'FitLab',
      startDate: 'Sep 1, 2026',
      benefitsSummary: '• Unlimited group classes\n• Free sauna access\n• 1 complimentary guest pass/month',
      portalUrl: 'https://fitlab.stuvin.com/portal',
      unsubscribeUrl: 'https://fitlab.stuvin.com/unsubscribe',
    }

    it('renders English template with membership welcome and benefits', () => {
      const email = renderStuvinEmail({
        templateKey: 'membership_welcome',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('Welcome to Unlimited Monthly All Access at FitLab!')
      expect(email.html).toContain('Hi Duc Thinh,')
      expect(email.html).toContain('Welcome to <strong>Unlimited Monthly All Access</strong> at <strong>FitLab</strong>!')
      expect(email.html).toContain('Unlimited group classes')
      expect(email.html).toContain('your customer portal')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'membership_welcome',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Chào mừng bạn đến với gói Unlimited Monthly All Access tại FitLab')
      expect(email.html).toContain('Xin chào Duc Thinh,')
      expect(email.html).toContain('Chào mừng bạn đã trở thành hội viên của <strong>Unlimited Monthly All Access</strong>')
      expect(email.html).toContain('cổng thông tin học viên')
    })
  })

  // 19. subscription_renewal_reminder
  describe('19. subscription_renewal_reminder', () => {
    const vars: StuvinEmailVariables['subscription_renewal_reminder'] = {
      customerName: 'Bao Ngoc',
      membershipName: 'Gold Monthly VIP',
      studioName: 'Dance Central',
      renewalDate: 'Sep 25, 2026',
      amount: '2,000,000 VND',
      manageUrl: 'https://dancecentral.stuvin.com/portal/membership',
      unsubscribeUrl: 'https://dancecentral.stuvin.com/unsubscribe',
    }

    it('renders English template with renewal reminder', () => {
      const email = renderStuvinEmail({
        templateKey: 'subscription_renewal_reminder',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('Upcoming renewal for Gold Monthly VIP at Dance Central')
      expect(email.html).toContain('Hi Bao Ngoc,')
      expect(email.html).toContain('is scheduled for renewal on <strong>Sep 25, 2026</strong> for <strong>2,000,000 VND</strong>.')
      expect(email.html).toContain('your management portal')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'subscription_renewal_reminder',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Nhắc nhở gia hạn gói hội viên Gold Monthly VIP - Dance Central')
      expect(email.html).toContain('Xin chào Bao Ngoc,')
      expect(email.html).toContain('dự kiến sẽ được gia hạn vào ngày <strong>Sep 25, 2026</strong> với số tiền <strong>2,000,000 VND</strong>.')
    })
  })

  // 20. class_reminder_upcoming
  describe('20. class_reminder_upcoming', () => {
    const vars: StuvinEmailVariables['class_reminder_upcoming'] = {
      customerName: 'Quynh Nga',
      className: 'Zumba Energy Blast',
      classDateTime: 'Tomorrow at 18:00',
      studioName: 'Pulse Dance',
      locationAddress: '240 Pasteur, District 3, HCMC',
      teacherName: 'Teacher Maya',
      calendarUrl: 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=Zumba',
      cancelUrl: 'https://pulse.stuvin.com/bookings/bk_123/cancel',
      unsubscribeUrl: 'https://pulse.stuvin.com/unsubscribe',
    }

    it('renders English template with reminder details', () => {
      const email = renderStuvinEmail({
        templateKey: 'class_reminder_upcoming',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('Reminder: Zumba Energy Blast is coming up!')
      expect(email.html).toContain('Hi Quynh Nga,')
      expect(email.html).toContain('Just a quick reminder that your <strong>Zumba Energy Blast</strong>')
      expect(email.html).toContain('240 Pasteur, District 3, HCMC')
      expect(email.html).toContain('Teacher Maya')
      expect(email.html).toContain('cancel your spot here')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'class_reminder_upcoming',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Nhắc nhở: Lớp Zumba Energy Blast sắp bắt đầu - Pulse Dance')
      expect(email.html).toContain('Xin chào Quynh Nga,')
      expect(email.html).toContain('Nhắc nhở bạn về buổi tập <strong>Zumba Energy Blast</strong>')
      expect(email.html).toContain('hủy chỗ sớm tại đây')
    })
  })

  // 21. waitlist_joined_confirmation
  describe('21. waitlist_joined_confirmation', () => {
    const vars: StuvinEmailVariables['waitlist_joined_confirmation'] = {
      customerName: 'Hieu Nguyen',
      className: 'Advanced Breaking & Power Moves',
      classDateTime: 'Sep 20, 2026 at 7:30 PM',
      studioName: 'PUSW Studio',
      waitlistPosition: 2,
      portalUrl: 'https://pusw.stuvin.com/portal/waitlist',
      unsubscribeUrl: 'https://pusw.stuvin.com/unsubscribe',
    }

    it('renders English template with waitlist position', () => {
      const email = renderStuvinEmail({
        templateKey: 'waitlist_joined_confirmation',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe("You're on the waitlist for Advanced Breaking & Power Moves")
      expect(email.html).toContain('Hi Hieu Nguyen,')
      expect(email.html).toContain("You've been added to the waitlist for <strong>Advanced Breaking &amp; Power Moves</strong>")
      expect(email.html).toContain('Your position on the waitlist: #2')
      expect(email.html).toContain("If a spot opens up, we'll automatically notify you or move you into the class.")
      expect(email.text).toContain('Your position on the waitlist: #2')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'waitlist_joined_confirmation',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('PUSW Studio - Bạn đã vào danh sách chờ lớp Advanced Breaking & Power Moves')
      expect(email.html).toContain('Xin chào Hieu Nguyen,')
      expect(email.html).toContain('Bạn đã được thêm vào danh sách chờ của lớp <strong>Advanced Breaking &amp; Power Moves</strong>')
      expect(email.html).toContain('Thứ tự của bạn trong danh sách chờ: #2')
    })
  })

  // 22. class_schedule_changed
  describe('22. class_schedule_changed', () => {
    const vars: StuvinEmailVariables['class_schedule_changed'] = {
      customerName: 'Thanh Tung',
      className: 'Pilates Chair & Mat',
      originalDateTime: 'Sep 21, 2026 at 5:00 PM',
      newDateTime: 'Sep 21, 2026 at 6:30 PM',
      locationName: 'Studio 2 - Floor 3',
      teacherName: 'Instructor Mai',
      studioName: 'Equinox Studio',
      reason: 'Teacher schedule adjustment',
      calendarUrl: 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=PilatesUpdate',
      unsubscribeUrl: 'https://equinox.stuvin.com/unsubscribe',
    }

    it('renders English template with schedule change details', () => {
      const email = renderStuvinEmail({
        templateKey: 'class_schedule_changed',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('Schedule update: Pilates Chair & Mat at Equinox Studio')
      expect(email.html).toContain('Hi Thanh Tung,')
      expect(email.html).toContain('originally scheduled for <strong>Sep 21, 2026 at 5:00 PM</strong> has been updated.')
      expect(email.html).toContain('Sep 21, 2026 at 6:30 PM')
      expect(email.html).toContain('Teacher schedule adjustment')
      expect(email.html).toContain('Update GCal')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'class_schedule_changed',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Equinox Studio - Cập nhật lịch học lớp Pilates Chair & Mat')
      expect(email.html).toContain('Xin chào Thanh Tung,')
      expect(email.html).toContain('Thời gian mới:</strong> Sep 21, 2026 at 6:30 PM')
      expect(email.html).toContain('Lý do thay đổi:</strong> Teacher schedule adjustment')
      expect(email.html).toContain('Cập nhật Google Lịch')
    })
  })

  // 23. appointment_cancellation
  describe('23. appointment_cancellation', () => {
    const vars: StuvinEmailVariables['appointment_cancellation'] = {
      customerName: 'Doan Trang',
      serviceName: 'Private Yoga Alignment 60m',
      appointmentDateTime: 'Sep 22, 2026 at 10:00 AM',
      teacherName: 'Master Lee',
      studioName: 'Zen Garden Yoga',
      reason: 'Instructor emergency medical leave',
      refundNote: 'Full session credit has been restored to your profile.',
      scheduleUrl: 'https://zengarden.stuvin.com/appointments',
      unsubscribeUrl: 'https://zengarden.stuvin.com/unsubscribe',
    }

    it('renders English template with cancellation info', () => {
      const email = renderStuvinEmail({
        templateKey: 'appointment_cancellation',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('Appointment cancelled: Private Yoga Alignment 60m')
      expect(email.html).toContain('Hi Doan Trang,')
      expect(email.html).toContain('Your appointment for <strong>Private Yoga Alignment 60m</strong> with <strong>Master Lee</strong>')
      expect(email.html).toContain('Instructor emergency medical leave')
      expect(email.html).toContain('Full session credit has been restored to your profile.')
      expect(email.html).toContain('See you soon!')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'appointment_cancellation',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('Zen Garden Yoga - Thông báo hủy lịch hẹn Private Yoga Alignment 60m')
      expect(email.html).toContain('Xin chào Doan Trang,')
      expect(email.html).toContain('Lịch hẹn riêng <strong>Private Yoga Alignment 60m</strong> cùng Huấn luyện viên <strong>Master Lee</strong>')
      expect(email.html).toContain('đã được hủy.')
    })
  })

  // 24. membership_expiring_soon
  describe('24. membership_expiring_soon', () => {
    const vars: StuvinEmailVariables['membership_expiring_soon'] = {
      customerName: 'Hoang Long',
      membershipName: '10-Class Flexible Pass',
      studioName: 'District Boxing Club',
      expiryDate: 'Sep 30, 2026',
      remainingCredits: 3,
      renewUrl: 'https://districtboxing.stuvin.com/buy-passes',
      unsubscribeUrl: 'https://districtboxing.stuvin.com/unsubscribe',
    }

    it('renders English template with expiry reminder & credits', () => {
      const email = renderStuvinEmail({
        templateKey: 'membership_expiring_soon',
        locale: 'en',
        variables: vars,
      })

      expect(email.subject).toBe('Your 10-Class Flexible Pass at District Boxing Club is expiring soon')
      expect(email.html).toContain('Hi Hoang Long,')
      expect(email.html).toContain('is set to expire on <strong>Sep 30, 2026</strong>.')
      expect(email.html).toContain('Remaining credits: 3')
      expect(email.html).toContain('click here to renew your membership')
      expect(email.text).toContain('Remaining credits: 3')
    })

    it('renders Vietnamese template correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'membership_expiring_soon',
        locale: 'vi',
        variables: vars,
      })

      expect(email.subject).toBe('District Boxing Club - Gói hội viên 10-Class Flexible Pass sắp hết hạn')
      expect(email.html).toContain('Xin chào Hoang Long,')
      expect(email.html).toContain('dự kiến sẽ hết hạn vào ngày <strong>Sep 30, 2026</strong>.')
      expect(email.html).toContain('Lượt tập còn lại: 3 buổi')
      expect(email.html).toContain('nhấn vào đây để gia hạn gói')
    })
  })

  // General layout & security tests
  describe('General layout & security checks', () => {
    it('escapes dangerous HTML characters in user inputs', () => {
      const email = renderStuvinEmail({
        templateKey: 'class_booking_confirmation',
        locale: 'en',
        variables: {
          customerName: '<script>alert("xss")</script>',
          className: 'Class & Co "VIP"',
          classDateTime: 'Sep 10, 2026',
          studioName: 'Studio <Test>',
        },
      })

      expect(email.html).not.toContain('<script>')
      expect(email.html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;')
      expect(email.html).toContain('Class &amp; Co &quot;VIP&quot;')
      expect(email.html).toContain('Studio &lt;Test&gt;')
    })

    it('generates well-formed table HTML container with Apple system font stack', () => {
      const email = renderStuvinEmail({
        templateKey: 'customer_registration_confirmation',
        locale: 'en',
        variables: {
          customerName: 'Alice',
          loginUrl: 'http://localhost:4000/login',
        },
      })

      expect(email.html).toContain('<!DOCTYPE html>')
      expect(email.html).toContain('-apple-system, BlinkMacSystemFont, \'Segoe UI\'')
      expect(email.html).toContain('max-width: 580px;')
      expect(email.html).toContain('</table>')
      expect(email.html).toContain('</body>')
    })
  })

  // 21. verify_email_otp (STUVIN Parity Verification Code)
  describe('21. verify_email_otp', () => {
    it('renders English verification code matching STUVIN Image 1 exactly', () => {
      const email = renderStuvinEmail({
        templateKey: 'verify_email_otp',
        locale: 'en',
        variables: {
          code: '85514',
        },
      })

      expect(email.subject).toBe('Verify your email')
      expect(email.html).toContain('Hello,')
      expect(email.html).toContain('Here is your verification code:')
      expect(email.html).toContain('85514')
      expect(email.html).toContain('- The STUVIN Team')
      // System email must NOT contain any <img> logo
      expect(email.html).not.toContain('<img')

      expect(email.text).toContain('Hello,')
      expect(email.text).toContain('Here is your verification code:')
      expect(email.text).toContain('85514')
      expect(email.text).toContain('- The STUVIN Team')
    })

    it('renders Vietnamese verification code correctly', () => {
      const email = renderStuvinEmail({
        templateKey: 'verify_email_otp',
        locale: 'vi',
        variables: {
          code: '60381',
        },
      })

      expect(email.subject).toBe('Xác thực email của bạn')
      expect(email.html).toContain('Xin chào,')
      expect(email.html).toContain('Đây là mã xác thực của bạn:')
      expect(email.html).toContain('60381')
      expect(email.html).toContain('- Đội ngũ STUVIN')
      expect(email.html).not.toContain('<img')

      expect(email.text).toContain('Xin chào,')
      expect(email.text).toContain('Đây là mã xác thực của bạn:')
      expect(email.text).toContain('60381')
      expect(email.text).toContain('- Đội ngũ STUVIN')
    })

    it('throws error when code variable is missing', () => {
      expect(() => {
        renderStuvinEmail({
          templateKey: 'verify_email_otp',
          locale: 'en',
          variables: {
            code: '',
          },
        })
      }).toThrow('Missing required variables')
    })
  })

  // 22. Architectural Brand & Logo Parity Checks
  describe('22. Architectural Brand & Logo Parity Checks', () => {
    it('ensures all System / Platform emails have NO logo and signature is STUVIN Team', () => {
      const systemTemplates = [
        renderStuvinEmail({
          templateKey: 'verify_email_otp',
          locale: 'en',
          variables: { code: '12345' },
        }),
        renderStuvinEmail({
          templateKey: 'verify_email_address',
          locale: 'en',
          variables: { userName: 'Jane', verificationUrl: 'https://stuvin.com/verify?token=123' },
        }),
        renderStuvinEmail({
          templateKey: 'customer_registration_confirmation',
          locale: 'en',
          variables: { customerName: 'Jane', loginUrl: 'https://stuvin.com/login' },
        }),
        renderStuvinEmail({
          templateKey: 'password_reset_request',
          locale: 'en',
          variables: { userName: 'Jane', resetUrl: 'https://stuvin.com/reset?token=123' },
        }),
        renderStuvinEmail({
          templateKey: 'security_new_login',
          locale: 'en',
          variables: { userName: 'Jane', ipAddress: '1.2.3.4', location: 'Hanoi', device: 'Chrome', dateTime: '2026-10-21' },
        }),
      ]

      for (const email of systemTemplates) {
        // Zero logos
        expect(email.html).not.toContain('<img')
        // Clean white background
        expect(email.html).toContain('background-color: #ffffff')
        // The STUVIN Team signature
        expect(email.html).toContain('- The STUVIN Team')
        expect(email.text).toContain('- The STUVIN Team')
      }
    })

    it('ensures Studio emails contain Powered by STUVIN and Unsubscribe links', () => {
      const studioEmail = renderStuvinEmail({
        templateKey: 'class_booking_confirmation',
        locale: 'en',
        variables: {
          customerName: 'Jane',
          className: 'Ballet',
          classDateTime: 'Tomorrow at 9 AM',
          studioName: 'Dance Studio',
          unsubscribeUrl: 'https://dancestudio.stuvin.com/unsub',
        },
      })

      expect(studioEmail.html).toContain('Powered by STUVIN')
      expect(studioEmail.html).toContain('Want to unsubscribe from Dance Studio\'s transactional emails?')
      expect(studioEmail.html).toContain('Unsubscribe')
    })
  })
})
