import { expect, test } from '@playwright/test'
import { platformPrisma } from '@stuvin/db'

const slug = `webchat-e2e-${Date.now().toString(36)}`
let organizationId: string

test.beforeAll(async () => {
  const org = await platformPrisma.organization.create({
    data: {
      name: 'Webchat E2E Studio',
      slug,
      settings: {
        webchat: {
          widgetColor: '#2455AA',
          greetingText: 'How can we help you?',
          isEnabled: true,
        },
      },
    },
  })
  organizationId = org.id

  const pipeline = await platformPrisma.leadPipeline.create({
    data: { organizationId, name: 'Main', isDefault: true },
  })
  await platformPrisma.leadPipelineStage.create({
    data: { organizationId, pipelineId: pipeline.id, name: 'New', position: 0 },
  })
})

test.afterAll(async () => {
  if (!organizationId) return
  await platformPrisma.leadActivity.deleteMany({ where: { organizationId } })
  await platformPrisma.lead.deleteMany({ where: { organizationId } })
  await platformPrisma.leadPipelineStage.deleteMany({ where: { organizationId } })
  await platformPrisma.leadPipeline.deleteMany({ where: { organizationId } })
  await platformPrisma.organization.delete({ where: { id: organizationId } })
  await platformPrisma.$disconnect()
})

test('embedded contact form saves a real CRM lead and respects disable setting', async ({ page }) => {
  await page.setContent(`<script src="http://localhost:4000/webchat-widget.js" data-studio="${slug}" async></script>`)

  const launcher = page.getByRole('button', { name: /Mở biểu mẫu liên hệ/ })
  await expect(launcher).toBeVisible()
  const frameResponsePromise = page.waitForResponse((response) => response.url().includes(`/webchat/embed/${slug}`), { timeout: 30_000 })
  await launcher.click()
  const frameResponse = await frameResponsePromise
  expect(frameResponse.status()).toBe(200)

  const form = page.frameLocator('iframe[title^="Biểu mẫu liên hệ"]')
  await expect(form.getByRole('heading', { name: 'Liên hệ studio' })).toBeVisible({ timeout: 20_000 })
  await form.getByLabel('Họ và tên *').fill('Nguyễn Khách Thật')
  await form.getByLabel('Số điện thoại *').fill('0912345678')
  await form.getByLabel('Nội dung cần tư vấn').fill('Tôi muốn đăng ký lớp riêng tư bốn người.')
  await form.getByRole('button', { name: 'Gửi yêu cầu tư vấn' }).click()
  await expect(form.getByRole('status')).toContainText('Studio đã nhận được thông tin')

  const lead = await platformPrisma.lead.findFirst({
    where: { organizationId, phone: '0912345678', deletedAt: null },
    include: { activities: true },
  })
  expect(lead?.displayName).toBe('Nguyễn Khách Thật')
  expect(lead?.sourceKey).toBe('webchat_lead_form')
  expect(lead?.activities.some((activity) => activity.organizationId === organizationId)).toBe(true)

  await platformPrisma.organization.update({
    where: { id: organizationId },
    data: { settings: { webchat: { widgetColor: '#2455AA', greetingText: 'How can we help you?', isEnabled: false } } },
  })

  const disabledResponse = page.waitForResponse((response) => response.url().includes('/api/public/webchat/config?studio=') && response.status() === 404)
  await page.setContent(`<script src="http://localhost:4000/webchat-widget.js?disabled=1" data-studio="${slug}" async></script>`)
  await disabledResponse
  await expect(page.getByRole('button', { name: /Mở biểu mẫu liên hệ/ })).toHaveCount(0)

  const disabledLead = await page.request.post('http://localhost:4000/api/public/webchat/lead', {
    data: { studioSlug: slug, name: 'Khách khác', phone: '0987654321' },
  })
  expect(disabledLead.status()).toBe(403)
  expect(await platformPrisma.lead.count({ where: { organizationId } })).toBe(1)
})
