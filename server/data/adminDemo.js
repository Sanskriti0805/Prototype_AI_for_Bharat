/**
 * Made-up records for the public demo admin. No real person, village or case.
 * Built per call so the dates always look recent.
 */
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString()

const PEOPLE = {
  demo_u1: { name: 'Ramesh (sample)', email: 'ramesh@example.com', phone: '00000 00001' },
  demo_u2: { name: 'Sunita (sample)', email: 'sunita@example.com', phone: '00000 00002' },
  demo_u3: { name: 'Imran (sample)', email: 'imran@example.com', phone: '00000 00003' },
  demo_u4: { name: 'Lakshmi (sample)', email: 'lakshmi@example.com', phone: '00000 00004' },
}

const CASES = [
  // [id, person, type, status, panchayat, language, days ago, law, complaint]
  ['1', 'demo_u1', 'MGNREGA Wage Dispute', 'Filed', 'Rampur (sample)', 'hi', 2, 'MGNREGA Act 2005, Section 3', 'Worked 30 days on the pond project. Wages have not reached the bank account for two months.'],
  ['2', 'demo_u2', 'Land Dispute', 'In Progress', 'Rampur (sample)', 'hi', 9, 'Registration Act 1908', 'A neighbour has moved the boundary marker and is ploughing part of our field.'],
  ['3', 'demo_u3', 'Consumer Complaint', 'Resolved', 'Sitapur (sample)', 'en', 24, 'Consumer Protection Act 2019', 'The shop sold a faulty water pump and refused a refund within the warranty period.'],
  ['4', 'demo_u4', 'MGNREGA Wage Dispute', 'In Progress', 'Sitapur (sample)', 'ta', 41, 'MGNREGA Act 2005, Section 3', 'The job card shows fewer days than I worked on the road repair.'],
  ['5', 'demo_u1', 'RTI Request', 'Resolved', 'Rampur (sample)', 'hi', 68, 'Right to Information Act 2005', 'Asked for the list of ration shop beneficiaries and had no reply for 45 days.'],
  ['6', 'demo_u4', 'Pension Delay', 'Filed', 'Devgaon (sample)', 'te', 100, 'National Social Assistance Programme', 'Widow pension stopped after the bank branch was merged.'],
]

const NOTICE = 'SAMPLE LEGAL NOTICE\n\nThis is example text shown in the public demo. It does not refer to any real person or case.'

export function demoData() {
  const cases = CASES.map(([n, userId, type, status, panchayatId, language, age, lawCited, description]) => ({
    PK: `CASE#DEMO-${n}`,
    SK: 'METADATA',
    caseId: `DEMO-${n}`,
    userId, type, status, panchayatId, language, lawCited, description,
    notice: NOTICE,
    isSigned: status !== 'Filed',
    maskedAadhaar: status !== 'Filed' ? 'XXXX-XXXX-0000' : null,
    dispatchedAt: status !== 'Filed' ? daysAgo(age - 1) : null,
    respondentEmail: status !== 'Filed' ? 'office@example.com' : null,
    createdAt: daysAgo(age),
    updatedAt: daysAgo(age - 1),
  }))

  const timeline = (c) => c.dispatchedAt
    ? [{ eventId: 'EVT1', eventType: 'admin_followup', description: 'Sample follow-up sent to the complainant', createdAt: c.dispatchedAt }]
    : []

  const grievances = [
    ['1', 'Rampur (sample)', 'Hand pump near the school is broken', 'High', 'New', 3],
    ['2', 'Rampur (sample)', 'Street light not working for two weeks', 'Medium', 'Assigned', 15],
    ['3', 'Sitapur (sample)', 'Drain overflowing on the main road', 'High', 'Resolved', 38],
    ['4', 'Devgaon (sample)', 'Ration shop opens only twice a week', 'Low', 'New', 72],
  ].map(([n, panchayatId, subject, priority, status, age]) => ({
    PK: `GRIEVANCE#DEMO-${n}`, SK: 'METADATA', id: `DEMO-G${n}`,
    panchayatId, subject, priority, status, submittedBy: 'Sample resident',
    description: `${subject}. Example text for the public demo.`, createdAt: daysAgo(age),
  }))

  const meetings = [
    ['1', 'Rampur (sample)', 'Gram Sabha', 42, 12],
    ['2', 'Sitapur (sample)', 'Ward Meeting', 18, 45],
  ].map(([n, panchayatId, meetingType, attendees, age]) => {
    const meetingDate = daysAgo(age).slice(0, 10)
    return {
      PK: `PANCHAYAT#${panchayatId}`, SK: `MEETING#${meetingDate}#DEMO-${n}`, meetingId: `DEMO-M${n}`,
      panchayatId, meetingType, attendees, meetingDate, location: 'Panchayat Bhawan (sample)',
      transcript: 'Example transcript for the public demo.',
      minutes: {
        agenda_items: ['Drinking water', 'School repairs'],
        key_decisions: ['Repair the hand pump near the school', 'Get two quotes for the school roof'],
        action_items: [{ task: 'Call the pump mechanic', assigned: 'Sample secretary', deadline: 'Next week' }],
        schemes_discussed: ['Jal Jeevan Mission'],
        funds_approved: 'Rs. 25,000 for the pump repair (sample)',
        next_meeting: 'First Monday of next month',
        summary_hindi: 'यह सार्वजनिक डेमो के लिए नमूना सारांश है।',
      },
      createdAt: daysAgo(age),
    }
  })

  const year = new Date().getFullYear()
  const budgets = [
    ['Rampur (sample)', 5, [['Water & Sanitation', 400000, 260000], ['Road Construction', 600000, 310000], ['Health & Nutrition', 200000, 90000]]],
    ['Sitapur (sample)', 20, [['Education Infrastructure', 350000, 300000], ['MGNREGA Works', 800000, 420000]]],
  ].map(([panchayatId, age, rows]) => ({
    PK: `BUDGET#${panchayatId}`, SK: `YEAR#${year}`, panchayatId, year, updatedAt: daysAgo(age),
    allocations: rows.map(([category, allocated, spent]) => ({ category, allocated, spent })),
  }))

  const alerts = [{
    PK: 'ALERT#DEMO-1', panchayatId: 'Rampur (sample)', type: 'MGNREGA_PATTERN', severity: 'warning', count: 5,
    message: 'Sample alert: 5 MGNREGA wage complaints this month. Consider escalating to the block office.',
    createdAt: daysAgo(1), resolved: false,
  }]

  return { people: PEOPLE, cases, timeline, grievances, meetings, budgets, alerts }
}
