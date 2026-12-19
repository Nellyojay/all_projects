import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { budgetsApi } from '../../../api/budgets.api';
import { useSupabaseAuth } from '../../../auth/SupabaseAuthContext';
import { generateBudgetPeriods } from '../services/budget_database';

type BudgetData = {
  budgets: Awaited<ReturnType<typeof budgetsApi.budgets.list>>;
  budgetItems: Awaited<ReturnType<typeof budgetsApi.budgetItems.list>>;
  itemRefundAllocations: Awaited<ReturnType<typeof budgetsApi.itemRefundAllocations.list>>;
};

type BudgetDataContextValue = BudgetData & {
  isLoading: boolean;
  error: string | null;
  refresh: () => void;
};

type BudgetDataResult = BudgetData & {
  userId: string;
  requestKey: string;
  error: string | null;
};

const EMPTY_BUDGET_DATA: BudgetData = {
  budgets: [],
  budgetItems: [],
  itemRefundAllocations: [],
};

const BudgetDataContext = createContext<BudgetDataContextValue | null>(null);

export function BudgetDataProvider({ children }: { children: ReactNode }) {
  const { user } = useSupabaseAuth();
  const userId = user?.id ?? null;
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [result, setResult] = useState<BudgetDataResult | null>(null);
  const requestKey = userId ? `${userId}:${refreshVersion}` : null;
  const refresh = useCallback(() => setRefreshVersion((version) => version + 1), []);

  useEffect(() => {
    if (!userId || !requestKey) return undefined;

    let active = true;
    void (async () => {
      try {
        await generateBudgetPeriods();
        const [budgets, budgetItems, itemRefundAllocations] = await Promise.all([
          budgetsApi.budgets.list(),
          budgetsApi.budgetItems.list(),
          budgetsApi.itemRefundAllocations.list(),
        ]);
        if (active) setResult({
          userId,
          requestKey,
          budgets,
          budgetItems,
          itemRefundAllocations,
          error: null,
        });
      } catch (loadError: unknown) {
        console.error('Unable to load budgets and budget items', loadError);
        if (!active) return;
        setResult((previous) => ({
          userId,
          requestKey,
          ...(previous?.userId === userId
            ? {
              budgets: previous.budgets,
              budgetItems: previous.budgetItems,
              itemRefundAllocations: previous.itemRefundAllocations,
            }
            : EMPTY_BUDGET_DATA),
          error: loadError instanceof Error
            ? loadError.message
            : 'Could not load budgets and budget items.',
        }));
      }
    })();

    return () => { active = false; };
  }, [requestKey, userId]);

  const currentResult = result?.userId === userId ? result : null;
  return (
    <BudgetDataContext.Provider value={{
      ...(currentResult ?? EMPTY_BUDGET_DATA),
      isLoading: Boolean(userId && currentResult?.requestKey !== requestKey),
      error: currentResult?.error ?? null,
      refresh,
    }}>
      {children}
    </BudgetDataContext.Provider>
  );
}

export function useBudgetData() {
  const context = useContext(BudgetDataContext);
  if (!context) throw new Error('useBudgetData must be used within BudgetDataProvider.');
  return context;
}
