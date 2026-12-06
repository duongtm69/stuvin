import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TeacherAppointmentAssignmentTable, type TeacherAppointmentAssignmentData } from '../app/(dashboard)/teachers/[id]/teacher-board-assignments'

// Declared presentation fixtures; database assignment provenance is qualified by the HTTP suite.
const assignments: TeacherAppointmentAssignmentData = {
  access: 'AVAILABLE',
  boards: [{ id: 'board_a', name: 'STUVIN assigned Board', color: '#123ABC', payRate: null }],
  services: [{ id: 'service_a', offeringId: 'offering_a', name: 'STUVIN assigned service', durationMinutes: 60, boardIds: ['board_a'] }],
  addons: [{ id: 'addon_a', name: 'STUVIN linked add-on', durationMinutes: 15, serviceIds: ['service_a'] }],
}
const render = (tab: 'boards' | 'services' | 'addons', data = assignments, en = true) => renderToStaticMarkup(createElement(TeacherAppointmentAssignmentTable, { assignments: data, tab, en }))

describe('Teacher appointment assignment categories', () => {
  it('shows an unconfigured Board pay rate explicitly and keeps configuration unavailable without an action', () => {
    const html = render('boards')
    expect(html).toContain('STUVIN assigned Board'); expect(html).toContain('Not configured')
    expect(html).toContain('disabled=""'); expect(html).not.toContain('STUVIN assigned service'); expect(html).not.toContain('$0')
  })
  it('renders the service category with its real duration and originating Board, rather than repeating Board rows', () => {
    const html = render('services')
    expect(html).toContain('STUVIN assigned service'); expect(html).toContain('60 minutes'); expect(html).toContain('STUVIN assigned Board')
    expect(html).not.toContain('Pay rate'); expect(html).not.toContain('STUVIN linked add-on'); expect(html).toContain('requesting a quote')
  })
  it('renders an add-on with its linked service and without an invented effective price', () => {
    const html = render('addons')
    expect(html).toContain('STUVIN linked add-on'); expect(html).toContain('15 minutes'); expect(html).toContain('STUVIN assigned service')
    expect(html).not.toContain('STUVIN assigned Board'); expect(html).not.toContain('$'); expect(html).not.toContain('Pay rate')
  })
  it('does not expose cached assignment names when the panel is restricted', () => {
    const html = render('services', { ...assignments, access: 'RESTRICTED' })
    expect(html).toContain('role="alert"'); expect(html).not.toContain('STUVIN assigned'); expect(html).not.toContain('<table')
  })
  it('shows a truthful localized empty category without replacing it with another category', () => {
    const html = render('addons', { ...assignments, addons: [] }, false)
    expect(html).toContain('Chưa có phân công trong mục này.'); expect(html).not.toContain('STUVIN assigned Board')
  })
})
