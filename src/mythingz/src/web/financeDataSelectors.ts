import type { budgetsApi } from '../../../api/budgets.api';
import type { transactionsApi } from '../../../api/finance.api';
import type { SharedBudget, SharedBudgetItem, Transaction } from '../services/database_types';
import { budgetCoversDate } from '../services/budget_database';

export type BudgetRow = Awaited<ReturnType<typeof budgetsApi.budgets.list>>[number];
export type BudgetItemRow = Awaited<ReturnType<typeof budgetsApi.budgetItems.list>>[number];
export type TransactionAllocationRow =
  Awaited<ReturnType<typeof budgetsApi.transactionAllocations.list>>[number];
export type ItemRefundAllocationRow =
  Awaited<ReturnType<typeof budgetsApi.itemRefundAllocations.list>>[number];
export type FinanceTransactionRow = Awaited<ReturnType<typeof transactionsApi.list>>[number];

export type BudgetAllocationOption = {
  id: number;
  budget_id: number;
  period_item_id: number | null;
  name: string;
  allocated_amounts: number;
  remaining_amount: number;
  budget_type: 'normal' | 'recurring';
  template_name: string;
  period_status: string;
};

export type SavedBudgetAllocation = {
  period_item_id: number | null;
  budget_item_id: number | null;
  budget_id: number | null;
  amount: number;
  item_name: string;
  template_name: string;
  period_status: string;
  budget_type: 'normal' | 'recurring';
};

export function getSharedBudgetsFromData(
  budgets: BudgetRow[],
  budgetItems: BudgetItemRow[],
  allocations: TransactionAllocationRow[],
  type?: 'normal' | 'recurring',
): SharedBudget[] {
  const allocatedByBudget = new Map<number, number>();
  const actualByBudget = new Map<number, number>();
  for (const item of budgetItems) {
    allocatedByBudget.set(
      item.budget_id,
      (allocatedByBudget.get(item.budget_id) ?? 0) + item.allocated_budget_amount * item.quantity,
    );
    const itemActual = allocations
      .filter((allocation) => allocation.budget_item_id === item.id)
      .reduce((sum, allocation) => sum + allocation.amount, 0);
    actualByBudget.set(item.budget_id, (actualByBudget.get(item.budget_id) ?? 0) + itemActual);
  }
  const rank = (status: string) =>
    status === 'active' ? 0 : status === 'upcoming' ? 1 : status === 'awaiting_review' ? 2 : 3;

  return budgets
    .filter((budget) => !type || budget.type === type)
    .sort((left, right) =>
      rank(left.status) - rank(right.status)
      || (right.start_date ?? '').localeCompare(left.start_date ?? '')
      || right.id - left.id,
    )
    .map((budget) => {
      const totalAllocated = allocatedByBudget.get(budget.id) ?? 0;
      const actualAmount = actualByBudget.get(budget.id) ?? 0;
      return {
        ...budget,
        total_allocated: totalAllocated,
        actual_amount: actualAmount,
        remaining_amount: totalAllocated - actualAmount,
      };
    });
}

export function getSharedBudgetItemsFromData(
  budgetId: number,
  budgetItems: BudgetItemRow[],
  itemRefundAllocations: ItemRefundAllocationRow[],
  allocations: TransactionAllocationRow[],
): SharedBudgetItem[] {
  const actualByItem = new Map<number, number>();
  const refundedByItem = new Map<number, number>();
  for (const allocation of allocations) {
    if (allocation.budget_item_id === null) continue;
    actualByItem.set(
      allocation.budget_item_id,
      (actualByItem.get(allocation.budget_item_id) ?? 0) + allocation.amount,
    );
  }
  for (const refund of itemRefundAllocations) {
    refundedByItem.set(
      refund.budget_item_id,
      (refundedByItem.get(refund.budget_item_id) ?? 0) + refund.amount,
    );
  }
  return budgetItems
    .filter((item) => item.budget_id === budgetId)
    .sort((left, right) => left.position - right.position || left.id - right.id)
    .map((item) => {
      const actualAmount = actualByItem.get(item.id) ?? 0;
      const refundedAmount = refundedByItem.get(item.id) ?? 0;
      return {
        ...item,
        actual_amount: actualAmount,
        refunded_amount: refundedAmount,
        remaining_amount: item.allocated_budget_amount * item.quantity - actualAmount + refundedAmount,
        notes: item.notes ?? '',
      };
    });
}

export function getSharedBudgetAllocationsFromData(
  budgetId: number,
  transactions: FinanceTransactionRow[],
  allocations: TransactionAllocationRow[],
) {
  const transactionsById = new Map(transactions.map((transaction) => [transaction.id, transaction]));
  return allocations.flatMap((allocation) => {
    if (allocation.budget_id !== budgetId || allocation.budget_item_id === null) return [];
    const transaction = transactionsById.get(allocation.transaction_id);
    if (!transaction || transaction.kind !== 'expense' || transaction.loan_id !== null
      || transaction.transfer_id !== null || transaction.refund_of_transaction_id !== null) return [];
    return [{
      budget_item_id: allocation.budget_item_id,
      transaction_id: transaction.id,
      title: transaction.title,
      date: transaction.created_at,
      amount: allocation.amount,
    }];
  }).sort((left, right) => right.date.localeCompare(left.date)
    || right.transaction_id - left.transaction_id);
}

