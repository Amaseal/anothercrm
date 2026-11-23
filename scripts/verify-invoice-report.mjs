import assert from 'node:assert/strict';
import { createServer } from 'vite';
import * as XLSX from 'xlsx';

// Mocked database only: never reads or changes customer records.
const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
try {
	const { parseReportParams, summarizeInvoices, invoiceReportWorkbook } =
		await server.ssrLoadModule('/src/lib/invoice-report.ts');
	const { db } = await server.ssrLoadModule('/src/lib/server/db/index.ts');
	const { PgDialect } = await server.ssrLoadModule('/node_modules/drizzle-orm/pg-core/index.js');
	const { GET } = await server.ssrLoadModule('/src/routes/api/invoices/report/+server.ts');
	const dialect = new PgDialect();
	const filters = parseReportParams(new URLSearchParams('from=2025-10-01&to=2025-10-31'));
	assert.equal(filters.type, 'invoice');
	for (const query of [
		'from=2025-02-30&to=2025-03-01',
		'from=2025-10-31&to=2025-10-01',
		'from=2025-10-01&to=2025-10-31&vat=bad',
		'from=2025-10-01&to=2025-10-31&type=bad',
		'from=&to='
	])
		assert.throws(() => parseReportParams(new URLSearchParams(query)));
	assert.doesNotThrow(() =>
		parseReportParams(new URLSearchParams('from=2024-02-29&to=2024-02-29'))
	);

	const base = {
		id: 1,
		invoiceNumber: '=1+1',
		issueDate: '2025-10-01',
		clientName: '=HYPERLINK("bad")',
		documentType: 'invoice',
		status: 'paid',
		currency: 'EUR',
		subtotal: 10001,
		taxRate: 21,
		taxAmount: 2100,
		total: 12101
	};
	const invoices = [
		base,
		{ ...base, id: 2, subtotal: 123, taxRate: 0, taxAmount: 0, total: 123 },
		{ ...base, id: 3, currency: 'USD' },
		{ ...base, id: 4, subtotal: -10001, taxAmount: -2100, total: -12101 }
	];
	const summary = summarizeInvoices(invoices);
	assert.deepEqual(summary, [
		{ currency: 'EUR', count: 3, subtotal: 123, taxAmount: 0, total: 123 },
		{ currency: 'USD', count: 1, subtotal: 10001, taxAmount: 2100, total: 12101 }
	]);
	assert.deepEqual(summarizeInvoices([]), []);
	let queried = false;
	let condition;
	db.select = () => {
		queried = true;
		const query = {
			from: () => query,
			leftJoin: () => query,
			where: (value) => {
				condition = dialect.sqlToQuery(value);
				return query;
			},
			orderBy: async () => invoices
		};
		return query;
	};
	const event = (user, query = 'from=2025-10-01&to=2025-10-31') => ({
		locals: { user },
		url: new URL(`http://localhost/api/invoices/report?${query}`)
	});
	await assert.rejects(
		() => GET(event(null)),
		(error) => error.status === 401
	);
	for (const type of ['client', 'user']) {
		await assert.rejects(
			() => GET(event({ type })),
			(error) => error.status === 403
		);
	}
	await assert.rejects(
		() => GET(event({ type: 'admin' }, 'from=bad')),
		(error) => error.status === 400
	);
	assert.equal(queried, false);
	const response = await GET(event({ type: 'admin' }));
	const report = await response.json();
	assert.deepEqual(report.summary, summary);
	assert.equal(response.headers.get('cache-control'), 'private, no-store');
	assert.match(condition.sql, /"issue_date" >=/);
	assert.match(condition.sql, /"issue_date" <=/);
	assert.deepEqual(condition.params, ['2025-10-01', '2025-10-31', 'proforma']);
	for (const vat of ['with', 'without']) {
		await GET(event({ type: 'admin' }, `from=2025-10-01&to=2025-10-31&vat=${vat}&type=all`));
		assert.match(condition.sql, vat === 'with' ? /"tax_amount" <>/ : /"tax_amount" =/);
		assert.deepEqual(condition.params, ['2025-10-01', '2025-10-31', 0]);
	}
	const headers = [
		'Number',
		'Date',
		'Client',
		'Type',
		'Status',
		'Currency',
		'Subtotal',
		'Rate',
		'VAT',
		'Total'
	];
	const workbook = XLSX.read(await invoiceReportWorkbook(report, headers), { type: 'array' });
	assert.deepEqual(workbook.SheetNames, ['Invoices', 'Summary']);
	assert.equal(workbook.Sheets.Invoices.A2.t, 's');
	assert.equal(workbook.Sheets.Invoices.A2.f, undefined);
	assert.equal(workbook.Sheets.Invoices.C2.f, undefined);
	assert.equal(workbook.Sheets.Invoices.G2.v, 100.01);
	assert.equal(workbook.Sheets.Invoices.I2.v, 21);
	assert.equal(workbook.Sheets.Summary.E4.v, 1.23);
	console.log(
		'Invoice report checks passed: validation, permissions, SQL filters, cents, currencies, and Excel.'
	);
} finally {
	await server.close();
}
