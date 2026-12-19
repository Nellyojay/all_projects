import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  accountsApi,
  loansApi,
  transfersApi,
} from '../../../api/finance.api';
import { useSupabaseAuth } from '../../../auth/SupabaseAuthContext';
import type { Account, Loan, Transaction, Transfer } from '../services/database_types';
import { useTransactionData } from './TransactionDataProvider';

type FinanceData = {
  accounts: Account[];
  loans: Loan[];
  transfers: Transfer[];
  transactions: Transaction[];
  income: number;
  expenses: number;
  availableBalance: number;
};

type FinanceDataContextValue = FinanceData & {
  isLoading: boolean;
  error: string | null;
  refresh: () => void;
};

type FinanceRows = {
  accounts: Awaited<ReturnType<typeof accountsApi.list>>;
  loans: Awaited<ReturnType<typeof loansApi.list>>;
  transfers: Awaited<ReturnType<typeof transfersApi.list>>;
};

type FinanceDataResult = {
  userId: string;
  requestKey: string;
  rows: FinanceRows;
  error: string | null;
};

const EMPTY_FINANCE_DATA: FinanceData = {
  accounts: [],
  loans: [],
  transfers: [],
  transactions: [],
  income: 0,
  expenses: 0,
  availableBalance: 0,
};

const EMPTY_FINANCE_ROWS: FinanceRows = {
  accounts: [],
  loans: [],
  transfers: [],
};

const FinanceDataContext = createContext<FinanceDataContextValue | null>(null);

function latestFirst<T extends { id: number; created_at: string }>(rows: T[]) {
  return rows.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
}

export function FinanceDataProvider({ children }: { children: ReactNode }) {
  const { user } = useSupabaseAuth();
  const { transactions: transactionRows, isLoading: transactionsLoading, error: transactionsError, refresh: refreshTransactions } = useTransactionData();
  const userId = user?.id ?? null;
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [currentMonth, setCurrentMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [result, setResult] = useState<FinanceDataResult | null>(null);
  const requestKey = userId ? `${userId}:${refreshVersion}` : null;

  const refresh = useCallback(() => {
    setRefreshVersion((version) => version + 1);
    setCurrentMonth(new Date().toISOString().slice(0, 7));
    refreshTransactions();
  }, [refreshTransactions]);

  useEffect(() => {
    if (!userId || !requestKey) return undefined;

    let active = true;
    void Promise.all([
      accountsApi.list(),
      loansApi.list(),
      transfersApi.list(),
    ]).then(([accounts, loans, transfers]) => {
      if (active) setResult({
        userId,
        requestKey,
        rows: { accounts, loans, transfers },
        error: null,
      });
    }).catch((loadError: unknown) => {
      console.error('Unable to load finance data', loadError);
      if (!active) return;
      setResult((previous) => ({
        userId,
        requestKey,
        rows: previous?.userId === userId ? previous.rows : EMPTY_FINANCE_ROWS,
        error: loadError instanceof Error ? loadError.message : 'Could not load finance data.',
      }));
    });

    return () => { active = false; };
  }, [requestKey, userId]);

  const currentResult = result?.userId === userId ? result : null;
  const financeData = useMemo(() => {
    if (!currentResult) return EMPTY_FINANCE_DATA;
    const { accounts: accountRows, loans: loanRows, transfers: transferRows } = currentResult.rows;
    const accountsById = new Map(accountRows.map((account) => [String(account.id), account]));
    const transactions: Transaction[] = latestFirst(transactionRows.map((transaction) => ({
      ...transaction,
      account_name: transaction.account_id === null
        ? null
        : accountsById.get(transaction.account_id)?.name ?? null,
    })));

    const accounts: Account[] = accountRows.map((account) => ({
      id: String(account.id),
      name: account.name,
      type: account.type,
      opening_balance: account.opening_balance,
      current_balance: account.current_balance,
      is_default: Number(account.is_default),
      balance: account.opening_balance + account.current_balance,
    })).sort((a, b) => b.is_default - a.is_default || a.name.localeCompare(b.name));

    const transfers: Transfer[] = latestFirst(transferRows.map((transfer) => ({
      ...transfer,
      charges: transactionRows
        .filter((transaction) => transaction.transfer_id === transfer.id && transaction.category === 'Fees and charges')
        .map(({ title, amount }) => ({ title, amount })),
      from_account_name: accountsById.get(transfer.from_account_id)?.name,
      to_account_name: accountsById.get(transfer.to_account_id)?.name,
    })));

    const loans: Loan[] = loanRows
      .map((loan) => ({
        ...loan,
        repaid: transactionRows.reduce((total, transaction) =>
          transaction.loan_id === loan.id && transaction.kind === 'expense'
            ? total + transaction.amount
            : total,
          0),
      }))
      .sort((a, b) => b.id - a.id);

    return {
      accounts,
      loans,
      transfers,
      transactions,
      income: transactionRows.reduce((total, transaction) =>
        transaction.kind === 'income'
          && transaction.loan_id === null
          && transaction.refund_of_transaction_id === null
          && transaction.created_at.slice(0, 7) === currentMonth
          ? total + transaction.amount
          : total,
        0),
      expenses: transactionRows.reduce((total, transaction) =>
        transaction.kind === 'expense' && transaction.created_at.slice(0, 7) === currentMonth
          ? total + transaction.amount
          : total,
        0),
      availableBalance: accounts.reduce((total, account) => total + account.balance, 0),
    };
  }, [currentMonth, currentResult, transactionRows]);

  return (
    <FinanceDataContext.Provider value={{
      ...financeData,
      isLoading: Boolean(userId && (
        currentResult?.requestKey !== requestKey || transactionsLoading
      )),
      error: currentResult?.error ?? transactionsError,
      refresh,
    }}>
      {children}
    </FinanceDataContext.Provider>
  );
}

export function useFinanceData() {
  const context = useContext(FinanceDataContext);
  if (!context) throw new Error('useFinanceData must be used within FinanceDataProvider.');
  return context;
}
