import { error, json } from '@sveltejs/kit';
import { and, asc, eq, gte, lte, ne } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { client, invoice } from '$lib/server/db/schema';
import { invoiceExportFilter } from '$lib/server/invoice-export';
import { parseReportParams, summarizeInvoices } from '$lib/invoice-report';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) error(401, 'Unauthorized');
	if (locals.user.type !== 'admin') error(403, 'Forbidden');

	let filters;
	try {
		filters = parseReportParams(url.searchParams);
	} catch {
		error(400, 'Invalid report date range or filters');
	}

	const invoices = await db
		.select({
			id: invoice.id,
			invoiceNumber: invoice.invoiceNumber,
			issueDate: invoice.issueDate,
			clientName: client.name,
			documentType: invoice.documentType,
			status: invoice.status,
			currency: invoice.currency,
			subtotal: invoice.subtotal,
			taxRate: invoice.taxRate,
			taxAmount: invoice.taxAmount,
			total: invoice.total
		})
		.from(invoice)
		.leftJoin(client, eq(invoice.clientId, client.id))
		.where(
			and(
				gte(invoice.issueDate, filters.from),
				lte(invoice.issueDate, filters.to),
				invoiceExportFilter(filters.type),
				filters.vat === 'with'
					? ne(invoice.taxAmount, 0)
					: filters.vat === 'without'
						? eq(invoice.taxAmount, 0)
						: undefined
			)
		)
		.orderBy(asc(invoice.issueDate), asc(invoice.id));

	return json(
		{ filters, invoices, summary: summarizeInvoices(invoices) },
		{ headers: { 'Cache-Control': 'private, no-store' } }
	);
};
