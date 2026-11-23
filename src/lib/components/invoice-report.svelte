<script lang="ts">
	import { base } from '$app/paths';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Select from '$lib/components/ui/select';
	import * as Table from '$lib/components/ui/table';
	import * as m from '$lib/paraglide/messages';
	import {
		invoiceReportWorkbook,
		parseReportParams,
		type InvoiceReport
	} from '$lib/invoice-report';
	import { toast } from 'svelte-sonner';
	import FileChartColumn from '@lucide/svelte/icons/file-chart-column';

	let from = $state('');
	let to = $state('');
	let vat = $state('all');
	let type = $state('invoice');
	let loading = $state(false);
	let exporting = $state(false);
	let report = $state<InvoiceReport | null>(null);
	let view = $state('table');
	const vatOptions = $derived([
		{ value: 'all', label: m['invoices.report.all_vat']() },
		{ value: 'with', label: m['invoices.report.with_vat']() },
		{ value: 'without', label: m['invoices.report.without_vat']() }
	]);
	const typeOptions = $derived([
		{ value: 'invoice', label: m['invoices.export_invoices']() },
		{ value: 'all', label: m['invoices.export_all']() },
		{ value: 'proforma', label: m['invoices.export_proformas']() }
	]);
	const headers = $derived([
		m['invoices.number'](),
		m['invoices.issue_date'](),
		m['invoices.client'](),
		m['invoices.type'](),
		m['invoices.status'](),
		m['invoices.report.currency'](),
		m['invoices.summary.subtotal'](),
		m['invoices.report.vat_rate'](),
		m['invoices.summary.vat'](),
		m['invoices.total']()
	]);

	function money(cents: number, currency: string) {
		return `${(cents / 100).toFixed(2)} ${currency}`;
	}

	async function generate(event: SubmitEvent) {
		event.preventDefault();
		const params = new URLSearchParams({ from, to, vat, type });
		try {
			parseReportParams(params);
		} catch {
			toast.error(m['invoices.report.invalid_dates']());
			return;
		}
		loading = true;
		report = null;
		try {
			const response = await fetch(`${base}/api/invoices/report?${params}`);
			if (!response.ok) throw new Error('Report request failed');
			report = await response.json();
		} catch {
			toast.error(m['invoices.report.failed']());
		} finally {
			loading = false;
		}
	}

	async function exportExcel() {
		if (!report) return;
		exporting = true;
		try {
			const buffer = await invoiceReportWorkbook(report, headers);
			const url = URL.createObjectURL(
				new Blob([buffer], {
					type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
				})
			);
			const link = document.createElement('a');
			link.href = url;
			link.download = `invoices_${report.filters.from}_${report.filters.to}_${report.filters.vat}.xlsx`;
			link.click();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
		} catch {
			toast.error(m['invoices.report.failed']());
		} finally {
			exporting = false;
		}
	}
</script>

