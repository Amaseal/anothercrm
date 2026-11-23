export type ReportInvoice = {
	id: number;
	invoiceNumber: string;
	issueDate: string;
	clientName: string | null;
	documentType: string;
	status: string;
	currency: string;
	subtotal: number;
	taxRate: number | null;
	taxAmount: number;
	total: number;
};

export function parseReportParams(params: URLSearchParams) {
	const from = params.get('from') ?? '';
	const to = params.get('to') ?? '';
	const vat = params.get('vat') ?? 'all';
	const type = params.get('type') ?? 'invoice';
	const validDate = (value: string) =>
		/^\d{4}-\d{2}-\d{2}$/.test(value) &&
		Number.isFinite(Date.parse(value)) &&
		new Date(value).toISOString().slice(0, 10) === value;
	if (!validDate(from) || !validDate(to) || from > to) {
		throw new Error('Invalid date range');
	}
	if (!['all', 'with', 'without'].includes(vat) || !['all', 'invoice', 'proforma'].includes(type)) {
		throw new Error('Invalid report filter');
	}
	return { from, to, vat, type };
}

export function summarizeInvoices(invoices: ReportInvoice[]) {
	const groups = new Map<
		string,
		{ currency: string; count: number; subtotal: number; taxAmount: number; total: number }
	>();
	for (const invoice of invoices) {
		let group = groups.get(invoice.currency);
		if (!group) {
			group = { currency: invoice.currency, count: 0, subtotal: 0, taxAmount: 0, total: 0 };
			groups.set(invoice.currency, group);
		}
		group.count++;
		group.subtotal += invoice.subtotal;
		group.taxAmount += invoice.taxAmount;
		group.total += invoice.total;
	}
	return [...groups.values()];
}

export type InvoiceReport = {
	filters: ReturnType<typeof parseReportParams>;
	invoices: ReportInvoice[];
	summary: ReturnType<typeof summarizeInvoices>;
};

export async function invoiceReportWorkbook(report: InvoiceReport, headers: string[]) {
	const XLSX = await import('xlsx');
	const workbook = XLSX.utils.book_new();
	const sheet = XLSX.utils.aoa_to_sheet([
		headers,
		...report.invoices.map((invoice) => [
			invoice.invoiceNumber,
			invoice.issueDate,
			invoice.clientName ?? '',
			invoice.documentType,
			invoice.status,
			invoice.currency,
			invoice.subtotal / 100,
			invoice.taxRate ?? 0,
			invoice.taxAmount / 100,
			invoice.total / 100
		])
	]);
	sheet['!autofilter'] = { ref: sheet['!ref']! };
	sheet['!cols'] = headers.map(() => ({ wch: 22 }));
	XLSX.utils.book_append_sheet(workbook, sheet, 'Invoices');
	XLSX.utils.book_append_sheet(
		workbook,
		XLSX.utils.aoa_to_sheet([
			['From', report.filters.from, 'To', report.filters.to],
			['VAT filter', report.filters.vat, 'Document filter', report.filters.type],
			[headers[5], 'Count', headers[6], headers[8], headers[9]],
			...report.summary.map((group) => [
				group.currency,
				group.count,
				group.subtotal / 100,
				group.taxAmount / 100,
				group.total / 100
			])
		]),
		'Summary'
	);
	return XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}
