import type { Transaction } from '../../../../services/database';
import { money } from './RecurringBudgetUtils';
import './RecurringBudgetStyles.css';
import { TransactionComponent } from '../../../ui/transaction';

type UnallocatedExpense = Transaction & { unallocated_amount: number };

export function UnallocatedExpenses({
  expenses,
  onOpenExpense,
  dashboard = false,
  showAll = false,
  onToggleShowAll,
}: {
  expenses: UnallocatedExpense[];
  onOpenExpense: (transactionId: number) => void;
  dashboard?: boolean;
  showAll?: boolean;
  onToggleShowAll?: () => void;
}) {
  if (dashboard) {
    const visibleExpenses = showAll ? expenses : expenses.slice(0, 3);
    const unallocatedTotal = expenses.reduce((total, expense) => total + expense.unallocated_amount, 0);
    const visibleExpenseTransactions = visibleExpenses.map((expense) => ({
      ...expense,
      amount: expense.unallocated_amount,
    }));

    return (
      <section className="budget-dashboard-section" aria-label="Unallocated expenses">
        <div className="budget-dashboard-section-header">
          <h2 className="budget-dashboard-section-title">Unallocated expenses</h2>
          <span className="budget-dashboard-expense-meta">
            {expenses.length} pending
          </span>
        </div>
        <div className="budget-dashboard-unallocated-summary">
          <strong className="budget-dashboard-unallocated-count">{expenses.length}</strong>
          <strong className="budget-dashboard-unallocated-total">{money(unallocatedTotal)}</strong>
        </div>
        <p className="budget-dashboard-unallocated-subtitle">
          Expenses not yet assigned to a budget.
        </p>
        {visibleExpenseTransactions.length ? (
          <TransactionComponent
            filteredTransactions={visibleExpenseTransactions}
            setSelectedTransaction={(transaction) => onOpenExpense(transaction.id)}
            emptyMessage="No unallocated expenses."
          />
        ) : (
          <div className="budget-dashboard-empty">
            <strong>No unallocated expenses.</strong>
            <p>Every eligible expense is fully allocated, or no expenses have been recorded.</p>
          </div>
        )
        }
        <button
          type="button"
          className="budget-dashboard-unallocated-action"
          onClick={onToggleShowAll}
        >
          {showAll ? 'Show fewer unallocated expenses' : 'View all unallocated expenses'}
        </button>
      </section >
    );
  }

  return (
    <section className="recurring-budget-card">
      <h3 className="recurring-budget-subheading">Unallocated expenses</h3>
      {expenses.length ? expenses.slice(0, 20).map((expense) => (
        <button
          key={expense.id}
          type="button"
          onClick={() => onOpenExpense(expense.id)}
          className="recurring-budget-expense-button"
        >
          <span>{expense.title} · {expense.created_at} · {expense.category}</span>
          <strong>{money(expense.unallocated_amount)} unallocated</strong>
        </button>
      )) : (
        <p className="recurring-budget-muted">
          Every eligible expense is fully allocated, or no expenses have been recorded.
        </p>
      )}
    </section>
  );
}
