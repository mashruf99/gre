/**
 * Every study route needs a signed-in user (auth: {}), and each action is
 * granted per role in src/index.ts. The admin handlers check the role again.
 */
export default {
  routes: [
    { method: 'GET', path: '/study/state', handler: 'study.state', config: { policies: [], auth: {} } },
    { method: 'GET', path: '/study/words', handler: 'study.words', config: { policies: [], auth: {} } },
    { method: 'PUT', path: '/study/progress', handler: 'study.progress', config: { policies: [], auth: {} } },
    { method: 'PUT', path: '/study/favorites', handler: 'study.favorite', config: { policies: [], auth: {} } },
    { method: 'POST', path: '/study/quiz/start', handler: 'study.startQuiz', config: { policies: [], auth: {} } },
    { method: 'POST', path: '/study/quiz/finish', handler: 'study.finishQuiz', config: { policies: [], auth: {} } },
    { method: 'POST', path: '/study/payments', handler: 'study.submitPayment', config: { policies: [], auth: {} } },
    { method: 'GET', path: '/study/admin/users', handler: 'admin.users', config: { policies: [], auth: {} } },
    { method: 'POST', path: '/study/admin/users/:id/extend', handler: 'admin.extend', config: { policies: [], auth: {} } },
    { method: 'POST', path: '/study/admin/users/:id/revoke', handler: 'admin.revoke', config: { policies: [], auth: {} } },
    { method: 'POST', path: '/study/admin/users/:id/sign-out', handler: 'admin.signOut', config: { policies: [], auth: {} } },
    { method: 'DELETE', path: '/study/admin/users/:id', handler: 'admin.deleteUser', config: { policies: [], auth: {} } },
    { method: 'POST', path: '/study/admin/users/:id/block', handler: 'admin.block', config: { policies: [], auth: {} } },
    { method: 'GET', path: '/study/admin/sales', handler: 'admin.sales', config: { policies: [], auth: {} } },
    { method: 'GET', path: '/study/admin/log', handler: 'admin.log', config: { policies: [], auth: {} } },
    { method: 'GET', path: '/study/admin/words', handler: 'admin.words', config: { policies: [], auth: {} } },
    { method: 'GET', path: '/study/admin/payments', handler: 'admin.payments', config: { policies: [], auth: {} } },
    { method: 'POST', path: '/study/admin/payments/:id/approve', handler: 'admin.approve', config: { policies: [], auth: {} } },
    { method: 'POST', path: '/study/admin/payments/:id/reject', handler: 'admin.reject', config: { policies: [], auth: {} } },
    { method: 'POST', path: '/study/admin/words', handler: 'admin.importWords', config: { policies: [], auth: {} } },
    { method: 'DELETE', path: '/study/admin/words/:masterId', handler: 'admin.deleteWord', config: { policies: [], auth: {} } },
    { method: 'PUT', path: '/study/admin/settings', handler: 'admin.settings', config: { policies: [], auth: {} } },
  ],
};
