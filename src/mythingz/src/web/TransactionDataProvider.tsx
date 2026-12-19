import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { budgetsApi } from '../../../api/budgets.api';
import { transactionsApi } from '../../../api/finance.api';
import { useSupabaseAuth } from '../../../auth/SupabaseAuthContext';

type TransactionData = {
  transactions: Awaited<ReturnType<typeof transactionsApi.list>>;
  allocations: Awaited<ReturnType<typeof budgetsApi.transactionAllocations.list>>;
};

type TransactionDataContextValue = TransactionData & {
  isLoading: boolean;
  error: string | null;
  refresh: () => void;
};

type TransactionDataResult = TransactionData & {
  userId: string;
  requestKey: string;
  error: string | null;
};

const EMPTY_TRANSACTION_DATA: TransactionData = {
  transactions: [],
  allocations: [],
};

const TransactionDataContext = createContext<TransactionDataContextValue | null>(null);

export function TransactionDataProvider({ children }: { children: ReactNode }) {
  const { user } = useSupabaseAuth();
  const userId = user?.id ?? null;
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [result, setResult] = useState<TransactionDataResult | null>(null);
  const requestKey = userId ? `${userId}:${refreshVersion}` : null;
  const refresh = useCallback(() => setRefreshVersion((version) => version + 1), []);

  useEffect(() => {
    if (!userId || !requestKey) return undefined;

    let active = true;
    void Promise.all([
      transactionsApi.list(),
      budgetsApi.transactionAllocations.list(),
    ]).then(([transactions, allocations]) => {
      if (active) setResult({ userId, requestKey, transactions, allocations, error: null });
    }).catch((loadError: unknown) => {
      console.error('Unable to load transactions and budget allocations', loadError);
      if (!active) return;
      setResult((previous) => ({
        userId,
        requestKey,
        ...(
          previous?.userId === userId
            ? { transactions: previous.transactions, allocations: previous.allocations }
            : EMPTY_TRANSACTION_DATA
        ),
        error: loadError instanceof Error
          ? loadError.message
          : 'Could not load transactions and budget allocations.',
      }));
    });

    return () => { active = false; };
  }, [requestKey, userId]);

  const currentResult = result?.userId === userId ? result : null;
  return (
    <TransactionDataContext.Provider value={{
      ...(currentResult ?? EMPTY_TRANSACTION_DATA),
      isLoading: Boolean(userId && currentResult?.requestKey !== requestKey),
      error: currentResult?.error ?? null,
      refresh,
    }}>
      {children}
    </TransactionDataContext.Provider>
  );
}

export function useTransactionData() {
  const context = useContext(TransactionDataContext);
  if (!context) throw new Error('useTransactionData must be used within TransactionDataProvider.');
  return context;
}
