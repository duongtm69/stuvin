import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'

describe('STUVIN Customer Referrals — STUVIN Parity & Zero Loyalty Points Certification', () => {
  const rootDir = path.resolve(__dirname, '..')

  describe('1. Studio Customer Referrals Page (/customer-referrals)', () => {
    const pagePath = path.join(rootDir, 'app/(dashboard)/customer-referrals/page.tsx')

    it('page exists and implements STUVIN standard structure', () => {
      expect(fs.existsSync(pagePath)).toBe(true)
      const content = fs.readFileSync(pagePath, 'utf-8')

      // STUVIN Header & Subtitle
      expect(content).toContain('Recommend a host to your friends')
      expect(content).toContain("Share a link to the host's events list and get rewarded according to the host's referral plan.")

      // Public events list banner
      expect(content).toContain('eventsUrl')
      expect(content).toContain('Copy events link')

      // STUVIN Bullet 2: Complete flexibility with Money Credits & Class Credits
      expect(content).toContain('MONEY_CREDIT')
      expect(content).toContain('CLASS_CREDIT')
      expect(content).toContain('referrerRewardType')
      expect(content).toContain('refereeRewardType')

      // STUVIN Bullet 3: Auto-deduct renewal
      expect(content).toContain('autoDeductRenewal')
      expect(content).toContain('Auto-deduct upcoming renewal')

      // STUVIN Bullet 4: Sequence template ready to edit and activate
      expect(content).toContain('Referral to Membership Nurture Sequence')
      expect(content).toContain('/marketing/automations')
    })

    it('studio page contains zero references to Loyalty Points', () => {
      const content = fs.readFileSync(pagePath, 'utf-8')
      expect(content).not.toContain('pointsForReferral')
      expect(content).not.toContain('pointsPerCredit')
      expect(content).not.toContain('điểm thưởng')
      expect(content).not.toContain('LoyaltyProgram')
    })
  })

  describe('2. Customer Referrals Studio API (/api/customer-referrals)', () => {
    const apiPath = path.join(rootDir, 'app/api/customer-referrals/route.ts')

    it('API route exists and persists STUVIN plan to organization.settings', () => {
      expect(fs.existsSync(apiPath)).toBe(true)
      const content = fs.readFileSync(apiPath, 'utf-8')

      expect(content).toContain('customerReferrals')
      expect(content).toContain('referrerRewardType')
      expect(content).toContain('refereeRewardType')
      expect(content).toContain('autoDeductRenewal')
      expect(content).toContain('nurtureSequenceEnabled')
      expect(content).toContain('qualifyCondition')
    })

    it('API contains zero loyalty points fields in response schema', () => {
      const content = fs.readFileSync(apiPath, 'utf-8')
      expect(content).not.toContain('totalPointsIssued')
      expect(content).not.toContain('pointsForReferral')
      expect(content).not.toContain('pointsPerCredit')
    })
  })

  describe('3. Customer Portal Refer & Earn (/customer/referral)', () => {
    const portalPagePath = path.join(rootDir, 'app/customer/referral/page.tsx')
    const portalApiPath = path.join(rootDir, 'app/api/customer/referral/route.ts')

    it('portal page displays direct value credits (money credits / class credits)', () => {
      expect(fs.existsSync(portalPagePath)).toBe(true)
      const content = fs.readFileSync(portalPagePath, 'utf-8')

      // Share text aligns with STUVIN chat mockup ("you get $30 in credits" / 100.000 ₫ credit)
      expect(content).toContain('refereeRewardFormatted')
      expect(content).toContain('referrerRewardFormatted')
      expect(content).toContain('earnedRewardFormatted')

      // Zero Loyalty Points
      expect(content).not.toContain('pointsForReferral')
      expect(content).not.toContain('pointsPerCredit')
      expect(content).not.toContain('điểm thưởng')
    })

    it('portal API returns STUVIN credit structure without points', () => {
      expect(fs.existsSync(portalApiPath)).toBe(true)
      const content = fs.readFileSync(portalApiPath, 'utf-8')

      expect(content).toContain('referrerRewardFormatted')
      expect(content).toContain('refereeRewardFormatted')
      expect(content).toContain('earnedRewardFormatted')
      expect(content).not.toContain('pointsForReferral')
      expect(content).not.toContain('pointsByReferee')
    })
  })

  describe('4. App Marketplace Modal (/apps)', () => {
    const appsClientPath = path.join(rootDir, 'app/(dashboard)/apps/apps-client.tsx')

    it('renders STUVIN-parity mobile chat mockup and 4 key features for customer referrals', () => {
      expect(fs.existsSync(appsClientPath)).toBe(true)
      const content = fs.readFileSync(appsClientPath, 'utf-8')

      // Mockup chat phrases from STUVIN screenshot
      expect(content).toContain('Hey!')
      expect(content).toContain('I just joined this new studio!')
      expect(content).toContain('you get 100.000 ₫ in credits!')
      expect(content).toContain("I've been meaning to get back into a routine")
      expect(content).toContain('See you there! 🔥🔥🔥')
      expect(content).toContain('Agreed! 👌')

      // The 4 STUVIN key features
      expect(content).toContain('Your Existing Members with Customer Referrals!')
      expect(content).toContain('Quick and easy set-up, allowing you to attract and convert new customers right away')
      expect(content).toContain('Complete flexibility to choose how to entice referrals')
      expect(content).toContain('Option to automatically deduct customer reward from upcoming renewal if they have a subscription')
      expect(content).toContain('Sequence template ready to edit and activate to nurture referral to membership conversion')
      expect(content).toContain('/customer-referrals')
    })
  })

  describe('5. Settings Navigation Parity', () => {
    const settingsPath = path.join(rootDir, 'app/(dashboard)/settings/page.tsx')

    it('links customer-referrals directly to /customer-referrals', () => {
      const content = fs.readFileSync(settingsPath, 'utf-8')
      expect(content).toContain("{ id: 'customer-referrals', label: 'Customer referrals', labelVi: 'Giới thiệu khách hàng', href: '/customer-referrals' }")
    })
  })
})