export function getUnallocatedExpensesFromData(
  transactions: FinanceTransactionRow[],
  allocations: TransactionAllocationRow[],
  dateRange: { startDate?: string; endDate?: string } = {},
): (Transaction & { unallocated_amount: number })[] {
  const allocatedByTransaction = new Map<number, number>();
  for (const allocation of allocations) {
    allocatedByTransaction.set(
      allocation.transaction_id,
      (allocatedByTransaction.get(allocation.transaction_id) ?? 0) + allocation.amount,
    );
  }
  return transactions
    .filter((transaction) =>
      transaction.kind === 'expense'
      && transaction.loan_id === null
      && transaction.transfer_id === null
      && transaction.refund_of_transaction_id === null
      && (!dateRange.startDate || transaction.date >= dateRange.startDate)
      && (!dateRange.endDate || transaction.date <= dateRange.endDate)
      && transaction.amount - (allocatedByTransaction.get(transaction.id) ?? 0) > 0)
    .sort((left, right) => right.id - left.id)
    .map((transaction) => ({
      ...transaction,
      unallocated_amount: transaction.amount - (allocatedByTransaction.get(transaction.id) ?? 0),
    }));
}

export function getBudgetAllocationOptions(
  date: string,
  budgets: BudgetRow[],
  budgetItems: BudgetItemRow[],
  transactions: FinanceTransactionRow[],
  allocations: TransactionAllocationRow[],
): BudgetAllocationOption[] {
  const eligibleBudgets = new Map(
    budgets
      .filter((budget) =>
        ['active', 'awaiting_review'].includes(budget.status)
        && budgetCoversDate(budget.type, budget.start_date, budget.end_date, date),
      )
      .map((budget) => [budget.id, budget]),
  );
  const transactionsById = new Map(transactions.map((transaction) => [transaction.id, transaction]));
  const allocatedAmounts = new Map<number, number>();
  for (const allocation of allocations) {
    if (allocation.budget_item_id === null) continue;
    const transaction = transactionsById.get(allocation.transaction_id);
    if (!transaction || transaction.kind !== 'expense' || transaction.loan_id !== null
      || transaction.transfer_id !== null || transaction.refund_of_transaction_id !== null) continue;
    allocatedAmounts.set(
      allocation.budget_item_id,
      (allocatedAmounts.get(allocation.budget_item_id) ?? 0) + allocation.amount,
    );
  }

  return budgetItems
    .filter((item) => eligibleBudgets.has(item.budget_id) && (item.allocated_budget_amount * item.quantity) > (allocatedAmounts.get(item.id) ?? 0))
    .sort((left, right) => {
      const leftBudget = eligibleBudgets.get(left.budget_id);
      const rightBudget = eligibleBudgets.get(right.budget_id);
      return (leftBudget?.name ?? '').localeCompare(rightBudget?.name ?? '')
        || left.position - right.position
        || left.id - right.id;
    })
    .flatMap((item) => {
      const budget = eligibleBudgets.get(item.budget_id);
      return budget ? [{
        id: item.id,
        budget_id: item.budget_id,
        period_item_id: null,
        name: item.name,
        allocated_amounts: allocatedAmounts.get(item.id) ?? 0,
        remaining_amount: (item.allocated_budget_amount * item.quantity) - (allocatedAmounts.get(item.id) ?? 0),
        budget_type: budget.type,
        template_name: budget.name,
        period_status: budget.status,
      }] : [];
    });
}

export function getSavedBudgetAllocations(
  transactionId: number,
  budgets: BudgetRow[],
  budgetItems: BudgetItemRow[],
  allocations: TransactionAllocationRow[],
): SavedBudgetAllocation[] {
  const budgetsById = new Map(budgets.map((budget) => [budget.id, budget]));
  const itemsById = new Map(budgetItems.map((item) => [item.id, item]));
  return allocations
    .filter((allocation) => allocation.transaction_id === transactionId)
    .sort((left, right) => {
      const leftItem = itemsById.get(left.budget_item_id ?? -1);
      const rightItem = itemsById.get(right.budget_item_id ?? -1);
      const leftBudget = budgetsById.get(left.budget_id ?? -1);
      const rightBudget = budgetsById.get(right.budget_id ?? -1);
      return (leftBudget?.name ?? '').localeCompare(rightBudget?.name ?? '')
        || (leftItem?.name ?? '').localeCompare(rightItem?.name ?? '');
    })
    .map((allocation) => {
      const item = itemsById.get(allocation.budget_item_id ?? -1);
      const budget = budgetsById.get(allocation.budget_id ?? -1);
      return {
        period_item_id: allocation.period_item_id,
        budget_item_id: allocation.budget_item_id,
        budget_id: allocation.budget_id,
        amount: allocation.amount,
        item_name: item?.name ?? '',
        template_name: budget?.name ?? '',
        period_status: budget?.status ?? '',
        budget_type: budget?.type ?? 'normal',
      };
    });
}
