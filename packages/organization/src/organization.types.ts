/**
 * packages/organization/src/organization.types.ts
 * Organization preferences and terminology definitions for Phase 2.0
 */

export type TerminologyPreset =
  | 'fitness_studio'
  | 'yoga_center'
  | 'dance_academy'
  | 'tutoring'

export interface TerminologyConfig {
  preset: TerminologyPreset
  classLabel: string       // e.g. "Class", "Session", "Lesson"
  classPlural: string     // e.g. "Classes", "Sessions", "Lessons"
  teacherLabel: string     // e.g. "Teacher", "Instructor", "Tutor"
  teacherPlural: string   // e.g. "Teachers", "Instructors", "Tutors"
  studentLabel: string     // e.g. "Student", "Practitioner", "Member", "Learner"
  studentPlural: string   // e.g. "Students", "Practitioners", "Members", "Learners"
}

export interface OrganizationPreferences {
  country: string           // e.g. "VN", "US", "SG"
  locale: string            // e.g. "vi-VN", "en-US"
  timezone: string          // e.g. "Asia/Ho_Chi_Minh", "America/New_York"
  currency: string          // e.g. "VND", "USD", "EUR"
  dateFormat: 'DD/MM/YYYY' | 'YYYY-MM-DD' | 'MM/DD/YYYY'
  timeFormat: '12h' | '24h'
  numberLocale: string      // e.g. "vi-VN", "en-US"
  terminology: TerminologyConfig
}

export const DEFAULT_ORG_PREFERENCES: OrganizationPreferences = {
  country: 'VN',
  locale: 'vi-VN',
  timezone: 'Asia/Ho_Chi_Minh',
  currency: 'VND',
  dateFormat: 'DD/MM/YYYY',
  timeFormat: '24h',
  numberLocale: 'vi-VN',
  terminology: {
    preset: 'fitness_studio',
    classLabel: 'Class',
    classPlural: 'Classes',
    teacherLabel: 'Teacher',
    teacherPlural: 'Teachers',
    studentLabel: 'Student',
    studentPlural: 'Students',
  },
}
