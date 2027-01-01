'use strict';

const SCHEMA = 'milad-v7-server/2';
const CREATED_AT = '2026-12-01T12:00:00.000Z';

function publicDemoDb() {
  const projects = [
    {
      id: 'demo_music_lab', title: 'آزمایشگاه موسیقی نمایشی', kind: 'music',
      specialtyId: 'music', status: 'active', source: 'synthetic-public-demo',
      sample: true, createdAt: CREATED_AT, updatedAt: CREATED_AT,
    },
    {
      id: 'demo_portal_lab', title: 'نمونهٔ مدیریت پروژه', kind: 'project',
      specialtyId: 'tech', status: 'in_progress', source: 'synthetic-public-demo',
      sample: true, createdAt: CREATED_AT, updatedAt: CREATED_AT,
    },
  ];
  const tasks = [
    {
      id: 'demo_task_design', title: 'بازبینی نمونهٔ رابط کاربری', projectId: 'demo_portal_lab',
      kind: 'task', category: 'design', priority: 'normal', responsibleAgent: 'manual_demo',
      source: 'quick_capture', dueDate: '2026-12-30', attachments: [], notes: 'رکورد ساختگی؛ هیچ کاری ارسال یا ذخیره نمی‌شود.',
      status: 'progress', revision: 1, createdAt: CREATED_AT, updatedAt: CREATED_AT, sample: true,
    },
    {
      id: 'demo_task_music', title: 'مرور فهرست نسخه‌های نمونه', projectId: 'demo_music_lab',
      kind: 'task', category: 'music', priority: 'low', responsibleAgent: 'manual_demo',
      source: 'quick_capture', dueDate: '2026-12-31', attachments: [], notes: 'دادهٔ نمایشی و غیرواقعی.',
      status: 'draft', revision: 1, createdAt: CREATED_AT, updatedAt: CREATED_AT, sample: true,
    },
  ];
  const operation = { id: 'demo_operation_review', type: 'mission.prepare' };
  const mission = {
    id: 'demo_mission_review', projectId: 'demo_portal_lab', taskId: null,
    title: 'نمونهٔ ساختگیِ آماده‌سازی گزارش', destinationAgent: 'manual_demo', skill: 'review',
    workflow: 'prepare_only', deliverables: ['result_report'], attachments: [], referenceUrls: [],
    engineeringPrompt: 'محتوای نمایشی؛ هیچ اجرای بیرونی انجام نمی‌شود.', status: 'prepared',
    operationId: operation.id, createdAt: CREATED_AT, updatedAt: CREATED_AT, sample: true,
  };
  const receipt = {
    id: 'demo_receipt_review', operationId: operation.id, operation,
    status: 'prepared', payloadHash: 'synthetic-demo-only', createdAt: CREATED_AT,
    revision: 1, sample: true,
  };
  return {
    schema: SCHEMA, revision: 1, projects, tasks, projectAliases: {},
    missions: [mission], receipts: [receipt], audioAssets: [], audioAnalyses: [],
    audioOperations: [], smartCoverPlans: [], coverAssets: [], coverCandidates: [],
    coverApplications: [], persianPreflights: [], persianEvaluations: [],
    pimiIdempotency: {}, idempotency: {}, taskUpdateIdempotency: {}, emergencyStop: false,
  };
}

module.exports = { publicDemoDb };
