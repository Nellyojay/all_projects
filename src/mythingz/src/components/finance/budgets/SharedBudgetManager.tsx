import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  adjustSharedBudgetItem,
  canDeleteBudget,
  createNormalBudget,
  deleteBudget as deleteBudgetById,
  setSharedBudgetClosed,
} from '../../../services/database';
import type { SharedBudget, SharedBudgetItem, Transaction } from '../../../services/database';
import { ItemizedItemsEditor } from '../../lists/itemizedItems';
import { DetailsModal } from '../../shared/DetailsModal';
import { BudgetCreationModal } from './BudgetCreationModal';
import { BudgetGeneralFields } from './BudgetGeneralFields';
import { UnallocatedExpenses } from './recurringBudgets/UnallocatedExpenses';
import { useModalBack } from '../../shared/ModalBackContext';
import { groupTxAllocationsByBudgetItem } from '../transactions/TxAllocationFns';
import { useBudgetData } from '../../../web/BudgetDataProvider';
import { useTransactionData } from '../../../web/TransactionDataProvider';
import {
  getSharedBudgetAllocationsFromData,
  getSharedBudgetItemsFromData,
  getSharedBudgetsFromData,
  getUnallocatedExpensesFromData,
} from '../../../web/financeDataSelectors';
import './recurringBudgets/RecurringBudgetStyles.css';
import './SharedBudgetManager.css';
import { formattedDate } from '../../../../../utils/formatDate';

type SharedBudgetManagerProps = {
  query: string;
  createRequested: boolean;
  onCreateHandled: () => void;
  onOpenExpense: (transactionId: number) => void;
};
type DraftItem = { draftId: number; name: string; allocatedAmount: number | null; quantity: number | null };
type UnallocatedExpense = Transaction & { unallocated_amount: number };

let nextDraftItemId = 0;

const money = (amount: number) =>
  `UGX ${new Intl.NumberFormat('en-UG', { maximumFractionDigits: 0 }).format(amount)}`;

function localDateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function dateAfterMonth() {
  const date = new Date();
  date.setMonth(date.getMonth() + 1);
  return localDateKey(date);
}

function emptyDraftItem(): DraftItem {
  return { draftId: ++nextDraftItemId, name: '', allocatedAmount: null, quantity: 1 };
}

function numberFromInput(value: string) {
  return value.trim() ? Number(value.replace(/,/g, '')) : null;
}

function inputValue(value: number | null) {
  return value === null || Number.isNaN(value) ? '' : String(value);
}

function statusLabel(status: string) {
  return status.replaceAll('_', ' ');
}

