
<script lang="ts">
  import type { PageData } from './$types';

  type ReconciliationStatus =
    | 'pending'
    | 'investigating'
    | 'resolved'
    | 'unrecoverable';

  type TransitionAction = 'claim' | 'resolve' | 'unrecoverable';

  type ActionFeedback = {
    success?: boolean;
    message?: string;
    result?: {
      reconciliation_id: string;
      previous_status: string;
      status: string;
    };
  };

  const statuses: {
    value: ReconciliationStatus | 'all';
    label: string;
  }[] = [
    { value: 'all', label: 'All statuses' },
    { value: 'pending', label: 'Pending' },
    { value: 'investigating', label: 'Investigating' },
    { value: 'resolved', label: 'Resolved' },
    { value: 'unrecoverable', label: 'Unrecoverable' }
  ];

  let { data, form }: {
    data: PageData;
    form?: ActionFeedback;
  } = $props();

  let selectedRecordId = $state<string | null>(null);
  let searchQuery = $state('');
  let statusFilter = $state<ReconciliationStatus | 'all'>('all');
  let investigationNote = $state('');

  let records = $derived(data.records);

  let filteredRecords = $derived.by(() => {
    const query = searchQuery.trim().toLowerCase();

    return records.filter((record) => {
      const matchesStatus =
        statusFilter === 'all' || record.status === statusFilter;

      const searchable = [
        record.paymentId,
        record.bookingId,
        record.id,
        record.reason,
        record.receipt ?? '',
        record.checkoutRequestId ?? ''
      ]
        .join(' ')
        .toLowerCase();

      return matchesStatus && (!query || searchable.includes(query));
    });
  });

  let selectedRecord = $derived(
    records.find((record) => record.id === selectedRecordId) ??
      filteredRecords[0] ??
      null
  );

  let availableAction = $derived<TransitionAction | null>(
    selectedRecord?.status === 'pending'
      ? 'claim'
      : selectedRecord?.status === 'investigating'
        ? 'resolve'
        : null
  );

  let canMarkUnrecoverable = $derived(
    selectedRecord?.status === 'investigating'
  );

  function formatAmount(amount: number) {
    return new Intl.NumberFormat('en-KE', {
      style: 'currency',
      currency: 'KES',
      maximumFractionDigits: 2
    }).format(amount);
  }

  function formatDate(value: string | Date | null) {
    if (!value) return 'Not available';

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return 'Invalid date';
    }

    return new Intl.DateTimeFormat('en-KE', {
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(date);
  }

  function statusLabel(status: ReconciliationStatus) {
    return status.charAt(0).toUpperCase() + status.slice(1);
  }

  function selectRecord(id: string) {
    selectedRecordId = id;
    investigationNote = '';
  }
</script>

<svelte:head>
  <title>Payment Reconciliation | Super Admin</title>
  <meta
    name="description"
    content="Review and resolve M-Pesa payment reconciliation exceptions."
  />
</svelte:head>

<div class="reconciliation-page">
  <header class="page-header">
    <div>
      <div class="eyebrow">
        <span class="eyebrow-dot"></span>
        SUPER ADMIN / PAYMENTS
      </div>

      <h1>Payment reconciliation</h1>

      <p class="page-description">
        Investigate payment exceptions, reconcile provider callbacks,
        and track unresolved booking settlements.
      </p>
    </div>

    <div class="header-meta">
      <span class="live-indicator"></span>
      <span>Reconciliation queue</span>
    </div>
  </header>

  <section class="queue-notice" aria-live="polite">
    <div class="notice-icon">✓</div>
    <div>
      <strong>Reconciliation queue connected</strong>
      <p>
        Showing up to 100 records from the durable payment reconciliation queue.
        {data.total} total records currently tracked.
      </p>
    </div>
  </section>

  {#if form?.message}
    <section
      class="global-feedback"
      class:success={form.success}
      class:error={!form.success}
      role="status"
      aria-live="polite"
    >
      {form.message}
    </section>
  {/if}

  <section class="overview" aria-label="Reconciliation overview">
    <article class="metric-card">
      <div class="metric-heading">
        <span class="metric-dot pending"></span>
        Pending
      </div>
      <div class="metric-value">{data.counts.pending}</div>
      <div class="metric-caption">Awaiting investigation</div>
    </article>

    <article class="metric-card">
      <div class="metric-heading">
        <span class="metric-dot investigating"></span>
        Investigating
      </div>
      <div class="metric-value">{data.counts.investigating}</div>
      <div class="metric-caption">Currently being reviewed</div>
    </article>

    <article class="metric-card">
      <div class="metric-heading">
        <span class="metric-dot resolved"></span>
        Resolved
      </div>
      <div class="metric-value">{data.counts.resolved}</div>
      <div class="metric-caption">Investigation completed</div>
    </article>

    <article class="metric-card">
      <div class="metric-heading">
        <span class="metric-dot unrecoverable"></span>
        Unrecoverable
      </div>
      <div class="metric-value">{data.counts.unrecoverable}</div>
      <div class="metric-caption">Requires final disposition</div>
    </article>
  </section>

  <section class="workspace">
    <div class="queue-panel">
      <div class="panel-header">
        <div>
          <h2>Reconciliation queue</h2>
          <p>Payment exceptions requiring attention</p>
        </div>

        <span class="record-count">
          {filteredRecords.length} records
        </span>
      </div>

      <div class="filters">
        <label class="search-field">
          <span class="sr-only">Search reconciliation records</span>
          <span class="search-icon">⌕</span>
          <input
            type="search"
            placeholder="Search payment, booking, receipt..."
            bind:value={searchQuery}
          />
        </label>

        <label class="status-filter">
          <span class="sr-only">Filter by status</span>
          <select bind:value={statusFilter}>
            {#each statuses as status}
              <option value={status.value}>{status.label}</option>
            {/each}
          </select>
        </label>
      </div>

      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Payment</th>
              <th>Reason</th>
              <th>Amount</th>
              <th>Status</th>
              <th>Received</th>
            </tr>
          </thead>

          <tbody>
            {#each filteredRecords as record (record.id)}
              <tr
                class:active={selectedRecord?.id === record.id}
                onclick={() => selectRecord(record.id)}
                onkeydown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    selectRecord(record.id);
                  }
                }}
                role="button"
                tabindex="0"
                aria-label={`Inspect payment ${record.paymentId}`}
                aria-pressed={selectedRecord?.id === record.id}
              >
                <td>
                  <strong>{record.paymentId}</strong>
                  <small>{record.bookingId}</small>
                </td>

                <td>{record.reason.replaceAll('_', ' ')}</td>

                <td class="amount">
                  {formatAmount(record.amount)}
                </td>

                <td>
                  <span class={`status-pill ${record.status}`}>
                    {statusLabel(record.status)}
                  </span>
                </td>

                <td>{formatDate(record.createdAt)}</td>
              </tr>
            {:else}
              <tr>
                <td colspan="5">
                  <div class="empty-state">
                    <div class="empty-icon">↗</div>
                    <strong>No reconciliation records found</strong>
                    <p>
                      No records match the current search and status filters.
                    </p>
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>

      <footer class="queue-footer">
        <span>
          Showing {filteredRecords.length} of {records.length} loaded records
        </span>
        <span>{data.total} total queue records</span>
      </footer>
    </div>

    <aside class="detail-panel">
      {#if selectedRecord}
        <div class="detail-header">
          <div>
            <span class="detail-eyebrow">PAYMENT EXCEPTION</span>
            <h2>Investigation</h2>
          </div>

          <span class={`status-pill ${selectedRecord.status}`}>
            {statusLabel(selectedRecord.status)}
          </span>
        </div>

        <div class="detail-section">
          <h3>Payment details</h3>

          <div class="detail-row">
            <span>Merchant request</span>
            <strong>{selectedRecord.merchantRequestId ?? 'Not available'}</strong>
          </div>

          <div class="detail-row">
            <span>Phone</span>
            <strong>{selectedRecord.phone ?? 'Not available'}</strong>
          </div>

          <div class="detail-row">
            <span>Payment status</span>
            <strong>{selectedRecord.paymentStatus}</strong>
          </div>

          <div class="detail-row">
            <span>Result code</span>
            <strong>{selectedRecord.resultCode ?? 'Not available'}</strong>
          </div>

          <div class="detail-row">
            <span>Attempts</span>
            <strong>{selectedRecord.attempts}</strong>
          </div>

          <div class="detail-row">
            <span>Last error</span>
            <strong>{selectedRecord.lastError ?? 'None recorded'}</strong>
          </div>

          <div class="detail-row">
            <span>Payment ID</span>
            <strong>{selectedRecord.paymentId}</strong>
          </div>

          <div class="detail-row">
            <span>Booking ID</span>
            <strong>{selectedRecord.bookingId}</strong>
          </div>

          <div class="detail-row">
            <span>Amount</span>
            <strong>{formatAmount(selectedRecord.amount)}</strong>
          </div>

          <div class="detail-row">
            <span>M-Pesa receipt</span>
            <strong>{selectedRecord.receipt ?? 'Not available'}</strong>
          </div>

          <div class="detail-row">
            <span>Checkout request</span>
            <strong>{selectedRecord.checkoutRequestId ?? 'Missing'}</strong>
          </div>
        </div>

        <div class="detail-section">
          <h3>Exception</h3>
          <p class="exception-reason">
            {selectedRecord.reason.replaceAll('_', ' ')}
          </p>
        </div>

        <div class="action-area">
          <h3>Investigation actions</h3>

          {#if form?.message}
            <div
              class="action-feedback"
              class:success={form.success}
              class:error={!form.success}
              role="status"
              aria-live="polite"
            >
              {form.message}
            </div>
          {/if}

          {#if selectedRecord.status === 'pending'}
            <p>
              Claim this exception to begin an investigation. Explain
              why you are taking ownership in the note below.
            </p>
          {:else if selectedRecord.status === 'investigating'}
            <p>
              Document your findings before resolving or marking this
              exception unrecoverable.
            </p>
          {:else if selectedRecord.status === 'resolved'}
            <p class="terminal-state">
              This investigation has been resolved. No further
              lifecycle actions are available.
            </p>
          {:else}
            <p class="terminal-state">
              This investigation has been marked unrecoverable.
              No further lifecycle actions are available.
            </p>
          {/if}

          {#if availableAction || canMarkUnrecoverable}
            <form
              method="POST"
              action="?/transition"
              class="investigation-form"
            >
              <input
                type="hidden"
                name="reconciliationId"
                value={selectedRecord.id}
              />

              <label for="investigation-note">
                Investigation note <span aria-hidden="true">*</span>
              </label>

              <textarea
                id="investigation-note"
                name="note"
                bind:value={investigationNote}
                required
                minlength="1"
                maxlength="4000"
                rows="5"
                placeholder="Document what you inspected, what you found, and why this action is appropriate."
              ></textarea>

              <div class="note-hint">
                Required for every transition. Maximum 4,000 characters.
              </div>

              {#if availableAction === 'claim'}
                <button
                  type="submit"
                  name="action"
                  value="claim"
                  disabled={!investigationNote.trim()}
                >
                  Claim investigation
                </button>
              {:else}
                <button
                  type="submit"
                  name="action"
                  value="resolve"
                  disabled={!investigationNote.trim()}
                >
                  Mark resolved
                </button>

                <button
                  type="submit"
                  name="action"
                  value="unrecoverable"
                  class="danger-button"
                  disabled={!investigationNote.trim()}
                >
                  Mark unrecoverable
                </button>
              {/if}
            </form>
          {:else}
            <div class="terminal-notice">
              <strong>Investigation closed</strong>
              <p>
                This record cannot be transitioned further through
                this workflow.
              </p>
            </div>
          {/if}

          <p class="settlement-warning">
            These actions update the reconciliation investigation only.
            They do not confirm a booking, complete a payment, or allocate a seat.
          </p>
        </div>
      {:else}
        <div class="detail-empty">
          <div class="detail-empty-icon">⌁</div>
          <h2>Investigation workspace</h2>
          <p>
            Select a reconciliation record from the queue to inspect
            its payment, booking, and provider details.
          </p>

          <div class="detail-checklist">
            <div><span>01</span> Payment information</div>
            <div><span>02</span> Provider callback history</div>
            <div><span>03</span> Booking settlement state</div>
            <div><span>04</span> Investigation and audit trail</div>
          </div>
        </div>
      {/if}
    </aside>
  </section>
</div>

<style>
  .reconciliation-page {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    padding: 1.5rem;
    min-width: 0;
  }

  .page-header,
  .panel-header,
  .detail-header,
  .queue-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }

  .page-header h1 {
    margin: 0.5rem 0;
    font-size: clamp(1.6rem, 3vw, 2.2rem);
  }

  .eyebrow,
  .detail-eyebrow {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    opacity: 0.7;
  }

  .eyebrow-dot,
  .live-indicator {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #16a36a;
  }

  .page-description,
  .panel-header p {
    margin: 0;
    opacity: 0.7;
    font-size: 0.9rem;
  }

  .header-meta {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8rem;
  }

  .queue-notice,
  .global-feedback {
    display: flex;
    align-items: flex-start;
    gap: 0.85rem;
    padding: 1rem;
    border: 1px solid var(--border-color, #d8dce2);
    border-radius: 10px;
  }

  .queue-notice p {
    margin: 0.3rem 0 0;
    font-size: 0.85rem;
    opacity: 0.7;
  }

  .notice-icon {
    font-weight: 800;
  }

  .overview {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 1rem;
  }

  .metric-card,
  .queue-panel,
  .detail-panel {
    border: 1px solid var(--border-color, #d8dce2);
    border-radius: 12px;
    background: var(--surface, transparent);
  }

  .metric-card {
    padding: 1rem;
  }

  .metric-heading {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.82rem;
  }

  .metric-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }

  .metric-dot.pending {
    background: #d99a27;
  }

  .metric-dot.investigating {
    background: #3989d6;
  }

  .metric-dot.resolved {
    background: #229b68;
  }

  .metric-dot.unrecoverable {
    background: #d14b4b;
  }

  .metric-value {
    margin-top: 0.75rem;
    font-size: 1.8rem;
    font-weight: 750;
    font-variant-numeric: tabular-nums;
  }

  .metric-caption {
    margin-top: 0.25rem;
    font-size: 0.75rem;
    opacity: 0.65;
  }

  .workspace {
    display: grid;
    grid-template-columns: minmax(0, 1.65fr) minmax(300px, 0.85fr);
    gap: 1rem;
    align-items: start;
  }

  .queue-panel,
  .detail-panel {
    min-width: 0;
    overflow: hidden;
  }

  .panel-header,
  .detail-header {
    padding: 1rem;
  }

  .panel-header h2,
  .detail-header h2 {
    margin: 0 0 0.3rem;
    font-size: 1.05rem;
  }

  .record-count {
    white-space: nowrap;
    font-size: 0.8rem;
    opacity: 0.7;
  }

  .filters {
    display: flex;
    gap: 0.75rem;
    padding: 0 1rem 1rem;
  }

  .search-field,
  .status-filter {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    border: 1px solid var(--border-color, #d8dce2);
    border-radius: 8px;
    padding: 0.55rem 0.7rem;
  }

  .search-field {
    flex: 1;
  }

  .search-field input,
  .status-filter select {
    width: 100%;
    min-width: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: inherit;
    font: inherit;
  }

  .status-filter {
    width: 155px;
  }

  .table-scroll {
    overflow-x: auto;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    text-align: left;
    font-size: 0.8rem;
  }

  th,
  td {
    padding: 0.85rem 1rem;
    border-top: 1px solid var(--border-color, #e1e4e8);
    white-space: nowrap;
  }

  th {
    font-size: 0.7rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    opacity: 0.65;
  }

  tbody tr {
    cursor: pointer;
  }

  tbody tr:hover,
  tbody tr.active {
    background: var(--surface-secondary, rgba(127, 127, 127, 0.08));
  }

  td strong,
  td small {
    display: block;
  }

  td small {
    margin-top: 0.25rem;
    opacity: 0.6;
  }

  .amount {
    font-variant-numeric: tabular-nums;
    font-weight: 650;
  }

  .status-pill {
    display: inline-flex;
    align-items: center;
    border-radius: 20px;
    padding: 0.3rem 0.6rem;
    font-size: 0.7rem;
    font-weight: 650;
  }

  .status-pill.pending {
    background: #fff3d9;
    color: #875600;
  }

  .status-pill.investigating {
    background: #e5f1ff;
    color: #175c9a;
  }

  .status-pill.resolved {
    background: #e2f5e9;
    color: #17683c;
  }

  .status-pill.unrecoverable {
    background: #ffebeb;
    color: #a52d2d;
  }

  .queue-footer {
    padding: 0.9rem 1rem;
    font-size: 0.75rem;
    opacity: 0.65;
  }

  .empty-state,
  .detail-empty {
    padding: 2rem 1rem;
    text-align: center;
  }

  .empty-state p,
  .detail-empty p {
    font-size: 0.82rem;
    opacity: 0.65;
  }

  .detail-section {
    padding: 1rem;
    border-top: 1px solid var(--border-color, #e1e4e8);
  }

  .detail-section h3,
  .action-area h3 {
    margin: 0 0 0.9rem;
    font-size: 0.9rem;
  }

  .detail-row {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.55rem 0;
    font-size: 0.78rem;
  }

  .detail-row span {
    opacity: 0.65;
  }

  .detail-row strong {
    max-width: 60%;
    text-align: right;
    overflow-wrap: anywhere;
  }

  .exception-reason {
    font-size: 0.85rem;
    text-transform: capitalize;
  }

  .action-area {
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
    padding: 1rem;
    border-top: 1px solid var(--border-color, #e1e4e8);
  }

  .action-area > p {
    margin: 0;
    font-size: 0.8rem;
    line-height: 1.5;
    opacity: 0.75;
  }

  .investigation-form {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .investigation-form label {
    font-size: 0.82rem;
    font-weight: 650;
  }

  .investigation-form textarea {
    width: 100%;
    box-sizing: border-box;
    min-height: 120px;
    resize: vertical;
    padding: 0.85rem;
    border: 1px solid var(--border-color, #d5d9df);
    border-radius: 8px;
    background: var(--input-background, transparent);
    color: inherit;
    font: inherit;
  }

  .investigation-form textarea:focus {
    outline: 2px solid var(--accent-color, #64748b);
    outline-offset: 2px;
  }

  .investigation-form button {
    width: 100%;
    padding: 0.8rem 1rem;
    border: 0;
    border-radius: 8px;
    background: var(--accent-color, #334e68);
    color: white;
    font: inherit;
    font-weight: 650;
    cursor: pointer;
  }

  .investigation-form button:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }

  .investigation-form .danger-button {
    background: #a52d2d;
  }

  .note-hint {
    font-size: 0.72rem;
    opacity: 0.65;
  }

  .action-feedback,
  .terminal-notice {
    padding: 0.85rem;
    border-radius: 8px;
    font-size: 0.82rem;
  }

  .success {
    background: #e8f6ed;
    color: #176638;
  }

  .error {
    background: #fff0ed;
    color: #a52a1a;
  }

  .terminal-notice {
    background: var(--surface-secondary, #f3f4f6);
  }

  .terminal-notice p {
    margin-bottom: 0;
  }

  .terminal-state {
    opacity: 0.75;
  }

  .settlement-warning {
    padding-top: 0.85rem;
    border-top: 1px solid var(--border-color, #d8dce2);
    font-size: 0.75rem !important;
    line-height: 1.5;
  }

  .detail-checklist {
    display: grid;
    gap: 0.8rem;
    margin-top: 1.5rem;
    text-align: left;
    font-size: 0.78rem;
  }

  .detail-checklist span {
    margin-right: 0.6rem;
    opacity: 0.55;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  @media (max-width: 1050px) {
    .workspace {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 720px) {
    .reconciliation-page {
      padding: 1rem;
    }

    .overview {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .page-header {
      align-items: flex-start;
      flex-direction: column;
    }

    .filters {
      flex-direction: column;
    }

    .status-filter {
      width: auto;
    }
  }
</style>