<Dialog.Root>
	<Dialog.Trigger>
		{#snippet child({ props })}
			<Button variant="outline" {...props}
				><FileChartColumn />{m['invoices.report.generate']()}</Button
			>
		{/snippet}
	</Dialog.Trigger>
	<Dialog.Content class="max-h-[90vh] min-w-0 overflow-x-hidden overflow-y-auto sm:max-w-6xl">
		<Dialog.Header>
			<Dialog.Title>{m['invoices.report.title']()}</Dialog.Title>
			<Dialog.Description>{m['invoices.report.description']()}</Dialog.Description>
		</Dialog.Header>
		<form onsubmit={generate} class="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-5">
			<div class="grid gap-2">
				<Label for="report-from">{m['invoices.report.from']()}</Label>
				<Input id="report-from" type="date" bind:value={from} required disabled={loading} />
			</div>
			<div class="grid gap-2">
				<Label for="report-to">{m['invoices.report.to']()}</Label>
				<Input
					id="report-to"
					type="date"
					bind:value={to}
					min={from || undefined}
					required
					disabled={loading}
				/>
			</div>
			<div class="grid gap-2">
				<Label for="report-vat">{m['invoices.summary.vat']()}</Label>
				<Select.Root type="single" bind:value={vat} disabled={loading}>
					<Select.Trigger id="report-vat" class="w-full"
						>{vatOptions.find((option) => option.value === vat)?.label}</Select.Trigger
					>
					<Select.Content>
						{#each vatOptions as option (option.value)}
							<Select.Item value={option.value} label={option.label}>{option.label}</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			</div>
			<div class="grid gap-2">
				<Label for="report-type">{m['invoices.type']()}</Label>
				<Select.Root type="single" bind:value={type} disabled={loading}>
					<Select.Trigger id="report-type" class="w-full"
						>{typeOptions.find((option) => option.value === type)?.label}</Select.Trigger
					>
					<Select.Content>
						{#each typeOptions as option (option.value)}
							<Select.Item value={option.value} label={option.label}>{option.label}</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			</div>
			<Button type="submit" disabled={loading} aria-busy={loading}
				>{m['invoices.report.generate']()}</Button
			>
		</form>
		{#if report}
			<div class="flex flex-wrap items-center gap-2">
				<p class="mr-auto text-sm">
					{report.filters.from} – {report.filters.to} · {vatOptions.find(
						(option) => option.value === report?.filters.vat
					)?.label} · {typeOptions.find((option) => option.value === report?.filters.type)?.label}
				</p>
				<Button
					variant={view === 'table' ? 'default' : 'outline'}
					onclick={() => (view = 'table')}
					aria-pressed={view === 'table'}>{m['invoices.report.table']()}</Button
				>
				<Button
					variant={view === 'graph' ? 'default' : 'outline'}
					onclick={() => (view = 'graph')}
					aria-pressed={view === 'graph'}>{m['invoices.report.graph']()}</Button
				>
				<Button
					variant="outline"
					onclick={exportExcel}
					disabled={exporting || !report.invoices.length}>{m['invoices.report.excel']()}</Button
				>
			</div>
			{#if !report.invoices.length}
				<p class="py-8 text-center text-muted-foreground">{m['invoices.report.empty']()}</p>
			{:else}
				{#each report.summary as group (group.currency)}
					<section class="space-y-3 rounded-md border p-4" aria-label={group.currency}>
						<h3 class="font-medium">
							{group.currency} · {m['invoices.report.count']()}: {group.count}
						</h3>
						<dl class="grid gap-4 sm:grid-cols-3">
							{#each [{ label: m['invoices.summary.subtotal'](), value: group.subtotal }, { label: m['invoices.summary.vat'](), value: group.taxAmount }, { label: m['invoices.total'](), value: group.total }] as metric (metric.label)}
								<div>
									<dt class="text-sm text-muted-foreground">{metric.label}</dt>
									<dd class="text-lg font-semibold">{money(metric.value, group.currency)}</dd>
									{#if view === 'graph'}
										<div class="mt-2 h-6 rounded bg-muted" aria-hidden="true">
											<div
												class="h-full rounded bg-primary"
												style:width={`${(Math.abs(metric.value) / Math.max(Math.abs(group.total), Math.abs(group.subtotal), Math.abs(group.taxAmount), 1)) * 100}%`}
											></div>
										</div>
									{/if}
								</div>
							{/each}
						</dl>
					</section>
				{/each}
				{#if view === 'table'}
					<div
						class="min-w-0 overflow-hidden rounded-md border [&_[data-slot=table-container]]:max-h-[40vh] [&_[data-slot=table-container]]:overflow-auto"
					>
						<Table.Root>
							<Table.Header
								><Table.Row
									>{#each headers as header (header)}<Table.Head>{header}</Table.Head
										>{/each}</Table.Row
								></Table.Header
							>
							<Table.Body>
								{#each report.invoices as invoice (invoice.id)}
									<Table.Row>
										<Table.Cell>{invoice.invoiceNumber}</Table.Cell>
										<Table.Cell>{invoice.issueDate}</Table.Cell>
										<Table.Cell>{invoice.clientName ?? '-'}</Table.Cell>
										<Table.Cell>{invoice.documentType}</Table.Cell>
										<Table.Cell>{invoice.status}</Table.Cell>
										<Table.Cell>{invoice.currency}</Table.Cell>
										<Table.Cell>{money(invoice.subtotal, invoice.currency)}</Table.Cell>
										<Table.Cell>{invoice.taxRate ?? 0}%</Table.Cell>
										<Table.Cell>{money(invoice.taxAmount, invoice.currency)}</Table.Cell>
										<Table.Cell>{money(invoice.total, invoice.currency)}</Table.Cell>
									</Table.Row>
								{/each}
							</Table.Body>
						</Table.Root>
					</div>
				{/if}
			{/if}
		{/if}
	</Dialog.Content>
</Dialog.Root>