export function SharedBudgetManager({
  query,
  createRequested,
  onCreateHandled,
  onOpenExpense,
}: SharedBudgetManagerProps) {
  const {
    budgets: budgetRows,
    budgetItems,
    itemRefundAllocations,
    isLoading: budgetsLoading,
    error: budgetsError,
    refresh: refreshBudgets,
  } = useBudgetData();
  const {
    transactions,
    allocations,
    isLoading: transactionsLoading,
    error: transactionsError,
    refresh: refreshTransactions,
  } = useTransactionData();
  const budgets = useMemo(
    () => getSharedBudgetsFromData(budgetRows, budgetItems, allocations, 'normal'),
    [allocations, budgetItems, budgetRows],
  );
  const unallocated = useMemo(
    () => getUnallocatedExpensesFromData(transactions, allocations) as UnallocatedExpense[],
    [allocations, transactions],
  );
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState(localDateKey());
  const [endDate, setEndDate] = useState(dateAfterMonth());
  const [draftItems, setDraftItems] = useState<DraftItem[]>([emptyDraftItem()]);
  const [saving, setSaving] = useState(false);
  const [selectedBudgetId, setSelectedBudgetId] = useState<number | null>(null);
  const [budgetDeleteEligibility, setBudgetDeleteEligibility] = useState<{ budgetId: number; allowed: boolean } | null>(null);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [displayItemAllocations, setDisplayItemAllocations] = useState<number | null>(null);
  const [editingBudgetItemId, setEditingBudgetItemId] = useState<number | null>(null);
  const [allocationDraft, setAllocationDraft] = useState<{
    budgetId: number;
    values: Record<number, string>;
  } | null>(null);
  const [pendingClose, setPendingClose] = useState<number | null>(null);
  const [showAllUnallocated, setShowAllUnallocated] = useState(false);
  const closeBudgetDetails = useCallback(() => {
    setSelectedBudgetId(null);
    setAllocationDraft(null);
    setPendingClose(null);
    setEditingBudgetItemId(null);
  }, []);
  useModalBack(selectedBudgetId !== null, closeBudgetDetails);

  const refresh = useCallback(() => {
    refreshBudgets();
    setError(null);
  }, [refreshBudgets]);
  const retry = useCallback(() => {
    refresh();
    refreshTransactions();
  }, [refresh, refreshTransactions]);

  const createOpen = createRequested;

  useEffect(() => {
    if (selectedBudgetId === null) return;
    let active = true;
    void canDeleteBudget(selectedBudgetId).then((allowed) => {
      if (active) setBudgetDeleteEligibility({ budgetId: selectedBudgetId, allowed });
    }).catch((reason: unknown) => {
      console.error('Unable to check whether the budget can be deleted', reason);
      if (active) {
        setBudgetDeleteEligibility({ budgetId: selectedBudgetId, allowed: false });
        setDetailsError('Delete availability could not be checked. Close and reopen this budget to try again.');
      }
    });
    return () => { active = false; };
  }, [selectedBudgetId]);

  const visibleBudgets = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return budgets.filter((budget) =>
      !normalized || `${budget.name} ${budget.description} ${budget.status}`.toLowerCase().includes(normalized),
    );
  }, [budgets, query]);
  const selectedBudget = budgets.find((budget) => budget.id === selectedBudgetId) ?? null;
  const selectedItems = useMemo(
    () => selectedBudgetId === null
      ? []
      : getSharedBudgetItemsFromData(selectedBudgetId, budgetItems, itemRefundAllocations, allocations),
    [allocations, budgetItems, itemRefundAllocations, selectedBudgetId],
  );
  const selectedBudgetAllocations = useMemo(
    () => selectedBudgetId === null
      ? []
      : getSharedBudgetAllocationsFromData(selectedBudgetId, transactions, allocations),
    [allocations, selectedBudgetId, transactions],
  );
  const allocationsByItem = useMemo(
    () => groupTxAllocationsByBudgetItem(selectedBudgetAllocations),
    [selectedBudgetAllocations],
  );
  const loadingSelectedItems = selectedBudgetId !== null && (budgetsLoading || transactionsLoading);
  const screenError = error ?? (budgetsError || transactionsError
    ? 'Budgets and transaction allocations could not be loaded. Please try again.'
    : null);
  const allocationDrafts = allocationDraft?.budgetId === selectedBudgetId
    ? allocationDraft.values
    : {};
  const resetDraft = () => {
    setName('');
    setDescription('');
    setStartDate(localDateKey());
    setEndDate(dateAfterMonth());
    setDraftItems([emptyDraftItem()]);
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await createNormalBudget({
        name,
        description,
        startDate,
        endDate,
        items: draftItems.map((item) => {
          const quantity = item.quantity ?? 1;
          if (!Number.isSafeInteger(quantity) || quantity < 1) {
            throw new Error('Quantities must be whole numbers greater than zero.');
          }
          return {
            name: item.name,
            allocatedAmount: item.allocatedAmount ?? 0,
            quantity,
          };
        }),
      });
      resetDraft();
      onCreateHandled();
      await refresh();
    } catch (reason) {
      console.error('Unable to create normal budget', reason);
      setError(reason instanceof Error ? reason.message : 'The budget could not be created.');
    } finally {
      setSaving(false);
    }
  };

  const saveAllocation = async (item: SharedBudgetItem) => {
    const amount = Number(allocationDrafts[item.id]);
    if (!Number.isSafeInteger(amount) || amount < 0) {
      setError('Enter a whole, non-negative allocation amount.');
      return;
    }
    try {
      await adjustSharedBudgetItem(item.id, amount, 'Budget Allocation Updated');
      setError(null);
      setAllocationDraft(null);
      await refresh();
    } catch (reason) {
      if (reason instanceof Error && reason.message.includes('below current spending')
        && window.confirm(`${reason.message}\n\nDo you want to confirm this allocation reduction?`)) {
        try {
          await adjustSharedBudgetItem(item.id, amount, 'Confirmed allocation reduction', true);
          setError(null);
          await refresh();
          return;
        } catch (retryError) {
          console.error('Unable to confirm budget allocation change', retryError);
          setError(retryError instanceof Error ? retryError.message : 'The allocation could not be changed.');
          return;
        }
      }
      console.error('Unable to change budget allocation', reason);
      setError(reason instanceof Error ? reason.message : 'The allocation could not be changed.');
    }
  };

  const changeStatus = async (budget: SharedBudget, closed: boolean) => {
    try {
      await setSharedBudgetClosed(
        budget.id,
        closed,
        closed ? 'Closed after reviewing actual spending and unallocated expenses' : 'Budget reopened',
      );
      setPendingClose(null);
      setError(null);
      await refresh();
    } catch (reason) {
      console.error('Unable to update budget status', reason);
      setError(reason instanceof Error ? reason.message : 'The budget status could not be changed.');
    }
  };

  const deleteSelectedBudget = async () => {
    if (!selectedBudget) return;
    const confirmed = window.confirm(
      `Permanently delete "${selectedBudget.name}"? This removes the budget and its history. Budgets with linked transactions cannot be deleted.`,
    );
    if (!confirmed) return;

    setError(null);
    try {
      await deleteBudgetById(selectedBudget.id);
      closeBudgetDetails();
      await refresh();
    } catch (reason) {
      console.error('Unable to delete budget', reason);
      setError(reason instanceof Error ? reason.message : 'The budget could not be deleted.');
    }
  };

  return (
    <div>
      {screenError ? (
        <div role="alert" className="normal-budget-card-panel normal-budget-inline-error">
          {screenError}
          <button type="button" onClick={retry} className="normal-budget-action normal-budget-action--spaced">
            Retry
          </button>
        </div>
      ) : null}

      {createOpen ? (
        <BudgetCreationModal
          title="Create normal budget"
          onClose={() => { onCreateHandled(); resetDraft(); }}
        >
          <form onSubmit={(event) => void save(event)} className="">
            <div className="normal-budget-card-panel">

              {error ? <div role="alert" className="normal-budget-card-panel normal-budget-form-error">{error}</div> : null}
              <BudgetGeneralFields
                name={name}
                description={description}
                onNameChange={setName}
                onDescriptionChange={setDescription}
              />
              <div className="normal-budget-form-grid normal-budget-form-grid--spaced">
                <label className="normal-budget-field">
                  Start date
                  <input required type="date" value={startDate} onChange={(event) => setStartDate(event.currentTarget.value)} className="normal-budget-input" />
                </label>
                <label className="normal-budget-field">
                  End date
                  <input required type="date" value={endDate} onChange={(event) => setEndDate(event.currentTarget.value)} className="normal-budget-input" />
                </label>
              </div>
            </div>
            <ItemizedItemsEditor
              items={draftItems.map((item) => ({
                editorKey: `normal-${item.draftId}`,
                text: item.name,
                done: false,
                price: inputValue(item.allocatedAmount),
                quantity: inputValue(item.quantity),
              }))}
              onItemsChange={(action) => setDraftItems((current) => {
                const itemized = current.map((item) => ({
                  editorKey: `normal-${item.draftId}`,
                  text: item.name,
                  done: false,
                  price: inputValue(item.allocatedAmount),
                  quantity: inputValue(item.quantity),
                }));
                const next = typeof action === 'function' ? action(itemized) : action;
                const currentByKey = new Map(current.map((item) => [`normal-${item.draftId}`, item]));
                return next.map((item) => {
                  const previous = item.editorKey ? currentByKey.get(item.editorKey) : undefined;
                  return {
                    draftId: previous?.draftId ?? ++nextDraftItemId,
                    name: item.text,
                    allocatedAmount: numberFromInput(item.price),
                    quantity: numberFromInput(item.quantity),
                  };
                });
              })}
              monochrome
              showQuantity={true}
              itemsLabel="BUDGET ITEMS"
              totalLabel="Budget total"
            />
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button type="submit" disabled={saving} className="normal-budget-action">
                {saving ? 'Saving…' : 'Create budget'}
              </button>
            </div>
          </form>
        </BudgetCreationModal>
      ) : null}

      {!budgetsLoading && !transactionsLoading && !visibleBudgets.length ? (
        <section className="recurring-budget-card">
          <h2 className="recurring-budget-subheading">Normal budgets</h2>
          <p className="recurring-budget-muted">No normal budgets yet. Create a budget to plan spending for a date range.</p>
        </section>
      ) : null}

      {visibleBudgets.map((budget) => {
        return (
          <article key={budget.id} className="recurring-budget-card">
            <button
              type="button"
              className="budget-template-periods-toggle normal-budget-card-toggle"
              onClick={() => {
                setSelectedBudgetId(budget.id);
                setPendingClose(null);
                setError(null);
                setDetailsError(null);
              }}
              aria-haspopup="dialog"
            >
              <span className="normal-budget-card-heading">
                <strong className="recurring-budget-subheading">{budget.name}</strong>
                <span className="recurring-budget-muted">
                  {formattedDate(budget.start_date) ?? 'No start date'} – {formattedDate(budget.end_date) ?? 'No end date'}
                </span>
              </span>
              <span className="normal-budget-card-status">
                <span className={`recurring-budget-status ${budget.status === 'active' ? 'el-active' : 'el-reddish'} text-sm`}>
                  {statusLabel(budget.status)}
                </span>
                <span aria-hidden="true" style={{ color: '#A3A3A3' }}>›</span>
              </span>
              <span className="budget-template-periods-label">Budget summary</span>
              <span className="recurring-budget-template-items">
                <span className="recurring-budget-item-summary">Budgeted: {money(budget.total_allocated)}</span>
                <span className="recurring-budget-item-summary">Spent: {money(budget.actual_amount)}</span>
                <span className="recurring-budget-item-summary">Remaining: {money(budget.remaining_amount)}</span>
              </span>
            </button>
          </article>
        );
      })}

      {selectedBudget ? (
        <DetailsModal
          label={`${selectedBudget.name} budget details`}
          title={selectedBudget.name}
          onClose={closeBudgetDetails}
          action={budgetDeleteEligibility?.budgetId === selectedBudget.id && budgetDeleteEligibility.allowed
            ? {
              label: 'Delete',
              onClick: () => void deleteSelectedBudget(),
            }
            : undefined}
        >
          <h1 className="normal-budget-details-title">Budget overview</h1>
          {error ? <p role="alert" className="normal-budget-inline-error">{error}</p> : null}
          {detailsError ? <p role="alert" className="normal-budget-inline-error">{detailsError}</p> : null}
          <div className="record-details-infoCard normal-budget-details-summary">
            {selectedBudget.start_date || selectedBudget.end_date ? (
              <span className='el-center'>
                <span className="record-details-infoLabel">PERIOD:</span>
                <span className="record-details-infoValue">
                  {formattedDate(selectedBudget.start_date) ?? 'No start date'} – {formattedDate(selectedBudget.end_date) ?? 'No end date'}
                </span>
              </span>
            ) : null}
            <span className='el-center mb-2'>
              <span className="record-details-infoLabel">STATUS:</span>
              <span className={`${selectedBudget.status === 'active' ? 'el-active' : 'el-reddish'} text-sm`}>
                {statusLabel(selectedBudget.status)}
              </span>
            </span>
            <div className="normal-budget-summary">
              <span>Budgeted: <strong>{money(selectedBudget.total_allocated)}</strong></span>
              <span>Spent: <strong>{money(selectedBudget.actual_amount)}</strong></span>
              <span>Remaining: <strong>{money(selectedBudget.remaining_amount)}</strong></span>
            </div>
            {budgetDeleteEligibility?.budgetId === selectedBudget.id && !budgetDeleteEligibility.allowed ? (
              <p className="el-muted-small">
                This budget has linked transactions, so it cannot be deleted. Close it to preserve its history.
              </p>
            ) : null}
          </div>
          {selectedBudget.description ? (
            <p className="normal-budget-muted normal-budget-details-description">{selectedBudget.description}</p>
          ) : null}
          <section className="normal-budget-details-items" aria-label="Budget items and allocations">
            <h2 className="recurring-budget-subheading">
              Budget items
            </h2>
            {loadingSelectedItems ? (
              <p className="normal-budget-muted">Loading budget items…</p>
            ) : selectedItems.length ? selectedItems.map((item) => (
              <span
                key={item.id}
                className="normal-budget-item-row"
              >
                <span className="normal-budget-item-copy">
                  <span
                    onClick={() => setDisplayItemAllocations((current) => current === item.id ? null : item.id)}
                    className="normal-budget-item-name"
                  >
                    <span>
                      {item.name} | {item.quantity} @{money(item.allocated_budget_amount)}

                    </span>
                    <span className="normal-budget-muted">
                      <span>Budgeted: {money(item.allocated_budget_amount * item.quantity)}</span>
                      <span>Spent: {money(item.actual_amount)}</span>
                      <span>Remaining: {money(item.remaining_amount)}</span>
                      <span className="pt-2 font-bold opacity-40">
                        View Allocations {displayItemAllocations === item.id ? '▲' : '▼'}
                      </span>
                    </span>
                  </span>
                  {displayItemAllocations === item.id && (
                    <span>
                      {allocationsByItem[item.id]?.length ? (
                        <span className="normal-budget-item-transactions">
                          {allocationsByItem[item.id].map((allocation) => (
                            <button
                              key={allocation.transaction_id}
                              type="button"
                              className="normal-budget-item-transaction"
                              onClick={() => onOpenExpense(allocation.transaction_id)}
                            >
                              <span>{allocation.title} · {formattedDate(allocation.date) ?? allocation.date}</span>
                              <strong>{money(allocation.amount)}</strong>
                            </button>
                          ))}
                        </span>
                      ) : (<span className="normal-budget-muted normal-budget-item-transactions">No allocations for this item.</span>)}
                    </span>)}
                </span>
                {selectedBudget.status !== 'closed' ? (
                  <div className="normal-budget-allocation-control">
                    {editingBudgetItemId === item.id ? (
                      <>
                        <input
                          aria-label={`Unit allocation for ${item.name}`}
                          type="number"
                          placeholder='0'
                          min="0"
                          step="1"
                          value={allocationDrafts[item.id] ?? inputValue(item.allocated_budget_amount)}
                          onChange={(event) => {
                            const value = event.currentTarget.value;
                            if (selectedBudgetId !== null) {
                              setAllocationDraft((draft) => ({
                                budgetId: selectedBudgetId,
                                values: {
                                  ...(draft?.budgetId === selectedBudgetId ? draft.values : {}),
                                  [item.id]: value,
                                },
                              }));
                            }
                          }}
                          className="normal-budget-input normal-budget-input--allocation"
                        />

                        <button type="button" onClick={() => void saveAllocation(item)} className="normal-budget-action">
                          Update
                        </button>
                        <button type="button" onClick={() => setEditingBudgetItemId(null)} className="normal-budget-action">
                          X
                        </button>
                      </>
                    ) : (
                      <button type="button" onClick={() => setEditingBudgetItemId(item.id)} className="normal-budget-action">
                        Update Budget Amount
                      </button>
                    )}
                  </div>
                ) : <strong>{money(item.allocated_budget_amount * item.quantity)}</strong>}
              </span>
            )) : !loadingSelectedItems ? (
              <p className="normal-budget-muted">No items have been added to this budget.</p>
            ) : null}
          </section>
          {pendingClose === selectedBudget.id ? (
            <div className="normal-budget-card-panel normal-budget-close-review">
              <strong>Review before closing</strong>
              <p className="normal-budget-muted py-2">
                Closing only locks this budget; it does not create or change expenses. Actual expenses remain separate records and count toward this budget when allocated.
                {' '}Allocated {money(selectedBudget.total_allocated)} · actual expenses {money(selectedBudget.actual_amount)} ·
                {' '}{money(selectedBudget.remaining_amount)} remaining.
              </p>
              <div className="normal-budget-review-actions">
                <button type="button" onClick={() => void changeStatus(selectedBudget, true)} className="normal-budget-action">
                  Confirm close
                </button>
                <button type="button" onClick={() => setPendingClose(null)} className="normal-budget-action">Cancel</button>
              </div>
            </div>
          ) : selectedBudget.status === 'closed' ? (
            <button type="button" onClick={() => void changeStatus(selectedBudget, false)} className="normal-budget-action normal-budget-close-action">
              Reopen budget
            </button>
          ) : (
            <button type="button" onClick={() => setPendingClose(selectedBudget.id)} className="normal-budget-action normal-budget-close-action">
              Review and close budget
            </button>
          )}

        </DetailsModal>
      ) : null}

      <UnallocatedExpenses
        expenses={unallocated}
        onOpenExpense={onOpenExpense}
        dashboard
        showAll={showAllUnallocated}
        onToggleShowAll={() => setShowAllUnallocated((shown) => !shown)}
      />
    </div>
  );
}
