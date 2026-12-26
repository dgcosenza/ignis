// Query indexes for hot dashboard reads and status-check sweeps.
// Written idempotently so upgrades and rollbacks are safe.
const INDEXES = [
  { table: 'apps', fields: ['isPublic', 'orderId'], name: 'apps_public_order' },
  { table: 'apps', fields: ['statusCheckEnabled'], name: 'apps_status_check' },
  {
    table: 'app_categories',
    fields: ['isPublic', 'orderId'],
    name: 'app_categories_public_order',
  },
  {
    table: 'categories',
    fields: ['isPublic', 'orderId'],
    name: 'categories_public_order',
  },
];

const up = async (query) => {
  for (const { table, fields, name } of INDEXES) {
    const existing = await query.showIndex(table);
    if (!existing.some((idx) => idx.name === name)) {
      await query.addIndex(table, fields, { name });
    }
  }
};

const down = async (query) => {
  for (const { table, name } of INDEXES) {
    const existing = await query.showIndex(table);
    if (existing.some((idx) => idx.name === name)) {
      await query.removeIndex(table, name);
    }
  }
};

module.exports = { up, down };
