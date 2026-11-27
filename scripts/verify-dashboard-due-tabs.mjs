import assert from 'node:assert/strict';
import { createServer } from 'vite';

// Mocked database only: no customer records are read or changed.
const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
try {
	const { db } = await server.ssrLoadModule('/src/lib/server/db/index.ts');
	const { PgDialect } = await server.ssrLoadModule('/node_modules/drizzle-orm/pg-core/index.js');
	const dialect = new PgDialect();
	let urgentQuery;
	db.select = (fields) => {
		const result = fields.count ? [{ count: 0 }] : [];
		const query = {
			then: (resolve, reject) => Promise.resolve(result).then(resolve, reject)
		};
		for (const method of ['from', 'leftJoin', 'groupBy', 'having', 'orderBy', 'limit'])
			query[method] = () => query;
		query.where = (condition) => {
			if (fields.responsibleName) urgentQuery = dialect.sqlToQuery(condition);
			return query;
		};
		return query;
	};
	db.query.tabGroup.findMany = async () => [];
	db.query.tab.findMany = async () => [];
	const { load } = await server.ssrLoadModule('/src/routes/(app)/+page.server.ts');
	await load({
		locals: { user: { id: 'staff', type: 'admin' } },
		url: new URL('http://localhost/'),
		cookies: { get: () => undefined }
	});
	assert.match(
		urgentQuery.sql,
		/\("tabs"\."id" is null or "tabs"\."hide_from_dashboard_due_tasks" = \$\d+\)/
	);
	assert.ok(urgentQuery.params.includes(false), 'Only tabs not marked hidden are included');
	assert.match(urgentQuery.sql, /"tasks"\."end_date" < /, 'Overdue tasks remain in the query');

	const { locales } = await server.ssrLoadModule('/src/lib/paraglide/runtime.js');
	for (const suffix of ['', '/[id]']) {
		const { actions } = await server.ssrLoadModule(
			`/src/routes/(app)/projekti/struktura/saraksti${suffix}/+page.server.ts`
		);
		for (const hidden of [true, false]) {
			let saved;
			const mutation = {
				values: (value) => {
					if ('hideFromDashboardDueTasks' in value) saved = value;
					return mutation;
				},
				set: (value) => {
					if ('hideFromDashboardDueTasks' in value) saved = value;
					return mutation;
				},
				where: async () => {},
				returning: async () => [{ id: 1 }]
			};
			db.insert = () => mutation;
			db.update = () => mutation;
			const form = new FormData();
			form.set('group', '1');
			form.set('color', '#ffffff');
			for (const locale of locales) form.set(`title-${locale}`, 'Test tab');
			if (hidden) form.set('hideFromDashboardDueTasks', 'on');
			await assert.rejects(
				() => actions.default({ request: { formData: async () => form }, params: { id: '1' } }),
				(error) => error.status === 303
			);
			assert.equal(saved.hideFromDashboardDueTasks, hidden);
		}
	}
	console.log(
		'Dashboard due-tab checks passed: SQL filter, create/edit, and re-enabling. No live DB calls.'
	);
} finally {
	await server.close();
}
